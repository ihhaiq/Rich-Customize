import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './harness.mjs';
import {DEVELOPER_IDS} from '../../tgcloud/lib/developer-access.js';

const root = new URL('../../app/miniapp_static/', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const app = read('app.js');

function anchorHelpers() {
  const start = app.indexOf('function shouldEnableMiniAppRedesign(');
  const end = app.indexOf('\nfunction blockAnchorTargetDeletion(', start);
  assert.ok(start >= 0 && end > start, 'pure preview and anchor helpers must remain together');
  return app.slice(start, end);
}

test('developer preview link is issued only from the private developer shortcut', async () => {
  const developerId = DEVELOPER_IDS[0];
  const h = await harness({extraModules:{miniapp:'lib/miniapp'}});
  h.apiState.me = {username:'RichCustomizebot'};

  assert.equal(await h.miniapp.handleMiniAppShortcut({
    text:'/app preview',
    chat:{id:developerId,type:'private'},
    from:{id:developerId},
  }),true);
  const sent = h.calls.find(call => call.method === 'sendMessage');
  assert.equal(sent.args.reply_markup.inline_keyboard[0][0].url,
    'https://t.me/RichCustomizebot/editor?startapp=miniapp_redesign_v1');

  const other = await harness({extraModules:{miniapp:'lib/miniapp'}});
  assert.equal(await other.miniapp.handleMiniAppShortcut({
    text:'/app preview',
    chat:{id:developerId + 1,type:'private'},
    from:{id:developerId + 1},
  }),true);
  assert.equal(other.calls.some(call => call.method === 'sendMessage'),false);
});

test('preview UI requires both its start parameter and the trusted developer response', () => {
  const helpers = new Function(
    'REDESIGN_PREVIEW_START_PARAM',
    'uid',
    'escapeHtml',
    `${anchorHelpers()};return {shouldEnableMiniAppRedesign,miniAppAnchorData,alignMiniAppAnchorTargets,hasMiniAppAnchorDeleteConflict};`,
  )('miniapp_redesign_v1', () => 'token', value => String(value).replace(/[&<>"]/g, char => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',
  }[char])));

  assert.equal(helpers.shouldEnableMiniAppRedesign('miniapp_redesign_v1',true),true);
  assert.equal(helpers.shouldEnableMiniAppRedesign('miniapp_redesign_v1',false),false);
  assert.equal(helpers.shouldEnableMiniAppRedesign('other',true),false);
  assert.match(app,/meData\?\.is_developer===true/);
  assert.match(app,/tg\?\.initDataUnsafe\?\.start_param,trustedDeveloper/);
  assert.match(app,/classList\.toggle\("miniapp-redesign-preview",redesignPreview\)/);
});

test('anchor data is uniquely named, linked to a real block and ordered before its target', () => {
  const helpers = new Function(
    'REDESIGN_PREVIEW_START_PARAM',
    'uid',
    'escapeHtml',
    `${anchorHelpers()};return {miniAppAnchorData,alignMiniAppAnchorTargets,hasMiniAppAnchorDeleteConflict};`,
  )('miniapp_redesign_v1', (() => {
    let index = 0;
    return () => `token${++index}`;
  })(), value => String(value).replace(/[&<>"]/g, char => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',
  }[char])));
  const blocks = [
    {id:'old',type:'anchor',position:0,data:{text:'anchor_token1'}},
    {id:'other',type:'paragraph',position:1,data:{}},
    {id:'target',type:'paragraph',position:2,data:{}},
  ];
  const data = helpers.miniAppAnchorData('  Intro   section  ','target',blocks);
  assert.equal(data.display_name,'Intro section');
  assert.equal(data.target_block_id,'target');
  assert.equal(data.text,'anchor_token2');
  assert.match(data.html,/^<a name="anchor_token2"><\/a>$/);

  blocks.push({id:'new-anchor',type:'anchor',position:3,data});
  helpers.alignMiniAppAnchorTargets(blocks);
  assert.deepEqual(blocks.map(block => block.id),['old','other','new-anchor','target']);
  assert.deepEqual(blocks.map(block => block.position),[0,1,2,3]);
  assert.equal(helpers.hasMiniAppAnchorDeleteConflict(['target'],blocks),true);
  assert.equal(helpers.hasMiniAppAnchorDeleteConflict(['target','new-anchor'],blocks),false);
});

test('preview-only save and anchor controls stay gated from the existing editor', () => {
  const livePreview = read('live_preview.js');
  const styles = read('telegram_compact_layout.css');
  const inlineTools = read('inline_text_tools.js');
  const features = read('editor_features.js');
  const html = read('editor.html');

  assert.match(app,/savePageBtn\.classList\.toggle\("hidden",!dirty&&!redesignPreview\)/);
  assert.match(app,/savePageBtn\.disabled=Boolean\(saving\|\|\(!dirty&&redesignPreview\)\)/);
  assert.match(styles,/html:root\.miniapp-redesign-preview \.save-page-btn\.hidden\{[\s\S]*display:inline-flex!important/);
  assert.match(app,/if\(type==="anchor"&&redesignPreview\)\{openAnchorSettings\(\);return\}/);
  assert.match(livePreview,/window\.RichMiniAppAccess\?\.redesignPreview === true/);
  assert.match(app,/target_block_id:target/);
  assert.match(inlineTools,/label: String\(data\.display_name \|\| name\)/);
  assert.match(features,/RichMiniAppAnchorDeleteBlocked\?\.\(\[\.\.\.state\.selected\]\)/);
  assert.match(html,/app\.js\?v=0\.3\.113/);
  assert.match(html,/telegram_compact_layout\.css\?v=0\.3\.31/);
});
