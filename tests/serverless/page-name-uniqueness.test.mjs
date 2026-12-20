import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const source=read('tgcloud/lib/page-names.js').replace(/^import[\s\S]*?;\s*/gm,'').replace(/export /g,'');
function fixture(rows) {
  const locks=new Map();
  const db={
    select:()=>({from:()=>({where:cond=>({all:async()=>rows.filter(r=>r[cond.key]===cond.value)})})}),
    delete:()=>({where:()=>({run:async()=>{}})}),
    insert:()=>({values:v=>({onConflictDoNothing:()=>({returning:()=>({run:async()=>{
      if(locks.has(v.name))return [];locks.set(v.name,v);return [{name:v.name}];
    }})})})}),
  };
  return new Function('db','eq','and','lt','richPages','maintenanceLocks','DEVELOPER_IDS',source+';return {assertUniquePageTitle,acquireOwnerPageLock,normalizePageTitle};')(
    db,(key,value)=>({key,value}),(...x)=>x,(...x)=>x,{ownerId:'ownerId'},{name:'name',expiresAt:'expiresAt'},[8997225441]);
}
const rows=[{ownerId:1,pageId:'a',title:'دليل المستخدم'},{ownerId:2,pageId:'b',title:'دليل المستخدم'}];
test('saving duplicate or whitespace variant is rejected',async()=>{
  const f=fixture(rows);
  await assert.rejects(f.assertUniquePageTitle(1,' دليل  المستخدم '),e=>e.code==='PAGE_NAME_EXISTS');
});
test('current page and different owner are allowed; exact names only',async()=>{
  const f=fixture(rows);
  await f.assertUniquePageTitle(1,'دليل المستخدم','a');
  await f.assertUniquePageTitle(3,'دليل المستخدم');
  await f.assertUniquePageTitle(1,'دليل المستخدم الجديد');
});
test('unicode equivalent names cannot bypass duplicate detection',async()=>{
  const f=fixture([{ownerId:1,pageId:'a',title:'Café'}]);
  await assert.rejects(f.assertUniquePageTitle(1,'Cafe\u0301'),e=>e.pageNameExists);
});
test('developer demo code and title are reserved globally',async()=>{
  const full=read('tgcloud/lib/page-names.js');
  assert.match(full,/DEVELOPER_DEMO_PAGE_ID = 'AAAaj'/);
  assert.match(full,/DEVELOPER_DEMO_PAGE_TITLE = 'رسالة Rich التجريبية'/);
  assert.match(full,/reservedCode/);
  assert.match(full,/reservedTitle/);
  const source=read('tgcloud/lib/pages.js');
  assert.match(source,/ensureDeveloperDemoPage/);
  assert.match(source,/visibility: 'everyone'/);
  assert.match(source,/https:\/\/t\.me\/RichCustomizebot\?start=rn/);
});
test('owner lock serializes simultaneous bot and miniapp mutations',async()=>{
  const f=fixture([]);
  const locks=await Promise.all([f.acquireOwnerPageLock(1),f.acquireOwnerPageLock(1)]);
  assert.equal(locks.filter(Boolean).length,1);
});
test('bot save rejects before any persistence and keeps the same error code',async()=>{
  const full=read('tgcloud/lib/editor-pages.js');
  const persist=full.slice(full.indexOf('async function persistPage'),full.indexOf('async function restorePage'));
  let released=false;
  const f=fixture(rows);
  const persistPage=new Function('acquireOwnerPageLock','releaseOwnerPageLock','assertUniquePageTitle',persist+';return persistPage;')(
    async()=>({name:'lock'}),async()=>{released=true;},f.assertUniquePageTitle);
  await assert.rejects(persistPage(1,'دليل المستخدم',{blocks:[]}),e=>e.code==='PAGE_NAME_EXISTS');
  assert.equal(released,true);
});
test('rename, restore and bridge create/save use the shared guard; content sync cannot rename',()=>{
  const bot=read('tgcloud/lib/editor-pages.js'), bridge=read('tgcloud/lib/miniapp-bridge.js');
  assert.ok(bot.includes('await assertUniquePageTitle(userId, title, pageId)'));
  assert.ok(bot.includes('await assertUniquePageTitle(userId, String(snapshot.title'));
  assert.ok(bridge.includes('await assertUniquePageTitle(input.ownerId, input.title);'));
  assert.ok(bridge.includes('await assertUniquePageTitle(input.ownerId, input.title, input.pageId);'));
  assert.ok(!read('tgcloud/lib/editor-session.js').includes('    title,\n    blocks: clone(session.blocks'));
});
test('reserved demo identity is checked in backup imports and page display seeding',()=>{
  const backup=read('tgcloud/lib/backup-import.js');
  const pages=read('tgcloud/lib/pages.js');
  assert.match(backup,/assertReservedPageIdentity/);
  assert.match(pages,/ensureDeveloperDemoPage/);
  assert.match(pages,/DEVELOPER_DEMO_PAGE_ID/);
  assert.match(pages,/visibility: 'everyone'/);
});
test('developer demo page remains public to guests and editable only by the developer',()=>{
  const delivery=read('tgcloud/lib/page-delivery.js');
  const editor=read('tgcloud/lib/editor-pages.js');
  const message=read('tgcloud/handlers/message.js');
  assert.match(delivery,/page\?\.visibility === 'everyone'/);
  assert.match(editor,/Number\(page\.ownerId\) !== Number\(query\.from\.id\)/);
  assert.match(editor,/r:pvisibility:/);
  assert.match(editor,/r:prename:/);
  assert.match(editor,/r:pdelete/);
  assert.match(editor,/assertReservedPageIdentity/);
  assert.match(message,/message\?\.chat\?\.type === 'private'/);
  assert.match(message,/privatePageCode/);
  assert.match(message,/savedPageQueryResult/);
});
