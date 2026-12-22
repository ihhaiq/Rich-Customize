import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../../tgcloud/lib/page-delivery.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?;\s*/gm, '').replace(/export /g, '');
function delivery(rows) {
  const db = { select: () => ({ from: () => ({ where: condition => ({
    all: async () => rows.filter(p => p[condition.key] === condition.value),
    get: async () => rows.find(p => p[condition.key] === condition.value),
  }) }) }) };
  return new Function('db', 'eq', 'richPages', 'resolveLanguage', source +
    ';return {resolveSavedPageReference,guestPageReference,guestPageCodes,guestPageRequest,ambiguousPageQueryResult,unavailablePageQueryResult};')(
    db, (key,value)=>({key,value}), {pageId:'pageId',ownerId:'ownerId'}, l=>l||'en');
}
const rows = [
  {pageId:'one',ownerId:1,title:'دليل المستخدم',visibility:'private'},
  {pageId:'two',ownerId:1,title:'دليل المستخدم الجديد',visibility:'private'},
  {pageId:'other',ownerId:2,title:'دليل المستخدم',visibility:'private'},
  {pageId:'english',ownerId:1,title:'My page',visibility:'private'},
  {pageId:'reference',ownerId:2,title:'Page reference',visibility:'everyone'},
  {pageId:'plain',ownerId:1,title:'reference',visibility:'private'},
  {pageId:'public',ownerId:1,title:'Public title',visibility:'everyone'},
  {pageId:'legacy',ownerId:1,title:'Legacy title'},
];
test('exact multiword own names work, longer names and other owners do not collide', async () => {
  const d=delivery(rows);
  assert.deepEqual(await d.resolveSavedPageReference('دليل المستخدم',1),{status:'found',pageId:'one'});
  assert.deepEqual(await d.resolveSavedPageReference('دليل',1),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('My page',2),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('My page',1),{status:'found',pageId:'english'});
});
test('duplicate normalized names refuse selection, codes still select the page', async () => {
  const d=delivery([...rows,{pageId:'duplicate',ownerId:1,title:' دليل  المستخدم '}]);
  assert.deepEqual(await d.resolveSavedPageReference('دليل المستخدم',1),{status:'ambiguous'});
  assert.deepEqual(await d.resolveSavedPageReference('duplicate',1),{status:'found',pageId:'duplicate'});
  assert.equal(d.ambiguousPageQueryResult('ar').input_message_content.message_text.includes('كود'),true);
});
test('only owners open private pages by name or code; public pages are code-only for guests', async () => {
  const d=delivery(rows);
  assert.deepEqual(await d.resolveSavedPageReference('دليل المستخدم',1),{status:'found',pageId:'one'});
  assert.deepEqual(await d.resolveSavedPageReference('one',1),{status:'found',pageId:'one'});
  assert.deepEqual(await d.resolveSavedPageReference('دليل المستخدم',3),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('one',3),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('Public title',3),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('public',3),{status:'found',pageId:'public'});
  assert.deepEqual(await d.resolveSavedPageReference('public',1),{status:'found',pageId:'public'});
  assert.deepEqual(await d.resolveSavedPageReference('Public title',1),{status:'found',pageId:'public'});
  assert.deepEqual(await d.resolveSavedPageReference('legacy',1),{status:'found',pageId:'legacy'});
  assert.deepEqual(await d.resolveSavedPageReference('legacy',3),{status:'missing'});
  assert.deepEqual(await d.resolveSavedPageReference('',1),{status:'missing'});
  assert.equal(d.guestPageReference({text:'@RichCustomizebot دليل المستخدم'}),'دليل المستخدم');
  assert.equal(d.guestPageReference({caption:'دليل المستخدم @RichCustomizebot'}),'دليل المستخدم');
  assert.deepEqual(d.guestPageCodes({text:'@RichCustomizebot دليل المستخدم'}),[]);
  assert.deepEqual(d.guestPageCodes({text:'@RichCustomizebot one'}),['one']);
});
test('exact page codes beat colliding names; explicit page command preserves username-like names', async () => {
  const d=delivery(rows);
  assert.deepEqual(await d.resolveSavedPageReference('reference',1),{status:'found',pageId:'plain'});
  assert.deepEqual(await d.resolveSavedPageReference('reference',1,[],{preferCode:true}),{status:'found',pageId:'reference'});
  assert.equal(d.guestPageReference({text:'@RichCustomizebot /page @noor_ali'}),'@noor_ali');
  assert.deepEqual(d.guestPageCodes({text:'@RichCustomizebot /page @noor_ali'}),[]);
  const named = d.guestPageRequest({text:'@RichCustomizebot /page reference'});
  assert.deepEqual(named,{reference:'reference',preferName:true,preferCode:false,codeCandidates:[]});
  assert.deepEqual(await d.resolveSavedPageReference(named.reference,1,named.codeCandidates,named),{status:'found',pageId:'plain'});
});

test('code-shaped owner page names work before guest code fallback', async () => {
  const d = delivery([
    ...rows,
    { pageId: 'abc123', ownerId: 1, title: 'MyPage', visibility: 'private' },
  ]);
  assert.deepEqual(
    await d.resolveSavedPageReference('MyPage', 1),
    { status: 'found', pageId: 'abc123' },
  );
  assert.deepEqual(
    await d.resolveSavedPageReference('MyPage', 1, ['MyPage'], {
      preferName: false,
      preferCode: false,
    }),
    { status: 'found', pageId: 'abc123' },
  );
});
