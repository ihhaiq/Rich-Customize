import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const errorLogChannelId = 9001;
const channelId = -1001234567890;

async function errorLogHarness({ richSendError = null } = {}) {
  const h = await harness({
    extraModules: {
      channelPost: 'handlers/channel_post',
      errorLog: 'lib/error-log',
    },
    moduleMocks: {
      'lib/auto-complete': {
        applyAutoCompletionToChannelPost: async () => {
          throw new Error('Bad Request: MESSAGE_ID_INVALID');
        },
      },
      'lib/request-guard': {
        claimUpdate: async () => true,
        releaseUpdate: async () => {},
      },
      'lib/showcase': {
        rememberShowcaseChannelPost: async () => {},
      },
    },
  });
  h.records.legacyStates.push({
    namespace: 'error_log',
    payload: {
      enabled: true,
      chat_id: errorLogChannelId,
      last_error_key: null,
      last_error_at: 0,
    },
    updatedAt: 0,
  });
  h.apiState.administrators = {
    [String(channelId)]: [{ status: 'creator', user: { id: 555000111 } }],
  };
  if (richSendError) h.apiState.richSendError = richSendError;
  return h;
}

test('channel post failures include owner, affected user, and exact post as buttons', async () => {
  const h = await errorLogHarness();
  const message = {
    message_id: 321,
    chat: {
      id: channelId,
      type: 'channel',
      title: 'Example channel',
      username: 'example_channel',
    },
    from: { id: 123000111, is_bot: false },
  };

  await assert.rejects(
    h.channelPost.default(message, { update: { update_id: 431329192 } }),
    /MESSAGE_ID_INVALID/,
  );

  const notice = h.calls.find(call => call.method === 'sendRichMessage'
    && call.args.chat_id === errorLogChannelId);
  assert.ok(notice);
  const table = notice.args.rich_message.blocks.find(block => block.type === 'table');
  const rows = new Map(table.cells.slice(1).map(row => [row[0].text, row[1].text]));
  assert.equal(rows.has('Chat ID'), false);
  assert.equal(JSON.stringify(table).includes(String(channelId)), false);
  assert.equal(JSON.stringify(table).includes('555000111'), false);
  assert.equal(JSON.stringify(table).includes('123000111'), false);

  const buttons = notice.args.rich_message.blocks
    .find(block => block.type === 'buttons').buttons;
  assert.deepEqual(buttons.map(button => button.text), [
    '👑 فتح مالك القناة',
    '👤 فتح المستخدم المتأثر',
    '🔗 فتح المنشور',
  ]);
  assert.deepEqual(buttons.map(button => button.url), [
    'tg://user?id=555000111',
    'tg://user?id=123000111',
    'https://t.me/example_channel/321',
  ]);
});

test('private channel failure links use the generated Telegram conversation permalink', async () => {
  const h = await errorLogHarness();
  await h.errorLog.logError('channel_post', new Error('MESSAGE_ID_INVALID'), {
    chatId: channelId,
    chatType: 'channel',
    messageId: 321,
  });

  const notice = h.calls.find(call => call.method === 'sendRichMessage'
    && call.args.chat_id === errorLogChannelId);
  const buttons = notice.args.rich_message.blocks
    .find(block => block.type === 'buttons').buttons;
  assert.equal(buttons.find(button => button.text === '🔗 فتح المنشور').url,
    'https://t.me/c/1234567890/321');
});

test('plain error fallback keeps channel identities and conversation as buttons', async () => {
  const h = await errorLogHarness({ richSendError: 'Rich messages unavailable' });
  await h.errorLog.logError('channel_post', new Error('MESSAGE_ID_INVALID'), {
    chatId: channelId,
    chatType: 'channel',
    messageId: 321,
    userId: 123000111,
    chatUsername: 'example_channel',
    channelOwnerId: 555000111,
  });

  const fallback = h.calls.find(call => call.method === 'sendMessage'
    && call.args.chat_id === errorLogChannelId);
  assert.ok(fallback);
  assert.doesNotMatch(fallback.args.text, /Chat ID|123000111|555000111/);
  assert.deepEqual(
    fallback.args.reply_markup.inline_keyboard.flat().map(button => button.url),
    [
      'tg://user?id=555000111',
      'tg://user?id=123000111',
      'https://t.me/example_channel/321',
    ],
  );
});
