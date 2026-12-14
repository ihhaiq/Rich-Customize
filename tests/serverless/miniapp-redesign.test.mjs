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

test('light and dark editor text tokens meet AA contrast on their intended surfaces', () => {
  const tokens = read('tokens.css');
  const light = tokens.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1]||'';
  const dark = tokens.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1]||'';
  const value = (theme,name) => {
    const match = theme.match(new RegExp(`${name}:\\s*(#[a-f\\d]{6})`, 'i'));
    assert.ok(match, `${name} token is a six-digit hex color`);
    return match[1];
  };

  for(const [name,theme] of [['light',light],['dark',dark]]) {
    const accentText=value(theme,'--accentText');
    const accent=value(theme,'--accent');
    const muted=value(theme,'--ink-muted');
    assert.ok(contrastRatio(accentText,accent)>=4.5,`${name} text on accent meets 4.5:1`);
    assert.ok(contrastRatio(muted,value(theme,'--surface'))>=4.5,`${name} muted text on surface meets 4.5:1`);
    assert.ok(contrastRatio(muted,value(theme,'--panel2'))>=4.5,`${name} muted text on quiet surface meets 4.5:1`);
  }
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

test('small editor header wraps cleanly with enlarged text and narrow viewports', () => {
  const styles = read('editor_polish.css');

  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.editor-topbar\s*\{[^}]*display: flex !important;[^}]*flex-flow: row wrap !important/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.page-identity\s*\{[^}]*display: grid !important;[^}]*flex: 1 1 8rem !important/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.page-identity > #pageTitle,[\s\S]*grid-area: auto !important/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.save-state-row\s*\{[^}]*flex-flow: row wrap !important/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.save-state-row \.save-state\s*\{[^}]*overflow-wrap: anywhere !important;[^}]*white-space: normal !important/);
  assert.match(styles, /font-size: max\(1rem, var\(--font-size-body\)\) !important;[\s\S]*line-height: 1\.5 !important;/);
  assert.match(styles, /#pageTitle\s*\{[^}]*height: auto !important;[^}]*min-height: max\(var\(--size-control\), 1\.5em\) !important/);
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*\.top-actions\s*\{[^}]*margin-inline-start: auto !important;[^}]*overflow: visible !important/);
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
  const inlineTools = read('inline_text_tools.js');
  const styles = read('editor_polish.css');
  const html = read('editor.html');

  assert.match(app,/savePageBtn\.classList\.toggle\("hidden",!dirty\)/);
  assert.match(app,/savePageBtn\.disabled=Boolean\(saving\|\|!dirty\)/);
  assert.match(styles,/\.save-page-btn\.hidden\s*\{\s*display: none !important;/);
  assert.match(app,/if\(type==="anchor"&&redesignEnabled\)\{openAnchorSettings\(\);return\}/);
  assert.match(livePreview,/window\.RichMiniAppAccess\?\.redesignEnabled === true/);
  assert.match(inlineTools,/label: String\(data\.display_name \|\| name\)/);
  assert.match(app,/targetSelect\.required=true/);
  assert.match(app,/target_block_id:target/);
  assert.match(app,/targetPlaceholder\.disabled=true/);
  assert.match(app,/function hasMiniAppAnchorDeleteConflict\(/);
  assert.match(html,/live_preview\.js\?v=/);
  assert.match(html,/editor_features\.js\?v=/);
});

test('editor theme follows Telegram colorScheme and uses the specified light and dark tokens', () => {
  const html=read('editor.html');
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const presentation=read('editor_polish.js');

  assert.match(html,/webApp\?\.colorScheme === "dark" \? "dark" : "light"/);
  assert.match(html,/webApp\?\.onEvent\?\.\("themeChanged", applyTheme\)/);
  assert.match(html,/tokens\.css\?v=/);
  assert.match(html,/editor_polish\.css\?v=/);
  assert.match(html,/editor_polish\.js\?v=/);
  assert.doesNotMatch(html,/liquid_glass_dark\.js/);
  for(const id of ['italicToolBtn','underlineToolBtn','strikeToolBtn','spoilerToolBtn','codeToolBtn','addToolsBtn','toolsPanel']) {
    assert.match(html,new RegExp(`id="${id}"`));
  }
  for(const token of ['--bg: #F3F1FA','--accent: #0B74BE','--editor-stage: #E7F5FF','--surface: #F8FAFD','--panel2: #EFF4F8','--space-1: 4px','--radius-card: 16px']) {
    assert.ok(tokens.includes(token),`${token} is defined in the design tokens`);
  }
  for(const token of ['--bg: #0F1420','--surface: #171E2D','--panel2: #1D2536','--accent: #4DB2FF','--danger: #FF6B76']) {
    assert.ok(tokens.includes(token),`${token} is defined in the dark theme tokens`);
  }
  assert.match(presentation,/secondaryToolSelectors/);
  assert.match(presentation,/applyFormat\?\.\(button\.dataset\.format\)/);
  assert.match(styles,/grid-template-columns: 52px minmax\(0, 1fr\)/);
  assert.match(styles,/\.editor-input-focused \.bottom-actions/);
  assert.match(styles,/prefers-reduced-motion:\s*reduce/);
  assert.match(styles,/html\[data-theme\] body\s*\{\s*background: var\(--bg\) !important;/);
  assert.match(styles,/html\[data-theme\] #editorView \.block::before\s*\{[\s\S]*border: 1px solid var\(--control-border\) !important/);
  assert.match(app,/send\.disabled=blocked/);
  assert.match(html,/id="sendIssuesBtn" class="send-issues-btn hidden"/);
});

test('the Orbit exposes 16 existing block types while all 23 remain in the catalog', () => {
  const radial=read('radial_block_menu.js');
  const orbitSource=radial.match(/const ORBIT_TYPES = Object\.freeze\(\[([\s\S]*?)\n  \]\);/)?.[1]||'';
  const orbitTypes=[...orbitSource.matchAll(/"([^"]+)"/g)].map(match=>match[1]);
  const blockSource=app.match(/const BLOCKS = \[([\s\S]*?)\n\];/)?.[1]||'';
  const blockTypes=[...blockSource.matchAll(/\{type:"([^"]+)"/g)].map(match=>match[1]);

  assert.deepEqual(orbitTypes,[
    'paragraph','heading','blockquote','pullquote','preformatted','footer','divider','list',
    'details','table','photo','video','audio','document','buttons','mathematical_expression',
  ]);
  assert.equal(blockTypes.length,23);
  assert.ok(orbitTypes.every(type=>blockTypes.includes(type)));
  assert.match(app,/function openBlockCatalog\(/);
  assert.match(app,/BLOCKS\.filter\(/);
  assert.match(app,/function openSlashMenu\(/);
  assert.match(app,/function renderSlashItems\(/);
  assert.match(radial,/const RADIUS = 152/);
  assert.match(radial,/const STEP = 21/);
  assert.match(radial,/const FOCUS = 50/);
});

test('Orbit insertion morphs the new card without replaying entry motion on existing cards', () => {
  const morphStart=app.indexOf('function animateBlockMorph(');
  const morphEnd=app.indexOf('\nfunction animateBlockExit(',morphStart);
  const addStart=app.indexOf('function addBlock(');
  const addEnd=app.indexOf('\nfunction deleteBlock(',addStart);
  const morph=app.slice(morphStart,morphEnd);
  const add=app.slice(addStart,addEnd);

  assert.ok(morphStart>=0&&morphEnd>morphStart);
  assert.match(morph,/animateBlockLayout\(previous,id,320\)/);
  assert.match(morph,/const duration=740\*scale/);
  assert.match(morph,/clipPath:initialClip/);
  assert.match(morph,/if\(!editorMotionAllowed\(\)\)/);
  assert.match(add,/const previousLayout=orbitSource\?captureBlockLayout\(\):null/);
  assert.ok(add.indexOf('renderBlocks()')<add.indexOf('morph?.(block.id,orbitSource,previousLayout)'));
  assert.ok(add.indexOf('markDirty();pushHistory()')<add.indexOf('morph?.(block.id,orbitSource,previousLayout)'));
  assert.match(add,/scrollIntoView\(\{block:"center",behavior:"auto"\}\)/);
  assert.match(add,/if\(orbitSource\)window\.RichBlockMotion\?\.morph/);
  assert.match(add,/else animateBlockEntry\(block\.id\)/);
});

test('Orbit touch selection resolves pointerup hits and ignores the follow-up pointer click', () => {
  const radial=read('radial_block_menu.js');
  const helper=radial.match(/  function itemAtPoint\([\s\S]*?\r?\n  \}/)?.[0]||'';
  assert.ok(helper);
  const itemAtPoint=new Function(`${helper};return itemAtPoint;`)();

  assert.equal(itemAtPoint(150,80,[{x:100,y:80},{x:152,y:82}],[{style:{pointerEvents:'auto'}},{style:{pointerEvents:'auto'}}]),1);
  assert.equal(itemAtPoint(100,80,[{x:100,y:80}],[{style:{pointerEvents:'none'}}]),-1);

  const finish=radial.match(/  function finishDrag\(event\) \{[\s\S]*?\r?\n  \}/)?.[0]||'';
  assert.ok(finish);
  assert.match(finish,/if \(!moved \|\| \(startItemIndex !== -1 && distance < 18\)\)/);
  assert.match(finish,/if \(index !== -1\) selectBlock\(index, itemElements\[index\]\)/);
  assert.match(radial,/event\.detail === 0 && performance\.now\(\) >= suppressClickUntil && mode === "open"/);
  assert.match(radial,/closeMenu\(false\);\s*addBlock\(block\.type, undefined, "", \{orbitSource:source\}\)/);
  assert.match(radial,/function animateFabMovement\(fromRect, toRect, duration\)/);
  assert.match(radial,/animateFabMovement\(fromRect, fab\.getBoundingClientRect\(\), OPEN_DURATION\)/);
  assert.match(radial,/animateFabMovement\(fromRect, fab\.getBoundingClientRect\(\), OPEN_DURATION \/ 1\.5\)/);
});

test('plus opens the block catalog and the overflow menu retains secondary editor tools', () => {
  const html=read('editor.html');
  const styles=read('editor_polish.css');
  const features=read('editor_features.js');

  assert.match(html,/editor_polish\.css\?v=0\.3\.2/);
  assert.match(app,/openBlockCatalog\(""\)/);
  assert.match(features,/top\.prepend\(preview\)/);
  assert.doesNotMatch(features,/extraToolsModeBtn|svgButton\(\s*"multiSelectModeBtn"/);
  assert.match(app,/menuButton\("multi",mt\("multi\.select_blocks"\)/);
  assert.match(app,/menuButton\("collage",mt\("editor\.text_tools"\)/);
  assert.match(app,/rich-editor-open-tools/);
  assert.match(app,/showSheet\(toolsPanel\)/);
  assert.match(styles,/\.top-actions\s*\{[\s\S]*flex-flow: row nowrap !important/);
  assert.match(styles,/inset-block-start: max\(var\(--space-3\)/);
});

test('radial block menu is loaded after the core editor and stays above the scrim', () => {
  const html=read('editor.html');
  const radial=read('radial_block_menu.js');
  const css=read('radial_block_menu.css');
  const appScript=html.indexOf('app.js?v=');
  const radialScript=html.indexOf('radial_block_menu.js?v=');

  assert.match(html,/radial_block_menu\.css\?v=/);
  assert.ok(appScript>=0&&radialScript>appScript,'radial handlers load after app.js');
  assert.match(radial,/typeof BLOCKS === "undefined"/);
  assert.match(radial,/root\.appendChild\(fab\)/);
  assert.match(radial,/fabHome\.insertBefore\(fab, sendBtn\?\.parentElement === fabHome \? sendBtn : null\)/);
  assert.match(radial,/function selectBlock\(index, source\)/);
  assert.match(radial,/if \(mode !== "open" \|\| !blockList\[index\]\) return/);
  assert.match(radial,/function itemAtPoint\(clientX, clientY, centers = itemCenters, elements = itemElements\)/);
  assert.match(radial,/itemAtPoint\(event\.clientX, event\.clientY\)/);
  assert.match(radial,/event\.detail === 0 && performance\.now\(\) >= suppressClickUntil && mode === "open"/);
  assert.match(css,/\.radial-scrim[\s\S]*z-index:\s*3200/);
  assert.match(css,/\.radial-fab-open[\s\S]*z-index:\s*3230/);
  assert.match(css,/#editorView #addToolsBtn svg,[\s\S]*transition: transform var\(--motion-active\)/);
  assert.match(html,/tokens\.css\?v=0\.3\.2/);
  assert.match(html,/radial_block_menu\.css\?v=0\.3\.2/);
  assert.match(html,/app\.js\?v=0\.3\.126/);
  assert.match(html,/radial_block_menu\.js\?v=0\.2\.2/);
});

test('editor surfaces use the tokenized stage and keep secondary Save visually quiet', () => {
  const html=read('editor.html');
  const tokens=read('tokens.css');
  const styles=read('editor_polish.css');
  const docs=read('../../md_files/docs/SKILL.md');

  assert.match(tokens,/--editor-stage:\s*#E7F5FF/);
  assert.match(tokens,/:root\[data-theme="dark"\][\s\S]*--editor-stage:\s*#0F1420/);
  assert.match(styles,/html\[data-theme\] #editorView \.editor-head\s*\{[\s\S]*background: var\(--surface\) !important;[\s\S]*box-shadow: var\(--shadow-card\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.composer-toolbar\.floating-toolbar\s*\{[\s\S]*border: 1px solid var\(--line\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.editor-main\s*\{[\s\S]*background: var\(--surface\) !important;[\s\S]*box-shadow: var\(--shadow-card\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.save-page-btn,[\s\S]*border: 1px solid var\(--control-border\) !important;[\s\S]*background: var\(--panel2\) !important/);
  assert.match(styles,/html\[data-theme\] #editorView \.save-page-btn,[\s\S]*border-radius: var\(--radius-control\) !important/);
  assert.match(styles,/html\[data-theme\] body\s*\{\s*background: var\(--bg\) !important;/);
  assert.match(docs,/Read only `Telegram\.WebApp\.colorScheme`/);
  assert.match(html,/tokens\.css\?v=0\.3\.2/);
  assert.match(html,/editor_polish\.css\?v=0\.3\.2/);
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
  assert.match(layer,/@media \(max-width: 480px\)[\s\S]*\.editor-topbar\s*\{[^}]*display: flex !important/);
  assert.match(layer,/#pageTitle\s*\{[^}]*height: var\(--size-control\) !important/);
  assert.match(layer,/\.bottom-actions,\s*html\[data-theme="dark"\] #editorView \.bottom-actions\s*\{[\s\S]*height: auto !important/);
  assert.match(layer,/html\[data-theme\] \.sheet\s*\{[^}]*margin-inline: auto;[^}]*transform: none;/);
  assert.match(layer,/\.block\.selected::before\s*\{\s*opacity: 1;/);
  assert.match(layer,/\.slash-wrap textarea\s*\{[^}]*resize: none !important/);
  assert.match(layer,/scroll-padding-block-end: calc\(var\(--dock-height\)/);
  assert.match(layer,/@keyframes editorToolsEnter\s*\{\s*from \{ opacity: 0; transform: translateY\(-4px\); \}/);
  assert.match(layer,/@keyframes editorDockEnter\s*\{\s*from \{ opacity: 0; transform: translateY\(8px\); \}/);
  assert.match(layer,/prefers-reduced-motion: reduce[\s\S]*\.bottom-actions\s*\{\s*animation: editorFadeEnter 120ms ease-out both !important/);
  assert.match(layer,/html\[data-theme\] #editorView \.bottom-actions\s*\{\s*background: transparent !important;/);

  const animatedProps=[...layer.matchAll(/transition(?:-property)?:\s*([^;]+);/g)].map(match=>match[1]);
  assert.ok(animatedProps.length>0);
  for(const value of animatedProps) {
    assert.doesNotMatch(value,/\b(width|height|top|left|right|bottom|margin|padding)\b/,`transition "${value}" must not animate layout`);
  }
  assert.match(layer,/html\[data-theme\] #editorView \.editor-head\.is-scrolled \.editor-topbar[\s\S]*backdrop-filter: blur/);
  assert.match(layer,/html\[data-theme\] \.sheet[\s\S]*backdrop-filter: blur/);
  assert.match(layer,/html\[data-theme\] #editorView \.composer-toolbar\.floating-toolbar[\s\S]*backdrop-filter: blur/);
  assert.match(layer,/html\[data-theme\] body\s*\{\s*background: var\(--bg\) !important;/);
});
