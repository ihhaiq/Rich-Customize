import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const userId = 48123;
const managementMessageId = 900;

function forwardedPost() {
  return {
    message_id: 501,
    from: { id: userId, language_code: 'ar' },
    chat: { id: userId, type: 'private' },
    forward_origin: {
      type: 'channel',
      chat: { id: -1001234567890, type: 'channel', title: 'News' },
      message_id: 77,
    },
    rich_message: {
      blocks: [{ type: 'paragraph', text: 'Channel post content' }],
    },
  };
}

async function fixture() {
  const h = await harness({
    extraModules: {
      core: 'lib/editor-core',
      editorBlocks: 'lib/editor-block-flow',
    },
  });
  await h.session.createEditorSession(userId, userId, managementMessageId);
  await h.session.updateEditorSession(userId, {
    state: 'adding_block',
    pendingAddType: 'details',
    pendingChildType: null,
    addStep: 'details_content',
    addPayload: { summary_html: 'Details title', children: [] },
    addPromptChatId: userId,
    addPromptMessageId: 901,
  });
  return h;
}

function choiceCallback(data, messageId, chatId = 1) {
  return {
    id: 'choice-' + data,
    from: { id: userId, language_code: 'ar' },
    message: { chat: { id: chatId, type: 'private' }, message_id: messageId },
    data,
  };
}

test('a forwarded rich post during Details content offers add, editor, and cancel choices', async () => {
  const h = await fixture();

  assert.equal(await h.core.handleEditorCoreMessage(forwardedPost(), {
    autoOpen: true,
    confirmReplace: true,
  }), true);

  const prompt = h.calls.filter((call) => call.method === 'sendMessage').at(-1);
  const rows = prompt.args.reply_markup.inline_keyboard;
  assert.equal(rows[0][0].text, 'أضفها إلى محتوى التفاصيل');
  assert.equal(rows[0][0].callback_data, 'r:details:forward:add');
  assert.equal(rows[1][0].text, 'فتح محرر');
  assert.equal(rows[1][0].callback_data, 'r:details:forward:open');
  assert.equal(rows[2][0].text, 'إلغاء');
  assert.equal(rows[2][0].callback_data, 'r:details:cancel');

  const session = await h.session.loadEditorSession(userId, { touch: false });
  assert.equal(session.pendingUserState.kind, 'details_forward_choice');
  assert.equal(session.pendingUserState.sourceMessage.message_id, 501);
  assert.ok(session.addPromptMessageId > 0);
});

test('choosing add saves the forwarded post inside the current Details block', async () => {
  const h = await fixture();
  await h.core.handleEditorCoreMessage(forwardedPost(), {
    autoOpen: true,
    confirmReplace: true,
  });
  const choice = await h.session.loadEditorSession(userId, { touch: false });

  assert.equal(await h.editorBlocks.handleEditorBlockCallback(choiceCallback(
    'r:details:forward:add',
    choice.addPromptMessageId,
    choice.addPromptChatId,
  )), true);

  const session = await h.session.loadEditorSession(userId, { touch: false });
  assert.equal(session.state, 'managing');
  assert.equal(session.pendingUserState, null);
  assert.equal(session.blocks.length, 1);
  assert.equal(session.blocks[0].type, 'details');
  assert.equal(session.blocks[0].data.summary_html, 'Details title');
  assert.equal(
    session.blocks[0].data.children[0].data.native_data.text,
    'Channel post content',
  );
});

test('choosing Open editor continues through the existing rich-message replacement prompt', async () => {
  const h = await fixture();
  await h.core.handleEditorCoreMessage(forwardedPost(), {
    autoOpen: true,
    confirmReplace: true,
  });
  const choicePromptId = (await h.session.loadEditorSession(userId, { touch: false })).addPromptMessageId;
  const choicePromptChatId = (await h.session.loadEditorSession(userId, { touch: false })).addPromptChatId;

  assert.equal(await h.editorBlocks.handleEditorBlockCallback(choiceCallback(
    'r:details:forward:open',
    choicePromptId,
    choicePromptChatId,
  )), true);

  const session = await h.session.loadEditorSession(userId, { touch: false });
  assert.equal(session.pendingUserState.kind, 'rich_import_replace');
  assert.equal(session.pendingUserState.previousPendingUserState.kind, 'details_forward_choice');
  assert.ok(h.calls.some((call) => call.method === 'editMessageText'
    && /فتح الرسالة الغنية الجديدة راح يستبدل المحتوى الحالي/.test(call.args.text)));
});

test('the cancel button cancels the Details add flow without importing the forwarded post', async () => {
  const h = await fixture();
  await h.core.handleEditorCoreMessage(forwardedPost(), {
    autoOpen: true,
    confirmReplace: true,
  });
  const choice = await h.session.loadEditorSession(userId, { touch: false });

  assert.equal(await h.editorBlocks.handleEditorBlockCallback(choiceCallback(
    'r:details:cancel',
    choice.addPromptMessageId,
    choice.addPromptChatId,
  )), true);

  const session = await h.session.loadEditorSession(userId, { touch: false });
  assert.equal(session.state, 'managing');
  assert.equal(session.pendingAddType, null);
  assert.deepEqual(session.blocks, []);
});
