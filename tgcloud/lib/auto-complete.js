import { api, db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import {
  autoCompletionConfigs,
  autoCompletionPostEvents,
  autoCompletionReactions,
  managedChats,
  richPages,
} from 'schema';
import { messageToBlocks, quoteMediaPayload } from 'lib/editor-import';
import { parseLargeButtonInput } from 'lib/editor-extra-blocks';
import {
  FINAL_RICH_BLOCK_TYPES,
  addBlock,
  blockLabel,
  makeBlock,
  mapData,
  normalizeBlocks,
  textData,
} from 'lib/editor-blocks';
import { alignLinkedAnchors, newAnchorData } from 'lib/editor-anchors';
import { messageHtmlText, messageRichText, richTextToHtml } from 'lib/rich-text';
import { buildEditorGuideRichMessage, editorGuideFallback } from 'lib/editor-guide';
import { buildInputRichMessage } from 'lib/editor-renderer';
import { loadEditorSession } from 'lib/editor-session';
import { buildMessageButtonsKeyboard, prepareMessageButtons } from 'lib/page-buttons';
import {
  featureChannelPermissionText,
  featureText,
  isFeatureAvailable,
} from 'lib/feature-access';

const MEDIA_BLOCK_TYPES = new Set([
  'photo',
  'video',
  'animation',
  'audio',
  'document',
  'collage',
  'slideshow',
  'voice',
  'voice_note',
]);
const MAX_SIGNATURE_BLOCKS = 50;
const POST_EVENT_TTL_SECONDS = 7 * 86400;
const REACTION_TTL_SECONDS = 90 * 86400;
const MEDIA_FILTERS = Object.freeze([
  ['text', 'نص'],
  ['photo', 'صورة'],
  ['video', 'فيديو'],
  ['animation', 'GIF'],
  ['audio', 'صوت'],
  ['voice', 'رسالة صوتية'],
  ['document', 'ملف'],
  ['sticker', 'ملصق'],
  ['video_note', 'فيديو دائري'],
]);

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

async function canReplaceChannelMedia(chatId) {
  const me = await api.getMe();
  const member = await api.getChatMember({
    chat_id: Number(chatId),
    user_id: Number(me.id),
  });
  return status(member) === 'creator'
    || (status(member) === 'administrator'
      && Boolean(member?.can_post_messages)
      && Boolean(member?.can_delete_messages));
}

async function configFor(chatId) {
  return db.select().from(autoCompletionConfigs)
    .where(eq(autoCompletionConfigs.chatId, Number(chatId))).get();
}

function blockNativeType(block) {
  return String(
    block?.data?.native_type
      || block?.data?.native_data?.type
      || block?.type
      || '',
  );
}

function isMediaAdditionBlock(block) {
  const type = blockNativeType(block);
  if (MEDIA_BLOCK_TYPES.has(type)) return true;
  const nested = block?.data?.native_data?.blocks || block?.data?.blocks;
  return Array.isArray(nested) && nested.some(isMediaAdditionBlock);
}

function onlySupportedAdditionBlocks(blocks) {
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > MAX_SIGNATURE_BLOCKS) {
    return false;
  }
  try {
    buildInputRichMessage(reindex(blocks), { technicalOnly: true });
    return true;
  } catch {
    return false;
  }
}

function reindex(blocks) {
  return blocks.map((block, position) => ({ ...clone(block), position }));
}

function channelEventKey(chatId, messageId) {
  return String(chatId) + ':' + String(messageId);
}

function reactionKey(chatId, messageId, userId, groupId, reactionIndex) {
  return [chatId, messageId, userId, groupId, reactionIndex].join(':');
}

function reactionButtonData(button) {
  const callbackData = String(button?.callback_data || '');
  const callbackMatch = callbackData.match(/^r:acr:([a-z0-9]{1,10}):([0-7])$/);
  const labelMatch = String(button?.text || '').match(/^(.+?)\s+(\d+)$/u);
  if (!callbackMatch || !labelMatch) return null;
  return {
    callbackData,
    groupId: callbackMatch[1],
    reactionIndex: Number(callbackMatch[2]),
    emoji: labelMatch[1],
  };
}

async function handleReactionCallback(query) {
  const match = String(query?.data || '').match(/^r:acr:([a-z0-9]{1,10}):([0-7])$/);
  const chatId = Number(query?.message?.chat?.id);
  const messageId = Number(query?.message?.message_id);
  const userId = positiveId(query?.from?.id);
  if (!match || query?.message?.chat?.type !== 'channel'
      || !Number.isSafeInteger(chatId) || !Number.isSafeInteger(messageId)
      || messageId <= 0 || !userId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }
  const markup = clone(query.message.reply_markup || { inline_keyboard: [] });
  const buttons = Array.isArray(markup.inline_keyboard) ? markup.inline_keyboard.flat() : [];
  const reaction = buttons.map(reactionButtonData)
    .find((button) => button?.callbackData === String(query.data));
  const postEvent = await db.select().from(autoCompletionPostEvents)
    .where(eq(autoCompletionPostEvents.key, channelEventKey(chatId, messageId))).get();
  if (!reaction || !postEvent
      || !['applied', 'delete_uncertain'].includes(postEvent.status)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'هذا التفاعل لم يعد متاحاً.',
      show_alert: true,
    });
    return true;
  }

  const { groupId, reactionIndex } = reaction;
  const key = reactionKey(chatId, messageId, userId, groupId, reactionIndex);
  const now = Math.floor(Date.now() / 1000);
  await db.delete(autoCompletionReactions)
    .where(lt(autoCompletionReactions.expiresAt, now)).run();
  await db.insert(autoCompletionReactions).values({
    key,
    chatId,
    messageId,
    userId,
    groupId,
    reactionIndex,
    active: 0,
    expiresAt: now + REACTION_TTL_SECONDS,
    updatedAt: now,
  }).onConflictDoNothing({ target: autoCompletionReactions.key }).run();

  let newActive = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await db.select().from(autoCompletionReactions)
      .where(eq(autoCompletionReactions.key, key)).get();
    if (!current) throw new Error('Reaction state disappeared during toggle.');
    const updated = await db.update(autoCompletionReactions).set({
      active: current.active ? 0 : 1,
      expiresAt: now + REACTION_TTL_SECONDS,
      updatedAt: now,
    }).where(and(
      eq(autoCompletionReactions.key, key),
      eq(autoCompletionReactions.active, Number(current.active || 0)),
    )).returning({ active: autoCompletionReactions.active }).run();
    if (updated?.length) {
      newActive = Number(updated[0].active) === 1;
      break;
    }
  }
  if (newActive === null) throw new Error('Could not update reaction after repeated concurrent changes.');

  const counts = new Map();
  for (const button of buttons) {
    const buttonData = reactionButtonData(button);
    if (!buttonData) continue;
    const countKey = buttonData.groupId + ':' + buttonData.reactionIndex;
    if (!counts.has(countKey)) {
      counts.set(countKey, await db.$count(autoCompletionReactions, and(
        eq(autoCompletionReactions.chatId, chatId),
        eq(autoCompletionReactions.messageId, messageId),
        eq(autoCompletionReactions.groupId, buttonData.groupId),
        eq(autoCompletionReactions.reactionIndex, buttonData.reactionIndex),
        eq(autoCompletionReactions.active, 1),
      )));
    }
    button.text = buttonData.emoji + ' ' + counts.get(countKey);
  }
  await api.editMessageReplyMarkup({
    chat_id: chatId,
    message_id: messageId,
    reply_markup: markup,
  });
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: newActive ? 'تم تسجيل تفاعلك.' : 'تم إلغاء تفاعلك.',
  });
  return true;
}

function shortId() {
  return Math.random().toString(36).slice(2, 9);
}

function legacyGroup(config) {
  if (!Array.isArray(config?.blocks) || !config.blocks.length) return null;
  return {
    id: 'legacy',
    name: 'التوقيع الحالي',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: String(config.sourcePageId || ''), blocks: clone(config.blocks) },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: MEDIA_FILTERS.map(([type]) => type) },
  };
}

function groupsFor(config) {
  if (Array.isArray(config?.groups) && config.groups.length) {
    return exclusiveGroups(clone(config.groups));
  }
  const legacy = legacyGroup(config);
  return legacy ? [legacy] : [];
}

function exclusiveGroups(groups, preferredGroupId = null) {
  const list = Array.isArray(groups) ? groups : [];
  const preferredIndex = preferredGroupId == null
    ? -1
    : list.findIndex((group) => String(group?.id) === String(preferredGroupId) && group?.enabled);
  const activeIndex = preferredIndex >= 0
    ? preferredIndex
    : list.findIndex((group) => Boolean(group?.enabled));
  return list.map((group, index) => ({
    ...group,
    enabled: index === activeIndex,
  }));
}

function defaultGroup(name) {
  return {
    id: shortId(),
    name,
    enabled: false,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: {
      triggerWords: [],
      blockWords: [],
      triggerCommand: '',
      mediaTypes: MEDIA_FILTERS.map(([type]) => type),
    },
  };
}

function groupById(config, groupId) {
  return groupsFor(config).find((group) => group.id === groupId) || null;
}

async function saveGroups(chatId, userId, groups, current = null) {
  const now = Math.floor(Date.now() / 1000);
  const config = current || await configFor(chatId);
  const stamp = Math.max(now, Number(config?.updatedAt || 0) + 1);
  const savedGroups = exclusiveGroups(groups);
  const enabled = savedGroups.some((group) => group.enabled) ? 1 : 0;
  if (config) {
    const updated = await db.update(autoCompletionConfigs).set({
      ownerId: userId,
      groups: clone(savedGroups),
      enabled,
      pendingInput: null,
      sourcePageId: null,
      blocks: [],
      updatedAt: stamp,
    }).where(and(
      eq(autoCompletionConfigs.chatId, Number(chatId)),
      eq(autoCompletionConfigs.ownerId, Number(userId)),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!updated?.length) throw new Error('Auto-completion settings changed; reopen the group and try again.');
    return;
  }
  const inserted = await db.insert(autoCompletionConfigs).values({
    chatId: Number(chatId),
    ownerId: Number(userId),
    sourcePageId: null,
    blocks: [],
    groups: clone(savedGroups),
    pendingInput: null,
    enabled,
    updatedAt: stamp,
  }).onConflictDoNothing({ target: autoCompletionConfigs.chatId })
    .returning({ chatId: autoCompletionConfigs.chatId }).run();
  if (!inserted?.length) throw new Error('Auto-completion settings were created concurrently; reopen the channel.');
}

async function savePendingInput(chatId, userId, pendingInput) {
  const now = Math.floor(Date.now() / 1000);
  const config = await configFor(chatId);
  if (config) {
    const updated = await db.update(autoCompletionConfigs).set({
      pendingInput,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, Number(chatId)),
      eq(autoCompletionConfigs.ownerId, Number(userId)),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!updated?.length) throw new Error('Auto-completion input state changed; reopen the group and try again.');
    return;
  }
  const inserted = await db.insert(autoCompletionConfigs).values({
    chatId: Number(chatId),
    ownerId: Number(userId),
    sourcePageId: null,
    blocks: [],
    groups: [],
    pendingInput,
    enabled: 0,
    updatedAt: now,
  }).onConflictDoNothing({ target: autoCompletionConfigs.chatId })
    .returning({ chatId: autoCompletionConfigs.chatId }).run();
  if (!inserted?.length) throw new Error('Auto-completion settings were created concurrently; retry the input.');
}

function findGroup(groups, groupId) {
  return groups.findIndex((group) => group.id === groupId);
}

async function showGroupSettings(query, chatId, groupId) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  if (!access.ok) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureChannelPermissionText(query?.from?.language_code)
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const config = await configFor(chatId);
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'لم تعد هذه المجموعة موجودة.',
      show_alert: true,
    });
    return;
  }
  const headerBlocks = Array.isArray(group.header?.blocks) ? group.header.blocks : [];
  const signatureBlocks = Array.isArray(group.signature?.blocks) ? group.signature.blocks : [];
  const mediaBlocks = Array.isArray(group.media?.blocks) ? group.media.blocks : [];
  const buttonItems = Array.isArray(group.buttons?.items) ? group.buttons.items : [];
  const reactions = Array.isArray(group.reactions) ? group.reactions : [];
  const statusLine = (label, active, detail = '') => (
    label + ': ' + (active ? '✅ مفعل' : '❌ غير مفعل')
      + (active && detail ? ' — ' + detail : '')
  );
  const blockDetail = (blocks) => {
    const text = collectBlockText(blocks).replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, 80) : blocks.length + ' بلوك';
  };
  const summary = [
    '📋 ' + String(group.name),
    statusLine('🔌 الحالة', group.enabled),
    statusLine('🖋️ رأس الصفحة', headerBlocks.length > 0, blockDetail(headerBlocks)),
    statusLine('✍️ التوقيع', signatureBlocks.length > 0, blockDetail(signatureBlocks)),
    statusLine('🔘 الأزرار', buttonItems.length > 0, buttonItems.length + ' زر'),
    statusLine('🖼️ إرفاق الوسائط', mediaBlocks.length > 0, blockDetail(mediaBlocks)),
    statusLine('🧷 ملصق فاصل', Boolean(group.stickerFileId)),
    statusLine('👍 ردود الفعل', reactions.length > 0, reactions.join(' ')),
  ];
  const filterSummary = group.filters?.triggerWords?.length
    || group.filters?.blockWords?.length
    || group.filters?.triggerCommand
    || group.filters?.mediaTypes?.length !== MEDIA_FILTERS.length
    ? 'مخصصة'
    : 'كل الرسائل';
  const rows = [
    [callbackButton('🔌 ' + (group.enabled ? '✅ مفعل' : '❌ غير مفعل'), 'r:auto:g-toggle:' + chatId + ':' + groupId)],
    [
      callbackButton('🖋️ رأس الصفحة', 'r:auto:target:' + chatId + ':' + groupId + ':header'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':header'),
    ],
    [
      callbackButton('✍️ التوقيع', 'r:auto:target:' + chatId + ':' + groupId + ':signature'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':signature'),
    ],
    [
      callbackButton('🔘 الأزرار', 'r:auto:target:' + chatId + ':' + groupId + ':buttons'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':buttons'),
    ],
    [
      callbackButton('🖼️ إرفاق الوسائط', 'r:auto:target:' + chatId + ':' + groupId + ':media'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':media'),
    ],
    [
      callbackButton('🧷 ملصق فاصل', 'r:auto:input:' + chatId + ':' + groupId + ':sticker'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':sticker'),
    ],
    [
      callbackButton('👍 ردود الفعل', 'r:auto:input:' + chatId + ':' + groupId + ':reactions'),
      callbackButton('👀 انظر', 'r:auto:preview:' + chatId + ':' + groupId + ':reactions'),
    ],
    [callbackButton('🔣 الفلاتر: ' + filterSummary, 'r:auto:filters:' + chatId + ':' + groupId)],
    [
      callbackButton('🗑 حذف المجموعة', 'r:auto:delete-ask:' + chatId + ':' + groupId),
      callbackButton('🔙 رجوع', 'r:auto:channel:' + chatId),
    ],
  ];
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    summary.join('\n')
      + '\n\nحدد الإضافة لتخصيصها، أو اضغط «👀 انظر» لمعاينتها. الإعدادات تبقى في الخاص.',
    rows,
    query.message.message_id || null,
  );
}

async function showGroupTargetOptions(query, chatId, groupId, kind) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  if (!config || Number(config.ownerId) !== userId || !groupById(config, groupId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureChannelPermissionText(query?.from?.language_code)
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  if (kind === 'buttons') {
    await promptGroupInput(query, chatId, groupId, 'groupButtons', kind);
    return;
  }
  const buttons = [
    [callbackButton('🧱 بلوك من المحرر', ['header', 'signature'].includes(kind)
      ? 'r:ae:o:' + chatId + ':' + groupId + ':' + kind
      : 'r:auto:editor-source:' + chatId + ':' + groupId + ':' + kind)],
    [callbackButton('✍️ نص عادي', 'r:auto:text:' + chatId + ':' + groupId + ':' + kind)],
    [callbackButton('📚 صفحة محفوظة', 'r:auto:pick-page:' + chatId + ':' + groupId + ':' + kind)],
    [callbackButton('🗑 إزالة الإضافة', 'r:auto:unset:' + chatId + ':' + groupId + ':' + kind)],
    [callbackButton('🔙 رجوع', 'r:auto:group:' + chatId + ':' + groupId)],
  ];
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    'اختر طريقة إضافة ' + ({
      header: 'رأس الصفحة',
      signature: 'التوقيع',
      media: 'الوسائط داخل المنشور',
    }[kind] || 'المحتوى') + ':',
    buttons,
    query.message.message_id || null,
  );
}

function parallelEditorTypes(kind) {
  return kind === 'media'
    ? FINAL_RICH_BLOCK_TYPES.filter((type) => MEDIA_BLOCK_TYPES.has(type)
      || type === 'collage' || type === 'slideshow')
    : FINAL_RICH_BLOCK_TYPES;
}

const PARALLEL_PROMPT_STAGES = new Set([
  'details_summary',
  'details_content',
  'quote_text',
  'quote_media_text',
  'quote_credit',
  'expandable_content',
  'expandable_credit',
  'anchor_name',
  'content',
]);

function parallelPendingMatches(config, userId, groupId, kind) {
  const pending = config?.pendingInput;
  return Number(config?.ownerId) === Number(userId)
    && Number(pending?.userId) === Number(userId)
    && pending?.kind === 'parallelEditor'
    && String(pending.groupId) === String(groupId)
    && String(pending.additionKind) === String(kind)
    && Number(pending.expiresAt || 0) > Math.floor(Date.now() / 1000);
}

async function parallelEditorContext(query, chatId, groupId, kind) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureChannelPermissionText(query?.from?.language_code)
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return null;
  }
  return { userId, config, group };
}

async function saveParallelInput(chatId, userId, pending) {
  await savePendingInput(chatId, userId, pending);
}

async function sendParallelPrompt(configChatId, userId, pending, text) {
  const sent = await api.sendMessage({
    chat_id: Number(userId),
    text: text + '\n\nردّ على هذه الرسالة لإرسال المحتوى إلى المسودة.',
  });
  const promptMessageId = Number(sent?.message_id);
  if (!Number.isSafeInteger(promptMessageId) || promptMessageId <= 0) {
    throw new Error('Telegram did not return the parallel editor prompt message ID.');
  }
  await saveParallelInput(configChatId, userId, { ...pending, promptMessageId });
}

function parallelPromptText(type, stage) {
  if (stage === 'details_summary') return 'أرسل عنوان بلوك التفاصيل.';
  if (stage === 'details_content') return 'أرسل محتوى التفاصيل كنص أو رسالة غنية.';
  if (stage === 'quote_text') return 'أرسل نص الاقتباس.';
  if (stage === 'quote_media_text') return 'أرسل نص الاقتباس الذي يرافق الوسائط.';
  if (stage === 'quote_credit') return 'أرسل اسم الكاتب، أو /skip لتخطيه.';
  if (stage === 'expandable_content') return 'أرسل محتوى الاقتباس القابل للطي.';
  if (stage === 'expandable_credit') return 'أرسل اسم الكاتب، أو /skip لتخطيه.';
  if (stage === 'anchor_name') return 'أرسل اسماً للرابط الداخلي.';
  const prompts = {
    paragraph: 'أرسل نص الفقرة.',
    heading: 'أرسل نص العنوان.',
    preformatted: 'أرسل النص المنسق مسبقاً.',
    footer: 'أرسل نص التذييل.',
    mathematical_expression: 'أرسل محتوى المعادلة.',
    list: 'أرسل عناصر القائمة، كل عنصر في سطر.',
    table: 'أرسل صفوف الجدول، كل صف في سطر وافصل الأعمدة بالرمز |.',
    collage: 'أرسل صورة أو فيديو لإضافته إلى الكولاج.',
    slideshow: 'أرسل صورة أو فيديو لإضافته إلى عرض الشرائح.',
    map: 'أرسل موقعاً من مرفقات Telegram.',
    animation: 'أرسل صورة متحركة GIF.',
    audio: 'أرسل ملفاً صوتياً.',
    document: 'أرسل ملفاً.',
    photo: 'أرسل صورة.',
    video: 'أرسل فيديو.',
    voice: 'أرسل رسالة صوتية.',
  };
  return prompts[type] || 'أرسل محتوى البلوك المحدد.';
}

function parallelBlockFromMessage(message, pending) {
  const type = String(pending?.selectedType || '');
  if (type === 'map') {
    return message?.location
      ? makeBlock('map', mapData(message.location.latitude, message.location.longitude))
      : null;
  }
  if (type === 'collage' || type === 'slideshow') {
    const children = messageToBlocks(message)
      .filter((block) => ['photo', 'video'].includes(String(block?.type || '')))
      .map((block, position) => ({ ...block, position }));
    return children.length
      ? makeBlock(type, { children, caption_html: null, credit_html: null })
      : null;
  }
  if (MEDIA_BLOCK_TYPES.has(type)) {
    const parsed = messageToBlocks(message);
    const block = parsed.find((item) => String(item?.type || '') === type);
    if (!block) return null;
    const caption = parsed.find((item) => item?.type === 'caption');
    if (caption) {
      block.data.caption_html = caption.data?.html || null;
      block.data.caption_text = caption.data?.text || null;
      block.data.caption_rich_text = caption.data?.rich_text ?? null;
    }
    return block;
  }
  if (!message || typeof message.text !== 'string' || !message.text) return null;
  if (![
    'paragraph', 'heading', 'preformatted', 'footer',
    'mathematical_expression', 'list', 'table',
  ].includes(type)) return null;
  const data = textData(
    message,
    type,
    Number(pending?.headingSize || 2),
    messageRichText(message),
    messageHtmlText(message),
    String(pending?.listKind || 'bullet'),
  );
  return makeBlock(type, data);
}

function parallelBlockText(block, languageCode) {
  const text = String(block?.data?.text || block?.data?.quote_text || block?.text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return blockLabel(block?.type, languageCode)
    + (text ? ' · ' + text.slice(0, 32) : '');
}

async function showParallelEditorMenu(query, chatId, groupId, kind, pending) {
  const languageCode = query?.from?.language_code;
  const types = parallelEditorTypes(kind);
  const buttons = [];
  for (let index = 0; index < types.length; index += 2) {
    buttons.push(types.slice(index, index + 2).map((type) => callbackButton(
      blockLabel(type, languageCode),
      'r:ae:t:' + chatId + ':' + groupId + ':' + kind + ':' + type,
    )));
  }
  const blocks = Array.isArray(pending.blocks) ? pending.blocks : [];
  for (let index = 0; index < blocks.length; index += 1) {
    buttons.push([callbackButton(
      '🗑 ' + (index + 1) + '. ' + parallelBlockText(blocks[index], languageCode).slice(0, 50),
      'r:ae:rm:' + chatId + ':' + groupId + ':' + kind + ':' + index,
    )]);
  }
  buttons.push([
    callbackButton('✅ حفظ الحذف', 'r:ae:s:' + chatId + ':' + groupId + ':' + kind),
    callbackButton('إلغاء', 'r:ae:c:' + chatId + ':' + groupId + ':' + kind),
  ]);
  const screenMessageId = await sendScreen(
    query?.message?.chat?.id || query?.chat?.id,
    '🧩 محرر مستقل — ' + (kind === 'signature' ? 'التوقيع' : kind === 'header' ? 'رأس الصفحة' : 'الوسائط')
      + '\nالبلوكات الحالية: ' + blocks.length
      + '\nاختر بلوكاً؛ يُحفظ ويُغلق المحرر بعد اكتمال محتواه. حذف بلوك يحتاج حفظاً صريحاً.',
    buttons,
    Number(pending.menuMessageId || query?.message?.message_id) || null,
  );
  if (Number.isSafeInteger(Number(screenMessageId))
      && Number(screenMessageId) > 0
      && Number(screenMessageId) !== Number(pending.menuMessageId || 0)) {
    await saveParallelInput(chatId, Number(pending.userId), {
      ...pending,
      menuMessageId: Number(screenMessageId),
    });
  }
}

async function saveParallelAddition(config, userId, groupId, kind, blocks) {
  const groups = groupsFor(config);
  const index = findGroup(groups, String(groupId));
  if (index < 0) throw new Error('Parallel editor target group disappeared before saving.');
  groups[index] = {
    ...groups[index],
    [kind]: {
      pageId: null,
      blocks: normalizeBlocks(clone(blocks)),
    },
  };
  await saveGroups(Number(config.chatId), userId, groups, config);
}

async function startParallelEditor(query, chatId, groupId, kind) {
  const context = await parallelEditorContext(query, chatId, groupId, kind);
  if (!context) return;
  const { userId, config, group } = context;
  const pending = config.pendingInput;
  const pendingIsActive = pending
    && Number(pending.expiresAt || 0) > Math.floor(Date.now() / 1000);
  const replacingParallelEditor = pendingIsActive
    && pending.kind === 'parallelEditor'
    && Number(pending.userId) === userId;
  if (pendingIsActive && !replacingParallelEditor) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'يوجد إدخال معلّق لهذه القناة. أكمله أو ألغِه أولاً.',
      show_alert: true,
    });
    return;
  }
  const blocks = normalizeBlocks(clone(group[kind]?.blocks || []));
  if (blocks.length && !onlySupportedAdditionBlocks(blocks)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'تعذر فتح المحرر لأن الإضافة الحالية غير صالحة. لم يتم تغييرها.',
      show_alert: true,
    });
    return;
  }
  const next = {
    userId,
    kind: 'parallelEditor',
    groupId,
    additionKind: kind,
    stage: 'choose',
    blocks,
    menuMessageId: Number(query?.message?.message_id || 0),
    promptMessageId: null,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
  };
  await saveParallelInput(chatId, userId, next);
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    ...(replacingParallelEditor ? { text: 'أُغلق المحرر السابق وأُلغيت مسودته.' } : {}),
  });
  await showParallelEditorMenu(query, chatId, groupId, kind, next);
}

async function loadParallelPending(query, chatId, groupId, kind) {
  const context = await parallelEditorContext(query, chatId, groupId, kind);
  if (!context) return null;
  if (!parallelPendingMatches(context.config, context.userId, groupId, kind)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'انتهت جلسة المحرر المستقل. افتحها من جديد.',
      show_alert: true,
    });
    return null;
  }
  const pending = context.config.pendingInput;
  const expectedMenuMessageId = Number(pending.menuMessageId || 0);
  if (expectedMenuMessageId > 0
      && Number(query?.message?.message_id || 0) !== expectedMenuMessageId) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'انتهت صلاحية شاشة المحرر. افتحه من جديد.',
      show_alert: true,
    });
    return null;
  }
  return { ...context, pending };
}

async function selectParallelType(query, chatId, groupId, kind, type) {
  const context = await loadParallelPending(query, chatId, groupId, kind);
  if (!context) return;
  const { userId } = context;
  let pending = context.pending;
  if (!parallelEditorTypes(kind).includes(type)) {
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'اختيار غير صالح.', show_alert: true });
    return;
  }
  if (pending.stage !== 'choose') {
    if (PARALLEL_PROMPT_STAGES.has(String(pending.stage || ''))
        && !(Number(pending.promptMessageId) > 0)) {
      pending = {
        userId,
        kind: 'parallelEditor',
        groupId,
        additionKind: kind,
        stage: 'choose',
        blocks: normalizeBlocks(clone(pending.blocks || [])),
        menuMessageId: Number(pending.menuMessageId || query.message?.message_id) || null,
        promptMessageId: null,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      };
      await saveParallelInput(chatId, userId, pending);
    } else {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'أكمل إدخال البلوك الحالي أو ألغِه قبل اختيار بلوك آخر.',
        show_alert: true,
      });
      return;
    }
  }
  if (type === 'divider') {
    const blocks = normalizeBlocks(clone(pending.blocks || []));
    addBlock(blocks, makeBlock('divider', { html: '<hr/>' }));
    if (!onlySupportedAdditionBlocks(blocks)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'وصلت الإضافة إلى حدها التقني.',
        show_alert: true,
      });
      return;
    }
    await saveParallelAddition(context.config, userId, groupId, kind, blocks);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم حفظ البلوك.' });
    await showGroupSettings({ ...query, id: null }, chatId, groupId);
    return;
  }
  const initialStage = type === 'details' ? 'details_summary'
    : ['blockquote', 'pullquote'].includes(type) ? 'quote_text'
      : type === 'expandable_blockquote' ? 'expandable_content'
        : type === 'anchor' ? 'anchor_name'
          : type === 'list' ? 'list_kind'
            : type === 'heading' ? 'heading_size'
              : 'content';
  if (initialStage === 'anchor_name'
      && !(pending.blocks || []).some((block) => block?.type !== 'anchor')) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'أضف بلوك محتوى أولاً حتى يكون للرابط هدف.',
      show_alert: true,
    });
    return;
  }
  const next = {
    ...pending,
    selectedType: type,
    stage: initialStage,
    promptMessageId: null,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
  };
  await saveParallelInput(chatId, userId, next);
  if (initialStage === 'list_kind' || initialStage === 'heading_size') {
    const options = initialStage === 'list_kind'
      ? [
        ['نقطية', 'bullet'],
        ['مرقمة', 'numbered'],
        ['قائمة تحقق', 'checklist'],
      ]
      : [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6']];
    const optionRows = [];
    for (let index = 0; index < options.length; index += 2) {
      optionRows.push(options.slice(index, index + 2).map(([label, value]) => callbackButton(
        label,
        (initialStage === 'list_kind' ? 'r:ae:l:' : 'r:ae:h:')
          + chatId + ':' + groupId + ':' + kind + ':' + value,
      )));
    }
    optionRows.push([callbackButton('🔙 رجوع', 'r:ae:back:' + chatId + ':' + groupId + ':' + kind)]);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    const screenMessageId = await sendScreen(
      query.message.chat.id,
      initialStage === 'list_kind' ? 'اختر نوع القائمة:' : 'اختر مستوى العنوان:',
      optionRows,
      pending.menuMessageId || query.message.message_id,
    );
    if (Number.isSafeInteger(Number(screenMessageId))
        && Number(screenMessageId) > 0
        && Number(screenMessageId) !== Number(next.menuMessageId || 0)) {
      await saveParallelInput(chatId, userId, {
        ...next,
        menuMessageId: Number(screenMessageId),
      });
    }
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendParallelPrompt(
    chatId,
    userId,
    next,
    parallelPromptText(type, initialStage),
  );
}

async function handleParallelEditorCallback(query) {
  const data = String(query?.data || '');
  if (!data.startsWith('r:ae:')) return false;
  if (query?.message?.chat?.type !== 'private') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'افتح المحرر المستقل في المحادثة الخاصة مع البوت.',
      show_alert: true,
    });
    return true;
  }
  const open = data.match(/^r:ae:o:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media)$/);
  if (open) {
    await startParallelEditor(query, Number(open[1]), open[2], open[3]);
    return true;
  }
  const type = data.match(/^r:ae:t:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):([a-z_]{1,24})$/);
  if (type) {
    await selectParallelType(query, Number(type[1]), type[2], type[3], type[4]);
    return true;
  }
  const selector = data.match(/^r:ae:(l|h):(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):([a-z0-9]{1,10})$/);
  if (selector) {
    const context = await loadParallelPending(query, Number(selector[2]), selector[3], selector[4]);
    const expectedStage = selector[1] === 'l' ? 'list_kind' : 'heading_size';
    const validValue = selector[1] === 'l'
      ? ['bullet', 'numbered', 'checklist'].includes(selector[5])
      : /^[1-6]$/.test(selector[5]);
    if (!context || context.pending.stage !== expectedStage || !validValue) return true;
    const next = {
      ...context.pending,
      stage: 'content',
      promptMessageId: null,
      ...(selector[1] === 'l'
        ? { listKind: selector[5] }
        : { headingSize: Number(selector[5]) }),
    };
    await saveParallelInput(Number(selector[2]), context.userId, next);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await sendParallelPrompt(
      Number(selector[2]),
      context.userId,
      next,
      parallelPromptText(next.selectedType, 'content'),
    );
    return true;
  }
  const target = data.match(/^r:ae:a:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):(\d{1,3})$/);
  if (target) {
    const context = await loadParallelPending(query, Number(target[1]), target[2], target[3]);
    const index = Number(target[4]);
    const blocks = context?.pending.blocks || [];
    const block = blocks[index];
    if (!context || context.pending.stage !== 'anchor_target'
        || block?.type === 'anchor' || !block?.id) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'الهدف لم يعد صالحاً.', show_alert: true });
      return true;
    }
    const names = blocks.filter((item) => item?.type === 'anchor')
      .map((item) => String(item?.data?.text || ''));
    const updatedBlocks = normalizeBlocks(clone(blocks));
    addBlock(updatedBlocks, makeBlock('anchor', newAnchorData(
      context.pending.anchorDisplayName,
      block.id,
      names,
    )));
    alignLinkedAnchors(updatedBlocks);
    if (!onlySupportedAdditionBlocks(updatedBlocks)) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تعذر إضافة الرابط إلى هذه الإضافة.', show_alert: true });
      return true;
    }
    await saveParallelAddition(
      context.config,
      context.userId,
      target[2],
      target[3],
      updatedBlocks,
    );
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم حفظ البلوك.' });
    await showGroupSettings({ ...query, id: null }, Number(target[1]), target[2]);
    return true;
  }
  const remove = data.match(/^r:ae:rm:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):(\d{1,3})$/);
  if (remove) {
    const context = await loadParallelPending(query, Number(remove[1]), remove[2], remove[3]);
    const index = Number(remove[4]);
    if (!context || context.pending.stage !== 'choose'
        || index < 0 || index >= context.pending.blocks.length) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'البلوك لم يعد موجوداً.', show_alert: true });
      return true;
    }
    const blocks = normalizeBlocks(clone(context.pending.blocks));
    const removed = blocks[index];
    blocks.splice(index, 1);
    if (removed?.type !== 'anchor' && removed?.id) {
      for (let cursor = blocks.length - 1; cursor >= 0; cursor -= 1) {
        if (blocks[cursor]?.type === 'anchor'
            && String(blocks[cursor]?.data?.target_block_id || '') === String(removed.id)) {
          blocks.splice(cursor, 1);
        }
      }
    }
    normalizeBlocks(blocks);
    alignLinkedAnchors(blocks);
    const next = { ...context.pending, blocks, expiresAt: Math.floor(Date.now() / 1000) + 3600 };
    await saveParallelInput(Number(remove[1]), context.userId, next);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showParallelEditorMenu(query, Number(remove[1]), remove[2], remove[3], next);
    return true;
  }
  const action = data.match(/^r:ae:(s|c|back):(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media)$/);
  if (action) {
    const context = await loadParallelPending(query, Number(action[2]), action[3], action[4]);
    if (!context) return true;
    if (action[1] === 'back') {
      const next = {
        ...context.pending,
        stage: 'choose',
        selectedType: null,
        promptMessageId: null,
      };
      await saveParallelInput(Number(action[2]), context.userId, next);
      await api.answerCallbackQuery({ callback_query_id: query.id });
      await showParallelEditorMenu(query, Number(action[2]), action[3], action[4], next);
      return true;
    }
    if (context.pending.stage !== 'choose') {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'أكمل الإدخال أو ألغِه أولاً.', show_alert: true });
      return true;
    }
    if (action[1] === 'c') {
      const now = Math.floor(Date.now() / 1000);
      const cleared = await db.update(autoCompletionConfigs).set({
        pendingInput: null,
        updatedAt: Math.max(now, Number(context.config.updatedAt || 0) + 1),
      }).where(and(
        eq(autoCompletionConfigs.chatId, Number(action[2])),
        eq(autoCompletionConfigs.ownerId, context.userId),
        eq(autoCompletionConfigs.updatedAt, Number(context.config.updatedAt || 0)),
      )).returning({ chatId: autoCompletionConfigs.chatId }).run();
      if (!cleared?.length) throw new Error('Parallel editor changed while cancelling.');
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم الإلغاء.' });
      await showGroupSettings({ ...query, id: null }, Number(action[2]), action[3]);
      return true;
    }
    if (!onlySupportedAdditionBlocks(context.pending.blocks || [])
        && (context.pending.blocks || []).length) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'الإضافة تتجاوز حدود Telegram التقنية.', show_alert: true });
      return true;
    }
    const saved = await updateGroup(query, Number(action[2]), action[3], (group) => ({
      ...group,
      [action[4]]: {
        pageId: null,
        blocks: normalizeBlocks(clone(context.pending.blocks || [])),
      },
    }));
    if (saved) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم حفظ الإضافة.' });
      await showGroupSettings({ ...query, id: null }, Number(action[2]), action[3]);
    }
    return true;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  return true;
}

async function handleParallelEditorMessage(message, config) {
  const userId = positiveId(message?.from?.id);
  const pending = config?.pendingInput;
  if (!userId || message?.from?.is_bot
      || pending?.kind !== 'parallelEditor'
      || Number(pending.userId) !== userId
      || Number(message?.reply_to_message?.message_id) !== Number(pending.promptMessageId)
      || Number(pending.promptMessageId) <= 0) {
    return false;
  }
  const now = Math.floor(Date.now() / 1000);
  const chatId = Number(config.chatId);
  if (Number(pending.expiresAt || 0) <= now) {
    const cleared = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, chatId),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!cleared?.length) throw new Error('Expired parallel editor changed while clearing input.');
    await api.sendMessage({ chat_id: message.chat.id, text: 'انتهت صلاحية المحرر المستقل؛ افتحه من جديد.' });
    return true;
  }
  const available = await isFeatureAvailable(userId);
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const group = access.ok && Number(config.ownerId) === userId
    ? groupById(config, String(pending.groupId))
    : null;
  if (!group) {
    const cleared = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, chatId),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!cleared?.length) throw new Error('Parallel editor access changed while processing input.');
    await api.sendMessage({
      chat_id: message.chat.id,
      text: available
        ? featureChannelPermissionText(message.from?.language_code)
        : featureText(message.from?.language_code, 'accessDenied'),
    });
    return true;
  }
  if (String(message.text || '').trim() === '/cancel') {
    const cleared = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, chatId),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!cleared?.length) throw new Error('Parallel editor changed while cancelling input.');
    await api.sendMessage({ chat_id: message.chat.id, text: 'تم إلغاء المحرر المستقل.' });
    await showGroupSettings({
      from: message.from,
      message: { chat: message.chat, message_id: Number(pending.menuMessageId || 0) },
    }, chatId, String(pending.groupId));
    return true;
  }

  const type = String(pending.selectedType || '');
  let next = { ...pending, promptMessageId: null };
  if (pending.stage === 'anchor_name') {
    const displayName = String(message.text || '').split(/\s+/).filter(Boolean).join(' ').trim().slice(0, 64);
    if (!displayName) {
      await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
      return true;
    }
    next = { ...next, anchorDisplayName: displayName, stage: 'anchor_target' };
    await saveParallelInput(chatId, userId, next);
    const targets = (pending.blocks || []).map((block, index) => ({ block, index }))
      .filter(({ block }) => block?.type !== 'anchor' && block?.id);
    const rows = [];
    const choices = targets.map(({ block, index }) => callbackButton(
      (index + 1) + '. ' + parallelBlockText(block, message.from?.language_code).slice(0, 40),
      'r:ae:a:' + chatId + ':' + pending.groupId + ':' + pending.additionKind + ':' + index,
    ));
    for (let index = 0; index < choices.length; index += 2) rows.push(choices.slice(index, index + 2));
    rows.push([callbackButton('🔙 رجوع', 'r:ae:back:' + chatId + ':' + pending.groupId + ':' + pending.additionKind)]);
    const targetMenu = await api.sendMessage({
      chat_id: message.chat.id,
      text: 'اختر البلوك الذي يشير إليه الرابط الداخلي:',
      reply_markup: { inline_keyboard: rows },
    });
    const targetMenuId = Number(targetMenu?.message_id);
    if (!Number.isSafeInteger(targetMenuId) || targetMenuId <= 0) {
      throw new Error('Telegram did not return the parallel anchor target menu message ID.');
    }
    await saveParallelInput(chatId, userId, {
      ...next,
      menuMessageId: targetMenuId,
    });
    return true;
  }
  if (pending.stage === 'details_summary') {
    if (typeof message.text !== 'string' || !message.text.trim()) {
      await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
      return true;
    }
    next = {
      ...next,
      stage: 'details_content',
      addPayload: {
        summary_text: message.text,
        summary_html: messageHtmlText(message),
        summary_rich_text: messageRichText(message),
      },
    };
    await sendParallelPrompt(chatId, userId, next, parallelPromptText(type, next.stage));
    return true;
  }
  if (pending.stage === 'quote_text') {
    if (typeof message.text === 'string' && message.text.trim()) {
      next = {
        ...next,
        stage: 'quote_credit',
        addPayload: {
          quote_text: message.text,
          quote_html: messageHtmlText(message),
          quote_rich_text: messageRichText(message),
          media_children: [],
        },
      };
    } else {
      const [media, caption] = quoteMediaPayload(messageToBlocks(message));
      if (!media.length) {
        await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
        return true;
      }
      const payload = { media_children: media };
      if (caption) {
        payload.quote_text = caption.data?.text || '';
        payload.quote_html = caption.data?.html || '';
        payload.quote_rich_text = caption.data?.rich_text ?? null;
      }
      next = {
        ...next,
        stage: caption ? 'quote_credit' : 'quote_media_text',
        addPayload: payload,
      };
    }
    await sendParallelPrompt(chatId, userId, next, parallelPromptText(type, next.stage));
    return true;
  }
  if (pending.stage === 'quote_media_text') {
    if (typeof message.text !== 'string' || !message.text.trim()) {
      await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
      return true;
    }
    next = {
      ...next,
      stage: 'quote_credit',
      addPayload: {
        ...(pending.addPayload || {}),
        quote_text: message.text,
        quote_html: messageHtmlText(message),
        quote_rich_text: messageRichText(message),
      },
    };
    await sendParallelPrompt(chatId, userId, next, parallelPromptText(type, next.stage));
    return true;
  }
  if (pending.stage === 'expandable_content') {
    const children = messageToBlocks(message)
      .filter((block) => FINAL_RICH_BLOCK_TYPES.includes(String(block?.type || ''))
        && block.type !== 'details');
    if (!children.length) {
      await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
      return true;
    }
    next = { ...next, stage: 'expandable_credit', addPayload: { children } };
    await sendParallelPrompt(chatId, userId, next, parallelPromptText(type, next.stage));
    return true;
  }
  if (['quote_credit', 'expandable_credit'].includes(String(pending.stage))
      && typeof message.text !== 'string') {
    await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
    return true;
  }

  let block = null;
  if (pending.stage === 'quote_credit') {
    const creditMessage = String(message.text || '').trim() === '/skip' ? null : message;
    const payload = pending.addPayload || {};
    block = makeBlock(type, {
      ...payload,
      credit_text: creditMessage ? creditMessage.text : null,
      credit_html: creditMessage ? messageHtmlText(creditMessage) : null,
      credit_rich_text: creditMessage ? messageRichText(creditMessage) : null,
      media_children: payload.media_children || [],
    });
  } else if (pending.stage === 'expandable_credit') {
    const creditMessage = String(message.text || '').trim() === '/skip' ? null : message;
    const payload = pending.addPayload || {};
    block = makeBlock(type, {
      children: payload.children || [],
      credit_text: creditMessage ? creditMessage.text : null,
      credit_html: creditMessage ? messageHtmlText(creditMessage) : null,
      credit_rich_text: creditMessage ? messageRichText(creditMessage) : null,
    });
  } else if (pending.stage === 'details_content') {
    const children = messageToBlocks(message)
      .filter((item) => FINAL_RICH_BLOCK_TYPES.includes(String(item?.type || ''))
        && item.type !== 'details');
    if (children.length) block = makeBlock('details', {
      ...(pending.addPayload || {}),
      children,
    });
  } else if (pending.stage === 'content') {
    block = parallelBlockFromMessage(message, pending);
  }

  if (!block) {
    await api.sendMessage({ chat_id: message.chat.id, text: 'المدخل لا يطابق نوع البلوك المحدد؛ أعد المحاولة.' });
    await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
    return true;
  }
  const blocks = normalizeBlocks(clone(pending.blocks || []));
  addBlock(blocks, block);
  alignLinkedAnchors(blocks);
  if (!onlySupportedAdditionBlocks(blocks)) {
    await api.sendMessage({ chat_id: message.chat.id, text: 'الإضافة تتجاوز حدود Telegram التقنية؛ لم أضف البلوك.' });
    await sendParallelPrompt(chatId, userId, pending, parallelPromptText(type, pending.stage));
    return true;
  }
  await saveParallelAddition(config, userId, String(pending.groupId), String(pending.additionKind), blocks);
  await api.sendMessage({
    chat_id: message.chat.id,
    text: 'تم حفظ البلوك وإغلاق المحرر. افتحه مجدداً لإضافة بلوك آخر.',
  });
  await showGroupSettings({
    from: message.from,
    id: null,
    message: { chat: message.chat, message_id: Number(pending.menuMessageId || 0) },
  }, chatId, String(pending.groupId));
  return true;
}

async function showGroupPreview(query, chatId, groupId, kind) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  const deleteMarkup = groupAdditionDeleteMarkup(chatId, groupId, kind);
  const blocks = ['header', 'signature', 'media'].includes(kind)
    ? group[kind]?.blocks || []
    : [];
  if (blocks.length) {
    await api.sendRichMessage({
      chat_id: userId,
      rich_message: buildInputRichMessage(blocks, {
        userId,
        technicalOnly: true,
      }),
      reply_markup: deleteMarkup,
    });
    return;
  }
  if (kind === 'buttons' && group.buttons?.items?.length) {
    const buttons = await prepareMessageButtons(group.buttons.items);
    const replyMarkup = buildMessageButtonsKeyboard(buttons, {
      buttonsPerRow: Number(group.buttons.perRow || 1),
    });
    replyMarkup.inline_keyboard.push(deleteMarkup.inline_keyboard[0]);
    await api.sendMessage({
      chat_id: userId,
      text: 'معاينة أزرار المجموعة:',
      reply_markup: replyMarkup,
    });
    return;
  }
  if (kind === 'sticker' && group.stickerFileId) {
    await api.sendSticker({
      chat_id: userId,
      sticker: String(group.stickerFileId),
      reply_markup: deleteMarkup,
    });
    return;
  }
  if (kind === 'reactions' && group.reactions?.length) {
    await api.sendMessage({
      chat_id: userId,
      text: 'معاينة ردود الفعل:\n' + group.reactions.map((emoji) => emoji + ' 0').join('   '),
      reply_markup: deleteMarkup,
    });
    return;
  }
  await api.sendMessage({ chat_id: userId, text: 'لا توجد إضافة محفوظة لمعاينتها.' });
}

function groupAdditionDeleteMarkup(chatId, groupId, kind) {
  const labels = {
    header: 'رأس الصفحة',
    signature: 'التوقيع',
    media: 'الوسائط',
    buttons: 'الأزرار',
    sticker: 'الملصق الفاصل',
    reactions: 'ردود الفعل',
  };
  const label = labels[kind];
  if (!label) return undefined;
  return {
    inline_keyboard: [[callbackButton(
      '🗑 حذف ' + label,
      'r:auto:unset:' + chatId + ':' + groupId + ':' + kind,
    )]],
  };
}

async function showGroupFilters(query, chatId, groupId) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  const filters = group.filters || {};
  const triggers = Array.isArray(filters.triggerWords) ? filters.triggerWords : [];
  const blocked = Array.isArray(filters.blockWords) ? filters.blockWords : [];
  const mediaTypes = Array.isArray(filters.mediaTypes)
    ? filters.mediaTypes
    : MEDIA_FILTERS.map(([type]) => type);
  const text = '🔣 الفلاتر\n'
    + 'كلمات التفعيل: ' + (triggers.join('، ') || 'غير محددة') + '\n'
    + 'كلمات التجاهل: ' + (blocked.join('، ') || 'غير محددة') + '\n'
    + 'أمر التفعيل: ' + (filters.triggerCommand || 'غير محدد') + '\n'
    + 'أنواع الرسائل: ' + (mediaTypes.length === MEDIA_FILTERS.length ? 'الكل' : mediaTypes.join('، '));
  const buttons = [
    callbackButton('➕ كلمات التفعيل', 'r:auto:input:' + chatId + ':' + groupId + ':triggerWords'),
    callbackButton('⛔ كلمات التجاهل', 'r:auto:input:' + chatId + ':' + groupId + ':blockWords'),
    callbackButton('⚡ أمر التفعيل', 'r:auto:input:' + chatId + ':' + groupId + ':triggerCommand'),
    callbackButton('🗂 أنواع الرسائل', 'r:auto:media:' + chatId + ':' + groupId),
    callbackButton('🧹 مسح الفلاتر', 'r:auto:filters-clear:' + chatId + ':' + groupId),
    callbackButton('🔙 رجوع', 'r:auto:group:' + chatId + ':' + groupId),
  ];
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(query.message.chat.id, text, buttons, query.message.message_id || null);
}

async function showMediaFilters(query, chatId, groupId) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  const enabled = Array.isArray(group.filters?.mediaTypes)
    ? group.filters.mediaTypes
    : MEDIA_FILTERS.map(([type]) => type);
  const buttons = MEDIA_FILTERS.map(([type, label]) => callbackButton(
    (enabled.includes(type) ? '✅ ' : '▫️ ') + label,
    'r:auto:media-toggle:' + chatId + ':' + groupId + ':' + type,
  ));
  buttons.push(callbackButton('🔙 رجوع', 'r:auto:filters:' + chatId + ':' + groupId));
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    '🗂 أنواع الرسائل التي تطبق عليها المجموعة:\n'
      + 'تنبيه: التطبيق الحالي يعدّل الرسائل النصية فقط؛ منشورات الوسائط لا تُعدّل بعد.',
    buttons,
    query.message.message_id || null,
  );
}

async function promptGroupInput(query, chatId, groupId, kind, additionKind = null) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  if (!access.ok || (config && Number(config.ownerId) !== userId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureChannelPermissionText(query?.from?.language_code)
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  if (kind !== 'createGroup' && !groupById(config, groupId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'لم تعد هذه المجموعة موجودة.',
      show_alert: true,
    });
    return;
  }
  const prompts = {
    sticker: 'أرسل الملصق الذي تريد إرساله بعد المنشور المطابق.',
    reactions: 'أرسل رموز الإيموجي مفصولة بمسافات (حتى 8 رموز).',
    triggerWords: 'أرسل كلمات التفعيل مفصولة بفواصل أو أسطر. أرسل - لمسحها.',
    blockWords: 'أرسل كلمات التجاهل مفصولة بفواصل أو أسطر. أرسل - لمسحها.',
    triggerCommand: 'أرسل أمر التفعيل دون مسافة (مثال: /خبر). أرسل - لمسحه.',
    createGroup: 'أرسل اسماً للمجموعة (حتى 40 حرفاً).',
    additionText: 'أرسل النص العادي الذي تريد إضافته.',
  };
  const pendingInput = {
    userId,
    groupId,
    kind,
    additionKind,
    messageId: Number(query?.message?.message_id || 0),
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  };
  await savePendingInput(chatId, query.from.id, pendingInput);
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  if (kind === 'groupButtons') {
    const { fallbackText, ...guide } = {
      ...buildEditorGuideRichMessage('', query?.from?.language_code, {
        largeButton: true,
        excludeUser: true,
      }),
      fallbackText: editorGuideFallback('', query?.from?.language_code, {
        largeButton: true,
        excludeUser: true,
      }),
    };
    try {
      await api.sendRichMessage({
        chat_id: query.message.chat.id,
        rich_message: guide,
      });
    } catch (error) {
      console.warn('Could not send auto-completion button guide; using plain fallback', error);
      await api.sendMessage({
        chat_id: query.message.chat.id,
        text: fallbackText,
      });
    }
    await sendGroupButtonFormatPrompt(query.message.chat.id, chatId, userId, pendingInput);
    return;
  }
  await sendScreen(
    query.message.chat.id,
    prompts[kind] || 'أرسل القيمة المطلوبة.',
    [callbackButton('إلغاء', 'r:auto:pending-cancel:' + chatId)],
    query.message.message_id || null,
  );
}

async function sendGroupButtonFormatPrompt(promptChatId, configChatId, userId, pendingInput) {
  const sent = await api.sendMessage({
    chat_id: Number(promptChatId),
    text: 'أرسل تنسيق الزر الجديد بالرد على هذه الرسالة. أرسل - لمسح الأزرار أو /cancel للإلغاء.',
  });
  const promptMessageId = Number(sent?.message_id);
  if (!Number.isSafeInteger(promptMessageId) || promptMessageId <= 0) {
    throw new Error('Telegram did not return the button-format prompt message ID.');
  }
  await savePendingInput(configChatId, userId, {
    ...pendingInput,
    promptMessageId,
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  });
}

async function updateGroup(query, chatId, groupId, update) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  if (!config || Number(config.ownerId) !== userId) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return false;
  }
  const groups = groupsFor(config);
  const index = findGroup(groups, groupId);
  if (index < 0) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'لم تعد هذه المجموعة موجودة.',
      show_alert: true,
    });
    return false;
  }
  groups[index] = update(clone(groups[index]));
  const updatedGroups = exclusiveGroups(groups, groupId);
  await saveGroups(chatId, userId, updatedGroups, config);
  return true;
}

async function showDeleteGroupConfirmation(query, chatId, groupId) {
  const userId = positiveId(query?.from?.id);
  const access = userId ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    'حذف مجموعة «' + String(group.name) + '»؟',
    [
      callbackButton('تأكيد الحذف', 'r:auto:delete:' + chatId + ':' + groupId),
      callbackButton('إلغاء', 'r:auto:group:' + chatId + ':' + groupId),
    ],
    query.message.message_id || null,
  );
}

async function showGroupPagePicker(query, chatId, groupId, kind) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  if (!group) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  const pages = await db.select().from(richPages)
    .where(eq(richPages.ownerId, userId)).limit(50).all();
  pages.sort((left, right) => String(left.title || left.pageId)
    .localeCompare(String(right.title || right.pageId), query?.from?.language_code || 'ar'));
  const eligible = pages.filter((page) => {
    if (!onlySupportedAdditionBlocks(page.blocks)) return false;
    if (kind === 'media') return page.blocks.some(isMediaAdditionBlock);
    return true;
  });
  const pageIds = eligible.map((page) => String(page.pageId));
  const pendingInput = {
    userId,
    kind: 'pickPage',
    groupId,
    additionKind: kind,
    pageIds,
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  };
  const updated = await db.update(autoCompletionConfigs).set({
    pendingInput,
    updatedAt: Math.max(
      Math.floor(Date.now() / 1000),
      Number(config.updatedAt || 0) + 1,
    ),
  }).where(and(
    eq(autoCompletionConfigs.chatId, Number(chatId)),
    eq(autoCompletionConfigs.ownerId, userId),
    eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
  )).returning({ chatId: autoCompletionConfigs.chatId }).run();
  if (!updated?.length) throw new Error('Auto-completion settings changed; reopen the group and try again.');
  const pageButtons = eligible.map((page, index) => callbackButton(
    '📄 ' + String(page.title || page.pageId).slice(0, 48),
    'r:auto:source:' + chatId + ':' + groupId + ':' + kind + ':' + index,
  ));
  const buttons = [];
  for (let index = 0; index < pageButtons.length; index += 2) {
    buttons.push(pageButtons.slice(index, index + 2));
  }
  const existing = group[kind]?.blocks;
  if (existing?.length) {
    buttons.push([callbackButton('🗑 إزالة', 'r:auto:unset:' + chatId + ':' + groupId + ':' + kind)]);
  }
  buttons.push([callbackButton('🔙 رجوع', 'r:auto:group:' + chatId + ':' + groupId)]);
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    eligible.length
      ? (kind === 'media'
        ? 'اختر صفحة محفوظة تحتوي على وسائط، ثم اختر بلوك الوسائط لإضافته داخل المنشور.'
        : 'اختر صفحة محفوظة، ثم اختر البلوك الذي تريد إضافته.')
      : featureText(query?.from?.language_code, 'noPages'),
    buttons,
    query.message.message_id || null,
  );
}

async function showGroupBlockPicker(query, chatId, groupId, kind, pageIndex) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const pending = config?.pendingInput;
  const validPending = config
    && Number(config.ownerId) === userId
    && Number(pending?.userId) === userId
    && pending?.kind === 'pickPage'
    && String(pending.groupId) === groupId
    && String(pending.additionKind) === kind
    && Number(pending.expiresAt || 0) > Math.floor(Date.now() / 1000);
  const pageId = validPending ? pending.pageIds?.[pageIndex] : null;
  const page = pageId ? await db.select().from(richPages)
    .where(and(eq(richPages.pageId, String(pageId)), eq(richPages.ownerId, userId))).get() : null;
  if (!validPending || !page) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureText(query?.from?.language_code, 'noPages')
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  if (!['header', 'signature', 'media'].includes(kind)
      || !onlySupportedAdditionBlocks(page.blocks)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'noPages'),
      show_alert: true,
    });
    return;
  }
  const pendingSaved = await db.update(autoCompletionConfigs).set({
    pendingInput: {
      userId,
      kind: 'pickBlock',
      groupId,
      additionKind: kind,
      pageId: String(page.pageId),
      pageRevision: Number(page.revision || 0),
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    },
    updatedAt: Math.max(
      Math.floor(Date.now() / 1000),
      Number(config.updatedAt || 0) + 1,
    ),
  }).where(and(
    eq(autoCompletionConfigs.chatId, Number(chatId)),
    eq(autoCompletionConfigs.ownerId, userId),
    eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
  )).returning({ chatId: autoCompletionConfigs.chatId }).run();
  if (!pendingSaved?.length) throw new Error('Auto-completion settings changed; reopen the group and try again.');
  const selectableBlocks = page.blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => kind !== 'media' || isMediaAdditionBlock(block));
  const blockButtons = selectableBlocks.map(({ block, index }) => {
    const blockText = String(block?.data?.text || block?.text || '').replace(/\s+/g, ' ').trim();
    return callbackButton(
      (index + 1) + '. ' + blockLabel(block?.type, query?.from?.language_code)
        + (blockText ? ' · ' + blockText.slice(0, 30) : ''),
        'r:auto:block:' + chatId + ':' + groupId + ':' + kind + ':' + index,
    );
  });
  const buttons = [];
  for (let index = 0; index < blockButtons.length; index += 2) {
    buttons.push(blockButtons.slice(index, index + 2));
  }
  buttons.push([callbackButton('🔙 رجوع', 'r:auto:pick-page:' + chatId + ':' + groupId + ':' + kind)]);
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    kind === 'header' ? 'اختر بلوك الرأس من الصفحة:'
      : kind === 'signature' ? 'اختر بلوك التوقيع من الصفحة:'
        : 'اختر بلوك الوسائط لإضافته داخل المنشور:',
    buttons,
    query.message.message_id || null,
  );
}

async function showGroupEditorBlockPicker(query, chatId, groupId, kind) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  const group = config && Number(config.ownerId) === userId
    ? groupById(config, groupId)
    : null;
  const session = group ? await loadEditorSession(userId, { touch: false }) : null;
  const blocks = Array.isArray(session?.blocks) ? session.blocks : [];
  const selectable = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => onlySupportedAdditionBlocks([block])
      && (kind !== 'media' || isMediaAdditionBlock(block)));
  if (!group || !selectable.length) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: group ? 'افتح المحرر وأضف بلوكاً صالحاً أولاً.' : featureChannelPermissionText(query?.from?.language_code),
      show_alert: true,
    });
    return;
  }
  const pendingInput = {
    userId,
    kind: 'pickEditorBlock',
    groupId,
    additionKind: kind,
    editorBlockIds: blocks.map((block, index) => String(block?.id || index)),
    expiresAt: Math.floor(Date.now() / 1000) + 600,
  };
  const updated = await db.update(autoCompletionConfigs).set({
    pendingInput,
    updatedAt: Math.max(
      Math.floor(Date.now() / 1000),
      Number(config.updatedAt || 0) + 1,
    ),
  }).where(and(
    eq(autoCompletionConfigs.chatId, Number(chatId)),
    eq(autoCompletionConfigs.ownerId, userId),
    eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
  )).returning({ chatId: autoCompletionConfigs.chatId }).run();
  if (!updated?.length) throw new Error('Auto-completion settings changed; reopen the group and try again.');
  const blockButtons = selectable.map(({ block, index }) => {
    const text = String(block?.data?.text || block?.text || '').replace(/\s+/g, ' ').trim();
    return callbackButton(
      (index + 1) + '. ' + blockLabel(block?.type, query?.from?.language_code)
        + (text ? ' · ' + text.slice(0, 30) : ''),
      'r:auto:editor-block:' + chatId + ':' + groupId + ':' + kind + ':' + index,
    );
  });
  const rows = [];
  for (let index = 0; index < blockButtons.length; index += 2) {
    rows.push(blockButtons.slice(index, index + 2));
  }
  rows.push([callbackButton('🔙 رجوع', 'r:auto:target:' + chatId + ':' + groupId + ':' + kind)]);
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    'اختر بلوكاً من جلسة المحرر الحالية. لا تُغلق الجلسة ولا تعدّل محتواها من هذه القائمة.',
    rows,
    query.message.message_id || null,
  );
}

async function saveGroupEditorBlock(query, chatId, groupId, kind, blockIndex) {
  const userId = positiveId(query?.from?.id);
  const config = userId ? await configFor(chatId) : null;
  const pending = config?.pendingInput;
  const expectedId = Array.isArray(pending?.editorBlockIds)
    ? String(pending.editorBlockIds[blockIndex] ?? '')
    : '';
  const validPending = config
    && Number(config.ownerId) === userId
    && Number(pending?.userId) === userId
    && pending?.kind === 'pickEditorBlock'
    && String(pending.groupId) === groupId
    && String(pending.additionKind) === kind
    && Number(pending.expiresAt || 0) > Math.floor(Date.now() / 1000)
    && Array.isArray(pending.editorBlockIds)
    && pending.editorBlockIds[blockIndex] != null;
  const session = validPending ? await loadEditorSession(userId, { touch: false }) : null;
  const editorBlock = session?.blocks?.[blockIndex];
  const block = expectedId === String(blockIndex) && !editorBlock?.id
    ? editorBlock
    : session?.blocks?.find((item) => String(item?.id || '') === String(expectedId));
  if (!validPending || !block || !onlySupportedAdditionBlocks([block])
      || (kind === 'media' && !isMediaAdditionBlock(block))) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'تغيرت جلسة المحرر أو انتهت صلاحية الاختيار. افتح الاختيار من جديد.',
      show_alert: true,
    });
    return;
  }
  const updated = await updateGroup(query, chatId, groupId, (group) => ({
    ...group,
    [kind]: {
      pageId: null,
      blocks: [clone(block)],
    },
  }));
  if (!updated) return;
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await showGroupSettings({ ...query, id: null }, chatId, groupId);
}

async function saveGroupBlock(query, chatId, groupId, kind, blockIndex) {
  const userId = positiveId(query?.from?.id);
  const config = userId ? await configFor(chatId) : null;
  const pending = config?.pendingInput;
  const validPending = config
    && Number(config.ownerId) === userId
    && Number(pending?.userId) === userId
    && pending?.kind === 'pickBlock'
    && String(pending.groupId) === groupId
    && String(pending.additionKind) === kind
    && Number(pending.expiresAt || 0) > Math.floor(Date.now() / 1000);
  const page = validPending ? await db.select().from(richPages)
    .where(and(
      eq(richPages.pageId, String(pending.pageId)),
      eq(richPages.ownerId, userId),
      eq(richPages.revision, Number(pending.pageRevision || 0)),
    )).get() : null;
  const block = page?.blocks?.[blockIndex];
  if (!validPending || !page || !block || !onlySupportedAdditionBlocks([block])
      || (kind === 'media' && !isMediaAdditionBlock(block))) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'تغيرت الصفحة أو انتهت صلاحية الاختيار. اختر البلوك من جديد.',
      show_alert: true,
    });
    return;
  }
  const updated = await updateGroup(query, chatId, groupId, (group) => ({
    ...group,
    [kind]: {
      pageId: String(page.pageId),
      blockIndex,
      blocks: [clone(block)],
    },
  }));
  if (!updated) return;
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await showGroupSettings({ ...query, id: null }, chatId, groupId);
}

function parseList(value, limit = 20) {
  const items = String(value || '').split(/[,\n،]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length > limit || items.some((item) => item.length > 40)) return null;
  return [...new Set(items)];
}

function parseReactionEmojis(value) {
  const items = String(value || '').trim().split(/[\s,،]+/).filter(Boolean);
  if (items.length > 8 || items.some((emoji) => emoji.length > 16
      || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(emoji)
      || !/^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\uFE0E\u200D]+$/u.test(emoji))) {
    return null;
  }
  return [...new Set(items)];
}

export async function handleAutoCompletionMessage(message) {
  if (message?.chat?.type !== 'private' || !positiveId(message?.from?.id)) return false;
  const userId = Number(message.from.id);
  const configs = await db.select().from(autoCompletionConfigs)
    .where(eq(autoCompletionConfigs.ownerId, userId)).all();
  const repliedMessageId = Number(message?.reply_to_message?.message_id);
  const buttonConfig = configs.find((row) => row.pendingInput?.kind === 'groupButtons'
    && Number(row.pendingInput?.promptMessageId) === repliedMessageId
    && repliedMessageId > 0);
  if (buttonConfig) return handleGroupButtonMessage(message, buttonConfig);
  const parallelConfig = configs.find((row) => row.pendingInput?.kind === 'parallelEditor'
    && Number(row.pendingInput?.promptMessageId) === repliedMessageId
    && repliedMessageId > 0);
  if (parallelConfig) return handleParallelEditorMessage(message, parallelConfig);
  const config = configs.find((row) => row.pendingInput?.userId === userId);
  if (!config) return false;
  const pending = config.pendingInput;
  if (!['createGroup', 'sticker', 'reactions', 'triggerWords', 'blockWords', 'triggerCommand', 'additionText']
    .includes(String(pending.kind || ''))) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Number(pending.expiresAt || 0) <= now || String(message.text || '').trim() === '/cancel') {
    const cleared = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, Number(config.chatId)),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!cleared?.length) throw new Error('Auto-completion input changed while cancelling.');
    await api.sendMessage({ chat_id: message.chat.id, text: 'تم إلغاء الإدخال.' });
    return true;
  }
  const available = await isFeatureAvailable(userId);
  const access = available
    ? await verifyChannelAccess(userId, Number(config.chatId))
    : { ok: false };
  if (!access.ok || Number(config.ownerId) !== userId) {
    const cleared = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, Number(config.chatId)),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!cleared?.length) throw new Error('Auto-completion input changed while checking access.');
    await api.sendMessage({
      chat_id: message.chat.id,
      text: available
        ? featureChannelPermissionText(message.from.language_code)
        : featureText(message.from.language_code, 'accessDenied'),
    });
    return true;
  }

  let groups = groupsFor(config);
  if (pending.kind === 'createGroup') {
    const name = String(message.text || '').trim();
    if (!name || name.length > 40) {
      await api.sendMessage({ chat_id: message.chat.id, text: 'أرسل اسماً صالحاً للمجموعة.' });
      return true;
    }
    if (groups.length >= 20) {
      await api.sendMessage({ chat_id: message.chat.id, text: 'وصلت إلى الحد الأعلى للمجموعات في هذه القناة.' });
      return true;
    }
    if (groups.some((group) => String(group.name).toLocaleLowerCase() === name.toLocaleLowerCase())) {
      await api.sendMessage({ chat_id: message.chat.id, text: 'يوجد اسم مجموعة مطابق؛ اختر اسماً آخر.' });
      return true;
    }
    groups.push(defaultGroup(name));
  } else {
    const index = findGroup(groups, String(pending.groupId || ''));
    if (index < 0) {
      await db.update(autoCompletionConfigs).set({ pendingInput: null, updatedAt: now })
        .where(eq(autoCompletionConfigs.chatId, Number(config.chatId))).run();
      await api.sendMessage({ chat_id: message.chat.id, text: 'لم تعد هذه المجموعة موجودة.' });
      return true;
    }
    const group = clone(groups[index]);
    if (pending.kind === 'additionText') {
      const additionKind = String(pending.additionKind || '');
      const text = String(message.text || '').trim();
      if (!['header', 'signature', 'media'].includes(additionKind)
          || !text || text.length > 4096) {
        await api.sendMessage({ chat_id: message.chat.id, text: 'أرسل نصاً صالحاً للإضافة.' });
        return true;
      }
      const blocks = messageToBlocks({
        text: message.text,
        entities: Array.isArray(message.entities) ? message.entities : [],
      });
      group[additionKind] = { pageId: null, blocks };
    } else if (pending.kind === 'sticker') {
      if (String(message.text || '').trim() === '-') {
        group.stickerFileId = null;
        groups[index] = group;
        await saveGroups(Number(config.chatId), userId, groups, config);
        await showGroupSettings({
          from: message.from,
          message: {
            chat: { id: message.chat.id, type: 'private' },
            message_id: Number(pending.messageId || 0),
          },
        }, Number(config.chatId), String(pending.groupId));
        return true;
      }
      if (!message.sticker?.file_id) {
        await api.sendMessage({ chat_id: message.chat.id, text: 'أرسل ملصقاً من Telegram لحفظه.' });
        return true;
      }
      group.stickerFileId = String(message.sticker.file_id);
    } else if (pending.kind === 'reactions') {
      const reactions = String(message.text || '').trim() === '-'
        ? []
        : parseReactionEmojis(message.text);
      if (!reactions) {
        await api.sendMessage({ chat_id: message.chat.id, text: 'أرسل حتى 8 رموز إيموجي صالحة، أو - لمسحها.' });
        return true;
      }
      group.reactions = reactions;
    } else if (pending.kind === 'triggerWords' || pending.kind === 'blockWords') {
      const list = String(message.text || '').trim() === '-'
        ? []
        : parseList(message.text);
      if (!list) {
        await api.sendMessage({ chat_id: message.chat.id, text: 'القائمة طويلة جداً. أرسل حتى 20 كلمة، كل منها بحد أقصى 40 حرفاً.' });
        return true;
      }
      group.filters[pending.kind] = list;
    } else if (pending.kind === 'triggerCommand') {
      const command = String(message.text || '').trim();
      if (command !== '-' && !/^\/?[\p{L}\p{N}_-]{1,32}$/u.test(command)) {
        await api.sendMessage({ chat_id: message.chat.id, text: 'أرسل أمراً واحداً فقط، مثل /خبر، أو - لمسحه.' });
        return true;
      }
      group.filters.triggerCommand = command === '-' ? '' : command.replace(/^\//, '');
    }
    groups[index] = group;
  }
  await saveGroups(Number(config.chatId), userId, groups, config);
  const query = {
    from: message.from,
    message: {
      chat: { id: message.chat.id, type: 'private' },
      message_id: Number(pending.messageId || 0),
    },
  };
  if (pending.kind === 'createGroup') {
    const created = groups[groups.length - 1];
    await showGroupSettings({ ...query, id: null }, Number(config.chatId), String(created.id));
  } else {
    await showGroupSettings({ ...query, id: null }, Number(config.chatId), String(pending.groupId));
  }
  return true;
}

async function handleGroupButtonMessage(message, config) {
  const userId = Number(message.from.id);
  const pending = config.pendingInput;
  const now = Math.floor(Date.now() / 1000);
  const clearPending = async () => {
    const updated = await db.update(autoCompletionConfigs).set({
      pendingInput: null,
      updatedAt: Math.max(now, Number(config.updatedAt || 0) + 1),
    }).where(and(
      eq(autoCompletionConfigs.chatId, Number(config.chatId)),
      eq(autoCompletionConfigs.ownerId, userId),
      eq(autoCompletionConfigs.updatedAt, Number(config.updatedAt || 0)),
    )).returning({ chatId: autoCompletionConfigs.chatId }).run();
    if (!updated?.length) throw new Error('Auto-completion button input changed concurrently.');
  };
  const input = String(message.text || '').trim();
  if (Number(pending.expiresAt || 0) <= now || input === '/cancel') {
    await clearPending();
    await api.sendMessage({ chat_id: message.chat.id, text: 'تم إلغاء إدخال الأزرار.' });
    return true;
  }
  const available = await isFeatureAvailable(userId);
  const access = available
    ? await verifyChannelAccess(userId, Number(config.chatId))
    : { ok: false };
  if (!access.ok || Number(config.ownerId) !== userId) {
    await clearPending();
    await api.sendMessage({
      chat_id: message.chat.id,
      text: available
        ? featureChannelPermissionText(message.from.language_code)
        : featureText(message.from.language_code, 'accessDenied'),
    });
    return true;
  }
  const groups = groupsFor(config);
  const groupIndex = findGroup(groups, String(pending.groupId || ''));
  if (groupIndex < 0) {
    await clearPending();
    await api.sendMessage({ chat_id: message.chat.id, text: 'لم تعد هذه المجموعة موجودة.' });
    return true;
  }
  if (input === '-') {
    groups[groupIndex].buttons = { pageId: null, items: [], perRow: 1 };
    await saveGroups(Number(config.chatId), userId, groups, config);
    await api.sendMessage({ chat_id: message.chat.id, text: 'تم مسح أزرار المجموعة.' });
    await showGroupSettings({
      from: message.from,
      message: {
        chat: { id: message.chat.id, type: 'private' },
        message_id: Number(pending.messageId || 0),
      },
    }, Number(config.chatId), String(pending.groupId));
    return true;
  }
  const parsed = await parseLargeButtonInput(input, userId);
  if (parsed.error) {
    const errors = {
      format: 'صيغة الزر غير صحيحة. استخدم {اسم الزر - الوظيفة: المحتوى #اللون} كما في دليل الأزرار.',
      title: 'اسم الزر طويل؛ الحد الأقصى 64 حرفاً.',
      page: 'تعذر العثور على الصفحة المطلوبة أو أنها لا تخص حسابك.',
      user: 'رابط Telegram المباشر للحساب غير مسموح؛ استخدم رابطاً عاماً مثل https://t.me/username.',
      login: 'زر تسجيل الدخول غير متاح لهذا الحساب.',
    };
    await api.sendMessage({
      chat_id: message.chat.id,
      text: errors[parsed.error] || errors.format,
    });
    await sendGroupButtonFormatPrompt(message.chat.id, Number(config.chatId), userId, pending);
    return true;
  }
  groups[groupIndex].buttons = {
    pageId: null,
    items: parsed.buttons,
    perRow: 1,
  };
  await saveGroups(Number(config.chatId), userId, groups, config);
  await showGroupSettings({
    from: message.from,
    message: {
      chat: { id: message.chat.id, type: 'private' },
      message_id: Number(pending.messageId || 0),
    },
  }, Number(config.chatId), String(pending.groupId));
  return true;
}

async function sendScreen(chatId, text, buttons, messageId = null, parseMode = null) {
  const rows = (Array.isArray(buttons) ? buttons : [])
    .map((row) => Array.isArray(row) ? row.filter(Boolean) : [row].filter(Boolean))
    .filter((row) => row.length);
  const replyMarkup = { inline_keyboard: rows };
  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
        reply_markup: replyMarkup,
      });
      return Number(messageId);
    } catch (error) {
      const description = String(error?.description || error?.message || error).toLowerCase();
      if (description.includes('message is not modified')) return Number(messageId);
      console.warn('Could not edit auto-completion menu', error?.code || error?.name || 'Error');
    }
  }
  const sent = await api.sendMessage({
    chat_id: chatId,
    text,
    ...(parseMode ? { parse_mode: parseMode } : {}),
    reply_markup: replyMarkup,
  });
  const sentMessageId = Number(sent?.message_id);
  return Number.isSafeInteger(sentMessageId) && sentMessageId > 0 ? sentMessageId : null;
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
      ? '✨ ' + featureText(locale, 'featureName') + '\n\n'
        + featureText(locale, 'description') + '\n\n'
        + featureText(locale, 'selectChannel')
      : featureText(locale, 'noChannels'),
    buttons,
    query?.message?.message_id || null,
  );
}

function channelsToolsContent(locale, backCallback) {
  const sectionName = featureText(locale, 'featureName').split('|')[0].trim();
  const text = richTextToHtml([
    { type: 'bold', text: featureText(locale, 'channelsToolsTitle') },
    '\n\n',
    { type: 'bold', text: sectionName },
    ' : ',
    featureText(locale, 'description'),
    '\n\n',
  ]);
  return {
    text,
    buttons: [
      callbackButton(sectionName, 'r:auto:entry'),
      callbackButton('🔙 رجوع', backCallback),
    ],
  };
}

export async function openChannelsTools(chatId, languageCode) {
  const content = channelsToolsContent(languageCode, 'r:tool:open');
  await sendScreen(chatId, content.text, content.buttons, null, 'HTML');
}

async function showChannelsTools(query) {
  const locale = query?.from?.language_code;
  const content = channelsToolsContent(locale, 'r:tools');
  await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    query.message.chat.id,
    content.text,
    content.buttons,
    query.message.message_id || null,
    'HTML',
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
  if (config && Number(config.ownerId) !== userId) {
    const text = featureChannelPermissionText(query?.from?.language_code);
    if (query?.id) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text,
        show_alert: true,
      });
    } else {
      await sendScreen(screenChatId, text, [
        callbackButton('🔙 رجوع', 'r:auto:home'),
      ], query?.message?.message_id || null);
    }
    return;
  }
  const locale = query?.from?.language_code;
  const groups = groupsFor(config);
  const buttons = groups.map((group) => callbackButton(
    String(group.name).slice(0, 48),
    'r:auto:group:' + chatId + ':' + group.id,
  ));
  buttons.push(callbackButton('➕ إنشاء مجموعة إضافات', 'r:auto:create:' + chatId));
  buttons.push(callbackButton('🔙 رجوع', 'r:auto:home'));
  const title = String(access.registered?.title || chatId);
  if (query?.id) await api.answerCallbackQuery({ callback_query_id: query.id });
  await sendScreen(
    screenChatId,
    '📣 ' + title + '\n\n'
      + 'اختر مجموعة لتعديلها أو أنشئ مجموعة جديدة.',
    buttons,
    query?.message?.message_id || null,
  );
}

async function toggleGroup(query, chatId, groupId) {
  const updated = await updateGroup(query, chatId, groupId, (group) => ({
    ...group,
    enabled: !group.enabled,
  }));
  if (updated) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showGroupSettings({ ...query, id: null }, chatId, groupId);
  }
}

async function toggleMediaFilter(query, chatId, groupId, mediaType) {
  const updated = await updateGroup(query, chatId, groupId, (group) => {
    const enabled = Array.isArray(group.filters?.mediaTypes)
      ? [...group.filters.mediaTypes]
      : MEDIA_FILTERS.map(([type]) => type);
    const next = enabled.includes(mediaType)
      ? enabled.filter((type) => type !== mediaType)
      : [...enabled, mediaType];
    return { ...group, filters: { ...group.filters, mediaTypes: next } };
  });
  if (updated) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showMediaFilters({ ...query, id: null }, chatId, groupId);
  }
}

async function clearGroupFilters(query, chatId, groupId) {
  const updated = await updateGroup(query, chatId, groupId, (group) => ({
    ...group,
    filters: {
      triggerWords: [],
      blockWords: [],
      triggerCommand: '',
      mediaTypes: MEDIA_FILTERS.map(([type]) => type),
    },
  }));
  if (updated) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showGroupFilters({ ...query, id: null }, chatId, groupId);
  }
}

async function clearGroupAddition(query, chatId, groupId, kind) {
  const updated = await updateGroup(query, chatId, groupId, (group) => {
    if (kind === 'header' || kind === 'signature' || kind === 'media') {
      return { ...group, [kind]: { pageId: null, blocks: [] } };
    }
    if (kind === 'buttons') {
      return { ...group, buttons: { pageId: null, items: [], perRow: 1 } };
    }
    if (kind === 'sticker') return { ...group, stickerFileId: null };
    if (kind === 'reactions') return { ...group, reactions: [] };
    return group;
  });
  if (updated) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    await showGroupSettings({ ...query, id: null }, chatId, groupId);
  }
}

async function deleteGroup(query, chatId, groupId) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const access = available ? await verifyChannelAccess(userId, chatId) : { ok: false };
  const config = access.ok ? await configFor(chatId) : null;
  if (!config || Number(config.ownerId) !== userId || !groupById(config, groupId)) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: available
        ? featureChannelPermissionText(query?.from?.language_code)
        : featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  await saveGroups(chatId, userId, groupsFor(config).filter((group) => group.id !== groupId), config);
  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'تم حذف المجموعة.' });
  await showChannelSettings({ ...query, id: null }, chatId);
}

async function cancelPendingInput(query, chatId) {
  const userId = positiveId(query?.from?.id);
  const available = userId ? await isFeatureAvailable(userId) : false;
  const config = available ? await configFor(chatId) : null;
  if (!userId || !config || Number(config.ownerId) !== userId) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: featureText(query?.from?.language_code, 'accessDenied'),
      show_alert: true,
    });
    return;
  }
  await db.update(autoCompletionConfigs).set({
    pendingInput: null,
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(autoCompletionConfigs.chatId, chatId)).run();
  await api.answerCallbackQuery({ callback_query_id: query.id });
  const pending = config.pendingInput;
  if (pending?.groupId) {
    await showGroupSettings({ ...query, id: null }, chatId, String(pending.groupId));
  } else {
    await showChannelSettings({ ...query, id: null }, chatId);
  }
}

export async function handleAutoCompletionCallback(query) {
  const data = String(query?.data || '');
  if (data.startsWith('r:ae:')) return handleParallelEditorCallback(query);
  if (data.startsWith('r:acr:')) {
    return handleReactionCallback(query);
  }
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
  if (data === 'r:auto:entry') {
    if (await isFeatureAvailable(positiveId(query?.from?.id))) {
      await showAutoCompletionHome(query);
    } else {
      await showAutoCompletionDetails(query);
    }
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
  const groupMatch = data.match(/^r:auto:group:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (groupMatch) {
    await showGroupSettings(query, Number(groupMatch[1]), groupMatch[2]);
    return true;
  }
  const createMatch = data.match(/^r:auto:create:(-?\d{1,20})$/);
  if (createMatch) {
    const userId = positiveId(query?.from?.id);
    const available = userId ? await isFeatureAvailable(userId) : false;
    const access = available
      ? await verifyChannelAccess(userId, Number(createMatch[1]))
      : { ok: false };
    const config = access.ok ? await configFor(Number(createMatch[1])) : null;
    if (!available) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: featureText(query?.from?.language_code, 'accessDenied'),
        show_alert: true,
      });
    } else if (!access.ok || (config && Number(config.ownerId) !== userId)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: featureChannelPermissionText(query?.from?.language_code),
        show_alert: true,
      });
    } else if (groupsFor(config).length >= 20) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'وصلت إلى الحد الأعلى للمجموعات في هذه القناة.',
        show_alert: true,
      });
    } else {
      await promptGroupInput(query, Number(createMatch[1]), null, 'createGroup');
    }
    return true;
  }
  const groupToggle = data.match(/^r:auto:g-toggle:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (groupToggle) {
    await toggleGroup(query, Number(groupToggle[1]), groupToggle[2]);
    return true;
  }
  const target = data.match(/^r:auto:target:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media|buttons)$/);
  if (target) {
    await showGroupTargetOptions(query, Number(target[1]), target[2], target[3]);
    return true;
  }
  const preview = data.match(/^r:auto:preview:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media|buttons|sticker|reactions)$/);
  if (preview) {
    await showGroupPreview(query, Number(preview[1]), preview[2], preview[3]);
    return true;
  }
  const editorSource = data.match(/^r:auto:editor-source:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media)$/);
  if (editorSource) {
    await showGroupEditorBlockPicker(
      query,
      Number(editorSource[1]),
      editorSource[2],
      editorSource[3],
    );
    return true;
  }
  const editorBlock = data.match(/^r:auto:editor-block:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):(\d{1,3})$/);
  if (editorBlock) {
    await saveGroupEditorBlock(
      query,
      Number(editorBlock[1]),
      editorBlock[2],
      editorBlock[3],
      Number(editorBlock[4]),
    );
    return true;
  }
  const textInput = data.match(/^r:auto:text:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media)$/);
  if (textInput) {
    await promptGroupInput(
      query,
      Number(textInput[1]),
      textInput[2],
      'additionText',
      textInput[3],
    );
    return true;
  }
  const pickPage = data.match(/^r:auto:pick-page:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media)$/);
  if (pickPage) {
    await showGroupPagePicker(query, Number(pickPage[1]), pickPage[2], pickPage[3]);
    return true;
  }
  const sourcePage = data.match(/^r:auto:source:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):(\d{1,2})$/);
  if (sourcePage) {
    await showGroupBlockPicker(
      query,
      Number(sourcePage[1]),
      sourcePage[2],
      sourcePage[3],
      Number(sourcePage[4]),
    );
    return true;
  }
  const block = data.match(/^r:auto:block:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media):(\d{1,2})$/);
  if (block) {
    await saveGroupBlock(
      query,
      Number(block[1]),
      block[2],
      block[3],
      Number(block[4]),
    );
    return true;
  }
  const unsetAddition = data.match(/^r:auto:unset:(-?\d{1,20}):([a-z0-9]{1,10}):(header|signature|media|buttons|sticker|reactions)$/);
  if (unsetAddition) {
    await clearGroupAddition(query, Number(unsetAddition[1]), unsetAddition[2], unsetAddition[3]);
    return true;
  }
  const filters = data.match(/^r:auto:filters:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (filters) {
    await showGroupFilters(query, Number(filters[1]), filters[2]);
    return true;
  }
  const mediaFilters = data.match(/^r:auto:media:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (mediaFilters) {
    await showMediaFilters(query, Number(mediaFilters[1]), mediaFilters[2]);
    return true;
  }
  const mediaToggle = data.match(/^r:auto:media-toggle:(-?\d{1,20}):([a-z0-9]{1,10}):(text|photo|video|animation|audio|voice|document|sticker|video_note)$/);
  if (mediaToggle) {
    await toggleMediaFilter(query, Number(mediaToggle[1]), mediaToggle[2], mediaToggle[3]);
    return true;
  }
  const clearFilters = data.match(/^r:auto:filters-clear:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (clearFilters) {
    await clearGroupFilters(query, Number(clearFilters[1]), clearFilters[2]);
    return true;
  }
  const input = data.match(/^r:auto:input:(-?\d{1,20}):([a-z0-9]{1,10}):(sticker|reactions|triggerWords|blockWords|triggerCommand)$/);
  if (input) {
    await promptGroupInput(query, Number(input[1]), input[2], input[3]);
    return true;
  }
  const deleteAsk = data.match(/^r:auto:delete-ask:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (deleteAsk) {
    await showDeleteGroupConfirmation(query, Number(deleteAsk[1]), deleteAsk[2]);
    return true;
  }
  const deleteConfirmed = data.match(/^r:auto:delete:(-?\d{1,20}):([a-z0-9]{1,10})$/);
  if (deleteConfirmed) {
    await deleteGroup(query, Number(deleteConfirmed[1]), deleteConfirmed[2]);
    return true;
  }
  const pendingCancel = data.match(/^r:auto:pending-cancel:(-?\d{1,20})$/);
  if (pendingCancel) {
    await cancelPendingInput(query, Number(pendingCancel[1]));
    return true;
  }
  await api.answerCallbackQuery({ callback_query_id: query.id });
  return true;
}

function normalizedFilterText(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase();
}

function collectBlockText(blocks) {
  const parts = [];
  const collect = (items) => {
    for (const block of Array.isArray(items) ? items : []) {
      const data = block?.data || {};
      if (typeof data.text === 'string') parts.push(data.text);
      if (typeof block?.text === 'string') parts.push(block.text);
      if (Array.isArray(block?.blocks)) collect(block.blocks);
      if (Array.isArray(data.blocks)) collect(data.blocks);
      if (Array.isArray(data.native_data?.blocks)) collect(data.native_data.blocks);
    }
  };
  collect(blocks);
  return parts.join('\n');
}

function messageText(message) {
  return String(message?.text || message?.caption || collectBlockText(message?.rich_message?.blocks));
}

function mediaTypeForMessage(message) {
  if (message?.rich_message) {
    const types = Array.isArray(message.rich_message.blocks)
      ? message.rich_message.blocks.map((block) => String(block?.type || ''))
      : [];
    const nativeType = types
      .map((type) => type === 'voice_note' ? 'voice' : type)
      .find((type) => MEDIA_FILTERS.some(([mediaType]) => mediaType === type));
    if (nativeType) return nativeType;
  }
  for (const [type] of MEDIA_FILTERS) {
    if (type === 'text') continue;
    if (message?.[type] != null) return type;
  }
  if (message?.media_group_id != null) {
    if (message?.photo != null) return 'photo';
    if (message?.video != null) return 'video';
  }
  return 'text';
}

function isReplaceableMediaPost(message) {
  return !message?.rich_message
    && message?.media_group_id == null
    && ['photo', 'video', 'animation', 'audio', 'document', 'voice'].some(
      (key) => message?.[key] != null,
    );
}

function firstTokenMatches(text, command) {
  const token = String(text || '').match(/^(\S+)/u)?.[1] || '';
  const normalizedToken = token.replace(/^\//, '').split('@', 1)[0];
  const normalizedCommand = String(command || '').replace(/^\//, '').split('@', 1)[0];
  return Boolean(normalizedCommand) && normalizedFilterText(normalizedToken) === normalizedFilterText(normalizedCommand);
}

function groupMatches(group, text, mediaType = 'text') {
  if (!group?.enabled) return false;
  const filters = group.filters || {};
  const mediaTypes = Array.isArray(filters.mediaTypes)
    ? filters.mediaTypes
    : MEDIA_FILTERS.map(([type]) => type);
  if (!mediaTypes.includes(mediaType)) return false;
  const normalized = normalizedFilterText(text);
  const triggers = Array.isArray(filters.triggerWords) ? filters.triggerWords : [];
  const blocked = Array.isArray(filters.blockWords) ? filters.blockWords : [];
  if (triggers.length && !triggers.some((word) => normalized.includes(normalizedFilterText(word)))) return false;
  if (blocked.some((word) => normalized.includes(normalizedFilterText(word)))) return false;
  if (filters.triggerCommand && !firstTokenMatches(text, filters.triggerCommand)) return false;
  return true;
}

function withoutTriggerCommand(message, command) {
  const key = typeof message?.text === 'string' ? 'text'
    : typeof message?.caption === 'string' ? 'caption'
      : null;
  if (!key || !firstTokenMatches(message[key], command)) return message;
  const match = message[key].match(/^(\S+)(?:\s+|$)/u);
  if (!match) return message;
  const removed = match[0].length;
  const next = { ...message, [key]: message[key].slice(removed) };
  const entitiesKey = key === 'text' ? 'entities' : 'caption_entities';
  if (Array.isArray(message[entitiesKey])) {
    next[entitiesKey] = message[entitiesKey]
      .filter((entity) => Number(entity.offset || 0) + Number(entity.length || 0) > removed)
      .map((entity) => {
        const offset = Number(entity.offset || 0);
        const end = offset + Number(entity.length || 0);
        if (offset >= removed) return { ...entity, offset: offset - removed };
        if (end > removed) return { ...entity, offset: 0, length: end - removed };
        return null;
      })
      .filter(Boolean);
  }
  return next;
}

function applicableGroups(config, text, mediaType = 'text') {
  return groupsFor(config).filter((group) => groupMatches(group, text, mediaType));
}

function additionBlocks(groups, name) {
  return groups.flatMap((group) => (
    onlySupportedAdditionBlocks(group?.[name]?.blocks) ? group[name].blocks : []
  ));
}

function mergedReplyMarkup(original, additions) {
  const rows = [
    ...(Array.isArray(original?.inline_keyboard) ? clone(original.inline_keyboard) : []),
    ...(Array.isArray(additions?.inline_keyboard) ? additions.inline_keyboard : []),
  ].filter((row) => Array.isArray(row) && row.length);
  return rows.length ? { inline_keyboard: rows } : null;
}

function reactionKeyboard(groups) {
  const buttons = [];
  for (const group of groups) {
    for (const [index, emoji] of (Array.isArray(group.reactions) ? group.reactions : []).entries()) {
      buttons.push({
        text: emoji + ' 0',
        callback_data: 'r:acr:' + group.id + ':' + index,
      });
    }
  }
  return buttons;
}

export async function applyAutoCompletionToPublish(userId, chatId, blocks, sourcePageId = null) {
  if (!positiveId(userId) || !await isFeatureAvailable(userId)) return blocks;
  const config = await configFor(chatId);
  if (!config?.enabled || Number(config.ownerId) !== Number(userId)) return blocks;
  if (sourcePageId && String(sourcePageId) === String(config.sourcePageId)) return blocks;
  const text = collectBlockText(blocks);
  const matched = applicableGroups(config, text);
  if (!matched.length) return blocks;
  return reindex([
    ...additionBlocks(matched, 'header'),
    ...blocks,
    ...additionBlocks(matched, 'media'),
    ...additionBlocks(matched, 'signature'),
  ]);
}

export async function applyAutoCompletionToChannelPost(message) {
  const chatId = Number(message?.chat?.id);
  const messageId = Number(message?.message_id);
  if (message?.chat?.type !== 'channel'
      || !Number.isSafeInteger(chatId)
      || !Number.isSafeInteger(messageId)
      || messageId <= 0
      || message?.media_group_id != null) return false;
  const config = await configFor(chatId);
  if (!config?.enabled || !await isFeatureAvailable(config.ownerId)) return false;

  const originalText = messageText(message);
  const mediaType = mediaTypeForMessage(message);
  let matched = applicableGroups(config, originalText, mediaType);
  if (message?.rich_message) {
    matched = matched.filter((group) => !group.filters?.triggerCommand);
  }
  if (!matched.length) return false;
  const commandGroup = matched.find((group) => group.filters?.triggerCommand);
  const sourceMessage = commandGroup && !message?.rich_message
    ? withoutTriggerCommand(message, commandGroup.filters.triggerCommand)
    : message;
  const currentBlocks = messageToBlocks(sourceMessage);
  if (!onlySupportedAdditionBlocks(currentBlocks)) return false;
  const combined = reindex([
    ...additionBlocks(matched, 'header'),
    ...currentBlocks,
    ...additionBlocks(matched, 'media'),
    ...additionBlocks(matched, 'signature'),
  ]);
  if (!onlySupportedAdditionBlocks(combined)) return false;
  const replaceMedia = isReplaceableMediaPost(message);
  if (replaceMedia && !await canReplaceChannelMedia(chatId)) {
    throw new Error('CHANNEL_REPLACEMENT_PERMISSION_REQUIRED');
  }

  const buttonGroups = matched.filter((group) => Array.isArray(group?.buttons?.items)
    && group.buttons.items.length);
  const addedButtons = [];
  for (const group of buttonGroups) {
    addedButtons.push(...await prepareMessageButtons(group.buttons.items));
  }
  const buttonMarkup = addedButtons.length
    ? buildMessageButtonsKeyboard(addedButtons, {
      buttonsPerRow: Math.max(...buttonGroups.map((group) => Number(group.buttons?.perRow || 1))),
    })
    : null;
  const reactions = reactionKeyboard(matched);
  const reactionRows = [];
  for (let index = 0; index < reactions.length; index += 8) {
    reactionRows.push(reactions.slice(index, index + 8));
  }
  const addedMarkup = {
    inline_keyboard: [
      ...(buttonMarkup?.inline_keyboard || []),
      ...reactionRows,
    ],
  };
  const replyMarkup = mergedReplyMarkup(message.reply_markup, addedMarkup);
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

  let eventKey = key;
  let replacementShowcaseMessage = null;
  try {
    if (replaceMedia) {
      const sent = await api.sendRichMessage({
        chat_id: chatId,
        rich_message: richMessage,
        disable_notification: true,
        ...(message?.has_protected_content ? { protect_content: true } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
      const replacementMessageId = positiveId(sent?.message_id);
      if (!replacementMessageId || replacementMessageId === messageId) {
        throw new Error('CHANNEL_REPLACEMENT_MESSAGE_ID_MISSING');
      }
      replacementShowcaseMessage = {
        ...message,
        ...sent,
        message_id: replacementMessageId,
        rich_message: richMessage,
      };
      const replacementKey = channelEventKey(chatId, replacementMessageId);
      const replacementEvent = await db.insert(autoCompletionPostEvents).values({
        key: replacementKey,
        chatId,
        messageId: replacementMessageId,
        status: 'applied',
        expiresAt: stamp + POST_EVENT_TTL_SECONDS,
        updatedAt: Math.floor(Date.now() / 1000),
      }).onConflictDoNothing({
        target: autoCompletionPostEvents.key,
      }).returning({ key: autoCompletionPostEvents.key }).run();
      if (!replacementEvent?.length) {
        throw new Error('CHANNEL_REPLACEMENT_EVENT_CONFLICT');
      }
      await db.update(autoCompletionPostEvents).set({
        status: 'replacement_sent',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, key)).run();
      eventKey = replacementKey;
      try {
        await api.deleteMessage({ chat_id: chatId, message_id: messageId });
      } catch (error) {
        await db.update(autoCompletionPostEvents).set({
          status: 'delete_uncertain',
          updatedAt: Math.floor(Date.now() / 1000),
        }).where(eq(autoCompletionPostEvents.key, key)).run();
        await db.update(autoCompletionPostEvents).set({
          status: 'delete_uncertain',
          updatedAt: Math.floor(Date.now() / 1000),
        }).where(eq(autoCompletionPostEvents.key, replacementKey)).run();
        throw error;
      }
      await db.update(autoCompletionPostEvents).set({
        status: 'replaced',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, key)).run();
      await db.update(autoCompletionPostEvents).set({
        status: 'edited',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, replacementKey)).run();
    } else {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        rich_message: richMessage,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
      await db.update(autoCompletionPostEvents).set({
        status: 'edited',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, key)).run();
    }
  } catch (error) {
    if (eventKey === key) {
      await db.update(autoCompletionPostEvents).set({
        status: 'uncertain',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, key)).run();
    }
    throw error;
  }

  for (const group of matched) {
    if (!group.stickerFileId) continue;
    await db.update(autoCompletionPostEvents).set({
      status: 'sticker_sending',
      updatedAt: Math.floor(Date.now() / 1000),
    }).where(eq(autoCompletionPostEvents.key, eventKey)).run();
    try {
      await api.sendSticker({ chat_id: chatId, sticker: String(group.stickerFileId) });
    } catch (error) {
      await db.update(autoCompletionPostEvents).set({
        status: 'sticker_uncertain',
        updatedAt: Math.floor(Date.now() / 1000),
      }).where(eq(autoCompletionPostEvents.key, eventKey)).run();
      throw error;
    }
  }
  await db.update(autoCompletionPostEvents).set({
    status: 'applied',
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(autoCompletionPostEvents.key, eventKey)).run();
  return replacementShowcaseMessage || true;
}
