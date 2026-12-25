import { isDeveloper } from 'lib/developer-access';
import { getEditorEntitlement } from 'lib/editor-subscriptions';
import { validateStoredButton } from 'lib/button-validation';
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { richPages } from 'schema';
import {
  DETAILS_CHILD_TYPES,
  FINAL_RICH_BLOCK_TYPES,
  MEDIA_CAPTION_TYPES,
  QUOTE_TYPES,
  addBlock,
  editableTableData,
  getBlockById,
  makeBlock,
  mapData,
  moveBlock,
  normalizeBlocks,
  replaceBlockData,
  setAllTableCellsStyle,
  setTableCellStyle,
  tableDataForStorage,
  tableFlag,
  tableRows,
  textData,
  validateEditorLimits,
} from 'lib/editor-blocks';
import {
  blockPage,
  buildAnchorTargetKeyboard,
  buildBlockEditorKeyboard,
  buildDetailsChildTypeKeyboard,
  buildDetailsContentKeyboard,
  buildDetailsInnerBlockKeyboard,
  buildDetailsInnerBlocksKeyboard,
  buildDetailsInnerDeleteKeyboard,
  buildEditorKeyboard,
  buildHeadingLevelKeyboard,
  buildListTypeKeyboard,
  editorCopy,
  editorDashboardRichMessage,
  editorLanguage,
} from 'lib/editor-block-ui';
import {
  loadEditorSession,
  rememberEditorState,
  resetEditorTransientState,
  setEditorState,
  updateEditorSession,
  trustedEditorQuotaBaseline,
} from 'lib/editor-session';
import {
  messageToBlocks,
  quoteMediaPayload,
  replacementData,
} from 'lib/editor-import';
import { buildEditorGuideRichMessage, editorGuideFallback } from 'lib/editor-guide';
import {
  alignLinkedAnchors,
  anchorName,
  newAnchorData,
  setAnchorDisplayName,
} from 'lib/editor-anchors';
import {
  messageHtmlText,
  messageRichText,
  inlineButtonRichText,
  parseInlineButtonMarker,
  plainRichText,
} from 'lib/rich-text';
import { normalizePageTitle } from 'lib/page-delivery';
import { buildSingleBlockRichMessage } from 'lib/editor-renderer';
import {
  albumToken,
  clearAlbum,
  readAlbumBatch,
  readAlbumBlocks,
  rememberAlbumPart,
} from 'lib/editor-albums';
import {
  checklistPrompt,
  loginUrlRestrictionMessage,
  resolveLanguage,
  resolveUserLanguage,
  t,
  tr,
  withSupportContact,
} from 'lib/i18n';
import { requestEditorLimitConfirmation } from 'lib/editor-limit-confirmation';

const SIMPLE_TEXT_TYPES = new Set([
  'mathematical_expression',
  'list',
  'table',
]);

const MEDIA_TYPES = new Set([
  'photo',
  'video',
  'animation',
  'audio',
  'voice',
  'document',
]);

const CONTAINER_TYPES = new Set(['collage', 'slideshow']);
const SLIDESHOW_LIMIT = 50;
const MAX_SLIDESHOW_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_SLIDESHOW_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_MEDIA_DIMENSION = 10000;
const MAX_IMAGE_PIXELS = 40000000;

function validateSlideshowMessage(message) {
  const photo = Array.isArray(message?.photo) && message.photo.length
    ? message.photo.at(-1)
    : null;
  const video = message?.video && typeof message.video === 'object'
    ? message.video
    : null;
  const media = photo || video;
  if (!media) return true;
  const maxBytes = photo ? MAX_SLIDESHOW_IMAGE_BYTES : MAX_SLIDESHOW_VIDEO_BYTES;
  const fileSize = Number(media.file_size || 0);
  if (fileSize > maxBytes) return false;
  const width = Number(media.width || 0);
  const height = Number(media.height || 0);
  if (width > MAX_MEDIA_DIMENSION || height > MAX_MEDIA_DIMENSION) return false;
  if (width > 0 && height > 0 && width * height > MAX_IMAGE_PIXELS) return false;
  return true;
}

function code(source) {
  return source?.from?.language_code || 'en';
}

function localeOf(source) {
  return resolveLanguage(typeof source === 'string' ? source : code(source));
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

async function answer(query, text = null, alert = false) {
  try {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      ...(text ? { text, show_alert: alert } : {}),
    });
  } catch {}
}

async function deleteQuietly(chatId, messageId) {
  if (!chatId || !messageId) return;
  try {
    await api.deleteMessage({ chat_id: chatId, message_id: messageId });
  } catch {}
}

async function editMessage(chatId, messageId, content, replyMarkup) {
  try {
    const rich = content && typeof content === 'object' && Array.isArray(content.blocks);
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      ...(rich ? { rich_message: content } : { text: content }),
      reply_markup: replyMarkup,
    });
  } catch (error) {
    const reason = String(error?.description || error?.message || error).toLowerCase();
    if (!reason.includes('message is not modified')) throw error;
  }
}

async function editRichMessage(chatId, messageId, richMessage) {
  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      rich_message: richMessage,
      reply_markup: { inline_keyboard: [] },
    });
  } catch (error) {
    const reason = String(error?.description || error?.message || error).toLowerCase();
    if (!reason.includes('message is not modified')) throw error;
  }
}

async function editManagementRich(session, richMessage) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId || !messageId) return false;
  await editRichMessage(chatId, messageId, richMessage);
  return true;
}

async function editManagement(session, text, replyMarkup) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId || !messageId) return false;
  await editMessage(chatId, messageId, text, replyMarkup);
  return true;
}

function isMissingMessageTarget(error) {
  const reason = String(error?.description || error?.message || error).toLowerCase();
  return reason.includes('message to edit not found')
    || reason.includes('message_id_invalid');
}

async function editOrRepostManagement(userId, session, fallbackChatId, fallbackMessageId, content, replyMarkup) {
  const chatId = fallbackChatId || session?.managementChatId || session?.chatId;
  const messageId = fallbackMessageId || session?.managementMessageId;
  if (!chatId || !messageId) return false;
  try {
    await editMessage(chatId, messageId, content, replyMarkup);
    await updateEditorSession(userId, {
      managementChatId: chatId,
      managementMessageId: messageId,
    });
    return { chatId, messageId };
  } catch (error) {
    if (!isMissingMessageTarget(error)) throw error;
  }
  const rich = content && typeof content === 'object' && Array.isArray(content.blocks);
  const sent = rich
    ? await api.sendRichMessage({
      chat_id: chatId,
      rich_message: content,
      reply_markup: replyMarkup,
    })
    : await api.sendMessage({
      chat_id: chatId,
      text: content,
      reply_markup: replyMarkup,
    });
  await updateEditorSession(userId, {
    managementChatId: sent.chat?.id || chatId,
    managementMessageId: sent.message_id,
  });
  return {
    chatId: sent.chat?.id || chatId,
    messageId: sent.message_id,
  };
}

async function sendPrompt(userId, chatId, text, replyMarkup = undefined) {
  const isRich = text && typeof text === 'object' && Array.isArray(text.blocks);
  let sent;
  if (isRich) {
    const { fallbackText, ...richMessage } = text;
    try {
      sent = await api.sendRichMessage({
        chat_id: chatId,
        rich_message: richMessage,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } catch (error) {
      if (typeof fallbackText !== 'string') throw error;
      console.warn('Could not send rich editor prompt; using plain fallback', error);
      sent = await api.sendMessage({
        chat_id: chatId,
        text: fallbackText,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    }
  } else {
    sent = await api.sendMessage({
      chat_id: chatId,
      text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
  await updateEditorSession(userId, {
    addPromptChatId: sent.chat?.id || chatId,
    addPromptMessageId: sent.message_id,
  });
  return sent;
}

async function clearInputMessages(session, message) {
  const seen = new Set();
  for (const [chatId, messageId] of [
    [message?.chat?.id, message?.message_id],
    [session?.addPromptChatId, session?.addPromptMessageId],
  ]) {
    if (!chatId || !messageId) continue;
    const key = String(chatId) + ':' + String(messageId);
    if (seen.has(key)) continue;
    seen.add(key);
    await deleteQuietly(chatId, messageId);
  }
}

function limitText(result, languageCode) {
  const locale = localeOf(languageCode);
  if (result.code === 'blocks') return t(locale, 'limits.blocks', { limit: result.limit });
  if (result.code === 'characters') return t(locale, 'limits.characters', { limit: result.limit });
  if (result.code === 'table_rows') return t(locale, 'limits.table_rows', { limit: result.limit });
  if (result.code === 'table_columns') return t(locale, 'limits.table_columns', { limit: result.limit });

  if (result.code === 'nesting_depth') return locale === 'ar'
    ? 'وصلت للحد الأقصى لمستويات التداخل في باقتك: ' + result.limit
    : 'Maximum nesting levels for your plan: ' + result.limit;
  if (result.code === 'media_attachments') return locale === 'ar'
    ? 'وصلت للحد الأقصى لمرفقات الوسائط بالرسالة: ' + result.limit
    : 'Maximum media attachments per message: ' + result.limit;
  return tr(locale, 'The content exceeds an editor limit.');
}

async function repostManagement(userId, oldSession, languageCode, notice = null) {
  const latest = await loadEditorSession(userId, { touch: false });
  if (!latest) return null;
  const chatId = oldSession?.managementChatId || oldSession?.chatId;
  if (!chatId) return null;
  const sent = await api.sendRichMessage({
    chat_id: chatId,
    rich_message: editorDashboardRichMessage(latest, languageCode, notice),
    reply_markup: buildEditorKeyboard(latest, languageCode),
  });
  await updateEditorSession(userId, {
    managementChatId: sent.chat?.id || chatId,
    managementMessageId: sent.message_id,
  });
  if (oldSession?.managementMessageId && Number(oldSession.managementMessageId) !== Number(sent.message_id)) {
    await deleteQuietly(oldSession.managementChatId || chatId, oldSession.managementMessageId);
  }
  return sent;
}

async function finishAdd(userId, session, message, block, languageCode) {
  const blocks = clone(session.blocks || []);
  addBlock(blocks, block);
  alignLinkedAnchors(blocks);
  const limit = validateEditorLimits(blocks, userId, {
    previousBlocks: await trustedEditorQuotaBaseline(userId, session),
    entitlement: await getEditorEntitlement(userId),
  });
  if (!limit.ok) {
    const requested = await requestEditorLimitConfirmation({
      userId,
      session,
      candidateBlocks: blocks,
      limit,
      languageCode,
      action: 'commit',
      changes: { currentBlockId: null },
      inputMessage: message,
    });
    if (requested) return true;
    await api.sendMessage({ chat_id: message.chat.id, text: limitText(limit, languageCode) });
    return false;
  }
  await rememberEditorState(userId, session);
  await updateEditorSession(userId, {
    blocks,
    state: 'managing',
    currentBlockId: null,
    pendingAddType: null,
    pendingChildType: null,
    addStep: null,
    addPayload: {},
    expectedType: null,
    editField: null,
    headingSize: null,
    nestedDetailsId: null,
    nestedChildId: null,
    nestedAction: null,
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  await clearInputMessages(session, message);
  await repostManagement(
    userId,
    session,
    languageCode,
    editorCopy(languageCode).added,
  );
  return true;
}

async function replaceTopBlock(userId, session, message, block, replacement, languageCode) {
  const blocks = clone(session.blocks || []);
  const updated = replaceBlockData(blocks, String(block.id), replacement, 'generated');
  if (!updated) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: tr(localeOf(languageCode), 'This block no longer exists.'),
    });
    return false;
  }
  alignLinkedAnchors(blocks);
  const limit = validateEditorLimits(blocks, userId, {
    previousBlocks: await trustedEditorQuotaBaseline(userId, session),
    entitlement: await getEditorEntitlement(userId),
  });
  if (!limit.ok) {
    const requested = await requestEditorLimitConfirmation({
      userId,
      session,
      candidateBlocks: blocks,
      limit,
      languageCode,
      action: 'commit',
      changes: { currentBlockId: null },
      inputMessage: message,
    });
    if (requested) return true;
    await api.sendMessage({ chat_id: message.chat.id, text: limitText(limit, languageCode) });
    return false;
  }
  await rememberEditorState(userId, session);
  const latest = await updateEditorSession(userId, {
    blocks,
    state: 'managing',
    currentBlockId: null,
    expectedType: null,
    editField: null,
    addPayload: {},
    headingSize: null,
    nestedDetailsId: null,
    nestedChildId: null,
    nestedAction: null,
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  await clearInputMessages(session, message);
  const current = getBlockById(latest.blocks, block.id);
  if (current) {
    await editManagement(
      latest,
      blockPage(current, latest.blocks, languageCode),
      buildBlockEditorKeyboard(current, latest.blocks, languageCode),
    );
  }
  return true;
}

function stripNative(data) {
  const result = clone(data || {});
  delete result.native;
  delete result.native_data;
  delete result.native_type;
  return result;
}

function listInputPrompt(listKind, locale) {
  if (listKind === 'checklist') return checklistPrompt(locale);
  return t(locale, listKind === 'numbered' ? 'list.numbered_prompt' : 'list.bullet_prompt');
}

function promptForAdd(type, languageCode, listKind = 'bullet') {
  const locale = localeOf(languageCode);
  const prompts = {
    mathematical_expression: t(locale, 'math.add_prompt'),
    anchor: t(locale, 'anchor.name_required'),
    list: listInputPrompt(listKind, locale),
    table: tr(locale, 'Send table rows, one per line, separating columns with |.'),
    blockquote: t(locale, 'details.send_quote'),
    expandable_blockquote: tr(locale, 'Send text or supported media.'),
    pullquote: t(locale, 'details.send_pullquote'),
    collage: t(locale, 'details.send_collage'),
    slideshow: t(locale, 'details.send_slideshow'),
    map: t(locale, 'details.send_map'),
    animation: t(locale, 'details.send_animation'),
    audio: t(locale, 'details.send_audio'),
    document: t(locale, 'details.send_document'),
    photo: t(locale, 'details.send_photo'),
    video: t(locale, 'details.send_video'),
    voice: t(locale, 'details.send_voice'),
  };
  return prompts[type] || tr(locale, 'Send the content.');
}

function promptForEdit(type, languageCode, listKind = 'bullet') {
  const locale = localeOf(languageCode);
  const prompts = {
    mathematical_expression: t(locale, 'math.edit_prompt'),
    anchor: tr(locale, 'Send the new anchor name.'),
    list: listInputPrompt(listKind, locale),
    table: tr(locale, 'Send table rows; separate columns with |.'),
    blockquote: tr(locale, 'Send new quote text or new media/file.'),
    expandable_blockquote: tr(locale, 'Send text or supported media.'),
    pullquote: tr(locale, 'Send new pull quote text or new media/file.'),
    collage: tr(locale, 'Send new photos/videos or an album for the collage.'),
    slideshow: tr(locale, 'Send new photos/videos or an album for the slideshow.'),
    map: tr(locale, 'Send the new location from Telegram attachments.'),
    animation: tr(locale, 'Send a new GIF.'),
    audio: tr(locale, 'Send new audio.'),
    document: tr(locale, 'Send the new file.'),
    photo: tr(locale, 'Send the new photo.'),
    video: tr(locale, 'Send the new video.'),
    voice: tr(locale, 'Send a new voice note.'),
    details: t(locale, 'details.replace_content_prompt'),
  };
  return prompts[type] || tr(locale, 'Send new content of the same type.');
}

const MEDIA_INPUT_GUIDE = 'Send a photo, file, voice note, video, audio file, animation (GIF), or photo album (collage). Each item is saved as its original media block type.';

function largeButtonInputPrompt(languageCode) {
  return {
    ...buildEditorGuideRichMessage('', languageCode, { largeButton: true }),
    fallbackText: editorGuideFallback('', languageCode, { largeButton: true }),
  };
}

function mediaInputPrompt(languageCode) {
  return tr(localeOf(languageCode), MEDIA_INPUT_GUIDE);
}

export async function parseLargeButtonInput(input, userId) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'format' };
  let source = raw.includes('{') || raw.includes('}')
    ? raw
    : '{' + raw + '}';
  const pageMarkers = [...source.matchAll(/\{[^{}\n]+\}/g)]
    .map(match => ({ marker: match[0], parts: parseInlineButtonMarker(match[0]) }))
    .filter(({ parts }) => parts?.[1] === 'page_callback');
  if (pageMarkers.length) {
    const pages = await db.select()
      .from(richPages)
      .where(eq(richPages.ownerId, Number(userId)))
      .all();
    for (const { marker, parts } of pageMarkers) {
      const [title, , reference, color, audience] = parts;
      const page = pages.find(item => String(item.pageId) === reference)
        || (() => {
          const matches = pages.filter(item => normalizePageTitle(item.title) === normalizePageTitle(reference));
          return matches.length === 1 ? matches[0] : null;
        })();
      if (!page) return { error: 'page' };
      const colorOption = color ? ' #' + color : '';
      const audienceOption = audience === 'subscribers' ? ' sub' : '';
      const replacement = '{' + title + ' - CBD:' + page.pageId + colorOption + audienceOption + '}';
      source = source.replace(marker, replacement);
    }
  }
  const parsed = inlineButtonRichText(source);
  const parts = Array.isArray(parsed) ? parsed : [parsed];
  const buttons = [];

  for (const part of parts) {
    if (typeof part === 'string' && !part.trim()) continue;
    if (!part || typeof part !== 'object' || Array.isArray(part) || part.type !== 'button') {
      return { error: 'format' };
    }
    const button = part.button;
    if (!button || typeof button !== 'object' || Array.isArray(button)) return { error: 'format' };
    if (String(button.text || '').length > 64) return { error: 'title' };

    const actions = [
      ['url', 'url', button.url],
      ['callback_data', 'callback_data', button.callback_data],
      ['copy_text', 'copy', button.copy_text?.text],
      ['web_app', 'web_app', button.web_app?.url],
      ['login_url', 'login_url', button.login_url?.url],
      ['switch_inline_query', 'switch_inline', button.switch_inline_query],
      ['switch_inline_query_current_chat', 'switch_inline_current', button.switch_inline_query_current_chat],
      ['disabled', 'disabled', ''],
    ].filter(([key]) => Object.hasOwn(button, key));
    if (actions.length !== 1) return { error: 'format' };
    const [, type, value] = actions[0];
    if (type === 'login_url' && !isDeveloper(userId)) return { error: 'login' };
    if (type === 'url' && /^tg:(?:\/\/)?user(?:[/?#]|$)/i.test(String(value || ''))) {
      return { error: 'user' };
    }
    if (!validateStoredButton({ ...button, type, value }).ok) return { error: 'format' };

    const pageMatch = String(button.callback_data || '').match(/^r:cbd(?:s?):([A-Za-z0-9_-]{1,64})$/);
    if (pageMatch) {
      const page = await db.select()
        .from(richPages)
        .where(eq(richPages.pageId, pageMatch[1]))
        .get();
      if (!page || Number(page.ownerId) !== Number(userId)) return { error: 'page' };
    }
    buttons.push(button);
  }
  if (!buttons.length || buttons.length > 100) return { error: 'format' };
  return { buttons };
}

async function replyLargeButtonInputError(message, error, languageCode) {
  if (error === 'title') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: tr(localeOf(languageCode), 'The button title is too long; the maximum is 64 characters.'),
    });
  } else if (error === 'page') {
    await api.sendRichMessage({
      chat_id: message.chat.id,
      rich_message: {
        blocks: [
          { type: 'paragraph', text: tr(localeOf(languageCode), 'The button format is invalid.') },
          {
            type: 'blockquote',
            blocks: [{
              type: 'paragraph',
              text: tr(localeOf(languageCode), 'For CBD, use the exact name of one of your saved pages or its code. If names match more than one page, use the code.'),
            }],
          },
        ],
      },
    });
  } else if (error === 'user') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: localeOf(languageCode) === 'ar'
        ? 'رابط الحساب يحتاج اسم مستخدم عام (@username). استخدم صيغة USER واختار حساباً عنده اسم مستخدم.'
        : tr(localeOf(languageCode), 'Account links require a public @username. Use USER and select an account with one.'),
    });
    await sendPrompt(message.from.id, message.chat.id, largeButtonInputPrompt(languageCode));
  } else if (error === 'login') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: withSupportContact(loginUrlRestrictionMessage(languageCode)),
    });
    await sendPrompt(message.from.id, message.chat.id, largeButtonInputPrompt(languageCode));
  } else {
    await sendPrompt(message.from.id, message.chat.id, largeButtonInputPrompt(languageCode));
  }
}

function readyRichBlock(message, type) {
  if (!message?.rich_message) return null;
  const wanted = String(type || '');
  return messageToBlocks(message)
    .find((item) => String(item?.type || '') === wanted) || null;
}

function mediaBlock(message, type) {
  const parsed = messageToBlocks(message);
  const found = parsed.find((item) => String(item?.type || '') === String(type));
  if (!found) return null;
  const caption = parsed.find((item) => item?.type === 'caption');
  if (caption) {
    found.data.caption_html = caption.data?.html || null;
    found.data.caption_text = caption.data?.text || null;
    found.data.caption_rich_text = caption.data?.rich_text ?? null;
  }
  if (MEDIA_CAPTION_TYPES.includes(String(type))) {
    if (!Object.hasOwn(found.data, 'credit_html')) found.data.credit_html = null;
  }
  return found;
}

function mediaChildren(message) {
  return messageToBlocks(message)
    .filter((item) => ['photo', 'video'].includes(String(item?.type || '')))
    .map((item, index) => ({ ...item, position: index }));
}
function mediaChildrenFromBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((item) => ['photo', 'video'].includes(String(item?.type || '')))
    .map((item, index) => ({ ...item, position: index }));
}
function allMediaBlocksFromBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((item) => MEDIA_TYPES.has(String(item?.type || '')))
    .map((item, index) => ({ ...item, position: index }));
}

function fieldActionKeyboard(action, languageCode) {
  const locale = localeOf(languageCode);
  return {
    inline_keyboard: [[{
      text: action === 'skip'
        ? (locale === 'ar' ? 'إلغاء / تخطي' : 'Cancel / Skip')
        : tr(locale, 'Remove'),
      callback_data: 'r:field:' + action,
    }]],
  };
}

async function rememberMediaGroup(message, purpose) {
  const groupId = String(message?.media_group_id || '');
  if (!groupId || !message?.from?.id || !message?.message_id) return null;
  await rememberAlbumPart(
    message.from.id,
    groupId,
    message.message_id,
    messageToBlocks(message),
  );
  const blocks = await readAlbumBlocks(message.from.id, groupId);
  return {
    groupId,
    token: albumToken(message.from.id, groupId, purpose),
    blocks,
  };
}

function collageConfirmationKeyboard(token, languageCode, nested = false) {
  return {
    inline_keyboard: [
      [{
        text: t(localeOf(languageCode), 'media.done'),
        callback_data: 'r:collage:done:' + token,
        style: 'success',
      }],
      [{
        text: editorCopy(languageCode).back,
        callback_data: nested ? 'r:details:add' : 'r:back',
      }],
    ],
  };
}

function albumConfirmationKeyboard(token, languageCode, backData = 'r:back') {
  return {
    inline_keyboard: [
      [{
        text: t(localeOf(languageCode), 'media.done'),
        callback_data: 'r:album:done:' + token,
        style: 'success',
      }],
      [{ text: editorCopy(languageCode).back, callback_data: backData }],
    ],
  };
}

async function queueAlbumFlow(
  message,
  session,
  mode,
  languageCode,
  values = {},
  backData = 'r:back',
) {
  const purpose = [
    'editor',
    mode,
    values.block_id || '',
    values.details_id || '',
    values.child_id || '',
  ].join(':');
  const collected = await rememberMediaGroup(message, purpose);
  if (!collected) return false;

  const payload = clone(session.addPayload || {});
  const existing = payload.album_flow;
  if (
    existing
    && existing.group_id
    && String(existing.group_id) !== String(collected.groupId)
  ) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: tr(localeOf(languageCode), 'Finish the current album first.'),
    });
    return true;
  }

  payload.album_flow = {
    mode: String(mode),
    token: collected.token,
    group_id: collected.groupId,
    back_data: String(backData || 'r:back'),
    ...values,
  };
  await updateEditorSession(message.from.id, { addPayload: payload });
  await clearInputMessages(session, message);
  await sendPrompt(
    message.from.id,
    message.chat.id,
    (tr(localeOf(languageCode), 'Album items received: '))
      + collected.blocks.length,
    albumConfirmationKeyboard(
      collected.token,
      languageCode,
      backData,
    ),
  );
  return true;
}

function quoteReplacementFromBlocks(parsed, oldData = {}) {
  const [media, caption] = quoteMediaPayload(parsed);
  if (!media.length) return null;
  const result = {
    ...stripNative(oldData),
    media_children: media,
  };
  if (caption) {
    result.quote_text = caption.data?.text || '';
    result.quote_html = caption.data?.html || '';
    result.quote_rich_text = caption.data?.rich_text ?? null;
  }
  return result;
}

function quoteReplacementFromMessage(message, oldData = {}) {
  if (typeof message?.text === 'string' && message.text) {
    return {
      quote_text: message.text,
      quote_html: messageHtmlText(message),
      quote_rich_text: messageRichText(message),
      credit_html: oldData.credit_html ?? null,
      credit_rich_text: oldData.credit_rich_text ?? null,
      media_children: clone(oldData.media_children || []),
    };
  }
  return quoteReplacementFromBlocks(messageToBlocks(message), oldData);
}

function detailsChildren(details) {
  const data = details?.data && typeof details.data === 'object' ? details.data : {};
  const children = Array.isArray(data.children) ? data.children : [];
  normalizeBlocks(children);
  data.children = children;
  details.data = data;
  return children;
}

function detachDetails(details) {
  if (!details.data || typeof details.data !== 'object' || Array.isArray(details.data)) details.data = {};
  details.source = 'generated';
  delete details.data.native;
  delete details.data.native_data;
  delete details.data.native_type;
  delete details.data.html;
  return details;
}

function findDetailsChild(details, childId) {
  return detailsChildren(details).find((item) => String(item?.id) === String(childId)) || null;
}

function findDetailsById(blocks, detailsId) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (String(block?.id) === String(detailsId) && block?.type === 'details') return block;
    if (['details', 'expandable_blockquote'].includes(String(block?.type || ''))) {
      for (const child of Array.isArray(block?.data?.children) ? block.data.children : []) {
        if (String(child?.id) === String(detailsId) && child?.type === 'details') return child;
        if (child?.type === 'details') {
          const found = findDetailsById([child], detailsId);
          if (found) return found;
        }
      }
    }
  }
  return null;
}

function replaceDetailsChild(details, childId, replacement) {
  const children = detailsChildren(details);
  const index = children.findIndex((item) => String(item?.id) === String(childId));
  if (index < 0) return null;
  const next = clone(replacement);
  next.id = children[index].id;
  next.position = children[index].position;
  children[index] = next;
  normalizeBlocks(children);
  detachDetails(details);
  details.data.children = children;
  return children[index];
}

function deleteDetailsChild(details, childId) {
  const children = detailsChildren(details);
  const index = children.findIndex((item) => String(item?.id) === String(childId));
  if (index < 0) return false;
  children.splice(index, 1);
  if (!children.length) {
    children.push(makeBlock('paragraph', { text: '…', html: '<p>…</p>' }, 0));
  }
  normalizeBlocks(children);
  detachDetails(details);
  details.data.children = children;
  return true;
}

function moveDetailsChild(details, childId, delta) {
  const children = detailsChildren(details);
  const index = children.findIndex((item) => String(item?.id) === String(childId));
  const target = index + delta;
  if (index < 0 || target < 0 || target >= children.length) return false;
  const [item] = children.splice(index, 1);
  children.splice(target, 0, item);
  normalizeBlocks(children);
  detachDetails(details);
  details.data.children = children;
  return true;
}

function detailsBuilderText(payload, languageCode) {
  const count = Array.isArray(payload?.children) ? payload.children.length : 0;
  return t(localeOf(languageCode), 'details.builder_text', { count });
}

function mergeNestedDetailsPayload(payload) {
  const nested = clone(payload || {});
  const inner = makeBlock('details', {
    summary_html: String(nested.summary_html || ''),
    children: Array.isArray(nested.children) ? nested.children : [],
  });
  const parent = clone(nested.parent_payload || {});
  delete parent.nested_details;
  delete parent.parent_payload;
  const parentChildren = Array.isArray(parent.children) ? parent.children : [];
  addBlock(parentChildren, inner);
  parent.children = parentChildren;
  return parent;
}

function detailsInnerListText(details, languageCode) {
  const children = detailsChildren(details);
  const lines = [
    tr(localeOf(languageCode), '📂 Inner blocks'),
    (tr(localeOf(languageCode), 'Count: ')) + children.length,
    '',
  ];
  children.forEach((child, index) => {
    lines.push((index + 1) + '. ' + String(child?.type || 'content'));
  });
  lines.push('', tr(localeOf(languageCode), 'Choose an action:'));
  return lines.join('\n');
}

function detailsInnerPage(details, child, languageCode) {
  const children = detailsChildren(details);
  const index = Math.max(0, children.findIndex((item) => String(item.id) === String(child?.id)));
  return [
    tr(localeOf(languageCode), 'Inner block settings'),
    (tr(localeOf(languageCode), 'Type: ')) + String(child?.type || 'content'),
    (tr(localeOf(languageCode), 'Position: ')) + (index + 1) + '/' + children.length,
    '',
    tr(localeOf(languageCode), 'Choose an action:'),
  ].join('\n');
}

async function saveMutatedBlocks(userId, session, blocks, changes = {}) {
  const limit = validateEditorLimits(blocks, userId, {
    previousBlocks: await trustedEditorQuotaBaseline(userId, session),
    entitlement: await getEditorEntitlement(userId),
  });
  if (!limit.ok) return { ok: false, limit };
  await rememberEditorState(userId, session);
  const updated = await updateEditorSession(userId, { blocks, ...changes });
  return { ok: true, updated };
}

function listKind(block) {
  return String(block?.data?.kind || 'bullet');
}

function newAnchorNames(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((block) => block?.type === 'anchor')
    .map((block) => anchorName(block))
    .filter(Boolean);
}

function slideshowKeyboard(token, count, nested, languageCode, userId) {
  const locale = localeOf(languageCode);
const row = [{
    text: t(locale, 'media.done'),
    callback_data: 'r:slides:done:' + token,
    style: 'success',
  }];
  if (isDeveloper(userId) || count < SLIDESHOW_LIMIT) {
    row.push({
      text: t(locale, 'media.add_more'),
      callback_data: 'r:slides:more:' + token,
      style: 'primary',
    });
  }
  return {
    inline_keyboard: [
      row,
      [{ text: editorCopy(languageCode).back, callback_data: nested ? 'r:details:add' : 'r:back' }],
    ],
  };
}

async function storeDetailsChild(userId, session, message, child, languageCode) {
  const payload = clone(session.addPayload || {});
  const children = Array.isArray(payload.children) ? payload.children : [];
  addBlock(children, child);
  payload.children = children;
  for (const key of [
    'child_quote_text',
    'child_quote_html',
    'child_quote_rich_text',
    'child_media_children',
    'child_heading_size',
    'child_list_kind',
    'slideshow',
    'collage_upload',
  ]) delete payload[key];
  const updated = await updateEditorSession(userId, {
    pendingAddType: 'details',
    pendingChildType: null,
    addStep: 'details_content',
    addPayload: payload,
  });
  await clearInputMessages(session, message);
  await sendPrompt(
    userId,
    message.chat.id,
    detailsBuilderText(payload, languageCode),
    buildDetailsContentKeyboard(children.length, languageCode),
  );
  return updated;
}

function buildTextBlock(message, type, options = {}) {
  const heading = Number(options.headingSize || 2);
  const kind = String(options.listKind || 'bullet');
  return makeBlock(
    type,
    textData(
      message,
      type,
      heading,
      messageRichText(message),
      messageHtmlText(message),
      kind,
    ),
  );
}

function buildChildFromMessage(message, type, options = {}) {
  if (SIMPLE_TEXT_TYPES.has(type) || ['paragraph', 'heading', 'preformatted', 'footer'].includes(type)) {
    if (typeof message?.text !== 'string' || !message.text) return null;
    const block = buildTextBlock(message, type, options);
    if (type === 'list' && !Array.isArray(block.data?.items)) return null;
    return block;
  }
  if (type === 'anchor') {
    if (typeof message?.text !== 'string' || !message.text.trim()) return null;
    return makeBlock('anchor', textData(message, 'anchor'));
  }
  if (MEDIA_TYPES.has(type)) return mediaBlock(message, type);
  if (type === 'map') {
    if (!message?.location) return null;
    return makeBlock('map', mapData(message.location.latitude, message.location.longitude));
  }
  if (type === 'collage' || type === 'slideshow') {
    const children = mediaChildren(message);
    return children.length ? makeBlock(type, { children, caption_html: null, credit_html: null }) : null;
  }
  if (type === 'expandable_blockquote') {
    const children = messageToBlocks(message);
    return children.length ? makeBlock(type, { children }) : null;
  }
  return null;
}

async function handleAddCallback(query, session, data, languageCode) {
  const userId = query.from.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId) return false;

  if (data === 'r:add:buttons') {
    await setEditorState(userId, 'adding_block', {
      pendingAddType: 'buttons',
      addStep: 'large_button_entry',
      addPayload: {},
    });
    await sendPrompt(userId, chatId, largeButtonInputPrompt(languageCode));
    await answer(query);
    return true;
  }

  if (data === 'r:add:media') {
    await setEditorState(userId, 'adding_block', {
      pendingAddType: 'media',
      addStep: 'content',
      addPayload: {},
    });
    await sendPrompt(userId, chatId, mediaInputPrompt(languageCode));
    await answer(query);
    return true;
  }

  if (data === 'r:add:listmenu') {
    await editMessage(
      chatId,
      messageId,
      tr(localeOf(languageCode), 'Choose list type:'),
      buildListTypeKeyboard(languageCode),
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:addlist:')) {
    const kind = data.slice('r:addlist:'.length);
    if (!['bullet', 'numbered', 'checklist'].includes(kind)) return false;
    await setEditorState(userId, 'adding_block', {
      pendingAddType: 'list',
      addStep: 'content',
      addPayload: { list_kind: kind },
    });
    await sendPrompt(userId, chatId, promptForAdd('list', languageCode, kind));
    await answer(query);
    return true;
  }

  if (data === 'r:add:details') {
    await setEditorState(userId, 'adding_block', {
      pendingAddType: 'details',
      pendingChildType: null,
      addStep: 'details_summary',
      addPayload: {},
    });
    await sendPrompt(
      userId,
      chatId,
      tr(localeOf(languageCode), 'Send the Details title first.'),
    );
    await answer(query);
    return true;
  }

  if (!data.startsWith('r:add:')) return false;
  const type = data.slice('r:add:'.length);
  if (!FINAL_RICH_BLOCK_TYPES.includes(type) || ['paragraph', 'heading', 'preformatted', 'footer', 'divider'].includes(type)) {
    return false;
  }

  if (type === 'anchor') {
    const targets = (session.blocks || []).filter((block) => block?.type !== 'anchor');
    if (!targets.length) {
      await answer(
        query,
        tr(localeOf(languageCode), 'Add at least one content block before creating an anchor.'),
        true,
      );
      return true;
    }
  }

  const payload = {};
  if (type === 'slideshow') {
    payload.slideshow = {
      token: (globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2)).replaceAll('-', '').slice(0, 12),
      children: [],
    };
  }
  await setEditorState(userId, 'adding_block', {
    pendingAddType: type,
    addStep: type === 'expandable_blockquote'
      ? 'expandable_quote_content'
      : QUOTE_TYPES.includes(type) ? 'quote_text' : 'content',
    addPayload: payload,
  });
  await sendPrompt(userId, chatId, promptForAdd(type, languageCode));
  await answer(query);
  return true;
}

async function handleAnchorTargetCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:at:')) return false;
  if (session.state !== 'adding_block' || session.pendingAddType !== 'anchor' || session.addStep !== 'anchor_target') {
    await answer(query, tr(localeOf(languageCode), 'Anchor flow expired.'), true);
    return true;
  }
  const targetId = data.slice('r:at:'.length);
  const target = getBlockById(session.blocks, targetId);
  const displayName = String(session.addPayload?.display_name || '').trim();
  if (!target || target.type === 'anchor' || !displayName) {
    await answer(query, tr(localeOf(languageCode), 'Invalid selection.'), true);
    return true;
  }
  const block = makeBlock('anchor', newAnchorData(displayName, targetId, newAnchorNames(session.blocks)));
  const fake = {
    chat: { id: query.message.chat.id },
    message_id: query.message.message_id,
  };
  await finishAdd(query.from.id, session, fake, block, languageCode);
  await answer(query, tr(localeOf(languageCode), 'Anchor added.'));
  return true;
}

async function mergeSlideshowActiveGroup(userId, upload) {
  const current = clone(upload || {});
  const groupId = String(current.active_group || '');
  if (!groupId) return { upload: current, ready: true };
  const batch = await readAlbumBatch(userId, groupId);
  if (!batch.quiet) return { upload: current, ready: false };
  const grouped = mediaChildrenFromBlocks(batch.blocks);
  const remaining = Math.max(0, (isDeveloper(userId) ? Infinity : SLIDESHOW_LIMIT) - current.children.length);
  for (const child of grouped.slice(0, remaining)) {
    current.children.push({ ...child, position: current.children.length });
  }
  await clearAlbum(userId, groupId);
  delete current.active_group;
  delete current.active_group_token;
  return { upload: current, ready: true };
}

function mediaAppendKeyboard(token, languageCode) {
  return {
    inline_keyboard: [
      [{
        text: t(localeOf(languageCode), 'media.done'),
        callback_data: 'r:media:append:done:' + token,
        style: 'success',
      }],
      [{
        text: editorCopy(languageCode).cancel,
        callback_data: 'r:media:append:cancel:' + token,
      }],
    ],
  };
}

function mediaAppendText(current, added, languageCode) {
  return tr(localeOf(languageCode), 'Current media: {current}\nNew media: {added}\nSend supported media, then tap Done.', {
    current,
    added,
  });
}

function mediaAppendKind(type) {
  if (CONTAINER_TYPES.has(String(type || ''))) return 'container';
  if (QUOTE_TYPES.includes(String(type || ''))) return 'quote';
  if (MEDIA_TYPES.has(String(type || ''))) return 'sibling';
  return null;
}

function mediaAppendTarget(session, append) {
  const details = append?.detailsId
    ? getBlockById(session?.blocks, append.detailsId)
    : null;
  const block = append?.detailsId
    ? details && findDetailsChild(details, append.targetId || append.slideshowId)
    : getBlockById(session?.blocks, append?.targetId || append?.slideshowId);
  if (
    !block
    || mediaAppendKind(block.type) !== (append?.kind || 'container')
    || (append?.detailsId && details?.type !== 'details')
  ) return null;
  return { details, block };
}

function mediaAppendItems(blocks, kind) {
  return kind === 'container'
    ? mediaChildrenFromBlocks(blocks)
    : allMediaBlocksFromBlocks(blocks);
}

function mediaAppendItemsFromMessage(message, kind) {
  const parsed = messageToBlocks(message);
  const items = mediaAppendItems(parsed, kind);
  if (kind === 'container') return items;
  const caption = parsed.find((item) => item?.type === 'caption');
  const media = items.find((item) => MEDIA_CAPTION_TYPES.includes(String(item?.type || '')));
  if (caption && media) {
    media.data.caption_html = caption.data?.html || null;
    media.data.caption_text = caption.data?.text || null;
    media.data.caption_rich_text = caption.data?.rich_text ?? null;
  }
  return items;
}

function mediaAppendCurrentCount(target, kind) {
  if (kind === 'container') {
    return Array.isArray(target?.block?.data?.children) ? target.block.data.children.length : 0;
  }
  if (kind === 'quote') {
    return Array.isArray(target?.block?.data?.media_children) ? target.block.data.media_children.length : 0;
  }
  return 1;
}

async function updateMediaAppendPrompt(userId, session, append, languageCode) {
  const target = mediaAppendTarget(session, append);
  if (!target) return false;
  const kind = append.kind || 'container';
  let pending = mediaAppendItems(append.items, kind).length;
  if (append.activeGroupId) {
    const batch = await readAlbumBatch(userId, append.activeGroupId);
    pending += mediaAppendItems(batch.blocks, kind).length;
  }
  const current = mediaAppendCurrentCount(target, kind);
  const maximum = kind === 'container' && !isDeveloper(userId) ? SLIDESHOW_LIMIT : Infinity;
  const added = Math.min(pending, Math.max(0, maximum - current));
  await editMessage(
    session.addPromptChatId || session.managementChatId || session.chatId,
    session.addPromptMessageId,
    mediaAppendText(current, added, languageCode),
    mediaAppendKeyboard(append.token, languageCode),
  );
  return true;
}

async function startMediaAppend(query, session, targetId, detailsId, languageCode) {
  if (session?.state !== 'managing') {
    await answer(query, tr(localeOf(languageCode), 'This flow has expired.'), true);
    return true;
  }
  const targetBlock = detailsId
    ? findDetailsChild(getBlockById(session?.blocks, detailsId), targetId)
    : getBlockById(session?.blocks, targetId);
  const kind = mediaAppendKind(targetBlock?.type);
  if (!kind) {
    await answer(query, tr(localeOf(languageCode), 'This block does not contain media.'), true);
    return true;
  }
  const append = {
    token: (globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2)).replaceAll('-', '').slice(0, 12),
    targetId: String(targetId),
    detailsId: detailsId ? String(detailsId) : null,
    kind,
    items: [],
    activeGroupId: null,
  };
  const target = mediaAppendTarget(session, append);
  if (!target) {
    await answer(query, tr(localeOf(languageCode), 'This media block no longer exists.'), true);
    return true;
  }
  const currentCount = mediaAppendCurrentCount(target, kind);
  if (kind === 'container' && !isDeveloper(query.from.id) && currentCount >= SLIDESHOW_LIMIT) {
    await answer(query, tr(localeOf(languageCode), 'The media block reached its item limit.'), true);
    return true;
  }
  await setEditorState(query.from.id, 'editing_block', {
    currentBlockId: detailsId ? null : String(targetId),
    expectedType: String(targetBlock.type),
    editField: 'media_append',
    nestedDetailsId: detailsId ? String(detailsId) : null,
    nestedChildId: detailsId ? String(targetId) : null,
    nestedAction: detailsId ? 'media_append' : null,
    addPayload: { mediaAppend: append },
  });
  await sendPrompt(
    query.from.id,
    query.message.chat.id,
    mediaAppendText(currentCount, 0, languageCode),
    mediaAppendKeyboard(append.token, languageCode),
  );
  await answer(query);
  return true;
}

async function handleMediaAppendCallback(query, session, data, languageCode) {
  const parts = data.split(':');
  if (parts[1] === 'slides' && parts[2] === 'edit' && parts[3] === 'add') {
    if (parts.length === 5) return startMediaAppend(query, session, parts[4], null, languageCode);
  } else if (parts[1] === 'dslides' && parts[2] === 'edit' && parts[3] === 'add' && parts.length === 6) {
    return startMediaAppend(query, session, parts[5], parts[4], languageCode);
  } else if (parts[1] === 'media' && parts[2] === 'edit' && parts[3] === 'add' && parts.length === 5) {
    return startMediaAppend(query, session, parts[4], null, languageCode);
  } else if (parts[1] === 'dmedia' && parts[2] === 'edit' && parts[3] === 'add' && parts.length === 6) {
    return startMediaAppend(query, session, parts[5], parts[4], languageCode);
  }
  if (
    parts.length !== 5
    || parts[0] !== 'r'
    || !['slides', 'media'].includes(parts[1])
    || parts[2] !== 'append'
    || !['done', 'cancel'].includes(parts[3])
  ) return false;

  const append = session?.addPayload?.mediaAppend || session?.addPayload?.slideshowAppend;
  if (
    session?.state !== 'editing_block'
    || !['media_append', 'slideshow_append'].includes(String(session.editField || ''))
    || !append?.token
    || String(append.token) !== parts[4]
  ) {
    await answer(query, tr(localeOf(languageCode), 'This flow has expired.'), true);
    return true;
  }
  const normalizedAppend = {
    ...append,
    targetId: append.targetId || append.slideshowId,
    kind: append.kind || 'container',
  };
  const target = mediaAppendTarget(session, normalizedAppend);
  if (!target) {
    await answer(query, tr(localeOf(languageCode), 'This media block no longer exists.'), true);
    return true;
  }
  if (parts[3] === 'cancel') {
    if (append.activeGroupId) await clearAlbum(query.from.id, append.activeGroupId);
    await deleteQuietly(session.addPromptChatId, session.addPromptMessageId);
    await updateEditorSession(query.from.id, {
      state: 'managing',
      currentBlockId: null,
      expectedType: null,
      editField: null,
      nestedDetailsId: null,
      nestedChildId: null,
      nestedAction: null,
      addPayload: {},
      addPromptChatId: null,
      addPromptMessageId: null,
    });
    await answer(query);
    return true;
  }

  const additions = mediaAppendItems(
    Array.isArray(append.items) ? append.items : [],
    normalizedAppend.kind,
  );
  if (append.activeGroupId) {
    const batch = await readAlbumBatch(query.from.id, append.activeGroupId);
    if (!batch.quiet) {
      await answer(query, tr(localeOf(languageCode), 'The album is still receiving items. Try again in a moment.'), true);
      return true;
    }
    additions.push(...mediaAppendItems(batch.blocks, normalizedAppend.kind));
    await clearAlbum(query.from.id, append.activeGroupId);
  }
  if (!additions.length) {
    await answer(query, tr(localeOf(languageCode), 'Send at least one media item.'), true);
    return true;
  }
  const blocks = clone(session.blocks || []);
  let selectedBlock = null;
  if (normalizedAppend.kind === 'container') {
    const children = clone(Array.isArray(target.block.data?.children) ? target.block.data.children : []);
    const room = Math.max(0, (isDeveloper(query.from.id) ? Infinity : SLIDESHOW_LIMIT) - children.length);
    for (const addition of additions.slice(0, room)) {
      children.push({ ...addition, position: children.length });
    }
    if (children.length === (Array.isArray(target.block.data?.children) ? target.block.data.children.length : 0)) {
      await answer(query, tr(localeOf(languageCode), 'The media block reached its item limit.'), true);
      return true;
    }
    const replacement = { ...clone(target.block.data || {}), children };
    selectedBlock = append.detailsId
      ? replaceDetailsChild(
        getBlockById(blocks, append.detailsId),
        normalizedAppend.targetId,
        makeBlock(target.block.type, replacement, target.block.position, 'generated', normalizedAppend.targetId),
      )
      : replaceBlockData(blocks, normalizedAppend.targetId, replacement, 'generated');
  } else if (normalizedAppend.kind === 'quote') {
    const current = clone(Array.isArray(target.block.data?.media_children) ? target.block.data.media_children : []);
    const children = current.concat(additions.map((item, index) => ({
      ...item,
      position: current.length + index,
    })));
    const replacement = { ...clone(target.block.data || {}), media_children: children };
    selectedBlock = append.detailsId
      ? replaceDetailsChild(
        getBlockById(blocks, append.detailsId),
        normalizedAppend.targetId,
        makeBlock(target.block.type, replacement, target.block.position, 'generated', normalizedAppend.targetId),
      )
      : replaceBlockData(blocks, normalizedAppend.targetId, replacement, 'generated');
  } else if (append.detailsId) {
    const details = getBlockById(blocks, append.detailsId);
    const children = details ? detailsChildren(details) : [];
    const targetIndex = children.findIndex((item) => String(item.id) === normalizedAppend.targetId);
    if (targetIndex < 0) {
      await answer(query, tr(localeOf(languageCode), 'This media block no longer exists.'), true);
      return true;
    }
    let index = targetIndex + 1;
    for (const addition of additions) {
      addBlock(children, makeBlock(addition.type, addition.data || {}, index, addition.source), index);
      index += 1;
    }
    detachDetails(details);
    details.data.children = children;
    selectedBlock = children[targetIndex + 1] || null;
  } else {
    const targetIndex = blocks.findIndex((item) => String(item.id) === normalizedAppend.targetId);
    if (targetIndex < 0) {
      await answer(query, tr(localeOf(languageCode), 'This media block no longer exists.'), true);
      return true;
    }
    let index = targetIndex + 1;
    for (const addition of additions) {
      addBlock(blocks, makeBlock(addition.type, addition.data || {}, index, addition.source), index);
      index += 1;
    }
    selectedBlock = blocks[targetIndex + 1] || null;
  }
  if (!selectedBlock) {
    await answer(query, tr(localeOf(languageCode), 'This media block no longer exists.'), true);
    return true;
  }
  const saved = await saveMutatedBlocks(query.from.id, session, blocks, {
    state: 'managing',
    currentBlockId: null,
    expectedType: null,
    editField: null,
    nestedDetailsId: null,
    nestedChildId: null,
    nestedAction: null,
    addPayload: {},
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  if (!saved.ok) {
    await answer(query, limitText(saved.limit, languageCode), true);
    return true;
  }
  let page;
  let keyboard;
  if (append.detailsId) {
    const updatedDetails = getBlockById(saved.updated.blocks, append.detailsId);
    selectedBlock = findDetailsChild(updatedDetails, selectedBlock.id);
    page = detailsInnerPage(updatedDetails, selectedBlock, languageCode);
    keyboard = buildDetailsInnerBlockKeyboard(updatedDetails, selectedBlock, languageCode);
  } else {
    selectedBlock = getBlockById(saved.updated.blocks, selectedBlock.id);
    page = blockPage(selectedBlock, saved.updated.blocks, languageCode);
    keyboard = buildBlockEditorKeyboard(selectedBlock, saved.updated.blocks, languageCode);
  }
  const managementTarget = await editOrRepostManagement(
    query.from.id,
    saved.updated,
    saved.updated.managementChatId || query.message.chat.id,
    saved.updated.managementMessageId || query.message.message_id,
    page,
    keyboard,
  );
  if (
    managementTarget
    && session.addPromptMessageId
    && Number(session.addPromptMessageId) !== Number(managementTarget.messageId)
  ) {
    await deleteQuietly(session.addPromptChatId || query.message.chat.id, session.addPromptMessageId);
  }
  await answer(query, tr(localeOf(languageCode), 'Media added.'));
  return true;
}

async function handleMediaAppendMessage(message, session, languageCode) {
  const append = session?.addPayload?.mediaAppend || session?.addPayload?.slideshowAppend;
  if (
    session?.state !== 'editing_block'
    || !['media_append', 'slideshow_append'].includes(String(session.editField || ''))
    || !append?.token
  ) return false;
  const normalizedAppend = {
    ...append,
    targetId: append.targetId || append.slideshowId,
    kind: append.kind || 'container',
  };
  const target = mediaAppendTarget(session, normalizedAppend);
  if (!target) {
    await resetEditorTransientState(message.from.id);
    await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'This media block no longer exists.') });
    return true;
  }
  if (normalizedAppend.kind === 'container' && !validateSlideshowMessage(message)) {
    await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'This media exceeds the slideshow safety limits.') });
    return true;
  }
  const incoming = mediaAppendItemsFromMessage(message, normalizedAppend.kind);
  if (!incoming.length) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: tr(localeOf(languageCode), normalizedAppend.kind === 'container'
        ? 'Send photos or videos for this type.'
        : 'Send supported media for this type.'),
    });
    return true;
  }

  const upload = clone(normalizedAppend);
  if (message?.media_group_id) {
    if (upload.activeGroupId && String(upload.activeGroupId) !== String(message.media_group_id)) {
      const previous = await readAlbumBatch(message.from.id, upload.activeGroupId);
      if (!previous.quiet) {
        await updateSlideshowAppendPrompt(message.from.id, session, upload, languageCode);
        return true;
      }
      upload.items.push(...mediaChildrenFromBlocks(previous.blocks));
      await clearAlbum(message.from.id, upload.activeGroupId);
    }
    const collected = await rememberMediaGroup(message, 'media-append');
    if (!collected) return true;
    upload.activeGroupId = collected.groupId;
  } else {
    upload.items.push(...incoming);
  }

  const live = await updateEditorSession(message.from.id, {
    addPayload: { ...(session.addPayload || {}), mediaAppend: upload },
  });
  if (!live) throw new Error('Editor session expired while adding media.');
  await updateMediaAppendPrompt(message.from.id, live, upload, languageCode);
  await deleteQuietly(message.chat.id, message.message_id);
  return true;
}

async function handleSlideshowCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:slides:')) return false;
  const parts = data.split(':');
  if (parts.length !== 4 || !['done', 'more'].includes(parts[2])) return false;
  let upload = clone(session.addPayload?.slideshow || {});
  const token = parts[3];
  if (
    session.state !== 'adding_block'
    || !upload.token
    || String(upload.token) !== String(token)
    || !Array.isArray(upload.children)
  ) {
    await answer(query, tr(localeOf(languageCode), 'This flow has expired.'), true);
    return true;
  }

  const merged = await mergeSlideshowActiveGroup(query.from.id, upload);
  if (!merged.ready) {
    await answer(
      query,
      tr(localeOf(languageCode), 'The album is still receiving items. Try again in a moment.'),
      true,
    );
    return true;
  }
  upload = merged.upload;
  if (!upload.children.length) {
    await answer(query, tr(localeOf(languageCode), 'No media has been saved yet.'), true);
    return true;
  }

  if (parts[2] === 'more') {
    if (!isDeveloper(query.from.id) && upload.children.length >= SLIDESHOW_LIMIT) {
      await answer(query, tr(localeOf(languageCode), 'The slideshow reached 50 items.'), true);
      return true;
    }
    const payload = clone(session.addPayload || {});
    payload.slideshow = upload;
    const updated = await updateEditorSession(query.from.id, { addPayload: payload });
    await sendPrompt(
      query.from.id,
      query.message.chat.id,
      promptForAdd('slideshow', languageCode),
      slideshowKeyboard(token, upload.children.length, updated.pendingAddType === 'details', languageCode, query.from.id),
    );
    await answer(query);
    return true;
  }

  const block = makeBlock('slideshow', {
    children: upload.children,
    caption_html: null,
    credit_html: null,
  });
  const liveSession = {
    ...session,
    addPayload: {
      ...(session.addPayload || {}),
      slideshow: upload,
    },
  };
  if (session.pendingAddType === 'details') {
    await storeDetailsChild(query.from.id, liveSession, query.message, block, languageCode);
  } else {
    await finishAdd(query.from.id, liveSession, query.message, block, languageCode);
  }
  await answer(query);
  return true;
}

async function handleCollageCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:collage:done:')) return false;
  const token = data.slice('r:collage:done:'.length);
  const upload = clone(session.addPayload?.collage_upload || {});
  if (
    session.state !== 'adding_block'
    || !upload.group_id
    || !upload.token
    || String(upload.token) !== String(token)
  ) {
    await answer(query, tr(localeOf(languageCode), 'This flow has expired.'), true);
    return true;
  }
  const batch = await readAlbumBatch(query.from.id, upload.group_id);
  if (!batch.quiet) {
    await answer(
      query,
      tr(localeOf(languageCode), 'The album is still receiving items. Try again in a moment.'),
      true,
    );
    return true;
  }
  const children = mediaChildrenFromBlocks(batch.blocks);
  if (!children.length) {
    await answer(query, tr(localeOf(languageCode), 'No media was saved.'), true);
    return true;
  }
  await clearAlbum(query.from.id, upload.group_id);
  const block = makeBlock('collage', {
    children,
    caption_html: null,
    credit_html: null,
  });
  if (session.pendingAddType === 'details') {
    await storeDetailsChild(query.from.id, session, query.message, block, languageCode);
  } else {
    await finishAdd(query.from.id, session, query.message, block, languageCode);
  }
  await answer(query);
  return true;
}

async function handleAlbumFlowCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:album:done:')) return false;
  const token = data.slice('r:album:done:'.length);
  const flow = clone(session.addPayload?.album_flow || {});
  if (
    !flow.token
    || !flow.group_id
    || !flow.mode
    || String(flow.token) !== String(token)
  ) {
    await answer(query, tr(localeOf(languageCode), 'This album flow has expired.'), true);
    return true;
  }

  const batch = await readAlbumBatch(query.from.id, flow.group_id);
  if (!batch.quiet) {
    await answer(
      query,
      tr(localeOf(languageCode), 'The album is still receiving items. Try again in a moment.'),
      true,
    );
    return true;
  }
  if (!batch.blocks.length) {
    await answer(query, tr(localeOf(languageCode), 'No album items were saved.'), true);
    return true;
  }

  const payload = clone(session.addPayload || {});
  delete payload.album_flow;

  if (flow.mode === 'add_quote') {
    const quoteType = String(flow.quote_type || session.pendingAddType || '');
    if (
      session.state !== 'adding_block'
      || session.pendingAddType !== quoteType
      || !QUOTE_TYPES.includes(quoteType)
    ) {
      await answer(query, tr(localeOf(languageCode), 'Quote flow expired.'), true);
      return true;
    }
    const replacement = quoteReplacementFromBlocks(batch.blocks);
    if (!replacement) {
      await answer(query, tr(localeOf(languageCode), 'The album has no supported media.'), true);
      return true;
    }
    Object.assign(payload, replacement);
    const hasCaption = Boolean(
      replacement.quote_text
      || replacement.quote_html
      || replacement.quote_rich_text,
    );
    await clearAlbum(query.from.id, flow.group_id);
    await clearInputMessages(session, query.message);
    await updateEditorSession(query.from.id, {
      addStep: hasCaption ? 'quote_credit' : 'quote_media_text',
      addPayload: payload,
    });
    await sendPrompt(
      query.from.id,
      query.message.chat.id,
      hasCaption
        ? tr(localeOf(languageCode), 'Media caption used as quote text.')
        : tr(localeOf(languageCode), 'Now send the quote text.'),
      fieldActionKeyboard('skip', languageCode),
    );
    await answer(query);
    return true;
  }

  if (flow.mode === 'add_details_quote') {
    const quoteType = String(flow.quote_type || session.pendingChildType || '');
    if (
      session.state !== 'adding_block'
      || session.pendingAddType !== 'details'
      || session.pendingChildType !== quoteType
      || !QUOTE_TYPES.includes(quoteType)
    ) {
      await answer(query, tr(localeOf(languageCode), 'Inner quote flow expired.'), true);
      return true;
    }
    const replacement = quoteReplacementFromBlocks(batch.blocks);
    if (!replacement) {
      await answer(query, tr(localeOf(languageCode), 'The album has no supported media.'), true);
      return true;
    }
    payload.child_media_children = replacement.media_children || [];
    if (replacement.quote_text != null) payload.child_quote_text = replacement.quote_text;
    if (replacement.quote_html != null) payload.child_quote_html = replacement.quote_html;
    if (replacement.quote_rich_text != null) payload.child_quote_rich_text = replacement.quote_rich_text;
    const hasCaption = Boolean(
      payload.child_quote_text
      || payload.child_quote_html
      || payload.child_quote_rich_text,
    );
    await clearAlbum(query.from.id, flow.group_id);
    await clearInputMessages(session, query.message);
    await updateEditorSession(query.from.id, {
      addStep: hasCaption ? 'details_child_quote_credit' : 'details_child_pullquote_text',
      addPayload: payload,
    });
    await sendPrompt(
      query.from.id,
      query.message.chat.id,
      hasCaption
        ? tr(localeOf(languageCode), 'Send the author as text.')
        : tr(localeOf(languageCode), 'Send quote text.'),
      fieldActionKeyboard('skip', languageCode),
    );
    await answer(query);
    return true;
  }

  if (flow.mode === 'add_details_content') {
    if (
      session.state !== 'adding_block'
      || session.pendingAddType !== 'details'
      || session.addStep !== 'details_content'
    ) {
      await answer(query, tr(localeOf(languageCode), 'Details flow expired.'), true);
      return true;
    }
    const children = Array.isArray(payload.children) ? payload.children : [];
    for (const child of batch.blocks) addBlock(children, child);
    payload.children = children;
    await clearAlbum(query.from.id, flow.group_id);
    const liveSession = { ...session, addPayload: payload };
    await finishAdd(
      query.from.id,
      liveSession,
      query.message,
      makeBlock('details', {
        summary_html: String(payload.summary_html || ''),
        children,
      }),
      languageCode,
    );
    await answer(query);
    return true;
  }

  if (flow.mode === 'edit_container') {
    const block = getBlockById(session.blocks, flow.block_id);
    const type = String(flow.expected_type || block?.type || '');
    const children = mediaChildrenFromBlocks(batch.blocks);
    if (
      session.state !== 'editing_block'
      || !block
      || block.type !== type
      || !CONTAINER_TYPES.has(type)
      || !children.length
    ) {
      await answer(query, tr(localeOf(languageCode), 'Could not apply this album to the block.'), true);
      return true;
    }
    const replacement = { ...stripNative(block.data || {}), children };
    const liveSession = { ...session, addPayload: payload };
    const ok = await replaceTopBlock(
      query.from.id,
      liveSession,
      query.message,
      block,
      replacement,
      languageCode,
    );
    if (ok) await clearAlbum(query.from.id, flow.group_id);
    await answer(query);
    return true;
  }

  if (flow.mode === 'edit_quote') {
    const block = getBlockById(session.blocks, flow.block_id);
    const type = String(flow.expected_type || block?.type || '');
    if (
      session.state !== 'editing_block'
      || !block
      || block.type !== type
      || !QUOTE_TYPES.includes(type)
    ) {
      await answer(query, tr(localeOf(languageCode), 'Could not apply this album to the quote.'), true);
      return true;
    }
    const replacement = quoteReplacementFromBlocks(batch.blocks, block.data || {});
    if (!replacement) {
      await answer(query, tr(localeOf(languageCode), 'The album has no supported media.'), true);
      return true;
    }
    const liveSession = { ...session, addPayload: payload };
    const ok = await replaceTopBlock(
      query.from.id,
      liveSession,
      query.message,
      block,
      replacement,
      languageCode,
    );
    if (ok) await clearAlbum(query.from.id, flow.group_id);
    await answer(query);
    return true;
  }

  if (flow.mode === 'edit_details_content') {
    const blocks = clone(session.blocks || []);
    const details = getBlockById(blocks, flow.block_id);
    if (
      session.state !== 'editing_block'
      || !details
      || details.type !== 'details'
    ) {
      await answer(query, tr(localeOf(languageCode), 'Could not apply this album to Details.'), true);
      return true;
    }
    let incoming = clone(batch.blocks);
    if (incoming.length === 1 && incoming[0]?.type === 'details') {
      incoming = clone(incoming[0]?.data?.children || []);
    }
    if (!incoming.length) {
      await answer(query, tr(localeOf(languageCode), 'The album has no supported content.'), true);
      return true;
    }
    detachDetails(details);
    details.data.children = incoming;
    normalizeBlocks(details.data.children);
    const saved = await saveMutatedBlocks(query.from.id, session, blocks, {
      state: 'managing',
      currentBlockId: null,
      expectedType: null,
      editField: null,
      addPayload: payload,
      addPromptChatId: null,
      addPromptMessageId: null,
    });
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    await clearAlbum(query.from.id, flow.group_id);
    await clearInputMessages(session, query.message);
    const current = getBlockById(saved.updated.blocks, flow.block_id);
    await editManagement(
      saved.updated,
      blockPage(current, saved.updated.blocks, languageCode),
      buildBlockEditorKeyboard(current, saved.updated.blocks, languageCode),
    );
    await answer(query);
    return true;
  }

  if (flow.mode === 'edit_nested_container' || flow.mode === 'edit_nested_quote') {
    const blocks = clone(session.blocks || []);
    const details = getBlockById(blocks, flow.details_id);
    const child = details ? findDetailsChild(details, flow.child_id) : null;
    const type = String(flow.expected_type || child?.type || '');
    if (
      session.state !== 'editing_block'
      || !details
      || details.type !== 'details'
      || !child
      || child.type !== type
    ) {
      await answer(query, tr(localeOf(languageCode), 'Could not apply this album to the inner block.'), true);
      return true;
    }

    let candidate = null;
    if (flow.mode === 'edit_nested_container' && CONTAINER_TYPES.has(type)) {
      const children = mediaChildrenFromBlocks(batch.blocks);
      if (children.length) {
        candidate = makeBlock(type, {
          ...stripNative(child.data || {}),
          children,
        });
      }
    } else if (flow.mode === 'edit_nested_quote' && QUOTE_TYPES.includes(type)) {
      const replacement = quoteReplacementFromBlocks(batch.blocks, child.data || {});
      if (replacement) candidate = makeBlock(type, replacement);
    }
    if (!candidate) {
      await answer(query, tr(localeOf(languageCode), 'The album does not match this block type.'), true);
      return true;
    }

    const selected = replaceDetailsChild(details, flow.child_id, candidate);
    if (!selected) {
      await answer(query, tr(localeOf(languageCode), 'This block no longer exists.'), true);
      return true;
    }
    const saved = await saveMutatedBlocks(query.from.id, session, blocks, {
      state: 'managing',
      nestedDetailsId: null,
      nestedChildId: null,
      nestedAction: null,
      expectedType: null,
      editField: null,
      addPayload: payload,
      addPromptChatId: null,
      addPromptMessageId: null,
    });
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    await clearAlbum(query.from.id, flow.group_id);
    await clearInputMessages(session, query.message);
    const currentDetails = getBlockById(saved.updated.blocks, flow.details_id);
    const currentChild = findDetailsChild(currentDetails, selected.id);
    await editManagement(
      saved.updated,
      detailsInnerPage(currentDetails, currentChild, languageCode),
      buildDetailsInnerBlockKeyboard(currentDetails, currentChild, languageCode),
    );
    await answer(query);
    return true;
  }

  await answer(query, tr(localeOf(languageCode), 'Unknown album operation.'), true);
  return true;
}

async function handleEditCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:e:')) return false;
  const id = data.slice('r:e:'.length);
  const block = getBlockById(session.blocks, id);
  if (!block) return false;
  const type = String(block.type || '');
  if (['text', 'paragraph', 'heading', 'preformatted', 'footer'].includes(type)) return false;
  if (type === 'divider') return false;

  await setEditorState(query.from.id, 'editing_block', {
    currentBlockId: id,
    expectedType: type,
    editField: type === 'buttons' ? 'large_button_entry' : null,
    headingSize: null,
    addPayload: {},
  });
  await sendPrompt(
    query.from.id,
    query.message.chat.id,
    type === 'buttons'
      ? largeButtonInputPrompt(languageCode)
      : promptForEdit(type, languageCode, listKind(block)),
  );
  await answer(query);
  return true;
}

async function handleFieldCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:f:')) return false;
  const parts = data.split(':');
  if (parts.length !== 4) return false;
  const id = parts[2];
  const field = parts[3];
  const block = getBlockById(session.blocks, id);
  if (!block) {
    await answer(query, tr(localeOf(languageCode), 'This block no longer exists.'), true);
    return true;
  }
  if (block.type === 'details' && field === 'summary') {
    await setEditorState(query.from.id, 'editing_block', {
      currentBlockId: id,
      expectedType: 'details',
      editField: 'summary',
    });
    await sendPrompt(query.from.id, query.message.chat.id, tr(localeOf(languageCode), 'Send the new Details title.'));
    await answer(query);
    return true;
  }
  const allowed = (
    (field === 'caption' && MEDIA_CAPTION_TYPES.includes(String(block.type)))
    || (field === 'credit' && (
      MEDIA_CAPTION_TYPES.includes(String(block.type))
      || QUOTE_TYPES.includes(String(block.type))
      || block.type === 'expandable_blockquote'
    ))
  );
  if (!allowed) return false;
  await setEditorState(query.from.id, 'editing_block', {
    currentBlockId: id,
    expectedType: String(block.type),
    editField: field,
  });
  await sendPrompt(
    query.from.id,
    query.message.chat.id,
    field === 'caption'
      ? tr(localeOf(languageCode), 'Send the new media caption.')
      : tr(localeOf(languageCode), 'Send the new author/source.'),
    fieldActionKeyboard('remove', languageCode),
  );
  await answer(query);
  return true;
}

async function handleChecklistCallback(query, session, data, languageCode) {
  if (!data.startsWith('r:ct:')) return false;
  const parts = data.split(':');
  const id = parts[2];
  const index = Number.parseInt(parts[3], 10);
  const block = getBlockById(session.blocks, id);
  if (
    !block
    || block.type !== 'list'
    || listKind(block) !== 'checklist'
    || !Number.isInteger(index)
    || !Array.isArray(block.data?.items)
    || index < 0
    || index >= block.data.items.length
  ) {
    await answer(query, tr(localeOf(languageCode), 'This task no longer exists.'), true);
    return true;
  }
  const blocks = clone(session.blocks);
  const editable = getBlockById(blocks, id);
  const replacement = stripNative(editable.data);
  replacement.items = clone(replacement.items || []);
  replacement.items[index].has_checkbox = true;
  replacement.items[index].is_checked = !Boolean(replacement.items[index].is_checked);
  replaceBlockData(blocks, id, replacement, 'generated');
  const saved = await saveMutatedBlocks(query.from.id, session, blocks);
  if (!saved.ok) {
    await answer(query, limitText(saved.limit, languageCode), true);
    return true;
  }
  const current = getBlockById(saved.updated.blocks, id);
  await editMessage(
    query.message.chat.id,
    query.message.message_id,
    blockPage(current, saved.updated.blocks, languageCode),
    buildBlockEditorKeyboard(current, saved.updated.blocks, languageCode),
  );
  await answer(query, replacement.items[index].is_checked ? '☑️' : '☐');
  return true;
}

function richButtonText(text, callbackData, style = null) {
  return {
    type: 'button',
    button: {
      text: String(text),
      callback_data: String(callbackData),
      ...(style ? { style } : {}),
    },
  };
}

function richButtonCell(text, callbackData, style = null, extra = {}) {
  return {
    text: richButtonText(text, callbackData, style),
    align: 'center',
    valign: 'middle',
    ...extra,
  };
}

function tablePreviewPayload(block, userId, languageCode) {
  try {
    const rich = buildSingleBlockRichMessage(block, { userId });
    const payload = Array.isArray(rich?.blocks) ? rich.blocks[0] : null;
    if (!payload) throw new Error('table preview payload is missing');
    return clone(payload);
  } catch (error) {
    const problem = /^EDITOR_LIMIT:(table_rows|table_columns):\d+:(\d+)$/.exec(
      String(error?.message || error),
    );
    if (!problem) throw error;
    // Keep settings reachable for legacy oversized tables; never send their
    // rejected table payload merely to display the settings panel.
    return {
      type: 'paragraph',
      text: t(localeOf(languageCode), 'limits.' + problem[1], { limit: Number(problem[2]) }),
    };
  }
}

function tableRichMessage(block, blocks) {
  const direction = block?.data?.rich_is_rtl;
  return {
    blocks,
    ...(typeof direction === 'boolean' ? { is_rtl: direction } : {}),
  };
}

function compactSettingsTable(cells) {
  return {
    type: 'table',
    cells,
    is_bordered: true,
    is_compact: true,
  };
}

function tableOptionsRichMessage(block, languageCode, userId) {
  const locale = localeOf(languageCode);
  const id = String(block?.id || '');
  const rows = [
    [
      richButtonCell(t(locale, 'table.shade_cell'), 'r:ta:' + id + ':sh'),
      richButtonCell(t(locale, 'table.unshade_cell'), 'r:ta:' + id + ':uh'),
    ],
    [
      richButtonCell(t(locale, 'table.center_cell'), 'r:ta:' + id + ':ce'),
      richButtonCell(t(locale, 'table.uncenter_cell'), 'r:ta:' + id + ':ue'),
    ],
    [
      richButtonCell(t(locale, 'table.shade_all'), 'r:ta:' + id + ':sha'),
      richButtonCell(t(locale, 'table.unshade_all'), 'r:ta:' + id + ':uha'),
    ],
    [
      richButtonCell(t(locale, 'table.center_all'), 'r:ta:' + id + ':cea'),
      richButtonCell(t(locale, 'table.uncenter_all'), 'r:ta:' + id + ':uea'),
    ],
    [
      richButtonCell(
        t(locale, 'table.appearance_settings_button'),
        'r:tdisplay:' + id,
        'primary',
        { colspan: 2 },
      ),
    ],
    [
      richButtonCell(t(locale, 'ux.common.back'), 'r:b:' + id, null, { colspan: 2 }),
    ],
  ];
  return tableRichMessage(block, [
    tablePreviewPayload(block, userId, languageCode),
    compactSettingsTable(rows),
  ]);
}

function tableCellPickerRichMessage(block, action, languageCode, userId) {
  const id = String(block?.id || '');
  const cells = [];
  const rows = tableRows(block);
  for (let row = 0; row < rows.length; row += 1) {
    for (let column = 0; column < rows[row].length; column += 1) {
      const raw = rows[row][column];
      const span = raw && typeof raw === 'object' && Number(raw.colspan || 1) > 1
        ? ' ↔' + Number(raw.colspan)
        : '';
      cells.push(richButtonCell(
        (row + 1) + '×' + (column + 1) + span,
        'r:tc:' + id + ':' + action + ':' + row + ':' + column,
      ));
    }
  }

  const width = Math.max(1, Math.min(4, cells.length || 1));
  const pickerRows = [];
  for (let index = 0; index < cells.length; index += width) {
    pickerRows.push(cells.slice(index, index + width));
  }
  pickerRows.push([
    richButtonCell(
      t(localeOf(languageCode), 'ux.common.back'),
      'r:tm:' + id,
      null,
      { colspan: width },
    ),
  ]);

  return tableRichMessage(block, [
    tablePreviewPayload(block, userId, languageCode),
    compactSettingsTable(pickerRows),
  ]);
}

function tableHasCaption(block) {
  const data = block?.data && typeof block.data === 'object' && !Array.isArray(block.data)
    ? block.data
    : {};
  const native = data.native_data && typeof data.native_data === 'object' && !Array.isArray(data.native_data)
    ? data.native_data
    : {};
  return Boolean(
    data.caption_rich_text
    || data.caption_html
    || data.caption_text
    || native.caption
  );
}

function tableDisplayRichMessage(block, languageCode, userId) {
  const locale = localeOf(languageCode);
  const id = String(block?.id || '');
  const toggle = (field, label) => richButtonCell(
    (tableFlag(block, field) ? '✅ ' : '❌ ') + label,
    'r:ttoggle:' + id + ':' + field,
    tableFlag(block, field) ? 'success' : null,
  );

  return tableRichMessage(block, [
    tablePreviewPayload(block, userId, languageCode),
    compactSettingsTable([
      [
        toggle('is_bordered', t(locale, 'table.borders')),
        toggle('is_striped', t(locale, 'table.striped_rows')),
      ],
      [
        toggle('is_compact', t(locale, 'table.compact_mode')),
        richButtonCell(
          t(locale, tableHasCaption(block) ? 'table.edit_caption' : 'table.add_caption'),
          'r:tcaption:' + id,
          'primary',
        ),
      ],
      [
        richButtonCell(
          t(locale, 'table.cell_settings_button'),
          'r:tm:' + id,
          'primary',
        ),
        richButtonCell(t(locale, 'ux.common.back'), 'r:b:' + id),
      ],
    ]),
  ]);
}

async function handleTableCallback(query, session, data, languageCode) {
  const userId = query.from.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId) return false;

  if (data.startsWith('r:tm:')) {
    const id = data.slice('r:tm:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table' || !tableRows(block).length) {
      await answer(query, tr(localeOf(languageCode), 'This table no longer exists or has no cells.'), true);
      return true;
    }
    await editRichMessage(chatId, messageId, tableOptionsRichMessage(block, languageCode, userId));
    await answer(query);
    return true;
  }

  if (data.startsWith('r:ta:')) {
    const parts = data.split(':');
    const id = parts[2];
    const action = parts[3];
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table') return false;
    const all = {
      sha: { shaded: true, notice: 'All cells shaded.' },
      uha: { shaded: false, notice: 'All cells unshaded.' },
      cea: { centered: true, notice: 'All cell text centered.' },
      uea: { centered: false, notice: 'All cell text uncentered.' },
    };
    const single = {
      sh: { shaded: true, notice: 'Cell shaded.' },
      uh: { shaded: false, notice: 'Cell unshaded.' },
      ce: { centered: true, notice: 'Cell text centered.' },
      ue: { centered: false, notice: 'Cell text uncentered.' },
    };

    if (all[action]) {
      const blocks = clone(session.blocks);
      const editable = getBlockById(blocks, id);
      const table = editableTableData(editable);
      if (!table || !setAllTableCellsStyle(table, {
        shaded: all[action].shaded,
        centered: all[action].centered,
      })) {
        await answer(query, tr(localeOf(languageCode), "Couldn't edit the table."), true);
        return true;
      }
      replaceBlockData(blocks, id, tableDataForStorage(editable, table));
      const saved = await saveMutatedBlocks(userId, session, blocks);
      if (!saved.ok) {
        await answer(query, limitText(saved.limit, languageCode), true);
        return true;
      }
      const current = getBlockById(saved.updated.blocks, id);
      await editRichMessage(chatId, messageId, tableOptionsRichMessage(current, languageCode, userId));
      await answer(query, tr(localeOf(languageCode), all[action].notice));
      return true;
    }

    if (single[action]) {
      await editRichMessage(
        chatId,
        messageId,
        tableCellPickerRichMessage(block, action, languageCode, userId),
      );
      await answer(query);
      return true;
    }
    return false;
  }

  if (data.startsWith('r:tc:')) {
    const parts = data.split(':');
    if (parts.length !== 6) return false;
    const id = parts[2];
    const action = parts[3];
    const row = Number.parseInt(parts[4], 10);
    const column = Number.parseInt(parts[5], 10);
    const actions = {
      sh: { shaded: true, notice: 'Cell shaded.' },
      uh: { shaded: false, notice: 'Cell unshaded.' },
      ce: { centered: true, notice: 'Cell text centered.' },
      ue: { centered: false, notice: 'Cell text uncentered.' },
    };
    const settings = actions[action];
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table' || !settings) return false;

    const blocks = clone(session.blocks);
    const editable = getBlockById(blocks, id);
    const table = editableTableData(editable);
    if (!table || !setTableCellStyle(table, row, column, {
      shaded: settings.shaded,
      centered: settings.centered,
    })) {
      await answer(query, tr(localeOf(languageCode), 'This cell no longer exists.'), true);
      return true;
    }
    replaceBlockData(blocks, id, tableDataForStorage(editable, table));
    const saved = await saveMutatedBlocks(userId, session, blocks);
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    const current = getBlockById(saved.updated.blocks, id);
    await editRichMessage(chatId, messageId, tableOptionsRichMessage(current, languageCode, userId));
    await answer(query, tr(localeOf(languageCode), settings.notice));
    return true;
  }

  if (data.startsWith('r:tdisplay:')) {
    const id = data.slice('r:tdisplay:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table') return false;
    await editRichMessage(chatId, messageId, tableDisplayRichMessage(block, languageCode, userId));
    await answer(query);
    return true;
  }

  if (data.startsWith('r:ttoggle:')) {
    const parts = data.split(':');
    const id = parts[2];
    const field = parts[3];
    if (!['is_bordered', 'is_striped', 'is_compact'].includes(field)) return false;
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table') return false;

    const blocks = clone(session.blocks);
    const editable = getBlockById(blocks, id);
    const table = editableTableData(editable);
    if (!table) return false;
    table[field] = !tableFlag(block, field);
    replaceBlockData(blocks, id, tableDataForStorage(editable, table));
    const saved = await saveMutatedBlocks(userId, session, blocks);
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    const current = getBlockById(saved.updated.blocks, id);
    await editRichMessage(chatId, messageId, tableDisplayRichMessage(current, languageCode, userId));
    await answer(query);
    return true;
  }

  if (data.startsWith('r:tcaption:')) {
    const id = data.slice('r:tcaption:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block || block.type !== 'table') return false;
    await setEditorState(userId, 'editing_block', {
      currentBlockId: id,
      expectedType: 'table',
      editField: 'table_caption',
    });
    await sendPrompt(
      userId,
      chatId,
      tr(localeOf(languageCode), 'Send the table caption. To remove it, send /empty.'),
    );
    await answer(query);
    return true;
  }
  return false;
}

async function handleDetailsBuilderCallback(query, session, data, languageCode) {
  const userId = query.from.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId) return false;

  if (data === 'r:details:add') {
    if (session.pendingAddType !== 'details') return false;
    await updateEditorSession(userId, {
      addStep: 'details_child_select',
      pendingChildType: null,
    });
    await editMessage(
      chatId,
      messageId,
      tr(localeOf(languageCode), 'Choose an inner block type compatible with Details:'),
      buildDetailsChildTypeKeyboard(languageCode),
    );
    await answer(query);
    return true;
  }

  if (data === 'r:details:content') {
    if (session.pendingAddType !== 'details') return false;
    const payload = clone(session.addPayload || {});
    const children = Array.isArray(payload.children) ? payload.children : [];
    await updateEditorSession(userId, {
      addStep: 'details_content',
      pendingChildType: null,
      addPayload: payload,
    });
    await editMessage(
      chatId,
      messageId,
      detailsBuilderText(payload, languageCode),
      buildDetailsContentKeyboard(children.length, languageCode, Boolean(payload.nested_details)),
    );
    await answer(query);
    return true;
  }

  if (data === 'r:details:cancel') {
    if (session.pendingAddType !== 'details') return false;
    await resetEditorTransientState(userId);
    await deleteQuietly(chatId, messageId);
    const latest = await loadEditorSession(userId, { touch: false });
    if (latest) {
      await editManagement(
        latest,
        editorDashboardRichMessage(latest, languageCode),
        buildEditorKeyboard(latest, languageCode),
      );
    }
    await answer(query, tr(localeOf(languageCode), 'Cancelled.'));
    return true;
  }

  if (data === 'r:details:add_sibling') {
    if (session.pendingAddType !== 'details') return false;
    const payload = clone(session.addPayload || {});
    if (!payload.nested_details) return false;
    const summaryHtml = String(payload.summary_html || '');
    const children = Array.isArray(payload.children) ? payload.children : [];
    if (!summaryHtml || !children.length) {
      await answer(query, tr(localeOf(languageCode), 'Add at least one inner block.'), true);
      return true;
    }
    const parentPayload = mergeNestedDetailsPayload(payload);
    await updateEditorSession(userId, {
      pendingAddType: 'details',
      pendingChildType: null,
      addStep: 'details_child_select',
      addPayload: parentPayload,
    });
    await editMessage(
      chatId,
      messageId,
      tr(localeOf(languageCode), 'Choose a sibling block type:'),
      buildDetailsChildTypeKeyboard(languageCode),
    );
    await answer(query);
    return true;
  }

  if (data === 'r:details:finish') {
    if (session.pendingAddType !== 'details') return false;
    const payload = clone(session.addPayload || {});
    const children = Array.isArray(payload.children) ? payload.children : [];
    const summaryHtml = String(payload.summary_html || '');
    if (!summaryHtml || !children.length) {
      await answer(query, tr(localeOf(languageCode), 'Add at least one inner block.'), true);
      return true;
    }
    if (payload.nested_details) {
      const parentPayload = mergeNestedDetailsPayload(payload);
      const parentChildren = Array.isArray(parentPayload.children) ? parentPayload.children : [];
      const updated = await updateEditorSession(userId, {
        pendingAddType: 'details',
        pendingChildType: null,
        addStep: 'details_content',
        addPayload: parentPayload,
      });
      await editMessage(
        chatId,
        messageId,
        detailsBuilderText(parentPayload, languageCode),
        buildDetailsContentKeyboard(parentChildren.length, languageCode),
      );
      await answer(query);
      return true;
    }
    const block = makeBlock('details', {
      summary_html: summaryHtml,
      children,
    });
    await finishAdd(userId, session, query.message, block, languageCode);
    await answer(query);
    return true;
  }

  if (data.startsWith('r:details:list:')) {
    if (session.pendingAddType !== 'details') return false;
    const kind = data.slice('r:details:list:'.length);
    if (!['bullet', 'numbered', 'checklist'].includes(kind)) return false;
    const payload = clone(session.addPayload || {});
    payload.child_list_kind = kind;
    await updateEditorSession(userId, {
      addStep: 'details_child_content',
      pendingChildType: 'list',
      addPayload: payload,
    });
    await editMessage(
      chatId,
      messageId,
      promptForAdd('list', languageCode, kind),
      {
      inline_keyboard: [[{ text: editorCopy(languageCode).back, callback_data: 'r:details:add' }]],
      },
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:hs:details:')) {
    if (session.pendingAddType !== 'details') return false;
    const level = Number.parseInt(data.split(':').at(-1), 10);
    if (!Number.isInteger(level) || level < 1 || level > 6) return false;
    const payload = clone(session.addPayload || {});
    payload.child_heading_size = level;
    await updateEditorSession(userId, {
      addStep: 'details_child_content',
      pendingChildType: 'heading',
      addPayload: payload,
    });
    await editMessage(
      chatId,
      messageId,
      (tr(localeOf(languageCode), 'Selected H')) + level + '. ' + (tr(localeOf(languageCode), 'Send the text now.')),
      { inline_keyboard: [[{ text: editorCopy(languageCode).back, callback_data: 'r:details:add' }]] },
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:details:type:')) {
    if (session.pendingAddType !== 'details') return false;
    const type = data.slice('r:details:type:'.length);
    if (!DETAILS_CHILD_TYPES.includes(type)) return false;
    if (type === 'details') {
      const payload = clone(session.addPayload || {});
      const parentPayload = clone(payload);
      delete parentPayload.nested_details;
      delete parentPayload.parent_payload;
      await updateEditorSession(userId, {
        addStep: 'details_summary',
        pendingChildType: 'details',
        addPayload: {
          nested_details: true,
          parent_payload: parentPayload,
          children: [],
        },
      });
      await editMessage(
        chatId,
        messageId,
        tr(localeOf(languageCode), 'Send the nested Details title.'),
        { inline_keyboard: [[{ text: editorCopy(languageCode).back, callback_data: 'r:details:add' }]] },
      );
      await answer(query);
      return true;
    }
    if (type === 'buttons') {
      await updateEditorSession(userId, {
        addStep: 'details_child_buttons',
        pendingChildType: 'buttons',
      });
      await editMessage(
        chatId,
        messageId,
        largeButtonInputPrompt(languageCode),
        { inline_keyboard: [[{ text: editorCopy(languageCode).back, callback_data: 'r:details:add' }]] },
      );
      await answer(query);
      return true;
    }
    if (type === 'divider') {
      await storeDetailsChild(userId, session, query.message, makeBlock('divider', { html: '<hr/>' }), languageCode);
      await answer(query);
      return true;
    }
    if (type === 'heading') {
      await updateEditorSession(userId, {
        addStep: 'details_child_heading',
        pendingChildType: 'heading',
      });
      await editMessage(
        chatId,
        messageId,
        tr(localeOf(languageCode), 'Choose the heading level:'),
        buildHeadingLevelKeyboard('details', languageCode),
      );
      await answer(query);
      return true;
    }
    if (type === 'list') {
      await editMessage(
        chatId,
        messageId,
        tr(localeOf(languageCode), 'Choose list type:'),
        buildListTypeKeyboard(languageCode, 'r:details:list', 'r:details:add'),
      );
      await answer(query);
      return true;
    }
    const payload = clone(session.addPayload || {});
    if (type === 'slideshow') {
      payload.slideshow = {
        token: (globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2)).replaceAll('-', '').slice(0, 12),
        children: [],
      };
    }
    await updateEditorSession(userId, {
      addStep: QUOTE_TYPES.includes(type) ? 'details_child_quote_text' : 'details_child_content',
      pendingChildType: type,
      addPayload: payload,
    });
    await editMessage(
      chatId,
      messageId,
      promptForAdd(type, languageCode),
      { inline_keyboard: [[{ text: editorCopy(languageCode).back, callback_data: 'r:details:add' }]] },
    );
    await answer(query);
    return true;
  }

  return false;
}

async function handleDetailsManagerCallback(query, session, data, languageCode) {
  const userId = query.from.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId) return false;

  if (data.startsWith('r:dim:')) {
    const id = data.slice('r:dim:'.length);
    const details = findDetailsById(session.blocks, id);
    if (!details || details.type !== 'details') return false;
    await editMessage(chatId, messageId, detailsInnerListText(details, languageCode), buildDetailsInnerBlocksKeyboard(details, languageCode));
    await answer(query);
    return true;
  }

  if (data.startsWith('r:di:')) {
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const details = findDetailsById(session.blocks, parts[2]);
    const child = details ? findDetailsChild(details, parts[3]) : null;
    if (!details || details.type !== 'details' || !child) return false;
    await editMessage(chatId, messageId, detailsInnerPage(details, child, languageCode), buildDetailsInnerBlockKeyboard(details, child, languageCode));
    await answer(query);
    return true;
  }

  if (data.startsWith('r:dip:')) {
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const details = findDetailsById(session.blocks, parts[2]);
    const child = details ? findDetailsChild(details, parts[3]) : null;
    if (!child) return false;
    try {
      await api.sendRichMessage({
        chat_id: userId,
        rich_message: buildSingleBlockRichMessage(child, { userId }),
      });
      await answer(query);
    } catch (error) {
      await answer(query, tr(localeOf(languageCode), 'Preview failed.'), true);
    }
    return true;
  }

  if (data.startsWith('r:die:')) {
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const details = findDetailsById(session.blocks, parts[2]);
    const child = details ? findDetailsChild(details, parts[3]) : null;
    if (!child || child.type === 'divider') return false;
    await setEditorState(userId, 'editing_block', {
      nestedDetailsId: parts[2],
      nestedChildId: parts[3],
      nestedAction: 'content',
      expectedType: String(child.type),
      editField: null,
    });
    await sendPrompt(
      userId,
      chatId,
      promptForEdit(String(child.type), languageCode, listKind(child)),
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:dif:')) {
    const parts = data.split(':');
    if (parts.length !== 5) return false;
    const details = findDetailsById(session.blocks, parts[2]);
    const child = details ? findDetailsChild(details, parts[3]) : null;
    const action = parts[4];
    const allowed = Boolean(
      child
      && (
        (
          action === 'caption'
          && MEDIA_CAPTION_TYPES.includes(String(child.type || ''))
        )
        || (
          action === 'credit'
          && (
            MEDIA_CAPTION_TYPES.includes(String(child.type || ''))
            || QUOTE_TYPES.includes(String(child.type || ''))
          )
        )
        || (
          action === 'add_footer'
          && !['footer', 'divider', 'anchor'].includes(String(child.type || ''))
        )
      )
    );
    if (!allowed) {
      await answer(query, tr(localeOf(languageCode), 'This field no longer exists.'), true);
      return true;
    }
    await setEditorState(userId, 'editing_block', {
      nestedDetailsId: parts[2],
      nestedChildId: parts[3],
      nestedAction: action,
      expectedType: String(child.type),
      editField: null,
    });
    const prompt = action === 'caption'
      ? tr(localeOf(languageCode), 'Send the caption.')
      : action === 'credit'
        ? tr(localeOf(languageCode), 'Send the source/author.')
        : (tr(localeOf(languageCode), 'Send the footer text.'));
    await sendPrompt(
      userId,
      chatId,
      prompt,
      action === 'add_footer' ? undefined : fieldActionKeyboard('remove', languageCode),
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:did:')) {
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const details = findDetailsById(session.blocks, parts[2]);
    const child = details ? findDetailsChild(details, parts[3]) : null;
    if (!child) return false;
    await editMessage(
      chatId,
      messageId,
      tr(localeOf(languageCode), 'Delete this inner block?'),
      buildDetailsInnerDeleteKeyboard(parts[2], parts[3], languageCode),
    );
    await answer(query);
    return true;
  }

  if (data.startsWith('r:didok:')) {
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const blocks = clone(session.blocks);
    const details = findDetailsById(blocks, parts[2]);
    if (!details || !deleteDetailsChild(details, parts[3])) return false;
    const saved = await saveMutatedBlocks(userId, session, blocks);
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    const current = findDetailsById(saved.updated.blocks, parts[2]);
    await editMessage(chatId, messageId, detailsInnerListText(current, languageCode), buildDetailsInnerBlocksKeyboard(current, languageCode));
    await answer(query, tr(localeOf(languageCode), 'Deleted.'));
    return true;
  }

  if (data.startsWith('r:dimu:') || data.startsWith('r:dimd:')) {
    const up = data.startsWith('r:dimu:');
    const parts = data.split(':');
    if (parts.length !== 4) return false;
    const blocks = clone(session.blocks);
    const details = findDetailsById(blocks, parts[2]);
    if (!details || !moveDetailsChild(details, parts[3], up ? -1 : 1)) {
      await answer(query, tr(localeOf(languageCode), 'Already at this edge.'));
      return true;
    }
    const saved = await saveMutatedBlocks(userId, session, blocks);
    if (!saved.ok) {
      await answer(query, limitText(saved.limit, languageCode), true);
      return true;
    }
    const current = findDetailsById(saved.updated.blocks, parts[2]);
    const child = findDetailsChild(current, parts[3]);
    await editMessage(chatId, messageId, detailsInnerPage(current, child, languageCode), buildDetailsInnerBlockKeyboard(current, child, languageCode));
    await answer(query);
    return true;
  }

  return false;
}

export function isExtraBlockCallback(data) {
  const value = String(data || '');
  return (
    value === 'r:add:buttons'
    || value === 'r:add:media'
    || value === 'r:add:listmenu'
    || value === 'r:details:add'
    || value === 'r:details:add_sibling'
    || value === 'r:details:content'
    || value === 'r:details:cancel'
    || value === 'r:details:finish'
    || value.startsWith('r:addlist:')
    || value.startsWith('r:add:details')
    || value.startsWith('r:at:')
    || value.startsWith('r:slides:')
    || value.startsWith('r:dslides:')
    || value.startsWith('r:media:')
    || value.startsWith('r:dmedia:')
    || value.startsWith('r:collage:done:')
    || value.startsWith('r:album:done:')
    || value.startsWith('r:field:')
    || value.startsWith('r:f:')
    || value.startsWith('r:ct:')
    || value.startsWith('r:tm:')
    || value.startsWith('r:ta:')
    || value.startsWith('r:tc:')
    || value.startsWith('r:tdisplay:')
    || value.startsWith('r:ttoggle:')
    || value.startsWith('r:tcaption:')
    || value.startsWith('r:details:type:')
    || value.startsWith('r:details:list:')
    || value.startsWith('r:hs:details:')
    || value.startsWith('r:dim:')
    || value.startsWith('r:di:')
    || value.startsWith('r:dip:')
    || value.startsWith('r:die:')
    || value.startsWith('r:dif:')
    || value.startsWith('r:did:')
    || value.startsWith('r:didok:')
    || value.startsWith('r:dimu:')
    || value.startsWith('r:dimd:')
  );
}

async function handleFieldActionCallback(query, session, data, languageCode) {
  if (!['r:field:skip', 'r:field:remove'].includes(data)) return false;
  const action = data.endsWith(':skip') ? 'skip' : 'remove';
  const message = {
    ...query.message,
    from: query.from,
    text: action === 'skip' ? '/skip' : '/remove',
  };
  let handled = false;
  if (action === 'skip' && session?.state === 'adding_block') {
    const payload = session.addPayload || {};
    if (session.addStep === 'quote_media_text' && payload.media_children?.length) {
      await clearInputMessages(session, message);
      await updateEditorSession(query.from.id, {
        addStep: 'quote_credit',
        addPayload: {
          ...payload,
          quote_text: '',
          quote_html: '',
          quote_rich_text: null,
        },
      });
      await sendPrompt(
        query.from.id,
        query.message.chat.id,
        tr(localeOf(languageCode), 'Send the author as text.'),
        fieldActionKeyboard('skip', languageCode),
      );
      handled = true;
    } else if (
      session.addStep === 'details_child_pullquote_text'
      && payload.child_media_children?.length
    ) {
      await clearInputMessages(session, message);
      await updateEditorSession(query.from.id, {
        addStep: 'details_child_quote_credit',
        addPayload: {
          ...payload,
          child_quote_text: '',
          child_quote_html: '',
          child_quote_rich_text: null,
        },
      });
      await sendPrompt(
        query.from.id,
        query.message.chat.id,
        tr(localeOf(languageCode), 'Send author.'),
        fieldActionKeyboard('skip', languageCode),
      );
      handled = true;
    } else {
      handled = await handleAddMessage(message, session, languageCode);
    }
  } else if (action === 'remove' && session?.state === 'editing_block') {
    handled = session.nestedDetailsId
      ? await handleNestedEditMessage(message, session, languageCode)
      : await handleEditMessage(message, session, languageCode);
  }
  if (!handled) {
    await answer(query, tr(localeOf(languageCode), 'This field can no longer be changed.'), true);
    return true;
  }
  await answer(query);
  return true;
}

export async function handleExtraBlockCallback(query, session) {
  if (query?.from && !query.from.language_code) {
    query.from.language_code = await resolveUserLanguage(query.from);
  }
  const data = String(query?.data || '');
  const languageCode = code(query);

  if (await handleFieldActionCallback(query, session, data, languageCode)) return true;
  if (await handleAddCallback(query, session, data, languageCode)) return true;
  if (await handleAnchorTargetCallback(query, session, data, languageCode)) return true;
  if (await handleMediaAppendCallback(query, session, data, languageCode)) return true;
  if (await handleSlideshowCallback(query, session, data, languageCode)) return true;
  if (await handleCollageCallback(query, session, data, languageCode)) return true;
  if (await handleAlbumFlowCallback(query, session, data, languageCode)) return true;
  if (await handleFieldCallback(query, session, data, languageCode)) return true;
  if (await handleChecklistCallback(query, session, data, languageCode)) return true;
  if (await handleTableCallback(query, session, data, languageCode)) return true;
  if (await handleDetailsBuilderCallback(query, session, data, languageCode)) return true;
  if (await handleDetailsManagerCallback(query, session, data, languageCode)) return true;
  if (await handleEditCallback(query, session, data, languageCode)) return true;
  return false;
}

async function handleSlideshowMessage(message, session, languageCode, nested = false) {
  const payload = clone(session.addPayload || {});
  const upload = clone(payload.slideshow || {});
  if (!upload.token || !Array.isArray(upload.children)) return false;
  if (!validateSlideshowMessage(message)) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: tr(localeOf(languageCode), 'This media exceeds the slideshow safety limits.'),
    });
    return true;
  }

  let visibleCount = upload.children.length;
  if (message?.media_group_id) {
    const collected = await rememberMediaGroup(message, 'slideshow');
    if (!collected) return true;
    if (upload.active_group && String(upload.active_group) !== collected.groupId) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: t(localeOf(languageCode), 'media.finish_batch'),
      });
      return true;
    }
    upload.active_group = collected.groupId;
    upload.active_group_token = collected.token;
    const groupChildren = mediaChildrenFromBlocks(collected.blocks);
    visibleCount = Math.min(
      isDeveloper(message.from.id) ? Infinity : SLIDESHOW_LIMIT,
      upload.children.length + groupChildren.length,
    );
  } else {
    const children = mediaChildren(message);
    if (!children.length) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: t(localeOf(languageCode), 'media.send_slideshow'),
      });
      return true;
    }
    const remaining = Math.max(0, (isDeveloper(message.from.id) ? Infinity : SLIDESHOW_LIMIT) - upload.children.length);
    for (const child of children.slice(0, remaining)) {
      upload.children.push({ ...child, position: upload.children.length });
    }
    visibleCount = upload.children.length;
  }

  payload.slideshow = upload;
  await updateEditorSession(message.from.id, { addPayload: payload });
  const prompt = t(localeOf(languageCode), 'media.received', {
    count: visibleCount + (isDeveloper(message.from.id) ? '' : '/' + SLIDESHOW_LIMIT),
    type: t(localeOf(languageCode), 'block.slideshow'),
  });
  const keyboard = slideshowKeyboard(
    upload.token,
    visibleCount,
    nested,
    languageCode,
    message.from.id,
  );
  if (message?.media_group_id && session.addPromptMessageId) {
    await deleteQuietly(message.chat.id, message.message_id);
    try {
      await editMessage(
        session.addPromptChatId || message.chat.id,
        session.addPromptMessageId,
        prompt,
        keyboard,
      );
    } catch (error) {
      if (!isMissingMessageTarget(error)) throw error;
      await sendPrompt(message.from.id, message.chat.id, prompt, keyboard);
    }
  } else {
    await clearInputMessages(session, message);
    await sendPrompt(message.from.id, message.chat.id, prompt, keyboard);
  }
  return true;
}

async function handleCollageAddMessage(message, session, languageCode) {
  if (message?.media_group_id) {
    const collected = await rememberMediaGroup(message, 'collage');
    if (!collected) return true;
    const children = mediaChildrenFromBlocks(collected.blocks);
    const nextPayload = clone(session.addPayload || {});
    nextPayload.collage_upload = {
      group_id: collected.groupId,
      token: collected.token,
    };
    await updateEditorSession(message.from.id, { addPayload: nextPayload });
    await clearInputMessages(session, message);
    await sendPrompt(
      message.from.id,
      message.chat.id,
      t(localeOf(languageCode), 'media.received', {
        count: children.length,
        type: t(localeOf(languageCode), 'block.collage'),
      }),
      collageConfirmationKeyboard(collected.token, languageCode),
    );
    return true;
  }
  const children = mediaChildren(message);
  if (!children.length) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: t(localeOf(languageCode), 'media.send_collage'),
    });
    return true;
  }
  await finishAdd(
    message.from.id,
    session,
    message,
    makeBlock('collage', { children, caption_html: null, credit_html: null }),
    languageCode,
  );
  return true;
}

async function handleAddMessage(message, session, languageCode) {
  const userId = message.from.id;
  const type = String(session.pendingAddType || '');
  const step = String(session.addStep || 'content');
  const payload = clone(session.addPayload || {});

  if (type === 'buttons') {
    if (step !== 'large_button_entry' || !message?.text) {
      await sendPrompt(message.from.id, message.chat.id, largeButtonInputPrompt(languageCode));
      return true;
    }
    const parsed = await parseLargeButtonInput(message.text, userId);
    if (!parsed.buttons) {
      await replyLargeButtonInputError(message, parsed.error, languageCode);
      return true;
    }
    await finishAdd(
      userId,
      session,
      message,
      makeBlock('buttons', { buttons: parsed.buttons }),
      languageCode,
    );
    return true;
  }

  if (type === 'media') {
    if (message?.media_group_id) {
      return handleCollageAddMessage(message, session, languageCode);
    }
    const media = messageToBlocks(message).find((block) => MEDIA_TYPES.has(String(block?.type || '')));
    const block = media ? mediaBlock(message, media.type) : null;
    if (!block) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: mediaInputPrompt(languageCode),
      });
      return true;
    }
    await finishAdd(userId, session, message, block, languageCode);
    return true;
  }

  if (type === 'details') return handleDetailsAddMessage(message, session, languageCode);

  if (type === 'expandable_blockquote') {
    if (step === 'expandable_quote_content') {
      const children = messageToBlocks(message);
      if (!children.length) {
        await sendPrompt(userId, message.chat.id, promptForAdd(type, languageCode));
        return true;
      }
      await clearInputMessages(session, message);
      await updateEditorSession(userId, {
        addStep: 'expandable_quote_credit',
        addPayload: { children },
      });
      await sendPrompt(
        userId,
        message.chat.id,
        tr(localeOf(languageCode), 'Send the author as text.'),
        fieldActionKeyboard('skip', languageCode),
      );
      return true;
    }
    if (step === 'expandable_quote_credit') {
      if (!message?.text) {
        await sendPrompt(
          userId,
          message.chat.id,
          tr(localeOf(languageCode), 'Send the author as text.'),
          fieldActionKeyboard('skip', languageCode),
        );
        return true;
      }
      const credit = message.text.trim().toLowerCase() === '/skip'
        ? null
        : messageRichText(message);
      await finishAdd(userId, session, message, makeBlock(type, {
        children: payload.children || [],
        credit_text: credit ? plainRichText(credit) : null,
        credit_html: credit ? messageHtmlText(message) : null,
        credit_rich_text: credit,
      }), languageCode);
      return true;
    }
  }

  if (type === 'mathematical_expression' && message?.rich_message) {
    const ready = readyRichBlock(message, type);
    if (!ready) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: tr(localeOf(languageCode), 'The rich message does not contain a ready mathematical-expression block.'),
      });
      return true;
    }
    await finishAdd(userId, session, message, ready, languageCode);
    return true;
  }

  if (type === 'anchor') {
    if (step === 'content') {
      const display = String(message?.text || '').split(/\s+/).filter(Boolean).join(' ').trim().slice(0, 64);
      if (!display) {
        await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send the anchor name.') });
        return true;
      }
      const targets = (session.blocks || []).filter((block) => block?.type !== 'anchor');
      if (!targets.length) {
        await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'There is no target block.') });
        return true;
      }
      await clearInputMessages(session, message);
      await updateEditorSession(userId, {
        addStep: 'anchor_target',
        addPayload: { display_name: display },
      });
      const latest = await loadEditorSession(userId, { touch: false });
      await sendPrompt(
        userId,
        message.chat.id,
        t(localeOf(languageCode), 'anchor.choose_target', { name: display }),
        buildAnchorTargetKeyboard(latest.blocks, languageCode, 'r:at', 'r:addmenu'),
      );
      return true;
    }
    await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Choose the target using the buttons.') });
    return true;
  }

  if (QUOTE_TYPES.includes(type)) {
    if (step === 'quote_text') {
      if (typeof message?.text === 'string' && message.text) {
        await clearInputMessages(session, message);
        await updateEditorSession(userId, {
          addStep: 'quote_credit',
          addPayload: {
            quote_text: message.text,
            quote_html: messageHtmlText(message),
            quote_rich_text: messageRichText(message),
          },
        });
        await sendPrompt(
          userId,
          message.chat.id,
          tr(localeOf(languageCode), 'Send the author as text.'),
          fieldActionKeyboard('skip', languageCode),
        );
        return true;
      }
      if (message?.media_group_id) {
        return queueAlbumFlow(
          message,
          session,
          'add_quote',
          languageCode,
          { quote_type: type },
          'r:addmenu',
        );
      }
      const parsed = messageToBlocks(message);
      const [media, caption] = quoteMediaPayload(parsed);
      if (!media.length) {
        await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send text or supported media.') });
        return true;
      }
      const next = { media_children: media };
      if (caption) {
        next.quote_text = caption.data?.text || '';
        next.quote_html = caption.data?.html || '';
        next.quote_rich_text = caption.data?.rich_text ?? null;
      }
      await clearInputMessages(session, message);
      await updateEditorSession(userId, {
        addStep: caption ? 'quote_credit' : 'quote_media_text',
        addPayload: next,
      });
      await sendPrompt(
        userId,
        message.chat.id,
        caption
          ? tr(localeOf(languageCode), 'Media caption used as quote text.')
          : tr(localeOf(languageCode), 'Now send the quote text.'),
        fieldActionKeyboard('skip', languageCode),
      );
      return true;
    }
    if (step === 'quote_media_text') {
      if (!message?.text) {
        await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send the quote text.') });
        return true;
      }
      const next = {
        ...payload,
        quote_text: message.text,
        quote_html: messageHtmlText(message),
        quote_rich_text: messageRichText(message),
      };
      await clearInputMessages(session, message);
      await updateEditorSession(userId, { addStep: 'quote_credit', addPayload: next });
      await sendPrompt(
        userId,
        message.chat.id,
        tr(localeOf(languageCode), 'Send the author as text.'),
        fieldActionKeyboard('skip', languageCode),
      );
      return true;
    }
    if (step === 'quote_credit') {
      if (!message?.text) {
        await sendPrompt(
          userId,
          message.chat.id,
          tr(localeOf(languageCode), 'Send the author as text.'),
          fieldActionKeyboard('skip', languageCode),
        );
        return true;
      }
      const credit = message.text.trim().toLowerCase() === '/skip' ? null : messageHtmlText(message);
      await finishAdd(userId, session, message, makeBlock(type, { ...payload, credit_html: credit }), languageCode);
      return true;
    }
  }

  if (type === 'slideshow') return handleSlideshowMessage(message, session, languageCode, false);

  if (type === 'collage') return handleCollageAddMessage(message, session, languageCode);

  if (type === 'map') {
    if (!message?.location) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send a location from Telegram attachments.') });
      return true;
    }
    await finishAdd(userId, session, message, makeBlock('map', mapData(message.location.latitude, message.location.longitude)), languageCode);
    return true;
  }

  if (MEDIA_TYPES.has(type)) {
    const block = mediaBlock(message, type);
    if (!block) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Wrong media type; send the type you selected.') });
      return true;
    }
    await finishAdd(userId, session, message, block, languageCode);
    return true;
  }

  if (SIMPLE_TEXT_TYPES.has(type)) {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'This type requires text.') });
      return true;
    }
    const listKindValue = String(payload.list_kind || 'bullet');
    const block = buildTextBlock(message, type, { listKind: listKindValue });
    if (type === 'list' && !block.data.items.length) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'The list is empty.') });
      return true;
    }
    await finishAdd(userId, session, message, block, languageCode);
    return true;
  }

  return false;
}

async function handleDetailsAddMessage(message, session, languageCode) {
  const userId = message.from.id;
  const step = String(session.addStep || '');
  const payload = clone(session.addPayload || {});

  if (step === 'details_summary') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'The Details title must be text.') });
      return true;
    }
    await clearInputMessages(session, message);
    const next = String(session.pendingChildType || '') === 'details'
      ? {
          nested_details: true,
          parent_payload: clone(payload.parent_payload || payload),
          summary_html: messageHtmlText(message),
          children: [],
        }
      : {
          summary_html: messageHtmlText(message),
          children: [],
        };
    await updateEditorSession(userId, { addStep: 'details_content', addPayload: next });
    await sendPrompt(
      userId,
      message.chat.id,
      detailsBuilderText(next, languageCode),
      buildDetailsContentKeyboard(0, languageCode, Boolean(next.nested_details)),
    );
    return true;
  }

  if (step === 'details_child_buttons') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send the large-button format.') });
      return true;
    }
    const parsed = await parseLargeButtonInput(message.text, userId);
    if (parsed.error) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Invalid large-button format.') });
      return true;
    }
    await storeDetailsChild(
      userId,
      session,
      message,
      makeBlock('buttons', { buttons: parsed.buttons, align: 'center' }),
      languageCode,
    );
    return true;
  }

  if (step === 'details_child_quote_text') {
    const childType = String(session.pendingChildType || '');
    if (!QUOTE_TYPES.includes(childType)) return false;
    if (message?.text) {
      const next = {
        ...payload,
        child_quote_text: message.text,
        child_quote_html: messageHtmlText(message),
        child_quote_rich_text: messageRichText(message),
      };
      await clearInputMessages(session, message);
      await updateEditorSession(userId, { addStep: 'details_child_quote_credit', addPayload: next });
      await sendPrompt(
        userId,
        message.chat.id,
        tr(localeOf(languageCode), 'Send the author as text.'),
        fieldActionKeyboard('skip', languageCode),
      );
      return true;
    }
    if (message?.media_group_id) {
      return queueAlbumFlow(
        message,
        session,
        'add_details_quote',
        languageCode,
        { quote_type: childType },
        'r:details:add',
      );
    }
    const [media, caption] = quoteMediaPayload(messageToBlocks(message));
    if (!media.length) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send text or supported media.') });
      return true;
    }
    const next = { ...payload, child_media_children: media };
    if (caption) {
      next.child_quote_text = caption.data?.text || '';
      next.child_quote_html = caption.data?.html || '';
      next.child_quote_rich_text = caption.data?.rich_text ?? null;
    }
    await clearInputMessages(session, message);
    await updateEditorSession(userId, {
      addStep: caption ? 'details_child_quote_credit' : 'details_child_pullquote_text',
      addPayload: next,
    });
    await sendPrompt(
      userId,
      message.chat.id,
      caption
        ? tr(localeOf(languageCode), 'Send the author as text.')
        : tr(localeOf(languageCode), 'Send quote text.'),
      fieldActionKeyboard('skip', languageCode),
    );
    return true;
  }

  if (step === 'details_child_pullquote_text') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send quote text.') });
      return true;
    }
    const next = {
      ...payload,
      child_quote_text: message.text,
      child_quote_html: messageHtmlText(message),
      child_quote_rich_text: messageRichText(message),
    };
    await updateEditorSession(userId, { addStep: 'details_child_quote_credit', addPayload: next });
    await sendPrompt(
      userId,
      message.chat.id,
      tr(localeOf(languageCode), 'Send author.'),
      fieldActionKeyboard('skip', languageCode),
    );
    return true;
  }

  if (step === 'details_child_quote_credit') {
    if (!message?.text) {
      await sendPrompt(
        userId,
        message.chat.id,
        tr(localeOf(languageCode), 'Send author.'),
        fieldActionKeyboard('skip', languageCode),
      );
      return true;
    }
    const childType = String(session.pendingChildType || '');
    const credit = message.text.trim().toLowerCase() === '/skip' ? null : messageHtmlText(message);
    const child = makeBlock(childType, {
      quote_text: payload.child_quote_text || '',
      quote_html: payload.child_quote_html || '',
      quote_rich_text: payload.child_quote_rich_text ?? null,
      credit_html: credit,
      media_children: clone(payload.child_media_children || []),
    });
    await storeDetailsChild(userId, session, message, child, languageCode);
    return true;
  }

  if (step === 'details_child_content') {
    const type = String(session.pendingChildType || '');
    if (!DETAILS_CHILD_TYPES.includes(type)) return false;
    if (type === 'mathematical_expression' && message?.rich_message) {
      const ready = readyRichBlock(message, type);
      if (!ready) {
        await api.sendMessage({
          chat_id: message.chat.id,
          text: tr(localeOf(languageCode), 'The rich message does not contain a ready mathematical-expression block.'),
        });
        return true;
      }
      await storeDetailsChild(userId, session, message, ready, languageCode);
      return true;
    }
    if (type === 'slideshow') return handleSlideshowMessage(message, session, languageCode, true);
    if (type === 'collage') {
      if (message?.media_group_id) {
        const collected = await rememberMediaGroup(message, 'details-collage');
        if (!collected) return true;
        const children = mediaChildrenFromBlocks(collected.blocks);
        const nextPayload = clone(session.addPayload || {});
        nextPayload.collage_upload = {
          group_id: collected.groupId,
          token: collected.token,
        };
        await updateEditorSession(userId, { addPayload: nextPayload });
        await clearInputMessages(session, message);
        await sendPrompt(
          userId,
          message.chat.id,
          t(localeOf(languageCode), 'media.received', {
            count: children.length,
            type: t(localeOf(languageCode), 'block.collage'),
          }),
          collageConfirmationKeyboard(collected.token, languageCode, true),
        );
        return true;
      }
      const children = mediaChildren(message);
      if (!children.length) {
        await api.sendMessage({ chat_id: message.chat.id, text: t(localeOf(languageCode), 'media.send_collage') });
        return true;
      }
      await storeDetailsChild(userId, session, message, makeBlock('collage', { children, caption_html: null, credit_html: null }), languageCode);
      return true;
    }
    const child = buildChildFromMessage(message, type, {
      headingSize: payload.child_heading_size || 2,
      listKind: payload.child_list_kind || 'bullet',
    });
    if (!child) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Wrong content type for the selected inner block.') });
      return true;
    }
    await storeDetailsChild(userId, session, message, child, languageCode);
    return true;
  }

  if (step === 'details_content') {
    if (message?.media_group_id) {
      return queueAlbumFlow(
        message,
        session,
        'add_details_content',
        languageCode,
        {},
        'r:details:content',
      );
    }
    const incoming = messageToBlocks(message);
    if (!incoming.length) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), "This content isn't supported inside Details.") });
      return true;
    }
    const children = Array.isArray(payload.children) ? payload.children : [];
    for (const child of incoming) addBlock(children, child);
    if (payload.nested_details) {
      await clearInputMessages(session, message);
      const next = { ...payload, children };
      await updateEditorSession(userId, { addPayload: next });
      await sendPrompt(
        userId,
        message.chat.id,
        detailsBuilderText(next, languageCode),
        buildDetailsContentKeyboard(children.length, languageCode, true),
      );
      return true;
    }
    await finishAdd(
      userId,
      session,
      message,
      makeBlock('details', {
        summary_html: String(payload.summary_html || ''),
        children,
      }),
      languageCode,
    );
    return true;
  }

  return false;
}

async function handleNestedEditMessage(message, session, languageCode) {
  const detailsId = String(session.nestedDetailsId || '');
  const childId = String(session.nestedChildId || '');
  const action = String(session.nestedAction || '');
  if (!detailsId || !childId || !action) return false;

  const blocks = clone(session.blocks);
  const details = getBlockById(blocks, detailsId);
  const child = details ? findDetailsChild(details, childId) : null;
  if (!details || !child) {
    await resetEditorTransientState(message.from.id);
    await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'This block no longer exists.') });
    return true;
  }

  if (action === 'media_append' || action === 'slideshow_append') {
    return handleMediaAppendMessage(message, session, languageCode);
  }

  if (
    action === 'content'
    && message?.media_group_id
    && CONTAINER_TYPES.has(String(session.expectedType || child.type || ''))
  ) {
    return queueAlbumFlow(
      message,
      session,
      'edit_nested_container',
      languageCode,
      {
        details_id: detailsId,
        child_id: childId,
        expected_type: String(session.expectedType || child.type || ''),
      },
      'r:di:' + detailsId + ':' + childId,
    );
  }
  if (
    action === 'content'
    && message?.media_group_id
    && QUOTE_TYPES.includes(String(session.expectedType || child.type || ''))
  ) {
    return queueAlbumFlow(
      message,
      session,
      'edit_nested_quote',
      languageCode,
      {
        details_id: detailsId,
        child_id: childId,
        expected_type: String(session.expectedType || child.type || ''),
      },
      'r:di:' + detailsId + ':' + childId,
    );
  }

  let selected = child;
  if (action === 'add_footer') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send the footer text.') });
      return true;
    }
    const children = detailsChildren(details);
    const index = children.findIndex((item) => String(item.id) === childId);
    const footer = buildTextBlock(message, 'footer');
    children.splice(index + 1, 0, footer);
    normalizeBlocks(children);
    detachDetails(details);
    details.data.children = children;
    selected = footer;
  } else if (action === 'caption' || action === 'credit') {
    if (!message?.text) {
      await sendPrompt(
        message.from.id,
        message.chat.id,
        tr(localeOf(languageCode), 'Send text.'),
        fieldActionKeyboard('remove', languageCode),
      );
      return true;
    }
    const replacement = stripNative(child.data || {});
    const remove = ['/remove', '/skip'].includes(message.text.trim().toLowerCase());
    replacement[action === 'caption' ? 'caption_html' : 'credit_html'] = remove ? null : messageHtmlText(message);
    replacement[action + '_rich_text'] = remove ? null : messageRichText(message);
    replacement[action + '_text'] = remove ? null : plainRichText(messageRichText(message));
    selected = replaceDetailsChild(details, childId, makeBlock(String(child.type), replacement, child.position, 'generated', child.id)) || child;
  } else {
    const type = String(session.expectedType || child.type || '');
    let candidate = null;
    if (type === 'mathematical_expression' && message?.rich_message) {
      candidate = readyRichBlock(message, type);
    } else if (QUOTE_TYPES.includes(type)) {
      const replacement = quoteReplacementFromMessage(message, child.data || {});
      if (replacement) candidate = makeBlock(type, replacement);
    } else if (type === 'expandable_blockquote') {
      const children = messageToBlocks(message);
      if (children.length) candidate = makeBlock(type, {
        ...stripNative(child.data || {}),
        children,
      });
    } else if (type === 'collage' || type === 'slideshow') {
      const children = mediaChildren(message);
      if (children.length) candidate = makeBlock(type, { ...stripNative(child.data), children });
    } else if (type === 'map') {
      if (message?.location) candidate = makeBlock('map', {
        ...mapData(message.location.latitude, message.location.longitude),
        caption_html: child.data?.caption_html ?? null,
        credit_html: child.data?.credit_html ?? null,
      });
    } else if (type === 'anchor') {
      const replacement = stripNative(child.data || {});
      const temp = makeBlock('anchor', replacement);
      if (message?.text && setAnchorDisplayName(temp, message.text)) candidate = temp;
    } else if (SIMPLE_TEXT_TYPES.has(type) || ['paragraph', 'heading', 'preformatted', 'footer'].includes(type)) {
      if (message?.text) candidate = buildTextBlock(message, type, {
        headingSize: child.data?.size || 2,
        listKind: child.data?.kind || 'bullet',
      });
    } else if (MEDIA_TYPES.has(type)) {
      const replacement = mediaBlock(message, type);
      if (replacement) {
        replacement.data.caption_html = child.data?.caption_html ?? replacement.data.caption_html ?? null;
        replacement.data.credit_html = child.data?.credit_html ?? null;
        candidate = replacement;
      }
    }
    if (!candidate) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Wrong content type. Send the same required block type.') });
      return true;
    }
    selected = replaceDetailsChild(details, childId, candidate) || child;
  }

  const saved = await saveMutatedBlocks(message.from.id, session, blocks, {
    state: 'managing',
    nestedDetailsId: null,
    nestedChildId: null,
    nestedAction: null,
    expectedType: null,
    editField: null,
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  if (!saved.ok) {
    await api.sendMessage({ chat_id: message.chat.id, text: limitText(saved.limit, languageCode) });
    return true;
  }
  await clearInputMessages(session, message);
  const latestDetails = getBlockById(saved.updated.blocks, detailsId);
  const latestChild = findDetailsChild(latestDetails, selected.id) || detailsChildren(latestDetails)[0];
  await editManagement(
    saved.updated,
    detailsInnerPage(latestDetails, latestChild, languageCode),
    buildDetailsInnerBlockKeyboard(latestDetails, latestChild, languageCode),
  );
  return true;
}

async function handleEditMessage(message, session, languageCode) {
  if (session.nestedDetailsId) return handleNestedEditMessage(message, session, languageCode);

  const block = getBlockById(session.blocks, session.currentBlockId);
  const type = String(session.expectedType || '');
  if (!block || block.type !== type) return false;

  if (['media_append', 'slideshow_append'].includes(String(session.editField || ''))) {
    return handleMediaAppendMessage(message, session, languageCode);
  }

  if (type === 'buttons' && session.editField === 'large_button_entry') {
    const parsed = await parseLargeButtonInput(message?.text, message.from.id);
    if (!parsed.buttons) {
      await replyLargeButtonInputError(message, parsed.error, languageCode);
      return true;
    }
    const current = Array.isArray(block.data?.buttons) ? block.data.buttons : [];
    const replacement = stripNative(block.data || {});
    replacement.buttons = parsed.buttons.map((button, index) => ({
      ...button,
      ...(!button.style && current[index]?.style ? { style: current[index].style } : {}),
    }));
    return replaceTopBlock(message.from.id, session, message, block, replacement, languageCode);
  }
  if (type === 'expandable_blockquote') {
    const incoming = messageToBlocks(message);
    if (!incoming.length) {
      await api.sendMessage({ chat_id: message.chat.id, text: promptForEdit(type, languageCode) });
      return true;
    }
    const replacement = stripNative(block.data || {});
    replacement.children = incoming;
    return replaceTopBlock(message.from.id, session, message, block, replacement, languageCode);
  }

  if (session.editField === 'summary' && type === 'details') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'The Details title must be text.') });
      return true;
    }
    const blocks = clone(session.blocks);
    const details = getBlockById(blocks, block.id);
    detachDetails(details);
    details.data.summary_html = messageHtmlText(message);
    details.data.summary_rich_text = messageRichText(message);
    details.data.summary_text = plainRichText(messageRichText(message));
    const saved = await saveMutatedBlocks(message.from.id, session, blocks, {
      state: 'managing',
      currentBlockId: null,
      expectedType: null,
      editField: null,
      addPromptChatId: null,
      addPromptMessageId: null,
    });
    if (!saved.ok) {
      await api.sendMessage({ chat_id: message.chat.id, text: limitText(saved.limit, languageCode) });
      return true;
    }
    await clearInputMessages(session, message);
    const current = getBlockById(saved.updated.blocks, block.id);
    await editManagement(saved.updated, blockPage(current, saved.updated.blocks, languageCode), buildBlockEditorKeyboard(current, saved.updated.blocks, languageCode));
    return true;
  }

  if (session.editField === 'table_caption' && type === 'table') {
    if (!message?.text) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Send a caption or /empty.') });
      return true;
    }
    const blocks = clone(session.blocks);
    const current = getBlockById(blocks, block.id);
    const table = editableTableData(current);
    if (!table) return false;
    if (message.text.trim().toLowerCase() === '/empty') {
      table.caption_rich_text = null;
      table.caption_html = null;
      table.caption_text = null;
    } else {
      table.caption_rich_text = messageRichText(message);
      table.caption_html = messageHtmlText(message);
      table.caption_text = message.text;
    }
    replaceBlockData(blocks, block.id, tableDataForStorage(current, table));
    const saved = await saveMutatedBlocks(message.from.id, session, blocks, {
      state: 'managing',
      currentBlockId: null,
      expectedType: null,
      editField: null,
      addPromptChatId: null,
      addPromptMessageId: null,
    });
    if (!saved.ok) {
      await api.sendMessage({ chat_id: message.chat.id, text: limitText(saved.limit, languageCode) });
      return true;
    }
    await clearInputMessages(session, message);
    const updated = getBlockById(saved.updated.blocks, block.id);
    await editManagementRich(
      saved.updated,
      tableDisplayRichMessage(updated, languageCode, message.from.id),
    );
    return true;
  }

  if (session.editField === 'caption' || session.editField === 'credit') {
    if (!message?.text) {
      await sendPrompt(
        message.from.id,
        message.chat.id,
        tr(localeOf(languageCode), 'Send text.'),
        fieldActionKeyboard('remove', languageCode),
      );
      return true;
    }
    const replacement = stripNative(block.data || {});
    const remove = message.text.trim().toLowerCase() === '/remove';
    replacement[session.editField === 'caption' ? 'caption_html' : 'credit_html'] = remove ? null : messageHtmlText(message);
    replacement[session.editField + '_rich_text'] = remove ? null : messageRichText(message);
    replacement[session.editField + '_text'] = remove ? null : plainRichText(messageRichText(message));
    return replaceTopBlock(message.from.id, session, message, block, replacement, languageCode);
  }

  if (message?.media_group_id && type === 'details') {
    return queueAlbumFlow(
      message,
      session,
      'edit_details_content',
      languageCode,
      { block_id: String(block.id) },
      'r:b:' + block.id,
    );
  }
  if (message?.media_group_id && CONTAINER_TYPES.has(type)) {
    return queueAlbumFlow(
      message,
      session,
      'edit_container',
      languageCode,
      { block_id: String(block.id), expected_type: type },
      'r:b:' + block.id,
    );
  }
  if (message?.media_group_id && QUOTE_TYPES.includes(type)) {
    return queueAlbumFlow(
      message,
      session,
      'edit_quote',
      languageCode,
      { block_id: String(block.id), expected_type: type },
      'r:b:' + block.id,
    );
  }

  if (type === 'details') {
    let incoming = messageToBlocks(message);
    if (incoming.length === 1 && incoming[0].type === 'details') {
      incoming = clone(incoming[0].data?.children || []);
    }
    if (!incoming.length) {
      await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), "This content isn't supported inside Details.") });
      return true;
    }
    const replacement = stripNative(block.data || {});
    replacement.children = incoming;
    return replaceTopBlock(message.from.id, session, message, block, replacement, languageCode);
  }

  let replacement = null;
  if (type === 'mathematical_expression' && message?.rich_message) {
    const ready = readyRichBlock(message, type);
    if (ready) replacement = ready.data;
  } else if (QUOTE_TYPES.includes(type)) {
    replacement = quoteReplacementFromMessage(message, block.data || {});
  } else if (CONTAINER_TYPES.has(type)) {
    const children = mediaChildren(message);
    if (children.length) replacement = { ...stripNative(block.data || {}), children };
  } else if (type === 'map') {
    if (message?.location) {
      replacement = {
        ...mapData(message.location.latitude, message.location.longitude),
        caption_html: block.data?.caption_html ?? null,
        credit_html: block.data?.credit_html ?? null,
      };
    }
  } else if (type === 'anchor') {
    const temp = makeBlock('anchor', stripNative(block.data || {}));
    if (message?.text && setAnchorDisplayName(temp, message.text)) replacement = temp.data;
  } else if (SIMPLE_TEXT_TYPES.has(type)) {
    if (message?.text) replacement = buildTextBlock(message, type, { listKind: block.data?.kind || 'bullet' }).data;
  } else if (MEDIA_TYPES.has(type)) {
    const parsed = replacementData(message, type);
    if (parsed) {
      replacement = {
        ...parsed,
        caption_html: block.data?.caption_html ?? parsed.caption_html ?? null,
        credit_html: block.data?.credit_html ?? null,
      };
    }
  }
  if (!replacement) {
    await api.sendMessage({ chat_id: message.chat.id, text: tr(localeOf(languageCode), 'Wrong content type. Send the same required block type.') });
    return true;
  }
  return replaceTopBlock(message.from.id, session, message, block, stripNative(replacement), languageCode);
}

export async function handleExtraBlockMessage(message, session) {
  if (message?.from && !message.from.language_code) {
    message.from.language_code = await resolveUserLanguage(message.from);
  }
  if (!message?.from?.id || !session) return false;
  const languageCode = code(message);
  if (session.state === 'adding_block') {
    const type = String(session.pendingAddType || '');
    if (!['paragraph', 'heading', 'preformatted', 'footer', 'divider'].includes(type)) {
      return handleAddMessage(message, session, languageCode);
    }
  }
  if (session.state === 'editing_block') {
    const type = String(session.expectedType || '');
    if (
      session.nestedDetailsId
      || session.editField
      || !['text', 'paragraph', 'heading', 'preformatted', 'footer'].includes(type)
    ) {
      return handleEditMessage(message, session, languageCode);
    }
  }
  return false;
}
