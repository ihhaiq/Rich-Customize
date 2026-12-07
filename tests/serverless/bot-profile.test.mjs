import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('Telegram command menu is ordered start, pages, editor, subscriptions and includes localized labels', async () => {
  const h = await harness({ extraModules: { botProfile: 'lib/bot-profile' } });

  const synced = await h.botProfile.syncBotProfiles({ force: true });
  assert.ok(synced.changed > 0);

  const defaultCommands = h.calls.find(call =>
    call.method === 'setMyCommands' && !call.args.language_code)?.args.commands;
  assert.deepEqual(defaultCommands.map(item => item.command), [
    'start',
    'pages',
    'editor',
    'sup',
  ]);
  assert.equal(defaultCommands[0].description, 'Open the bot');
  assert.equal(defaultCommands[1].description, 'View your saved pages');
  assert.equal(defaultCommands[3].description, 'Subscriptions and plans');

  const arabicCommands = h.calls.find(call =>
    call.method === 'setMyCommands' && call.args.language_code === 'ar')?.args.commands;
  assert.deepEqual(arabicCommands.map(item => item.command), [
    'start',
    'pages',
    'editor',
    'sup',
  ]);
  assert.equal(arabicCommands[1].description, 'عرض صفحاتك المحفوظة');
  assert.equal(arabicCommands[3].description, 'الاشتراكات والميزات');
  const secondSync = await h.botProfile.syncBotProfiles();
  assert.equal(secondSync.skipped, true);
  assert.equal(secondSync.changed, 0);
  assert.equal(secondSync.locales, synced.locales);
  assert.equal(secondSync.signature, synced.signature);
});
