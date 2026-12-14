import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root = new URL('../../app/miniapp_static/', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');

test('choosing a slash block suggestion creates and focuses its configured block', () => {
  const app = read('app.js');
  const features = read('editor_features.js');
  const addStart = app.indexOf('function addBlock(');
  const addEnd = app.indexOf('\nfunction deleteBlock(', addStart);
  const commandStart = features.indexOf('function executeCommand(');
  const commandEnd = features.indexOf('\n  const baseOpenSlashMenu', commandStart);
  assert.ok(addStart >= 0 && addEnd > addStart);
  assert.ok(commandStart >= 0 && commandEnd > commandStart);

  const focusState = {count:0,scrollCount:0};
  let autoGrowCount = 0;
  const target = {
    focus(options) {
      assert.deepEqual(options, {preventScroll:true});
      focusState.count += 1;
    },
    scrollIntoView() {
      focusState.scrollCount += 1;
    },
  };
  const addedBlock = {querySelector:() => target};
  const current = {blocks:[]};
  const slashInput = {value:'/h3'};
  const blocksEl = {querySelector:() => addedBlock};
  const addBlock = new Function(
    'current','canEditCurrent','defaultBlock','applyText','insertIndex',
    'window','normalizePositions','slashInput','autoGrow','hideMenus',
    'renderBlocks','animateBlockEntry','markDirty','pushHistory','blocksEl',
    'requestAnimationFrame',
    `${app.slice(addStart,addEnd)};return addBlock;`,
  )(
    current,
    () => true,
    type => ({id:'new-heading',type,position:0,data:{size:2,text:'',html:'<h2></h2>'}}),
    (block,text) => {block.data.text=text},
    0,
    {},
    () => {},
    slashInput,
    () => {autoGrowCount += 1},
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
    blocksEl,
    callback => callback(),
  );
  const executeCommand = new Function(
    'addBlock','insertIndex',
    `${features.slice(commandStart,commandEnd)};return executeCommand;`,
  )(addBlock,0);

  assert.equal(executeCommand('h3'),true);
  assert.equal(current.blocks.length,1);
  assert.equal(current.blocks[0].type,'heading');
  assert.equal(current.blocks[0].data.size,3);
  assert.equal(slashInput.value,'');
  assert.equal(focusState.count,1);
  assert.equal(focusState.scrollCount,1);
  assert.equal(autoGrowCount,1);

  assert.equal(executeCommand('/h3 A heading'),true);
  assert.equal(current.blocks.length,2);
  assert.equal(current.blocks[0].data.size,3);
  assert.equal(current.blocks[0].data.text,'A heading');
});

test('choosing a slash suggestion executes it instead of copying its command hint', () => {
  const source = read('editor_features.js');
  const start = source.indexOf('commandMatches.forEach(command => {');
  const end = source.indexOf('\n    const firstToken', start);
  assert.ok(start >= 0 && end > start);
  const selectionHandler = source.slice(start,end);

  assert.match(selectionHandler,/slashInput\.value = ""[\s\S]*slashMenu\.classList\.add\("hidden"\)[\s\S]*executeCommand\(command\.name\)/);
  assert.doesNotMatch(selectionHandler,/slashInput\.value = `\$\{command\.hint\}/);
});
