import { api } from 'sdk';
import { isRtlLocale, resolveLanguage, t } from 'lib/i18n';
import { buildHelpDetailsBlock } from 'lib/legal';
import { getLegacyState } from 'lib/backup-import';
import { openEditorToolsPanel } from 'lib/editor-block-flow';

export const SHOWCASE_URL = 'https://t.me/durov/531';
export const ADD_GROUP_URL = 'https://t.me/RichCustomizebot?startgroup=true';
export const BOT_USERNAME = '@RichCustomizebot';

function urlButton(text, url) {
  return {
    type: 'button',
    button: { text, url },
  };
}

function userDisplayName(user) {
  if (!user) return '';
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return name || String(user.id || '');
}

function plusFreeAnnouncement(locale) {
  const text = {
    ar: 'أصبحت مميزات اشتراك Plus مجانية للجميع وبصفة دائمة. باقة Plus اختفت؛ يبقى اشتراك Golden Ticket هو الاشتراك المدفوع المتاح. قد تتغير هذه الميزة مستقبلاً وفق سياسات وتغييرات تليكرام أو تحديثات الخدمة.',
    en: 'Plus subscription features are now free for everyone. Plus as a paid plan has been removed; only Golden Ticket remains available as a paid subscription. This benefit may change in the future because of Telegram policy or service updates.',
  };
  return text[locale] || text[locale?.split?.('-')?.[0]] || text.en;
}

function plusFreeAnnouncementText(locale) {
  const heading = locale === 'ar' ? 'تحديث مميزات الاشتراك' : 'Subscription update';
  return { heading, text: plusFreeAnnouncement(locale) };
}

export function buildWelcomeRichMessage(user, languageCode) {
  const locale = resolveLanguage(languageCode);
  const mentionText = userDisplayName(user);
  const greeting = [t(locale, 'welcome.greeting') + ' '];
  const announcement = plusFreeAnnouncementText(locale);

  if (user?.id && mentionText) {
    greeting.push({
      type: 'text_mention',
      text: mentionText,
      user,
    });
  } else if (mentionText) {
    greeting.push(mentionText);
  }
  greeting.push('!');

  const richMessage = {
    blocks: [
      { type: 'heading', text: greeting, size: 3 },
      {
        type: 'details',
        summary: announcement.heading,
        blocks: [{ type: 'paragraph', text: announcement.text }],
      },
      { type: 'footer', text: '- ' + BOT_USERNAME },
      {
        type: 'paragraph',
        text: [
          t(locale, 'welcome.product_description'),
          ' ',
          urlButton(t(locale, 'welcome.view_button'), SHOWCASE_URL),
        ],
      },
      {
        type: 'buttons',
        buttons: [{
          text: '🛠 أدوات إضافية',
          callback_data: 'r:welcome:tools',
          style: 'danger',
        }],
        align: 'center',
      },
      { type: 'divider' },
      {
        type: 'footer',
        text: {
          type: 'spoiler',
          text: t(locale, 'legal.agreement_notice'),
        },
      },
      buildHelpDetailsBlock(locale),
    ],
  };

  if (isRtlLocale(locale)) richMessage.is_rtl = true;
  return richMessage;
}

export function buildWelcomeKeyboard(languageCode, { includeTools = false } = {}) {
  const locale = resolveLanguage(languageCode);
  const rows = [
    [
      { text: t(locale, 'editor.new_button'), callback_data: 'r:starteditor', style: 'primary' },
      { text: t(locale, 'welcome.add_group_button'), url: ADD_GROUP_URL },
    ],
  ];
  if (includeTools) rows.push([{ text: '🛠 أدوات إضافية', callback_data: 'r:welcome:tools', style: 'danger' }]);
  rows.push([{ text: 'ℹ️', callback_data: 'r:about' }]);
  return {
    inline_keyboard: rows,
  };
}

export async function buildAboutRichMessage(languageCode) {
  const locale = resolveLanguage(languageCode);
  const stored = await getLegacyState('about:contributors:v1');
  const contributors = Array.isArray(stored?.contributors) ? stored.contributors : [];
  const contributorLines = contributors.length
    ? contributors.map((entry) => {
      const name = String(entry?.name || '').trim();
      return '• ' + (name || String(entry?.id || 'مساهم'));
    })
    : ['• لا توجد أسماء مساهمين مسجلة حالياً'];

  const richMessage = {
    blocks: [
      { type: 'heading', text: 'حول البوت', size: 2 },
      { type: 'divider' },
      { type: 'heading', text: 'نبذة', size: 3 },
      { type: 'paragraph', text: 'بدأ البوت في 19 أغسطس 2026، ويعمل حتى اليوم.' +
        '\n\nلغة البرمجة الجديدة هي JavaScript، وتم تغيير لغة البوت بنسبة 100% من بايثون إلى JavaScript.' +
        '\n\nالبوت يعمل على تليكرام سيرفرليس.' +
        '\n\nالمطور مستقل، ونسبة معينة من الأكواد مكتوبة بمساعدة Agent وتمت مراجعتها واختبارها قبل كل إطلاق ونشر.' },
      { type: 'heading', text: 'هدف البوت', size: 3 },
      { type: 'paragraph', text: 'مساعدة المستخدمين على إنشاء وتخصيص الرسائل الغنية دون الحاجة إلى تليكرام المميز.' },
      { type: 'divider' },
      { type: 'heading', text: 'المساهمون', size: 3 },
      { type: 'paragraph', text: 'نشكر كل من ساهم في تطوير البوت ودعم مسيرته:\n' + contributorLines.join('\n') },
    ],
    is_rtl: true,
  };
  return richMessage;
}

export async function buildAboutFallbackText() {
  const stored = await getLegacyState('about:contributors:v1');
  const contributors = Array.isArray(stored?.contributors) ? stored.contributors : [];
  const contributorLines = contributors.length
    ? contributors.map((entry) => {
      const name = String(entry?.name || '').trim();
      return '• ' + (name || String(entry?.id || 'مساهم'));
    })
    : ['• لا توجد أسماء مساهمين مسجلة حالياً'];
  return [
    'حول البوت',
    '',
    'نبذة:',
    'بدأ البوت في 19 أغسطس 2026، ويعمل حتى اليوم.',
    '',
    'لغة البرمجة الجديدة هي JavaScript، وتم تغيير لغة البوت بنسبة 100% من بايثون إلى JavaScript.',
    '',
    'البوت يعمل على تليكرام سيرفرليس.',
    '',
    'المطور مستقل، ونسبة معينة من الأكواد مكتوبة بمساعدة Agent وتمت مراجعتها واختبارها قبل كل إطلاق ونشر.',
    '',
    'هدف البوت:',
    'مساعدة المستخدمين على إنشاء وتخصيص الرسائل الغنية دون الحاجة إلى تليكرام المميز.',
    '',
    'لغة البرمجة: JavaScript',
    '',
    'المساهمون:',
    'نشكر كل من ساهم في تطوير البوت ودعم مسيرته:',
    ...contributorLines,
  ].join('\n');
}

export function buildAboutKeyboard() {
  return {
    inline_keyboard: [
      [{ text: 'رجوع', callback_data: 'r:welcome', style: 'primary' }],
    ],
  };
}

function messageNotModified(error) {
  return String(error?.description || error?.message || error)
    .toLowerCase()
    .includes('message is not modified');
}

export async function handleWelcomeAboutCallback(query) {
  const data = String(query?.data || '');
  if (data === 'r:welcome:tools' || data === 'r:tool:open') {
    if (query?.message?.chat?.type !== 'private') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'افتح الأدوات الإضافية في المحادثة الخاصة مع البوت.',
        show_alert: true,
      });
      return true;
    }
    await api.answerCallbackQuery({ callback_query_id: query.id });
    const opened = await openEditorToolsPanel(
      query.message.chat.id,
      query.from?.id,
      query.from?.language_code,
      { newMessage: true },
    );
    if (opened && data === 'r:welcome:tools' && query.message.message_id) {
      await api.deleteMessage({
        chat_id: query.message.chat.id,
        message_id: query.message.message_id,
      });
    }
    return true;
  }
  if (data !== 'r:about' && data !== 'r:welcome') return false;

  const chatId = query?.message?.chat?.id;
  const messageId = query?.message?.message_id;
  if (!chatId || !messageId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id });
  if (data === 'r:about') {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        rich_message: await buildAboutRichMessage(query?.from?.language_code),
        reply_markup: buildAboutKeyboard(),
      });
    } catch (error) {
      if (messageNotModified(error)) return true;
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: await buildAboutFallbackText(),
        reply_markup: buildAboutKeyboard(),
      });
    }
  } else {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        rich_message: buildWelcomeRichMessage(query.from, query.from?.language_code),
        reply_markup: buildWelcomeKeyboard(query.from?.language_code),
      });
    } catch (error) {
      if (messageNotModified(error)) return true;
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: buildWelcomeFallbackText(query.from, query.from?.language_code),
        reply_markup: buildWelcomeKeyboard(query.from?.language_code, { includeTools: true }),
      });
    }
  }
  return true;
}

export function buildWelcomeFallbackText(user, languageCode) {
  const locale = resolveLanguage(languageCode);
  const name = userDisplayName(user);
  return [
    t(locale, 'welcome.greeting') + (name ? ' ' + name : '') + '!',
    '',
    t(locale, 'welcome.product_description'),
    '',
    t(locale, 'legal.agreement_notice'),
    buildHelpDetailsBlock(locale).summary,
  ].join('\n');
}
