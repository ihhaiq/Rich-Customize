import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './harness.mjs';
import {DEVELOPER_IDS} from '../../tgcloud/lib/developer-access.js';

const root = new URL('../../app/miniapp_static/', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const app = read('app.js');

function contrastRatio(foreground, background) {
  const luminance = color => {
    const channels = color.match(/[a-f\d]{2}/gi).map(channel => parseInt(channel, 16) / 255);
    const [red, green, blue] = channels.map(value =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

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

test('Mini App entry pages preserve browser zoom and editor fields keep keyboard focus visible', () => {
  for (const file of ['editor.html', 'index.html', 'open-in-telegram.html', 'managed-bots.html']) {
    const html = read(file);
    const viewport = html.match(/<meta name="viewport" content="([^"]+)"/)?.[1] || '';
    assert.match(viewport, /width=device-width/);
    assert.match(viewport, /initial-scale=1/);
    assert.doesNotMatch(viewport, /maximum-scale|user-scalable\s*=\s*no/i);
    assert.match(html, /<meta name="robots" content="noindex,nofollow,noarchive">/);
  }

  const styles = read('editor_polish.css');
  assert.match(styles, /#editorView \.block-main :is\(input, textarea, select, \[contenteditable="true"\]\):focus-visible,[\s\S]*outline: 2px solid var\(--ink\) !important/);
});

test('plus button opens the independent radial block menu from the real catalog', () => {
  const html = read('editor.html');
  const script = read('radial_block_menu.js');
  const styles = read('radial_block_menu.css');

  assert.match(html,/radial_block_menu\.css\?v=/);
  assert.match(html,/radial_block_menu\.js\?v=/);
  assert.match(app,/window\.RichEditorBlockCatalog = Object\.freeze/);
  assert.match(app,/items: \(\) => BLOCKS\.map/);
  assert.match(app,/add: type => addBlock\(type\)/);
  assert.match(app,/window\.RadialBlockMenu\?\.isOpen/);
  assert.match(script,/radial-block-drag-zone/);
  assert.match(script,/function onDragPointerDown/);
  assert.match(script,/function onDragPointerMove/);
  assert.match(script,/disableVerticalSwipes/);
  assert.match(script,/enableVerticalSwipes/);
  assert.match(script,/window\.RichEditorBlockCatalog\?\.add/);
  assert.match(script,/requestAnimationFrame/);
  assert.doesNotMatch(script,/Math\.pow\s*\(\s*-\s*d\s*\/24\s*,?|\-\(d\/24\)\*\*2/);
  assert.match(styles,/touch-action:none/);
  assert.match(styles,/prefers-reduced-motion:\s*reduce/);
  assert.match(styles,/width:48px/);
  assert.match(styles,/radial-menu-open/);
  assert.match(styles,/position:fixed/);
  assert.match(styles,/backdrop-filter:none/);
  assert.match(script,/radial-menu-open/);
  assert.match(script,/window\.addEventListener\("resize"/);
  assert.match(script,/const sendRect = send\.getBoundingClientRect\(\)/);
  assert.match(script,/setProperty\("left",`\$\{cx - 26\}px`/);
  assert.match(script,/cy = sendRect\.top - 96/);
  assert.match(script,/localCx = cx - zoneRect\.left/);
  assert.match(script,/button\.style\.left = `\$\{localCx - 24\}px`/);
  assert.match(script,/plusRestRect/);
  assert.match(script,/document\.body\.appendChild\(layer\)/);
  assert.match(script,/layer\.hidden = false;/);
  assert.match(script,/radial-block-drag-zone/);
  assert.match(script,/dragZone\.addEventListener\("pointerdown"/);
  assert.match(script,/onDragPointerMove/);
  assert.match(styles,/radial-is-open::before/);
  assert.match(styles,/radial-is-open::after/);
});

test('Mini App radial errors report to the configured Telegram error channel path', () => {
  const script = read('radial_block_menu.js');
  const reporter = read('error_reporter.js');
  const errorLog = readFileSync(new URL('../../tgcloud/lib/error-log.js', import.meta.url), 'utf8');
  const bridge = readFileSync(new URL('../../tgcloud/lib/miniapp-bridge.js', import.meta.url), 'utf8');

  assert.match(script,/radial_block_menu\.select/);
  assert.match(script,/RichMiniAppErrors\?\.report/);
  assert.match(reporter,/window\.addEventListener\("error"/);
  assert.match(reporter,/window\.addEventListener\("unhandledrejection"/);
  assert.match(reporter,/\/miniapp\/api\/client-error/);
  assert.match(errorLog,/miniapp\.client/);
  assert.match(errorLog,/disable_notification:\s*false/);
  assert.match(bridge,/rcb_client_error:\s*'client_error'/);
  assert.match(bridge,/async function handleClientError/);
});

test('startup verification uses the real editor skeleton and small verification bubble', () => {
  const editor = read('editor.html');
  const entry = read('index.html');
  const overlayStyles = read('loading_overlay.css');

  assert.match(editor,/miniapp-wait-skeleton/);
  assert.match(editor,/miniapp-wait-skeleton-topbar/);
  assert.match(editor,/miniapp-wait-skeleton-toolbar/);
  assert.match(editor,/miniapp-wait-skeleton-canvas/);
  assert.match(editor,/miniapp-wait-skeleton-dock/);
  assert.match(editor,/miniapp-wait-skeleton-send/);
  assert.match(editor,/يتم التحقق من بعض الأشياء/);
  assert.doesNotMatch(editor,/miniapp-wait-spinner/);
  assert.match(entry,/class="bubble">يتم التحقق من بعض الأشياء<\/p>/);
  assert.match(entry,/class="skeleton"/);
  assert.match(entry,/skeleton-canvas/);
  assert.match(entry,/skeleton-dock/);
  assert.doesNotMatch(entry,/class="spinner"/);
  assert.match(overlayStyles,/prefers-reduced-motion:\s*reduce/);
  assert.match(overlayStyles,/miniapp-wait-skeleton-canvas/);
  assert.match(overlayStyles,/miniapp-wait-skeleton-block/);
  assert.match(overlayStyles,/miniapp-wait-skeleton-dock/);
});

test('editor text tokens meet AA contrast on their intended surfaces', () => {
  const tokens = read('tokens.css');
  const value = name => {
    const match = tokens.match(new RegExp(`${name}:\\s*(#[a-f\\d]{6})`, 'i'));
    assert.ok(match, `${name} token is a six-digit hex color`);
    return match[1];
  };
  const accentText = value('--accentText');
  const accent = value('--accent');
  const muted = value('--ink-muted');

  assert.ok(contrastRatio(accentText, accent) >= 4.5, 'text on the accent meets 4.5:1');
  assert.ok(contrastRatio(muted, value('--surface')) >= 4.5, 'muted text on surface meets 4.5:1');
  assert.ok(contrastRatio(muted, value('--panel2')) >= 4.5, 'muted text on the quiet surface meets 4.5:1');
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

test('block editing controls reserve text space, stay at the opposite edge, and focus new text', () => {
  const features = read('editor_features.css');
  const styles = read('editor_polish.css');

  assert.match(features, /\.block\{padding-inline-start:36px\}/);
  assert.doesNotMatch(features, /\.block\{padding-left:36px\}/);
  assert.match(styles, /\.block\.selected \.block-tools\s*\{[^}]*position: static !important;[^}]*justify-content: flex-end;/);
  assert.match(app, /if\(\["paragraph","text","heading","footer","preformatted","blockquote","pullquote","mathematical_expression"\]\.includes\(type\)\)target\?\.focus\(\{preventScroll:true\}\)/);
});

test('small editor header gives page identity and action controls separate rows', () => {
  const styles = read('editor_polish.css');

  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*grid-template-areas:\s*"title save"\s*"state state"\s*"more more"/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.top-actions\s*\{[^}]*width: 100% !important;[^}]*overflow-x: auto !important/);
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
  assert.match(html,/app\.js\?v=0\.3\.133/);
  assert.match(html,/live_preview\.js\?v=0\.3\.105/);
  assert.match(html,/miniapp_i18n\.js\?v=0\.3\.84/);
  assert.match(html,/miniapp_i18n_coverage\.js\?v=0\.3\.52/);
  assert.match(html,/editor_features\.css\?v=0\.3\.36/);
  assert.match(html,/telegram_compact_layout\.css\?v=0\.3\.47/);
});

test('editor polish preserves tools while applying tokenized light and dark presentation', () => {
  const html=read('editor.html');
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const presentation=read('editor_polish.js');

  assert.match(html,/document\.documentElement\.dataset\.theme = "light"/);
  assert.match(html,/document\.documentElement\.style\.colorScheme = "light"/);
  assert.match(html,/tokens\.css\?v=/);
  assert.match(html,/editor_polish\.css\?v=/);
  assert.match(html,/editor_polish\.js\?v=/);
  assert.doesNotMatch(html,/liquid_glass_dark\.js/);
  for(const id of ['italicToolBtn','underlineToolBtn','strikeToolBtn','spoilerToolBtn','codeToolBtn','addToolsBtn','toolsPanel']) {
    assert.match(html,new RegExp(`id="${id}"`));
  }
  for(const token of ['--bg: #F3F1FA','--accent: #1A9DF0','--editor-stage: #E7F5FF','--space-1: 4px','--radius-card: 16px']) {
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

test('plus opens the block catalog and extra tools sit below preview', () => {
  const html=read('editor.html');
  const styles=read('editor_polish.css');
  const features=read('editor_features.js');

  assert.match(html,/editor_polish\.css\?v=0\.2\.5/);
  assert.match(app,/openBlockCatalog\(""\)/);
  assert.match(features,/extraToolsModeBtn/);
  assert.match(features,/أدوات إضافية/);
  assert.match(features,/rich-editor-open-tools/);
  assert.match(app,/rich-editor-open-tools/);
  assert.match(app,/showSheet\(toolsPanel\)/);
  assert.match(styles,/\.top-actions\s*\{[\s\S]*flex-flow: row nowrap !important/);
  assert.match(styles,/#extraToolsModeBtn[\s\S]*white-space: nowrap/);
  assert.match(styles,/inset-block-start: max\(var\(--space-3\)/);
});

test('editor surfaces float over the approved stage and keep save state beside the oval Save control', () => {
  const html=read('editor.html');
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const docs=read('../../md_files/docs/SKILL.md');

  assert.match(tokens,/--editor-stage:\s*#E7F5FF/);
  assert.match(tokens,/:root\[data-theme="dark"\][\s\S]*--editor-stage:\s*#E7F5FF/);
  assert.match(styles,/html\[data-theme\] #editorView \.editor-head\s*\{[\s\S]*background: var\(--surface\) !important;[\s\S]*box-shadow: var\(--shadow-card\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.composer-toolbar\.floating-toolbar\s*\{[\s\S]*border-block-start: 1px solid var\(--line\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.editor-main\s*\{[\s\S]*background: var\(--surface\) !important;[\s\S]*box-shadow: var\(--shadow-card\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.save-state-row\s*\{[\s\S]*flex-direction: row !important;[\s\S]*direction: ltr !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.save-page-btn,[\s\S]*border-radius: var\(--radius-pill\) !important;[\s\S]*min-height: 44px !important/);
  assert.match(styles,/\.block-main :is\(input, textarea, select, \[contenteditable="true"\]\):focus-visible,[\s\S]*outline: 2px solid var\(--ink\) !important/);
  assert.match(docs,/owner approved one additional editor-only stage color on 2026-12-12/);
  assert.match(html,/tokens\.css\?v=0\.2\.4/);
  assert.match(html,/editor_polish\.css\?v=0\.2\.5/);
});

test('refinement layer keeps sizes on the token scale and animates only transform and opacity', () => {
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const layer=styles.slice(styles.indexOf('0.2.2 refinement layer'));

  assert.ok(layer.length>0,'the refinement layer exists');
  for(const token of ['--size-control: 44px','--size-fab: 52px','--size-icon: 20px','--motion-sheet: 220ms','--accent-border:']) {
    assert.ok(tokens.includes(token),`${token} is defined in the design tokens`);
  }
  assert.match(layer,/grid-template-areas:\s*"title save more"\s*"state state state"/);
  assert.match(layer,/\.page-identity,\s*html\[data-theme\] #editorView \.save-state-row\s*\{\s*display: contents !important;\s*direction: inherit !important;/);
  assert.match(layer,/#pageTitle\s*\{[^}]*height: var\(--size-control\) !important/);
  assert.match(layer,/\.bottom-actions,\s*html\[data-theme="dark"\] #editorView \.bottom-actions\s*\{[\s\S]*height: auto !important[\s\S]*linear-gradient\(to top, var\(--editor-stage\)/);
  assert.match(layer,/html\[data-theme\] \.sheet\s*\{[^}]*margin-inline: auto;[^}]*transform: none;/);
  assert.match(layer,/\.block\.selected::before\s*\{\s*opacity: 1;/);
  assert.match(layer,/\.slash-wrap textarea\s*\{[^}]*resize: none !important/);
  assert.match(layer,/scroll-padding-block-end: calc\(var\(--dock-height\)/);
  assert.match(layer,/@keyframes editorToolsEnter\s*\{\s*from \{ opacity: 0; transform: translateY\(-4px\); \}/);
  assert.match(layer,/@keyframes editorDockEnter\s*\{\s*from \{ opacity: 0; transform: translateY\(8px\); \}/);
  assert.match(layer,/prefers-reduced-motion: reduce[\s\S]*\.bottom-actions\s*\{\s*animation: editorFadeEnter 120ms ease-out both !important/);

  const animatedProps=[...layer.matchAll(/transition(?:-property)?:\s*([^;]+);/g)].map(match=>match[1]);
  assert.ok(animatedProps.length>0);
  for(const value of animatedProps) {
    assert.doesNotMatch(value,/\b(width|height|top|left|right|bottom|margin|padding)\b/,`transition "${value}" must not animate layout`);
  }
  assert.doesNotMatch(layer,/backdrop-filter:\s*blur/,'the refinement layer adds no new glass');
});
