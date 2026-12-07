import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const userId = 123456789;
const botId = 987654321;
const channelId = -1001234567890;
const pageId = 'signature-page';

async function autoHarness() {
  const h = await harness({
    extraModules: {
      auto: 'lib/auto-complete',
      editorImport: 'lib/editor-import',
    },
  });
  h.apiState.me = { id: botId, is_bot: true, username: 'RichCustomizebot' };
  h.apiState.members = {
    [channelId + ':' + botId]: {
      status: 'administrator',
      can_edit_messages: true,
    },
    [channelId + ':' + userId]: { status: 'creator' },
  };
  h.records.featureBetaUsers.push({
    userId,
    addedBy: 8997225441,
    createdAt: 1,
    updatedAt: 1,
  });
  h.records.managedChats.push({
    key: userId + ':' + channelId,
    userId,
    chatId: channelId,
    title: 'Test channel',
    type: 'channel',
  });
  h.records.richPages.push({
    pageId,
    ownerId: userId,
    title: 'Signature',
    blocks: h.editorImport.messageToBlocks({ text: 'Signature block' }),
    buttons: [],
    buttonsPerRow: 1,
    buttonsAlign: 'center',
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  });
  return h;
}

function callback(data, id = 'auto-' + data) {
  return {
    id,
    from: { id: userId, language_code: 'ar' },
    data,
    message: { chat: { id: userId, type: 'private' }, message_id: 50 },
  };
}

test('beta tester can configure a channel with an owned saved text page and enable it explicitly', async () => {
  const h = await autoHarness();

  await h.auto.handleAutoCompletionCallback(callback('r:auto:home'));
  assert.ok(h.calls.some(call => call.method === 'editMessageText'
    && call.args.reply_markup.inline_keyboard.flat()
      .some(button => button.callback_data === 'r:auto:channel:' + channelId)));
  await h.auto.handleAutoCompletionCallback(callback('r:auto:channel:' + channelId));
  const channelSettings = [...h.calls].reverse()
    .find(call => call.method === 'editMessageText');
  assert.equal(channelSettings.args.chat_id, userId);
  assert.notEqual(channelSettings.args.chat_id, channelId);
  await h.auto.handleAutoCompletionCallback(callback('r:auto:pages:' + channelId));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:page:' + channelId + ':' + pageId,
  ));

  assert.equal(h.records.autoCompletionConfigs.length, 1);
  assert.equal(h.records.autoCompletionConfigs[0].ownerId, userId);
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 0);
  assert.equal(
    JSON.stringify(h.records.autoCompletionConfigs[0].blocks),
    JSON.stringify(h.records.richPages[0].blocks),
  );
  await h.auto.handleAutoCompletionCallback(callback('r:auto:toggle:' + channelId));
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 1);
  assert.equal(h.records.autoCompletionConfigs[0].ownerId, userId);
});

test('auto-completion settings callbacks refuse non-private chats', async () => {
  const h = await autoHarness();
  const groupCallback = {
    ...callback('r:auto:home'),
    message: { chat: { id: channelId, type: 'channel' }, message_id: 50 },
  };

  assert.equal(await h.auto.handleAutoCompletionCallback(groupCallback), true);
  assert.equal(h.calls.at(-1).method, 'answerCallbackQuery');
  assert.equal(h.calls.some(call => call.args.chat_id === channelId
    && ['sendMessage', 'editMessageText'].includes(call.method)), false);
});

test('channel and editor publishing append a saved signature once and respect the beta gate', async () => {
  const h = await autoHarness();
  const signature = h.records.richPages[0].blocks;
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: pageId,
    blocks: signature,
    enabled: 1,
    updatedAt: 1,
  });
  const base = h.editorImport.messageToBlocks({ text: 'Main post' });

  const destinationBlocks = await h.auto.applyAutoCompletionToPublish(
    userId,
    channelId,
    base,
  );
  assert.equal(destinationBlocks.length, base.length + signature.length);
  assert.equal((await h.auto.applyAutoCompletionToPublish(
    userId,
    channelId,
    base,
    pageId,
  )).length, base.length);

  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 77,
    rich_message: { blocks: [{ type: 'paragraph', text: 'Main post' }] },
    reply_markup: { inline_keyboard: [[{ text: 'Open', url: 'https://example.com' }]] },
  };
  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), true);
  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), false);
  const edits = h.calls.filter(call => call.method === 'editMessageText');
  assert.equal(edits.length, 1);
  assert.match(JSON.stringify(edits[0].args.rich_message), /Signature block/);
  assert.deepEqual(edits[0].args.reply_markup, post.reply_markup);
  assert.equal(h.records.autoCompletionPostEvents[0].status, 'applied');

  h.records.featureBetaUsers.length = 0;
  assert.equal(await h.auto.applyAutoCompletionToChannelPost({
    ...post,
    message_id: 78,
  }), false);
});

test('signature configuration rejects non-text page blocks and requires current channel edit rights', async () => {
  const h = await autoHarness();
  h.records.richPages.push({
    ...h.records.richPages[0],
    pageId: 'media-page',
    title: 'Media',
    blocks: h.editorImport.messageToBlocks({
      photo: [{ file_id: 'photo-file' }],
      caption: 'Photo block',
    }),
  });
  await h.auto.handleAutoCompletionCallback(callback('r:auto:pages:' + channelId));
  const pageButtons = h.calls.filter(call => call.method === 'editMessageText').at(-1)
    .args.reply_markup.inline_keyboard.flat();
  assert.ok(pageButtons.some(button => button.callback_data.endsWith(':' + pageId)));
  assert.ok(!pageButtons.some(button => button.callback_data.endsWith(':media-page')));

  h.apiState.members[channelId + ':' + botId].can_edit_messages = false;
  await h.auto.handleAutoCompletionCallback(callback('r:auto:channel:' + channelId));
  assert.equal(h.records.autoCompletionConfigs.length, 0);
  assert.equal(h.calls.at(-1).method, 'answerCallbackQuery');
  assert.equal(h.calls.at(-1).args.show_alert, true);
});
