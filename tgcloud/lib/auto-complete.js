import { api, db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import {
  autoCompletionConfigs,
  autoCompletionPostEvents,
  managedChats,
  richPages,
} from 'schema';
import { messageToBlocks } from 'lib/editor-import';
import { buildInputRichMessage } from 'lib/editor-renderer';
import {
  featureChannelPermissionText,
  featureText,
  isFeatureAvailable,
} from 'lib/feature-access';

const MEDIA_TYPES = new Set([
  'photo',
  'video',
  'animation',
  'audio',
  'voice',
  'document',
  'sticker',
  'video_note',
  'collage',
  'slideshow',
  'map',
]);
const MAX_SIGNATURE_BLOCKS = 50;
const POST_EVENT_TTL_SECONDS = 7 * 86400;

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function status(member) {
  return String(member?.status?.value || member?.status || '');
}

function isAdmin(member) {
  return status(member) === 'creator' || status(member) === 'administrator';
}

async function managedChannel(userId, chatId) {
  return db.select().from(managedChats)
    .where(and(
      eq(managedChats.userId, Number(userId)),
      eq(managedChats.chatId, Number(chatId)),
    )).get();
}

async function verifyChannelAccess(userId, chatId) {
  const registered = await managedChannel(userId, chatId);
  if (!registered || registered.type !== 'channel') return { ok: false };
  const me = await api.getMe();
  const [botMember, userMember] = await Promise.all([
    api.getChatMember({ chat_id: Number(chatId), user_id: Number(me.id) }),
    api.getChatMember({ chat_id: Number(chatId), user_id: Number(userId) }),
  ]);
  return {
    ok: isAdmin(botMember)
      && Boolean(botMember?.can_edit_messages)
      && isAdmin(userMember),
    registered,
  };
}

async function configFor(chatId) {
  return db.select().from(autoCompletionConfigs)
    .where(eq(autoCompletionConfigs.chatId, Number(chatId))).get();
}

function pageHasUnsupportedMedia(block) {
  if (!block || typeof block !== 'object') return false;
  const type = String(block?.data?.native_type || block?.type || '');
  if (MEDIA_TYPES.has(type)) return true;
  const nativeBlocks = block?.data?.native_data?.blocks;
  const nestedBlocks = block?.data?.blocks;
  return (Array.isArray(nativeBlocks) && nativeBlocks.some(pageHasUnsupportedMedia))
    || (Array.isArray(nestedBlocks) && nestedBlocks.some(pageHasUnsupportedMedia));
}

function onlySupportedTextBlocks(blocks) {
  return Array.isArray(blocks)
    && blocks.length > 0
    && blocks.length <= MAX_SIGNATURE_BLOCKS
    && blocks.every((block) => !pageHasUnsupportedMedia(block));
}

function reindex(blocks) {
  return blocks.map((block, position) => ({ ...clone(block), position }));
}

function channelEventKey(chatId, messageId) {
  return String(chatId) + ':' + String(messageId);
}

async function sendScreen(chatId, text, buttons, messageId = null) {
  const replyMarkup = {
    inline_keyboard: buttons.filter(Boolean).map((button) => [button]),
  };
  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text,
        reply_markup: replyMarkup,
      });
      return;
    } catch (error) {
      const description = String(error?.description || error?.message || error).toLowerCase();
      if (description.includes('message is not modified')) return;
      console.warn('Could not edit auto-completion menu', error?.code || error?.name || 'Error');
    }
  }
  await api.sendMessage({ chat_id: chatId, text, reply_markup: replyMarkup });
}

function callbackButton(text, callbackData) {
  return { text, callback_data: callbackData };
}

async function showAutoCompletionHome(query) {
  const userId = positiveId(query?.from?.id);
  const chatId = query?.message?.chat?.id;
  if (!userId || !chatId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }
  if (!await isFeatureAvailable(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const channels = await db.select().from(managedChats)
    .where(eq(managedChats.userId, userId)).all();
  const available = channels
    .filter((channel) => channel.type === 'channel')
    .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  const locale = query?.from?.language_code;
  const buttons = available.map((channel) => callbackButton(
    '📣 ' + String(channel.title || channel.chatId).slice(0, 48),
    'r:auto:channel:' + String(channel.chatId),
  ));
  buttons.push(callbackButton('🔙 رجوع', 'r:auto:overview'));
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    chatId,
    available.length
      ? featureText(locale, 'selectChannel')
      : featureText(locale, 'noChannels'),
    buttons,
    query?.message?.message_id || null,
  );
}

async function showChannelsTools(query) {
  const locale = query?.from?.language_code;
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    featureText(locale, 'features'),
    [
      callbackButton(
        '⚙️ ' + featureText(locale, 'featureName'),
        'r:auto:overview',
      ),
      callbackButton('🔙 رجوع', 'r:tools'),
    ],
    query.message.message_id || null,
  );
}

async function showAutoCompletionDetails(query) {
  const userId = positiveId(query?.from?.id);
  const chatId = query?.message?.chat?.id;
  const locale = query?.from?.language_code;
  if (!userId || !chatId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }
  const available = await isFeatureAvailable(userId);
  const text = '✨ ' + featureText(locale, 'featureName') + '\n\n'
    + featureText(locale, 'description') + '\n\n'
    + (available
      ? featureText(locale, 'beta')
      : featureText(locale, 'comingSoon'));
  const buttons = available
    ? [callbackButton('⚙️ تخصيص الإكمال التلقائي', 'r:auto:home')]
    : [callbackButton(
      featureText(locale, 'earlyAccess'),
      'r:feature:signup:auto_completion_signature',
    )];
  buttons.push(callbackButton('🔙 رجوع', 'r:channels_soon'));
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    chatId,
    text,
    buttons,
    query.message.message_id || null,
  );
}

async function showChannelSettings(query, chatId) {
  const screenChatId = query?.message?.chat?.id;
  const userId = positiveId(query?.from?.id);
  if (!userId || !await isFeatureAvailable(userId)) {
    const text = featureText(query?.from?.language_code, 'accessDenied');
    if (query?.id) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text,
        show_alert: true,
      });
    } else if (screenChatId) {
      await sendScreen(screenChatId, text, [
        callbackButton('🔙 رجوع', 'r:auto:overview'),
      ], query?.message?.message_id || null);
    }
    return;
  }
  const access = await verifyChannelAccess(userId, chatId);
  if (!access.ok) {
    const text = featureChannelPermissionText(query?.from?.language_code);
    if (query?.id) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text,
        show_alert: true,
      });
    } else if (screenChatId) {
      await sendScreen(screenChatId, text, [
        callbackButton('🔙 رجوع', 'r:auto:home'),
      ], query?.message?.message_id || null);
    }
    return;
  }
  const config = await configFor(chatId);
  const locale = query?.from?.language_code;
  const statusLabel = config?.enabled
    ? featureText(locale, 'enabled')
    : featureText(locale, 'disabled');
  const buttons = [
    callbackButton(
      statusLabel,
      'r:auto:toggle:' + String(chatId),
    ),
    callbackButton(
      '📚 ' + featureText(locale, 'choosePage'),
      'r:auto:pages:' + String(chatId),
    ),
  ];
  if (config?.blocks?.length) {
    buttons.push(callbackButton(
      featureText(locale, 'clear'),
      'r:auto:clear:' + String(chatId),
    ));
  }
  buttons.push(callbackButton('🔙 رجوع', 'r:auto:home'));
  const title = String(access.registered?.title || chatId);
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    screenChatId,
    '📣 ' + title + '\n' + statusLabel + '\n\n'
      + (config?.sourcePageId ? '📄 ' + String(config.sourcePageId) : featureText(locale, 'choosePage')),
    buttons,
    query?.message?.message_id || null,
  );
}

async function showSignaturePages(query, chatId) {
  const userId = positiveId(query?.from?.id);
  if (!userId || !await isFeatureAvailable(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const access = await verifyChannelAccess(userId, chatId);
  if (!access.ok) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  const pages = await db.select().from(richPages)
    .where(eq(richPages.ownerId, userId)).limit(50).all();
  const eligible = pages.filter((page) => onlySupportedTextBlocks(page.blocks));
  const locale = query?.from?.language_code;
  const buttons = eligible.map((page) => {
    const callbackData = 'r:auto:page:' + String(chatId) + ':' + String(page.pageId);
    if (callbackData.length > 64) return null;
    return callbackButton(
      '📄 ' + String(page.title || page.pageId).slice(0, 48),
      callbackData,
    );
  }).filter(Boolean);
  buttons.push(callbackButton('🔙 ' + featureText(locale, 'features'), 'r:auto:channel:' + String(chatId)));
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    eligible.length
      ? featureText(locale, 'choosePage')
      : featureText(locale, 'noPages'),
    buttons,
    query?.message?.message_id || null,
  );
}

async function saveSignaturePage(query, chatId, pageId) {
  const userId = positiveId(query?.from?.id);
  const languageCode = query?.from?.language_code;
  if (!userId || !await isFeatureAvailable(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(languageCode, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const access = await verifyChannelAccess(userId, chatId);
  if (!access.ok) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(languageCode),
      show_alert: true,
    });
    return;
  }
  const page = await db.select().from(richPages)
    .where(and(
      eq(richPages.pageId, pageId),
      eq(richPages.ownerId, userId),
    )).get();
  if (!page || !onlySupportedTextBlocks(page.blocks)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(languageCode, 'noPages'),
      show_alert: true,
    });
    return;
  }
  const stamp = Math.floor(Date.now() / 1000);
  await db.insert(autoCompletionConfigs).values({
    chatId,
    ownerId: userId,
    sourcePageId: String(page.pageId),
    blocks: clone(page.blocks),
    enabled: 0,
    updatedAt: stamp,
  }).onConflictDoUpdate({
    target: autoCompletionConfigs.chatId,
    set: {
      ownerId: userId,
      sourcePageId: String(page.pageId),
      blocks: clone(page.blocks),
      enabled: 0,
      updatedAt: stamp,
    },
  }).run();
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: featureText(languageCode, 'saved'),
  });
  await showChannelSettings({ ...query, id: null }, chatId);
}

async function toggleChannel(query, chatId) {
  const userId = positiveId(query?.from?.id);
  const languageCode = query?.from?.language_code;
  if (!userId || !await isFeatureAvailable(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(languageCode, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const access = await verifyChannelAccess(userId, chatId);
  const config = await configFor(chatId);
  if (!access.ok || !config?.blocks?.length) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(languageCode, 'noPages'),
      show_alert: true,
    });
    return;
  }
  await db.update(autoCompletionConfigs).set({
    enabled: config.enabled ? 0 : 1,
    ownerId: userId,
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(autoCompletionConfigs.chatId, chatId)).run();
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await showChannelSettings({ ...query, id: null }, chatId);
}

async function clearChannel(query, chatId) {
  const userId = positiveId(query?.from?.id);
  if (!userId || !await isFeatureAvailable(userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const access = await verifyChannelAccess(userId, chatId);
  if (!access.ok) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  await db.delete(autoCompletionConfigs)
    .where(eq(autoCompletionConfigs.chatId, chatId)).run();
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: featureText(query?.from?.language_code, 'removed'),
  });
  await showChannelSettings({ ...query, id: null }, chatId);
}

export async function handleAutoCompletionCallback(query) {
  const data = String(query?.data || '');
  if (data === 'r:channels_soon') {
    if (query?.message?.chat?.type !== 'private') {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'افتح إعداد الإكمال التلقائي في المحادثة الخاصة مع البوت.',
        show_alert: true,
      });
      return true;
    }
    await showChannelsTools(query);
    return true;
  }
  if (!data.startsWith('r:auto:')) return false;
  if (query?.message?.chat?.type !== 'private') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'افتح إعداد الإكمال التلقائي في المحادثة الخاصة مع البوت.',
      show_alert: true,
    });
    return true;
  }
  if (data === 'r:auto:overview') {
    await showAutoCompletionDetails(query);
    return true;
  }
  if (data === 'r:auto:home') {
    await showAutoCompletionHome(query);
    return true;
  }
  const channelMatch = data.match(/^r:auto:channel:(-?\d{1,20})$/);
  if (channelMatch) {
    await showChannelSettings(query, Number(channelMatch[1]));
    return true;
  }
  const pagesMatch = data.match(/^r:auto:pages:(-?\d{1,20})$/);
  if (pagesMatch) {
    await showSignaturePages(query, Number(pagesMatch[1]));
    return true;
  }
  const pageMatch = data.match(/^r:auto:page:(-?\d{1,20}):([A-Za-z0-9_-]{1,32})$/);
  if (pageMatch) {
    await saveSignaturePage(query, Number(pageMatch[1]), pageMatch[2]);
    return true;
  }
  const toggleMatch = data.match(/^r:auto:toggle:(-?\d{1,20})$/);
  if (toggleMatch) {
    await toggleChannel(query, Number(toggleMatch[1]));
    return true;
  }
  const clearMatch = data.match(/^r:auto:clear:(-?\d{1,20})$/);
  if (clearMatch) {
    await clearChannel(query, Number(clearMatch[1]));
    return true;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  return true;
}

export async function applyAutoCompletionToPublish(userId, chatId, blocks, sourcePageId = null) {
  if (!positiveId(userId) || !await isFeatureAvailable(userId)) return blocks;
  const config = await configFor(chatId);
  if (!config?.enabled || !onlySupportedTextBlocks(config.blocks)) return blocks;
  if (sourcePageId && String(sourcePageId) === String(config.sourcePageId)) return blocks;
  return reindex([...blocks, ...config.blocks]);
}

export async function applyAutoCompletionToChannelPost(message) {
  const chatId = Number(message?.chat?.id);
  const messageId = Number(message?.message_id);
  if (message?.chat?.type !== 'channel'
      || !Number.isSafeInteger(chatId)
      || !Number.isSafeInteger(messageId)
      || messageId <= 0) return false;
  const config = await configFor(chatId);
  if (!config?.enabled || !onlySupportedTextBlocks(config.blocks)) return false;
  if (!await isFeatureAvailable(config.ownerId)) return false;

  const currentBlocks = messageToBlocks(message);
  if (!onlySupportedTextBlocks(currentBlocks)) return false;
  const combined = reindex([...currentBlocks, ...config.blocks]);
  const richMessage = buildInputRichMessage(combined, {
    userId: config.ownerId,
    technicalOnly: true,
  });
  const stamp = Math.floor(Date.now() / 1000);
  await db.delete(autoCompletionPostEvents)
    .where(lt(autoCompletionPostEvents.expiresAt, stamp)).run();
  const key = channelEventKey(chatId, messageId);
  const claimed = await db.insert(autoCompletionPostEvents).values({
    key,
    chatId,
    messageId,
    status: 'processing',
    expiresAt: stamp + POST_EVENT_TTL_SECONDS,
    updatedAt: stamp,
  }).onConflictDoNothing({
    target: autoCompletionPostEvents.key,
  }).returning({ key: autoCompletionPostEvents.key }).run();
  if (!claimed?.length) return false;

  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      rich_message: richMessage,
      ...(message.reply_markup ? { reply_markup: message.reply_markup } : {}),
    });
  } catch (error) {
    await db.update(autoCompletionPostEvents).set({
      status: 'uncertain',
      updatedAt: Math.floor(Date.now() / 1000),
    }).where(eq(autoCompletionPostEvents.key, key)).run();
    throw error;
  }
  await db.update(autoCompletionPostEvents).set({
    status: 'applied',
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(autoCompletionPostEvents.key, key)).run();
  return true;
}
