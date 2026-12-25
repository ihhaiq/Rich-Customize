import { audienceAndSubscriptionStats } from 'lib/admin-stats';
import { api, BotApiError, db, InputFile } from 'sdk';
import { and, eq, gte, lt, sql } from 'sdk/db';
import {
  developerBroadcastChats,
  developerBroadcastExclusions,
  developerStates,
  editorSessions,
  legacyStates,
  maintenanceLocks,
  richPages,
  usageUsers,
} from 'schema';
import { developerAccessConfigured, isDeveloper } from 'lib/developer-access';
import {
  addBetaUser,
  listBetaUsers,
  listFeatureControls,
  listFeatureRegistrations,
  removeBetaUser,
  runFeatureReleaseTick,
  setFeatureReleaseStatus,
} from 'lib/feature-access';
import {
  MAX_IMPORT_ARCHIVE_BYTES,
  applyPreparedBackup,
  buildDataExport,
  createPageSnapshot,
  getLegacyState,
  pageSnapshotRestoreDrill,
  prepareBackupImport,
  setLegacyState,
} from 'lib/backup-import';
import { usageSummary, usageUsersPage } from 'lib/usage-stats';
import { syncBotProfiles } from 'lib/bot-profile';
import { isPremiumEmojiEnabled, setPremiumEmojiEnabled } from 'lib/editor-premium-emoji';
import { issueChristmasGift } from 'lib/golden-gifts';
import { christmasAnnouncement } from 'lib/golden-announcements';
import { withSupportContact } from 'lib/i18n';
import {
  configureErrorLogChannel,
  disableErrorLogChannel,
  errorLogConfig,
  logError,
  testErrorLogChannel,
  testErrorLogTemplate,
} from 'lib/error-log';

const IMPORT_STATE_TTL_SECONDS = 30 * 60;
const LOCK_SECONDS = 10 * 60;
const BROADCAST_BATCH_SIZE = 20;
const BROADCAST_RESULT_CHUNK_SIZE = 2500;
const BROADCAST_REPORT_PAGE_SIZE = 10000;
const BROADCAST_ACTIVE_NAMESPACE = 'developer_broadcast:v1:active';
const BROADCAST_MEMBERSHIP_CHANNEL = '@RichCustomize';
const BROADCAST_CONTROL_CHAT_ID = -1003993506865;
const BROADCAST_CONTROL_RELAY_BOT = 'Richminiappsbot';
const CHRISTMAS_PREVIEW_CHANNEL = '@richtests';
const CHRISTMAS_CHANNEL = '@RichCustomize';
const CONTRIBUTOR_STATE_NAMESPACE = 'about:contributors:v1';
const CONTRIBUTOR_LIMIT = 50;
const BETA_PAGE_SIZE = 10;
const PANEL_HOME_TEXT = 'اختر القسم المطلوب. الاشتراكات وإهداء Golden Ticket في @richDonateBot.';

const PANEL_HOME_ACTIONS = [
  { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
  { text: '📢 الإذاعة', callback_data: 'dev:broadcast:menu', style: 'primary' },
  { text: '💾 النسخ الاحتياطي', callback_data: 'dev:backup:menu', style: 'primary' },
  { text: '🛠 الأدوات', callback_data: 'dev:tools:menu', style: 'primary' },
  { text: '🤝 المساهمون', callback_data: 'dev:contributors', style: 'primary' },
  { text: '🧪 مختبرو Beta', callback_data: 'dev:beta', style: 'primary' },
  { text: '📖 دليل اللوحة', callback_data: 'dev:guide', style: 'primary' },
];

const BOT_SETTING_TOGGLES = Object.freeze([
  { field: 'supports_inline_queries', label: 'الاستعلامات المضمنة' },
  { field: 'needs_inline_query_location', label: 'طلب الموقع مع الاستعلام' },
  { field: 'can_join_groups', label: 'السماح بإضافة البوت للمجموعات' },
  { field: 'can_read_all_group_messages', label: 'قراءة رسائل المجموعات (إيقاف الخصوصية)' },
  { field: 'can_connect_to_business', label: 'الاتصال بحسابات الأعمال' },
  { field: 'can_manage_bots', label: 'السماح بإدارة بوتات أخرى' },
  { field: 'supports_guest_queries', label: 'استقبال استعلامات الضيوف' },
  { field: 'supports_join_request_queries', label: 'معالجة طلبات الانضمام' },
  { field: 'has_topics_enabled', label: 'مواضيع المحادثة الخاصة' },
  { field: 'allows_users_to_create_topics', label: 'السماح بإنشاء المواضيع' },
  { field: 'has_topic_sidebar', label: 'عرض شريط المواضيع' },
]);

const INLINE_FEEDBACK_DENOMINATORS = Object.freeze([0, 1, 10, 100, 1000]);

const PANEL_HOME_BUTTON = {
  text: '🏠 القائمة الرئيسية',
  callback_data: 'dev:home',
  style: 'primary',
};

function now() {
  return Math.floor(Date.now() / 1000);
}

async function getState(userId) {
  const row = await db.select().from(developerStates)
    .where(eq(developerStates.userId, Number(userId))).get();
  if (!row) return null;
  if (now() - Number(row.createdAt || 0) > IMPORT_STATE_TTL_SECONDS) {
    await clearState(userId);
    return null;
  }
  return row;
}

async function setState(userId, state, values = {}) {
  const record = {
    userId: Number(userId),
    state,
    fileId: values.fileId ?? null,
    fileName: values.fileName ?? null,
    createdAt: now(),
    summary: values.summary ?? null,
  };
  await db.insert(developerStates).values(record).onConflictDoUpdate({
    target: developerStates.userId,
    set: {
      state: record.state,
      fileId: record.fileId,
      fileName: record.fileName,
      createdAt: record.createdAt,
      summary: record.summary,
    },
  }).run();
}

async function clearState(userId) {
  await db.delete(developerStates)
    .where(eq(developerStates.userId, Number(userId))).run();
}

async function acquireLock(name, ttlSeconds = LOCK_SECONDS) {
  const stamp = now();
  await db.delete(maintenanceLocks).where(lt(maintenanceLocks.expiresAt, stamp)).run();
  const expiresAt = stamp + ttlSeconds;
  const rows = await db.insert(maintenanceLocks)
    .values({ name, expiresAt })
    .onConflictDoNothing({ target: maintenanceLocks.name })
    .returning({ name: maintenanceLocks.name })
    .run();
  return Array.isArray(rows) && rows.length > 0 ? { name, expiresAt } : null;
}

async function releaseLock(lock) {
  if (!lock?.name || !Number.isSafeInteger(Number(lock.expiresAt))) return;
  await db.delete(maintenanceLocks)
    .where(and(
      eq(maintenanceLocks.name, String(lock.name)),
      eq(maintenanceLocks.expiresAt, Number(lock.expiresAt)),
    ))
    .run();
}

function panelKeyboard(buttons = []) {
  const actions = Array.isArray(buttons) ? buttons.filter(Boolean) : [];
  const rows = [];
  for (let offset = 0; offset < actions.length; offset += 2) {
    rows.push(actions.slice(offset, offset + 2));
  }
  return {
    inline_keyboard: rows,
  };
}

function tableTextCell(text, { header = false, align = 'right' } = {}) {
  return {
    text: String(text ?? '—'),
    align,
    valign: 'middle',
    ...(header ? { is_header: true } : {}),
  };
}

function statTable(title, items) {
  const cells = [[
    tableTextCell(title, { header: true }),
    tableTextCell('القيمة', { header: true, align: 'center' }),
  ]];
  for (const [label, value] of items) {
    cells.push([
      tableTextCell(label),
      tableTextCell(value, { align: 'center' }),
    ]);
  }
  return { type: 'table', cells, is_bordered: true, is_compact: false };
}

function panelRichMessage(content) {
  const blocks = Array.isArray(content)
    ? [...content]
    : [{ type: 'heading', text: '🛠 لوحة المطور', size: 2 }];
  if (Array.isArray(content)) {
    return { blocks, is_rtl: true };
  } else if (content != null && String(content)) {
    blocks.push({ type: 'paragraph', text: String(content) });
  }
  return { blocks, is_rtl: true };
}

function panelFallbackText(content) {
  if (!Array.isArray(content)) return String(content || 'لوحة المطور');
  const plainText = (value) => {
    if (value == null) return '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(plainText).filter(Boolean).join('\n');
    if (typeof value !== 'object') return '';
    if (value.type === 'button') return plainText(value.button?.text);
    if (value.button) return plainText(value.button.text);
    if ('text' in value) return plainText(value.text);
    return '';
  };
  const lines = content.flatMap(block => {
    if (block?.type === 'table' && Array.isArray(block.cells)) {
      return block.cells.map(row => row.map(plainText).filter(Boolean).join(' | '));
    }
    return [plainText(block?.text)];
  }).filter(Boolean);
  return lines.length ? lines.join('\n\n') : 'لوحة المطور';
}

function messageNotModified(error) {
  return String(error?.description || error?.message || error)
    .toLowerCase()
    .includes('message is not modified');
}

async function sendPanel(chatId, content = 'لوحة المطور', extraButtons = [], messageId = null, includeHome = true) {
  const buttons = Array.isArray(extraButtons) ? extraButtons.filter(Boolean) : [];
  if (includeHome && !buttons.some(button => button.callback_data === PANEL_HOME_BUTTON.callback_data)) {
    buttons.push(PANEL_HOME_BUTTON);
  }
  const replyMarkup = panelKeyboard(buttons);
  const richMessage = panelRichMessage(content);

  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        rich_message: richMessage,
        reply_markup: replyMarkup,
      });
      return;
    } catch (error) {
      if (messageNotModified(error)) return;
      console.warn('Could not edit rich developer panel; using text fallback', error);
      try {
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: panelFallbackText(content),
          reply_markup: replyMarkup,
        });
      } catch (fallbackError) {
        if (messageNotModified(fallbackError)) return;
        console.error('Could not edit developer panel fallback', fallbackError);
        throw fallbackError;
      }
      return;
    }
  }

  try {
    await api.sendRichMessage({
      chat_id: chatId,
      rich_message: richMessage,
      reply_markup: replyMarkup,
    });
  } catch (error) {
    console.warn('Could not send rich developer panel', error);
    await api.sendMessage({
      chat_id: chatId,
      text: panelFallbackText(content),
      reply_markup: replyMarkup,
    });
  }
}

async function showDeveloperHome(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(
    chatId,
    PANEL_HOME_TEXT,
    PANEL_HOME_ACTIONS,
    query.message?.message_id || null,
    false,
  );
}

async function contributorEntries() {
  const stored = await getLegacyState(CONTRIBUTOR_STATE_NAMESPACE);
  if (!Array.isArray(stored?.contributors)) return [];
  return stored.contributors
    .filter((entry) => Number.isSafeInteger(Number(entry?.id)) && Number(entry.id) > 0)
    .map((entry) => ({
      id: Number(entry.id),
      name: String(entry?.name || '').trim().slice(0, 64),
    }));
}

async function saveContributorEntries(entries) {
  await setLegacyState(CONTRIBUTOR_STATE_NAMESPACE, {
    contributors: entries.slice(0, CONTRIBUTOR_LIMIT),
  });
}

async function showContributorPanel(query, chatId) {
  const entries = await contributorEntries();
  const content = entries.length
    ? [
      { type: 'heading', text: '🤝 المساهمون', size: 2 },
      { type: 'paragraph', text: entries.map((entry, index) =>
        `${index + 1}. ${entry.name || 'مساهم'} — ${entry.id}`).join('\n') },
    ]
    : [
      { type: 'heading', text: '🤝 المساهمون', size: 2 },
      { type: 'paragraph', text: 'لا توجد أسماء مساهمين مسجلة حالياً.' },
    ];
  const buttons = [];
  if (entries.length < CONTRIBUTOR_LIMIT) {
    buttons.push({ text: '➕ إضافة مساهم', callback_data: 'dev:contributors:add', style: 'success' });
  }
  for (const entry of entries) {
    buttons.push({
      text: '➖ حذف ' + (entry.name || String(entry.id)),
      callback_data: 'dev:contributors:remove:' + entry.id,
      style: 'danger',
    });
  }
  if (query?.id) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
  }
  await sendPanel(
    chatId,
    content,
    buttons,
    query?.message?.message_id || null,
  );
}

async function showBetaPanel(query, chatId, requestedPage = 0) {
  const entries = await listBetaUsers();
  const features = await listFeatureControls();
  const pageCount = Math.max(1, Math.ceil(entries.length / BETA_PAGE_SIZE));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const visible = entries.slice(page * BETA_PAGE_SIZE, (page + 1) * BETA_PAGE_SIZE);
  const content = [
    { type: 'heading', text: '🧪 مختبرو Beta', size: 2 },
    {
      type: 'paragraph',
      text: 'هذه القائمة تمنح الحسابات وصول Beta. من قسم إتاحة الميزات يمكنك جعل ميزة متاحة للجميع وإرسال إشعار للمسجلين؛ إزالة المطور من قائمة Beta لا تلغي صلاحية لوحة المطور.',
    },
    {
      type: 'paragraph',
      text: 'عدد المختبرين: ' + entries.length + '\n'
        + (visible.length
          ? visible.map((entry, index) =>
            (page * BETA_PAGE_SIZE + index + 1) + '. ' + entry.userId).join('\n')
          : 'لا يوجد مختبرون مسجلون.'),
    },
    { type: 'heading', text: '🌍 إتاحة الميزات', size: 3 },
    {
      type: 'paragraph',
      text: features.length
        ? features.map((feature) => feature.title + ' — '
          + (feature.status === 'released' ? 'متاحة للجميع' : 'تجريبية (Beta)')
          + ' — المسجلون: ' + feature.registrationCount).join('\n')
        : 'لا توجد ميزات مسجلة.',
    },
  ];
  const buttons = [
    { text: '➕ إضافة مستخدم', callback_data: 'dev:beta:add', style: 'success' },
    ...visible.map((entry) => ({
      text: '➖ إزالة ' + entry.userId,
      callback_data: 'dev:beta:remove:' + entry.userId,
      style: 'danger',
    })),
    ...features.flatMap((feature) => [
      ...(feature.status === 'released' ? [] : [{
        text: '🚀 إتاحة ' + feature.title + ' للجميع',
        callback_data: 'dev:beta:release-confirm:' + feature.key,
        style: 'success',
      }]),
      {
        text: '📋 المسجلون: ' + feature.title,
        callback_data: 'dev:beta:registrations:' + feature.key + ':0',
        style: 'primary',
      },
    ]),
  ];
  if (page > 0) {
    buttons.push({
      text: '⬅️ السابق',
      callback_data: 'dev:beta:page:' + (page - 1),
      style: 'primary',
    });
  }
  if (page + 1 < pageCount) {
    buttons.push({
      text: 'التالي ➡️',
      callback_data: 'dev:beta:page:' + (page + 1),
      style: 'primary',
    });
  }
  if (query?.id) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
  }
  await sendPanel(
    chatId,
    content,
    buttons,
    query?.message?.message_id || null,
  );
}

async function showFeatureRegistrationsPanel(query, chatId, featureKey, requestedPage = 0) {
  const result = await listFeatureRegistrations(featureKey, requestedPage);
  if (!result) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'الميزة غير موجودة.',
      show_alert: true,
    });
    return;
  }
  const statusLabels = {
    waiting: 'بانتظار الإشعار',
    retry: 'إعادة المحاولة',
    sending: 'جارٍ الإرسال',
    sent: 'تم الإشعار',
    failed: 'فشل',
    uncertain: 'نتيجة غير مؤكدة',
  };
  const content = [
    { type: 'heading', text: '📋 مسجلو ' + result.feature.title, size: 2 },
    {
      type: 'paragraph',
      text: 'عدد المسجلين: ' + result.registrationCount + '\n'
        + (result.registrations.length
          ? result.registrations.map((entry) => String(entry.userId) + ' — '
            + (statusLabels[entry.status] || String(entry.status))).join('\n')
          : 'لا يوجد مسجلون لهذه الميزة.'),
    },
  ];
  const buttons = [];
  if (result.page > 0) {
    buttons.push({
      text: '⬅️ السابق',
      callback_data: 'dev:beta:registrations:' + featureKey + ':' + (result.page - 1),
      style: 'primary',
    });
  }
  if (result.page + 1 < result.pageCount) {
    buttons.push({
      text: 'التالي ➡️',
      callback_data: 'dev:beta:registrations:' + featureKey + ':' + (result.page + 1),
      style: 'primary',
    });
  }
  buttons.push({ text: '🔙 رجوع', callback_data: 'dev:beta', style: 'primary' });
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(chatId, content, buttons, query.message?.message_id || null);
}

async function showFeatureReleaseConfirmation(query, chatId, featureKey) {
  const feature = (await listFeatureControls())
    .find((entry) => entry.key === featureKey);
  if (!feature || feature.status === 'released') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: feature ? 'الميزة متاحة للجميع بالفعل.' : 'الميزة غير موجودة.',
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(
    chatId,
    'إتاحة «' + feature.title + '» للجميع؟\n'
      + 'سيُفتح الوصول لكل المستخدمين، وتبدأ إشعارات قائمة المسجلين على دفعات.',
    [
      {
        text: '🚀 تأكيد الإتاحة',
        callback_data: 'dev:beta:release:' + featureKey,
        style: 'success',
      },
      { text: 'إلغاء', callback_data: 'dev:beta', style: 'danger' },
    ],
    query.message?.message_id || null,
  );
}

async function showDeveloperGuide(query, chatId) {
  const content = [
    { type: 'heading', text: '📖 دليل لوحة المطور', size: 2 },
    { type: 'paragraph', text: 'افتح /dev في المحادثة الخاصة، ثم اتبع المسار الموضح لكل خيار.' },
    { type: 'heading', text: '📊 الإحصائيات', size: 3 },
    { type: 'paragraph', text: '/dev ← الإحصائيات: ملخص الحسابات والصفحات، ثم قائمة المستخدمين وتقارير المشتركين.' },
    { type: 'heading', text: '📢 الإذاعة', size: 3 },
    { type: 'paragraph', text: '/dev ← الإذاعة: فحص الحالة أو إعداد رسالة، معاينة الجمهور، تأكيد الإرسال، ومتابعة/إيقاف الدفعات.' },
    { type: 'heading', text: '💾 النسخ الاحتياطي', size: 3 },
    { type: 'paragraph', text: '/dev ← النسخ الاحتياطي: استيراد نسخة مع معاينة وتأكيد، تصدير، أو إنشاء Snapshot.' },
    { type: 'heading', text: '🛠 الأدوات', size: 3 },
    { type: 'paragraph', text: '/dev ← الأدوات:\n• فحص قاعدة البيانات\n• تحديث قناة المعاينة\n• مزامنة اللغات\n• إعداد قناة سجل الأخطاء واختبارها\n• إعدادات Telegram (كل زر يغير خيار Bot API المحدد فقط)\n• إيموجي بريميوم: تفعيل/تعطيل مدخل الميزة في أدوات المحرر' },
    { type: 'heading', text: '🤝 المساهمون', size: 3 },
    { type: 'paragraph', text: '/dev ← المساهمون: إضافة Telegram ID واسم اختياري أو إزالة اسم مسجل.' },
    { type: 'heading', text: '🧪 مختبرو Beta', size: 3 },
    { type: 'paragraph', text: '/dev ← مختبرو Beta: إضافة/إزالة Telegram ID، إتاحة ميزة للجميع بعد التأكيد، ومراجعة المسجلين وحالة إشعار كل منهم.' },
    { type: 'paragraph', text: 'يمكن إزالة المطور نفسه من Beta دون فقدان صلاحية إدارة اللوحة. المستخدمون العاديون يسجلون للوصول المبكر من «الميزات»؛ إطلاق الميزة يفتحها للجميع ويبدأ إشعاراتهم على دفعات.' },
    { type: 'heading', text: '📖 دليل اللوحة', size: 3 },
    { type: 'paragraph', text: 'يعرض هذا الدليل أماكن الأقسام ومسارات الخيارات؛ حدّثه مع أي قسم جديد.' },
  ];
  if (query?.id) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
  }
  await sendPanel(chatId, content, [], query?.message?.message_id || null);
}

async function showBroadcastMenu(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(chatId, '📢 الإذاعة\nافحص الإذاعة الحالية أو ابدأ إعداد رسالة جديدة.', [
    { text: '📊 فحص الحالة', callback_data: 'dev:broadcast:check', style: 'primary' },
    { text: '✉️ بدء إذاعة', callback_data: 'dev:broadcast', style: 'success' },
    { text: '🎄 هدية الكريسماس', callback_data: 'dev:christmas:menu', style: 'primary' },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function topChristmasLocales(limit = 5) {
  const rows = await db.all(sql`
    SELECT COALESCE(NULLIF(language_code, ''), 'en') AS language_code, COUNT(*) AS total
    FROM usage_users
    WHERE user_id > 0
    GROUP BY COALESCE(NULLIF(language_code, ''), 'en')
    ORDER BY COUNT(*) DESC, language_code ASC
    LIMIT ${limit}
  `);
  return rows.map((row) => ({locale:String(row.language_code || 'en'),total:Number(row.total || 0)}));
}

async function showChristmasMenu(query, chatId) {
  await api.answerCallbackQuery({callback_query_id:query.id});
  await sendPanel(chatId,
    '🎄 هدية الكريسماس\nتبدأ مدة Golden Ticket 90 يوماً عند تفعيل المستخدم للهدية.\nستُعرض إحصاءات أعلى 5 لغات قبل الإرسال.',
    [
      {text:'👀 معاينة أعلى 5 لغات',callback_data:'dev:christmas:preview',style:'primary'},
      {text:'ارسال هدية الكريسماس',callback_data:'dev:christmas:confirm-request',style:'danger'},
      {text:'رجوع',callback_data:'dev:broadcast:menu'},
    ],
    query.message?.message_id || null,
  );
}

async function previewChristmasLocales(chatId) {
  const locales=await topChristmasLocales(5);
  await api.sendMessage({chat_id:chatId,text:'معاينة أعلى 5 لغات حسب الاستخدام:\n'
    +(locales.map((item,index)=>`${index+1}. ${item.locale} — ${item.total}`).join('\n')||'لا توجد إحصاءات لغات كافية.')});
  await api.sendRichMessage({
    chat_id:CHRISTMAS_PREVIEW_CHANNEL,
    rich_message:christmasAnnouncement('en',{preview:true}),
  });
  await api.sendMessage({chat_id:chatId,text:'تم إرسال منشور معاينة واحد إلى قناة '+CHRISTMAS_PREVIEW_CHANNEL+'.'});
}

async function showBackupMenu(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(chatId, '💾 النسخ الاحتياطي\nاختر إجراءً. الاستيراد يعرض ملخصاً ويطلب تأكيدك.', [
    { text: '📤 استيراد نسخة', callback_data: 'dev:import', style: 'primary' },
    { text: '📥 تصدير نسخة', callback_data: 'dev:export', style: 'primary' },
    { text: '📸 إنشاء Snapshot', callback_data: 'dev:snapshot', style: 'success' },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function renderToolsMenu(query, chatId) {
  const premiumEmojiEnabled = await isPremiumEmojiEnabled();
  await sendPanel(chatId, '🛠 أدوات الإدارة\nاختر الفحص أو الإعداد المطلوب.', [
    { text: 'فحص قاعدة البيانات', callback_data: 'dev:database:check', style: 'primary' },
    { text: 'تحديث قناة المعاينة', callback_data: 'dev:showcase:refresh', style: 'success' },
    { text: 'مزامنة اللغات', callback_data: 'dev:languages:sync', style: 'success' },
    { text: 'قناة سجل الأخطاء', callback_data: 'dev:errorlog', style: 'primary' },
    { text: '⚙️ إعدادات Telegram', callback_data: 'dev:botsettings', style: 'primary' },
    {
      text: (premiumEmojiEnabled ? '✅ ' : '❌ ')
        + (premiumEmojiEnabled ? 'تعطيل إيموجي بريميوم' : 'تفعيل إيموجي بريميوم'),
      callback_data: 'dev:tools:premium-emoji:toggle',
      style: premiumEmojiEnabled ? 'danger' : 'success',
    },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function showToolsMenu(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await renderToolsMenu(query, chatId);
}

function botSettingsButtons(bot) {
  const buttons = BOT_SETTING_TOGGLES
    .filter(({ field }) => typeof bot?.[field] === 'boolean')
    .map(({ field, label }) => ({
      text: (bot[field] ? '✅ ' : '❌ ') + label,
      callback_data: 'dev:botsettings:toggle:' + field,
      style: bot[field] ? 'success' : 'primary',
    }));
  buttons.push(
    { text: '✏️ نص البحث المضمن', callback_data: 'dev:botsettings:placeholder', style: 'primary' },
    { text: '♻️ إعادة نص البحث الافتراضي', callback_data: 'dev:botsettings:placeholder:reset' },
    { text: '📊 عينة نتائج البحث', callback_data: 'dev:botsettings:feedback', style: 'primary' },
    { text: '↩️ فرض وضع الأزرار الافتراضي', callback_data: 'dev:botsettings:callback:default' },
    { text: '🤝 تفعيل تواصل البوتات (مطلوب للربط)', callback_data: 'dev:botsettings:bots:on', style: 'success' },
    PANEL_HOME_BUTTON,
  );
  return buttons;
}

async function renderBotSettings(chatId, messageId, bot) {
  const placeholder = bot.inline_query_placeholder || 'الافتراضي';
  const text = '⚙️ إعدادات Telegram Bot API\n\n'
    + 'التغييرات تطبق مباشرة على البوت. الأزرار الخضراء/الحمراء تعرض القيم التي يرجعها getMe.\n'
    + 'نمط callback الحالي وعينة النتائج لا يعرضهما Telegram عبر getMe؛ اختر قيمة صريحة عند ضبطهما.\n'
    + 'نمط callback inline غير متاح هنا لأن معالجات البوت تعتمد على حقل message.\n\n'
    + 'نص البحث المضمن: ' + placeholder;
  await sendPanel(chatId, text, botSettingsButtons(bot), messageId);
}

async function showBotSettings(query, chatId) {
  let bot;
  try {
    bot = await api.getMe();
  } catch (error) {
    console.warn('Could not read Telegram bot settings', error);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: withSupportContact('تعذر قراءة إعدادات البوت من Telegram.', 200),
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await renderBotSettings(chatId, query.message?.message_id || null, bot);
}

async function applyBotSettings(query, chatId, values, successText) {
  let bot;
  try {
    bot = await api.getMe();
  } catch (error) {
    console.warn('Could not read Telegram bot settings before update', error);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: withSupportContact('تعذر قراءة إعدادات البوت من Telegram.', 200),
      show_alert: true,
    });
    return;
  }
  try {
    const result = await api.setMySettings(values);
    if (result !== true) throw new Error('Telegram did not confirm the bot settings update.');
  } catch (error) {
    console.warn('Could not update Telegram bot settings', error);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: withSupportContact(String(error?.description || error?.message || error), 200),
      show_alert: true,
    });
    return;
  }
  for (const [field, value] of Object.entries(values)) {
    if (Object.hasOwn(bot, field)) bot[field] = value;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id, text: successText });
  await renderBotSettings(chatId, query.message?.message_id || null, bot);
}

async function handleBotSettingsCallback(query, chatId, data) {
  if (data === 'dev:botsettings') {
    await showBotSettings(query, chatId);
    return true;
  }

  if (data.startsWith('dev:botsettings:toggle:')) {
    const field = data.slice('dev:botsettings:toggle:'.length);
    const setting = BOT_SETTING_TOGGLES.find((item) => item.field === field);
    if (!setting) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'إعداد غير معروف؛ لم يتغير شيء.',
        show_alert: true,
      });
      return true;
    }
    let bot;
    try {
      bot = await api.getMe();
    } catch (error) {
      console.warn('Could not read Telegram bot setting before toggle', error);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: withSupportContact('تعذر قراءة إعدادات البوت من Telegram.', 200),
        show_alert: true,
      });
      return true;
    }
    if (typeof bot?.[field] !== 'boolean') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'Telegram لم يرجع الحالة الحالية لهذا الإعداد؛ لم يتغير شيء.',
        show_alert: true,
      });
      return true;
    }
    const value = !bot[field];
    await applyBotSettings(query, chatId, { [field]: value }, 'تم تحديث الإعداد.');
    return true;
  }

  if (data === 'dev:botsettings:placeholder') {
    await setState(query.from.id, 'waiting_bot_inline_placeholder', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'أرسل نصًا من 1 إلى 64 حرفًا.' });
    await sendPanel(
      chatId,
      'أرسل النص الذي يظهر بعد اسم البوت في البحث المضمن. لإرجاع النص الافتراضي استخدم زر إعادة الضبط.',
      [{ text: '❌ إلغاء', callback_data: 'dev:botsettings:placeholder:cancel', style: 'danger' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:botsettings:placeholder:cancel') {
    await clearState(query.from.id);
    await showBotSettings(query, chatId);
    return true;
  }
  if (data === 'dev:botsettings:placeholder:reset') {
    await applyBotSettings(
      query,
      chatId,
      { inline_query_placeholder: '' },
      'تمت إعادة نص البحث إلى الافتراضي.',
    );
    return true;
  }
  if (data === 'dev:botsettings:feedback') {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await sendPanel(chatId, 'اختر نسبة نتائج البحث المختارة التي يستقبلها البوت. 0 يوقف هذه التحديثات.', [
      ...INLINE_FEEDBACK_DENOMINATORS.map((denominator) => ({
        text: denominator === 0 ? 'إيقاف' : '1 من ' + denominator,
        callback_data: 'dev:botsettings:feedback:' + denominator,
      })),
      { text: '↩️ رجوع', callback_data: 'dev:botsettings' },
    ], query.message?.message_id || null);
    return true;
  }
  if (data.startsWith('dev:botsettings:feedback:')) {
    const denominator = Number(data.slice('dev:botsettings:feedback:'.length));
    if (!INLINE_FEEDBACK_DENOMINATORS.includes(denominator)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'قيمة عينة النتائج غير مدعومة؛ لم يتغير شيء.',
        show_alert: true,
      });
      return true;
    }
    await applyBotSettings(
      query,
      chatId,
      { inline_feedback_share_denominator: denominator },
      'تم تحديث عينة نتائج البحث.',
    );
    return true;
  }
  if (data === 'dev:botsettings:callback:default') {
    await applyBotSettings(
      query,
      chatId,
      { callback_query_mode: 'default' },
      'تم فرض وضع الأزرار الافتراضي.',
    );
    return true;
  }
  if (data === 'dev:botsettings:bots:on') {
    await applyBotSettings(
      query,
      chatId,
      { can_communicate_with_bots: true },
      'تم تفعيل تواصل البوتات.',
    );
    return true;
  }
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: 'إجراء إعدادات غير معروف؛ لم يتغير شيء.',
    show_alert: true,
  });
  return true;
}

async function editImportConfirmation(chatId, messageId, text) {
  const replyMarkup = {
    inline_keyboard: [[
      { text: '✅ تأكيد الاستيراد', callback_data: 'dev:import:confirm', style: 'danger' },
      { text: '❌ إلغاء', callback_data: 'dev:import:cancel' },
    ]],
  };
  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      text,
      reply_markup: replyMarkup,
    });
    return true;
  } catch (error) {
    if (messageNotModified(error)) return true;
    console.warn('Could not edit developer import confirmation', error);
    return false;
  }
}

function formatBytes(value) {
  if (value == null) return '—';
  const size = Number(value);
  if (!Number.isFinite(size) || size < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let current = size;
  for (const unit of units) {
    if (current < 1024 || unit === units.at(-1)) {
      return unit === 'B' ? Math.floor(current) + ' B' : current.toFixed(1) + ' ' + unit;
    }
    current /= 1024;
  }
  return String(size) + ' B';
}

function formatDuration(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return days + 'd ' + hours + 'h ' + minutes + 'm';
  if (hours) return hours + 'h ' + minutes + 'm';
  return minutes + 'm';
}

function formatTime(value) {
  const stamp = Number(value);
  if (!Number.isFinite(stamp) || stamp <= 0) return '—';
  return new Date(stamp * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function userLabel(user) {
  if (user.username) return '@' + user.username;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return name || String(user.userId || '—');
}

async function databaseSizeBytes() {
  try {
    const pageCount = await db.get(sql.raw('PRAGMA page_count'));
    const pageSize = await db.get(sql.raw('PRAGMA page_size'));
    const count = Number(Object.values(pageCount || {})[0] || 0);
    const size = Number(Object.values(pageSize || {})[0] || 0);
    return count * size;
  } catch (error) {
    console.warn('Could not read Serverless database size', error?.name || 'Error');
    return null;
  }
}

async function pageStatistics() {
  const total = await db.$count(richPages);
  const row = await db.get(sql.raw(
    'SELECT COUNT(DISTINCT owner_id) AS owners, MIN(created_at) AS oldest_page, MAX(updated_at) AS latest_page_update FROM rich_pages'
  ));
  return {
    pages: total,
    owners: Number(row?.owners || 0),
    oldestPage: row?.oldest_page == null ? null : Number(row.oldest_page),
    latestPageUpdate: row?.latest_page_update == null ? null : Number(row.latest_page_update),
  };
}

function broadcastJobNamespace(jobId) {
  return 'developer_broadcast:v1:job:' + String(jobId);
}

async function sendBroadcastControl(job, status, version = Date.now()) {
  if (!['active', 'inactive'].includes(status)) {
    throw new Error('BROADCAST_CONTROL_STATUS_INVALID');
  }
  await api.sendMessage({
    chat_id: BROADCAST_CONTROL_CHAT_ID,
    text: '/rcb_broadcast_control@' + BROADCAST_CONTROL_RELAY_BOT + '\n'
      + JSON.stringify({
        protocol: 'RCB1',
        kind: 'broadcast_control',
        tag: '#بث',
        status,
        version,
      }),
    disable_notification: true,
  });
}

function positiveSafeInteger(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function safeBroadcastChatId(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed !== 0 ? parsed : 0;
}

async function loadBroadcast(namespace) {
  const row = await db.select().from(legacyStates)
    .where(eq(legacyStates.namespace, namespace)).get();
  return row?.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload
    : null;
}

async function saveBroadcast(namespace, payload) {
  await db.insert(legacyStates).values({
    namespace,
    payload,
    updatedAt: now(),
  }).onConflictDoUpdate({
    target: legacyStates.namespace,
    set: { payload, updatedAt: now() },
  }).run();
}

async function activeBroadcast() {
  const active = await loadBroadcast(BROADCAST_ACTIVE_NAMESPACE);
  if (!active?.jobId) return null;
  const job = await loadBroadcast(broadcastJobNamespace(active.jobId));
  return job ? { active, job } : null;
}

async function broadcastAudienceSummary(startedAt = now()) {
  const rows = await db.all(sql.raw(
    `WITH audience AS (
       SELECT user_id FROM usage_users WHERE user_id > 0
       UNION SELECT user_id FROM editor_subscriptions WHERE user_id > 0
       UNION SELECT user_id FROM golden_claims WHERE user_id > 0
       UNION SELECT owner_id AS user_id FROM rich_pages WHERE owner_id > 0
       UNION SELECT user_id FROM editor_sessions WHERE user_id > 0
     )
     SELECT COUNT(*) AS total, COALESCE(MAX(audience.user_id), 0) AS max_user_id,
       COALESCE(SUM(CASE WHEN EXISTS (
         SELECT 1 FROM usage_users
         WHERE usage_users.user_id = audience.user_id
           AND usage_users.private_seen_at IS NOT NULL
       ) THEN 1 ELSE 0 END), 0) AS private_users,
       COALESCE((SELECT COUNT(*) FROM developer_broadcast_chats chats
         WHERE chats.discovered_at <= ${Number(startedAt)}
           AND NOT EXISTS (
           SELECT 1 FROM developer_broadcast_exclusions exclusions
           WHERE exclusions.destination_id = chats.chat_id
             AND exclusions.excluded_at >= chats.discovered_at
         )), 0) AS total_chats,
       COALESCE((SELECT MIN(chats.chat_id) FROM developer_broadcast_chats chats
         WHERE chats.discovered_at <= ${Number(startedAt)}
           AND NOT EXISTS (
           SELECT 1 FROM developer_broadcast_exclusions exclusions
           WHERE exclusions.destination_id = chats.chat_id
             AND exclusions.excluded_at >= chats.discovered_at
         )), 0) AS min_chat_id
     FROM audience
     WHERE NOT EXISTS (
       SELECT 1 FROM developer_broadcast_exclusions exclusions
       LEFT JOIN usage_users excluded_users
         ON excluded_users.user_id = audience.user_id
       WHERE exclusions.destination_id = audience.user_id
         AND (
           exclusions.reason_code = 'BOT_ACCOUNT'
           OR COALESCE(excluded_users.private_seen_at, 0) <= exclusions.excluded_at
           OR COALESCE(excluded_users.private_seen_at, 0) > ${Number(startedAt)}
         )
     )`,
  ));
  const row = rows?.[0] || {};
  const totalUsers = Math.max(0, Number(row.total) || 0);
  const totalChats = Math.max(0, Number(row.total_chats) || 0);
  return {
    total: totalUsers + totalChats,
    totalUsers,
    totalChats,
    maxUserId: positiveSafeInteger(row.max_user_id),
    minChatId: Math.min(0, safeBroadcastChatId(row.min_chat_id)),
    privateUsers: Math.min(totalUsers, Math.max(0, Number(row.private_users) || 0)),
  };
}

function broadcastProgress(job) {
  const total = positiveSafeInteger(job.total);
  const processed = Math.min(total,
    positiveSafeInteger(job.sent)
      + positiveSafeInteger(job.failed)
      + positiveSafeInteger(job.uncertain)
      + positiveSafeInteger(job.skippedSubscribers)
      + positiveSafeInteger(job.membershipCheckFailed));
  return {
    total,
    processed,
    pending: Math.max(0, total - processed),
    percentage: total ? Math.floor(processed * 100 / total) : 0,
  };
}

function broadcastReport(job) {
  const progress = broadcastProgress(job);
  const status = job.status === 'done'
    ? (job.finalStatus === 'cancelled' ? 'أوقفت' : 'مكتملة')
    : job.status === 'report_pending'
      ? job.finalStatus === 'cancelled'
        ? 'أوقفت ويجري إرسال تقرير النتائج'
        : job.finalStatus === 'failed'
          ? (job.failureReason === 'membership_check_failed'
            ? 'توقفت لتعذر التحقق من القناة الرسمية'
            : 'توقفت بسبب خطأ ويجري إرسال التقرير')
          : 'اكتمل الإرسال ويجري إرسال تقرير النتائج'
      : job.status === 'failed'
        ? job.failureReason === 'broadcast_control_failed'
          ? 'توقفت لتعذر تفعيل إشارة البث'
          : 'توقفت بسبب خطأ في رسالة المصدر'
        : job.status === 'cancelled'
          ? 'أوقفت'
          : 'قيد الإرسال';
  return '📢 حالة الإذاعة: ' + status + '\n'
    + 'المستهدفون المعروفون: ' + progress.total.toLocaleString() + '\n'
    + 'المعالجة: ' + progress.processed.toLocaleString() + ' من '
      + progress.total.toLocaleString() + ' (' + progress.percentage + '%)\n'
    + 'بدأوا الخاص المؤكد: ' + Number(job.privateUsers || 0).toLocaleString() + '\n'
    + 'سجلات قديمة/غير مؤكدة الخاص: '
      + Math.max(0, Number(job.totalUsers ?? job.total ?? 0)
        - Number(job.privateUsers || 0)).toLocaleString() + '\n'
    + 'القنوات والمجموعات: ' + Number(job.totalChats || 0).toLocaleString() + '\n'
    + 'مستثنون لأنهم مشتركوا @RichCustomize: '
      + Number(job.skippedSubscribers || 0).toLocaleString()
      + ' (يُعاد فحصهم في حملة لاحقة)\n'
    + 'تعذر التحقق من عضويتهم (تجاوز هذه الحملة؛ يُعاد فحصهم لاحقاً): '
      + Number(job.membershipCheckFailed || 0).toLocaleString() + '\n'
    + 'قبلها Telegram: ' + Number(job.sent || 0).toLocaleString() + '\n'
    + 'تعذر الإرسال (يُعاد إدراج من عاد للخاص أو أُعيدت صلاحية وجهته): '
      + Number(job.failed || 0).toLocaleString() + '\n'
    + 'تأجيلات 429 وإعادة تلقائية: '
      + Number(job.rateLimited || 0).toLocaleString() + '\n'
    + 'نتيجة غير مؤكدة (لا إعادة بهذه الحملة؛ حملة لاحقة قد تكرر الإرسال): '
      + Number(job.uncertain || 0).toLocaleString() + '\n'
    + 'متبقٍ تقريباً: ' + progress.pending.toLocaleString()
    + (job.failureReason === 'membership_check_failed'
      ? '\nسبب التوقف: لم يعد ممكناً التحقق من عضوية @RichCustomize، لذلك أُوقف الإرسال الخاص لتجنب مراسلة المشتركين.'
      : job.failureReason === 'broadcast_control_failed'
        ? '\nسبب التوقف: تعذر تفعيل إشارة البث الدورية في Cloudflare.'
      : '')
    + (job.status === 'done' ? '' : '\nتُعالج الدفعات تلقائياً كل دقيقة؛ القبول لا يثبت قراءة الرسالة.');
}

function broadcastOutcomeNamespace(jobId, chunkIndex) {
  return 'developer_broadcast:v1:outcomes:' + String(jobId) + ':' + Number(chunkIndex);
}

function safeBroadcastErrorDetail(error) {
  return String(error?.description || error?.message || error || 'Unknown error')
    .replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}\b/g, '[redacted-token]')
    .replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/gi, 'bot[redacted-token]')
    .replace(/(Bearer\s+)[^\s"'<>]+/gi, '$1[redacted]')
    .replace(/([?&](?:token|api_key|access_token|secret)=)[^&#\s]+/gi, '$1[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 140);
}

function broadcastOutcome(userId, status, error) {
  const codeValue = Number(error?.code ?? error?.error_code ?? error?.response?.error_code);
  const apiCode = Number.isSafeInteger(codeValue) ? codeValue : null;
  const detail = safeBroadcastErrorDetail(error);
  const value = detail.toLowerCase();
  let reason = 'TELEGRAM_REJECTED';
  if (/bot was blocked|blocked by the user|bot is blocked/.test(value)) {
    reason = 'BOT_BLOCKED';
  } else if (/user is deactivated|account.*deactivated/.test(value)) {
    reason = 'USER_DEACTIVATED';
  } else if (/bot was kicked|bot is not a member|not a member of the chat/.test(value)) {
    reason = 'BOT_REMOVED_FROM_CHAT';
  } else if (/not enough rights|have no rights|can't post messages|cannot post messages|not allowed to send/.test(value)) {
    reason = 'MISSING_SEND_PERMISSION';
  } else if (/chat not found|user not found|bot can't initiate|bot cannot initiate|user never started/.test(value)) {
    reason = 'DESTINATION_UNAVAILABLE';
  } else if (/USER_BOT_TO_BOT_DISABLED/i.test(value)) {
    reason = 'BOT_TO_BOT_DISABLED';
  } else if (/timed out|timeout|etimedout/.test(value)) {
    reason = 'NETWORK_TIMEOUT';
  } else if (/network|socket|connection|fetch failed|econn/.test(value)) {
    reason = 'NETWORK_ERROR';
  } else if (status === 'uncertain') {
    reason = 'OUTCOME_UNKNOWN';
  }
  return [
    safeBroadcastChatId(userId),
    status,
    apiCode,
    reason,
    reason === 'TELEGRAM_REJECTED' || status === 'uncertain' ? detail : '',
  ];
}

async function excludeBroadcastDestination(destinationId, destinationType, reasonCode, detail = '') {
  const id = safeBroadcastChatId(destinationId);
  if (!id) throw new Error('BROADCAST_EXCLUSION_ID_INVALID');
  await db.insert(developerBroadcastExclusions).values({
    destinationId: id,
    destinationType,
    reasonCode,
    reasonDetail: detail ? safeBroadcastErrorDetail(detail) : '',
    excludedAt: now(),
  }).onConflictDoNothing({ target: developerBroadcastExclusions.destinationId }).run();
}

export async function excludeDeveloperBroadcastBot(userId) {
  const id = positiveSafeInteger(userId);
  if (!id) return;
  await excludeBroadcastDestination(id, 'user', 'BOT_ACCOUNT');
}

function isBroadcastChannelMember(member) {
  const status = String(member?.status?.value || member?.status || '');
  return ['creator', 'administrator', 'member'].includes(status)
    || (status === 'restricted' && member?.is_member === true);
}

function isBroadcastChannelAdmin(member) {
  const status = String(member?.status?.value || member?.status || '');
  return status === 'creator' || status === 'administrator';
}

async function verifyBroadcastMembershipAccess() {
  const bot = await api.getMe();
  const botId = positiveSafeInteger(bot?.id);
  if (!botId) throw new Error('BROADCAST_BOT_ID_UNAVAILABLE');
  const membership = await api.getChatMember({
    chat_id: BROADCAST_MEMBERSHIP_CHANNEL,
    user_id: botId,
  });
  if (!isBroadcastChannelAdmin(membership)) {
    throw new Error('BROADCAST_CHANNEL_ADMIN_REQUIRED');
  }
}

function isTerminalBroadcastDestinationError(error) {
  return error instanceof BotApiError && [400, 403].includes(Number(error.code));
}

function isInvalidBroadcastMembershipParticipant(error) {
  return error instanceof BotApiError
    && Number(error.code) === 400
    && /PARTICIPANT_ID_INVALID/i.test(String(error.description || error.message || ''));
}

async function loadBroadcastOutcome(job, index) {
  const chunkIndex = Math.floor(index / BROADCAST_RESULT_CHUNK_SIZE);
  const chunk = await loadBroadcast(broadcastOutcomeNamespace(job.jobId, chunkIndex));
  const recordIndex = index % BROADCAST_RESULT_CHUNK_SIZE;
  return Array.isArray(chunk?.records) ? chunk.records[recordIndex] || null : null;
}

async function persistPendingBroadcastOutcomes(job) {
  const outcomes = Array.isArray(job.pendingOutcomes) ? job.pendingOutcomes : [];
  if (!outcomes.length) return;

  const firstIndex = Math.max(0, Number(job.resultCount) || 0);
  const chunks = new Map();
  for (let offset = 0; offset < outcomes.length; offset += 1) {
    const index = firstIndex + offset;
    const chunkIndex = Math.floor(index / BROADCAST_RESULT_CHUNK_SIZE);
    const recordIndex = index % BROADCAST_RESULT_CHUNK_SIZE;
    const namespace = broadcastOutcomeNamespace(job.jobId, chunkIndex);
    if (!chunks.has(chunkIndex)) {
      const chunk = await loadBroadcast(namespace) || { records: [] };
      if (!Array.isArray(chunk.records)) throw new Error('BROADCAST_OUTCOME_CHUNK_INVALID');
      chunks.set(chunkIndex, { namespace, chunk });
    }

    const chunk = chunks.get(chunkIndex).chunk;
    const outcome = outcomes[offset];
    const existing = chunk.records[recordIndex];
    if (existing) {
      if (Number(existing[0]) !== Number(outcome[0]) || existing[1] !== outcome[1]) {
        throw new Error('BROADCAST_OUTCOME_CONFLICT');
      }
    } else {
      if (chunk.records.length !== recordIndex) throw new Error('BROADCAST_OUTCOME_SEQUENCE_INVALID');
      chunk.records.push(outcome);
    }
  }

  for (const { namespace, chunk } of chunks.values()) {
    await saveBroadcast(namespace, chunk);
  }
  job.resultCount = firstIndex + outcomes.length;
  job.pendingOutcomes = [];
}

function broadcastOutcomeReason(code) {
  const labels = {
    BOT_ACCOUNT: 'حساب بوت؛ مستثنى من الإذاعات',
    BOT_BLOCKED: 'المستخدم حظر البوت',
    USER_DEACTIVATED: 'حساب المستخدم معطل',
    BOT_REMOVED_FROM_CHAT: 'البوت لم يعد عضواً في المحادثة',
    MISSING_SEND_PERMISSION: 'البوت لا يملك صلاحية الإرسال في المحادثة',
    DESTINATION_UNAVAILABLE: 'المحادثة غير موجودة أو غير متاحة للبوت',
    BOT_TO_BOT_DISABLED: 'Telegram عطّل المراسلة بين البوتات',
    TELEGRAM_REJECTED: 'رفض Telegram الرسالة',
    MEMBERSHIP_CHECK_FAILED: 'تعذر التحقق من عضوية القناة الرسمية؛ لم تُرسل رسالة خاصة',
    NETWORK_TIMEOUT: 'انتهت مهلة الاتصال؛ نتيجة الإرسال غير محسومة',
    NETWORK_ERROR: 'خطأ اتصال؛ نتيجة الإرسال غير محسومة',
    OUTCOME_UNKNOWN: 'تعذر تأكيد نتيجة الإرسال؛ لم نكرر الإرسال',
  };
  return labels[String(code || '')] || 'سبب غير مصنف';
}

function broadcastOutcomeRetryAction(record) {
  if (record[1] === 'skipped' && record[3] === 'MEMBERSHIP_CHECK_FAILED') {
    return 'لا في هذه الحملة؛ يُعاد فحص العضوية في حملة لاحقة';
  }
  if (record[1] === 'failed') {
    if (record[3] === 'BOT_TO_BOT_DISABLED') return 'لا؛ حساب البوت مستثنى من الإذاعة';
    return 'مستبعد لاحقاً؛ يُعاد إدراجه بعد تفاعل خاص جديد أو استعادة صلاحية المحادثة';
  }
  if (record[1] === 'uncertain') {
    return 'لا في هذه الحملة؛ قد تُعاد لاحقاً مع احتمال التكرار';
  }
  return 'لا تنطبق';
}

async function broadcastReportPage(job, start) {
  const end = Math.min(Number(job.resultCount || 0), start + BROADCAST_REPORT_PAGE_SIZE);
  const records = [];
  let chunkIndex = -1;
  let chunkRecords = [];
  for (let index = start; index < end; index += 1) {
    const nextChunkIndex = Math.floor(index / BROADCAST_RESULT_CHUNK_SIZE);
    if (nextChunkIndex !== chunkIndex) {
      const chunk = await loadBroadcast(broadcastOutcomeNamespace(job.jobId, nextChunkIndex));
      chunkRecords = Array.isArray(chunk?.records) ? chunk.records : [];
      chunkIndex = nextChunkIndex;
    }
    const record = chunkRecords[index % BROADCAST_RESULT_CHUNK_SIZE];
    if (!Array.isArray(record) || !safeBroadcastChatId(record[0])) {
      throw new Error('BROADCAST_OUTCOME_MISSING');
    }
    records.push(record);
  }
  const lines = [
    'تفاصيل المستخدمين والقنوات والمجموعات التي تعذر الإرسال إليها أو التحقق منها أو كانت النتيجة غير مؤكدة',
    'Chat/User ID\tالنوع\tالحالة\tالسبب\tTelegram code\tالتفصيل\tإعادة المحاولة / الإجراء',
    ...records.map((record) => [
      Number(record[0]),
      Number(record[0]) < 0
        ? 'قناة/مجموعة'
        : ['BOT_ACCOUNT', 'BOT_TO_BOT_DISABLED'].includes(record[3]) ? 'بوت' : 'مستخدم',
      record[1] === 'failed' ? 'تعذر الإرسال'
        : record[1] === 'skipped' ? 'لم تُرسل' : 'نتيجة غير مؤكدة',
      broadcastOutcomeReason(record[3]),
      record[2] == null ? '—' : String(record[2]),
      String(record[4] || ''),
      broadcastOutcomeRetryAction(record),
    ].join('\t')),
  ];
  return { bytes: new TextEncoder().encode(lines.join('\n')), end };
}

async function deleteBroadcastOutcomeChunk(jobId, chunkIndex) {
  await db.delete(legacyStates)
    .where(eq(legacyStates.namespace, broadcastOutcomeNamespace(jobId, chunkIndex)))
    .run();
}

async function completeBroadcastReport(job, jobNamespace) {
  const active = await loadBroadcast(BROADCAST_ACTIVE_NAMESPACE);
  if (active?.jobId !== job.jobId) return false;
  const resultCount = Math.max(0, Number(job.resultCount) || 0);
  const cursor = Math.max(0, Number(job.reportCursor) || 0);

  if (cursor >= resultCount) {
    if (!job.completionNoticeSent) {
      const completionText = job.finalStatus === 'cancelled'
        ? '\n\nأُوقفت الإذاعة قبل معالجة كل الوجهات.'
        : job.finalStatus === 'failed'
          ? '\n\nتوقفت الإذاعة قبل اكتمال الجمهور؛ راجع سبب التوقف أعلاه.'
          : resultCount
            ? '\n\nاكتملت محاولات الإرسال. أُرسلت ملفات تفاصيل الأخطاء أعلاه.'
            : '\n\nاكتملت محاولات الإرسال لكل المستلمين المؤهلين.';
      await api.sendMessage({
        chat_id: job.actorId,
        text: broadcastReport(job) + completionText,
      });
      job.completionNoticeSent = true;
    }
    await sendBroadcastControl(
      job,
      'inactive',
      Math.max(Date.now(), Number(job.broadcastControlVersion || 0) + 1),
    );
    job.status = 'done';
    await saveBroadcast(jobNamespace, job);
    await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
      jobId: job.jobId,
      actorId: job.actorId,
      status: 'done',
    });
    return true;
  }

  const page = await broadcastReportPage(job, cursor);
  const firstPage = !job.reportSummarySent;
  await api.sendDocument({
    chat_id: job.actorId,
    document: new InputFile(
      page.bytes,
      'broadcast_' + String(job.jobId) + '_results_' + String(cursor + 1) + '.txt',
      { type: 'text/plain' },
    ),
    ...(firstPage ? { caption: broadcastReport(job) } : {
      caption: 'تفاصيل نتائج الإذاعة · المستخدمون ' + (cursor + 1) + '–' + page.end,
    }),
  });

  job.reportSummarySent = true;
  job.reportCursor = page.end;
  await saveBroadcast(jobNamespace, job);
  const chunksToDelete = job.reportCursor >= resultCount
    ? Math.ceil(page.end / BROADCAST_RESULT_CHUNK_SIZE)
    : Math.floor(page.end / BROADCAST_RESULT_CHUNK_SIZE);
  for (let index = 0; index < chunksToDelete; index += 1) {
    try {
      await deleteBroadcastOutcomeChunk(job.jobId, index);
    } catch (error) {
      console.warn('Could not remove delivered broadcast report chunk', error?.name || 'Error');
    }
  }
  if (job.reportCursor >= resultCount) {
    await saveBroadcast(jobNamespace, job);
    return completeBroadcastReport(job, jobNamespace);
  }
  return true;
}

function copyableBroadcastMessage(message) {
  const contentFields = [
    'text', 'rich_message', 'photo', 'video', 'animation', 'audio', 'voice', 'video_note',
    'document', 'sticker', 'contact', 'location', 'venue', 'poll', 'dice', 'game',
  ];
  return contentFields.some((field) => message?.[field] != null);
}

async function logBroadcastError(scope, error, context) {
  try {
    await logError(scope, error, context);
  } catch (loggingError) {
    console.warn('Could not report developer broadcast failure', loggingError?.name || 'Error');
  }
}

async function tryCompleteBroadcastReport(job, jobNamespace, stamp = now()) {
  try {
    await persistPendingBroadcastOutcomes(job);
    await saveBroadcast(jobNamespace, job);
    return await completeBroadcastReport(job, jobNamespace);
  } catch (error) {
    await logBroadcastError('developer.broadcast.report', error, {
      userId: job.actorId,
      chatId: job.actorId,
      extra: 'job_id=' + String(job.jobId)
        + '; report_cursor=' + Number(job.reportCursor || 0),
    });
    job.reportAttempts = Number(job.reportAttempts || 0) + 1;
    job.reportRetryAt = stamp + broadcastRetrySeconds(error);
    await saveBroadcast(jobNamespace, job);
    return true;
  }
}

function broadcastRetrySeconds(error) {
  const direct = Number(error?.parameters?.retry_after
    ?? error?.response?.parameters?.retry_after
    ?? error?.retry_after);
  if (Number.isSafeInteger(direct) && direct > 0) return Math.min(3600, direct);
  const match = String(error?.description || error?.message || '')
    .match(/retry after\s+(\d+)/i);
  return match ? Math.min(3600, Math.max(1, Number(match[1]))) : 60;
}

function isBroadcastRateLimit(error) {
  return Number(error?.code) === 429
    || /too many requests|retry after/i.test(String(error?.description || error?.message || ''));
}

function isInvalidBroadcastSource(error) {
  return Number(error?.code) === 400
    && /message to copy not found|message_id_invalid|message can't be copied|message can not be copied/i
      .test(String(error?.description || error?.message || ''));
}

async function retryBroadcastControlStop(jobId, tickMinute) {
  const lock = await acquireLock('developer:broadcast');
  if (!lock) return false;
  try {
    const active = await loadBroadcast(BROADCAST_ACTIVE_NAMESPACE);
    if (active?.jobId !== jobId) return false;
    const namespace = broadcastJobNamespace(jobId);
    const job = await loadBroadcast(namespace);
    if (!job || !['done', 'failed', 'cancelled'].includes(job.status)
        || tickMinute <= Number(job.lastControlRetryMinute || 0)) return false;

    job.lastControlRetryMinute = tickMinute;
    await saveBroadcast(namespace, job);
    try {
      await sendBroadcastControl(
        job,
        'inactive',
        Math.max(Date.now(), Number(job.broadcastControlVersion || 0) + 1),
      );
    } catch (error) {
      await logBroadcastError('developer.broadcast.control', error, {
        userId: job.actorId,
        chatId: BROADCAST_CONTROL_CHAT_ID,
        extra: 'job_id=' + String(job.jobId) + '; status=inactive',
      });
    }
    return true;
  } finally {
    await releaseLock(lock);
  }
}

export async function runDeveloperBroadcastTick(minute = Math.floor(Date.now() / 60000)) {
  const tickMinute = Number(minute);
  if (!Number.isSafeInteger(tickMinute) || tickMinute < 1) return false;
  const current = await activeBroadcast();
  if (!current) return false;
  if (['done', 'failed', 'cancelled'].includes(current.job.status)) {
    return retryBroadcastControlStop(current.job.jobId, tickMinute);
  }
  if (!['running', 'report_pending'].includes(current.job.status)) return false;

  const lock = await acquireLock('developer:broadcast');
  if (!lock) return false;

  try {
    const activeState = await loadBroadcast(BROADCAST_ACTIVE_NAMESPACE);
    if (activeState?.jobId !== current.active.jobId) return false;
    const jobNamespace = broadcastJobNamespace(current.active.jobId);
    const job = await loadBroadcast(jobNamespace);
    if (
      !job
      || !['running', 'report_pending'].includes(job.status)
      || tickMinute <= Number(job.lastTickMinute || 0)
    ) return false;

    job.lastTickMinute = tickMinute;
    const stamp = now();
    if (Array.isArray(job.pendingOutcomes) && job.pendingOutcomes.length) {
      await persistPendingBroadcastOutcomes(job);
      await saveBroadcast(jobNamespace, job);
    }
    if (job.status === 'report_pending') {
      if (Number(job.reportRetryAt || 0) > stamp) {
        await saveBroadcast(jobNamespace, job);
        return true;
      }
      return tryCompleteBroadcastReport(job, jobNamespace, stamp);
    }
    if (Number(job.retryAt || 0) > stamp) {
      await saveBroadcast(jobNamespace, job);
      return true;
    }

    const inFlightUserId = positiveSafeInteger(job.inFlightUserId);
    const inFlightChatId = safeBroadcastChatId(job.inFlightChatId);
    const inFlightId = inFlightUserId || (inFlightChatId < 0 ? inFlightChatId : 0);
    if (inFlightId) {
      let outcome = await loadBroadcastOutcome(job, Number(job.resultCount) || 0);
      const hasPersistedOutcome = Array.isArray(outcome) && Number(outcome[0]) === inFlightId;
      if (!hasPersistedOutcome) {
        const error = job.inFlightError || {};
        outcome = [
          inFlightId,
          'uncertain',
          Number.isSafeInteger(Number(error.apiCode)) ? Number(error.apiCode) : null,
          String(error.reason || 'OUTCOME_UNKNOWN'),
          String(error.detail || ''),
        ];
        job.pendingOutcomes = Array.isArray(job.pendingOutcomes) ? job.pendingOutcomes : [];
        job.pendingOutcomes.push(outcome);
        await persistPendingBroadcastOutcomes(job);
      } else {
        job.resultCount = Math.max(0, Number(job.resultCount) || 0) + 1;
      }
      if (outcome[1] === 'failed') {
        job.failed = Number(job.failed || 0) + 1;
      } else {
        job.uncertain = Number(job.uncertain || 0) + 1;
      }
      job.attempted = Number(job.attempted || 0) + 1;
      if (inFlightUserId) job.cursor = Math.max(Number(job.cursor) || 0, inFlightUserId);
      else job.chatCursor = inFlightChatId;
      job.inFlightUserId = null;
      job.inFlightChatId = null;
      job.inFlightError = null;
      job.retryAt = 0;
      await saveBroadcast(jobNamespace, job);
    }

    const cursor = Number.isSafeInteger(Number(job.cursor)) ? Math.max(0, Number(job.cursor)) : 0;
    const maxUserId = positiveSafeInteger(job.maxUserId);
    const minChatId = safeBroadcastChatId(job.minChatId);
    const chatCursor = Number.isSafeInteger(Number(job.chatCursor))
      ? Number(job.chatCursor)
      : 0;
    const recipients = [];
    if (minChatId < 0 && chatCursor > minChatId) {
      const chats = await db.all(sql.raw(
        `SELECT chats.chat_id, chats.title, chats.type
         FROM developer_broadcast_chats chats
         WHERE chats.chat_id < ${chatCursor}
           AND chats.chat_id >= ${minChatId}
           AND chats.discovered_at <= ${Number(job.startedAt)}
           AND NOT EXISTS (
             SELECT 1 FROM developer_broadcast_exclusions exclusions
             WHERE exclusions.destination_id = chats.chat_id
               AND exclusions.excluded_at >= chats.discovered_at
           )
         ORDER BY chats.chat_id DESC LIMIT ${BROADCAST_BATCH_SIZE}`,
      ));
      for (const chat of chats || []) {
        const chatId = safeBroadcastChatId(chat?.chat_id);
        if (chatId < 0) {
          recipients.push({
            id: chatId,
            type: 'chat',
            title: String(chat?.title || chatId),
          });
        }
      }
    }

    const userLimit = BROADCAST_BATCH_SIZE - recipients.length;
    if (userLimit > 0 && cursor < maxUserId) {
      const users = await db.all(sql.raw(
        `WITH audience AS (
           SELECT user_id FROM usage_users WHERE user_id > 0
           UNION SELECT user_id FROM editor_subscriptions WHERE user_id > 0
           UNION SELECT user_id FROM golden_claims WHERE user_id > 0
           UNION SELECT owner_id AS user_id FROM rich_pages WHERE owner_id > 0
           UNION SELECT user_id FROM editor_sessions WHERE user_id > 0
         )
         SELECT audience.user_id FROM audience
         WHERE audience.user_id > ${cursor}
           AND audience.user_id <= ${maxUserId}
           AND NOT EXISTS (
             SELECT 1 FROM developer_broadcast_exclusions exclusions
             LEFT JOIN usage_users excluded_users
               ON excluded_users.user_id = audience.user_id
             WHERE exclusions.destination_id = audience.user_id
               AND (
                 exclusions.reason_code = 'BOT_ACCOUNT'
                 OR COALESCE(excluded_users.private_seen_at, 0) <= exclusions.excluded_at
                 OR COALESCE(excluded_users.private_seen_at, 0) > ${Number(job.startedAt)}
               )
           )
         ORDER BY audience.user_id ASC LIMIT ${userLimit}`,
      ));
      for (const user of users || []) {
        const userId = positiveSafeInteger(user?.user_id);
        if (userId > cursor && userId <= maxUserId) {
          recipients.push({ id: userId, type: 'user' });
        }
      }
    }

    if (!recipients?.length) {
      job.status = 'report_pending';
      job.finalStatus = 'done';
      job.completedAt = stamp;
      job.retryAt = 0;
      await saveBroadcast(jobNamespace, job);
      await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
        jobId: current.active.jobId,
        actorId: job.actorId,
        status: 'report_pending',
      });
      return tryCompleteBroadcastReport(job, jobNamespace, stamp);
    }

    for (const recipient of recipients) {
      const destinationId = safeBroadcastChatId(recipient.id);
      if (!destinationId || (recipient.type === 'user'
          && (destinationId <= Number(job.cursor || 0) || destinationId > maxUserId))) {
        continue;
      }

      if (recipient.type === 'user') {
        let membership;
        try {
          membership = await api.getChatMember({
            chat_id: BROADCAST_MEMBERSHIP_CHANNEL,
            user_id: destinationId,
          });
        } catch (error) {
          if (isBroadcastRateLimit(error)) {
            job.retryAt = stamp + broadcastRetrySeconds(error);
            job.rateLimited = Number(job.rateLimited || 0) + 1;
            await saveBroadcast(jobNamespace, job);
            return true;
          }
          if (isInvalidBroadcastMembershipParticipant(error)) {
            membership = { status: 'left' };
          } else {
            await logBroadcastError('developer.broadcast.membership', error, {
              userId: destinationId,
              chatId: job.actorId,
              extra: 'membership_channel=' + BROADCAST_MEMBERSHIP_CHANNEL,
            });
            if (isTerminalBroadcastDestinationError(error)) {
              job.status = 'report_pending';
              job.finalStatus = 'failed';
              job.failureReason = 'membership_check_failed';
              job.completedAt = stamp;
              await saveBroadcast(jobNamespace, job);
              await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
                jobId: current.active.jobId,
                actorId: job.actorId,
                status: 'report_pending',
              });
              return tryCompleteBroadcastReport(job, jobNamespace, stamp);
            }
            job.retryAt = stamp + 60;
            await saveBroadcast(jobNamespace, job);
            return true;
          }
        }

        const membershipStatus = String(membership?.status?.value || membership?.status || '');
        if (!['creator', 'administrator', 'member', 'restricted', 'left', 'kicked'].includes(membershipStatus)) {
          const error = new Error('BROADCAST_MEMBERSHIP_STATUS_INVALID');
          await logBroadcastError('developer.broadcast.membership', error, {
            userId: destinationId,
            chatId: job.actorId,
            extra: 'membership_channel=' + BROADCAST_MEMBERSHIP_CHANNEL,
          });
          job.status = 'report_pending';
          job.finalStatus = 'failed';
          job.failureReason = 'membership_check_failed';
          job.completedAt = stamp;
          await saveBroadcast(jobNamespace, job);
          await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
            jobId: current.active.jobId,
            actorId: job.actorId,
            status: 'report_pending',
          });
          return tryCompleteBroadcastReport(job, jobNamespace, stamp);
        }
        if (isBroadcastChannelMember(membership)) {
          job.cursor = destinationId;
          job.skippedSubscribers = Number(job.skippedSubscribers || 0) + 1;
          job.attempted = Number(job.attempted || 0) + 1;
          await saveBroadcast(jobNamespace, job);
          continue;
        }
      }

      if (recipient.type === 'user') job.inFlightUserId = destinationId;
      else job.inFlightChatId = destinationId;
      job.inFlightError = null;
      await saveBroadcast(jobNamespace, job);
      try {
        await api.copyMessage({
          chat_id: destinationId,
          from_chat_id: job.sourceChatId,
          message_id: job.sourceMessageId,
        });
        if (recipient.type === 'user') job.cursor = destinationId;
        else job.chatCursor = destinationId;
        job.sent = Number(job.sent || 0) + 1;
        job.inFlightUserId = null;
        job.inFlightChatId = null;
        job.inFlightError = null;
        job.retryAt = 0;
      } catch (error) {
        if (isInvalidBroadcastSource(error)) {
          await logBroadcastError('developer.broadcast.source', error, {
            userId: job.actorId,
            chatId: job.actorId,
            extra: 'source_message_id=' + Number(job.sourceMessageId || 0),
          });
          job.status = 'report_pending';
          job.finalStatus = 'failed';
          job.inFlightUserId = null;
          job.inFlightChatId = null;
          job.inFlightError = null;
          job.completedAt = stamp;
          await saveBroadcast(jobNamespace, job);
          await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
            jobId: current.active.jobId,
            actorId: job.actorId,
            status: 'report_pending',
          });
          return tryCompleteBroadcastReport(job, jobNamespace, stamp);
        }
        if (isBroadcastRateLimit(error)) {
          job.inFlightUserId = null;
          job.inFlightChatId = null;
          job.inFlightError = null;
          job.retryAt = stamp + broadcastRetrySeconds(error);
          job.rateLimited = Number(job.rateLimited || 0) + 1;
          await saveBroadcast(jobNamespace, job);
          return true;
        }
        if (isTerminalBroadcastDestinationError(error)) {
          const outcome = broadcastOutcome(destinationId, 'failed', error);
          await excludeBroadcastDestination(
            destinationId,
            recipient.type,
            outcome[3],
            outcome[4],
          );
          job.pendingOutcomes = Array.isArray(job.pendingOutcomes) ? job.pendingOutcomes : [];
          job.pendingOutcomes.push(outcome);
          if (recipient.type === 'user') job.cursor = destinationId;
          else job.chatCursor = destinationId;
          job.failed = Number(job.failed || 0) + 1;
          job.inFlightUserId = null;
          job.inFlightChatId = null;
          job.inFlightError = null;
          job.retryAt = 0;
        } else {
          await logBroadcastError('developer.broadcast.delivery', error, {
            userId: recipient.type === 'user' ? destinationId : job.actorId,
            chatId: job.actorId,
            extra: 'source_message_id=' + Number(job.sourceMessageId || 0),
          });
          const outcome = broadcastOutcome(destinationId, 'uncertain', error);
          job.inFlightError = {
            apiCode: outcome[2],
            reason: outcome[3],
            detail: outcome[4],
          };
          job.retryAt = stamp + 60;
          await saveBroadcast(jobNamespace, job);
          return true;
        }
      }
      job.attempted = Number(job.attempted || 0) + 1;
      await saveBroadcast(jobNamespace, job);
    }
    await persistPendingBroadcastOutcomes(job);
    await saveBroadcast(jobNamespace, job);
    return true;
  } finally {
    await releaseLock(lock);
  }
}

export async function openDeveloperPanel(message) {
  const userId = message?.from?.id;
  const chatId = message?.chat?.id;
  if (!userId || !chatId) return true;
  if (message.chat.type !== 'private') {
    await api.sendMessage({
      chat_id: chatId,
      text: 'لحماية النسخ الاحتياطية والإعدادات، افتح المحادثة الخاصة مع البوت واستخدم /dev هناك.',
    });
    return true;
  }

  if (!developerAccessConfigured()) {
    await api.sendMessage({
      chat_id: chatId,
      text: 'لوحة المطور تحتاج إضافة Telegram ID للمطور في lib/developer-access.js.\n\nTelegram ID مالك: ' + userId,
    });
    return true;
  }
  if (!isDeveloper(userId)) return true;

  await clearState(userId);
  await sendPanel(
    chatId,
    PANEL_HOME_TEXT,
    PANEL_HOME_ACTIONS,
    null,
    false,
  );
  return true;
}

async function sendPendingNotice(chatId, panelChatId, panelMessageId, text, state) {
  if (panelChatId && panelMessageId) {
    const cancelCallback = {
      waiting_error_log_channel: 'dev:errorlog:cancel',
      waiting_broadcast_message: 'dev:broadcast:cancel-input',
      waiting_import: 'dev:import:cancel',
      waiting_bot_inline_placeholder: 'dev:botsettings:placeholder:cancel',
      waiting_contributor: 'dev:contributors:cancel',
      waiting_beta_user: 'dev:beta:cancel',
    }[state];
    await sendPanel(
      panelChatId,
      text,
      cancelCallback
        ? [{ text: '❌ إلغاء الإدخال', callback_data: cancelCallback, style: 'danger' }]
        : [],
      panelMessageId,
      false,
    );
    return;
  }
  await api.sendMessage({ chat_id: chatId, text });
}

export async function handleDeveloperPendingMessage(message) {
  const userId = message?.from?.id;
  if (!userId || !developerAccessConfigured() || !isDeveloper(userId)) return false;

  const state = await getState(userId);
  if (!state) return false;

  const chatId = message.chat?.id;
  if (!chatId) return true;
  if (message.chat.type !== 'private') return false;

  const savedPanelChatId = Number(state.summary?.panelChatId || 0) || null;
  const waitingPanelChatId = savedPanelChatId === Number(chatId) ? chatId : null;
  const waitingPanelMessageId = waitingPanelChatId
    ? Number(state.summary?.panelMessageId || 0) || null
    : null;

  if (state.state === 'waiting_beta_user') {
    const raw = String(message.text || '').trim();
    const targetId = /^\d{1,15}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'أرسل Telegram ID موجباً فقط، مثل:\n123456789',
        state.state,
      );
      return true;
    }
    await addBetaUser(targetId, userId);
    await clearState(userId);
    await showBetaPanel({
      message: { message_id: waitingPanelMessageId },
    }, waitingPanelChatId || chatId);
    return true;
  }

  if (state.state === 'waiting_bot_inline_placeholder') {
    const placeholder = String(message.text || '').trim();
    const length = [...placeholder].length;
    if (Number(chatId) !== Number(userId) || length < 1 || length > 64) {
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'أرسل نصًا من 1 إلى 64 حرفًا في محادثتك الخاصة، أو ألغِ العملية.',
        state.state,
      );
      return true;
    }
    try {
      const result = await api.setMySettings({ inline_query_placeholder: placeholder });
      if (result !== true) throw new Error('Telegram did not confirm the inline query placeholder update.');
    } catch (error) {
      console.warn('Could not update Telegram inline query placeholder', error);
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        withSupportContact('تعذر تحديث نص البحث: ' + String(error?.description || error?.message || error), 300),
        state.state,
      );
      return true;
    }
    await clearState(userId);
    try {
      const bot = await api.getMe();
      await renderBotSettings(
        waitingPanelChatId || chatId,
        waitingPanelMessageId,
        bot,
      );
    } catch (error) {
      console.warn('Updated inline query placeholder but could not refresh bot settings', error);
      await sendPanel(
        waitingPanelChatId || chatId,
        '✅ تم تحديث نص البحث، لكن تعذر تحديث بقية الحالات من Telegram. افتح الإعدادات من جديد للتحقق.',
        [{ text: '⚙️ إعدادات Telegram', callback_data: 'dev:botsettings', style: 'primary' }],
        waitingPanelMessageId,
      );
    }
    return true;
  }

  if (state.state === 'waiting_contributor') {
    const raw = String(message.text || '').trim();
    let idText = '';
    let name = '';
    if (raw.includes('|')) {
      const parts = raw.split('|');
      idText = String(parts.shift() || '').trim();
      name = parts.join('|').trim();
    } else {
      const match = raw.match(/^(\d+)(?:\s+(.+))?$/);
      if (match) {
        idText = match[1];
        name = String(match[2] || '').trim();
      }
    }
    const id = Number(idText);
    if (!Number.isSafeInteger(id) || id <= 0) {
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'أرسل المساهمة بهذا الشكل:\n123456789 | اسم المساهم\nأو:\n123456789 اسم المساهم',
        state.state,
      );
      return true;
    }
    if ([...name].length > 64) {
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'اسم المساهم طويل جداً. الحد الأقصى 64 حرفاً.',
        state.state,
      );
      return true;
    }
    const entries = await contributorEntries();
    if (entries.some((entry) => entry.id === id)) {
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'هذا المساهم موجود بالفعل.',
        state.state,
      );
      return true;
    }
    if (entries.length >= CONTRIBUTOR_LIMIT) {
      await clearState(userId);
      await sendPendingNotice(
        chatId,
        waitingPanelChatId,
        waitingPanelMessageId,
        'تم الوصول إلى الحد الأقصى للمساهمين المسجلين.',
        state.state,
      );
      return true;
    }
    entries.push({ id, name: name.slice(0, 64) });
    await saveContributorEntries(entries);
    await clearState(userId);
    await showContributorPanel({
      message: {
        message_id: waitingPanelMessageId,
      },
    }, waitingPanelChatId || chatId);
    return true;
  }

  if (state.state === 'waiting_error_log_channel') {
    const target = String(message.text || '').trim();
    if (!target) {
      const text = 'أرسل ID القناة مثل -1001234567890 أو @username لقناة عامة.';
      await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId, text, state.state);
      return true;
    }
    try {
      const config = await configureErrorLogChannel(target);
      await clearState(userId);
      const label = config.username ? '@' + config.username : String(config.chatId);
      await sendPanel(
        waitingPanelChatId || chatId,
        '✅ تم ربط قناة سجل الأخطاء.\n\nالقناة: ' + config.title + '\nالمعرف: ' + label,
        [
          { text: '🧪 اختبار', callback_data: 'dev:errorlog:test', style: 'primary' },
          { text: 'تعطيل', callback_data: 'dev:errorlog:disable', style: 'danger' },
        ],
        waitingPanelMessageId,
      );
    } catch (error) {
      await sendPanel(
        waitingPanelChatId || chatId,
        withSupportContact('❌ تعذر ربط القناة.\n\n' + String(error?.message || error)),
        [
          { text: 'إعادة المحاولة', callback_data: 'dev:errorlog:set', style: 'primary' },
          { text: 'إلغاء', callback_data: 'dev:errorlog:cancel', style: 'danger' },
        ],
        waitingPanelMessageId,
        false,
      );
    }
    return true;
  }

  if (state.state === 'waiting_broadcast_message') {
    if (Number(chatId) !== Number(userId)) {
      await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId,
        'أرسل رسالة الإذاعة في محادثتك الخاصة مع البوت.', state.state);
      return true;
    }
    const sourceMessageId = Number(message.message_id);
    if (!Number.isSafeInteger(sourceMessageId) || sourceMessageId <= 0
      || !copyableBroadcastMessage(message)) {
      await logBroadcastError(
        'developer.broadcast.source',
        new Error('BROADCAST_SOURCE_UNSUPPORTED: message has no copyable content field'),
        {
          userId,
          chatId,
          extra: 'source_message_id=' + (Number.isSafeInteger(sourceMessageId) ? sourceMessageId : 0)
            + '; forward_origin=' + String(message?.forward_origin?.type || 'none'),
        },
      );
      await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId,
        'أرسل نصاً منسقاً أو حوّل رسالة نصية/وسائط قابلة للنسخ؛ لا تقبل رسائل الخدمة.',
        state.state);
      return true;
    }

    let copied;
    try {
      copied = await api.copyMessage({
        chat_id: chatId,
        from_chat_id: chatId,
        message_id: sourceMessageId,
        disable_notification: true,
      });
    } catch (error) {
      console.warn('Broadcast source message cannot be copied', error?.code || error?.name || 'Error');
      await logBroadcastError('developer.broadcast.source', error, {
        userId,
        chatId,
        extra: 'source_message_id=' + sourceMessageId
          + '; forward_origin=' + String(message?.forward_origin?.type || 'none'),
      });
      await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId,
        'تعذر نسخ هذه الرسالة المحوّلة. أرسلها من جديد أو اختر نصاً أو وسائط قابلة للنسخ.',
        state.state);
      return true;
    }
    if (Number.isSafeInteger(Number(copied?.message_id))
      && Number(copied.message_id) > 0
      && Number(copied.message_id) !== sourceMessageId) {
      try {
        await api.deleteMessage({ chat_id: chatId, message_id: Number(copied.message_id) });
      } catch (error) {
        console.warn('Could not remove temporary broadcast source check', error?.code || error?.name || 'Error');
        await logBroadcastError('developer.broadcast.source_cleanup', error, {
          userId,
          chatId,
          extra: 'source_message_id=' + sourceMessageId
            + '; copied_message_id=' + Number(copied.message_id),
        });
      }
    }

    const audience = await broadcastAudienceSummary();
    if (!audience.total) {
      await clearState(userId);
      await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId,
        'لا توجد حسابات مستخدمين مسجلة للإذاعة.', state.state);
      return true;
    }
    await setState(userId, 'confirm_broadcast', {
      summary: {
        panelChatId: waitingPanelChatId,
        panelMessageId: waitingPanelMessageId,
        sourceChatId: Number(chatId),
        sourceMessageId,
        targetCount: audience.total,
        userCount: audience.totalUsers,
        chatCount: audience.totalChats,
        privateCount: audience.privateUsers,
      },
    });
    await sendPanel(chatId,
      'وصلت رسالة الإذاعة. سيحافظ Telegram على النص والتنسيق والوسائط عند نسخها.\n\n'
      + 'المستهدفون المعروفون: ' + audience.total.toLocaleString()
      + '\nالمستخدمون الخاص: ' + audience.totalUsers.toLocaleString()
      + '\nالقنوات والمجموعات التي سُجلت بعد التحديث: '
      + audience.totalChats.toLocaleString()
      + '\nبدأوا محادثة خاصة مؤكدة: ' + audience.privateUsers.toLocaleString()
      + '\nسجلات قديمة/غير مؤكدة الخاص: '
      + Math.max(0, audience.totalUsers - audience.privateUsers).toLocaleString()
      + '\nسيُستثنى مشتركو @RichCustomize قبل الإرسال الخاص.'
      + '\nقد تشمل السجلات القديمة من تفاعلوا بالمجموعات فقط؛ ستظهر حالات رفض Telegram في التقرير. '
      + 'تبدأ الدفعات تلقائياً بعد التأكيد، بحد أقصى ' + BROADCAST_BATCH_SIZE + ' وجهة في الدقيقة.',
      [
        { text: '✅ تأكيد الإذاعة', callback_data: 'dev:broadcast:confirm', style: 'danger' },
        { text: '❌ إلغاء', callback_data: 'dev:broadcast:cancel-input' },
      ],
      waitingPanelMessageId,
      false,
    );
    return true;
  }

  if (state.state !== 'waiting_import') return false;

  if (!message.document) {
    await sendPendingNotice(
      chatId,
      waitingPanelChatId,
      waitingPanelMessageId,
      'أرسل ملف ZIP أو JSON كمستند.',
      state.state,
    );
    return true;
  }

  const size = Number(message.document.file_size || 0);
  if (size > MAX_IMPORT_ARCHIVE_BYTES) {
    await sendPendingNotice(
      chatId,
      waitingPanelChatId,
      waitingPanelMessageId,
      'حجم الملف أكبر من الحد المسموح وهو 20MB.',
      state.state,
    );
    return true;
  }

  const fileName = message.document.file_name || 'backup.zip';
  try {
    const bytes = await api.getFileContent(message.document.file_id);
    const prepared = prepareBackupImport(fileName, bytes);
    const panelChatId = Number(state.summary?.panelChatId || 0) || null;
    const panelMessageId = Number(state.summary?.panelMessageId || 0) || null;
    const summary = {
      pageCount: prepared.pageCount,
      ownerCount: prepared.ownerCount,
      stateNames: prepared.stateNames,
      fileNames: prepared.fileNames,
      managedChatCount: prepared.managedChatCount,
      managedPanelCount: prepared.managedPanelCount,
      panelChatId,
      panelMessageId,
    };
    await setState(userId, 'confirm_import', {
      fileId: message.document.file_id,
      fileName,
      summary,
    });
    const confirmationText =
      '✅ الملف صالح وجاهز للاستيراد.\n\n' +
      'الصفحات: ' + prepared.pageCount + '\n' +
      'المستخدمون أصحاب الصفحات: ' + prepared.ownerCount + '\n' +
      'المحادثات المدارة: ' + prepared.managedChatCount + '\n' +
      'لوحات النشر المحفوظة: ' + prepared.managedPanelCount + '\n' +
      'ملفات البيانات الأخرى: ' + prepared.stateNames.length + '\n\n' +
      'الاستيراد يدمج البيانات ويحافظ على page_id وowner_id. حد 12 لن يحذف أي صفحة قديمة.';
    const edited = panelChatId && panelMessageId
      ? await editImportConfirmation(panelChatId, panelMessageId, confirmationText)
      : false;
    if (!edited) {
      await api.sendMessage({
        chat_id: chatId,
        text: confirmationText,
        reply_markup: {
          inline_keyboard: [[
            { text: '✅ تأكيد الاستيراد', callback_data: 'dev:import:confirm', style: 'danger' },
            { text: '❌ إلغاء', callback_data: 'dev:import:cancel' },
          ]],
        },
      });
    }
    try {
      await api.deleteMessage({ chat_id: chatId, message_id: message.message_id });
    } catch (error) {
      console.warn('Could not delete uploaded developer backup message', error?.name || 'Error');
    }
  } catch (error) {
    console.error('Developer import validation failed', error);
    const text = '❌ تعذر قبول الملف:\n' + (error?.message || 'خطأ غير معروف');
    await sendPendingNotice(chatId, waitingPanelChatId, waitingPanelMessageId, text, state.state);
  }
  return true;
}

async function confirmImport(query, chatId) {
  const state = await getState(query.from.id);
  if (!state || state.state !== 'confirm_import' || !state.fileId) {
    await clearState(query.from.id);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: withSupportContact('انتهت صلاحية الملف؛ ارفعه مجددًا.'),
      show_alert: true,
    });
    return;
  }

  const operationLock = await acquireLock('developer:import');
  if (!operationLock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد عملية استيراد قيد التنفيذ.',
      show_alert: true,
    });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'جاري الاستيراد…' });
  try {
    const bytes = await api.getFileContent(state.fileId);
    const prepared = prepareBackupImport(state.fileName || 'backup.zip', bytes);

    // The Serverless DB API does not expose a cross-table transaction primitive.
    // Keep a restorable page snapshot before applying a validated, idempotent import.
    await createPageSnapshot();
    const result = await applyPreparedBackup(prepared);
    await clearState(query.from.id);
    await sendPanel(
      chatId,
      '✅ تم استيراد البيانات بنجاح.\n\n' +
      'الصفحات: ' + result.importedPages + '\n' +
      'المحادثات المدارة: ' + result.importedManagedChats + '\n' +
      'لوحات النشر: ' + result.importedManagedPanels + '\n' +
      'حالات البيانات الأخرى: ' + result.importedStates + '\n' +
      'مستخدمو الإحصائيات المستوردون: ' + result.importedUsageUsers + '\n\n' +
      'تم الحفاظ على page_id وowner_id، ولم تُحذف صفحات بسبب حد 12.\n' +
      'صفحات Mini App محفوظة مباشرة في Telegram Serverless ولا تحتاج مزامنة إلى Cloudflare.',
      [],
      query.message?.message_id || null,
    );
  } catch (error) {
    console.error('Developer import failed', error);
    await sendPanel(
      chatId,
      '❌ فشل الاستيراد:\n' + (error?.message || 'خطأ غير معروف'),
      [],
      query.message?.message_id || null,
    );
  } finally {
    await releaseLock(operationLock);
  }
}

async function exportData(query, chatId) {
  const operationLock = await acquireLock('developer:export');
  if (!operationLock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد عملية تصدير قيد التنفيذ.',
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'جاري تجهيز النسخة…' });
  try {
    const exported = await buildDataExport();
    await api.sendDocument({
      chat_id: chatId,
      document: new InputFile(exported.bytes, exported.filename, { type: 'application/zip' }),
      caption:
        '✅ تم تصدير بيانات البوت.\n' +
        'عدد ملفات البيانات: ' + exported.fileCount + '\n' +
        'حجم ZIP: ' + formatBytes(exported.bytes.length) + '\n\n' +
        'احتفظ بالملف في مكان آمن.',
    });
    await sendPanel(
      chatId,
      '✅ تم تجهيز وإرسال النسخة الاحتياطية.\n\n' +
      'عدد ملفات البيانات: ' + exported.fileCount + '\n' +
      'حجم ZIP: ' + formatBytes(exported.bytes.length),
      [],
      query.message?.message_id || null,
    );
  } catch (error) {
    console.error('Developer export failed', error);
    await sendPanel(
      chatId,
      '❌ تعذر تصدير البيانات.',
      [],
      query.message?.message_id || null,
    );
  } finally {
    await releaseLock(operationLock);
  }
}

async function checkDatabase(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'جاري فحص قاعدة البيانات…' });
  const started = Date.now();
  try {
    const check = await db.get(sql.raw('SELECT 1 AS ok'));
    const latency = Math.max(1, Date.now() - started);
    const pages = await db.$count(richPages);
    const legacy = await db.$count(legacyStates);
    const users = await db.$count(usageUsers);
    const bytes = await databaseSizeBytes();
    await sendPanel(
      chatId,
      '✅ قاعدة Serverless متصلة.\n\n' +
      'الوضع الحالي: Telegram Serverless SQLite\n' +
      'زمن الاستجابة: ' + latency + 'ms\n' +
      'SELECT 1: ' + (Number(check?.ok || 0) === 1 ? 'ناجح' : 'غير متوقع') + '\n' +
      'الصفحات: ' + pages.toLocaleString() + '\n' +
      'مخازن البيانات المرحّلة: ' + legacy.toLocaleString() + '\n' +
      'مستخدمو الإحصائيات: ' + users.toLocaleString() + '\n' +
      'حجم قاعدة البيانات: ' + formatBytes(bytes) + '\n\n' +
      'PostgreSQL/Redis ما عدهن دور هنا؛ قاعدة Serverless نفسها دائمة بين الاستدعاءات.',
      [],
      query.message?.message_id || null,
    );
  } catch (error) {
    console.error('Serverless database check failed', error);
    await sendPanel(
      chatId,
      '❌ فشل فحص قاعدة Serverless.\n\n' + (error?.message || 'خطأ غير معروف'),
      [],
      query.message?.message_id || null,
    );
  }
}

async function showStats(query, chatId) {
  await api.answerCallbackQuery({ callback_query_id: query.id });
  const stamp = now();
  const summary = await usageSummary(stamp);
  let audience=null;
  try { audience=await audienceAndSubscriptionStats(stamp); }
  catch(error) { console.warn('Subscription and reachability statistics unavailable',error); }
  const pageStats = await pageStatistics();
  const dbBytes = await databaseSizeBytes();
  const editorSessionCount = await db.$count(editorSessions);
  const activeEditors = await db.$count(editorSessions, gte(editorSessions.lastActivityAt, stamp - 2 * 60 * 60));
  const broadcast = await activeBroadcast();
  const broadcastProgressSummary = broadcast ? broadcastProgress(broadcast.job) : null;
  const languageText = summary.languages.length
    ? summary.languages.map((item) => item.code + ': ' + item.count).join('، ')
    : '—';
  const oldestCandidates = [summary.oldestSeen, pageStats.oldestPage]
    .filter((value) => Number.isFinite(Number(value)) && Number(value) > 0)
    .map(Number);
  const oldest = oldestCandidates.length ? Math.min(...oldestCandidates) : null;
  const op = summary.operational;

  const blocks = [
    { type: 'heading', text: '📊 بيانات / إحصائيات', size: 3 },
    statTable('👥 المستخدمون', [
      ['الإجمالي المعروف', summary.trackedUsers.toLocaleString()],
      ['بدأوا الخاص مع البوت', Number(summary.privateUsers || 0).toLocaleString()],
      ['سجلات دون إثبات محادثة خاصة', Number(summary.unverifiedPrivateUsers || 0).toLocaleString()],
      ['المتاحون تقديرياً', audience ? Number(audience.estimatedAvailable || 0).toLocaleString() : 'غير متاح'],
      ['تعذر الوصول مؤكداً', audience ? Number(audience.unavailable || 0).toLocaleString() : 'غير متاح'],
      ['قبل تليكرام رسائلهم', audience ? Number(audience.confirmedReachable || 0).toLocaleString() : 'غير متاح'],
      ['لم يُختبر وصولهم', audience ? Number(audience.unverified || 0).toLocaleString() : 'غير متاح'],
      ['لديهم بيانات حساب', summary.profiledUsers.toLocaleString()],
      ['لديهم username', summary.usersWithUsername.toLocaleString()],
      ['نشطون آخر ساعة', summary.active1h.toLocaleString()],
      ['نشطون آخر 24 ساعة', summary.active24h.toLocaleString()],
      ['نشطون آخر 7 أيام', summary.active7d.toLocaleString()],
      ['نشطون آخر 30 يوم', summary.active30d.toLocaleString()],
      ['جدد آخر 24 ساعة', summary.new24h.toLocaleString()],
      ['جدد آخر 7 أيام', summary.new7d.toLocaleString()],
      ['أكثر اللغات', languageText],
      ['إجمالي التفاعلات', summary.events.toLocaleString()],
    ]),
    { type: 'paragraph', text: 'عدد «بدأوا الخاص» يعتمد على تحديثات خاصة منذ تفعيل التتبع؛ السجلات الأقدم لا يمكن تصنيفها بأثر رجعي. المتاحون تقديرياً لا يثبتون قابلية الإرسال حالياً، والقبول لا يثبت قراءة الرسالة.' },
    statTable('📦 الاستحقاقات الفعالة', [
      ['مجاني', Number(audience?.tiers?.free || 0).toLocaleString()],
      ['Plus', Number(audience?.tiers?.plus || 0).toLocaleString()],
      ['Golden Ticket', Number(audience?.tiers?.golden || 0).toLocaleString()],
      ['هدايا Golden Ticket', Number(audience?.tiers?.gift || 0).toLocaleString()],
      ['المطورون', Number(audience?.tiers?.developer || 0).toLocaleString()],
    ]),
    statTable('⚙️ التشغيل والأداء', [
      ['مدة التتبع', formatDuration(stamp - op.startedAt)],
      ['Requests هذه الدقيقة', op.requestsCurrentMinute.toLocaleString()],
      ['متوسط requests/min آخر 5 دقائق', op.requestsPerMinute5m.toFixed(2)],
      ['متوسط الاستجابة آخر 5 دقائق', op.avgResponseMs5m.toFixed(1) + 'ms'],
      ['أعلى استجابة مسجلة', op.maxResponseMs.toFixed(1) + 'ms'],
      ['أخطاء handlers آخر ساعة', op.failuresLastHour.toLocaleString()],
      ['Preview', '✅ ' + op.previewSuccess.toLocaleString() + ' | ❌ ' + op.previewFailed.toLocaleString()],
      ['Publish', '✅ ' + op.publishSuccess.toLocaleString() + ' | ❌ ' + op.publishFailed.toLocaleString()],
      ['Rate-limit events', op.rateLimited.toLocaleString()],
    ]),
    statTable('🗄 قاعدة البيانات', [
      ['الحالة', 'Telegram Serverless SQLite'],
      ['الحجم', formatBytes(dbBytes)],
      ['جلسات المحرر', editorSessionCount.toLocaleString()],
      ['المحررات النشطة (آخر ساعتين)', activeEditors.toLocaleString()],
      ['الصفحات المحفوظة', pageStats.pages.toLocaleString()],
      ['مستخدمون لديهم صفحات', pageStats.owners.toLocaleString()],
      ['الفترة المتاحة', formatTime(oldest) + ' → الآن'],
    ]),
    statTable('📢 إذاعة الرسائل', [
      ['الحالة', broadcast ? (broadcast.job.status === 'running' ? 'قيد الإرسال' : broadcast.job.status) : 'لا توجد إذاعة'],
      ['المستهدفون', Number(broadcast?.job?.total || 0).toLocaleString()],
      ['نسبة المعالجة', broadcast
        ? broadcastProgressSummary.percentage + '% ('
          + broadcastProgressSummary.processed.toLocaleString() + ' / '
          + broadcastProgressSummary.total.toLocaleString() + ')'
        : '—'],
      ['قبلها Telegram', Number(broadcast?.job?.sent || 0).toLocaleString()],
      ['تعذر / غير مؤكد', Number(broadcast?.job?.failed || 0).toLocaleString()
        + ' / ' + Number(broadcast?.job?.uncertain || 0).toLocaleString()],
      ['المتبقي', broadcast
        ? Math.max(0, Number(broadcast.job.total || 0)
          - Number(broadcast.job.sent || 0)
          - Number(broadcast.job.failed || 0)
          - Number(broadcast.job.uncertain || 0)).toLocaleString()
        : '—'],
    ]),
    { type: 'footer', text: 'آخر تحديث: ' + formatTime(stamp) },
  ];

  await sendPanel(chatId, blocks, [
    { text: '📡 حالة الإذاعة', callback_data: 'dev:broadcast:check', style: 'primary' },
    { text: '👥 إحصائيات المستخدمين', callback_data: 'dev:stats:users:0', style: 'primary' },
    { text: '🔄 تحديث', callback_data: 'dev:stats', style: 'primary' },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function showUsers(query, chatId, requestedPage) {
  const result = await usageUsersPage(requestedPage, 10);
  const ownerIds = [...new Set(result.users
    .map(user => Number(user.userId))
    .filter(userId => Number.isSafeInteger(userId) && userId > 0))];
  const pageCounts = ownerIds.length
    ? await db.all(sql.raw(
      'SELECT owner_id, COUNT(*) AS page_count FROM rich_pages '
        + 'WHERE owner_id IN (' + ownerIds.join(',') + ') GROUP BY owner_id',
    ))
    : [];
  const pagesByOwner = new Map(pageCounts.map(row => [
    Number(row.owner_id),
    Number(row.page_count || 0),
  ]));
  const cells = [[
    tableTextCell('#', { header: true, align: 'center' }),
    tableTextCell('المستخدم', { header: true }),
    tableTextCell('النشاط', { header: true, align: 'center' }),
    tableTextCell('التوقيت', { header: true, align: 'center' }),
  ]];

  for (let offset = 0; offset < result.users.length; offset += 1) {
    const user = result.users[offset];
    const pages = pagesByOwner.get(Number(user.userId)) || 0;
    const index = result.page * 10 + offset + 1;
    cells.push([
      tableTextCell(index, { align: 'center' }),
      tableTextCell(
        userLabel(user)
        + '\nID: ' + user.userId
        + '\nاللغة: ' + (user.languageCode || '—')
        + '\nالخاص: ' + (user.privateSeenAt ? 'مثبت' : 'غير مثبت'),
      ),
      tableTextCell(
        'التفاعلات: ' + Number(user.events || 0).toLocaleString()
        + '\nالصفحات: ' + pages,
        { align: 'center' },
      ),
      tableTextCell(
        'أول: ' + formatTime(user.firstSeen)
        + '\nآخر: ' + formatTime(user.lastSeen),
        { align: 'center' },
      ),
    ]);
  }

  const blocks = [
    { type: 'heading', text: '👥 إحصائيات المستخدمين', size: 3 },
    {
      type: 'paragraph',
      text:
        'المستخدمون: ' + result.total.toLocaleString()
        + ' · الصفحة: ' + (result.page + 1) + '/' + (result.maxPage + 1),
    },
  ];
  if (result.users.length) {
    blocks.push({ type: 'table', cells, is_bordered: true, is_compact: false });
  } else {
    blocks.push({ type: 'paragraph', text: 'لا توجد بيانات مستخدمين بعد.' });
  }
  blocks.push({ type: 'footer', text: 'آخر تحديث: ' + formatTime(now()) });

  const buttons = [];
  if (result.page > 0) {
    buttons.push({ text: '⬅️ السابق', callback_data: 'dev:stats:users:' + (result.page - 1), style: 'primary' });
  }
  buttons.push({ text: '📊 الملخص', callback_data: 'dev:stats', style: 'primary' });
  if (result.page < result.maxPage) {
    buttons.push({ text: 'التالي ➡️', callback_data: 'dev:stats:users:' + (result.page + 1), style: 'primary' });
  }
  buttons.push(PANEL_HOME_BUTTON);
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(chatId, blocks, buttons, query.message?.message_id || null);
}

async function createSnapshot(query, chatId) {
  const operationLock = await acquireLock('maintenance:page-snapshot');
  if (!operationLock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد عملية Snapshot قيد التنفيذ.',
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'جاري إنشاء النسخة…' });
  try {
    const snapshot = await createPageSnapshot();
    const drill = await pageSnapshotRestoreDrill();
    await sendPanel(
      chatId,
      '✅ تم إنشاء Snapshot للصفحات.\n' +
      'الصفحات: ' + snapshot.pageCount.toLocaleString() + '\n' +
      'اختبار الاستعادة: ' + (drill.ok ? 'ناجح' : 'يحتاج مراجعة') + '\n' +
      'وقت النسخة: ' + formatTime(snapshot.createdAt),
      [],
      query.message?.message_id || null,
    );
  } catch (error) {
    console.error('Page snapshot failed', error);
    await sendPanel(
      chatId,
      '❌ تعذر إنشاء Snapshot:\n' + (error?.message || 'خطأ غير معروف'),
      [],
      query.message?.message_id || null,
    );
  } finally {
    await releaseLock(operationLock);
  }
}

function staleShowcaseError(error) {
  if (!(error instanceof BotApiError) || Number(error.code) !== 400) return false;
  const text = String(error.description || '').toUpperCase();
  return ['MESSAGE_ID_INVALID', 'MESSAGE_NOT_FOUND', 'MESSAGE TO COPY NOT FOUND', 'MESSAGE_TO_COPY_NOT_FOUND']
    .some((marker) => text.includes(marker));
}

async function refreshShowcase(query, chatId) {
  const operationLock = await acquireLock('maintenance:showcase-refresh');
  if (!operationLock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد عملية تحديث قيد التنفيذ.',
      show_alert: true,
    });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'جاري تحديث قناة المعاينة…' });
  try {
    const payload = await getLegacyState('showcase_channel');
    const channelId = Number(payload?.channel_id || 0);
    const messages = Array.isArray(payload?.messages) ? payload.messages : [];
    if (!channelId) {
      await sendPanel(
        chatId,
        'لا توجد بيانات قناة معاينة مستوردة بعد.',
        [],
        query.message?.message_id || null,
      );
      return;
    }

    const retained = [];
    const temporary = [];
    let removed = 0;
    let failedChecks = 0;

    for (const item of messages) {
      const sourceId = Number(item?.message_id || 0);
      if (!sourceId) continue;
      try {
        const copied = await api.copyMessage({
          chat_id: chatId,
          from_chat_id: channelId,
          message_id: sourceId,
          disable_notification: true,
        });
        retained.push(item);
        if (copied?.message_id) temporary.push(Number(copied.message_id));
      } catch (error) {
        if (staleShowcaseError(error)) removed += 1;
        else {
          retained.push(item);
          failedChecks += 1;
          console.warn('Could not validate showcase message', sourceId, error);
        }
      }
    }

    for (let offset = 0; offset < temporary.length; offset += 100) {
      const batch = temporary.slice(offset, offset + 100);
      if (!batch.length) continue;
      try {
        await api.deleteMessages({ chat_id: chatId, message_ids: batch });
      } catch (error) {
        console.warn('Could not delete temporary showcase validation messages', error);
      }
    }

    await setLegacyState('showcase_channel', {
      ...payload,
      messages: retained,
      updated_at: now(),
    });

    let text =
      '✅ تم تحديث قناة المعاينة.\n\n' +
      'العناصر قبل الفحص: ' + messages.length + '\n' +
      'المحتوى الحالي: ' + retained.length + '\n' +
      'المحذوف من الكاش: ' + removed;
    if (failedChecks) text += '\nتعذر التحقق مؤقتًا من: ' + failedChecks;
    if (!messages.length) text += '\n\nلا يوجد محتوى محفوظ بعد.';
    await sendPanel(chatId, text, [], query.message?.message_id || null);
  } catch (error) {
    console.error('Could not refresh showcase channel cache', error);
    await sendPanel(
      chatId,
      '❌ تعذر تحديث قناة المعاينة. تأكد أن البوت ما زال مشرفًا في القناة.',
      [],
      query.message?.message_id || null,
    );
  } finally {
    await releaseLock(operationLock);
  }
}

async function beginBroadcast(query, chatId) {
  const state = await getState(query.from.id);
  if (!state || state.state !== 'confirm_broadcast') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: withSupportContact('انتهت صلاحية تأكيد الإذاعة؛ ابدأ من جديد.'),
      show_alert: true,
    });
    return;
  }
  const active = await activeBroadcast();
  if (active && ['running', 'report_pending'].includes(active.job.status)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد إذاعة قيد التنفيذ.',
      show_alert: true,
    });
    await sendPanel(chatId, broadcastReport(active.job), [
      ...(active.job.status === 'running'
        ? [{ text: 'إيقاف الإذاعة', callback_data: 'dev:broadcast:cancel:' + active.job.jobId, style: 'danger' }]
        : []),
    ], query.message?.message_id || null);
    return;
  }

  const lock = await acquireLock('developer:broadcast');
  if (!lock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'توجد عملية إذاعة أو استعادة قيد التنفيذ.',
      show_alert: true,
    });
    return;
  }

  try {
    const latestActive = await activeBroadcast();
    if (latestActive && ['running', 'report_pending'].includes(latestActive.job.status)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'بدأت إذاعة أخرى للتو.',
        show_alert: true,
      });
      return;
    }

    const sourceChatId = Number(state.summary?.sourceChatId);
    const sourceMessageId = Number(state.summary?.sourceMessageId);
    if (sourceChatId !== Number(chatId) || sourceChatId !== Number(query.from.id)
      || !Number.isSafeInteger(sourceMessageId) || sourceMessageId <= 0) {
      await clearState(query.from.id);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: withSupportContact('تعذر التحقق من رسالة المصدر؛ أرسلها مجدداً.'),
        show_alert: true,
      });
      return;
    }

    const startedAt = now();
    const audience = await broadcastAudienceSummary(startedAt);
    if (!audience.total || (!audience.maxUserId && !audience.minChatId)) {
      await clearState(query.from.id);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'لا توجد حسابات أو قنوات ومجموعات مسجلة للإذاعة.',
        show_alert: true,
      });
      return;
    }

    if (audience.totalUsers) {
      try {
        await verifyBroadcastMembershipAccess();
      } catch (error) {
        await logBroadcastError('developer.broadcast.membership_access', error, {
          userId: Number(query.from.id),
          chatId: Number(query.from.id),
          extra: 'membership_channel=' + BROADCAST_MEMBERSHIP_CHANNEL,
        });
        await clearState(query.from.id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: withSupportContact('تعذر التحقق من مشتركي قناة @RichCustomize. اجعل البوت مشرفاً فيها ثم ابدأ الإذاعة مجدداً.'),
          show_alert: true,
        });
        return;
      }
    }

    const jobId = Date.now().toString(36) + '_'
      + Number(query.from.id).toString(36) + '_'
      + Math.random().toString(36).slice(2, 8);
    const job = {
      jobId,
      actorId: Number(query.from.id),
      sourceChatId,
      sourceMessageId,
      maxUserId: audience.maxUserId,
      minChatId: audience.minChatId,
      total: audience.total,
      totalUsers: audience.totalUsers,
      totalChats: audience.totalChats,
      privateUsers: audience.privateUsers,
      cursor: 0,
      chatCursor: 0,
      sent: 0,
      failed: 0,
      uncertain: 0,
      skippedSubscribers: 0,
      rateLimited: 0,
      attempted: 0,
      inFlightUserId: null,
      inFlightChatId: null,
      retryAt: 0,
      lastTickMinute: 0,
      status: 'running',
      startedAt,
      broadcastControlVersion: Date.now(),
    };
    await saveBroadcast(broadcastJobNamespace(jobId), job);
    await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
      jobId,
      actorId: Number(query.from.id),
      status: 'running',
    });
    try {
      await sendBroadcastControl(job, 'active', job.broadcastControlVersion);
    } catch (error) {
      await logBroadcastError('developer.broadcast.control', error, {
        userId: Number(query.from.id),
        chatId: BROADCAST_CONTROL_CHAT_ID,
        extra: 'job_id=' + jobId + '; status=active',
      });
      job.status = 'failed';
      job.finalStatus = 'failed';
      job.failureReason = 'broadcast_control_failed';
      job.completedAt = now();
      await saveBroadcast(broadcastJobNamespace(jobId), job);
      await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
        jobId,
        actorId: Number(query.from.id),
        status: 'failed',
      });
      try {
        await sendBroadcastControl(
          job,
          'inactive',
          Math.max(Date.now(), job.broadcastControlVersion + 1),
        );
      } catch (stopError) {
        await logBroadcastError('developer.broadcast.control', stopError, {
          userId: Number(query.from.id),
          chatId: BROADCAST_CONTROL_CHAT_ID,
          extra: 'job_id=' + jobId + '; status=inactive',
        });
      }
      await clearState(query.from.id);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: withSupportContact('تعذر تفعيل إشارة البث في Cloudflare؛ لم يبدأ الإرسال.'),
        show_alert: true,
      });
      await api.sendMessage({
        chat_id: Number(query.from.id),
        text: withSupportContact('تعذر تفعيل إشارة البث في Cloudflare، لذلك لم يبدأ إرسال الرسائل. أُبلغت قناة الأخطاء.'),
      });
      return;
    }
    await clearState(query.from.id);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'تم اعتماد الإذاعة؛ تبدأ الدفعات تلقائياً مع Cron.',
    });
    await sendPanel(chatId,
      '✅ بدأت الإذاعة المجدولة.\n\n' + broadcastReport(job)
      + '\n\nتبدأ الدفعات في Cron القادم، بمعدل أقصاه ' + BROADCAST_BATCH_SIZE + ' حساباً في الدقيقة.',
      [
        { text: 'إيقاف الإذاعة', callback_data: 'dev:broadcast:cancel:' + jobId, style: 'danger' },
        { text: '🔄 تحديث حالة الإذاعة', callback_data: 'dev:broadcast:check', style: 'primary' },
        { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
        PANEL_HOME_BUTTON,
      ],
      query.message?.message_id || null,
    );
  } finally {
    await releaseLock(lock);
  }
}

async function cancelBroadcast(query, chatId, jobId) {
  const lock = await acquireLock('developer:broadcast');
  if (!lock) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'دفعة الإذاعة تعمل الآن؛ أعد المحاولة بعد قليل.',
      show_alert: true,
    });
    return;
  }
  try {
    const current = await activeBroadcast();
    if (!current || current.active.jobId !== jobId || current.job.status !== 'running') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'هذه الإذاعة ليست قيد التنفيذ.',
        show_alert: true,
      });
      return;
    }
    current.job.status = 'report_pending';
    current.job.finalStatus = 'cancelled';
    current.job.completedAt = now();
    await saveBroadcast(broadcastJobNamespace(jobId), current.job);
    await saveBroadcast(BROADCAST_ACTIVE_NAMESPACE, {
      jobId,
      actorId: current.job.actorId,
      status: 'report_pending',
    });
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم إيقاف الدفعات التالية.' });
    await sendPanel(chatId, broadcastReport(current.job), [
      { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
      PANEL_HOME_BUTTON,
    ], query.message?.message_id || null);
    await tryCompleteBroadcastReport(current.job, broadcastJobNamespace(jobId));
  } finally {
    await releaseLock(lock);
  }
}

async function showBroadcastStatus(query, chatId, jobId) {
  const job = await loadBroadcast(broadcastJobNamespace(jobId));
  if (!job) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'سجل الإذاعة غير موجود.',
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(chatId, broadcastReport(job), [
    ...(job.status === 'running'
      ? [{ text: 'إيقاف الإذاعة', callback_data: 'dev:broadcast:cancel:' + jobId, style: 'danger' }]
      : []),
    ...(job.status === 'running' || job.status === 'report_pending'
      ? [{ text: '🔄 تحديث حالة الإذاعة', callback_data: 'dev:broadcast:check', style: 'primary' }]
      : []),
    { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function showCurrentBroadcastStatus(query, chatId) {
  const current = await activeBroadcast();
  await api.answerCallbackQuery({ callback_query_id: query.id });
  if (!current) {
    await sendPanel(chatId, '📢 لا توجد إذاعة مسجلة حالياً.', [
      { text: '🔄 فحص مجدداً', callback_data: 'dev:broadcast:check', style: 'primary' },
      { text: 'بدء إذاعة', callback_data: 'dev:broadcast', style: 'success' },
      PANEL_HOME_BUTTON,
    ], query.message?.message_id || null);
    return;
  }

  const { job } = current;
  await sendPanel(chatId, broadcastReport(job), [
    ...(job.status === 'running'
      ? [{ text: 'إيقاف الإذاعة', callback_data: 'dev:broadcast:cancel:' + job.jobId, style: 'danger' }]
      : []),
    ...(job.status === 'running' || job.status === 'report_pending'
      ? [{ text: '🔄 تحديث حالة الإذاعة', callback_data: 'dev:broadcast:check', style: 'primary' }]
      : []),
    { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
    PANEL_HOME_BUTTON,
  ], query.message?.message_id || null);
}

async function showErrorLogSettings(query, chatId) {
  const config = await errorLogConfig();
  const status = config.enabled && config.chatId != null ? 'مفعل' : 'معطل';
  const destination = config.chatId == null
    ? 'غير محددة'
    : (config.username ? '@' + config.username : String(config.chatId));
  const title = config.title || '—';
  const buttons = [
    { text: config.enabled ? 'تغيير القناة' : 'تعيين القناة', callback_data: 'dev:errorlog:set', style: 'primary' },
    { text: 'اختبار قالب الأخطاء', callback_data: 'dev:errorlog:template-test', style: 'primary' },
  ];
  if (config.enabled && config.chatId != null) {
    buttons.push(
      { text: '🧪 اختبار', callback_data: 'dev:errorlog:test', style: 'success' },
      { text: 'تعطيل', callback_data: 'dev:errorlog:disable', style: 'danger' },
    );
  }
  buttons.push(PANEL_HOME_BUTTON);
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendPanel(
    chatId,
    '🚨 سجل الأخطاء\n\nالحالة: ' + status + '\nالقناة: ' + title + '\nالمعرف: ' + destination
      + '\n\nيتم إرسال الأخطاء غير المتوقعة فقط، بدون نص رسائل المستخدمين أو التوكنات.',
    buttons,
    query.message?.message_id || null,
  );
}

export async function handleDeveloperCallback(query) {
  const data = String(query?.data || '');
  if (!data.startsWith('dev:')) return false;

  if (!developerAccessConfigured() || !isDeveloper(query.from?.id)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'هذا الخيار للمطور فقط.',
      show_alert: true,
    });
    return true;
  }

  const chatId = query.message?.chat?.id;
  if (!chatId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }
  if (query.message?.chat?.type !== 'private') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'افتح لوحة المطور في محادثة خاصة مع البوت.',
      show_alert: true,
    });
    return true;
  }

  if (data.startsWith('dev:botsettings')) {
    return handleBotSettingsCallback(query, chatId, data);
  }

  if (data.startsWith('dev:golden:') || data.startsWith('dev:stats:subscribers:')) {
    await api.answerCallbackQuery({callback_query_id:query.id,show_alert:true,
      text:'تم نقل إدارة الاشتراكات والإهداء إلى @richDonateBot. افتح /dev هناك.'});
    return true;
  }
  if (data === 'dev:home') {
    await showDeveloperHome(query, chatId);
    return true;
  }
  if (data === 'dev:guide') {
    await showDeveloperGuide(query, chatId);
    return true;
  }
  if (data === 'dev:beta') {
    await showBetaPanel(query, chatId);
    return true;
  }
  if (data.startsWith('dev:beta:page:')) {
    const page = Number(data.slice('dev:beta:page:'.length));
    await showBetaPanel(query, chatId, Number.isSafeInteger(page) ? page : 0);
    return true;
  }
  const registrationsMatch = data.match(/^dev:beta:registrations:([a-z0-9_]{1,48}):(\d{1,6})$/);
  if (registrationsMatch) {
    const page = Number(registrationsMatch[2]);
    await showFeatureRegistrationsPanel(
      query,
      chatId,
      registrationsMatch[1],
      Number.isSafeInteger(page) ? page : 0,
    );
    return true;
  }
  const releaseConfirmMatch = data.match(/^dev:beta:release-confirm:([a-z0-9_]{1,48})$/);
  if (releaseConfirmMatch) {
    await showFeatureReleaseConfirmation(query, chatId, releaseConfirmMatch[1]);
    return true;
  }
  const releaseMatch = data.match(/^dev:beta:release:([a-z0-9_]{1,48})$/);
  if (releaseMatch) {
    const feature = (await listFeatureControls())
      .find((entry) => entry.key === releaseMatch[1]);
    if (!feature || feature.status === 'released') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: feature ? 'الميزة متاحة للجميع بالفعل.' : 'الميزة غير موجودة.',
        show_alert: true,
      });
      return true;
    }
    await setFeatureReleaseStatus(feature.key, 'released', query.from.id);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'تمت الإتاحة؛ بدأت معالجة إشعارات المسجلين.',
    });
    await runFeatureReleaseTick();
    await showBetaPanel({ ...query, id: null }, chatId);
    return true;
  }
  if (data === 'dev:beta:add') {
    await setState(query.from.id, 'waiting_beta_user', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'أرسل Telegram ID للمستخدم، ويمكنك إضافة نفسك أيضاً.',
    });
    await sendPanel(
      chatId,
      'أرسل Telegram ID موجباً فقط، مثل:\n123456789',
      [{ text: '❌ إلغاء', callback_data: 'dev:beta:cancel', style: 'danger' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:beta:cancel') {
    await clearState(query.from.id);
    await showBetaPanel(query, chatId);
    return true;
  }
  if (data.startsWith('dev:beta:remove:')) {
    const targetId = Number(data.slice('dev:beta:remove:'.length));
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'Telegram ID غير صالح.',
        show_alert: true,
      });
      return true;
    }
    await removeBetaUser(targetId);
    await showBetaPanel(query, chatId);
    return true;
  }
  if (data === 'dev:contributors') {
    await showContributorPanel(query, chatId);
    return true;
  }
  if (data === 'dev:contributors:add') {
    await setState(query.from.id, 'waiting_contributor', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'أرسل Telegram ID واسم المساهم.',
    });
    await sendPanel(
      chatId,
      'أرسل المساهمة بهذا الشكل:\n123456789 | اسم المساهم',
      [{ text: 'إلغاء', callback_data: 'dev:contributors:cancel', style: 'danger' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:contributors:cancel') {
    await clearState(query.from.id);
    await showContributorPanel(query, chatId);
    return true;
  }
  if (data.startsWith('dev:contributors:remove:')) {
    const id = Number(data.slice('dev:contributors:remove:'.length));
    if (Number.isSafeInteger(id) && id > 0) {
      const entries = (await contributorEntries()).filter((entry) => entry.id !== id);
      await saveContributorEntries(entries);
    }
    await showContributorPanel(query, chatId);
    return true;
  }
  if (data === 'dev:broadcast:menu') {
    await showBroadcastMenu(query, chatId);
    return true;
  }
  if (data === 'dev:christmas:menu') {
    await showChristmasMenu(query, chatId);
    return true;
  }
  if (data === 'dev:christmas:preview') {
    await api.answerCallbackQuery({callback_query_id:query.id});
    await previewChristmasLocales(chatId);
    await showChristmasMenu(query, chatId);
    return true;
  }
  if (data === 'dev:christmas:confirm-request') {
    await api.answerCallbackQuery({callback_query_id:query.id});
    await sendPanel(chatId,
      'تأكيد إرسال هدية الكريسماس؟\nسيُنشأ استحقاق Golden Ticket لمدة 90 يوماً عند الضغط، ويبدأ العد عند التفعيل.',
      [
        {text:'تأكيد الإرسال',callback_data:'dev:christmas:confirm',style:'danger'},
        {text:'إلغاء',callback_data:'dev:christmas:menu'},
      ],
      query.message?.message_id || null,
    );
    return true;
  }
  if (data === 'dev:christmas:confirm') {
    await api.answerCallbackQuery({callback_query_id:query.id,text:'بدأت عملية الإرسال.'});
    const result=await issueChristmasGift(query.from.id);
    if (result.campaign) {
      await api.sendRichMessage({
        chat_id:CHRISTMAS_CHANNEL,
        rich_message:christmasAnnouncement('en',{campaign:result.campaign.month}),
      });
    }
    await sendPanel(chatId,
      result.created
        ? 'تم إنشاء حملة هدية الكريسماس وتسجيل طلب الإرسال للقناة والمستخدمين المؤهلين.'
        : 'الحملة موجودة مسبقاً؛ تم طلب استئناف/إعادة تذكير غير المفعّلين.',
      [{text:'رجوع',callback_data:'dev:christmas:menu'}],
      query.message?.message_id || null,
    );
    return true;
  }
  if (data === 'dev:backup:menu') {
    await showBackupMenu(query, chatId);
    return true;
  }
  if (data === 'dev:tools:menu') {
    await showToolsMenu(query, chatId);
    return true;
  }
  if (data === 'dev:tools:premium-emoji:toggle') {
    const current = await isPremiumEmojiEnabled();
    const enabled = await setPremiumEmojiEnabled(!current);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: enabled ? 'تم تفعيل إيموجي بريميوم.' : 'تم تعطيل إيموجي بريميوم.',
    });
    await renderToolsMenu(query, chatId);
    return true;
  }
  if (data === 'dev:errorlog') {
    await showErrorLogSettings(query, chatId);
    return true;
  }
  if (data === 'dev:errorlog:template-test') {
    try {
      await testErrorLogTemplate();
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'تم إرسال قالب اختبار إلى قناة الأخطاء.',
      });
    } catch (error) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: withSupportContact(String(error?.message || error), 200),
        show_alert: true,
      });
    }
    return true;
  }
  if (data === 'dev:errorlog:set') {
    await setState(query.from.id, 'waiting_error_log_channel', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'أرسل ID القناة أو @username.',
    });
    await sendPanel(
      chatId,
      'أرسل ID قناة سجل الأخطاء مثل -1001234567890.\n\nإذا القناة عامة تقدر ترسل @username. لازم البوت يقدر يرسل رسائل داخلها.',
      [{ text: '❌ إلغاء الإدخال', callback_data: 'dev:errorlog:cancel', style: 'danger' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:errorlog:cancel') {
    await clearState(query.from.id);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم إلغاء الإعداد.' });
    await sendPanel(chatId, PANEL_HOME_TEXT, PANEL_HOME_ACTIONS, query.message?.message_id || null, false);
    return true;
  }
  if (data === 'dev:errorlog:test') {
    try {
      await testErrorLogChannel();
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم إرسال رسالة اختبار.' });
      const config = await errorLogConfig();
      const destination = config.username ? '@' + config.username : String(config.chatId || '—');
      await sendPanel(
        chatId,
        '🚨 سجل الأخطاء\n\nالحالة: مفعل\nالقناة: ' + (config.title || '—') + '\nالمعرف: ' + destination
          + '\n\n✅ تم إرسال رسالة الاختبار بنجاح.',
        [
          { text: 'تغيير القناة', callback_data: 'dev:errorlog:set', style: 'primary' },
          { text: '🧪 اختبار', callback_data: 'dev:errorlog:test', style: 'success' },
          { text: 'تعطيل', callback_data: 'dev:errorlog:disable', style: 'danger' },
        ],
        query.message?.message_id || null,
      );
    } catch (error) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: withSupportContact(String(error?.message || error), 200),
        show_alert: true,
      });
    }
    return true;
  }
  if (data === 'dev:errorlog:disable') {
    await disableErrorLogChannel();
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم تعطيل سجل الأخطاء.' });
    await sendPanel(
      chatId,
      'تم تعطيل إرسال الأخطاء إلى القناة.',
      [
        { text: 'تعيين قناة', callback_data: 'dev:errorlog:set', style: 'primary' },
        PANEL_HOME_BUTTON,
      ],
      query.message?.message_id || null,
    );
    return true;
  }

  if (data === 'dev:broadcast') {
    const active = await activeBroadcast();
    if (active && ['running', 'report_pending'].includes(active.job.status)) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      await sendPanel(chatId, broadcastReport(active.job), [
        ...(active.job.status === 'running'
          ? [{ text: 'إيقاف الإذاعة', callback_data: 'dev:broadcast:cancel:' + active.job.jobId, style: 'danger' }]
          : []),
        ...(active.job.status === 'running' || active.job.status === 'report_pending'
          ? [{ text: '🔄 تحديث حالة الإذاعة', callback_data: 'dev:broadcast:check', style: 'primary' }]
          : []),
        { text: '📊 الإحصائيات', callback_data: 'dev:stats', style: 'primary' },
        PANEL_HOME_BUTTON,
      ], query.message?.message_id || null);
      return true;
    }
    await setState(query.from.id, 'waiting_broadcast_message', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'أرسل الرسالة التي تريد إذاعتها.',
    });
    await sendPanel(chatId,
      '📢 أرسل الآن نص الرسالة بتنسيقه أو حوّل رسالة مستخدم/بوت/قناة، أو أرسل الوسائط.\n\n'
      + 'سأعرض عدد الحسابات قبل البدء. لن تُرسل الرسالة إلا بعد تأكيدك، '
      + 'ويمكن إيقاف الدفعات من اللوحة.',
      [{ text: 'إلغاء', callback_data: 'dev:broadcast:cancel-input' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:broadcast:cancel-input') {
    await clearState(query.from.id);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم إلغاء الإذاعة.' });
    await sendPanel(
      chatId,
      'تم إلغاء إعداد الإذاعة؛ لم تُرسل أي رسالة.',
      PANEL_HOME_ACTIONS,
      query.message?.message_id || null,
      false,
    );
    return true;
  }
  if (data === 'dev:broadcast:confirm') {
    await beginBroadcast(query, chatId);
    return true;
  }
  if (data.startsWith('dev:broadcast:cancel:')) {
    await cancelBroadcast(query, chatId, data.slice('dev:broadcast:cancel:'.length));
    return true;
  }
  if (data.startsWith('dev:broadcast:status:')) {
    await showBroadcastStatus(query, chatId, data.slice('dev:broadcast:status:'.length));
    return true;
  }
  if (data === 'dev:broadcast:check') {
    await showCurrentBroadcastStatus(query, chatId);
    return true;
  }

  if (data === 'dev:import') {
    await setState(query.from.id, 'waiting_import', {
      summary: {
        panelChatId: chatId,
        panelMessageId: query.message?.message_id || null,
      },
    });
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'أرسل ملف النسخة.' });
    await sendPanel(
      chatId,
      '📤 أرسل الآن ملف النسخة بصيغة ZIP، أو ملف JSON معروف مثل rich_pages.json.\n\nالحد الأقصى: 20MB.',
      [{ text: '❌ إلغاء الإدخال', callback_data: 'dev:import:cancel', style: 'danger' }],
      query.message?.message_id || null,
      false,
    );
    return true;
  }

  if (data === 'dev:import:cancel') {
    await clearState(query.from.id);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم الإلغاء.' });
    await sendPanel(
      chatId,
      'تم إلغاء الاستيراد.',
      PANEL_HOME_ACTIONS,
      query.message?.message_id || null,
      false,
    );
    return true;
  }

  if (data === 'dev:import:confirm') {
    await confirmImport(query, chatId);
    return true;
  }
  if (data === 'dev:export') {
    await exportData(query, chatId);
    return true;
  }
  if (data === 'dev:database:check') {
    await checkDatabase(query, chatId);
    return true;
  }
  if (data === 'dev:stats') {
    await showStats(query, chatId);
    return true;
  }
  if (data.startsWith('dev:stats:users:')) {
    const requested = Number.parseInt(data.split(':').at(-1), 10);
    await showUsers(query, chatId, Number.isFinite(requested) ? Math.max(0, requested) : 0);
    return true;
  }
  if (data === 'dev:snapshot') {
    await createSnapshot(query, chatId);
    return true;
  }
  if (data === 'dev:showcase:refresh') {
    await refreshShowcase(query, chatId);
    return true;
  }
  if (data === 'dev:miniapp:sync') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'صفحات Mini App محفوظة في Telegram Serverless ولا تحتاج مزامنة إلى Cloudflare.',
      show_alert: true,
    });
    return true;
  }
  if (data === 'dev:languages:sync') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'جاري مزامنة اللغات…',
    });
    try {
      const result = await syncBotProfiles({ force: true });
      await sendPanel(
        chatId,
        '✅ تمت مزامنة لغات البوت.\n\n'
          + 'اللغات: ' + result.locales
          + '\nالتغييرات: ' + result.changed
          + '\nالمحذوفة: fr, fa, ku, he',
        [],
        query.message?.message_id || null,
      );
    } catch (error) {
      console.error('Could not sync bot localization profiles', error);
      await sendPanel(
        chatId,
        withSupportContact('❌ فشلت مزامنة لغات البوت.\n\n' + String(error?.message || error)),
        [],
        query.message?.message_id || null,
      );
    }
    return true;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id });
  return true;
}
