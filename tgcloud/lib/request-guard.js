import { isDeveloper } from 'lib/developer-access';
import { api, db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import {
  developerStates,
  editorSessions,
  processedUpdates,
  requestWindows,
} from 'schema';
import { recordOperation } from 'lib/usage-stats';
import { EDITOR_SESSION_TTL_SECONDS } from 'lib/editor-blocks';
import { resolveUserLanguage, t } from 'lib/i18n';

const IDEMPOTENCY_TTL_SECONDS = 15 * 60;
const RATE_WINDOW_SECONDS = 10;
const MINIAPP_ENDPOINT_GLOBAL_LIMIT = 120;
// Keep 20 global slots available to page writes when other actions reach their cap.
const MINIAPP_ENDPOINT_WRITE_RESERVE = 20;
const MINIAPP_ENDPOINT_OTHER_LIMIT =
  MINIAPP_ENDPOINT_GLOBAL_LIMIT - MINIAPP_ENDPOINT_WRITE_RESERVE;
const MINIAPP_PRIORITY_WRITE_ACTIONS = new Set([
  'create',
  'save',
  'delete',
  'publish',
]);

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function nowMilliseconds() {
  return Date.now();
}

function updateIdValue(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export async function claimUpdate(updateId) {
  const id = updateIdValue(updateId);
  if (id == null) return true;
  const stamp = nowSeconds();
  await db.delete(processedUpdates)
    .where(lt(processedUpdates.expiresAt, stamp))
    .run();
  const rows = await db.insert(processedUpdates).values({
    updateId: id,
    expiresAt: stamp + IDEMPOTENCY_TTL_SECONDS,
  }).onConflictDoNothing({
    target: processedUpdates.updateId,
  }).returning({
    updateId: processedUpdates.updateId,
  }).run();
  return Array.isArray(rows) && rows.length > 0;
}

export async function releaseUpdate(updateId) {
  const id = updateIdValue(updateId);
  if (id == null) return;
  await db.delete(processedUpdates)
    .where(eq(processedUpdates.updateId, id))
    .run();
}

async function allowSlidingWindow(
  key,
  limit,
  windowSeconds = RATE_WINDOW_SECONDS,
  classification = null,
) {
  const safeLimit = Math.max(1, Number(limit) || 1);
  const windowMs = Math.max(1, Number(windowSeconds) * 1000);
  const now = nowMilliseconds();
  const cutoff = now - windowMs;
  const expiresAt = Math.floor((now + windowMs) / 1000) + 1;

  await db.delete(requestWindows)
    .where(lt(requestWindows.expiresAt, nowSeconds()))
    .run();

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const row = await db.select().from(requestWindows)
      .where(eq(requestWindows.key, key)).get();

    if (!row) {
      const inserted = await db.insert(requestWindows).values({
        key,
        timestamps: classification
          ? [{ timestamp: now, kind: classification.kind }]
          : [now],
        version: 1,
        expiresAt,
      }).onConflictDoNothing({
        target: requestWindows.key,
      }).returning({
        key: requestWindows.key,
      }).run();
      if (Array.isArray(inserted) && inserted.length) return true;
      continue;
    }

    const stored = Array.isArray(row.timestamps) ? row.timestamps : [];
    const active = stored
      .map((value) => {
        if (!classification) return Number(value);
        if (value && typeof value === 'object') {
          return {
            timestamp: Number(value.timestamp),
            kind: value.kind === 'priority' ? 'priority' : 'other',
          };
        }
        // Legacy entries count against the non-priority budget during rollout.
        return { timestamp: Number(value), kind: 'other' };
      })
      .filter((value) => {
        const timestamp = classification ? value.timestamp : value;
        return Number.isFinite(timestamp) && timestamp > cutoff;
      })
      .sort((a, b) => (
        (classification ? a.timestamp : a) - (classification ? b.timestamp : b)
      ));

    const otherCount = classification?.kind === 'other'
      ? active.filter((value) => value.kind === 'other').length
      : 0;
    const classLimitReached = classification?.kind === 'other'
      && otherCount >= Number(classification.otherLimit);

    if (active.length >= safeLimit || classLimitReached) {
      if (
        active.length !== stored.length
        || Number(row.expiresAt || 0) !== expiresAt
      ) {
        await db.update(requestWindows).set({
          timestamps: active,
          version: Number(row.version || 0) + 1,
          expiresAt,
        }).where(and(
          eq(requestWindows.key, key),
          eq(requestWindows.version, Number(row.version || 0)),
        )).run();
      }
      return false;
    }

    const version = Number(row.version || 0);
    const updated = await db.update(requestWindows).set({
      timestamps: classification
        ? [...active, { timestamp: now, kind: classification.kind }]
        : [...active, now],
      version: version + 1,
      expiresAt,
    }).where(and(
      eq(requestWindows.key, key),
      eq(requestWindows.version, version),
    )).returning({
      key: requestWindows.key,
    }).run();
    if (Array.isArray(updated) && updated.length) return true;
  }

  return false;
}

function callbackRule(data) {
  const value = String(data || '');
  if (value.startsWith('dev:')) return ['developer', 5, 10];
  if (value === 'r:postsend' || value.startsWith('r:postsend:')) return ['publish', 2, 10];
  if (
    value === 'r:savepage'
    || value.startsWith('r:pdelete')
    || value.startsWith('r:prestore')
  ) {
    return ['save', 4, 10];
  }
  if (value.startsWith('r:')) return ['editor', 30, 10];
  return null;
}

async function messageRule(message) {
  const userId = Number(message?.from?.id);
  if (!Number.isSafeInteger(userId)) return null;
  const text = String(message?.text || '').trim().toLocaleLowerCase();

  const developerState = await db.select({
    state: developerStates.state,
  }).from(developerStates).where(eq(developerStates.userId, userId)).get();
  if (text.startsWith('/dev') || developerState?.state) {
    return ['developer', 3, 10];
  }

  const editorState = await db.select({
    state: editorSessions.state,
    lastActivityAt: editorSessions.lastActivityAt,
  }).from(editorSessions).where(eq(editorSessions.userId, userId)).get();

  const activeEditor = editorState
    && Number(editorState.lastActivityAt || 0) > nowSeconds() - EDITOR_SESSION_TTL_SECONDS;
  const state = activeEditor ? String(editorState.state || '') : '';
  if (state === 'saving_page_name' || state === 'renaming_page') {
    return ['save', 4, 10];
  }
  if (text.startsWith('/editor')) return ['editor', 8, 10];
  if (state) return ['editor', 30, 10];
  return null;
}

async function enforceRule(userId, rule) {
  if (isDeveloper(userId)) return true;
  if (!rule || !Number.isSafeInteger(Number(userId))) return true;
  const [scope, limit, window] = rule;
  const allowed = await allowSlidingWindow(
    scope + ':' + Number(userId),
    limit,
    window,
  );
  if (!allowed) await recordOperation('rate_limit', true);
  return allowed;
}

export async function allowBridgeRequest(senderBotId, action = 'request', ownerId = null) {
  const botId = Number(senderBotId);
  const userId = Number(ownerId);
  if (!Number.isSafeInteger(botId) || botId <= 0) return false;

  const name = String(action || 'request');
  const globalAllowed = await allowSlidingWindow(
    'miniapp_bridge:global:' + botId,
    120,
    10,
  );
  if (!globalAllowed) {
    await recordOperation('rate_limit', true);
    return false;
  }

  if (!Number.isSafeInteger(userId) || userId <= 0 || isDeveloper(userId)) return true;

  const mutation = new Set([
    'create',
    'save',
    'delete',
    'publish',
    'user_picker',
    'client_error',
  ]).has(name);
  const perUserAllowed = await allowSlidingWindow(
    'miniapp_bridge:user:' + userId + ':' + name,
    mutation ? 6 : 15,
    10,
  );
  if (!perUserAllowed) await recordOperation('rate_limit', true);
  return perUserAllowed;
}

export async function allowMiniAppEndpointRequest(ownerId, action = 'request') {
  const userId = Number(ownerId);
  if (!Number.isSafeInteger(userId) || userId <= 0) return false;

  const name = String(action || 'request');
  const isPriorityWrite = MINIAPP_PRIORITY_WRITE_ACTIONS.has(name);
  const globalAllowed = await allowSlidingWindow(
    'miniapp_endpoint:global',
    MINIAPP_ENDPOINT_GLOBAL_LIMIT,
    RATE_WINDOW_SECONDS,
    {
      kind: isPriorityWrite ? 'priority' : 'other',
      otherLimit: MINIAPP_ENDPOINT_OTHER_LIMIT,
    },
  );
  if (!globalAllowed) {
    await recordOperation('rate_limit', true);
    return false;
  }

  if (isDeveloper(userId)) return true;

  const mutation = new Set([
    'create',
    'save',
    'delete',
    'publish',
    'user_picker',
    'client_error',
    'custom_emoji_pack',
    'custom_emoji_manage',
    'custom_emoji_import',
  ]).has(name);
  const perUserLimit = name === 'custom_emoji_pack_read' ? 60 : (mutation ? 6 : 15);
  const perUserAllowed = await allowSlidingWindow(
    'miniapp_endpoint:user:' + userId + ':' + name,
    perUserLimit,
    10,
  );
  if (!perUserAllowed) await recordOperation('rate_limit', true);
  return perUserAllowed;
}

export async function allowPageLookup(userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const globalAllowed = await allowSlidingWindow('page_lookup:global', 120, 10);
  if (!globalAllowed) {
    await recordOperation('rate_limit', true);
    return false;
  }
  if (isDeveloper(id)) return true;
  const userAllowed = await allowSlidingWindow('page_lookup:user:' + id, 15, 10);
  if (!userAllowed) await recordOperation('rate_limit', true);
  return userAllowed;
}

export async function allowCallbackRequest(query) {
  const rule = callbackRule(query?.data);
  const allowed = await enforceRule(query?.from?.id, rule);
  if (allowed) return true;
  const locale = rule?.[0] === 'developer'
    ? 'ar'
    : await resolveUserLanguage(query?.from);
  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: t(locale, 'system.rate_limit'),
    show_alert: false,
  });
  return false;
}

export async function allowMessageRequest(message, { respond = true } = {}) {
  const rule = await messageRule(message);
  const allowed = await enforceRule(message?.from?.id, rule);
  if (allowed) return true;
  if (respond && message?.chat?.id) {
    const locale = rule?.[0] === 'developer'
      ? 'ar'
      : await resolveUserLanguage(message?.from);
    await api.sendMessage({
      chat_id: message.chat.id,
      text: t(locale, 'system.rate_limit'),
    });
  }
  return false;
}
