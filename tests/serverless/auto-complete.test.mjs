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
      editorSession: 'lib/editor-session',
      feature: 'lib/feature-access',
    },
  });
  h.apiState.me = { id: botId, is_bot: true, username: 'RichCustomizebot' };
  h.apiState.members = {
    [channelId + ':' + botId]: {
      status: 'administrator',
      can_edit_messages: true,
      can_post_messages: true,
      can_delete_messages: true,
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

test('channel post showcase records the replacement returned by auto-completion', async () => {
  const remembered = [];
  const h = await harness({
    extraModules: { channelPost: 'handlers/channel_post' },
    moduleMocks: {
      'lib/showcase': {
        rememberShowcaseChannelPost: async (message) => remembered.push(message),
        handleShowcaseCallback: async () => false,
        handleShowcaseMessage: async () => false,
      },
      'lib/request-guard': {
        claimUpdate: async () => true,
        releaseUpdate: async () => {},
        allowCallbackRequest: async () => true,
        allowBridgeRequest: async () => true,
        allowMiniAppEndpointRequest: async () => true,
      },
      'lib/usage-stats': {
        observeRequest: async () => {},
        recordOperation: async () => {},
        exportUsageStats: async () => ({}),
        importUsageStats: async () => {},
        usageSummary: async () => ({}),
        usageUsersPage: async () => ({}),
      },
      'lib/auto-complete': {
        applyAutoCompletionToChannelPost: async () => ({
          chat: { id: channelId, type: 'channel' },
          message_id: 100,
          rich_message: { blocks: [{ type: 'video', file_id: 'replacement-video' }] },
        }),
        applyAutoCompletionToPublish: async (_userId, _chatId, blocks) => blocks,
        handleAutoCompletionCallback: async () => false,
        handleAutoCompletionMessage: async () => false,
        openChannelsTools: async () => false,
      },
      'lib/error-log': { logError: async () => {} },
    },
  });

  await h.channelPost.default({
    chat: { id: channelId, type: 'channel' },
    message_id: 95,
    video: [{ file_id: 'original-video' }],
  }, { update: { update_id: 4321 } });

  assert.equal(remembered.length, 1);
  assert.equal(remembered[0].message_id, 100);
  assert.equal(remembered[0].rich_message.blocks[0].file_id, 'replacement-video');
});

function callback(data, id = 'auto-' + data) {
  return {
    id,
    from: { id: userId, language_code: 'ar' },
    data,
    message: { chat: { id: userId, type: 'private' }, message_id: 50 },
  };
}

function addMediaFilterConfig(h, mediaType) {
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Media group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: [mediaType] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });
}

test('beta tester creates a group and controls its enabled state from group settings', async () => {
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
  await h.auto.handleAutoCompletionCallback(callback('r:auto:create:' + channelId));
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    text: 'Default group',
  }), true);

  assert.equal(h.records.autoCompletionConfigs.length, 1);
  assert.equal(h.records.autoCompletionConfigs[0].ownerId, userId);
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 0);
  const groupId = h.records.autoCompletionConfigs[0].groups[0].id;
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, false);
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:g-toggle:' + channelId + ':' + groupId,
  ));
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 1);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, true);
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:g-toggle:' + channelId + ':' + groupId,
  ));
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 0);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, false);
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

test('block selection includes supported media additions and channel settings require current edit rights', async () => {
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
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [{
      id: 'group01',
      name: 'Group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:pick-page:' + channelId + ':group01:header',
  ));
  const pageButtons = h.calls.filter(call => call.method === 'editMessageText').at(-1)
    .args.reply_markup.inline_keyboard.flat();
  assert.equal(pageButtons.filter(button => button.callback_data.startsWith('r:auto:source:')).length, 2);
  assert.ok(pageButtons.some(button => button.text.includes('Media')));

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:pick-page:' + channelId + ':group01:media',
  ));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:source:' + channelId + ':group01:media:0',
  ));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:block:' + channelId + ':group01:media:0',
  ));
  assert.match(JSON.stringify(h.records.autoCompletionConfigs[0].groups[0].media.blocks), /photo-file/);

  h.apiState.members[channelId + ':' + botId].can_edit_messages = false;
  await h.auto.handleAutoCompletionCallback(callback('r:auto:channel:' + channelId));
  assert.equal(h.records.autoCompletionConfigs.length, 1);
  assert.equal(h.calls.at(-1).method, 'answerCallbackQuery');
  assert.equal(h.calls.at(-1).args.show_alert, true);
});

test('channels menu shows a plain auto-completion button and group state is controlled only inside group settings', async () => {
  const h = await autoHarness();
  await h.auto.handleAutoCompletionCallback(callback('r:channels_soon'));
  let screen = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  const tools = screen.args.reply_markup.inline_keyboard.flat();
  assert.equal(
    screen.args.text,
    '<b>أدوات غنية للقنوات</b>\n\n'
      + '<b>الإكمال التلقائي</b> : إضافة بلوكات محفوظة تلقائياً إلى منشورات القناة.\n\n',
  );
  assert.equal(screen.args.parse_mode, 'HTML');
  assert.equal(tools[0].text, 'الإكمال التلقائي');
  assert.equal(tools[0].callback_data, 'r:auto:entry');

  for (const locale of h.i18n.supportedLocales()) {
    await h.auto.openChannelsTools(userId, locale);
    screen = h.calls.filter(call => call.method === 'sendMessage').at(-1);
    const name = h.feature.featureText(locale, 'featureName').split('|')[0].trim();
    const title = h.feature.featureText(locale, 'channelsToolsTitle');
    assert.equal(
      screen.args.text,
      h.text.richTextToHtml([
        { type: 'bold', text: title },
        '\n\n',
        { type: 'bold', text: name },
        ' : ',
        h.feature.featureText(locale, 'description'),
        '\n\n',
      ]),
      `${locale} channel tools should explain auto-completion`,
    );
    assert.equal(screen.args.parse_mode, 'HTML', `${locale} channel tools should use HTML formatting`);
  }

  await h.auto.handleAutoCompletionCallback(callback('r:auto:entry'));
  assert.match(h.calls.filter(call => call.method === 'editMessageText').at(-1)
    .args.text, /اختر قناة/);
  await h.auto.handleAutoCompletionCallback(callback('r:auto:channel:' + channelId));
  const channelSettings = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  const channelButtons = channelSettings.args.reply_markup.inline_keyboard.flat();
  assert.ok(channelButtons.some(button => button.callback_data === 'r:auto:create:' + channelId));
  assert.ok(!channelButtons.some(button => button.callback_data.startsWith('r:auto:toggle:')));

  await h.auto.handleAutoCompletionCallback(callback('r:auto:create:' + channelId));
  assert.equal(h.records.autoCompletionConfigs[0].pendingInput.kind, 'createGroup');
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    text: 'مجموعة الإطلاق',
  }), true);

  const config = h.records.autoCompletionConfigs[0];
  const group = config.groups[0];
  assert.equal(group.name, 'مجموعة الإطلاق');
  assert.equal(config.enabled, 0);
  assert.equal(group.enabled, false);
  const groupSettings = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  const groupButtons = groupSettings.args.reply_markup.inline_keyboard.flat();
  assert.ok(groupButtons[0].text.startsWith('🔌 ❌'));
  assert.ok(groupButtons[0].callback_data === 'r:auto:g-toggle:' + channelId + ':' + group.id);

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:g-toggle:' + channelId + ':' + group.id,
  ));
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, true);
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 1);
  assert.ok(h.calls.filter(call => call.method === 'editMessageText').at(-1)
    .args.reply_markup.inline_keyboard.flat()[0].text.startsWith('🔌 ✅'));

  await h.auto.handleAutoCompletionCallback(callback('r:auto:create:' + channelId));
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    text: 'مجموعة ثانية',
  }), true);
  const secondGroup = h.records.autoCompletionConfigs[0].groups[1];
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, true);
  assert.equal(secondGroup.enabled, false);
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 1);

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:g-toggle:' + channelId + ':' + secondGroup.id,
  ));
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].enabled, false);
  assert.equal(h.records.autoCompletionConfigs[0].groups[1].enabled, true);
  assert.equal(h.records.autoCompletionConfigs[0].enabled, 1);
});

test('header and signature select one saved block rather than copying an entire page', async () => {
  const h = await autoHarness();
  const blocks = [
    ...h.editorImport.messageToBlocks({ text: 'First block' }),
    ...h.editorImport.messageToBlocks({ text: 'Second block' }),
  ];
  h.records.richPages[0].blocks = blocks;
  const group = {
    id: 'group01',
    name: 'Group',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:pick-page:' + channelId + ':group01:header',
  ));
  const sourceScreen = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  const signaturePageButton = sourceScreen.args.reply_markup.inline_keyboard.flat()
    .find(button => button.text.includes('Signature'));
  const sourcePageIndex = Number(signaturePageButton.callback_data.split(':').at(-1));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:source:' + channelId + ':group01:header:' + sourcePageIndex,
  ));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:block:' + channelId + ':group01:header:1',
  ));

  const selected = h.records.autoCompletionConfigs[0].groups[0].header.blocks;
  assert.equal(selected.length, 1);
  assert.match(JSON.stringify(selected[0]), /Second block/);
  assert.doesNotMatch(JSON.stringify(selected), /First block/);
});

test('group screen summarizes each target, pairs preview buttons, and accepts plain text additions', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Group',
    enabled: true,
    header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Header text' }) },
    signature: { pageId: null, blocks: [] },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback('r:auto:group:' + channelId + ':group01'));
  let screen = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  assert.match(screen.args.text, /رأس الصفحة: ✅ مفعل — Header text/);
  assert.match(screen.args.text, /التوقيع: ❌ غير مفعل/);
  assert.ok(screen.args.reply_markup.inline_keyboard.some(row => (
    row.length === 2
    && row.some(button => button.callback_data === 'r:auto:preview:' + channelId + ':group01:header')
  )));

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:preview:' + channelId + ':group01:header',
  ));
  const preview = h.calls.filter(call => call.method === 'sendRichMessage').at(-1);
  assert.equal(preview.args.chat_id, userId);
  assert.match(JSON.stringify(preview.args.rich_message), /Header text/);
  assert.ok(preview.args.reply_markup.inline_keyboard.flat().some(button => (
    button.callback_data === 'r:auto:unset:' + channelId + ':group01:header'
  )));

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:target:' + channelId + ':group01:signature',
  ));
  screen = h.calls.filter(call => call.method === 'editMessageText').at(-1);
  assert.ok(screen.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:auto:text:' + channelId + ':group01:signature'));
  assert.ok(screen.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:ae:o:' + channelId + ':group01:signature'
      && button.text.includes('بلوك من المحرر')));
  assert.equal(screen.args.reply_markup.inline_keyboard.flat()
    .some(button => button.text.includes('محرر مستقل')), false);
  assert.equal(screen.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:auto:editor-source:' + channelId + ':group01:signature'), false);
  assert.ok(screen.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:auto:pick-page:' + channelId + ':group01:signature'));

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:text:' + channelId + ':group01:signature',
  ));
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    text: 'Plain signature',
  }), true);
  assert.match(JSON.stringify(h.records.autoCompletionConfigs[0].groups[0].signature.blocks), /Plain signature/);
});

test('group buttons ask for a validated format instead of offering saved buttons', async () => {
  const h = await autoHarness();
  h.records.richPages[0].buttons = [{ text: 'Saved button', url: 'https://saved.example' }];
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Group',
      enabled: false,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: null,
    enabled: 0,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:target:' + channelId + ':group01:buttons',
  ));
  const guide = h.calls.find(call => call.method === 'sendRichMessage');
  assert.match(JSON.stringify(guide.args.rich_message), /دليل الأزرار داخل النص/);
  assert.match(JSON.stringify(guide.args.rich_message), /https:\/\/t\.me\/username/);
  assert.match(JSON.stringify(guide.args.rich_message), /USER الذي يتطلب منتقي الحسابات غير متاح/);
  assert.doesNotMatch(JSON.stringify(guide.args.rich_message), /Profile - USER/);
  const prompt = h.calls.find(call => call.method === 'sendMessage'
    && /تنسيق الزر الجديد/.test(call.args.text));
  assert.match(prompt.args.text, /تنسيق الزر الجديد/);
  assert.equal(prompt.args.reply_markup, undefined);
  assert.equal(h.records.autoCompletionConfigs[0].pendingInput.kind, 'groupButtons');
  const promptId = h.records.autoCompletionConfigs[0].pendingInput.promptMessageId;
  assert.ok(promptId > 0);
  assert.equal(h.records.autoCompletionConfigs.length, 1);
  assert.equal(h.calls.some(call => call.method === 'editMessageText'
    && /أزرار محفوظة/.test(call.args.text)), false);

  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: promptId },
    text: 'Website - https://example.com #b',
  }), true);
  const group = h.records.autoCompletionConfigs[0].groups[0];
  assert.equal(group.buttons.items.length, 1);
  assert.equal(group.buttons.items[0].text, 'Website');
  assert.equal(group.buttons.items[0].url, 'https://example.com');
  assert.equal(h.records.autoCompletionConfigs[0].pendingInput, null);

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:target:' + channelId + ':group01:buttons',
  ));
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: h.records.autoCompletionConfigs[0].pendingInput.promptMessageId },
    text: 'not a button',
  }), true);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].buttons.items.length, 1);
  assert.ok(h.calls.some(call => call.method === 'sendMessage'
    && /صيغة الزر غير صحيحة/.test(call.args.text)));

  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: h.records.autoCompletionConfigs[0].pendingInput.promptMessageId },
    text: '-',
  }), true);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].buttons.items.length, 0);
});

test('media additions are rendered inside the original text post', async () => {
  const h = await autoHarness();
  const mediaBlock = h.editorImport.messageToBlocks({
    photo: [{ file_id: 'chosen-photo' }],
  });
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Media group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: mediaBlock },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  assert.equal(await h.auto.applyAutoCompletionToChannelPost({
    chat: { id: channelId, type: 'channel' },
    message_id: 94,
    text: 'Text post',
  }), true);
  const edit = h.calls.find(call => call.method === 'editMessageText');
  assert.match(JSON.stringify(edit.args.rich_message), /chosen-photo/);
  assert.match(JSON.stringify(edit.args.rich_message), /Text post/);
  assert.equal(edit.args.chat_id, channelId);
});

test('video channel posts become rich media messages before the original is deleted', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Video group',
      enabled: true,
      header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Video header' }) },
      signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Video signature' }) },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: ['👍'],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['video'] },
    }, {
      id: 'text-only',
      name: 'Text only',
      enabled: true,
      header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Wrong header' }) },
      signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Wrong signature' }) },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 95,
    video: [{ file_id: 'channel-video' }],
    caption: 'A video caption',
    caption_entities: [],
  };
  const replacement = await h.auto.applyAutoCompletionToChannelPost(post);
  assert.equal(replacement.message_id, 100);
  const send = h.calls.find(call => call.method === 'sendRichMessage');
  const remove = h.calls.find(call => call.method === 'deleteMessage');
  assert.ok(send);
  assert.ok(remove);
  assert.match(JSON.stringify(send.args.rich_message), /channel-video/);
  assert.match(JSON.stringify(send.args.rich_message), /A video caption/);
  assert.match(JSON.stringify(send.args.rich_message), /Video header/);
  assert.match(JSON.stringify(send.args.rich_message), /Video signature/);
  assert.doesNotMatch(JSON.stringify(send.args.rich_message), /Wrong header|Wrong signature/);
  assert.equal(send.args.chat_id, channelId);
  assert.equal(remove.args.chat_id, channelId);
  assert.equal(remove.args.message_id, 95);
  assert.ok(h.calls.indexOf(send) < h.calls.indexOf(remove));
  assert.equal(h.calls.some(call => call.method === 'editMessageCaption'
    || call.method === 'editMessageText'), false);
  assert.equal(h.records.autoCompletionPostEvents.find(event => event.messageId === 95).status, 'replaced');
  assert.equal(h.records.autoCompletionPostEvents.find(event => event.messageId === 100).status, 'applied');

  const reactionButton = send.args.reply_markup.inline_keyboard.flat()
    .find(button => button.callback_data === 'r:acr:group01:0');
  await h.auto.handleAutoCompletionCallback({
    ...callback('r:acr:group01:0'),
    message: {
      chat: { id: channelId, type: 'channel' },
      message_id: 100,
      reply_markup: send.args.reply_markup,
    },
  });
  assert.ok(reactionButton);
  assert.equal(h.records.autoCompletionReactions.at(-1).messageId, 100);
});

test('photo channel posts become rich media messages before the original is deleted', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'photo-group',
      name: 'Photo group',
      enabled: true,
      header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Photo header' }) },
      signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Photo signature' }) },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['photo'] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 96,
    photo: [{ file_id: 'channel-photo' }],
    caption: 'The photo caption',
    caption_entities: [],
  };
  const replacement = await h.auto.applyAutoCompletionToChannelPost(post);
  assert.equal(replacement.message_id, 100);
  const send = h.calls.find(call => call.method === 'sendRichMessage');
  const remove = h.calls.find(call => call.method === 'deleteMessage');
  assert.ok(send);
  assert.ok(remove);
  assert.match(JSON.stringify(send.args.rich_message), /channel-photo/);
  assert.match(JSON.stringify(send.args.rich_message), /Photo header/);
  assert.match(JSON.stringify(send.args.rich_message), /The photo caption/);
  assert.match(JSON.stringify(send.args.rich_message), /Photo signature/);
  assert.ok(h.calls.indexOf(send) < h.calls.indexOf(remove));
  assert.equal(remove.args.message_id, 96);
});

test('long media captions are preserved in the rich replacement without the caption limit', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'caption-limit',
      name: 'Caption limit',
      enabled: true,
      header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'H'.repeat(600) }) },
      signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'S'.repeat(600) }) },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['photo'] },
    }],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 97,
    photo: [{ file_id: 'long-caption-photo' }],
    caption: 'C'.repeat(600),
    caption_entities: [],
  };
  const replacement = await h.auto.applyAutoCompletionToChannelPost(post);
  assert.equal(replacement.message_id, 100);
  const send = h.calls.find(call => call.method === 'sendRichMessage');
  assert.ok(send);
  assert.match(JSON.stringify(send.args.rich_message), /C{600}/);
  assert.ok(h.calls.some(call => call.method === 'deleteMessage'
    && call.args.message_id === 97));
});

test('a failed rich repost never deletes the original media post', async () => {
  const h = await autoHarness();
  addMediaFilterConfig(h, 'video');
  h.apiState.richSendError = 'rich media send failed';
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 98,
    video: [{ file_id: 'source-video' }],
    caption: 'Original caption',
  };

  await assert.rejects(h.auto.applyAutoCompletionToChannelPost(post), /rich media send failed/);
  assert.equal(h.calls.some(call => call.method === 'deleteMessage'), false);
  assert.equal(h.records.autoCompletionPostEvents[0].status, 'uncertain');
});

test('a failed original deletion leaves the new rich post and records the uncertain state', async () => {
  const h = await autoHarness();
  addMediaFilterConfig(h, 'video');
  h.apiState.richSendResult = { message_id: 101, chat: { id: channelId } };
  h.apiState.deleteMessageError = "Bad Request: message can't be deleted";
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 99,
    video: [{ file_id: 'source-video' }],
    caption: 'Original caption',
  };

  await assert.rejects(h.auto.applyAutoCompletionToChannelPost(post), /can't be deleted/);
  assert.ok(h.calls.some(call => call.method === 'sendRichMessage'));
  assert.ok(h.calls.some(call => call.method === 'deleteMessage'
    && call.args.message_id === 99));
  assert.equal(h.records.autoCompletionPostEvents.find(event => event.messageId === 99).status, 'delete_uncertain');
  assert.equal(h.records.autoCompletionPostEvents.find(event => event.messageId === 101).status, 'delete_uncertain');
});

test('media replacement requires channel post and delete permissions', async () => {
  const h = await autoHarness();
  addMediaFilterConfig(h, 'video');
  h.apiState.members[channelId + ':' + botId].can_delete_messages = false;
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 102,
    video: [{ file_id: 'source-video' }],
    caption: 'Original caption',
  };

  await assert.rejects(
    h.auto.applyAutoCompletionToChannelPost(post),
    /CHANNEL_REPLACEMENT_PERMISSION_REQUIRED/,
  );
  assert.equal(h.calls.some(call => call.method === 'sendRichMessage'
    || call.method === 'deleteMessage'), false);
  assert.equal(h.records.autoCompletionPostEvents.length, 0);
});

test('media albums are left intact instead of being split into separate rich posts', async () => {
  const h = await autoHarness();
  addMediaFilterConfig(h, 'video');
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 103,
    media_group_id: 'album-1',
    video: [{ file_id: 'album-video' }],
    caption: 'Album caption',
  };

  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), false);
  assert.equal(h.calls.some(call => ['sendRichMessage', 'deleteMessage', 'editMessageText']
    .includes(call.method)), false);
});

test('editor source picker copies a block without changing the existing editor session', async () => {
  const h = await autoHarness();
  const editorBlocks = h.editorImport.messageToBlocks({ text: 'Unsaved editor block' });
  await h.editorSession.createEditorSession(userId, userId, 73);
  await h.editorSession.updateEditorSession(userId, {
    blocks: editorBlocks,
    currentPageId: null,
  });
  const group = {
    id: 'group01',
    name: 'Group',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:editor-source:' + channelId + ':group01:header',
  ));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:editor-block:' + channelId + ':group01:header:0',
  ));
  const savedSession = await h.editorSession.loadEditorSession(userId, { touch: false });
  assert.match(JSON.stringify(h.records.autoCompletionConfigs[0].groups[0].header.blocks), /Unsaved editor block/);
  assert.match(JSON.stringify(savedSession.blocks), /Unsaved editor block/);
  assert.equal(savedSession.managementMessageId, 73);
});

test('group filters, trigger command, header, signature and separator sticker apply once to channel text', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Launch posts',
    enabled: true,
    header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'HEADER' }) },
    signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'SIGNATURE' }) },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: 'sticker-file',
    reactions: [],
    filters: {
      triggerWords: ['Launch'],
      blockWords: ['blocked'],
      triggerCommand: 'go',
      mediaTypes: ['text'],
    },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 91,
    text: '/go Launch message',
    entities: [{ type: 'bot_command', offset: 0, length: 3 }],
  };

  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), true);
  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), false);
  const edit = h.calls.find(call => call.method === 'editMessageText');
  assert.match(JSON.stringify(edit.args.rich_message), /HEADER/);
  assert.match(JSON.stringify(edit.args.rich_message), /SIGNATURE/);
  assert.match(JSON.stringify(edit.args.rich_message), /Launch message/);
  assert.doesNotMatch(JSON.stringify(edit.args.rich_message), /\/go/);
  assert.equal(h.calls.filter(call => call.method === 'sendSticker').length, 1);
  assert.equal(h.records.autoCompletionPostEvents[0].status, 'applied');

  assert.equal(await h.auto.applyAutoCompletionToChannelPost({
    ...post,
    message_id: 92,
    text: '/go blocked Launch message',
  }), false);
  assert.equal(h.records.autoCompletionPostEvents.length, 1);
});

test('reaction buttons toggle one user vote and update the displayed count', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Reactions',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: ['👍'],
    filters: {
      triggerWords: [],
      blockWords: [],
      triggerCommand: '',
      mediaTypes: ['text'],
    },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 93,
    text: 'Post with reaction',
  };
  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), true);

  const reactionButton = h.calls.find(call => call.method === 'editMessageText')
    .args.reply_markup.inline_keyboard.flat()
    .find(button => button.callback_data === 'r:acr:group01:0');
  assert.equal(reactionButton.text, '👍 0');
  const tap = {
    ...callback('r:acr:group01:0'),
    message: {
      chat: { id: channelId, type: 'channel' },
      message_id: post.message_id,
      reply_markup: { inline_keyboard: [[reactionButton]] },
    },
  };

  await h.auto.handleAutoCompletionCallback(tap);
  assert.equal(h.records.autoCompletionReactions[0].active, 1);
  assert.equal(h.calls.filter(call => call.method === 'editMessageReplyMarkup').at(-1)
    .args.reply_markup.inline_keyboard[0][0].text, '👍 1');
  await h.auto.handleAutoCompletionCallback({
    ...tap,
    id: 'second-tap',
    message: {
      ...tap.message,
      reply_markup: h.calls.filter(call => call.method === 'editMessageReplyMarkup').at(-1)
        .args.reply_markup,
    },
  });
  assert.equal(h.records.autoCompletionReactions[0].active, 0);
  assert.equal(h.calls.filter(call => call.method === 'editMessageReplyMarkup').at(-1)
    .args.reply_markup.inline_keyboard[0][0].text, '👍 0');
});

test('existing reaction buttons keep recording votes after their source group is deleted', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Reactions',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: ['👍', '🔥'],
    filters: {
      triggerWords: [],
      blockWords: [],
      triggerCommand: '',
      mediaTypes: ['text'],
    },
  };
  const config = {
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  };
  h.records.autoCompletionConfigs.push(config);
  const post = {
    chat: { id: channelId, type: 'channel' },
    message_id: 94,
    text: 'Post with reactions',
  };
  assert.equal(await h.auto.applyAutoCompletionToChannelPost(post), true);

  let markup = h.calls.find(call => call.method === 'editMessageText').args.reply_markup;
  const buttons = markup.inline_keyboard.flat();
  assert.deepEqual(buttons.map(button => button.text), ['👍 0', '🔥 0']);

  config.groups = [];
  config.enabled = 0;
  for (const [index, button] of buttons.entries()) {
    await h.auto.handleAutoCompletionCallback({
      ...callback(button.callback_data, 'after-delete-' + index),
      message: {
        chat: { id: channelId, type: 'channel' },
        message_id: post.message_id,
        reply_markup: markup,
      },
    });
    markup = h.calls.filter(call => call.method === 'editMessageReplyMarkup').at(-1)
      .args.reply_markup;
  }

  assert.deepEqual(markup.inline_keyboard.flat().map(button => button.text), ['👍 1', '🔥 1']);
  assert.deepEqual(h.records.autoCompletionReactions.map(reaction => reaction.active), [1, 1]);
});

test('parallel auto-completion editor offers rich blocks without changing the main editor session', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Parallel editor',
    enabled: true,
    header: { pageId: null, blocks: [] },
    signature: { pageId: null, blocks: [] },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });
  const mainSession = {
    userId,
    chatId: userId,
    state: 'managing',
    blocks: h.editorImport.messageToBlocks({ text: 'Main editor draft' }),
  };
  h.records.editorSessions.push(mainSession);
  const unchangedMainSession = JSON.stringify(mainSession);

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:target:' + channelId + ':group01:signature',
  ));
  await h.auto.handleAutoCompletionCallback(callback(
    'r:ae:o:' + channelId + ':group01:signature',
  ));
  const chooser = h.calls.filter(call => call.method === 'editMessageText').at(-1)
    .args.reply_markup.inline_keyboard.flat();
  for (const button of chooser) {
    assert.ok(Buffer.byteLength(button.callback_data || '', 'utf8') <= 64);
  }
  for (const type of ['paragraph', 'heading', 'table', 'photo', 'map', 'details']) {
    assert.ok(chooser.some(button => button.callback_data
      === 'r:ae:t:' + channelId + ':group01:signature:' + type));
  }

  await h.auto.handleAutoCompletionCallback(callback(
    'r:ae:t:' + channelId + ':group01:signature:paragraph',
  ));
  const promptCall = h.calls.filter(call => call.method === 'sendMessage').at(-1);
  assert.equal(Number(promptCall.args.chat_id), userId);
  assert.notEqual(Number(promptCall.args.chat_id), channelId);
  assert.match(promptCall.args.text, /ردّ على هذه الرسالة/);
  assert.equal(promptCall.args.reply_markup, undefined);
  const prompt = h.records.autoCompletionConfigs[0].pendingInput.promptMessageId;
  assert.ok(prompt > 0);
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    text: 'Main editor input must not be captured',
  }), false);
  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: prompt },
    text: 'Independent signature paragraph',
  }), true);

  assert.equal(h.records.autoCompletionConfigs[0].pendingInput, null);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].signature.blocks.length, 1);
  assert.equal(h.records.autoCompletionConfigs[0].groups[0].signature.blocks[0].type, 'paragraph');
  assert.ok(h.calls.some(call => call.method === 'sendMessage'
    && /تم حفظ البلوك وإغلاق المحرر/.test(call.args.text)));
  assert.equal(JSON.stringify(h.records.editorSessions[0]), unchangedMainSession);
  assert.equal(JSON.stringify(h.records.editorSessions[0]), unchangedMainSession);
});

test('parallel Details content accepts nested Details from a rich message', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: {
      userId,
      kind: 'parallelEditor',
      groupId: 'group01',
      additionKind: 'signature',
      stage: 'details_content',
      selectedType: 'details',
      addPayload: { summary_text: 'Outer details' },
      blocks: [],
      menuMessageId: 50,
      promptMessageId: 900,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    },
    enabled: 1,
    updatedAt: 1,
  });

  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: 900 },
    rich_message: {
      blocks: [{
        type: 'details',
        summary: 'Nested details',
        blocks: [{ type: 'paragraph', text: [{ type: 'plain', text: 'Nested content' }] }],
      }],
    },
  }), true);

  const config = h.records.autoCompletionConfigs[0];
  assert.equal(config.pendingInput, null);
  const savedDetails = config.groups[0].signature.blocks[0];
  assert.equal(savedDetails.type, 'details');
  assert.equal(savedDetails.data.summary_text, 'Outer details');
  assert.equal(savedDetails.data.children[0].type, 'details');
  assert.equal(savedDetails.data.children[0].data.children[0].type, 'text');
  assert.ok(h.calls.some(call => call.method === 'sendMessage'
    && /تم حفظ البلوك وإغلاق المحرر/.test(call.args.text)));
  assert.equal(h.calls.some(call => call.method === 'sendMessage'
    && /المدخل لا يطابق نوع البلوك المحدد/.test(call.args.text)), false);
});

test('parallel editor recovers an input stage left without a prompt message ID', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    sourcePageId: null,
    blocks: [],
    groups: [{
      id: 'group01',
      name: 'Group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: {
      userId,
      kind: 'parallelEditor',
      groupId: 'group01',
      additionKind: 'signature',
      stage: 'expandable_content',
      selectedType: 'expandable_blockquote',
      blocks: h.editorImport.messageToBlocks({ text: 'Keep this draft block' }),
      menuMessageId: 50,
      promptMessageId: null,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    },
    enabled: 1,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback(
    'r:ae:t:' + channelId + ':group01:signature:paragraph',
  ));

  const pending = h.records.autoCompletionConfigs[0].pendingInput;
  assert.equal(pending.stage, 'content');
  assert.equal(pending.selectedType, 'paragraph');
  assert.ok(pending.promptMessageId > 0);
  assert.equal(pending.blocks.length, 1);
  assert.ok(h.calls.some(call => call.method === 'sendMessage'
    && /ردّ على هذه الرسالة/.test(call.args.text)));
  assert.equal(h.calls.some(call => call.method === 'answerCallbackQuery'
    && call.args.show_alert
    && /اختيار غير صالح/.test(call.args.text || '')), false);
});

test('opening another parallel editor discards the old draft and invalidates its prompt and menu', async () => {
  const h = await autoHarness();
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [{
      id: 'group01',
      name: 'Group',
      enabled: true,
      header: { pageId: null, blocks: [] },
      signature: { pageId: null, blocks: [] },
      media: { pageId: null, blocks: [] },
      buttons: { pageId: null, items: [], perRow: 1 },
      stickerFileId: null,
      reactions: [],
      filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
    }],
    pendingInput: {
      userId,
      kind: 'parallelEditor',
      groupId: 'group01',
      additionKind: 'signature',
      stage: 'content',
      selectedType: 'paragraph',
      blocks: h.editorImport.messageToBlocks({ text: 'Unsaved previous draft' }),
      menuMessageId: 50,
      promptMessageId: 900,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    },
    enabled: 1,
    updatedAt: 1,
  });
  const openSignature = {
    ...callback('r:ae:o:' + channelId + ':group01:signature'),
    message: { chat: { id: userId, type: 'private' }, message_id: 51 },
  };

  await h.auto.handleAutoCompletionCallback(openSignature);

  const current = h.records.autoCompletionConfigs[0].pendingInput;
  assert.equal(current.additionKind, 'signature');
  assert.equal(current.stage, 'choose');
  assert.equal(current.promptMessageId, null);
  assert.equal(current.menuMessageId, 51);
  assert.equal(current.blocks.length, 0);
  assert.ok(h.calls.some(call => call.method === 'answerCallbackQuery'
    && /أُغلق المحرر السابق وأُلغيت مسودته/.test(call.args.text || '')));

  assert.equal(await h.auto.handleAutoCompletionMessage({
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'ar' },
    reply_to_message: { message_id: 900 },
    text: 'Reply from the expired editor',
  }), false);
  await h.auto.handleAutoCompletionCallback(callback(
    'r:ae:t:' + channelId + ':group01:signature:paragraph',
  ));
  assert.equal(h.records.autoCompletionConfigs[0].pendingInput.stage, 'choose');
  assert.ok(h.calls.some(call => call.method === 'answerCallbackQuery'
    && /انتهت صلاحية شاشة المحرر/.test(call.args.text || '')));
});

test('deleting a signature from its preview clears only that group addition', async () => {
  const h = await autoHarness();
  const group = {
    id: 'group01',
    name: 'Group',
    enabled: true,
    header: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Keep header' }) },
    signature: { pageId: null, blocks: h.editorImport.messageToBlocks({ text: 'Remove signature' }) },
    media: { pageId: null, blocks: [] },
    buttons: { pageId: null, items: [], perRow: 1 },
    stickerFileId: null,
    reactions: [],
    filters: { triggerWords: [], blockWords: [], triggerCommand: '', mediaTypes: ['text'] },
  };
  h.records.autoCompletionConfigs.push({
    chatId: channelId,
    ownerId: userId,
    groups: [group],
    pendingInput: null,
    enabled: 1,
    updatedAt: 1,
  });

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:preview:' + channelId + ':group01:signature',
  ));
  const preview = h.calls.filter(call => call.method === 'sendRichMessage').at(-1);
  assert.match(JSON.stringify(preview.args.rich_message), /Remove signature/);
  assert.ok(preview.args.reply_markup.inline_keyboard.flat().some(button => (
    button.callback_data === 'r:auto:unset:' + channelId + ':group01:signature'
  )));

  await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:unset:' + channelId + ':group01:signature',
  ));
  const savedGroup = h.records.autoCompletionConfigs[0].groups[0];
  assert.equal(savedGroup.signature.blocks.length, 0);
  assert.match(JSON.stringify(savedGroup.header.blocks), /Keep header/);
});
