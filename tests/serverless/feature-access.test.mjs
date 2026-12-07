import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const userId = 123456789;
const NOW = 1_800_000_000;

async function featureHarness() {
  return harness({
    extraModules: {
      features: 'lib/feature-access',
      auto: 'lib/auto-complete',
      editorImport: 'lib/editor-import',
    },
  });
}

function callback(data, id = 'feature-callback') {
  return {
    id,
    from: { id: userId, language_code: 'ar' },
    data,
    message: { chat: { id: userId, type: 'private' }, message_id: 50 },
  };
}

test('stable feature menu offers early access and signup is idempotent', async () => {
  const h = await featureHarness();

  await h.features.showFeatureMenu(userId, { id: userId, language_code: 'ar' });
  const menu = h.calls.find(call => call.method === 'sendMessage');
  assert.match(menu.args.text, /الميزات/);
  assert.ok(menu.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:feature:soon:auto_completion_signature'));

  await h.features.handleFeatureCallback(callback('r:feature:soon:auto_completion_signature'));
  const details = [...h.calls].reverse().find(call => call.method === 'editMessageText');
  assert.match(details.args.text, /قريباً/);
  assert.ok(details.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:feature:signup:auto_completion_signature'));

  await h.features.handleFeatureCallback(callback(
    'r:feature:signup:auto_completion_signature',
    'signup-one',
  ));
  await h.features.handleFeatureCallback(callback(
    'r:feature:signup:auto_completion_signature',
    'signup-two',
  ));
  assert.equal(h.records.featureWaitlist.length, 1);
  assert.equal(h.records.featureWaitlist[0].userId, userId);
  assert.equal(h.records.featureWaitlist[0].status, 'waiting');
  assert.equal(await h.features.isFeatureAvailable(userId), false);
});

test('editor channels tool uses coming-soon signup for stable users and opens configuration for beta testers', async () => {
  const h = await featureHarness();

  assert.equal(await h.auto.handleAutoCompletionCallback(callback('r:channels_soon')), true);
  const channelTools = [...h.calls].reverse()
    .find(call => call.method === 'editMessageText');
  assert.deepEqual(channelTools.args.reply_markup.inline_keyboard.flat()
    .map(button => button.callback_data), ['r:auto:overview', 'r:tools']);

  assert.equal(await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:overview',
    'stable-auto-overview',
  )), true);
  const stableDetails = [...h.calls].reverse()
    .find(call => call.method === 'editMessageText');
  assert.match(stableDetails.args.text, /^✨ الإكمال التلقائي \| التوقيع\n\n/);
  assert.ok(stableDetails.args.text.indexOf('إضافة بلوكات') > stableDetails.args.text.indexOf('\n\n'));
  assert.match(stableDetails.args.text, /قريباً/);
  assert.ok(stableDetails.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:feature:signup:auto_completion_signature'));
  assert.deepEqual(stableDetails.args.reply_markup.inline_keyboard.flat()
    .map(button => button.callback_data), [
    'r:feature:signup:auto_completion_signature',
    'r:channels_soon',
  ]);

  await h.features.addBetaUser(userId, 8997225441);
  assert.equal(await h.auto.handleAutoCompletionCallback(callback(
    'r:auto:overview',
    'beta-channel-entry',
  )), true);
  const betaDetails = [...h.calls].reverse()
    .find(call => call.method === 'editMessageText');
  assert.ok(betaDetails);
  assert.match(betaDetails.args.text, /ميزة تجريبية/);
  assert.ok(betaDetails.args.reply_markup.inline_keyboard.flat()
    .some(button => button.callback_data === 'r:auto:home'));
});

test('beta access is developer-managed and removable independently of feature release', async () => {
  const h = await featureHarness();
  assert.equal(await h.features.isFeatureAvailable(userId), false);
  await h.features.addBetaUser(userId, 8997225441);
  assert.equal(await h.features.isFeatureAvailable(userId), true);
  assert.deepEqual((await h.features.listBetaUsers()).map(row => row.userId), [userId]);
  await h.features.removeBetaUser(userId);
  assert.equal(await h.features.isFeatureAvailable(userId), false);
});

test('general release notices are queued in bounded batches and sent only once', async () => {
  const h = await featureHarness();
  await h.features.handleFeatureCallback(callback(
    'r:feature:signup:auto_completion_signature',
  ));
  const released = [{
    key: 'auto_completion_signature',
    status: 'released',
  }];

  assert.equal(await h.features.runFeatureReleaseTick(NOW, released), 1);
  assert.equal(h.records.featureWaitlist[0].status, 'sent');
  assert.equal(h.records.featureWaitlist[0].notifiedAt, NOW);
  const notice = h.calls.find(call => call.method === 'sendMessage'
    && call.args.chat_id === userId);
  assert.match(notice.args.text, /متاحة للجميع/);
  assert.equal(await h.features.runFeatureReleaseTick(NOW + 60, released), 0);
  assert.equal(h.calls.filter(call => call.method === 'sendMessage'
    && call.args.chat_id === userId).length, 1);
});

test('ambiguous release delivery is not blindly retried', async () => {
  const h = await featureHarness();
  await h.features.handleFeatureCallback(callback(
    'r:feature:signup:auto_completion_signature',
  ));
  h.apiState.messageSendErrors = {
    [String(userId)]: new Error('network outcome unknown'),
  };
  const released = [{
    key: 'auto_completion_signature',
    status: 'released',
  }];

  await h.features.runFeatureReleaseTick(NOW, released);
  assert.equal(h.records.featureWaitlist[0].status, 'uncertain');
  h.apiState.messageSendErrors = null;
  assert.equal(await h.features.runFeatureReleaseTick(NOW + 60, released), 0);
  assert.equal(h.calls.filter(call => call.method === 'sendMessage'
    && call.args.chat_id === userId).length, 1);
});
