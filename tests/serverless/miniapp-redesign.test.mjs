import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './harness.mjs';
import {DEVELOPER_IDS} from '../../tgcloud/lib/developer-access.js';

const root = new URL('../../app/miniapp_static/', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const app = read('app.js');

function anchorHelpers() {
  const start = app.indexOf('function uniqueMiniAppAnchorName(');
  const end = app.indexOf('\nfunction blockAnchorTargetDeletion(', start);
  assert.ok(start >= 0 && end > start, 'pure anchor helpers must remain together');
  return app.slice(start, end);
}

test('developer shortcut returns a regular shareable Mini App link', async () => {
  const developerId = DEVELOPER_IDS[0];
  const h = await harness({extraModules:{miniapp:'lib/miniapp'}});
  h.apiState.me = {username:'RichCustomizebot'};

  assert.equal(await h.miniapp.handleMiniAppShortcut({
    text:'/app',
    chat:{id:developerId,type:'private'},
    from:{id:developerId},
  }),true);
  const sent = h.calls.find(call => call.method === 'sendMessage');
  assert.equal(sent.args.reply_markup.inline_keyboard[0][0].url,
    'https://t.me/RichCustomizebot/editor');

  const other = await harness({extraModules:{miniapp:'lib/miniapp'}});
  assert.equal(await other.miniapp.handleMiniAppShortcut({
    text:'/app',
    chat:{id:developerId + 1,type:'private'},
    from:{id:developerId + 1},
  }),true);
  assert.equal(other.calls.some(call => call.method === 'sendMessage'),false);
});

test('redesigned UI activates for authenticated users without a developer or link flag', () => {
  const meRequest=app.indexOf('const meData=await api("/miniapp/api/me")');
  const enable=app.indexOf('redesignEnabled=true',meRequest);
  const startupAccess=app.slice(meRequest,app.indexOf('window.RichMiniAppAccess=',meRequest));
  assert.ok(meRequest>=0&&enable>meRequest,'the redesign must activate only after /me succeeds');
  assert.match(app,/let redesignEnabled = false;/);
  assert.match(startupAccess,/const trustedDeveloper=meData\?\.is_developer===true;\s*redesignEnabled=true;/);
  assert.doesNotMatch(startupAccess,/if\s*\(\s*trustedDeveloper/);
  assert.match(app,/classList\.toggle\("miniapp-redesign",redesignEnabled\)/);
  assert.match(app,/redesignEnabled,/);
  assert.doesNotMatch(app,/miniapp_redesign_v1|redesignPreview|shouldEnableMiniAppRedesign/);
});

test('toolbar stays in one row and secondary blocks remain in their catalog categories', () => {
  const html=read('editor.html');
  const styles=read('telegram_compact_layout.css');
  for(const id of ["pagesToolBtn","listToolBtn","tableToolBtn","photoToolBtn"]){
    assert.doesNotMatch(html,new RegExp(`id="${id}"`),`${id} should be available from its menu, not the toolbar`);
  }
  for(const id of ["undoBtn","redoBtn","boldToolBtn","linkToolBtn","allBlocksBtn","emojiBtn"]){
    const button=html.match(new RegExp(`<button id="${id}"[\\s\\S]*?<\\/button>`))?.[0]||"";
    assert.match(button,/class="toolbar-label"/,`${id} should have a persistent label`);
  }
  assert.match(html,/data-tool="text"[^>]*>Aa<span class="toolbar-label"/);
  assert.match(styles,/html:root\.miniapp-redesign \.composer-toolbar\.floating-toolbar\{\s*display:flex!important;[\s\S]*flex-flow:row nowrap!important/);
  assert.match(styles,/scrollbar-width:none/);
  assert.match(app,/list:\["list","details"\]/);
  assert.match(app,/table:\["table"\]/);
  assert.match(app,/media:\["photo","video"/);
  assert.match(app,/menuButton\("add",mt\("page\.new"\)/);
  assert.match(read('toolbar_sections.js'),/openBlockCatalog\(""\)/);
  assert.match(styles,/html:root\.miniapp-redesign\.editor-input-focused \.bottom-actions\{\s*display:none!important/);
});

test('anchor data is uniquely named, linked to a real block and ordered before its target', () => {
  let token=0;
  const helpers = new Function(
    'uid',
    'escapeHtml',
    `${anchorHelpers()};return {miniAppAnchorData,alignMiniAppAnchorTargets,hasMiniAppAnchorDeleteConflict};`,
  )(() => `token${++token}`, value => String(value).replace(/[&<>"]/g, char => ({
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

  const duplicateAnchors = [
    {id:'first-anchor',type:'anchor',data:{text:'shared-name'}},
    {id:'second-anchor',type:'anchor',data:{text:'shared-name'}},
    {id:'second-target',type:'paragraph',position:2,data:{}},
  ];
  const updatedDuplicate = helpers.miniAppAnchorData(
    'Updated label','second-target',duplicateAnchors,'second-anchor',
  );
  assert.equal(updatedDuplicate.text,'anchor_token3');

  blocks.push({id:'new-anchor',type:'anchor',position:3,data});
  helpers.alignMiniAppAnchorTargets(blocks);
  assert.deepEqual(blocks.map(block => block.id),['old','other','new-anchor','target']);
  assert.deepEqual(blocks.map(block => block.position),[0,1,2,3]);
  assert.equal(helpers.hasMiniAppAnchorDeleteConflict(['target'],blocks),true);
  assert.equal(helpers.hasMiniAppAnchorDeleteConflict(['target','new-anchor'],blocks),false);
});

test('redesigned save and anchor controls preserve existing editor services', () => {
  const livePreview = read('live_preview.js');
  const styles = read('telegram_compact_layout.css');
  const inlineTools = read('inline_text_tools.js');
  const features = read('editor_features.js');
  const html = read('editor.html');

  assert.match(app,/savePageBtn\.classList\.toggle\("hidden",!dirty&&!redesignEnabled\)/);
  assert.match(app,/savePageBtn\.disabled=Boolean\(saving\|\|\(!dirty&&redesignEnabled\)\)/);
  assert.match(styles,/html:root\.miniapp-redesign \.editor-topbar\{[^}]*display:flex!important/);
  assert.match(styles,/html:root\.miniapp-redesign \.save-page-btn\.hidden\{[\s\S]*display:inline-flex!important/);
  assert.match(app,/if\(type==="anchor"&&redesignEnabled\)\{openAnchorSettings\(\);return\}/);
  assert.match(app,/targetSelect\.required=true/);
  assert.match(app,/target_block_id:target/);
  assert.match(app,/targetPlaceholder\.disabled=true/);
  assert.match(livePreview,/window\.RichMiniAppAccess\?\.redesignEnabled === true/);
  assert.match(inlineTools,/label: String\(data\.display_name \|\| name\)/);
  assert.match(features,/RichMiniAppAnchorDeleteBlocked\?\.\(\[\.\.\.state\.selected\]\)/);
  assert.match(html,/app\.js\?v=0\.3\.120/);
  assert.match(html,/live_preview\.js\?v=0\.3\.104/);
  assert.match(html,/miniapp_i18n\.js\?v=0\.3\.83/);
  assert.match(html,/miniapp_i18n_coverage\.js\?v=0\.3\.52/);
  assert.match(html,/editor_features\.css\?v=0\.3\.36/);
  assert.match(html,/telegram_compact_layout\.css\?v=0\.3\.47/);
});

test('editor polish preserves tools while applying tokenized light and dark presentation', () => {
  const html=read('editor.html');
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const presentation=read('editor_polish.js');

  assert.match(html,/webApp\?\.colorScheme === "dark"/);
  assert.match(html,/tokens\.css\?v=/);
  assert.match(html,/editor_polish\.css\?v=/);
  assert.match(html,/editor_polish\.js\?v=/);
  assert.doesNotMatch(html,/liquid_glass_dark\.js/);
  for(const id of ['italicToolBtn','underlineToolBtn','strikeToolBtn','spoilerToolBtn','codeToolBtn','addToolsBtn','toolsPanel']) {
    assert.match(html,new RegExp(`id="${id}"`));
  }
  for(const token of ['--bg: #F3F1FA','--accent: #1A9DF0','--bg: #0F1420','--accent: #4DB2FF','--space-1: 4px','--radius-card: 16px']) {
    assert.ok(tokens.includes(token),`${token} is defined in the design tokens`);
  }
  assert.match(presentation,/secondaryToolSelectors/);
  assert.match(presentation,/applyFormat\?\.\(button\.dataset\.format\)/);
  assert.match(styles,/grid-template-columns: 52px minmax\(0, 1fr\)/);
  assert.match(styles,/\.editor-input-focused \.bottom-actions/);
  assert.match(styles,/prefers-reduced-motion:\s*reduce/);
  assert.match(app,/send\.disabled=blocked/);
  assert.match(html,/id="sendIssuesBtn" class="send-issues-btn hidden"/);
});
