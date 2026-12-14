import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root = new URL('../../app/miniapp_static/', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');

test('editable block controls do not trigger the block long-press action', () => {
  const source = read('interactions.js');
  const start = source.indexOf('function nativeControlTarget(');
  const end = source.indexOf('\n  function pressTargetFrom', start);
  assert.ok(start >= 0 && end > start);
  const nativeControlTarget = new Function(
    `${source.slice(start, end)};return nativeControlTarget;`,
  )();
  const editable = {closest:() => ({})};
  const blockSurface = {closest:() => null};

  assert.equal(nativeControlTarget(editable), true);
  assert.equal(nativeControlTarget(blockSurface), false);
});

test('block long-press click suppression still allows the three-dot toggle', () => {
  const source = read('interactions.js');
  const start = source.indexOf('function suppressLongPressClick(');
  const end = source.indexOf('\n  document.addEventListener("pointerdown"', start);
  assert.ok(start >= 0 && end > start);
  const createSuppressor = new Function(
    'deadline','block','isBlock',
    `let suppressClickUntil=deadline;let suppressTarget=block;let suppressBlockControls=isBlock;${source.slice(start,end)};return suppressLongPressClick;`,
  );
  const block = {contains:target => target === releaseTarget};
  const releaseTarget = {};
  const menuButton = {closest:selector => selector === '.mini-btn' ? menuButton : null};

  const releaseClick = createSuppressor(Date.now() + 1000,block,true);
  assert.equal(releaseClick(releaseTarget),true);

  const toggleClick = createSuppressor(Date.now() + 1000,block,true);
  assert.equal(toggleClick(menuButton),false);
});

test('tapping the same block options button a second time closes its menu', () => {
  const source = read('block_quick_menu.js');
  const start = source.indexOf('function openBlockMenu(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);

  const classes = new Set(['hidden']);
  const blockMenu = {
    classList:{
      add:name => classes.add(name),
      remove:name => classes.delete(name),
      contains:name => classes.has(name),
    },
    dataset:{},
  };
  const blockActions = {items:[],innerHTML:'',appendChild(item){this.items.push(item)}};
  const current = {blocks:[{id:'one',type:'paragraph'}]};
  const openBlockMenu = new Function(
    'blockMenu','current','slashMenu','blockActions','blockMenuTitle','info',
    'menuButton','mt','moveBlock','hideMenus','deleteBlock',
    `${source.slice(start,end)};return openBlockMenu;`,
  )(
    blockMenu,
    current,
    {classList:{add(){}}},
    blockActions,
    {textContent:''},
    type => ({label:type}),
    (icon,label,description,handler,extra) => ({icon,label,handler,extra}),
    key => key,
    () => {},
    () => {},
    () => {},
  );

  openBlockMenu(current.blocks[0]);
  assert.equal(blockMenu.classList.contains('hidden'),false);
  assert.equal(blockMenu.dataset.blockId,'one');
  assert.equal(blockActions.items.length,3);

  openBlockMenu(current.blocks[0]);
  assert.equal(blockMenu.classList.contains('hidden'),true);
  assert.equal(blockMenu.dataset.blockId,undefined);
});

test('block popup is positioned beside its anchor and opens toward it', () => {
  const source = read('popup_performance.js');
  const start = source.indexOf('function placePopup(');
  const end = source.indexOf('\n  const baseOpenBlockMenu', start);
  assert.ok(start >= 0 && end > start);

  const placePopup = new Function(
    'visibleBounds','document','getComputedStyle',
    `${source.slice(start,end)};return placePopup;`,
  )(
    () => ({left:0,top:0,right:360,bottom:700,width:360,height:700}),
    {querySelector:() => ({getBoundingClientRect:() => ({top:620})})},
    () => ({display:'block'}),
  );
  const classes = new Set();
  const menu = {
    classList:{contains:() => false,add:name => classes.add(name)},
    style:{},
    getBoundingClientRect:() => ({width:180,height:110}),
  };
  const anchor = {getBoundingClientRect:() => ({
    left:280,right:324,top:500,bottom:540,width:44,height:40,
  })};

  placePopup(menu,anchor);

  assert.equal(menu.style.left,'144px');
  assert.equal(menu.style.top,'382px');
  assert.equal(menu.style.transformOrigin,'158px 100%');
  assert.equal(menu.style.visibility,'visible');
});

test('block options handlers anchor the popup to their three-dot button', () => {
  const livePreview = read('live_preview.js');
  const app = read('app.js');
  const popup = read('popup_performance.js');

  assert.match(livePreview,/openBlockMenu\(block, more\)/);
  assert.match(app,/action:anchor=>openBlockMenu\(block,anchor\)/);
  assert.match(popup,/openBlockMenu = function\(block, requestedAnchor = null\)[\s\S]*blockMenuAnchor = requestedAnchor \|\| blockAnchor\(block\.id\)/);
});

test('selected blocks stay untinted and press feedback is restrained', () => {
  const css = read('editor_polish.css');
  assert.match(css,/\.block\.selected:not\(\.multi-selected\)::before,[\s\S]*?display: none !important;[\s\S]*?content: none !important;/);
  assert.match(css,/\.block\.press-surface\.is-pressed,[\s\S]*?transform: none !important;/);
  assert.match(css,/\.menu-item:active,[\s\S]*?transform: scale\(\.99\) !important;/);
  assert.match(css,/html\[data-theme\] #editorView button\.press-surface\.is-pressed,[\s\S]*?transform: scale\(\.99\) !important;/);
});
