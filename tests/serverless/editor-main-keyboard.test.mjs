import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('publish button sits below editor tools and is absent from extra tools', async () => {
  const h = await harness();
  const editor = h.ui.buildEditorKeyboard({ blocks: [] }, 'ar').inline_keyboard;
  const tools = h.ui.buildEditorToolsKeyboard('ar').inline_keyboard;
  const toolsRow = editor.findIndex((row) => row.some((button) => button.callback_data === 'r:tools'));
  const publishRow = editor.findIndex((row) => row.some((button) => button.callback_data === 'r:post'));

  assert.equal(publishRow, toolsRow + 1);
  assert.deepEqual(JSON.parse(JSON.stringify(editor[publishRow])), [{
    text: h.ui.editorCopy('ar').publish,
    callback_data: 'r:post',
    style: 'success',
  }]);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:post'), false);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:emoji:open'), false);
  assert.equal(tools.flat().some((button) => button.callback_data === 'r:buttons'), false);
  assert.equal(
    h.ui.buildEditorToolsKeyboard('ar', { premiumEmojiEnabled: true })
      .inline_keyboard.flat().some((button) => button.callback_data === 'r:emoji:open'),
    true,
  );
  assert.equal(
    h.ui.buildEditorToolsKeyboard('ar', { includeManageButtons: true })
      .inline_keyboard.flat().some((button) => button.callback_data === 'r:buttons'),
    true,
  );

  const populated = h.ui.buildEditorKeyboard({
    blocks: [{ id: 'block-1', type: 'paragraph', position: 0 }],
  }, 'ar').inline_keyboard;
  const populatedToolsRow = populated.findIndex((row) => row.some((button) => button.callback_data === 'r:tools'));
  const populatedPublishRow = populated.findIndex((row) => row.some((button) => button.callback_data === 'r:post'));
  assert.equal(populatedPublishRow, populatedToolsRow + 1);
});

test('editor tools show button management only when opened from an editor with blocks', async () => {
  const h = await harness({ extraModules: { editorBlockFlow: 'lib/editor-block-flow' } });
  await h.session.createEditorSession(1, 1, 100);
  const query = () => ({
    id: 'editor-tools',
    from: { id: 1, language_code: 'ar' },
    data: 'r:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 100 },
  });

  await h.editorBlockFlow.handleEditorBlockCallback(query());
  let tools = [...h.calls].reverse().find(call =>
    call.method === 'editMessageText' && call.args.text === h.ui.editorCopy('ar').toolsText);
  assert.equal(tools.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:buttons'), false);

  await h.session.updateEditorSession(1, {
    blocks: [h.blocks.makeBlock('paragraph', { text: 'Existing block' })],
  });
  await h.editorBlockFlow.handleEditorBlockCallback(query());
  tools = [...h.calls].reverse().find(call =>
    call.method === 'editMessageText' && call.args.text === h.ui.editorCopy('ar').toolsText);
  assert.equal(tools.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:buttons'), true);
});
