import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('welcome rich message places a red tools button before the agreement notice', async () => {
  const h = await harness({
    extraModules: { welcome: 'lib/welcome' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  const rich = h.welcome.buildWelcomeRichMessage({ id: 1, first_name: 'Test' }, 'ar');
  const dividerIndex = rich.blocks.findIndex(block => block.type === 'divider');
  const toolsIndex = rich.blocks.findIndex(block => block.type === 'buttons');
  const agreementIndex = rich.blocks.findIndex(block =>
    JSON.stringify(block).includes(h.i18n.t('ar', 'legal.agreement_notice')));
  const button = rich.blocks[toolsIndex].buttons[0];

  assert.ok(toolsIndex < dividerIndex);
  assert.ok(dividerIndex < agreementIndex);
  assert.equal(button.text, '🛠 أدوات إضافية');
  assert.equal(button.callback_data, 'r:welcome:tools');
  assert.equal(button.style, 'danger');

  const fallback = h.welcome.buildWelcomeKeyboard('ar', { includeTools: true });
  assert.ok(fallback.inline_keyboard.flat()
    .some(item => item.callback_data === 'r:welcome:tools'));
  const fallbackCallbacks = fallback.inline_keyboard.flat().map(item => item.callback_data);
  assert.equal(fallbackCallbacks.includes('r:features'), false);
  const aboutButton = fallback.inline_keyboard.flat()
    .find(item => item.callback_data === 'r:about');
  assert.equal(aboutButton.text, 'ℹ️');
  const normalCallbacks = h.welcome.buildWelcomeKeyboard('ar').inline_keyboard.flat()
    .map(item => item.callback_data);
  assert.equal(normalCallbacks.includes('r:welcome:tools'), false);
  assert.equal(normalCallbacks.includes('r:features'), false);
});

test('welcome tools callback opens editor tools and removes the welcome message', async () => {
  const h = await harness({
    extraModules: { welcome: 'lib/welcome' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  await h.welcome.handleWelcomeAboutCallback({
    id: 'welcome-tools',
    from: { id: 1, language_code: 'ar' },
    data: 'r:welcome:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 50 },
  });

  assert.equal(h.records.editorSessions.length, 1);
  const opened = [...h.calls].reverse().find(call =>
    call.method === 'editMessageText' && typeof call.args.text === 'string');
  assert.equal(opened.args.text, h.ui.editorCopy('ar').toolsTextHtml);
  assert.equal(opened.args.message_id, h.records.editorSessions[0].managementMessageId);
  assert.equal(opened.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:emoji:open'), false);
  assert.ok(h.calls.some(call =>
    call.method === 'deleteMessage' && call.args.chat_id === 1 && call.args.message_id === 50));
  assert.equal(h.calls.some(call =>
    call.method === 'editMessageText' && call.args.message_id === 50), false);
});

test('welcome tools sends a new tools message before deleting a reused editor welcome message', async () => {
  const h = await harness({
    extraModules: { welcome: 'lib/welcome' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  await h.session.createEditorSession(1, 1, 50);
  await h.welcome.handleWelcomeAboutCallback({
    id: 'welcome-tools-existing-session',
    from: { id: 1, language_code: 'ar' },
    data: 'r:welcome:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 50 },
  });

  const sendTools = h.calls.findIndex(call =>
    call.method === 'sendMessage' && call.args.text === h.ui.editorCopy('ar').toolsTextHtml);
  const deleteWelcome = h.calls.findIndex(call =>
    call.method === 'deleteMessage' && call.args.message_id === 50);
  assert.ok(sendTools >= 0);
  assert.ok(sendTools < deleteWelcome);
  assert.equal(h.records.editorSessions[0].managementMessageId, 100);
});

test('welcome message remains when tools cannot open because an editor is active elsewhere', async () => {
  const h = await harness({
    extraModules: { welcome: 'lib/welcome' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  await h.session.createEditorSession(1, -1001, 100);
  await h.welcome.handleWelcomeAboutCallback({
    id: 'welcome-tools-busy',
    from: { id: 1, language_code: 'ar' },
    data: 'r:welcome:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 50 },
  });

  assert.equal(h.calls.some(call => call.method === 'deleteMessage' && call.args.message_id === 50), false);
});

test('welcome tools never exposes button management from an existing populated editor', async () => {
  const h = await harness({
    extraModules: { welcome: 'lib/welcome' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  await h.session.createEditorSession(1, 1, 100);
  await h.session.updateEditorSession(1, {
    blocks: [h.blocks.makeBlock('paragraph', { text: 'Existing block' })],
  });
  await h.welcome.handleWelcomeAboutCallback({
    id: 'welcome-tools-populated',
    from: { id: 1, language_code: 'ar' },
    data: 'r:welcome:tools',
    message: { chat: { id: 1, type: 'private' }, message_id: 50 },
  });

  const opened = [...h.calls].reverse().find(call =>
    call.method === 'sendMessage' && call.args.text === h.ui.editorCopy('ar').toolsTextHtml);
  assert.ok(opened);
  assert.equal(opened.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:buttons'), false);
});

test('/channels screen opens the channel section and returns to /tool', async () => {
  const h = await harness({
    extraModules: { autoComplete: 'lib/auto-complete' },
    moduleMocks: {
      'lib/backup-import': {
        getLegacyState: async () => null,
        setLegacyState: async () => {},
      },
    },
  });
  await h.autoComplete.openChannelsTools(1, 'ar');

  const screen = h.calls.find(call => call.method === 'sendMessage');
  assert.match(screen.args.text, /<b>أدوات غنية للقنوات<\/b>/);
  assert.equal(screen.args.parse_mode, 'HTML');
  assert.deepEqual(
    screen.args.reply_markup.inline_keyboard.flat().map(button => button.callback_data),
    ['r:auto:entry', 'r:tool:open'],
  );
});

test('/tool and /channels commands are routed from private messages', async () => {
  const toolHarness = await harness({ extraModules: { message: 'handlers/message' } });
  await toolHarness.message.default({
    message_id: 501,
    from: { id: 501, language_code: 'ar' },
    chat: { id: 501, type: 'private' },
    text: '/tool',
  }, { update: { update_id: 501 } });
  assert.equal(toolHarness.records.editorSessions.length, 1);
  const toolsPanel = [...toolHarness.calls].reverse().find(call =>
    call.method === 'editMessageText' && call.args.text === toolHarness.ui.editorCopy('ar').toolsTextHtml);
  assert.ok(toolsPanel);
  assert.equal(toolsPanel.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:emoji:open'), false);

  const channelsHarness = await harness({ extraModules: { message: 'handlers/message' } });
  await channelsHarness.message.default({
    message_id: 502,
    from: { id: 502, language_code: 'ar' },
    chat: { id: 502, type: 'private' },
    text: '/channels@RichCustomizebot',
  }, { update: { update_id: 502 } });
  const channelsScreen = channelsHarness.calls.find(call => call.method === 'sendMessage');
  assert.ok(channelsScreen);
  assert.deepEqual(
    channelsScreen.args.reply_markup.inline_keyboard.flat().map(button => button.callback_data),
    ['r:auto:entry', 'r:tool:open'],
  );
  assert.equal(channelsHarness.records.editorSessions.length, 0);
});

test('/tool sends a fresh tools message when an editor session already exists', async () => {
  const h = await harness({ extraModules: { message: 'handlers/message' } });
  await h.session.createEditorSession(506, 506, 700);
  await h.message.default({
    message_id: 507,
    from: { id: 506, language_code: 'ar' },
    chat: { id: 506, type: 'private' },
    text: '/tool',
  }, { update: { update_id: 507 } });

  const toolsPanel = h.calls.find(call =>
    call.method === 'sendMessage' && call.args.text === h.ui.editorCopy('ar').toolsTextHtml);
  assert.ok(toolsPanel);
  assert.equal(h.records.editorSessions[0].managementMessageId, 100);
});

test('Telegram start links open tools, channel tools and about in private chat', async () => {
  const toolHarness = await harness({ extraModules: { message: 'handlers/message' } });
  await toolHarness.message.default({
    message_id: 503,
    from: { id: 503, language_code: 'ar' },
    chat: { id: 503, type: 'private' },
    text: '/start tool',
  }, { update: { update_id: 503 } });
  assert.ok(toolHarness.calls.some(call =>
    call.method === 'editMessageText'
      && call.args.text === toolHarness.ui.editorCopy('ar').toolsTextHtml));

  const channelsHarness = await harness({ extraModules: { message: 'handlers/message' } });
  await channelsHarness.message.default({
    message_id: 504,
    from: { id: 504, language_code: 'ar' },
    chat: { id: 504, type: 'private' },
    text: '/start channels',
  }, { update: { update_id: 504 } });
  assert.ok(channelsHarness.calls.some(call =>
    call.method === 'sendMessage'
      && call.args.reply_markup?.inline_keyboard?.flat()
        .some(button => button.callback_data === 'r:auto:entry')));
  assert.equal(channelsHarness.records.editorSessions.length, 0);

  const aboutHarness = await harness({ extraModules: { message: 'handlers/message' } });
  await aboutHarness.message.default({
    message_id: 505,
    from: { id: 505, language_code: 'ar' },
    chat: { id: 505, type: 'private' },
    text: '/start about',
  }, { update: { update_id: 505 } });
  const aboutMessage = aboutHarness.calls.find(call => call.method === 'sendRichMessage');
  assert.equal(aboutMessage.args.rich_message.blocks[0].text, 'حول البوت');
  assert.equal(aboutMessage.args.reply_markup.inline_keyboard[0][0].callback_data, 'r:welcome');
});

test('/tool does not replace an active editor session in another chat', async () => {
  const h = await harness({ extraModules: { editorBlockFlow: 'lib/editor-block-flow' } });
  await h.session.createEditorSession(601, -100601, 700);
  const before = h.clone(h.records.editorSessions[0]);

  const opened = await h.editorBlockFlow.openEditorToolsPanel(601, 601, 'ar');

  assert.equal(opened, false);
  assert.equal(h.records.editorSessions[0].chatId, before.chatId);
  assert.equal(h.records.editorSessions[0].managementChatId, before.managementChatId);
  assert.equal(h.records.editorSessions[0].managementMessageId, before.managementMessageId);
  assert.equal(h.calls.at(-1).method, 'sendMessage');
  assert.equal(h.calls.at(-1).args.chat_id, 601);
});
