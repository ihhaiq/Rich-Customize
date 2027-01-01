import { api } from 'sdk';
import {
  FIRST_BLOCK_TYPES,
  addBlock,
  blockLabel,
  deleteBlock,
  duplicateBlock,
  getBlockById,
  makeBlock,
  moveBlock,
  replaceBlockData,
  richMessageDirection,
  setRichMessageDirection,
  tableRows,
  textData,
  validateEditorLimits,
} from 'lib/editor-blocks';
import {
  blockEditorRichMessage,
  blockPage,
  buildAddBlockKeyboard,
  buildAnchorTargetKeyboard,
  buildBlockEditorKeyboard,
  buildBlockPositionKeyboard,
  buildDeleteConfirmationKeyboard,
  buildEditorKeyboard,
  buildEditorToolsKeyboard,
  buildErrorRecoveryKeyboard,
  buildHeadingLevelKeyboard,
  buildLinkedAnchorDeleteKeyboard,
  linkedAnchorDeleteText,
  anchorTargetPrompt,
  editorCopy,
  editorDashboardRichMessage,
  editorMainText,
} from 'lib/editor-block-ui';
import {
  acquireEditorMutationLock,
  loadEditorSession,
  redoEditorState,
  rememberEditorState,
  releaseEditorMutationLock,
  resetEditorTransientState,
  setEditorState,
  undoEditorState,
  updateEditorSession,
} from 'lib/editor-session';
import { buildInputRichMessage, buildSingleBlockRichMessage } from 'lib/editor-renderer';
import {
  alignLinkedAnchors,
  anchorDisplayName,
  linkedAnchors,
  retargetLinkedAnchors,
  setAnchorTarget,
} from 'lib/editor-anchors';
import {
  findUserButtonMarkers,
  messageHtmlText,
  messageRichText,
  messageWithoutPartialInlineButtonEntities,
  plainRichText,
  resolveUserButtonMarker,
  richTextToHtml,
} from 'lib/rich-text';
import { recordOperation } from 'lib/usage-stats';
import { clearPublishPanel } from 'lib/publish';
import {
  buildMessageButtonsKeyboard,
  prepareMessageButtons,
} from 'lib/page-buttons';
import {
  handleExtraBlockCallback,
  handleExtraBlockMessage,
  isExtraBlockCallback,
} from 'lib/editor-extra-blocks';
import { resolveLanguage, resolveUserLanguage, t, tr, withSupportContact } from 'lib/i18n';
import { logError } from 'lib/error-log';
import { getBrandingSettings, shouldIncludeBranding } from 'lib/branding';
import { isPremiumEmojiEnabled } from 'lib/editor-premium-emoji';
import { openEditor } from 'lib/editor-home';
import { isEditorLimitFailure, userOperationalError } from 'lib/operational-errors';
import { requestEditorLimitConfirmation } from 'lib/editor-limit-confirmation';
import { handleEditorCoreMessage } from 'lib/editor-core';

function languageCode(source) {
  return source?.from?.language_code || 'en';
}

function publicUsername(value) {
  const username = String(value || '').replace(/^@/, '');
  return /^[A-Za-z0-9_]{5,32}$/.test(username) ? username : null;
}

function footerInputFromRichMessage(message) {
  const blocks = message?.rich_message?.blocks;
  if (!Array.isArray(blocks) || !blocks.length) return null;

  const parts = [];
  const collect = (items) => {
    for (const raw of items) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const rich = raw.text;
      const plain = plainRichText(rich);
      if (plain) {
        parts.push({ plain, html: richTextToHtml(rich) });
      }
      if (Array.isArray(raw.blocks)) collect(raw.blocks);
    }
  };
  collect(blocks);

  if (!parts.length) return null;
  return {
    text: parts.map((part) => part.plain).join('\n'),
    html: parts.map((part) => part.html).join('\n'),
  };
}

function prompts(code) {
  const locale = resolveLanguage(code);
  return {
    locale,
    expired: t(locale, 'expired'),
    textRequired: tr(locale, 'This block type requires text.'),
    addEnded: tr(locale, 'The add flow has ended. Return to the editor and try again.'),
    paragraphAdd: t(locale, 'details.send_paragraph'),
    paragraphEdit: tr(locale, 'Send the new paragraph text.'),
    footerAdd: t(locale, 'details.send_footer'),
    footerEdit: tr(locale, 'Send the new footer text.'),
    codeAdd: t(locale, 'code.add_prompt'),
    codeEdit: t(locale, 'code.edit_prompt'),
    headingSelected: (level) => t(locale, 'details.heading_selected', { level }),
    headingEditSelected: (level) => tr(locale, 'H{level} selected. Send the new heading text now.', { level }),
    invalidHeading: t(locale, 'details.invalid_heading'),
    missingBlock: t(locale, 'missing_block'),
    invalidContent: tr(locale, 'Wrong content type. Send the same type of content requested.'),
    dividerAdded: tr(locale, 'Divider added.'),
    deleted: tr(locale, 'Deleted.'),
    moved: tr(locale, 'Position changed'),
    edge: t(locale, 'editor.current_position'),
    deleteQuestion: tr(locale, 'Delete this block?'),
    previewGenerating: t(locale, 'preview_generating'),
    previewFailed: t(locale, 'preview_failed'),
    previewSingleFailed: tr(locale, 'This block preview failed.'),
    previewNotice: (label) => tr(locale, 'Preview: {label}', { label }),
    blockLimit: (limit) => t(locale, 'limits.blocks', { limit }),
    charLimit: (limit) => t(locale, 'limits.characters', { limit }),
  };
}

async function answerExpired(query) {
  if (query?.message?.chat?.id && query?.message?.message_id) {
    try {
      await api.editMessageReplyMarkup({
        chat_id: query.message.chat.id,
        message_id: query.message.message_id,
        reply_markup: { inline_keyboard: [] },
      });
    } catch {}
  }
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: prompts(languageCode(query)).expired,
    show_alert: true,
  });
}

async function editMessage(chatId, messageId, content, replyMarkup, parseMode = null) {
  try {
    const rich = content && typeof content === 'object' && Array.isArray(content.blocks);
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      ...(rich ? { rich_message: content } : { text: content }),
      ...(parseMode ? { parse_mode: parseMode } : {}),
      reply_markup: replyMarkup,
    });
  } catch (error) {
    const reason = String(error?.description || error?.message || error).toLowerCase();
    if (!reason.includes('message is not modified')) throw error;
  }
}

function isMissingMessageTarget(error) {
  const reason = String(error?.description || error?.message || error).toLowerCase();
  return reason.includes('message to edit not found')
    || reason.includes('message_id_invalid');
}

async function replaceMissingManagementMessage(userId, session, fallbackChatId, richMessage, replyMarkup) {
  const chatId = session?.managementChatId || session?.chatId || fallbackChatId;
  if (!chatId) return false;
  const sent = await api.sendRichMessage({
    chat_id: chatId,
    rich_message: richMessage,
    reply_markup: replyMarkup,
  });
  await updateEditorSession(userId, {
    managementChatId: sent.chat?.id || chatId,
    managementMessageId: sent.message_id,
  });
  return true;
}

async function editManagement(session, text, replyMarkup) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId || !messageId) return false;
  await editMessage(chatId, messageId, text, replyMarkup);
  return true;
}

async function sendPrompt(userId, chatId, text, replyMarkup = undefined) {
  const sent = await api.sendMessage({
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  await updateEditorSession(userId, {
    addPromptChatId: sent.chat?.id || chatId,
    addPromptMessageId: sent.message_id,
  });
  return sent;
}

async function deleteQuietly(chatId, messageId) {
  if (!chatId || !messageId) return;
  try {
    await api.deleteMessage({ chat_id: chatId, message_id: messageId });
  } catch {}
}

async function clearInputMessages(session, triggerMessage) {
  const seen = new Set();
  const targets = [
    [triggerMessage?.chat?.id, triggerMessage?.message_id],
    [session?.addPromptChatId, session?.addPromptMessageId],
  ];
  for (const [chatId, messageId] of targets) {
    const key = String(chatId) + ':' + String(messageId);
    if (!chatId || !messageId || seen.has(key)) continue;
    seen.add(key);
    await deleteQuietly(chatId, messageId);
  }
}

function limitText(result, code) {
  const locale = resolveLanguage(code);
  if (result.code === 'table_columns') return t(locale, 'limits.table_columns', { limit: result.limit });

  if (result.code === 'nesting_depth') return locale === 'ar'
    ? 'وصلت للحد الأقصى لمستويات التداخل في باقتك: ' + result.limit
    : 'Maximum nesting levels for your plan: ' + result.limit;
  if (result.code === 'media_attachments') return locale === 'ar'
    ? 'وصلت للحد الأقصى لمرفقات الوسائط بالرسالة: ' + result.limit
    : 'Maximum media attachments per message: ' + result.limit;
  if (result.code === 'table_rows') return t(locale, 'limits.table_rows', { limit: result.limit });
  const copy = prompts(code);
  return result.code === 'blocks'
    ? copy.blockLimit(result.limit)
    : copy.charLimit(result.limit);
}


function randomRequestId() {
  return Math.floor(Math.random() * 2147483647) + 1;
}

async function askForButtonUser(userId, chatId, pending, code) {
  let requestId = randomRequestId();
  let chatRequestId = randomRequestId();
  while (chatRequestId === requestId) chatRequestId = randomRequestId();

  const marker = pending.markers[pending.index];
  const title = String(marker?.title || 'Button');
  const updated = {
    ...pending,
    userRequestId: requestId,
    chatRequestId,
  };
  await updateEditorSession(userId, { pendingUserState: updated });

  const locale = resolveLanguage(code);
  const userLabel = '👤 ' + tr(locale, 'Link or @username') + ' · ' + title;
  const channelLabel = '📢 ' + t(locale, 'select_chat') + ' · ' + title;
  const choose = t(locale, 'common.choose_action') + '\n' + title;

  await api.sendMessage({
    chat_id: chatId,
    text: choose,
    reply_markup: {
      keyboard: [
        [{
          text: userLabel,
          request_users: {
            request_id: requestId,
            max_quantity: 1,
            request_name: true,
            request_username: true,
            request_photo: true,
          },
        }],
        [{
          text: channelLabel,
          request_chat: {
            request_id: chatRequestId,
            chat_is_channel: true,
            chat_has_username: true,
            request_title: true,
            request_username: true,
            request_photo: true,
          },
        }],
      ],
      resize_keyboard: true,
      one_time_keyboard: true,
      selective: true,
    },
  });
}

async function deferTextForUserButtons(message, session, resume, code) {
  if (session?.resumingUserButtons) return false;
  const markers = findUserButtonMarkers(message?.text);
  if (!markers.length) return false;

  const pending = {
    resume,
    message: JSON.parse(JSON.stringify(message)),
    markers,
    index: 0,
    resolutions: [],
    userRequestId: null,
    chatRequestId: null,
  };
  await updateEditorSession(message.from.id, {
    state: 'selecting_button_user',
    pendingUserState: pending,
  });
  await askForButtonUser(message.from.id, message.chat.id, pending, code);
  return true;
}

async function completeButtonTarget(message, session, targetId, username, code) {
  const pending = session?.pendingUserState;
  if (
    !pending
    || !Array.isArray(pending.markers)
    || !pending.markers.length
    || !pending.message
    || !Number.isInteger(Number(pending.index))
  ) {
    await resetEditorTransientState(message.from.id);
    await api.sendMessage({ chat_id: message.chat.id, text: prompts(code).expired });
    return true;
  }

  const index = Number(pending.index);
  if (index < 0 || index >= pending.markers.length || !pending.markers[index]) {
    await resetEditorTransientState(message.from.id);
    await api.sendMessage({
      chat_id: message.chat.id,
      text: t(resolveLanguage(code), 'invalid'),
    });
    return true;
  }

  const safeUsername = publicUsername(username);
  if (!safeUsername) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: resolveLanguage(code) === 'ar'
        ? 'زر الحساب يحتاج اسم مستخدم عام (@username). اختار حساباً عنده اسم مستخدم.'
        : tr(resolveLanguage(code), 'A user button requires a public @username. Select an account with one.'),
    });
    await askForButtonUser(message.from.id, message.chat.id, pending, code);
    return true;
  }

  const marker = pending.markers[index];
  const resolutions = Array.isArray(pending.resolutions)
    ? [...pending.resolutions]
    : [];
  resolutions.push({
    marker: String(marker.marker || ''),
    userId: Number(targetId),
    username: safeUsername,
  });

  const nextIndex = index + 1;
  if (nextIndex < pending.markers.length) {
    const next = {
      ...pending,
      index: nextIndex,
      resolutions,
    };
    await updateEditorSession(message.from.id, { pendingUserState: next });
    await askForButtonUser(message.from.id, message.chat.id, next, code);
    return true;
  }

  await api.sendMessage({
    chat_id: message.chat.id,
    text: t(resolveLanguage(code), 'ux.buttons.added'),
    reply_markup: { remove_keyboard: true },
  });

  const resumeState = pending.resume === 'adding_block' ? 'adding_block' : 'editing_block';
  await updateEditorSession(message.from.id, {
    state: resumeState,
    pendingUserState: null,
    resumingUserButtons: 1,
  });

  const original = JSON.parse(JSON.stringify(pending.message));
  if (resumeState === 'adding_block' && session.pendingAddType === 'buttons') {
    for (const resolution of resolutions) {
      original.text = resolveUserButtonMarker(
        original.text,
        String(resolution.marker || ''),
        Number(resolution.userId),
        resolution.username,
      );
    }
  }
  await handleEditorBlockMessage(original);

  const resumed = await loadEditorSession(message.from.id, { touch: false });
  if (resumed) {
    let blocks = JSON.parse(JSON.stringify(resumed.blocks || []));
    for (const resolution of resolutions) {
      blocks = resolveUserButtonMarker(
        blocks,
        String(resolution.marker || ''),
        Number(resolution.userId),
        resolution.username,
      );
    }
    await updateEditorSession(message.from.id, {
      blocks,
      resumingUserButtons: 0,
      pendingUserState: null,
    });
  }
  return true;
}

async function handleButtonTargetSelection(message, session, code) {
  const pending = session?.pendingUserState;
  if (!pending || !Array.isArray(pending.markers)) {
    await resetEditorTransientState(message.from.id);
    return true;
  }

  const sharedUsers = message?.users_shared;
  if (sharedUsers) {
    if (
      Number(sharedUsers.request_id) !== Number(pending.userRequestId)
      || !Array.isArray(sharedUsers.users)
      || !sharedUsers.users.length
    ) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: t(resolveLanguage(code), 'invalid'),
      });
      return true;
    }
    const selected = sharedUsers.users[0];
    const userId = Number(selected.user_id);
    let username = publicUsername(selected.username);
    if (!username) {
      try {
        const known = await api.getChat({ chat_id: userId });
        username = publicUsername(known?.username);
      } catch {
        username = null;
      }
    }
    return completeButtonTarget(message, session, userId, username, code);
  }

  const sharedChat = message?.chat_shared;
  if (sharedChat) {
    if (
      Number(sharedChat.request_id) !== Number(pending.chatRequestId)
      || !sharedChat.username
    ) {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: t(resolveLanguage(code), 'invalid'),
      });
      return true;
    }
    return completeButtonTarget(
      message,
      session,
      Number(sharedChat.chat_id),
      publicUsername(sharedChat.username),
      code,
    );
  }

  await askForButtonUser(message.from.id, message.chat.id, pending, code);
  return true;
}

async function repostManagement(userId, oldSession, code, notice = null) {
  const latest = await loadEditorSession(userId, { touch: false });
  if (!latest) return null;
  const chatId = oldSession?.managementChatId || oldSession?.chatId;
  if (!chatId) return null;

  const sent = await api.sendRichMessage({
    chat_id: chatId,
    rich_message: editorDashboardRichMessage(latest, code, notice),
    reply_markup: buildEditorKeyboard(latest, code),
  });
  await updateEditorSession(userId, {
    managementChatId: sent.chat?.id || chatId,
    managementMessageId: sent.message_id,
  });
  if (oldSession?.managementMessageId && oldSession.managementMessageId !== sent.message_id) {
    await deleteQuietly(oldSession.managementChatId || chatId, oldSession.managementMessageId);
  }
  return sent;
}

async function recoverEmptyResultPreview(query, session, code) {
  await resetEditorTransientState(query.from.id);
  const sent = await repostManagement(
    query.from.id,
    session,
    code,
    editorCopy(code).emptyRecovery,
  );
  if (!sent) throw new Error('EDITOR_RECOVERY_PANEL_UNAVAILABLE');
  try {
    await recordOperation('preview', false);
  } catch (error) {
    console.error('Empty result preview recovery metric failed', error);
    await logError('editor.preview.recovery_metrics', error, {
      userId: query?.from?.id,
      chatId: query?.message?.chat?.id,
      callbackData: query?.data,
    });
  }
}

async function finishAdd(userId, session, triggerMessage, block, code) {
  const blocks = JSON.parse(JSON.stringify(session.blocks || []));
  addBlock(blocks, block);
  alignLinkedAnchors(blocks);
  const limit = validateEditorLimits(blocks, session.userId);
  if (!limit.ok) {
    const requested = await requestEditorLimitConfirmation({
      userId: session.userId,
      session,
      candidateBlocks: blocks,
      limit,
      languageCode: code,
      action: 'commit',
      changes: { currentBlockId: null },
      inputMessage: triggerMessage,
    });
    if (requested) return true;
    await api.sendMessage({
      chat_id: triggerMessage.chat.id,
      text: limitText(limit, code),
    });
    return false;
  }

  await rememberEditorState(userId, session);
  await updateEditorSession(userId, {
    blocks,
    state: 'managing',
    currentBlockId: null,
    pendingAddType: null,
    addStep: null,
    addPayload: {},
    expectedType: null,
    editField: null,
    headingSize: null,
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  await clearInputMessages(session, triggerMessage);
  await repostManagement(userId, session, code, editorCopy(code).added);
  return true;
}

const VISUAL_PEEK_TYPES = new Set(['photo', 'video', 'animation']);
const MEDIA_PEEK_TYPES = new Set(['photo', 'video', 'animation', 'audio', 'voice', 'document']);

function decodePeekHtml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, raw) => String.fromCodePoint(Number.parseInt(raw, 10)))
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function compactText(value, limit = 180) {
  const raw = typeof value === 'string' ? value : plainRichText(value);
  const plain = decodePeekHtml(raw).replace(/\s+/g, ' ').trim();
  if (plain.length <= limit) return plain;
  return plain.slice(0, Math.max(1, limit - 1)).trimEnd() + '…';
}

function compactHtml(value, limit = 180) {
  return compactText(String(value || '').replace(/<[^>]+>/g, ' '), limit);
}

function peekMediaData(block) {
  const data = block?.data && typeof block.data === 'object' ? block.data : {};
  if (data.file && typeof data.file === 'object' && !Array.isArray(data.file)) return data.file;
  const native = data.native_data && typeof data.native_data === 'object' ? data.native_data : {};
  const type = String(block?.type || '');
  const field = type === 'voice' ? 'voice_note' : type;
  const value = native[field];
  if (Array.isArray(value) && value.length) {
    const item = value.at(-1);
    return item && typeof item === 'object' ? item : {};
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function peekFileId(block) {
  return String(peekMediaData(block).file_id || '');
}

function mediaPeekTitle(block, code) {
  const data = block?.data && typeof block.data === 'object' ? block.data : {};
  const file = peekMediaData(block);
  const title = compactText(file.title, 100);
  const performer = compactText(file.performer, 70);
  const fileName = compactText(file.file_name, 140);
  if (title && performer) return compactText(performer + ' — ' + title);
  if (title) return title;
  if (fileName) return fileName;
  const caption = compactText(data.caption_text) || compactHtml(data.caption_html);
  return caption || blockLabel(block?.type, code);
}

function tablePeekText(block, code) {
  const data = block?.data && typeof block.data === 'object' ? block.data : {};
  const caption = compactText(data.caption_text)
    || compactHtml(data.caption_html)
    || compactText(data.caption_rich_text);
  if (caption) return caption;
  const rows = tableRows(block);
  if (!rows.length) return blockLabel('table', code);
  const cells = [];
  for (const raw of rows[0].slice(0, 4)) {
    const value = raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw.text
      : raw;
    const text = compactText(value, 40);
    if (text) cells.push(text);
  }
  return compactText(cells.join(' | ')) || blockLabel('table', code);
}

function compactPeek(block, code) {
  const type = String(block?.type || '');
  const data = block?.data && typeof block.data === 'object' ? block.data : {};
  if (type === 'divider') return editorCopy(code).divider;
  if (MEDIA_PEEK_TYPES.has(type)) return mediaPeekTitle(block, code);
  if (type === 'anchor') return compactText(anchorDisplayName(block)) || blockLabel(type, code);
  if (type === 'details') {
    return compactHtml(data.summary_html)
      || compactText(data.summary)
      || compactText(data.title)
      || blockLabel(type, code);
  }
  if (type === 'list') {
    const items = Array.isArray(data.items) ? data.items : [];
    const preview = [];
    for (const raw of items.slice(0, 3)) {
      const value = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw.text
        : raw;
      const text = compactText(value, 50);
      if (text) preview.push(text);
    }
    if (preview.length) return compactText(preview.join(' • '));
  }
  if (type === 'table') return tablePeekText(block, code);
  if (type === 'blockquote' || type === 'pullquote') {
    const quote = compactText(data.quote_text)
      || compactHtml(data.quote_html)
      || compactText(data.text);
    if (quote) return quote;
  }
  if (type === 'collage' || type === 'slideshow') {
    const children = Array.isArray(data.children) ? data.children : [];
    if (children.length) return blockLabel(type, code) + ' · ' + children.length;
  }
  if (type === 'map' && data.latitude != null && data.longitude != null) {
    return compactText(String(data.latitude) + ', ' + String(data.longitude));
  }
  for (const key of ['text', 'title', 'display_name', 'caption_text']) {
    const value = compactText(data[key]);
    if (value) return value;
  }
  for (const key of ['caption_html', 'html']) {
    const value = compactHtml(data[key]);
    if (value) return value;
  }
  return blockLabel(type, code);
}

async function clearPreviousVisualPeek(userId, session) {
  const messageId = Number(session?.blockPeekMessageId || 0);
  if (!messageId) return;
  try {
    await api.deleteMessage({ chat_id: Number(userId), message_id: messageId });
  } catch {}
  await updateEditorSession(userId, { blockPeekMessageId: null });
}

async function sendVisualPeek(userId, block) {
  const fileId = peekFileId(block);
  if (!fileId) return null;
  const type = String(block?.type || '');
  if (type === 'photo') {
    return api.sendPhoto({ chat_id: Number(userId), photo: fileId });
  }
  if (type === 'video') {
    return api.sendVideo({ chat_id: Number(userId), video: fileId });
  }
  if (type === 'animation') {
    return api.sendAnimation({ chat_id: Number(userId), animation: fileId });
  }
  return null;
}

export async function openEditorToolsPanel(
  chatId,
  userId,
  language,
  { includeManageButtons = false, newMessage = false } = {},
) {
  let session = await loadEditorSession(userId);
  if (session && Number(session.managementChatId || session.chatId) !== Number(chatId)) {
    await api.sendMessage({
      chat_id: chatId,
      text: tr(resolveLanguage(language),
        'The editor is active in another chat. Close that editor before opening additional tools here.'),
    });
    return false;
  }
  const hadSession = Boolean(session);
  if (!session) {
    await openEditor(chatId, language, userId);
    session = await loadEditorSession(userId);
  }
  if (!session) throw new Error('Editor session was not created for tools');

  const showManageButtons = includeManageButtons
    && Array.isArray(session.blocks)
    && session.blocks.length > 0;
  const addPayload = session.addPayload && typeof session.addPayload === 'object'
    && !Array.isArray(session.addPayload)
    ? { ...session.addPayload, toolsMenuManageButtons: showManageButtons }
    : { toolsMenuManageButtons: showManageButtons };
  const branding = await getBrandingSettings(userId);
  const premiumEmojiEnabled = await isPremiumEmojiEnabled();
  const text = editorCopy(language).toolsTextHtml;
  const replyMarkup = buildEditorToolsKeyboard(language, {
    ...branding,
    premiumEmojiEnabled,
    includeManageButtons: showManageButtons,
  });
  if (newMessage && hadSession) {
    const sent = await api.sendMessage({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
    const messageId = Number(sent?.message_id);
    if (!Number.isSafeInteger(messageId) || messageId <= 0) {
      throw new Error('Telegram did not return a message ID for the tools panel');
    }
    await updateEditorSession(userId, {
      blockScrollEnabled: 0,
      addPayload,
      managementChatId: Number(chatId),
      managementMessageId: messageId,
    });
    return true;
  }
  await updateEditorSession(userId, { blockScrollEnabled: 0, addPayload });
  await editMessage(
    session.managementChatId || chatId,
    session.managementMessageId,
    text,
    replyMarkup,
    'HTML',
  );
  return true;
}

async function showDashboard(query, session) {
  const code = languageCode(query);
  const callbackChatId = query.message.chat.id;
  const callbackMessageId = query.message.message_id;
  const managementChatId = session.managementChatId || session.chatId;
  const managementMessageId = session.managementMessageId;
  const isManagementCallback = (
    Number(managementChatId) === Number(callbackChatId)
    && Number(managementMessageId) === Number(callbackMessageId)
  );

  if (
    session.addPromptChatId
    && session.addPromptMessageId
    && !(
      Number(session.addPromptChatId) === Number(callbackChatId)
      && Number(session.addPromptMessageId) === Number(callbackMessageId)
      && isManagementCallback
    )
  ) {
    await deleteQuietly(session.addPromptChatId, session.addPromptMessageId);
  }

  const updated = await updateEditorSession(query.from.id, {
    state: 'managing',
    currentBlockId: null,
    pendingAddType: null,
    addStep: null,
    addPayload: {},
    expectedType: null,
    editField: null,
    headingSize: null,
    addPromptChatId: null,
    addPromptMessageId: null,
    blockScrollOffset: session.blockScrollOffset || 0,
    blockScrollEnabled: 1,
    currentButtonId: null,
    pendingButtonAction: null,
    pendingButtonText: null,
    pendingButtonType: null,
    pendingChildType: null,
    nestedDetailsId: null,
    nestedChildId: null,
    nestedAction: null,
  });
  const dashboard = editorDashboardRichMessage(updated, code);
  const keyboard = buildEditorKeyboard(updated, code);

  if (isManagementCallback) {
    await editMessage(callbackChatId, callbackMessageId, dashboard, keyboard);
  } else {
    if (managementChatId && managementMessageId) {
      try {
        await editMessage(managementChatId, managementMessageId, dashboard, keyboard);
      } catch (error) {
        if (!isMissingMessageTarget(error)) throw error;
        const sent = await api.sendRichMessage({
          chat_id: managementChatId,
          rich_message: dashboard,
          reply_markup: keyboard,
        });
        await updateEditorSession(query.from.id, {
          managementChatId: sent.chat?.id || managementChatId,
          managementMessageId: sent.message_id,
        });
      }
    } else {
      const sent = await api.sendRichMessage({
        chat_id: session.chatId,
        rich_message: dashboard,
        reply_markup: keyboard,
      });
      await updateEditorSession(query.from.id, {
        managementChatId: sent.chat?.id || session.chatId,
        managementMessageId: sent.message_id,
      });
    }
    await deleteQuietly(callbackChatId, callbackMessageId);
  }
  await clearPublishPanel(query.from.id);
  await api.answerCallbackQuery({ callback_query_id: query.id });
}

function isEmptyRichMessageError(error) {
  const reason = String(error?.description || error?.message || error);
  return reason.toUpperCase().includes('RICH_MESSAGE_EMPTY')
    || /rich message (?:must be non-empty|has no blocks)/i.test(reason);
}

function isLoginDomainError(error) {
  return /BOT_DOMAIN_INVALID/i.test(String(error?.description || error?.message || error));
}

function isLoginUrlButton(button) {
  return String(button?.type || '') === 'login_url'
    || Object.hasOwn(button || {}, 'login_url');
}

function withoutLoginUrlButtons(buttons) {
  return (Array.isArray(buttons) ? buttons : []).filter((button) => !isLoginUrlButton(button));
}

function withoutLoginUrlBlockButtons(blocks) {
  return (Array.isArray(blocks) ? blocks : []).map((block) => {
    if (!Array.isArray(block?.data?.buttons)) return block;
    const buttons = withoutLoginUrlButtons(block.data.buttons);
    if (!buttons.length) {
      return makeBlock('paragraph', {
        text: block.data.buttons
          .filter(isLoginUrlButton)
          .map((button) => String(button?.text || ''))
          .filter(Boolean)
          .join(' · ') || 'Login button',
      }, block.position, null, block.id);
    }
    return {
      ...block,
      data: {
        ...block.data,
        buttons,
      },
    };
  });
}

function friendlyRichError(error, code) {
  const reason = String(error?.description || error?.message || error);
  if (/no reusable (?:file_id|media)|wrong file identifier|file_id.*missing/i.test(reason)) {
    return userOperationalError(error, resolveLanguage(code));
  }
  if (reason.startsWith('EDITOR_LIMIT:')) {
    const parts = reason.split(':');
    if (parts.length === 4) {
      const result = {
        code: parts[1],
        actual: Number.parseInt(parts[2], 10),
        limit: Number.parseInt(parts[3], 10),
      };
      if (Number.isFinite(result.limit)) return limitText(result, code);
    }
  }
  if (reason.includes('BOT_DOMAIN_INVALID')) {
    return t(resolveLanguage(code), 'ux.errors.login_domain');
  }
  if (reason.includes('BUTTON_DATA_INVALID') || reason.includes('BUTTON_DATA')) {
    return t(resolveLanguage(code), 'ux.errors.button_data');
  }
  if (reason.includes('WRONG_HTTP_URL') || reason.includes('WEBPAGE_CURL_FAILED')) {
    return t(resolveLanguage(code), 'ux.errors.invalid_url');
  }
  if (reason.toLowerCase().includes('too long')) {
    return t(resolveLanguage(code), 'ux.errors.too_long');
  }
  return t(resolveLanguage(code), 'preview_failed');
}

async function editBlockManagementPanel(chatId, messageId, block, blocks, code, userId) {
  if (!chatId || !messageId) return false;
  const keyboard = buildBlockEditorKeyboard(block, blocks, code);
  try {
    await editMessage(
      chatId,
      messageId,
      blockEditorRichMessage(block, blocks, code, userId),
      keyboard,
    );
  } catch (error) {
    const reason = String(error?.description || error?.message || error);
    if (!/BOT_DOMAIN_INVALID/i.test(reason)) throw error;
    await editMessage(
      chatId,
      messageId,
      blockPage(block, blocks, code) + '\n\n' + friendlyRichError(error, code),
      keyboard,
    );
  }
  return true;
}

async function previewBlock(query, session, block) {
  const code = languageCode(query);
  const copy = prompts(code);
  await api.answerCallbackQuery({ callback_query_id: query.id, text: copy.previewGenerating });
  const includeBranding = await shouldIncludeBranding(query.from.id);

  const previewIds = (
    session?.blockPreviewMessageIds
    && typeof session.blockPreviewMessageIds === 'object'
    && !Array.isArray(session.blockPreviewMessageIds)
  )
    ? JSON.parse(JSON.stringify(session.blockPreviewMessageIds))
    : {};
  const oldIds = Array.isArray(previewIds[block.id])
    ? previewIds[block.id]
    : (previewIds[block.id] == null ? [] : [previewIds[block.id]]);
  for (const messageId of oldIds) {
    await deleteQuietly(query.from.id, Number(messageId));
  }

  try {
    let sent;
    try {
      sent = await api.sendRichMessage({
        chat_id: query.from.id,
        rich_message: buildSingleBlockRichMessage(block, {
          userId: session.userId,
          sourcePageId: session.currentPageId || null,
          includeBranding,
        }),
      });
    } catch (error) {
      if (!isEmptyRichMessageError(error)) throw error;
      const context = makeBlock('footer', {
        text: editorCopy(code).preview,
        parse_inline_buttons: false,
      }, 1);
      sent = await api.sendRichMessage({
        chat_id: query.from.id,
        rich_message: buildInputRichMessage(
          [{ ...block, position: 0 }, context],
          {
            userId: session.userId,
            sourcePageId: session.currentPageId || null,
            includeBranding,
          },
        ),
      });
    }

    const notice = await api.sendMessage({
      chat_id: query.from.id,
      text: copy.previewNotice(editorCopy(code)[block.type] || block.type),
    });
    previewIds[block.id] = [
      ...((sent?.message_id != null) ? [sent.message_id] : []),
      ...((notice?.message_id != null) ? [notice.message_id] : []),
    ];
    await updateEditorSession(query.from.id, {
      blockPreviewMessageIds: previewIds,
    });
    await recordOperation('preview', true);
  } catch (error) {
    if (!isEditorLimitFailure(error)) {
      console.error('Single block preview failed', error);
      await logError('editor.preview.block', error, {
        userId: query?.from?.id,
        chatId: query?.message?.chat?.id,
        callbackData: query?.data,
      });
    }
    await recordOperation('preview', false);
    await api.sendMessage({
      chat_id: query.from.id,
      text: withSupportContact(copy.previewSingleFailed + '\n' + friendlyRichError(error, code)),
    });
  }
}

async function previewResult(query, session) {
  const code = languageCode(query);
  const copy = prompts(code);
  await api.answerCallbackQuery({ callback_query_id: query.id, text: copy.previewGenerating });
  if (!Array.isArray(session.blocks) || session.blocks.length === 0) {
    await recoverEmptyResultPreview(query, session, code);
    return;
  }
  const includeBranding = await shouldIncludeBranding(query.from.id);
  let panelNotice = '✅ ' + t(resolveLanguage(code), 'preview_ready');

  try {
    const preparedButtons = await prepareMessageButtons(session.messageButtons || []);
    const replyMarkup = preparedButtons.length
      ? buildMessageButtonsKeyboard(preparedButtons, {
          buttonsPerRow: Number(session.buttonsPerRow || 1),
          sourcePageId: session.currentPageId || null,
        })
      : undefined;
    let sent;
    try {
      sent = await api.sendRichMessage({
        chat_id: query.from.id,
        rich_message: buildInputRichMessage(
          session.blocks || [],
          {
            userId: session.userId,
            sourcePageId: session.currentPageId || null,
            includeBranding,
          },
        ),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } catch (error) {
      if (isEmptyRichMessageError(error)) {
        await recoverEmptyResultPreview(query, session, code);
        return;
      }
      if (!isLoginDomainError(error)) throw error;

      const previewBlocks = withoutLoginUrlBlockButtons(session.blocks);
      const previewButtons = withoutLoginUrlButtons(preparedButtons);
      const hasLoginUrlButton = session.blocks.some((block) =>
        block?.data?.buttons?.some(isLoginUrlButton))
        || preparedButtons.some(isLoginUrlButton);
      if (!hasLoginUrlButton) throw error;

      const retryMarkup = previewButtons.length
        ? buildMessageButtonsKeyboard(previewButtons, {
            buttonsPerRow: Number(session.buttonsPerRow || 1),
            sourcePageId: session.currentPageId || null,
          })
        : undefined;
      sent = await api.sendRichMessage({
        chat_id: query.from.id,
        rich_message: buildInputRichMessage(
          previewBlocks,
          {
            userId: session.userId,
            sourcePageId: session.currentPageId || null,
            includeBranding,
          },
        ),
        ...(retryMarkup ? { reply_markup: retryMarkup } : {}),
      });
      panelNotice = '⚠️ ' + friendlyRichError(error, code);
    }
    if (sent?.message_id != null) {
      const oldIds = Array.isArray(session.previewMessageIds) ? session.previewMessageIds : [];
      for (const messageId of oldIds) {
        await deleteQuietly(query.from.id, Number(messageId));
      }
      await updateEditorSession(query.from.id, {
        previewMessageIds: [sent.message_id],
      });
    }
    await recordOperation('preview', true);
  } catch (error) {
    if (!isEditorLimitFailure(error)) {
      console.error('Rich result preview failed', error);
      await logError('editor.preview.result', error, {
        userId: query?.from?.id,
        chatId: query?.message?.chat?.id,
        callbackData: query?.data,
      });
    }
    await recordOperation('preview', false);
    const failure = friendlyRichError(error, code);
    panelNotice = '⚠️ ' + failure;
    await api.sendMessage({
      chat_id: query.from.id,
      text: copy.previewFailed + '\n' + failure,
      reply_markup: buildErrorRecoveryKeyboard(code),
    });
  }

  const latest = await loadEditorSession(query.from.id, { touch: false });
  if (
    latest
    && latest.state === 'managing'
    && latest.currentBlockId == null
    && Number(latest.blockScrollEnabled ?? 1) === 1
  ) {
    await repostManagement(query.from.id, session, code, panelNotice);
  }
}

export async function handleEditorBlockCallback(query) {
  if (query?.from && !query.from.language_code) {
    query.from.language_code = await resolveUserLanguage(query.from);
  }
  const data = String(query?.data || '');
  const relevant = isExtraBlockCallback(data)
    || data === 'r:details:forward:add'
    || data === 'r:details:forward:open'
    || data === 'r:addmenu'
    || data === 'r:back'
    || data === 'r:no'
    || data === 'r:tools'
    || data === 'r:result'
    || data === 'r:dir'
    || data === 'r:undo'
    || data === 'r:redo'
    || data.startsWith('r:limit:')
    || data.startsWith('r:add:')
    || data.startsWith('r:hs:')
    || data.startsWith('r:b:')
    || data.startsWith('r:e:')
    || data.startsWith('r:dup:')
    || data.startsWith('r:d:')
    || data.startsWith('r:dc:')
    || data.startsWith('r:adc:')
    || data.startsWith('r:adr:')
    || data.startsWith('r:am:')
    || data.startsWith('r:art:')
    || data.startsWith('r:m:')
    || data.startsWith('r:mt:')
    || data.startsWith('r:mu:')
    || data.startsWith('r:md:')
    || data.startsWith('r:peek:')
    || data.startsWith('r:pv:')
    || data.startsWith('r:blockscroll:');
  if (!relevant) return false;

  const session = await loadEditorSession(query.from?.id);
  if (!session) {
    if (data === 'r:back') return false;
    await answerExpired(query);
    return true;
  }
  const code = languageCode(query);
  const copy = editorCopy(code);
  const p = prompts(code);
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data === 'r:details:forward:add' || data === 'r:details:forward:open') {
    const pending = session.pendingUserState;
    if (
      pending?.kind !== 'details_forward_choice'
      || session.state !== 'adding_block'
      || session.pendingAddType !== 'details'
      || session.addStep !== 'details_content'
      || Number(session.addPromptChatId) !== Number(chatId)
      || Number(session.addPromptMessageId) !== Number(messageId)
      || Number(pending.sourceMessage?.from?.id) !== Number(query.from.id)
    ) {
      await answerExpired(query);
      return true;
    }

    if (data === 'r:details:forward:open') {
      if (!pending.sourceMessage?.rich_message) {
        await answerExpired(query);
        return true;
      }
      const handled = await handleEditorCoreMessage(pending.sourceMessage, {
        autoOpen: true,
        confirmReplace: true,
      });
      if (!handled) throw new Error('The forwarded rich post could not be opened in the editor.');
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }

    if (!pending.sourceMessage?.rich_message) {
      await answerExpired(query);
      return true;
    }
    await updateEditorSession(query.from.id, {
      pendingUserState: pending.previousPendingUserState ?? null,
    });
    const latest = await loadEditorSession(query.from.id, { touch: false });
    if (!latest || !await handleExtraBlockMessage(pending.sourceMessage, latest)) {
      throw new Error('The forwarded rich post could not be added to the Details block.');
    }
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (await handleExtraBlockCallback(query, session)) return true;

  if (data === 'r:back') {
    await showDashboard(query, session);
    return true;
  }

  if (data === 'r:dir') {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession || !Array.isArray(lockedSession.blocks) || !lockedSession.blocks.length) {
        await api.answerCallbackQuery({ callback_query_id: query.id });
        return true;
      }
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks));
      const current = richMessageDirection(blocks) === true;
      setRichMessageDirection(blocks, !current);
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, { blocks });
      await editMessage(
        chatId,
        messageId,
        editorDashboardRichMessage(updated, code),
        buildEditorKeyboard(updated, code),
      );
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: !current ? 'RTL' : 'LTR',
      });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data === 'r:undo' || data === 'r:redo') {
    const changed = data === 'r:undo'
      ? await undoEditorState(query.from.id)
      : await redoEditorState(query.from.id);
    if (!changed) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: data === 'r:undo'
          ? t(resolveLanguage(code), 'editor.undo_empty')
          : t(resolveLanguage(code), 'editor.redo_empty'),
        show_alert: true,
      });
      return true;
    }
    await editMessage(
      chatId,
      messageId,
      changed.blocks?.length ? editorDashboardRichMessage(changed, code) : copy.empty,
      buildEditorKeyboard(changed, code),
    );
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: data === 'r:undo'
        ? t(resolveLanguage(code), 'editor.undo_done')
        : t(resolveLanguage(code), 'editor.redo_done'),
    });
    return true;
  }

  if (data === 'r:no') {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: editorCopy(code).currentPositionNotice,
    });
    return true;
  }

  if (data === 'r:tools') {
    await openEditorToolsPanel(chatId, query.from.id, code, { includeManageButtons: true });
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data === 'r:addmenu') {
    await editMessage(chatId, messageId, copy.chooseNewBlock, buildAddBlockKeyboard(code));
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:blockscroll:')) {
    if (
      session.state !== 'managing'
      || Number(session.blockScrollEnabled ?? 1) !== 1
      || session.currentBlockId != null
      || Number(session.managementChatId) !== Number(chatId)
      || Number(session.managementMessageId) !== Number(messageId)
    ) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    const raw = Number.parseInt(data.split(':').at(-1), 10);
    const updated = await updateEditorSession(query.from.id, {
      blockScrollOffset: Number.isFinite(raw) ? Math.max(0, raw) : 0,
    });
    await editMessage(
      chatId,
      messageId,
      editorDashboardRichMessage(updated, code),
      buildEditorKeyboard(updated, code),
    );
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:add:')) {
    const type = data.slice('r:add:'.length);
    if (!FIRST_BLOCK_TYPES.includes(type)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: t(resolveLanguage(code), 'unsupported'),
        show_alert: true,
      });
      return true;
    }

    if (type === 'heading') {
      await api.sendMessage({
        chat_id: chatId,
        text: copy.chooseHeading,
        reply_markup: buildHeadingLevelKeyboard('add', code),
      });
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }

    if (type === 'divider') {
      const ok = await finishAdd(
        query.from.id,
        session,
        query.message,
        makeBlock('divider', { html: '<hr/>' }),
        code,
      );
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        ...(ok ? { text: p.dividerAdded } : {}),
      });
      return true;
    }

    const prompt = type === 'paragraph'
      ? p.paragraphAdd
      : type === 'preformatted'
        ? p.codeAdd
        : p.footerAdd;
    await setEditorState(query.from.id, 'adding_block', {
      pendingAddType: type,
      addStep: 'content',
      addPayload: {},
    });
    await sendPrompt(query.from.id, chatId, prompt);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:hs:')) {
    const parts = data.split(':');
    const action = parts[2];
    const level = Number.parseInt(parts[3], 10);
    if (!['add', 'edit'].includes(action) || !Number.isInteger(level) || level < 1 || level > 6) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.invalidHeading, show_alert: true });
      return true;
    }

    if (action === 'add') {
      await setEditorState(query.from.id, 'adding_block', {
        pendingAddType: 'heading',
        addStep: 'content',
        addPayload: { heading_size: level },
        headingSize: level,
      });
      await sendPrompt(query.from.id, chatId, p.headingSelected(level));
    } else {
      const blockId = parts[4];
      const block = getBlockById(session.blocks, blockId);
      if (!block || block.type !== 'heading') {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      await setEditorState(query.from.id, 'editing_block', {
        currentBlockId: blockId,
        expectedType: 'heading',
        editField: null,
        headingSize: level,
      });
      await sendPrompt(query.from.id, chatId, p.headingEditSelected(level));
    }
    await deleteQuietly(chatId, messageId);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:b:')) {
    const id = data.slice('r:b:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      await editMessage(
        chatId,
        messageId,
        editorMainText(code),
        buildEditorKeyboard(session, code),
      );
      return true;
    }
    await updateEditorSession(query.from.id, {
      currentBlockId: id,
    });
    await editBlockManagementPanel(chatId, messageId, block, session.blocks, code, session.userId);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:e:')) {
    const id = data.slice('r:e:'.length);
    const block = getBlockById(session.blocks, id);
    if (
      !block
      || (!FIRST_BLOCK_TYPES.includes(block.type) && block.type !== 'text')
      || block.type === 'divider'
    ) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      return true;
    }
    if (block.type === 'heading') {
      await sendPrompt(
        query.from.id,
        chatId,
        copy.chooseNewHeading,
        buildHeadingLevelKeyboard('edit', code, id),
      );
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }

    const prompt = (block.type === 'paragraph' || block.type === 'text')
      ? p.paragraphEdit
      : block.type === 'preformatted'
        ? p.codeEdit
        : p.footerEdit;
    await setEditorState(query.from.id, 'editing_block', {
      currentBlockId: id,
      expectedType: block.type,
      editField: null,
      headingSize: null,
    });
    await sendPrompt(query.from.id, chatId, prompt);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:dup:')) {
    const id = data.slice('r:dup:'.length);
    const blocks = JSON.parse(JSON.stringify(session.blocks || []));
    const duplicate = duplicateBlock(blocks, id, { after: true });
    if (duplicate?.type === 'anchor') {
      if (!duplicate.data || typeof duplicate.data !== 'object' || Array.isArray(duplicate.data)) {
        duplicate.data = {};
      }
      duplicate.data.text = 'anchor_' + String(duplicate.id).slice(0, 10);
      duplicate.data.html = '<a name="' + duplicate.data.text + '"></a>';
    }
    if (duplicate) alignLinkedAnchors(blocks);
    if (!duplicate) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      return true;
    }
    const limit = validateEditorLimits(blocks, session.userId);
    if (!limit.ok) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: limitText(limit, code),
        show_alert: true,
      });
      return true;
    }
    await rememberEditorState(query.from.id, session);
    const updated = await updateEditorSession(query.from.id, {
      blocks,
      currentBlockId: duplicate.id,
    });
    const current = getBlockById(updated.blocks, duplicate.id);
    await editBlockManagementPanel(chatId, messageId, current, updated.blocks, code, session.userId);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: copy.duplicated,
    });
    return true;
  }

  if (data.startsWith('r:d:')) {
    const id = data.slice('r:d:'.length);
    if (!getBlockById(session.blocks, id)) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      return true;
    }
    const anchors = linkedAnchors(session.blocks, id);
    if (anchors.length) {
      await editMessage(
        chatId,
        messageId,
        linkedAnchorDeleteText(anchors.length, code),
        buildLinkedAnchorDeleteKeyboard(id, session.blocks, code),
      );
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    await editMessage(chatId, messageId, p.deleteQuestion, buildDeleteConfirmationKeyboard(id, code));
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:dc:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const id = data.slice('r:dc:'.length);
      const anchors = linkedAnchors(lockedSession.blocks, id);
      if (anchors.length) {
        await editMessage(
          chatId,
          messageId,
          linkedAnchorDeleteText(anchors.length, code),
          buildLinkedAnchorDeleteKeyboard(id, lockedSession.blocks, code),
        );
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: linkedAnchorDeleteText(anchors.length, code),
          show_alert: true,
        });
        return true;
      }
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []));
      if (!deleteBlock(blocks, id)) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, {
        blocks,
        state: 'managing',
        currentBlockId: null,
      });
      await editMessage(
        chatId,
        messageId,
        blocks.length ? editorDashboardRichMessage(updated, code, copy.delete) : copy.empty,
        buildEditorKeyboard(updated, code),
      );
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.deleted });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:adc:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const id = data.slice('r:adc:'.length);
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []));
      for (const anchor of linkedAnchors(blocks, id)) {
        deleteBlock(blocks, String(anchor.id));
      }
      if (!deleteBlock(blocks, id)) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, {
        blocks,
        state: 'managing',
        currentBlockId: null,
      });
      await editMessage(
        chatId,
        messageId,
        editorDashboardRichMessage(updated, code, copy.anchorDeleted),
        buildEditorKeyboard(updated, code),
      );
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: copy.anchorDeleted,
      });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:adr:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const parts = data.split(':');
      const id = parts[2];
      const targetId = parts[3];
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []));
      if (!retargetLinkedAnchors(blocks, id, targetId) || !deleteBlock(blocks, id)) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, {
        blocks,
        state: 'managing',
        currentBlockId: null,
      });
      await editMessage(
        chatId,
        messageId,
        editorDashboardRichMessage(updated, code, copy.anchorDeleted),
        buildEditorKeyboard(updated, code),
      );
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: copy.anchorDeleted,
      });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:am:')) {
    const anchorId = data.slice('r:am:'.length);
    const anchor = getBlockById(session.blocks, anchorId);
    if (!anchor || anchor.type !== 'anchor') {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      return true;
    }
    const targets = session.blocks.filter((block) => block?.type !== 'anchor');
    if (!targets.length) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: t(resolveLanguage(code), 'anchor.no_targets'),
        show_alert: true,
      });
      return true;
    }
    await editMessage(
      chatId,
      messageId,
      anchorTargetPrompt(anchor, code),
      buildAnchorTargetKeyboard(session.blocks, code, 'r:art:' + anchorId, 'r:b:' + anchorId),
    );
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:art:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const parts = data.split(':');
      const anchorId = parts[2];
      const targetId = parts[3];
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []));
      if (!setAnchorTarget(blocks, anchorId, targetId)) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, { blocks });
      const anchor = getBlockById(updated.blocks, anchorId);
      await editBlockManagementPanel(chatId, messageId, anchor, updated.blocks, code, session.userId);
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: t(resolveLanguage(code), 'anchor.target_changed'),
      });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:m:')) {
    const id = data.slice('r:m:'.length);
    if (!getBlockById(session.blocks, id)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: p.missingBlock,
        show_alert: true,
      });
      return true;
    }
    await editMessage(
      chatId,
      messageId,
      tr(resolveLanguage(code), 'Choose the new position:'),
      buildBlockPositionKeyboard(session.blocks, id, code),
    );
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:mt:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const parts = data.split(':');
      const id = parts[2] || '';
      const target = Number.parseInt(parts[3] || '', 10);
      if (!Number.isInteger(target)) {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: tr(resolveLanguage(code), 'Invalid new position.'),
          show_alert: true,
        });
        return true;
      }
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []));
      if (!moveBlock(blocks, id, target)) {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: tr(resolveLanguage(code), 'Could not move the block; the session may have changed.'),
          show_alert: true,
        });
        return true;
      }
      alignLinkedAnchors(blocks);
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, {
        blocks,
        currentBlockId: null,
      });
      await editMessage(
        chatId,
        messageId,
        editorDashboardRichMessage(updated, code),
        buildEditorKeyboard(updated, code),
      );
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: p.moved,
      });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:mu:') || data.startsWith('r:md:')) {
    const mutationLock = await acquireEditorMutationLock(query.from.id);
    if (!mutationLock) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }
    try {
      const lockedSession = await loadEditorSession(query.from.id);
      if (!lockedSession) {
        await answerExpired(query);
        return true;
      }
      const up = data.startsWith('r:mu:');
      const id = data.slice(5);
      const blocks = JSON.parse(JSON.stringify(lockedSession.blocks || []))
        .sort((a, b) => Number(a.position || 0) - Number(b.position || 0));
      const block = getBlockById(blocks, id);
      if (!block) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
        return true;
      }
      const current = blocks.findIndex((item) => String(item.id) === String(id));
      const target = current + (up ? -1 : 1);
      if (target < 0 || target >= blocks.length || !moveBlock(blocks, id, target)) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: p.edge });
        return true;
      }
      alignLinkedAnchors(blocks);
      await rememberEditorState(query.from.id, lockedSession);
      const updated = await updateEditorSession(query.from.id, { blocks });
      const moved = getBlockById(updated.blocks, id);
      try {
        await editBlockManagementPanel(chatId, messageId, moved, updated.blocks, code, session.userId);
      } catch (error) {
        if (!isMissingMessageTarget(error)) throw error;
        await replaceMissingManagementMessage(
          query.from.id,
          updated,
          chatId,
          blockEditorRichMessage(moved, updated.blocks, code, session.userId),
          buildBlockEditorKeyboard(moved, updated.blocks, code),
        );
      }
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.moved });
      return true;
    } finally {
      await releaseEditorMutationLock(mutationLock);
    }
  }

  if (data.startsWith('r:peek:')) {
    const id = data.slice('r:peek:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: p.missingBlock,
        show_alert: true,
      });
      return true;
    }

    await clearPreviousVisualPeek(query.from.id, session);
    if (VISUAL_PEEK_TYPES.has(String(block.type || ''))) {
      try {
        const sent = await sendVisualPeek(query.from.id, block);
        if (sent?.message_id) {
          await updateEditorSession(query.from.id, {
            blockPeekMessageId: Number(sent.message_id),
          });
          await api.answerCallbackQuery({ callback_query_id: query.id });
          return true;
        }
      } catch (error) {
        console.warn('Visual block peek failed', error);
        await logError('editor.preview.peek', error, {
          userId: query?.from?.id,
          chatId: query?.message?.chat?.id,
          callbackData: query?.data,
        });
      }
    }

    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: compactPeek(block, code),
      show_alert: true,
    });
    return true;
  }

  if (data.startsWith('r:pv:')) {
    const id = data.slice('r:pv:'.length);
    const block = getBlockById(session.blocks, id);
    if (!block) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: p.missingBlock, show_alert: true });
      return true;
    }
    await previewBlock(query, session, block);
    return true;
  }

  if (data === 'r:result') {
    await previewResult(query, session);
    return true;
  }

  return false;
}

export async function handleEditorBlockMessage(message) {
  if (message?.from && !message.from.language_code) {
    message.from.language_code = await resolveUserLanguage(message.from);
  }
  const userId = message?.from?.id;
  if (!userId) return false;
  const session = await loadEditorSession(userId);
  if (!session) return false;

  const code = languageCode(message);
  const p = prompts(code);

  if (session.state === 'selecting_button_user') {
    return handleButtonTargetSelection(message, session, code);
  }

  if (!['adding_block', 'editing_block'].includes(String(session.state))) return false;

  const inputType = session.state === 'adding_block'
    ? String(session.pendingAddType || '')
    : String(session.expectedType || '');
  const richFooterInput = inputType === 'footer' && !message?.text
    ? footerInputFromRichMessage(message)
    : null;
  const inputMessage = richFooterInput
    ? { ...message, text: richFooterInput.text, entities: [] }
    : message;
  const textInputMessage = inputType === 'footer'
    ? messageWithoutPartialInlineButtonEntities(inputMessage)
    : inputMessage;

  if (
    typeof inputMessage.text === 'string'
    && inputMessage.text.length > 0
    && await deferTextForUserButtons(inputMessage, session, String(session.state), code)
  ) {
    return true;
  }

  if (await handleExtraBlockMessage(message, session)) return true;

  if (typeof inputMessage.text !== 'string' || inputMessage.text.length === 0) {
    await api.sendMessage({ chat_id: message.chat.id, text: p.textRequired });
    return true;
  }

  if (session.state === 'adding_block') {
    const type = String(session.pendingAddType || '');
    if (!FIRST_BLOCK_TYPES.includes(type) || type === 'divider') {
      await resetEditorTransientState(userId);
      await api.sendMessage({ chat_id: message.chat.id, text: p.addEnded });
      return true;
    }
    const headingSize = Number(session.addPayload?.heading_size || session.headingSize || 2);
    const data = textData(
      inputMessage,
      type,
      headingSize,
      messageRichText(textInputMessage),
      richFooterInput?.html ?? messageHtmlText(textInputMessage),
    );
    await finishAdd(userId, session, message, makeBlock(type, data), code);
    return true;
  }

  const type = String(session.expectedType || '');
  const block = getBlockById(session.blocks, session.currentBlockId);
  if (
    !block
    || (!FIRST_BLOCK_TYPES.includes(type) && type !== 'text')
    || type === 'divider'
    || block.type !== type
  ) {
    await resetEditorTransientState(userId);
    await api.sendMessage({ chat_id: message.chat.id, text: p.missingBlock });
    return true;
  }

  const headingSize = type === 'heading'
    ? Number(session.headingSize || block.data?.size || 2)
    : 2;
  const replacement = textData(
    inputMessage,
    type,
    headingSize,
    messageRichText(textInputMessage),
    richFooterInput?.html ?? messageHtmlText(textInputMessage),
  );
  const blocks = JSON.parse(JSON.stringify(session.blocks || []));
  const updatedBlock = replaceBlockData(blocks, block.id, replacement, 'generated');
  if (!updatedBlock) {
    await api.sendMessage({ chat_id: message.chat.id, text: p.missingBlock });
    return true;
  }

  await rememberEditorState(userId, session);
  await updateEditorSession(userId, {
    blocks,
    state: 'managing',
    currentBlockId: null,
    expectedType: null,
    editField: null,
    headingSize: null,
    addPromptChatId: null,
    addPromptMessageId: null,
  });
  await clearInputMessages(session, message);
  const latest = await loadEditorSession(userId, { touch: false });
  const current = getBlockById(latest.blocks, block.id);
  if (current) {
    await editBlockManagementPanel(
      latest.managementChatId || latest.chatId,
      latest.managementMessageId,
      current,
      latest.blocks,
      code,
      session.userId,
    );
  }
  return true;
}
