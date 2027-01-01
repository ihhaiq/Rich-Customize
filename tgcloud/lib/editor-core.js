import { api } from 'sdk';
import { getEditorEntitlement } from 'lib/editor-subscriptions';
import { buildInputRichMessage } from 'lib/editor-renderer';
import { channelPostMiniAppLabel } from 'lib/i18n';
import { logError } from 'lib/error-log';
import {
  validateEditorLimits,
} from 'lib/editor-blocks';
import {
  buildEditorKeyboard,
  editorCopy,
  editorDashboardRichMessage,
} from 'lib/editor-block-ui';
import {
  loadEditorSession,
  rememberEditorState,
  updateEditorSession,
} from 'lib/editor-session';
import { openEditor } from 'lib/editor-home';
import { directMiniAppLink } from 'lib/miniapp';
import { parseMessageButtons, parseRichMessage } from 'lib/editor-import';
import { buildMessageButtonsKeyboard } from 'lib/page-buttons';
import { loginUrlRestrictionMessage, resolveLanguage, t, tr, withSupportContact } from 'lib/i18n';
import { isDeveloper } from 'lib/developer-access';
import { containsLoginUrlButton } from 'lib/button-validation';

function languageCode(source) {
  return source?.from?.language_code || 'en';
}

function limitText(result, code) {
  const locale = resolveLanguage(code);
  if (result.code === 'blocks') return t(locale, 'limits.blocks', { limit: result.limit });
  if (result.code === 'characters') return t(locale, 'limits.characters', { limit: result.limit });
  if (result.code === 'table_rows') return t(locale, 'limits.table_rows', { limit: result.limit });
  if (result.code === 'table_columns') return t(locale, 'limits.table_columns', { limit: result.limit });

  if (result.code === 'nesting_depth') return withSupportContact(locale === 'ar'
    ? 'وصلت للحد الأقصى لمستويات التداخل في باقتك: ' + result.limit
    : 'Maximum nesting levels for your plan: ' + result.limit);
  if (result.code === 'media_attachments') return withSupportContact(locale === 'ar'
    ? 'وصلت للحد الأقصى لمرفقات الوسائط بالرسالة: ' + result.limit
    : 'Maximum media attachments per message: ' + result.limit);
  return tr(locale, 'The content exceeds an editor limit.');
}

function importFailedText(code) {
  return t(resolveLanguage(code), 'editor.rich_import_failed');
}

async function deleteQuietly(chatId, messageId) {
  if (!chatId || !messageId) return;
  try {
    await api.deleteMessage({ chat_id: chatId, message_id: messageId });
  } catch {}
}

async function deleteChannelChoicePrompt(pending, fallbackChatId) {
  await deleteQuietly(
    Number(pending?.choiceChatId || fallbackChatId || 0),
    Number(pending?.choiceMessageId || 0),
  );
}

async function editSavedUi(userId, session, richMessage, replyMarkup) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId) return null;

  if (messageId) {
    try {
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        rich_message: richMessage,
        reply_markup: replyMarkup,
      });
      return { chatId, messageId };
    } catch (error) {
      const reason = String(error?.description || error?.message || error).toLowerCase();
      if (reason.includes('message is not modified')) {
        return { chatId, messageId };
      }
      const recoverableTarget = (
        reason.includes('message to edit not found')
        || reason.includes("message can't be edited")
        || reason.includes('message_id_invalid')
      );
      if (!recoverableTarget) throw error;
    }
  }

  const sent = await api.sendRichMessage({
    chat_id: chatId,
    rich_message: richMessage,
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

function comparableDraft(session) {
  return {
    blocks: session?.blocks || [],
    messageButtons: session?.messageButtons || [],
    buttonsPerRow: Number(session?.buttonsPerRow || 1),
    buttonsAlign: String(session?.buttonsAlign || 'center'),
    currentPageId: session?.currentPageId ?? null,
    currentPageTitle: session?.currentPageTitle ?? null,
  };
}

function importedDraft(message) {
  const blocks = parseRichMessage(message);
  const importedButtons = parseMessageButtons(message);
  return {
    blocks,
    messageButtons: importedButtons.buttons,
    buttonsPerRow: importedButtons.buttonsPerRow,
    buttonsAlign: importedButtons.buttonsAlign,
    currentPageId: null,
    currentPageTitle: null,
  };
}

function messageButtonsSnapshot(buttons) {
  return JSON.stringify(Array.isArray(buttons) ? buttons : []);
}

function hasEditorContent(session) {
  return Boolean(
    (Array.isArray(session?.blocks) && session.blocks.length)
    || (Array.isArray(session?.messageButtons) && session.messageButtons.length)
    || session?.currentPageId
    || (session?.state && session.state !== 'managing')
  );
}

function importWarningCopy(code) {
  const locale = resolveLanguage(code);
  if (locale === 'ar') {
    return {
      text:'⚠️ عندك محتوى مفتوح بالمحرر.\n\nفتح الرسالة الغنية الجديدة راح يستبدل المحتوى الحالي ويبدأ محرر بالمحتوى الجديد. تريد المتابعة؟',
      confirm:'فتح المحتوى الجديد',
      cancel:'إلغاء',
    };
  }
  return {
    text:'⚠️ You already have content open in the editor.\n\nOpening the new rich message will replace the current editor content. Continue?',
    confirm:'Open new content',
    cancel:'Cancel',
  };
}

function importWarningKeyboard(code) {
  const copy = importWarningCopy(code);
  return {
    inline_keyboard: [[
      { text:copy.confirm, callback_data:'r:import:confirm', style:'danger' },
      { text:copy.cancel, callback_data:'r:import:cancel' },
    ]],
  };
}

function detailsForwardChoice(code) {
  const locale = resolveLanguage(code);
  return {
    text: locale === 'ar'
      ? 'وصلني منشور غني محوّل. اختر كيف تريد استخدامه:'
      : tr(locale, 'A forwarded rich post was received. Choose how to use it:'),
    replyMarkup: {
      inline_keyboard: [
        [{
          text: locale === 'ar' ? 'أضفها إلى محتوى التفاصيل' : tr(locale, 'Add to Details content'),
          callback_data: 'r:details:forward:add',
          style: 'primary',
        }],
        [{
          text: locale === 'ar' ? 'فتح محرر' : tr(locale, 'Open editor'),
          callback_data: 'r:details:forward:open',
        }],
        [{
          text: locale === 'ar' ? 'إلغاء' : editorCopy(locale).cancel,
          callback_data: 'r:details:cancel',
        }],
      ],
    },
  };
}

async function showImportWarning(userId, session, code) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId) return null;
  const copy = importWarningCopy(code);
  const replyMarkup = importWarningKeyboard(code);

  if (messageId) {
    try {
      await api.editMessageText({
        chat_id:chatId,
        message_id:messageId,
        text:copy.text,
        reply_markup:replyMarkup,
      });
      return {chatId,messageId};
    } catch (error) {
      const reason=String(error?.description||error?.message||error).toLowerCase();
      if (reason.includes('message is not modified')) return {chatId,messageId};
    }
  }

  const sent = await api.sendMessage({
    chat_id:chatId,
    text:copy.text,
    reply_markup:replyMarkup,
  });
  await updateEditorSession(userId,{
    managementChatId:sent.chat?.id||chatId,
    managementMessageId:sent.message_id,
  });
  return {chatId:sent.chat?.id||chatId,messageId:sent.message_id};
}

async function clearSessionArtifacts(session) {
  const targets = [];
  if (session?.addPromptChatId && session?.addPromptMessageId) {
    targets.push([session.addPromptChatId, session.addPromptMessageId]);
  }
  for (const messageId of Array.isArray(session?.previewMessageIds) ? session.previewMessageIds : []) {
    targets.push([session?.chatId, messageId]);
  }
  for (const messageId of Object.values(session?.blockPreviewMessageIds || {})) {
    targets.push([session?.chatId, messageId]);
  }
  if (session?.blockPeekMessageId) targets.push([session?.chatId, session.blockPeekMessageId]);
  if (session?.buttonPreviewMessageId) targets.push([session?.chatId, session.buttonPreviewMessageId]);

  const seen = new Set();
  for (const [chatId, messageId] of targets) {
    if (!chatId || !messageId) continue;
    const key = String(chatId) + ':' + String(messageId);
    if (seen.has(key)) continue;
    seen.add(key);
    await deleteQuietly(chatId, messageId);
  }
}

async function applyImportedDraft(
  userId,
  session,
  draft,
  code,
  source = null,
  channelPostTarget = null,
) {
  const changed = JSON.stringify(comparableDraft(session)) !== JSON.stringify(draft);
  if (changed && hasEditorContent(session)) await rememberEditorState(userId, session);

  await clearSessionArtifacts(session);

  const updated = await updateEditorSession(userId, {
    ...draft,
    channelPostTarget,
    state:'managing',
    currentBlockId:null,
    currentButtonId:null,
    pendingAddType:null,
    addStep:null,
    addPayload:{},
    expectedType:null,
    editField:null,
    headingSize:null,
    addPromptChatId:null,
    addPromptMessageId:null,
    pendingButtonAction:null,
    pendingButtonText:null,
    pendingButtonType:null,
    pendingChildType:null,
    nestedDetailsId:null,
    nestedChildId:null,
    nestedAction:null,
    pendingUserState:null,
    previewMessageIds:[],
    blockPreviewMessageIds:{},
    blockPeekMessageId:null,
    buttonPreviewMessageId:null,
    blockScrollOffset:0,
    blockScrollEnabled:1,
  });

  if (source?.chatId && source?.messageId) {
    await deleteQuietly(source.chatId, source.messageId);
  }
  await editSavedUi(
    userId,
    updated,
    editorDashboardRichMessage(updated, code),
    buildEditorKeyboard(updated, code),
  );
  return updated;
}

export function isForwardedRichMessage(message) {
  return Boolean(
    message?.rich_message
    && (
      message?.forward_origin
      || message?.forward_date
      || message?.forward_from
      || message?.forward_from_chat
      || message?.forward_sender_name
    )
  );
}

function forwardedChannelPost(message) {
  const origin = message?.forward_origin;
  const chat = origin?.type === 'channel'
    ? origin.chat
    : (message?.forward_from_chat?.type === 'channel' ? message.forward_from_chat : null);
  const messageId = origin?.type === 'channel'
    ? origin.message_id
    : message?.forward_from_message_id;
  const chatId = Number(chat?.id);
  const sourceMessageId = Number(messageId);
  if (
    String(chat?.type || '') !== 'channel'
    || !Number.isSafeInteger(chatId)
    || chatId >= 0
    || !Number.isSafeInteger(sourceMessageId)
    || sourceMessageId <= 0
  ) return null;
  return {
    chatId,
    messageId: sourceMessageId,
    originDate: Number(origin?.date || message?.forward_date || 0) || null,
  };
}

function memberStatus(member) {
  return String(member?.status?.value || member?.status || '');
}

function canEditAsChannelAdmin(member) {
  const status = memberStatus(member);
  return status === 'creator'
    || (status === 'administrator' && Boolean(member?.can_edit_messages));
}

function isChannelMemberListUnavailable(error) {
  const detail = String(error?.description || error?.message || error).toLowerCase();
  return detail.includes('member list is inaccessible');
}

async function canEditChannelPost(userId, target) {
  try {
    const me = await api.getMe();
    if (!Number.isSafeInteger(Number(me?.id)) || Number(me.id) <= 0) return false;
    const botMember = await api.getChatMember({
      chat_id: target.chatId,
      user_id: Number(me.id),
    });
    if (!canEditAsChannelAdmin(botMember)) return false;
    const userMember = await api.getChatMember({
      chat_id: target.chatId,
      user_id: Number(userId),
    });
    return canEditAsChannelAdmin(userMember);
  } catch (error) {
    if (isChannelMemberListUnavailable(error)) return false;
    await logError('editor.channel_post_access', error, {
      userId,
      chatId: target.chatId,
    });
    return false;
  }
}

function channelPostChoiceKeyboard(locale) {
  return {
    inline_keyboard: [[
      { text:t(locale, 'channel_post.edit'), callback_data:'r:channel:edit', style:'success' },
      { text:t(locale, 'channel_post.import'), callback_data:'r:channel:import', style:'primary' },
    ]],
  };
}

function channelPostChoiceKeyboardWithMiniApp(locale, miniAppUrl) {
  return {
    inline_keyboard: [
      channelPostChoiceKeyboard(locale).inline_keyboard[0],
      [{ text:channelPostMiniAppLabel(locale), url:miniAppUrl }],
    ],
  };
}

async function editManagementPrompt(userId, session, text, replyMarkup) {
  const chatId = Number(session?.managementChatId || session?.chatId || userId);
  const messageId = Number(session?.managementMessageId || 0);
  if (messageId) {
    try {
      await api.editMessageText({ chat_id:chatId, message_id:messageId, text, reply_markup:replyMarkup });
      return { chatId, messageId };
    } catch (error) {
      const reason = String(error?.description || error?.message || error).toLowerCase();
      if (reason.includes('message is not modified')) return { chatId, messageId };
      const recoverable = reason.includes('message to edit not found')
        || reason.includes("message can't be edited")
        || reason.includes('message_id_invalid');
      if (!recoverable) throw error;
    }
  }
  const sent = await api.sendMessage({ chat_id:chatId, text, reply_markup:replyMarkup });
  const managementChatId = sent.chat?.id || chatId;
  await updateEditorSession(userId, {
    managementChatId,
    managementMessageId:sent.message_id,
  });
  return { chatId:managementChatId, messageId:Number(sent.message_id) };
}

async function showChannelPostChoice(userId, session, draft, target, sourceMessage) {
  const locale = resolveLanguage(languageCode(sourceMessage));
  const chatId = Number(session?.managementChatId || session?.chatId || userId);
  const bot = await api.getMe();
  const miniAppToken = globalThis.crypto.randomUUID().replaceAll('-', '');
  const miniAppUrl = directMiniAppLink(
    bot?.username,
    'draft_' + miniAppToken,
  );
  const prompt = await api.sendMessage({
    chat_id:chatId,
    text:t(locale, 'channel_post.choice'),
    reply_markup:channelPostChoiceKeyboardWithMiniApp(locale, miniAppUrl),
  });
  await updateEditorSession(userId, {
    pendingUserState:{
      kind:'channel_post_choice',
      importDraft:draft,
      target,
      sourceChatId:Number(sourceMessage.chat.id),
      sourceMessageId:Number(sourceMessage.message_id),
      sourceLanguageCode:languageCode(sourceMessage),
      choiceMessageId:Number(prompt.message_id),
      miniAppToken,
      miniAppExpiresAt:Math.floor(Date.now() / 1000) + 15 * 60,
      previousPendingUserState:session.pendingUserState ?? null,
    },
  });
}

function channelPostCloseKeyboard(locale) {
  return {
    inline_keyboard: [[
      { text:t(locale, 'channel_post.close_editor_confirm'), callback_data:'r:channel:close', style:'danger' },
      { text:t(locale, 'ux.common.cancel'), callback_data:'r:channel:stay' },
    ]],
  };
}

async function showChannelPostCloseWarning(userId, session, draft, target, sourceMessage) {
  const locale = resolveLanguage(languageCode(sourceMessage));
  const chatId = Number(session?.managementChatId || session?.chatId || userId);
  const prompt = await api.sendMessage({
    chat_id:chatId,
    text:t(locale, 'channel_post.close_editor_warning'),
    reply_markup:channelPostCloseKeyboard(locale),
  });
  await updateEditorSession(userId, {
    pendingUserState:{
      kind:'channel_post_close_warning',
      importDraft:draft,
      target,
      sourceChatId:Number(sourceMessage.chat.id),
      sourceMessageId:Number(sourceMessage.message_id),
      sourceLanguageCode:languageCode(sourceMessage),
      promptMessageId:Number(prompt.message_id),
      previousPendingUserState:session.pendingUserState ?? null,
    },
  });
}

async function closeEditorForChannelPost(userId, session) {
  const chatId = Number(session?.managementChatId || session?.chatId || userId);
  const managementMessageId = session?.managementMessageId;
  const cleared = await updateEditorSession(userId, {
    blocks:[],
    messageButtons:[],
    buttonsPerRow:1,
    buttonsAlign:'center',
    currentPageId:null,
    currentPageTitle:null,
    channelPostTarget:null,
    state:'managing',
    currentBlockId:null,
    currentButtonId:null,
    pendingAddType:null,
    addStep:null,
    addPayload:{},
    expectedType:null,
    editField:null,
    headingSize:null,
    addPromptChatId:null,
    addPromptMessageId:null,
    pendingButtonAction:null,
    pendingButtonText:null,
    pendingButtonType:null,
    pendingChildType:null,
    nestedDetailsId:null,
    nestedChildId:null,
    nestedAction:null,
    pendingUserState:null,
    previewMessageIds:[],
    blockPreviewMessageIds:{},
    blockPeekMessageId:null,
    buttonPreviewMessageId:null,
    blockScrollOffset:0,
    blockScrollEnabled:1,
    undoStack:[],
    redoStack:[],
    managementMessageId:null,
  });
  await clearSessionArtifacts(session);
  if (managementMessageId) await deleteQuietly(chatId, managementMessageId);
  return cleared;
}

function channelPostConfirmationKeyboard(locale) {
  return {
    inline_keyboard: [[
      { text:t(locale, 'channel_post.confirm'), callback_data:'r:channel:apply', style:'danger' },
      { text:t(locale, 'ux.common.cancel'), callback_data:'r:channel:cancel' },
    ]],
  };
}

async function showChannelPostWarning(userId, session, query) {
  const locale = resolveLanguage(languageCode(query));
  const prompt = await editManagementPrompt(
    userId,
    session,
    t(locale, 'channel_post.warning'),
    channelPostConfirmationKeyboard(locale),
  );
  await updateEditorSession(userId, {
    pendingUserState:{
      kind:'channel_post_confirmation',
      promptMessageId:prompt.messageId,
    },
  });
}

async function restoreChannelPostEditor(userId, session, locale, { clearTarget = false } = {}) {
  const updated = await updateEditorSession(userId, {
    pendingUserState:null,
    ...(clearTarget ? { channelPostTarget:null } : {}),
  });
  await editSavedUi(
    userId,
    updated || session,
    editorDashboardRichMessage(updated || session, locale),
    buildEditorKeyboard(updated || session, locale),
  );
}

function answerExpiredChannelPostAction(query) {
  return api.answerCallbackQuery({
    callback_query_id:query.id,
    text:t(resolveLanguage(languageCode(query)), 'channel_post.expired'),
    show_alert:true,
  });
}

function channelActionMessageId(action, pending, managementMessageId) {
  if (action === 'r:channel:edit' || action === 'r:channel:import') {
    return Number(pending?.choiceMessageId || 0);
  }
  if (
    action === 'r:channel:close'
    || action === 'r:channel:stay'
    || action === 'r:channel:apply'
    || action === 'r:channel:cancel'
  ) {
    return Number(pending?.promptMessageId || 0);
  }
  return managementMessageId;
}

async function handleChannelPostCloseAction(query, session, pending, action, userId) {
  const chatId = Number(query.message.chat.id);
  const messageId = Number(query.message.message_id);
  if (pending?.kind !== 'channel_post_close_warning' || !pending.importDraft || !pending.target) {
    await answerExpiredChannelPostAction(query);
    return;
  }
  if (action === 'r:channel:stay') {
    await updateEditorSession(userId, {
      pendingUserState:pending.previousPendingUserState ?? null,
    });
    await deleteQuietly(chatId, messageId);
    await api.answerCallbackQuery({ callback_query_id:query.id });
    return;
  }

  const cleared = await closeEditorForChannelPost(userId, session);
  await showChannelPostChoice(
    userId,
    cleared || session,
    pending.importDraft,
    pending.target,
    {
      from:{language_code:pending.sourceLanguageCode},
      chat:{id:Number(pending.sourceChatId)},
      message_id:Number(pending.sourceMessageId),
    },
  );
  await deleteQuietly(chatId, messageId);
  await api.answerCallbackQuery({ callback_query_id:query.id });
}

async function handleChannelPostChoiceAction(query, session, pending, action, userId, locale) {
  const chatId = Number(query.message.chat.id);
  const messageId = Number(query.message.message_id);
  if (
    pending?.kind !== 'channel_post_choice'
    || Number(pending.choiceMessageId) !== messageId
    || !pending.importDraft
  ) {
    await answerExpiredChannelPostAction(query);
    return;
  }
  const target = action === 'r:channel:edit' ? pending.target : null;
  if (action === 'r:channel:edit' && !target) {
    await answerExpiredChannelPostAction(query);
    return;
  }
  if (target && !await canEditChannelPost(userId, target)) {
    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:t(locale, 'channel_post.no_access'),
      show_alert:true,
    });
    return;
  }

  await updateEditorSession(userId, {
    pendingUserState:{
      kind:'rich_import_replace',
      importDraft:pending.importDraft,
      channelPostTarget:target,
      sourceChatId:pending.sourceChatId,
      sourceMessageId:pending.sourceMessageId,
      choiceChatId:chatId,
      choiceMessageId:messageId,
      previousPendingUserState:pending.previousPendingUserState ?? null,
    },
  });
  if (hasEditorContent(session)) {
    const latest = await loadEditorSession(userId, { touch:false });
    await showImportWarning(userId, latest || session, locale);
  } else {
    await applyImportedDraft(
      userId,
      session,
      pending.importDraft,
      locale,
      { chatId:Number(pending.sourceChatId), messageId:Number(pending.sourceMessageId) },
      target,
    );
    await deleteChannelChoicePrompt(pending, chatId);
  }
  await api.answerCallbackQuery({ callback_query_id:query.id });
}

async function handleChannelPostConfirmAction(query, session, pending, userId, locale) {
  const target = session.channelPostTarget;
  if (!target || pending != null) {
    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:pending != null
        ? t(locale, 'channel_post.busy')
        : t(locale, 'channel_post.expired'),
      show_alert:true,
    });
    return;
  }
  if (!await canEditChannelPost(userId, target)) {
    await updateEditorSession(userId, { channelPostTarget:null });
    const updated = await loadEditorSession(userId, { touch:false });
    const current = updated || session;
    await editSavedUi(
      userId,
      current,
      editorDashboardRichMessage(current, locale),
      buildEditorKeyboard(current, locale),
    );
    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:t(locale, 'channel_post.no_access'),
      show_alert:true,
    });
    return;
  }
  await showChannelPostWarning(userId, session, query);
  await api.answerCallbackQuery({ callback_query_id:query.id });
}

async function applyChannelPostEdit(query, session, target, userId, locale) {
  const entitlement = await getEditorEntitlement(userId);
  const richMessage = buildInputRichMessage(session.blocks || [], {
    userId,
    entitlement,
  });
  const messageButtons = Array.isArray(session.messageButtons) ? session.messageButtons : [];
  const buttonsChanged = typeof target.messageButtonsSnapshot !== 'string'
    || target.messageButtonsSnapshot !== messageButtonsSnapshot(messageButtons);
  try {
    await api.editMessageText({
      chat_id:target.chatId,
      message_id:target.messageId,
      rich_message:richMessage,
      ...(buttonsChanged ? {
        reply_markup:buildMessageButtonsKeyboard(messageButtons, {
          buttonsPerRow:session.buttonsPerRow,
        }),
      } : {}),
    });
  } catch (error) {
    const reason = String(error?.description || error?.message || error).toLowerCase();
    if (!reason.includes('message is not modified')) throw error;
  }

  const updated = await updateEditorSession(userId, { pendingUserState:null });
  const current = updated || session;
  await editSavedUi(
    userId,
    current,
    editorDashboardRichMessage(current, locale),
    buildEditorKeyboard(current, locale),
  );
  await api.answerCallbackQuery({
    callback_query_id:query.id,
    text:t(locale, 'channel_post.success'),
  });
}

async function handleChannelPostConfirmationAction(query, session, pending, action, userId, locale) {
  const target = session.channelPostTarget;
  if (
    !target
    || pending?.kind !== 'channel_post_confirmation'
    || Number(pending.promptMessageId) !== Number(query.message.message_id)
  ) {
    await answerExpiredChannelPostAction(query);
    return;
  }
  if (action === 'r:channel:cancel') {
    await restoreChannelPostEditor(userId, session, locale);
    await api.answerCallbackQuery({ callback_query_id:query.id });
    return;
  }
  if (!await canEditChannelPost(userId, target)) {
    await restoreChannelPostEditor(userId, session, locale, { clearTarget:true });
    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:t(locale, 'channel_post.no_access'),
      show_alert:true,
    });
    return;
  }
  await applyChannelPostEdit(query, session, target, userId, locale);
}

export async function handleEditorChannelPostCallback(query) {
  const action = String(query?.data || '');
  if (!action.startsWith('r:channel:')) return false;

  const userId = Number(query?.from?.id);
  const session = Number.isSafeInteger(userId)
    ? await loadEditorSession(userId)
    : null;
  const pending = session?.pendingUserState;
  const queryMessageId = Number(query?.message?.message_id || 0);
  const queryChatId = Number(query?.message?.chat?.id || 0);
  const managementChatId = Number(session?.managementChatId || session?.chatId || 0);
  const actionMessageId = channelActionMessageId(
    action,
    pending,
    Number(session?.managementMessageId || 0),
  );
  if (
    !session
    || queryChatId !== managementChatId
    || queryMessageId !== actionMessageId
  ) {
    await answerExpiredChannelPostAction(query);
    return true;
  }

  const locale = resolveLanguage(languageCode(query));
  if (action === 'r:channel:stay' || action === 'r:channel:close') {
    await handleChannelPostCloseAction(query, session, pending, action, userId);
  } else if (action === 'r:channel:edit' || action === 'r:channel:import') {
    await handleChannelPostChoiceAction(query, session, pending, action, userId, locale);
  } else if (action === 'r:channel:confirm') {
    await handleChannelPostConfirmAction(query, session, pending, userId, locale);
  } else if (action === 'r:channel:cancel' || action === 'r:channel:apply') {
    await handleChannelPostConfirmationAction(query, session, pending, action, userId, locale);
  } else {
    await answerExpiredChannelPostAction(query);
  }
  return true;
}

export async function handleEditorCoreMessage(
  message,
  { autoOpen = false, confirmReplace = false } = {},
) {
  const userId = message?.from?.id;
  if (!userId || !message?.rich_message) return false;

  const code = languageCode(message);
  const draft = importedDraft(message);
  if (
    !isDeveloper(userId)
    && (containsLoginUrlButton(draft.blocks) || containsLoginUrlButton(draft.messageButtons))
  ) {
    await api.sendMessage({
      chat_id:message.chat.id,
      text:withSupportContact(loginUrlRestrictionMessage(code)),
    });
    return true;
  }
  if (!draft.blocks.length) {
    await api.sendMessage({
      chat_id:message.chat.id,
      text:importFailedText(code),
    });
    return true;
  }

  const limit = validateEditorLimits(draft.blocks, userId, {entitlement:await getEditorEntitlement(userId)});
  if (!limit.ok) {
    await api.sendMessage({
      chat_id:message.chat.id,
      text:limitText(limit, code),
    });
    return true;
  }

  let session = await loadEditorSession(userId);
  if (!session && autoOpen) {
    await openEditor(message.chat.id, code, userId);
    session = await loadEditorSession(userId);
  }
  if (!session) return false;

  if (
    confirmReplace
    && isForwardedRichMessage(message)
    && session.state === 'adding_block'
    && session.pendingAddType === 'details'
    && session.addStep === 'details_content'
    && session.pendingUserState?.kind !== 'details_forward_choice'
  ) {
    const choice = detailsForwardChoice(code);
    const sent = await api.sendMessage({
      chat_id: message.chat.id,
      text: choice.text,
      reply_markup: choice.replyMarkup,
    });
    const promptMessageId = Number(sent?.message_id);
    if (!Number.isSafeInteger(promptMessageId) || promptMessageId <= 0) {
      throw new Error('Telegram did not return the forwarded Details choice message ID.');
    }
    await updateEditorSession(userId, {
      pendingUserState: {
        kind: 'details_forward_choice',
        sourceMessage: message,
        previousPendingUserState: session.pendingUserState ?? null,
      },
      addPromptChatId: Number(sent?.chat?.id || message.chat.id),
      addPromptMessageId: promptMessageId,
    });
    if (
      session.addPromptMessageId
      && Number(session.addPromptMessageId) !== promptMessageId
    ) {
      await deleteQuietly(session.addPromptChatId || message.chat.id, session.addPromptMessageId);
    }
    return true;
  }

  const forwardedPost = confirmReplace ? forwardedChannelPost(message) : null;
  if (
    forwardedPost
    && await canEditChannelPost(userId, forwardedPost)
  ) {
    const channelEditTarget = {
      ...forwardedPost,
      messageButtonsSnapshot:messageButtonsSnapshot(draft.messageButtons),
    };
    if (
      hasEditorContent(session)
      || session.state !== 'managing'
      || session.pendingUserState != null
    ) {
      await showChannelPostCloseWarning(userId, session, draft, channelEditTarget, message);
    } else {
      await showChannelPostChoice(userId, session, draft, channelEditTarget, message);
    }
    return true;
  }

  if (!autoOpen && session.state !== 'managing') return false;

  if (confirmReplace && hasEditorContent(session)) {
    await updateEditorSession(userId, {
      pendingUserState:{
        kind:'rich_import_replace',
        importDraft:draft,
        sourceChatId:Number(message.chat.id),
        sourceMessageId:Number(message.message_id),
        previousPendingUserState:session.pendingUserState ?? null,
      },
    });
    const latest = await loadEditorSession(userId, {touch:false});
    await showImportWarning(userId, latest || session, code);
    return true;
  }

  await applyImportedDraft(
    userId,
    session,
    draft,
    code,
    {chatId:message.chat.id,messageId:message.message_id},
  );
  return true;
}

export async function handleEditorImportCallback(query) {
  const data = String(query?.data || '');
  if (data !== 'r:import:confirm' && data !== 'r:import:cancel') return false;

  const userId = Number(query?.from?.id);
  const session = Number.isSafeInteger(userId)
    ? await loadEditorSession(userId)
    : null;
  const pending = session?.pendingUserState;
  if (!session || pending?.kind !== 'rich_import_replace' || !pending.importDraft) {
    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:t(resolveLanguage(languageCode(query)), 'expired'),
      show_alert:true,
    });
    return true;
  }

  const code = languageCode(query);
  if (data === 'r:import:cancel') {
    const updated = await updateEditorSession(userId, {
      pendingUserState:pending.previousPendingUserState ?? null,
    });
    await editSavedUi(
      userId,
      updated,
      editorDashboardRichMessage(updated, code),
      buildEditorKeyboard(updated, code),
    );
    await deleteChannelChoicePrompt(pending, query?.message?.chat?.id);
    await api.answerCallbackQuery({callback_query_id:query.id});
    return true;
  }

  await applyImportedDraft(
    userId,
    session,
    pending.importDraft,
    code,
    {
      chatId:Number(pending.sourceChatId || 0),
      messageId:Number(pending.sourceMessageId || 0),
    },
    pending.channelPostTarget || null,
  );
  await deleteChannelChoicePrompt(pending, query?.message?.chat?.id);
  await api.answerCallbackQuery({callback_query_id:query.id});
  return true;
}
