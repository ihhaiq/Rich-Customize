import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { legacyStates } from 'schema';
import { explainOperationalError } from 'lib/operational-errors';

const NAMESPACE = 'error_log';
const MAX_ERROR_TEXT = 3500;
const DUPLICATE_COOLDOWN_SECONDS = 60;

function now() {
  return Math.floor(Date.now() / 1000);
}

function sanitize(value) {
  return String(value ?? '')
    .replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}\b/g, '[redacted-token]')
    .replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/gi, 'bot[redacted-token]')
    .replace(/(Bearer\s+)[^\s"'<>]+/gi, '$1[redacted]')
    .replace(/([?&](?:token|api_key|access_token|secret)=)[^&#\s]+/gi, '$1[redacted]')
    .replace(/\b((?:password|secret|api_key|authorization)\s*[:=]\s*)[^\s,;}"']{6,}/gi, '$1[redacted]');
}

function errorSummary(error) {
  const name = sanitize(error?.name || 'Error');
  const rawCode = error?.code ?? error?.error_code ?? error?.response?.error_code;
  const code = rawCode == null ? '' : ' [' + sanitize(rawCode) + ']';
  const message = sanitize(error?.description || error?.response?.description || error?.message || error || 'Unknown error');
  const cause = error?.cause
    ? sanitize(error.cause?.description || error.cause?.message || error.cause).slice(0, 350)
    : '';
  return (name + code + ': ' + message + (cause && !message.includes(cause) ? ' | cause: ' + cause : '')).slice(0, 1800);
}

function safeId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function safeUserId(value) {
  const id = safeId(value);
  return id != null && id > 0 ? id : null;
}

function statusValue(member) {
  return String(member?.status?.value || member?.status || '');
}

async function channelErrorContext(scope, context) {
  if (!['channel_post', 'edited_channel_post'].includes(scope)) return context;
  const enriched = { ...context, userId: safeUserId(context?.userId) };
  if (context?.chatType !== 'channel' || safeId(context?.chatId) == null) return enriched;

  try {
    const administrators = await api.getChatAdministrators({
      chat_id: safeId(context.chatId),
    });
    if (Array.isArray(administrators)) {
      const owner = administrators.find(member => statusValue(member) === 'creator');
      enriched.channelOwnerId = safeUserId(owner?.user?.id);
    }
  } catch (error) {
    console.warn('Could not resolve channel owner for error log', error);
  }
  return enriched;
}

async function readConfig() {
  try {
    const row = await db.select({ payload: legacyStates.payload })
      .from(legacyStates)
      .where(eq(legacyStates.namespace, NAMESPACE))
      .get();
    const payload = row?.payload;
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') {
      return {
        enabled: false,
        chatId: null,
        title: null,
        username: null,
        lastErrorKey: null,
        lastErrorAt: 0,
      };
    }
    return {
      enabled: Boolean(payload.enabled),
      chatId: safeId(payload.chat_id ?? payload.chatId),
      title: payload.title == null ? null : String(payload.title),
      username: payload.username == null ? null : String(payload.username),
      lastErrorKey: payload.last_error_key == null ? null : String(payload.last_error_key),
      lastErrorAt: safeId(payload.last_error_at) ?? 0,
    };
  } catch (error) {
    console.warn('Could not read error-log config', error);
    return {
      enabled: false,
      chatId: null,
      title: null,
      username: null,
      lastErrorKey: null,
      lastErrorAt: 0,
    };
  }
}

async function writeConfig(payload) {
  await db.insert(legacyStates).values({
    namespace: NAMESPACE,
    payload,
    updatedAt: now(),
  }).onConflictDoUpdate({
    target: legacyStates.namespace,
    set: { payload, updatedAt: now() },
  }).run();
}

export async function errorLogConfig() {
  return readConfig();
}

export async function configureErrorLogChannel(target) {
  const raw = String(target || '').trim();
  if (!raw) throw new Error('أرسل ID القناة أو @username.');

  let chatId = raw;
  if (/^-?\d+$/.test(raw)) chatId = Number(raw);
  const chat = await api.getChat({ chat_id: chatId });
  const type = String(chat?.type || '');
  if (type !== 'channel') {
    throw new Error('المحدد ليس قناة Telegram.');
  }

  const resolvedId = safeId(chat?.id);
  if (resolvedId == null) throw new Error('تعذر تحديد ID القناة.');

  const title = String(chat?.title || chat?.username || resolvedId);
  const username = chat?.username ? String(chat.username) : null;

  // Verify write access before persisting the destination.
  await api.sendMessage({
    chat_id: resolvedId,
    text: '✅ تم ربط قناة سجل أخطاء Rich Message Editor.\n\nراح توصل هنا الأخطاء غير المتوقعة بدون محتوى رسائل المستخدمين أو التوكنات.',
    disable_notification: false,
  });

  await writeConfig({
    enabled: true,
    chat_id: resolvedId,
    title,
    username,
    updated_at: now(),
    last_error_key: null,
    last_error_at: 0,
  });
  return { enabled: true, chatId: resolvedId, title, username };
}

export async function disableErrorLogChannel() {
  const current = await readConfig();
  await writeConfig({
    enabled: false,
    chat_id: current.chatId,
    title: current.title,
    username: current.username,
    updated_at: now(),
  });
  return { ...current, enabled: false };
}

export async function testErrorLogChannel() {
  const config = await readConfig();
  if (!config.enabled || config.chatId == null) {
    throw new Error('قناة سجل الأخطاء غير مفعلة.');
  }
  await api.sendMessage({
    chat_id: config.chatId,
    text: '✅ اختبار سجل الأخطاء ناجح.\n\nالقناة مربوطة وتستقبل التنبيهات.',
    disable_notification: false,
  });
  return true;
}

function errorTypeTitle(scope) {
  const value = String(scope || 'unknown');
  const titles = {
    message: 'خطأ معالجة رسالة',
    callback_query: 'خطأ معالجة زر',
    guest_message: 'خطأ وضع الضيف',
    inline_query: 'خطأ البحث Inline',
    'inline_query.render': 'خطأ عرض صفحة Inline',
    'inline_query.lookup_missing': 'تنبيه استدعاء صفحة Inline',
    'page_lookup.guest_missing': 'تنبيه اسم أو كود صفحة في وضع الضيف',
    'page_lookup.guest_render_missing': 'تعذر عرض صفحة تم العثور عليها في وضع الضيف',
    'page_lookup.private_missing': 'تنبيه اسم أو كود صفحة في المحادثة الخاصة',
    'page_lookup.private_render_missing': 'تعذر عرض صفحة تم العثور عليها في المحادثة الخاصة',
    'page_lookup.inline_render_missing': 'تعذر عرض صفحة تم العثور عليها في البحث Inline',
    channel_post: 'خطأ منشور قناة',
    edited_channel_post: 'خطأ تعديل منشور قناة',
    my_chat_member: 'خطأ صلاحيات أو عضوية البوت',
    pre_checkout_query: 'خطأ التحقق من الدفع',
    'payment.pre_checkout': 'خطأ التحقق من الدفع',
    'payment.fulfillment': 'تنبيه فشل تحقق دفعة مستلمة',
    'payment.receipt': 'خطأ إرسال إشعار الدفع',
    'christmas.gift.translate_participant': 'بوت غير مشارك أثناء ترجمة هدية الكريسماس',
    'christmas.gift.translate_private_fallback': 'تعذر إرسال fallback خاص لترجمة هدية الكريسماس',
    'christmas.gift.channel': 'تعذر عرض هدية الكريسماس في القناة',
    'christmas.gift.channel_private_fallback': 'تعذر إرسال fallback خاص لهدية الكريسماس',
    'christmas.gift.start': 'تعذر تفعيل هدية الكريسماس',
    'request_guard.claim': 'خطأ حماية الطلبات',
    'editor.premium_emoji.pack': 'خطأ تحميل حزمة إيموجي',
    'welcome.idle_rich_fallback': 'خطأ رسالة الترحيب',
    'welcome.start_rich_fallback': 'خطأ /start',
    'editor.home_rich_fallback': 'خطأ واجهة المحرر',
    'editor.preview.block': 'خطأ معاينة بلوك',
    'editor.preview.result': 'خطأ معاينة النتيجة',
    'editor.preview.peek': 'خطأ المعاينة السريعة',
    'showcase.message': 'خطأ Showcase',
    'showcase.callback': 'خطأ Showcase',
    'page_navigation.render': 'خطأ عرض صفحة',
    'page_navigation.open': 'خطأ فتح صفحة',
    'page_navigation.back': 'خطأ الرجوع بين الصفحات',
    'page_navigation.home': 'خطأ الصفحة الرئيسية',
    'page_navigation.restore': 'خطأ استعادة رسالة Ephemeral',
    'publish.send': 'خطأ نشر',
    'developer.broadcast.source': 'خطأ رسالة مصدر الإذاعة',
    'developer.broadcast.membership': 'خطأ فحص عضوية الإذاعة',
    'developer.broadcast.membership_access': 'خطأ صلاحية قناة الإذاعة',
    'developer.broadcast.delivery': 'خطأ إرسال الإذاعة',
    'developer.broadcast.control': 'خطأ تحكم الإذاعة',
    'developer.broadcast.report': 'خطأ تقرير الإذاعة',
    'developer.broadcast.callback': 'خطأ زر الإذاعة',
    'developer.broadcast.tick': 'خطأ دفعة الإذاعة',
    'miniapp_bridge.request': 'خطأ جسر التطبيق المصغر',
    'miniapp_bridge.response': 'خطأ رد جسر التطبيق المصغر',
    'miniapp_bridge.state': 'خطأ حالة جسر التطبيق المصغر',
    'miniapp_bridge.rate_limit': 'تنبيه تجاوز حد جسر التطبيق المصغر',
    'miniapp_bridge.unauthorized': 'تنبيه وصول غير مصرح للجسر',
    'miniapp.client': 'خطأ التطبيق المصغر',
  };
  return titles[value] || ('خطأ: ' + value.replace(/[._-]+/g, ' '));
}

function tableCell(text, header = false) {
  return {
    text: String(text ?? '—'),
    align: 'right',
    valign: 'middle',
    ...(header ? { is_header: true } : {}),
  };
}

function detailRows(scope, error, context) {
  const explanation = explainOperationalError(error, { ...context, scope });
  const rows = [
    ['المصدر', sanitize(scope || 'unknown')],
    ['التصنيف', sanitize(explanation.code)],
    ['نوع الخطأ', explanation.kind === 'internal' ? 'خلل تقني يحتاج مراجعة'
      : explanation.kind === 'temporary' ? 'خطأ مؤقت'
        : explanation.kind === 'benign' ? 'حدث غير مؤثر' : 'رفض أو مدخلات غير مقبولة'],
    ['السبب المفهوم', sanitize(explanation.reason).slice(0, 650)],
    ['الإجراء المقترح', sanitize(explanation.action).slice(0, 650)],
    ['الخطأ التقني', errorSummary(error)],
  ];
  const stack = error?.stack || error?.cause?.stack;
  if (stack) {
    const location = sanitize(String(stack)).split('\n').slice(0, 4).join(' | ').slice(0, 500);
    if (location) rows.push(['الموضع البرمجي', location]);
  }
  const updateId = safeId(context?.updateId);
  const chatId = safeId(context?.chatId);
  if (updateId != null) rows.push(['Update ID', updateId]);
  if (chatId != null && !['channel_post', 'edited_channel_post'].includes(scope)) {
    rows.push(['Chat ID', chatId]);
  }
  const threadId = safeId(context?.threadId);
  if (threadId != null) rows.push(['Topic ID', threadId]);
  if (context?.callbackData) rows.push(['Callback', sanitize(context.callbackData).slice(0, 220)]);
  if (context?.extra) rows.push(['السياق', sanitize(context.extra).slice(0, 420)]);
  return rows;
}

function userAccountButton(userId, label = '👤 فتح حساب المستخدم') {
  const id = safeUserId(userId);
  if (id == null) return null;
  return {
    text: label,
    url: 'tg://user?id=' + id,
    style: 'primary',
  };
}

function channelPostButton(context) {
  const chatId = safeId(context?.chatId);
  const messageId = safeUserId(context?.messageId);
  if (messageId == null) return null;
  const username = String(context?.chatUsername || '').replace(/^@+/, '');
  if (/^[A-Za-z0-9_]{5,}$/.test(username)) {
    return {
      text: '🔗 فتح المنشور',
      url: 'https://t.me/' + username + '/' + messageId,
    };
  }
  const numericChatId = chatId == null ? '' : String(Math.abs(chatId));
  if (!numericChatId.startsWith('100') || numericChatId.length <= 3) return null;
  return {
    text: '🔗 فتح المنشور',
    url: 'https://t.me/c/' + numericChatId.slice(3) + '/' + messageId,
  };
}

function errorActionButtons(scope, context) {
  const buttons = [];
  if (['channel_post', 'edited_channel_post'].includes(scope)) {
    const ownerButton = userAccountButton(context?.channelOwnerId, '👑 فتح مالك القناة');
    const userButton = userAccountButton(context?.userId, '👤 فتح المستخدم المتأثر');
    const postButton = channelPostButton(context);
    if (ownerButton) buttons.push(ownerButton);
    if (userButton) buttons.push(userButton);
    if (postButton) buttons.push(postButton);
  } else {
    const userButton = userAccountButton(context?.userId);
    if (userButton) buttons.push(userButton);
  }
  return buttons;
}

function errorActionReplyMarkup(scope, context) {
  const buttons = errorActionButtons(scope, context);
  if (!buttons.length) return undefined;
  return {
    inline_keyboard: buttons.map(button => [{ text: button.text, url: button.url }]),
  };
}

function buildErrorRichMessage(scope, error, context, isoTime) {
  const cells = [[tableCell('التفصيل', true), tableCell('القيمة', true)]];
  for (const [label, value] of detailRows(scope, error, context)) {
    cells.push([tableCell(label), tableCell(value)]);
  }

  const blocks = [
    { type: 'heading', text: '🚨 ' + errorTypeTitle(scope), size: 1 },
    { type: 'table', cells, is_bordered: true, is_compact: false },
  ];

  const actionButtons = errorActionButtons(scope, context);
  if (actionButtons.length) {
    blocks.push({
      type: 'buttons',
      buttons: actionButtons,
      align: 'center',
    });
  }

  blocks.push({ type: 'footer', text: 'الوقت: ' + isoTime });

  return {
    blocks,
    is_rtl: true,
  };
}

function buildEmptyErrorTestRichMessage(isoTime) {
  const cells = [
    [tableCell('التفصيل', true), tableCell('القيمة', true)],
    [tableCell('المصدر'), tableCell('—')],
    [tableCell('الخطأ'), tableCell('—')],
    [tableCell('Update ID'), tableCell('—')],
    [tableCell('Chat ID'), tableCell('—')],
    [tableCell('Callback'), tableCell('—')],
    [tableCell('السياق'), tableCell('—')],
  ];
  return {
    blocks: [
      { type: 'heading', text: '🚨 اختبار مراقب الأخطاء', size: 1 },
      { type: 'table', cells, is_bordered: true, is_compact: false },
      { type: 'footer', text: 'اختبار فقط · ' + isoTime },
    ],
    is_rtl: true,
  };
}

export async function testErrorLogTemplate() {
  const config = await readConfig();
  if (!config.enabled || config.chatId == null) {
    throw new Error('قناة سجل الأخطاء غير مفعلة.');
  }
  await api.sendRichMessage({
    chat_id: config.chatId,
    rich_message: buildEmptyErrorTestRichMessage(new Date().toISOString()),
    disable_notification: false,
  });
  return true;
}

function plainErrorFallback(scope, error, context, isoTime) {
  const lines = [
    '🚨 ' + errorTypeTitle(scope),
    '',
    ...detailRows(scope, error, context).map(([label, value]) => label + ': ' + value),
  ];
  lines.push('الوقت: ' + isoTime);
  return lines.join('\n').slice(0, MAX_ERROR_TEXT);
}

export async function logError(scope, error, context = {}) {
  try {
    if (explainOperationalError(error, { ...context, scope }).silent) return false;
    const config = await readConfig();
    if (!config.enabled || config.chatId == null) return false;

    const scopeText = sanitize(scope || 'unknown');
    context = await channelErrorContext(scopeText, context);
    const summary = errorSummary(error);
    const stamp = now();
    // Avoid conflating identical errors raised by different users or destinations.
    const fingerprint = [
      scopeText, summary, safeId(context?.chatId) ?? '',
      safeId(context?.userId) ?? '', safeId(context?.threadId) ?? '',
      safeId(context?.messageId) ?? '',
      sanitize(context?.callbackData || '').slice(0, 80),
    ].join('|').slice(0, 1200);
    if (
      config.lastErrorKey === fingerprint
      && stamp - Number(config.lastErrorAt || 0) < DUPLICATE_COOLDOWN_SECONDS
    ) {
      return false;
    }

    const isoTime = new Date().toISOString();
    try {
      await api.sendRichMessage({
        chat_id: config.chatId,
        rich_message: buildErrorRichMessage(scopeText, error, context, isoTime),
        disable_notification: false,
      });
    } catch (richError) {
      console.warn('Could not send rich error log; using text fallback', richError);
      const fallbackText = plainErrorFallback(scopeText, error, context, isoTime);
      const fallbackMarkup = errorActionReplyMarkup(scopeText, context);

      try {
        await api.sendMessage({
          chat_id: config.chatId,
          text: fallbackText,
          disable_notification: false,
          ...(fallbackMarkup ? { reply_markup: fallbackMarkup } : {}),
        });
      } catch (buttonFallbackError) {
        console.warn(
          'Could not send error-log action buttons; retrying without buttons',
          buttonFallbackError,
        );
        await api.sendMessage({
          chat_id: config.chatId,
          text: fallbackText,
          disable_notification: false,
        });
      }
    }
    await writeConfig({
      enabled: true,
      chat_id: config.chatId,
      title: config.title,
      username: config.username,
      updated_at: stamp,
      last_error_key: fingerprint,
      last_error_at: stamp,
    });
    return true;
  } catch (loggingError) {
    // Never let logging failure hide or recursively reproduce the original error.
    console.error('Could not deliver error-log notification', loggingError);
    return false;
  }
}
