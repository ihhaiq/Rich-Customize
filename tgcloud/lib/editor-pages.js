import { assertReservedPageIdentity, assertUniquePageTitle, acquireOwnerPageLock, releaseOwnerPageLock } from 'lib/page-names';
import { api, db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import { maintenanceLocks, pageBackupTransfers, richPages } from 'schema';
import { isDeveloper } from 'lib/developer-access';
import {
  MAX_SAVED_PAGES,
  validateEditorLimits,
} from 'lib/editor-blocks';
import {
  buildEditorKeyboard,
  editorDashboardRichMessage,
} from 'lib/editor-block-ui';
import {
  acquireEditorMutationLock,
  deleteEditorSession,
  loadEditorSession,
  releaseEditorMutationLock,
  rememberEditorState,
  syncSavedEditorPage,
  updateEditorSession,
} from 'lib/editor-session';
import {
  buildPageDeleteConfirmationKeyboard,
  buildPageRestoreKeyboard,
  buildPageSortKeyboard,
  emptyPagesText,
  pagesCopy,
  renderPagesScreen,
} from 'lib/pages';
import { resolveLanguage, resolveUserLanguage, t, tr, withSupportContact } from 'lib/i18n';
import { logError } from 'lib/error-log';
import { getEditorEntitlement } from 'lib/editor-subscriptions';
import { safePlanLimit } from 'lib/subscription-policy';
import { assertWritableSavedPage, isLegacySavedPage, isSavedPageUnchanged } from 'lib/saved-page-policy';

function languageCode(source) {
  return source?.from?.language_code || 'en';
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function messageNotModified(error) {
  return String(error?.description || error?.message || error)
    .toLowerCase()
    .includes('message is not modified');
}

async function editCallbackMessage(query, payload) {
  const chatId = query?.message?.chat?.id;
  const messageId = query?.message?.message_id;
  if (!chatId || !messageId) return false;
  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      ...payload,
    });
    return true;
  } catch (error) {
    if (messageNotModified(error)) return true;
    throw error;
  }
}

function pageCode() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return String(uuid).replaceAll('-', '').slice(0, 8).toLowerCase();
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('secure page code generator unavailable');
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function copy(code) {
  const locale = resolveLanguage(code);
  return {
    locale,
    noBlocks: locale === 'ar'
      ? 'ماكو محتوى لمزامنته.'
      : tr(locale, 'There is no content to sync.'),
    sendName: tr(locale, 'Send a page name to save it; maximum 64 characters.'),
    originalMissing: tr(locale, 'The original page no longer exists.'),
    originalMissingPrompt: tr(locale, 'The original page no longer exists. Send a name to save it as a new page.'),
    badName: withSupportContact(tr(locale, 'The page name must be text.')),
    longName: withSupportContact(tr(locale, 'The page name is too long; maximum 64 characters.')),
    limit: t(locale, 'pages.limit_reached', { limit: MAX_SAVED_PAGES }),
    updatedNotice: (title) => tr(locale, '✅ Updated saved page “{title}”.', { title }),
    updatedToast: tr(locale, '✅ Saved changes with the same code'),
    syncedToast: tr(locale, '✅ Page synced'),
    alreadySyncedToast: locale === 'ar'
      ? 'ماكو تغييرات ازامنها.'
      : tr(locale, 'There are no changes to sync.'),
    savedNotice: (title) => tr(locale, '✅ Saved page “{title}”.', { title }),
    savedMessage: (id, updated, includeCode = true) => {
      if (!includeCode) {
        return tr(locale, updated ? '✅ Saved page changes.' : '✅ Page saved.');
      }
      const prefix = tr(locale, updated ? '✅ Saved page changes.\n\nCode: ' : '✅ Page saved.\n\nCode: ');
      return prefix + id
        + '\n\n' + tr(locale, 'You can use it inside text like this:') + '\n'
        + '{' + tr(locale, 'Next:cbd ') + id + '#b}'
        + '\n\n' + tr(locale, 'Or choose “CBD — Open page” from the buttons list.');
    },
    opened: tr(locale, 'Page opened'),
    missing: withSupportContact(tr(locale, 'The page was deleted or does not belong to you.')),
    expired: t(locale, 'expired'),
    renamePrompt: (title) => t(locale, 'pages.rename_prompt', { title }),
    deleteConfirm: (title) => t(locale, 'pages.delete_confirm', { title }),
    deletedRecoverable: t(locale, 'ux.pages.deleted_recoverable'),
    deleted: t(locale, 'pages.deleted'),
    restored: t(locale, 'ux.pages.restored'),
    restoreUnavailable: t(locale, 'ux.pages.restore_unavailable'),
    invalid: t(locale, 'invalid'),
  };
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

const TRANSFER_CODE_RE = /^([0-9]{1,4})_([a-f0-9]{6})$/;

function makeTransferPrefix(sourceId) {
  return String(Number(sourceId)).slice(0, 4);
}

function makeTransferCode(sourceId) {
  const bytes = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 6)
    || Math.random().toString(16).slice(2).padEnd(6, '0').slice(0, 6);
  return makeTransferPrefix(sourceId) + '_' + String(bytes).toLowerCase();
}

function normalizeTransferCode(value) {
  return String(value || '').trim().toLowerCase();
}

export function parseBackupTransferCode(value) {
  let transferInput = String(value || '').trim();
  const transferCommandMatch = /^\/(?:tp|takepages)(?:@[^\s]+)?\s*(.*)$/i.exec(transferInput);
  if (transferCommandMatch) transferInput = transferCommandMatch[1].trim();
  const transferCode = normalizeTransferCode(transferInput);
  return TRANSFER_CODE_RE.test(transferCode) ? transferCode : '';
}

async function sweepTransferRecords(now = nowSeconds()) {
  await db.delete(pageBackupTransfers).where(lt(pageBackupTransfers.recoveryExpiresAt, now)).run();
  await db.delete(pageBackupTransfers).where(lt(pageBackupTransfers.expiresAt, now)).run();
}

async function getTransfer(code) {
  return db.select().from(pageBackupTransfers)
    .where(eq(pageBackupTransfers.code, normalizeTransferCode(code))).get();
}

async function createBackupTransfer(sourceId, chatId, code) {
  const stamp = nowSeconds();
  const transferCode = makeTransferCode(sourceId);
  await sweepTransferRecords(stamp);
  await db.insert(pageBackupTransfers).values({
    code: transferCode,
    sourceId: Number(sourceId),
    destinationId: null,
    status: 'pending',
    sourceSnapshot: [],
    destinationSnapshot: [],
    createdAt: stamp,
    expiresAt: stamp + 86400,
  }).run();
  return transferCode;
}

async function previewBackupTransfer(userId, chatId, code, languageCode) {
  const transferCode = normalizeTransferCode(code);
  if (!TRANSFER_CODE_RE.test(transferCode)) return false;
  const stamp = nowSeconds();
  await sweepTransferRecords(stamp);
  const transfer = await getTransfer(transferCode);
  if (!transfer || transfer.status !== 'pending'
    || Number(transfer.sourceId) === Number(userId)
    || Number(transfer.expiresAt) <= stamp) {
    await api.sendMessage({ chat_id: chatId, text: resolveLanguage(languageCode) === 'ar'
      ? 'كود النسخ الاحتياطي غير صالح أو انتهت صلاحيته.'
      : 'This backup code is invalid or has expired.' });
    return true;
  }
  const sourcePages = await db.select().from(richPages)
    .where(eq(richPages.ownerId, Number(transfer.sourceId))).all();
  if (!sourcePages.length) {
    await api.sendMessage({ chat_id: chatId, text: resolveLanguage(languageCode) === 'ar'
      ? 'الحساب الأصلي لم يعد يحتوي صفحات للنقل.'
      : 'The source account no longer has pages to transfer.' });
    return true;
  }
  await db.update(pageBackupTransfers).set({
    destinationId: Number(userId),
    status: 'awaiting_confirmation',
  }).where(eq(pageBackupTransfers.code, transferCode)).run();
  const count = sourcePages.length;
  await api.sendMessage({
    chat_id: chatId,
    text: resolveLanguage(languageCode) === 'ar'
      ? 'سيتم نقل ' + count + ' صفحة إلى حسابك.'
        + '\nسيتم حذف صفحات حسابك الحالي واستبدالها بصفحات الحساب الأصلي.'
        + '\nستبقى إمكانية استعادة حسابين لمدة 5 ساعات بعد التأكيد.'
      : 'About to transfer ' + count + ' page(s) to this account.'
        + '\nYour current pages will be replaced with the source pages.'
        + '\nBoth accounts remain recoverable for 5 hours after confirmation.',
    reply_markup: {
      inline_keyboard: [[
        { text: resolveLanguage(languageCode) === 'ar' ? 'تأكيد النقل' : 'Confirm transfer', callback_data: 'r:ptransferconfirm:' + transferCode, style: 'danger' },
        { text: resolveLanguage(languageCode) === 'ar' ? 'إلغاء' : 'Cancel', callback_data: 'r:ptransfercancel:' + transferCode },
      ]],
    },
  });
  return true;
}

async function completeBackupTransfer(userId, chatId, code, languageCode) {
  const transferCode = normalizeTransferCode(code);
  const transfer = await getTransfer(transferCode);
  if (!transfer || transfer.status !== 'awaiting_confirmation'
    || Number(transfer.destinationId) !== Number(userId)) return false;
  const stamp = nowSeconds();
  if (Number(transfer.expiresAt) <= stamp) return false;

  const sourceLock = await acquireOwnerPageLock(transfer.sourceId);
  if (!sourceLock) return false;
  const destinationLock = await acquireOwnerPageLock(userId);
  if (!destinationLock) {
    await releaseOwnerPageLock(sourceLock);
    return false;
  }
  try {
    const sourcePages = await db.select().from(richPages)
      .where(eq(richPages.ownerId, Number(transfer.sourceId))).all();
    const destinationPages = await db.select().from(richPages)
      .where(eq(richPages.ownerId, Number(userId))).all();
    if (!sourcePages.length) throw new Error('TRANSFER_SOURCE_EMPTY');

    const entitlement = await getEditorEntitlement(userId);
    const pageLimit = safePlanLimit(entitlement, 'pages');
    if (pageLimit != null && sourcePages.length > pageLimit) throw new Error('TRANSFER_DESTINATION_LIMIT');

    const sourceSnapshot = clone(sourcePages.map(page => ({ ...page, ownerId: Number(transfer.sourceId) })));
    const destinationSnapshot = clone(destinationPages.map(page => ({ ...page, ownerId: Number(userId) })));
    for (const page of sourceSnapshot) {
      assertReservedPageIdentity(Number(userId), page.pageId, page.title);
    }
    for (const page of destinationSnapshot) {
      assertReservedPageIdentity(Number(userId), page.pageId, page.title);
    }

    await db.delete(richPages).where(eq(richPages.ownerId, Number(userId))).run();
    await db.delete(richPages).where(eq(richPages.ownerId, Number(transfer.sourceId))).run();
    for (const page of sourceSnapshot) {
      await db.insert(richPages).values({ ...clone(page), ownerId: Number(userId), revision: Math.max(1, Number(page.revision || 1)) }).run();
    }

    await db.update(pageBackupTransfers).set({
      status: 'completed',
      sourceSnapshot,
      destinationSnapshot,
      confirmedAt: stamp,
      recoveryExpiresAt: stamp + 18000,
    }).where(eq(pageBackupTransfers.code, transferCode)).run();

    const recovery = stamp + 18000;
    const locale = resolveLanguage(languageCode);
    await api.sendMessage({
      chat_id: Number(transfer.sourceId),
      text: locale === 'ar'
        ? 'تم نقل صفحاتك إلى حساب آخر. لديك 5 ساعات لاستعادة الصفحات للحسابين قبل الانتقال النهائي.'
        : 'Your pages were transferred to another account. You have 5 hours to restore both accounts.',
      reply_markup: { inline_keyboard: [[
        { text: locale === 'ar' ? 'استعادة حسابين' : 'Restore both accounts', callback_data: 'r:ptransferrestore:' + transferCode, style: 'success' },
      ]] },
    });
    await api.sendMessage({
      chat_id: chatId,
      text: locale === 'ar'
        ? 'اكتمل النقل. استبدلت صفحات حسابك الأصلي بصفحات الحساب السابق.'
          + '\nلديك 5 ساعات لاستعادة حسابين قبل التخلص النهائي.'
        : 'Transfer complete. Your old pages were replaced by the source account pages.'
          + '\nBoth accounts can be restored within 5 hours.',
      reply_markup: { inline_keyboard: [[
        { text: locale === 'ar' ? 'استعادة حسابين' : 'Restore both accounts', callback_data: 'r:ptransferrestore:' + transferCode, style: 'success' },
      ]] },
    });
    return true;
  } catch (error) {
    if (error?.message === 'TRANSFER_DESTINATION_LIMIT') throw error;
    throw error;
  } finally {
    await releaseOwnerPageLock(destinationLock);
    await releaseOwnerPageLock(sourceLock);
  }
}

async function restoreBackupTransfer(userId, code) {
  const transfer = await getTransfer(code);
  if (!transfer || transfer.status !== 'completed'
    || ![Number(transfer.sourceId), Number(transfer.destinationId)].includes(Number(userId))) return false;
  const stamp = nowSeconds();
  if (!Number(transfer.recoveryExpiresAt) || Number(transfer.recoveryExpiresAt) <= stamp) return false;

  const sourceLock = await acquireOwnerPageLock(transfer.sourceId);
  if (!sourceLock) return false;
  const destinationLock = await acquireOwnerPageLock(transfer.destinationId);
  if (!destinationLock) {
    await releaseOwnerPageLock(sourceLock);
    return false;
  }
  try {
    await db.delete(richPages).where(eq(richPages.ownerId, Number(transfer.sourceId))).run();
    await db.delete(richPages).where(eq(richPages.ownerId, Number(transfer.destinationId))).run();
    for (const page of transfer.sourceSnapshot || []) {
      assertReservedPageIdentity(Number(transfer.sourceId), page.pageId, page.title);
      await db.insert(richPages).values({ ...clone(page), ownerId: Number(transfer.sourceId) }).run();
    }
    for (const page of transfer.destinationSnapshot || []) {
      assertReservedPageIdentity(Number(transfer.destinationId), page.pageId, page.title);
      await db.insert(richPages).values({ ...clone(page), ownerId: Number(transfer.destinationId) }).run();
    }
    await db.update(pageBackupTransfers).set({ status: 'restored' }).where(eq(pageBackupTransfers.code, code)).run();
    return true;
  } finally {
    await releaseOwnerPageLock(destinationLock);
    await releaseOwnerPageLock(sourceLock);
  }
}

function draftSnapshot(session) {
  return {
    blocks: clone(session?.blocks || []),
    messageButtons: clone(session?.messageButtons || []),
    buttonsPerRow: Number(session?.buttonsPerRow || 1),
    buttonsAlign: String(session?.buttonsAlign || 'center'),
    currentPageId: session?.currentPageId ?? null,
    currentPageTitle: session?.currentPageTitle ?? null,
  };
}

function sameDraft(left, right) {
  return JSON.stringify(draftSnapshot(left)) === JSON.stringify(draftSnapshot(right));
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

async function getPage(pageId) {
  return db.select().from(richPages)
    .where(eq(richPages.pageId, String(pageId || ''))).get();
}

async function ownerPageCount(ownerId) {
  return db.$count(richPages, eq(richPages.ownerId, Number(ownerId)));
}

async function allocatePageId() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = pageCode();
    if (!await getPage(id)) return id;
  }
  throw new Error('could not allocate a unique page id');
}

export async function persistPage(userId, title, session, existingId = null, { expectedRevision = null } = {}) {
  // Saved pages can be edited only when their stored content fits the current verified plan.
  async function assertQuota(previousBlocks = null) {
    const entitlement = await getEditorEntitlement(userId);
    const limit = validateEditorLimits(session.blocks || [], userId, { previousBlocks, entitlement });
    if (!limit.ok) {
      const error = new Error('EDITOR_LIMIT');
      error.editorLimit = limit;
      throw error;
    }
  }

  const ownerLock = await acquireOwnerPageLock(userId);
  if (!ownerLock) {
    const error = new Error('PAGE_BUSY');
    error.pageBusy = true;
    throw error;
  }
  try {
  const cleanedTitle = String(title || '').trim().slice(0, 64) || 'Untitled page';
  await assertUniquePageTitle(userId, cleanedTitle, existingId);
  let stamp = nowSeconds();
  if (existingId) {
    const existing = await getPage(existingId);
    if (!existing || Number(existing.ownerId) !== Number(userId)) return null;
    if (expectedRevision != null && Number(existing.revision || 1) !== Number(expectedRevision)) {
      if (existing.title === cleanedTitle && isSavedPageUnchanged(existing, session)) return String(existingId);
      throw new Error('PAGE_CONFLICT');
    }
    const entitlement = await getEditorEntitlement(userId);
    if (isLegacySavedPage(existing, userId, entitlement)) {
      if (String(existing.title || '') === cleanedTitle
          && isSavedPageUnchanged(existing, session)) return String(existingId);
      const error = new Error('LEGACY_PAGE_READ_ONLY');
      error.code = 'LEGACY_PAGE_READ_ONLY';
      throw error;
    }
    await assertQuota();
    stamp = Math.max(stamp, Number(existing.updatedAt || 0) + 1);
    const revision = Math.max(1, Number(existing.revision || 1)) + 1;
    const changed = await db.update(richPages).set({
      title: cleanedTitle,
      blocks: clone(session.blocks || []),
      buttons: clone(session.messageButtons || []),
      buttonsPerRow: Math.max(1, Math.min(8, Number(session.buttonsPerRow || 1))),
      buttonsAlign: String(session.buttonsAlign || 'center'),
      updatedAt: stamp,
      revision,
      syncSeq: Number(existing.syncSeq || 0),
    }).where(and(
      eq(richPages.pageId, String(existingId)),
      eq(richPages.ownerId, Number(userId)),
      eq(richPages.revision, Number(existing.revision || 1)),
    )).returning({ pageId: richPages.pageId }).run();
    if (!Array.isArray(changed) || !changed.length) {
      const error = new Error('PAGE_CONFLICT');
      error.pageBusy = true;
      throw error;
    }
    return String(existingId);
  }

  await assertQuota();
    const pageLimit = safePlanLimit(await getEditorEntitlement(userId), 'pages');
    if (pageLimit != null && await ownerPageCount(userId) >= pageLimit) {
      const error = new Error('PAGE_LIMIT');
      error.pageLimit = true;
      throw error;
    }
    const id = await allocatePageId();
    await db.insert(richPages).values({
      pageId: id,
      ownerId: Number(userId),
      title: cleanedTitle,
      blocks: clone(session.blocks || []),
      buttons: clone(session.messageButtons || []),
      buttonsPerRow: Math.max(1, Math.min(8, Number(session.buttonsPerRow || 1))),
      buttonsAlign: String(session.buttonsAlign || 'center'),
      visibility: 'private',
      createdAt: stamp,
      updatedAt: stamp,
      quotaVersion:2,
      revision:1,
      syncSeq:0,
    }).run();
    return id;
  } finally {
    await releaseOwnerPageLock(ownerLock);
  }
}

async function restorePage(userId, pageId, snapshot) {
  if (!snapshot || Number(snapshot.ownerId) !== Number(userId)) return false;
  const ownerLock = await acquireOwnerPageLock(userId);
  if (!ownerLock) return false;
  try {
    if (await getPage(pageId)) return false;
    try { await assertUniquePageTitle(userId, String(snapshot.title || pageId).trim().slice(0,64), pageId); }
    catch (error) { if (error.pageNameExists) return false; throw error; }
    const pageLimit = safePlanLimit(await getEditorEntitlement(userId), 'pages');
    if (pageLimit != null && await ownerPageCount(userId) >= pageLimit) return false;
    const blocks = clone(snapshot.blocks || []);
    // Restoring the exact server-held deleted snapshot does not edit its
    // content. Quotas apply only if the restored page is subsequently edited.
    // Telegram's transport limits still apply whenever it is published.
    const stamp = nowSeconds();
    await db.insert(richPages).values({
      pageId: String(pageId),
      ownerId: Number(userId),
      title: String(snapshot.title || pageId).trim().slice(0, 64),
      blocks,
      buttons: clone(snapshot.buttons || []),
      buttonsPerRow: Number(snapshot.buttonsPerRow || 1),
      buttonsAlign: String(snapshot.buttonsAlign || 'center'),
      visibility: snapshot.visibility === 'everyone' ? 'everyone' : 'private',
      createdAt: Number(snapshot.createdAt || stamp),
      updatedAt: stamp,
      quotaVersion: Math.max(1, Number(snapshot.quotaVersion || 1)),
      revision:Math.max(1, Number(snapshot.revision || 1)) + 1,
      syncSeq:Number(snapshot.syncSeq || 0),
    }).run();
    return true;
  } finally {
    await releaseOwnerPageLock(ownerLock);
  }
}

async function sendPrompt(userId, chatId, text) {
  const sent = await api.sendMessage({ chat_id: chatId, text });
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

async function clearPromptAndInput(session, message) {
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

async function editSavedPanel(userId, session, code, notice = null) {
  const chatId = session?.managementChatId || session?.chatId;
  const messageId = session?.managementMessageId;
  if (!chatId) return;

  const currentPage = session?.currentPageId
    ? await getPage(session.currentPageId)
    : null;
  const dashboard = currentPage && Number(currentPage.ownerId) === Number(userId)
    ? {
        ...session,
        pageVisibility: currentPage.visibility === 'everyone' ? 'everyone' : 'private',
      }
    : session;
  const richMessage = editorDashboardRichMessage(dashboard, code, notice);
  const replyMarkup = buildEditorKeyboard(session, code);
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
      const reason = String(error?.description || error?.message || error).toLowerCase();
      if (reason.includes('message is not modified')) return;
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
}

function requestedPageIndex(data) {
  if (data === 'r:pages') return 0;
  const raw = Number.parseInt(String(data || '').split(':').at(-1), 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 0;
}

export async function handleEditorPageCallback(query) {
  if (query?.from && !query.from.language_code) {
    query.from.language_code = await resolveUserLanguage(query.from);
  }
  const data = String(query?.data || '');
  if (!query?.from?.id) return false;
  const code = languageCode(query);
  const c = copy(code);
  const groupChat = ['group', 'supergroup'].includes(
    String(query?.message?.chat?.type || ''),
  );

  if (data === 'r:pages' || data.startsWith('r:pages:') || data.startsWith('r:presults:')) {
    const rendered = await renderPagesScreen(
      query.from.id,
      code,
      requestedPageIndex(data),
      {
        resetSearch: data === 'r:pages',
        fallbackChatId: query.message?.chat?.id,
        fallbackMessageId: query.message?.message_id,
        hideCodes: groupChat,
      },
    );
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      ...(rendered ? {} : { text: emptyPagesText(code), show_alert: true }),
    });
    return true;
  }

  if (data === 'r:pbackup') {
    if (groupChat) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: c.invalid, show_alert: true });
      return true;
    }
    const transferCode = await createBackupTransfer(query.from.id, query.message?.chat?.id, code);
    const publicCode = '/tp' + transferCode;
    const locale = resolveLanguage(code);
    await editCallbackMessage(query, {
      rich_message: {
        is_rtl: locale === 'ar',
        blocks: [{
          type: 'paragraph',
          text: locale === 'ar'
            ? 'نسخ احتياطي للصفحات المحفوظة\n\nاضغط زر النسخ الاحتياطي لنسخ الأمر، ثم أرسله للحساب الذي تريد نقل الصفحات إليه.'
            : 'Saved pages backup\n\nPress the backup button to copy the command, then send it to the account that should receive the pages.',
        }, {
          type: 'divider',
        }, {
          type: 'buttons',
          buttons: [{
            text: 'نسخ احتياطي',
            copy_text: { text: publicCode },
            style: 'primary',
          }, {
            text: 'معلومات',
            callback_data: 'r:pbackupinfo',
          }],
          align: 'right',
        }],
      },
      reply_markup: { inline_keyboard: [[{ text: c.back || (locale === 'ar' ? 'رجوع' : 'Back'), callback_data: 'r:pages:0' }]] },
    });
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data === 'r:pbackupinfo') {
    const locale = resolveLanguage(code);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: locale === 'ar'
        ? 'نسخ احتياطي ينقل صفحاتك لحساب آخر. انسخ الأمر وأرسله للحساب المستلم. يتطلب تأكيداً، ويحفظ حسابين للاستعادة لمدة خمس ساعات.'
        : 'Backup transfer moves your pages to another account. Copy the command and send it to the receiving account. It requires confirmation and keeps both accounts recoverable for five hours.',
      show_alert: true,
    });
    return true;
  }

  if (data.startsWith('r:ptransferconfirm:')) {
    const transferCode = data.slice('r:ptransferconfirm:'.length);
    try {
      const completed = await completeBackupTransfer(query.from.id, query.message?.chat?.id, transferCode, code);
      if (!completed) {
        await api.answerCallbackQuery({ callback_query_id: query.id, text: c.invalid, show_alert: true });
        return true;
      }
      await api.answerCallbackQuery({ callback_query_id: query.id, text: resolveLanguage(code) === 'ar' ? 'تم النقل.' : 'Transfer complete.' });
    } catch (error) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: error?.message === 'TRANSFER_DESTINATION_LIMIT'
          ? (resolveLanguage(code) === 'ar' ? 'عدد الصفحات يتجاوز حد حسابك الحالي.' : 'The source page count exceeds your account limit.')
          : c.invalid,
        show_alert: true,
      });
    }
    return true;
  }

  if (data.startsWith('r:ptransfercancel:')) {
    const transferCode = data.slice('r:ptransfercancel:'.length);
    const transfer = await getTransfer(transferCode);
    if (transfer && transfer.status === 'awaiting_confirmation'
      && Number(transfer.destinationId) === Number(query.from.id)) {
      await db.update(pageBackupTransfers).set({ status: 'canceled' })
        .where(eq(pageBackupTransfers.code, transferCode)).run();
    }
    await api.answerCallbackQuery({ callback_query_id: query.id, text: resolveLanguage(code) === 'ar' ? 'تم الإلغاء.' : 'Canceled.' });
    return true;
  }

  if (data.startsWith('r:ptransferrestore:')) {
    const transferCode = data.slice('r:ptransferrestore:'.length);
    const restored = await restoreBackupTransfer(query.from.id, transferCode);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: restored
        ? (resolveLanguage(code) === 'ar' ? 'استعيدت الصفحات للحسابين.' : 'Both accounts were restored.')
        : (resolveLanguage(code) === 'ar' ? 'لم تعد نافذة الاستعادة متاحة.' : 'The recovery window is no longer available.'),
      show_alert: !restored,
    });
    return true;
  }

  if (data === 'r:psearch') {
    const session = await loadEditorSession(query.from.id);
    if (!session || !query.message?.chat?.id) return false;
    await updateEditorSession(query.from.id, {
      state: 'searching_page',
    });
    await sendPrompt(query.from.id, query.message.chat.id, pagesCopy(code).searchPrompt);
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data === 'r:psort') {
    const session = await loadEditorSession(query.from.id);
    if (!session || !query.message?.chat?.id || !query.message?.message_id) return false;
    await editCallbackMessage(query, {
      text: pagesCopy(code).sortText,
      reply_markup: buildPageSortKeyboard(String(session.pagesSortMode || 'updated'), code),
    });
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:psortset:')) {
    const mode = data.slice('r:psortset:'.length);
    if (!['updated', 'newest', 'oldest', 'title'].includes(mode)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: c.invalid,
        show_alert: true,
      });
      return true;
    }
    await updateEditorSession(query.from.id, { pagesSortMode: mode });
    await renderPagesScreen(
      query.from.id,
      code,
      0,
      {
        fallbackChatId: query.message?.chat?.id,
        fallbackMessageId: query.message?.message_id,
      },
    );
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: pagesCopy(code).sortDone,
    });
    return true;
  }

  if (data === 'r:savepage' || data === 'r:syncpage') {
    const session = await loadEditorSession(query.from.id);
    if (!session) return false;
    if (!Array.isArray(session.blocks) || !session.blocks.length) {
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:c.noBlocks,
        show_alert:true,
      });
      return true;
    }

    const existingId = String(session.currentPageId || '');
    if (!existingId) {
      await updateEditorSession(query.from.id, {
        state:'saving_page_name',
        blockScrollEnabled:0,
      });
      await sendPrompt(query.from.id, query.message.chat.id, c.sendName);
      await api.answerCallbackQuery({ callback_query_id:query.id });
      return true;
    }

    const result = await syncSavedEditorPage(query.from.id);
    if (result.status === 'missing') {
      await updateEditorSession(query.from.id, {
        currentPageId:null,
        currentPageTitle:null,
        state:'saving_page_name',
        blockScrollEnabled:0,
      });
      await sendPrompt(query.from.id, query.message.chat.id, c.originalMissingPrompt);
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:c.originalMissing,
        show_alert:true,
      });
      return true;
    }

    if (result.status === 'expired' || result.status === 'invalid') {
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:c.expired,
        show_alert:true,
      });
      return true;
    }
    if (result.status === 'legacy_read_only') {
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:resolveLanguage(code)==='ar'
          ? 'هذه الصفحة تتجاوز حدود باقتك الحالية؛ تگدر تنشرها كما هي، وللتعديل تحتاج باقة تناسب محتواها.'
          : 'This saved page exceeds your active plan. Upgrade to edit; publishing unchanged remains allowed.',
        show_alert:true,
      });
      return true;
    }
    if (result.status === 'quota_exceeded') {
      await api.answerCallbackQuery({
        callback_query_id:query.id,
        text:limitText(result.limit,code),
        show_alert:true,
      });
      return true;
    }

    await api.answerCallbackQuery({
      callback_query_id:query.id,
      text:result.changed ? c.syncedToast : c.alreadySyncedToast,
      ...(result.changed ? {} : { show_alert:true }),
    });
    return true;
  }

  if (data.startsWith('r:prename:')) {
    const parts = data.split(':');
    const pageId = parts[2] || '';
    const pageIndex = Math.max(0, Number.parseInt(parts[3] || '0', 10) || 0);
    const page = await getPage(pageId);
    if (!page || Number(page.ownerId) !== Number(query.from.id)) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: c.missing, show_alert: true });
      return true;
    }
    if (isLegacySavedPage(page, query.from.id, await getEditorEntitlement(query.from.id))) {
      await api.answerCallbackQuery({ callback_query_id:query.id,
        text:resolveLanguage(code)==='ar'
          ? 'هذه الصفحة تتجاوز حدود باقتك الحالية؛ تگدر تنشرها كما هي، وللتعديل تحتاج باقة أعلى.'
          : 'This page is over your plan quota. Publishing unchanged is allowed; upgrade to edit.',
        show_alert:true });
      return true;
    }
    await updateEditorSession(query.from.id, {
      state: 'renaming_page',
      renamePageId: pageId,
      pagesPageIndex: pageIndex,
    });
    await sendPrompt(query.from.id, query.message.chat.id, c.renamePrompt(page.title || pageId));
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:pdelete:')) {
    const parts = data.split(':');
    const pageId = parts[2] || '';
    const pageIndex = Math.max(0, Number.parseInt(parts[3] || '0', 10) || 0);
    const page = await getPage(pageId);
    if (!page || Number(page.ownerId) !== Number(query.from.id)) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: c.missing, show_alert: true });
      return true;
    }
    await editCallbackMessage(query, {
      text: c.deleteConfirm(page.title || pageId),
      reply_markup: buildPageDeleteConfirmationKeyboard(pageId, pageIndex, code),
    });
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return true;
  }

  if (data.startsWith('r:pdeleteok:')) {
    const parts = data.split(':');
    const pageId = parts[2] || '';
    const pageIndex = Math.max(0, Number.parseInt(parts[3] || '0', 10) || 0);
    const page = await getPage(pageId);
    if (!page || Number(page.ownerId) !== Number(query.from.id)) {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: c.missing, show_alert: true });
      return true;
    }
    const session = await loadEditorSession(query.from.id);
    if (!session) return false;
    const wasCurrent = String(session.currentPageId || '') === pageId;
    await db.delete(richPages).where(eq(richPages.pageId, pageId)).run();
    if (wasCurrent) await rememberEditorState(query.from.id, session);
    await updateEditorSession(query.from.id, {
      ...(wasCurrent ? { currentPageId: null, currentPageTitle: null } : {}),
      deletedPageId: pageId,
      deletedPageSnapshot: clone(page),
      deletedPageIndex: pageIndex,
      deletedPageWasCurrent: wasCurrent ? 1 : 0,
    });
    await editCallbackMessage(query, {
      text: c.deletedRecoverable,
      reply_markup: buildPageRestoreKeyboard(pageIndex, code),
    });
    await api.answerCallbackQuery({ callback_query_id: query.id, text: c.deleted });
    return true;
  }

  if (data === 'r:prestore') {
    const session = await loadEditorSession(query.from.id);
    if (!session) return false;
    const pageId = String(session.deletedPageId || '');
    const snapshot = session.deletedPageSnapshot;
    if (!pageId || !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: c.restoreUnavailable,
        show_alert: true,
      });
      return true;
    }
    if (!await restorePage(query.from.id, pageId, snapshot)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: c.restoreUnavailable,
        show_alert: true,
      });
      return true;
    }
    const wasCurrent = Boolean(session.deletedPageWasCurrent);
    if (wasCurrent) await rememberEditorState(query.from.id, session);
    const pageIndex = Math.max(0, Number(session.deletedPageIndex || 0));
    await updateEditorSession(query.from.id, {
      ...(wasCurrent ? {
        currentPageId: pageId,
        currentPageTitle: String(snapshot.title || pageId),
      } : {}),
      deletedPageId: null,
      deletedPageSnapshot: null,
      deletedPageIndex: null,
      deletedPageWasCurrent: null,
    });
    await renderPagesScreen(
      query.from.id,
      code,
      pageIndex,
      {
        fallbackChatId: query.message?.chat?.id,
        fallbackMessageId: query.message?.message_id,
        saved: true,
      },
    );
    await api.answerCallbackQuery({ callback_query_id: query.id, text: c.restored });
    return true;
  }

  if (data.startsWith('r:pvisibility:')) {
    const [, , pageId, target] = data.split(':');
    const page = await getPage(pageId);
    if (!page || Number(page.ownerId) !== Number(query.from.id)
      || !['private', 'everyone'].includes(target)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: resolveLanguage(code) === 'ar' ? 'تعذر فتح الصفحة.' : 'This page is unavailable.',
        show_alert: true,
      });
      return true;
    }

    const current = page.visibility === 'everyone' ? 'everyone' : 'private';
    if (current === target) {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      return true;
    }

    const changed = await db.update(richPages).set({
      visibility: target,
    }).where(and(
      eq(richPages.pageId, String(pageId)),
      eq(richPages.ownerId, Number(query.from.id)),
    )).returning({ pageId: richPages.pageId }).run();
    if (!Array.isArray(changed) || !changed.length) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: resolveLanguage(code) === 'ar' ? 'تعذر فتح الصفحة.' : 'This page is unavailable.',
        show_alert: true,
      });
      return true;
    }

    const session = await loadEditorSession(query.from.id, { touch: false });
    if (String(session?.currentPageId || '') === String(pageId)) {
      await editCallbackMessage(query, {
        rich_message: editorDashboardRichMessage({
          ...session,
          pageVisibility: target,
        }, code),
        reply_markup: buildEditorKeyboard(session, code),
      });
    }
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: resolveLanguage(code) === 'ar'
        ? target === 'everyone' ? 'أصبحت الصفحة للجميع.' : 'أصبحت الصفحة خاصة.'
        : target === 'everyone' ? 'Page is now public.' : 'Page is now private.',
    });
    return true;
  }

  if (data.startsWith('r:pageopen:')) {
    const session = await loadEditorSession(query.from.id);
    if (!session) return false;
    const pageId = data.slice('r:pageopen:'.length);
    const page = await getPage(pageId);
    if (!page || Number(page.ownerId) !== Number(query.from.id)) {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: c.missing,
        show_alert: true,
      });
      return true;
    }

    const next = {
      blocks: clone(page.blocks || []),
      messageButtons: clone(page.buttons || []),
      buttonsPerRow: Number(page.buttonsPerRow || 1),
      buttonsAlign: String(page.buttonsAlign || 'center'),
      currentPageId: String(pageId),
      currentPageTitle: String(page.title || pageId),
    };
    if (!sameDraft(session, next)) await rememberEditorState(query.from.id, session);
    const pageChanged = String(session.currentPageId || '') !== String(pageId);
    const updated = await updateEditorSession(query.from.id, {
      ...next,
      state: 'managing',
      currentBlockId: null,
      currentButtonId: null,
      blockScrollEnabled: 1,
      ...(pageChanged ? { blockScrollOffset: 0 } : {}),
      managementChatId: query.message?.chat?.id || session.managementChatId,
      managementMessageId: query.message?.message_id || session.managementMessageId,
    });

    if (query.message?.chat?.id && query.message?.message_id) {
      await editCallbackMessage(query, {
        rich_message: editorDashboardRichMessage({
          ...updated,
          pageVisibility: page.visibility === 'everyone' ? 'everyone' : 'private',
        }, code),
        reply_markup: buildEditorKeyboard(updated, code),
      });
    }
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: c.opened,
    });
    return true;
  }

  return false;
}

async function receiveSaveName(message, session, code) {
  const userId = message.from.id;
  const c = copy(code);
  const title = typeof message.text === 'string' ? message.text.trim() : '';
  if (!title) {
    await api.sendMessage({ chat_id: message.chat.id, text: c.badName });
    return true;
  }
  if (title.length > 64) {
    await api.sendMessage({ chat_id: message.chat.id, text: c.longName });
    return true;
  }
  if (!Array.isArray(session.blocks) || !session.blocks.length) {
    await deleteEditorSession(userId);
    await api.sendMessage({ chat_id: message.chat.id, text: c.expired });
    return true;
  }

  const mutationLock = await acquireEditorMutationLock(userId);
  if (!mutationLock) return true;
  try {
    const latest = await loadEditorSession(userId);
    if (!latest || latest.state !== 'saving_page_name') return true;
    const existingId = latest.currentPageId || null;
    let id;
    try {
      id = await persistPage(userId, title, latest, existingId);
      if (!id) {
        id = await persistPage(userId, title, { ...latest, currentPageId: null }, null);
      }
    } catch (error) {
      if (error?.pageNameExists) {
        await api.sendMessage({chat_id:message.chat.id,text:withSupportContact(resolveLanguage(code)==='ar'
          ? 'عندك صفحة ثانية بنفس الاسم. اختار اسم مختلف.'
          : 'You already have another page with this name. Choose a different name.')});
        return true;
      }
      if (error?.editorLimit) {
        await api.sendMessage({ chat_id: message.chat.id, text: limitText(error.editorLimit, code) });
        return true;
      }
      if (error?.code === 'LEGACY_PAGE_READ_ONLY') {
        await api.sendMessage({chat_id:message.chat.id,text:withSupportContact(resolveLanguage(code)==='ar'
          ? 'الصفحة تتجاوز حدود باقتك الحالية؛ متاحة للنشر كما هي، لكن تعديلها يتطلب باقة تسمح بحجمها.'
          : 'This page exceeds your active plan. You may republish unchanged; editing requires an eligible plan.')});
        return true;
      }

      if (error?.pageLimit || error?.pageBusy) {
        await clearPromptAndInput(latest, message);
        const restored = await updateEditorSession(userId, {
          state: 'managing',
          blockScrollEnabled: 1,
          addPromptChatId: null,
          addPromptMessageId: null,
        });
        const quota=error?.pageBusy
          ? withSupportContact(resolveLanguage(code)==='ar'?'الصفحة مشغولة حالياً، جرّب مرة ثانية.':'The page is busy. Try again.')
          : t(resolveLanguage(code),'pages.limit_reached',{
              limit:safePlanLimit(await getEditorEntitlement(userId),'pages')??MAX_SAVED_PAGES,
            });
        await api.sendMessage({ chat_id: message.chat.id, text: quota });
        await editSavedPanel(userId, restored, code, quota);
        return true;
      }
      throw error;
    }

    await rememberEditorState(userId, latest);
    await clearPromptAndInput(latest, message);
    const updated = await updateEditorSession(userId, {
      state: 'managing',
      currentPageId: String(id),
      currentPageTitle: title,
      blockScrollEnabled: 1,
      addPromptChatId: null,
      addPromptMessageId: null,
    });

    await api.sendMessage({
      chat_id: message.chat.id,
      text: c.savedMessage(id, existingId === id, message.chat?.type === 'private'),
    });
    await editSavedPanel(userId, updated, code, c.savedNotice(title));
    return true;
  } finally {
    await releaseEditorMutationLock(mutationLock);
  }
}

async function receiveRename(message, session, code) {
  const userId = message.from.id;
  const c = copy(code);
  const title = typeof message.text === 'string' ? message.text.trim() : '';
  if (!title) {
    await api.sendMessage({ chat_id: message.chat.id, text: c.badName });
    return true;
  }
  if (title.length > 64) {
    await api.sendMessage({ chat_id: message.chat.id, text: c.longName });
    return true;
  }
  const pageId = String(session.renamePageId || '');
  const page = await getPage(pageId);
  if (!page || Number(page.ownerId) !== Number(userId)) {
    await updateEditorSession(userId, { state: 'managing', renamePageId: null });
    await api.sendMessage({ chat_id: message.chat.id, text: c.missing });
    return true;
  }

  if (isLegacySavedPage(page, userId, await getEditorEntitlement(userId))) {
    await updateEditorSession(userId, { state:'managing', renamePageId:null });
    await api.sendMessage({chat_id:message.chat.id,text:resolveLanguage(code)==='ar'
      ? 'هذه الصفحة تتجاوز حدود باقتك الحالية؛ تگدر تنشرها كما هي، لكن تغيير اسمها أو محتواها يتطلب باقة أعلى.'
      : 'This page exceeds your plan quota. A qualifying plan is required to rename or edit it.'});
    return true;
  }
  const ownerLock = await acquireOwnerPageLock(userId);
  if (!ownerLock) {
    await api.sendMessage({chat_id:message.chat.id,text:code==='ar'?'الصفحات مشغولة حالياً، جرّب مرة ثانية.':'Pages are busy. Try again.'});
    return true;
  }
  try {
    await assertUniquePageTitle(userId, title, pageId);
  const renameRevision = Math.max(1, Number(page.revision || 1)) + 1;
  const renamedAt = Math.max(nowSeconds(), Number(page.updatedAt || 0) + 1);
  const renamedRows=await db.update(richPages).set({
    title,
    updatedAt: renamedAt,
    revision:renameRevision,
    syncSeq:Number(page.syncSeq || 0),
  }).where(and(eq(richPages.pageId,pageId),
    eq(richPages.ownerId,Number(userId)),
    eq(richPages.revision,Number(page.revision||1))))
    .returning({pageId:richPages.pageId}).run();
  if(!Array.isArray(renamedRows)||!renamedRows.length){
    await api.sendMessage({chat_id:message.chat.id,
      text:code==='ar'?'الصفحة تغيرت بوقت ثاني. افتحها من جديد قبل تعديل الاسم.':'Page changed. Reopen it before renaming.'});
    return true;
  }
  const draftChanged = String(session.currentPageId || '') === pageId
    && String(session.currentPageTitle || '') !== title;
  if (draftChanged) await rememberEditorState(userId, session);
  await clearPromptAndInput(session, message);
  await updateEditorSession(userId, {
    state: 'managing',
    renamePageId: null,
    ...(draftChanged ? { currentPageTitle: title } : {}),
  });
  await renderPagesScreen(
    userId,
    code,
    Number(session.pagesPageIndex || 0),
    {
      fallbackChatId: message.chat.id,
      saved: true,
    },
  );
  return true;
  } catch (error) {
    if (!error.pageNameExists) throw error;
    await api.sendMessage({chat_id:message.chat.id,text:code==='ar'
      ? 'عندك صفحة ثانية بنفس الاسم. اختار اسم مختلف.'
      : 'You already have another page with this name. Choose a different name.'});
    return true;
  } finally { await releaseOwnerPageLock(ownerLock); }
}

async function receiveSearch(message, session, code) {
  const query = typeof message.text === 'string' ? message.text.trim() : '';
  if (!query) {
    await api.sendMessage({ chat_id: message.chat.id, text: pagesCopy(code).searchInvalid });
    return true;
  }
  const value = query.toLocaleLowerCase() === '/all' ? '' : query.slice(0, 64);
  await clearPromptAndInput(session, message);
  await updateEditorSession(message.from.id, {
    state: 'managing',
    pagesSearchQuery: value,
  });
  await renderPagesScreen(
    message.from.id,
    code,
    0,
    { fallbackChatId: message.chat.id, saved: true },
  );
  return true;
}

export async function handleEditorPageMessage(message) {
  if (message?.from && !message.from.language_code) {
    message.from.language_code = await resolveUserLanguage(message.from);
  }
  const userId = message?.from?.id;
  if (!userId) return false;
  const code = languageCode(message);

  const transferCode = parseBackupTransferCode(message.text);
  if (transferCode) {
    return previewBackupTransfer(userId, message.chat.id, transferCode, code);
  }

  const session = await loadEditorSession(userId);
  if (!session) return false;
  if (session.state === 'saving_page_name') {
    return receiveSaveName(message, session, code);
  }
  if (session.state === 'renaming_page') {
    return receiveRename(message, session, code);
  }
  if (session.state === 'searching_page') {
    return receiveSearch(message, session, code);
  }
  return false;
}
