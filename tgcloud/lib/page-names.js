import { db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import { maintenanceLocks, richPages } from 'schema';
import { DEVELOPER_IDS } from 'lib/developer-access';

export const DEVELOPER_DEMO_PAGE_ID = 'AAAaj';
export const DEVELOPER_DEMO_PAGE_TITLE = 'رسالة Rich التجريبية';
export const DEVELOPER_DEMO_OWNER_ID = Number(DEVELOPER_IDS[0]) || null;

export function normalizePageTitle(value) {
  return String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

export function isDeveloperDemoPage(ownerId, pageId) {
  return DEVELOPER_DEMO_OWNER_ID !== null
    && Number(ownerId) === DEVELOPER_DEMO_OWNER_ID
    && String(pageId || '') === DEVELOPER_DEMO_PAGE_ID;
}

export function assertReservedPageIdentity(ownerId, pageId = null, title = '') {
  const isDemoPage = isDeveloperDemoPage(ownerId, pageId);
  const reservedCode = String(pageId || '').toLowerCase()
    === DEVELOPER_DEMO_PAGE_ID.toLowerCase();
  const normalizedTitle = normalizePageTitle(title).toLowerCase();
  const reservedTitle = normalizedTitle
    === normalizePageTitle(DEVELOPER_DEMO_PAGE_TITLE).toLowerCase();

  if (reservedCode && !isDemoPage) {
    const error = new Error('This page code is reserved for the Rich Customize demo page.');
    error.code = 'PAGE_CODE_RESERVED';
    error.pageCodeReserved = true;
    throw error;
  }
  if ((reservedTitle && !isDemoPage)
    || (isDemoPage && title && !reservedTitle)) {
    const error = new Error('This page name is reserved for the Rich Customize demo page.');
    error.code = 'PAGE_NAME_RESERVED';
    error.pageNameExists = true;
    error.pageNameReserved = true;
    throw error;
  }
}

export async function assertUniquePageTitle(ownerId, title, excludedPageId = null) {
  assertReservedPageIdentity(ownerId, excludedPageId, title);
  const normalized = normalizePageTitle(title);
  const rows = await db.select().from(richPages).where(eq(richPages.ownerId, Number(ownerId))).all();
  if (rows.some(row => String(row.pageId) !== String(excludedPageId || '')
    && normalizePageTitle(row.title) === normalized)) {
    const error = new Error('عندك صفحة ثانية بنفس الاسم. اختار اسم مختلف. / You already have another page with this name. Choose a different name.');
    error.code = 'PAGE_NAME_EXISTS';
    error.pageNameExists = true;
    throw error;
  }
}
export async function acquireOwnerPageLock(ownerId) {
  const stamp = Math.floor(Date.now()/1000);
  await db.delete(maintenanceLocks).where(lt(maintenanceLocks.expiresAt, stamp)).run();
  const name = 'pages:owner:' + Number(ownerId), expiresAt = stamp + 30;
  const rows = await db.insert(maintenanceLocks).values({name, expiresAt})
    .onConflictDoNothing({target:maintenanceLocks.name}).returning({name:maintenanceLocks.name}).run();
  return Array.isArray(rows) && rows.length ? {name,expiresAt} : null;
}
export async function releaseOwnerPageLock(lock) {
  if (!lock?.name) return;
  await db.delete(maintenanceLocks).where(and(
    eq(maintenanceLocks.name,lock.name),eq(maintenanceLocks.expiresAt,lock.expiresAt),
  )).run();
}
