import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(
  new URL('../../app/miniapp_static/math_live_preview.js', import.meta.url),
  'utf8',
);

function createMathEditorState() {
  const editingBlocks = new Set();
  const closedEmptyEditors = new Set();
  const helperStart = source.indexOf('function beginMathEditor(');
  const stateHelpers = source.slice(
    helperStart,
    source.indexOf('function renderFormula(', helperStart),
  );
  const mathEditorSource = source.slice(
    source.indexOf('function mathEditor('),
    source.indexOf('\n  const baseTextEditor', source.indexOf('function mathEditor(')),
  );
  const helpers = new Function(
    'editingBlocks',
    'closedEmptyEditors',
    `${stateHelpers};return {beginMathEditor,finishMathEditor};`,
  )(editingBlocks, closedEmptyEditors);
  const mathEditor = new Function(
    'editingBlocks',
    'closedEmptyEditors',
    'formulaEditor',
    'formulaView',
    `${mathEditorSource};return mathEditor;`,
  )(
    editingBlocks,
    closedEmptyEditors,
    () => 'editor',
    () => 'view',
  );
  return {helpers, mathEditor};
}

test('Done closes an empty math editor until the user explicitly reopens it', () => {
  const {helpers, mathEditor} = createMathEditorState();
  const block = {id:'empty-equation',data:{text:''}};

  assert.equal(mathEditor(block),'editor');
  helpers.finishMathEditor(block,{value:''});
  assert.equal(mathEditor(block),'view');

  helpers.beginMathEditor(block.id);
  assert.equal(mathEditor(block),'editor');
});

test('Done leaves a non-empty math expression in its preview view', () => {
  const {helpers,mathEditor} = createMathEditorState();
  const block = {id:'equation',data:{text:'x^2'}};

  helpers.beginMathEditor(block.id);
  assert.equal(mathEditor(block),'editor');
  helpers.finishMathEditor(block,{value:'x^2'});
  assert.equal(mathEditor(block),'view');
});
