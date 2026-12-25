import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const row = count => Array.from({ length: count }, (_, n) => ({ text: String(n) }));
const table = (h, columns, rows=1) => h.blocks.makeBlock('table', {
  rows:Array.from({ length: rows }, () => row(columns)),
});
const text = (h, size=1) => h.blocks.makeBlock('paragraph', { text:'x'.repeat(size) });
const entitlement = (h, plan) => h.policy.resolveEditorEntitlement({plan,active:true});

test('Details inner-block types include nested Details and large buttons', async () => {
  const h = await harness();
  assert.ok(h.blocks.DETAILS_CHILD_TYPES.includes('details'));
  assert.ok(h.blocks.DETAILS_CHILD_TYPES.includes('buttons'));
});

test('quota policies match permanent Plus benefits and paid Golden tier', async () => {
  const h = await harness({extraModules:{policy:'lib/subscription-policy'}});
  assert.equal(h.policy.PLAN_LIMITS.free.blocks, 200);
  assert.equal(h.policy.PLAN_LIMITS.plus.blocks, 200);
  assert.equal(h.policy.PLAN_LIMITS.golden.blocks, 500);
  assert.equal(h.policy.PLAN_LIMITS.golden.text, 32768);
  for(const [plan, columns, blocks, nested, media] of [
    ['free',12,200,8,25], ['plus',12,200,8,25], ['golden',20,500,16,50],
  ]) {
    const limits=h.policy.PLAN_LIMITS[plan];
    assert.equal(limits.tableColumns,columns);
    assert.equal(limits.blocks,blocks);
    assert.equal(limits.nestingDepth,nested);
    assert.equal(limits.mediaAttachments,media);
  }
});

test('table rows consume the message block budget, but cells do not', async () => {
  const h = await harness();
  const full = table(h,12,26);
  assert.equal(h.blocks.editorQuotaUsage([full]).blocks,27);
  assert.equal(h.blocks.validateEditorLimits([full],999999).ok,true);
  const three = Array.from({length:8},()=>table(h,12,26));
  const over=h.blocks.validateEditorLimits(three,999999);
  assert.equal(over.code,'blocks');
  assert.equal(over.limit,200);
});

test('media and nested details are counted across every child block', async () => {
  const h=await harness();
  const media=Array.from({length:26},()=>h.blocks.makeBlock('photo',{file:{file_id:'test'}}));
  const collage=h.blocks.makeBlock('collage',{children:media});
  const exceeded=h.blocks.validateEditorLimits([collage],999999);
  assert.equal(exceeded.code,'media_attachments');
  assert.equal(exceeded.limit,25);
  const nested=(levels)=>{
    let inner=text(h);
    for(let i=1;i<levels;i++)inner=h.blocks.makeBlock('details',{summary_text:'title',children:[inner]});
    return inner;
  };
  assert.equal(h.blocks.validateEditorLimits([nested(4)],999999).ok,true);
  assert.equal(h.blocks.validateEditorLimits([nested(9)],999999).code,'nesting_depth');
});

test('user cannot avoid plan quotas via bulk session changes or undo/redo', async () => {
  const h=await harness();
  await h.session.createEditorSession(999999,999999,100);
  const bulk=Array.from({length:201},()=>text(h));
  await assert.rejects(
    h.session.updateEditorSession(999999,{blocks:bulk}),
    /EDITOR_LIMIT:blocks:201:200/,
  );
  assert.equal(h.records.editorSessions[0].blocks.length,0);
  const tooLarge=[text(h,25001)];
  await assert.rejects(
    h.session.updateEditorSession(999999,{blocks:tooLarge}),
    /EDITOR_LIMIT:characters:25001:25000/,
  );
});

test('legacy page hydration is allowed and fitting content remains editable', async () => {
  const h=await harness({extraModules:{legacy:'lib/saved-page-policy'}});
  await h.session.createEditorSession(999999,999999,100);
  const saved=table(h,12,2);
  const record={
    pageId:'old-page',ownerId:999999,title:'Old',blocks:[saved],buttons:[],
    buttonsPerRow:1,buttonsAlign:'center',revision:1,updatedAt:1234,
  };
  h.records.richPages.push(record);
  const options={blocks:[saved],messageButtons:[],buttonsPerRow:1,buttonsAlign:'center',
    currentPageId:'old-page',currentPageTitle:'Old'};
  assert.equal(h.legacy.isLegacySavedPage(record,999999),false);
  await h.session.updateEditorSession(999999,options);
  await h.session.updateEditorSession(999999,{blocks:[table(h,12,2)]});
  await h.session.updateEditorSession(999999,{messageButtons:[{text:'changed'}]});
  assert.equal(h.records.richPages[0].blocks[0].data.rows[0].length,12);
});

test('only a trusted persisted legacy page receives the technical-only publish path', async () => {
  const h=await harness({extraModules:{legacy:'lib/saved-page-policy'}});
  const existing={pageId:'x',ownerId:999999,title:'Old',blocks:[table(h,12,30)],
    buttons:[],buttonsPerRow:1,buttonsAlign:'center'};
  const flags=h.legacy.legacyPagePublishOptions(existing,999999);
  assert.equal(flags.technicalOnly,true);
  assert.equal(h.blocks.validateEditorLimits(existing.blocks,999999).ok,false);
  assert.equal(h.blocks.validateEditorLimits(existing.blocks,999999,{...flags}).ok,true);
  assert.doesNotThrow(()=>h.renderer.buildInputRichMessage(existing.blocks,{
    userId:999999,...flags,
  }));
  assert.throws(()=>h.renderer.buildInputRichMessage(existing.blocks,{userId:999999}),/EDITOR_LIMIT:/);
  assert.throws(()=>h.legacy.legacyPagePublishOptions(existing,123456));
  assert.throws(()=>h.renderer.buildInputRichMessage(
    [table(h,21)],{userId:999999,technicalOnly:true},
  ),/EDITOR_LIMIT:table_columns/);
});

test('unverified plan claims remain Free', async () => {
  const h=await harness({extraModules:{policy:'lib/subscription-policy'}});
  const claimed=h.policy.resolveEditorEntitlement({plan:'golden',active:false});
  const result=h.blocks.validateEditorLimits([table(h,13)],999999,{entitlement:claimed});
  assert.equal(result.code,'table_columns');
  assert.equal(result.limit,12);
  const verified=h.policy.resolveEditorEntitlement({plan:'plus',active:true});
  assert.equal(h.blocks.validateEditorLimits([table(h,12)],999999,{entitlement:verified}).ok,true);
  assert.equal(h.blocks.validateEditorLimits([table(h,13)],999999,{entitlement:verified}).limit,12);
});

test('a page saved before rollout remains editable if it fits current Free limits', async () => {
  const h=await harness({extraModules:{legacy:'lib/saved-page-policy'}});
  const page={
    pageId:'old-small', ownerId:999999,title:'Old', quotaVersion:1,
    blocks:[text(h,50)],buttons:[],buttonsPerRow:1,buttonsAlign:'center',
    revision:1,updatedAt:1234,
  };
  h.records.richPages.push(page);
  assert.equal(h.legacy.CURRENT_PAGE_QUOTA_VERSION,2);
  assert.equal(h.legacy.isLegacySavedPage(page,999999),false);
  assert.equal(h.legacy.legacyPagePublishOptions(page,999999).technicalOnly,false);
  assert.doesNotThrow(()=>h.legacy.assertWritableSavedPage(page,999999));
  await h.session.createEditorSession(999999,999999,100);
  await h.session.updateEditorSession(999999,{
    currentPageId:page.pageId,currentPageTitle:'Old',blocks:page.blocks,
    messageButtons:[],buttonsPerRow:1,buttonsAlign:'center',
  });
  await h.session.updateEditorSession(999999,{blocks:[text(h,60)]});
  assert.equal(h.records.richPages[0].blocks[0].data.text.length,60);
});

test('over-quota legacy page unlocks with verified Golden and relocks after expiry',async()=>{
  const h=await harness({
    extraModules:{legacy:'lib/saved-page-policy',subs:'lib/editor-subscriptions',policy:'lib/subscription-policy'},
  });
  const owner=999999, saved=table(h,13,2);
  const page={pageId:'older-plus',ownerId:owner,title:'Older',quotaVersion:1,
    blocks:[saved],buttons:[],buttonsPerRow:1,buttonsAlign:'center',
    revision:1,updatedAt:1234};
  h.records.richPages.push(page);
  assert.equal(h.legacy.isLegacySavedPage(page,owner),true);
  assert.throws(()=>h.legacy.assertWritableSavedPage(page,owner),/LEGACY_PAGE_READ_ONLY/);
  assert.equal(h.legacy.legacyPagePublishOptions(page,owner).technicalOnly,true);
  // Browser-reported or inactive subscription is not a Serverless entitlement.
  assert.equal(h.policy.resolveEditorEntitlement({plan:'plus'}).plan,'free');
  assert.equal(h.legacy.isLegacySavedPage(page,owner,h.policy.resolveEditorEntitlement({plan:'plus'})),true);
  const now=Math.floor(Date.now()/1000);
  h.records.editorSubscriptions.push({userId:owner,plan:'golden',status:'active',
    source:'richdonate:verified',startedAt:now-60,expiresAt:now+3600,updatedAt:now});
  const paid=await h.subs.getEditorEntitlement(owner);
  assert.equal(paid.plan,'golden');
  assert.equal(h.legacy.isLegacySavedPage(page,owner,paid),false);
  assert.equal(h.legacy.legacyPagePublishOptions(page,owner,paid).technicalOnly,false);
  await h.session.createEditorSession(owner,owner,100);
  await h.session.updateEditorSession(owner,{
    currentPageId:page.pageId,currentPageTitle:'Older',blocks:page.blocks,
    messageButtons:[],buttonsPerRow:1,buttonsAlign:'center',
  });
  await h.session.updateEditorSession(owner,{blocks:[table(h,12,3)]});
  assert.equal(h.records.richPages[0].blocks[0].data.rows.length,3);
  h.records.editorSubscriptions[0].expiresAt=now-1;
  assert.equal((await h.subs.getEditorEntitlement(owner)).plan,'free');
  await assert.rejects(
    h.session.updateEditorSession(owner,{blocks:[table(h,13,3)]}),
    /EDITOR_LIMIT:table_columns:13:12/,
  );
  assert.equal(h.records.richPages[0].blocks[0].data.rows.length,3);
});

test('new policy version has a persistent schema default for older pages', async () => {
  const fs=await import('node:fs');
  const schema=fs.readFileSync(new URL('../../tgcloud/schema.js',import.meta.url),'utf8');
  const pages=fs.readFileSync(new URL('../../tgcloud/lib/editor-pages.js',import.meta.url),'utf8');
  const bridge=fs.readFileSync(new URL('../../tgcloud/lib/miniapp-bridge.js',import.meta.url),'utf8');
  assert.match(schema,/quotaVersion:\s*integer\('quota_version'\)\.notNull\(\)\.default\(1\)/);
  assert.match(pages,/quotaVersion:\s*2,/);
  assert.match(bridge,/quotaVersion:\s*2,/);
});

test('final Free message charges permanent Plus-equivalent branding and navigation', async () => {
  const h=await harness({extraModules:{policy:'lib/subscription-policy',access:'lib/developer-access'}});
  const fifty=Array.from({length:200},()=>text(h));
  assert.equal(h.blocks.validateEditorLimits(fifty,999999).ok,true);
  assert.equal(h.renderer.buildInputRichMessage(fifty,{userId:999999}).blocks.length,200);
  // The inserted footer is a real Rich block, not a free quota exemption.
  assert.throws(()=>h.renderer.buildInputRichMessage(fifty,{
    userId:999999,includeBranding:true,
  }),/EDITOR_LIMIT:blocks:201:200/);
  assert.throws(()=>h.renderer.buildInputRichMessage(fifty,{
    userId:999999,navigationButtons:[{text:'Open',url:'https://example.com'}],
  }),/EDITOR_LIMIT:blocks:201:200/);
  const plus=h.policy.resolveEditorEntitlement({plan:'plus',active:true});
  assert.throws(()=>h.renderer.buildInputRichMessage(fifty,{
    userId:999999,includeBranding:true,entitlement:plus,
  }),/EDITOR_LIMIT:blocks:201:200/);
  assert.equal(h.renderer.buildInputRichMessage(fifty,{
    userId:h.access.DEVELOPER_IDS[0],includeBranding:true,
  }).blocks.length,201);
  assert.equal(h.renderer.buildInputRichMessage(fifty,{
    userId:999999,includeBranding:true,technicalOnly:true,
  }).blocks.length,201);
});

test('final text after branding also respects the permanent 25k Plus quota',async()=>{
  const h=await harness();
  const full=[text(h,25000)];
  assert.equal(h.blocks.validateEditorLimits(full,999999).ok,true);
  assert.doesNotThrow(()=>h.renderer.buildInputRichMessage(full,{userId:999999}));
  assert.throws(()=>h.renderer.buildInputRichMessage(full,{
    userId:999999,includeBranding:true,
  }),/EDITOR_LIMIT:characters/);
});

test('developers still obey hard 500-block output limit with generated footer',async()=>{
  const h=await harness({extraModules:{access:'lib/developer-access'}});
  const fiveHundred=Array.from({length:500},()=>text(h));
  const dev=h.access.DEVELOPER_IDS[0];
  assert.equal(h.blocks.validateEditorLimits(fiveHundred,dev).ok,true);
  assert.equal(h.renderer.buildInputRichMessage(fiveHundred,{userId:dev}).blocks.length,500);
  assert.throws(()=>h.renderer.buildInputRichMessage(fiveHundred,{
    userId:dev,includeBranding:true,
  }),/EDITOR_LIMIT:blocks:501:500/);
});
