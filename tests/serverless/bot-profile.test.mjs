import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('Telegram command menu includes localized tools and channel shortcuts', async () => {
  const h = await harness({ extraModules: { botProfile: 'lib/bot-profile' } });

  const synced = await h.botProfile.syncBotProfiles({ force: true });
  assert.ok(synced.changed > 0);

  const defaultCommands = h.calls.find(call =>
    call.method === 'setMyCommands' && !call.args.language_code)?.args.commands;
  assert.deepEqual(defaultCommands.map(item => item.command), [
    'start', 'pages', 'editor', 'tool', 'channels', 'sup',
  ]);
  assert.equal(defaultCommands[0].description, 'Open the bot');
  assert.equal(defaultCommands[1].description, 'View your saved pages');
  assert.equal(defaultCommands[3].description, 'Open additional tools');
  assert.equal(defaultCommands[4].description, 'Open channel tools');
  assert.equal(defaultCommands[5].description, 'Subscriptions and plans');

  const arabicCommands = h.calls.find(call =>
    call.method === 'setMyCommands' && call.args.language_code === 'ar')?.args.commands;
  assert.deepEqual(arabicCommands.map(item => item.command), [
    'start', 'pages', 'editor', 'tool', 'channels', 'sup',
  ]);
  assert.equal(arabicCommands[1].description, 'عرض صفحاتك المحفوظة');
  assert.equal(arabicCommands[3].description, 'فتح الأدوات الإضافية');
  assert.equal(arabicCommands[4].description, 'أدوات القنوات');
  assert.equal(arabicCommands[5].description, 'الاشتراكات والميزات');
  const secondSync = await h.botProfile.syncBotProfiles();
  assert.equal(secondSync.skipped, true);
  assert.equal(secondSync.changed, 0);
  assert.equal(secondSync.locales, synced.locales);
  assert.equal(secondSync.signature, synced.signature);
});
