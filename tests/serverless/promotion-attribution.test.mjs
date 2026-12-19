import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

test('only a new user’s first /start source is retained and included in backups', async () => {
  const h = await harness({ extraModules: { usage: 'lib/usage-stats' } });
  assert.equal(await h.usage.recordStartAttribution(101, 'rn', 1_800_000_000), true);
  assert.equal(await h.usage.recordStartAttribution(101, 'rc', 1_800_000_100), false);
  h.records.usageUsers.push({ userId: 202 });
  assert.equal(await h.usage.recordStartAttribution(202, 'ex', 1_800_000_200), false);
  assert.deepEqual(h.records.startAttributions, [{
    userId: 101,
    source: 'rn',
    startedAt: 1_800_000_000,
  }]);

  const backup = await h.usage.exportUsageStats(1_800_000_300);
  assert.equal(JSON.stringify(backup.start_attributions), JSON.stringify([{
    user_id: 101,
    source: 'rn',
    started_at: 1_800_000_000,
  }]));
  const restored = await harness({ extraModules: { usage: 'lib/usage-stats' } });
  await restored.usage.importUsageStats(backup);
  assert.equal(
    JSON.stringify(restored.records.startAttributions),
    JSON.stringify(h.records.startAttributions),
  );
});

test('campaign sources are allowlisted; other payloads are recorded only as direct', async () => {
  const h = await harness({ extraModules: { usage: 'lib/usage-stats' } });
  await h.usage.recordStartAttribution(301, 'tt', 1_800_000_000);
  await h.usage.recordStartAttribution(302, 'pages_private-token', 1_800_000_001);
  assert.deepEqual(h.records.startAttributions.map((row) => row.source), ['tt', 'direct']);
});

test('source statistics include all supported sources and use a Baghdad day boundary', async () => {
  const seenQueries = [];
  const h = await harness({
    extraModules: { usage: 'lib/usage-stats' },
    queryHandler: async (query) => {
      seenQueries.push(query.query);
      return [{ source: 'rn', today: 2, seven_days: 5 }];
    },
  });
  const stamp = Date.UTC(2026, 11, 19, 22, 0, 0) / 1000;
  const rows = await h.usage.startAttributionStats(stamp);
  assert.equal(rows.length, 8);
  assert.deepEqual(JSON.parse(JSON.stringify(rows.find((row) => row.source === 'rn'))), {
    source: 'rn', today: 2, sevenDays: 5,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(rows.find((row) => row.source === 'direct'))), {
    source: 'direct', today: 0, sevenDays: 0,
  });
  const baghdadMidnight = Math.floor((stamp + 3 * 3600) / 86400) * 86400 - 3 * 3600;
  assert.match(seenQueries[0], new RegExp('started_at >= ' + baghdadMidnight));
});

test('/start captures its initial source once; /stats is private to configured developers', async () => {
  const statsRows = [{ source: 'rn', today: 3, seven_days: 8 }];
  const h = await harness({
    extraModules: {
      message: 'handlers/message',
      access: 'lib/developer-access',
    },
    queryHandler: async (query) => (
      query.query.includes('FROM start_attributions') ? statsRows : []
    ),
  });
  const user = { id: 7001, language_code: 'en' };
  for (const [updateId, text] of [[401, '/start rn'], [402, '/start rc']]) {
    await h.message.default({
      message_id: updateId,
      from: user,
      chat: { id: user.id, type: 'private' },
      text,
    }, { update: { update_id: updateId } });
  }
  assert.equal(h.records.startAttributions.length, 1);
  assert.equal(h.records.startAttributions[0].source, 'rn');

  const developerId = h.access.DEVELOPER_IDS[0];
  await h.message.default({
    message_id: 403,
    from: { id: developerId, language_code: 'ar' },
    chat: { id: developerId, type: 'private' },
    text: '/stats',
  }, { update: { update_id: 403 } });
  const stats = h.calls.find((call) =>
    call.method === 'sendMessage' && call.args.text?.includes('مصادر /start'));
  assert.ok(stats);
  assert.match(stats.args.text, /rn — 3 — 8/);

  await h.message.default({
    message_id: 404,
    from: { id: 7002, language_code: 'ar' },
    chat: { id: 7002, type: 'private' },
    text: '/stats',
  }, { update: { update_id: 404 } });
  assert.ok(h.calls.some((call) =>
    call.method === 'sendMessage' && call.args.text === 'هذا الأمر للمشرفين فقط.'));
});
