import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const marketingModule = { marketing: 'lib/marketing-campaign' };

test('campaign sources are allow-listed and first attribution is insert-only', async () => {
  const h = await harness({ extraModules: marketingModule });
  assert.equal(h.marketing.normalizeMarketingSource(' AD_A '), 'ad_a');
  assert.equal(h.marketing.normalizeMarketingSource('ad_unknown'), '');

  const results = await Promise.all([
    h.marketing.recordMarketingStart(7001, 'ad_a'),
    h.marketing.recordMarketingStart(7001, 'ad_b'),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(h.records.marketingCampaignAttribution.length, 1);
  assert.ok(['ad_a', 'ad_b'].includes(h.records.marketingCampaignAttribution[0].source));

  for (const id of [0, -1, Number.MAX_SAFE_INTEGER + 1, 'not-an-id']) {
    assert.equal(await h.marketing.recordMarketingStart(id, 'ad_a'), false);
  }
  assert.equal(await h.marketing.recordMarketingStart(7002, 'ad_unknown'), false);
  assert.equal(h.records.marketingCampaignAttribution.length, 1);
});

test('simultaneous first publishes set the conversion timestamp once', async () => {
  const h = await harness({ extraModules: marketingModule });
  await h.marketing.recordMarketingStart(7003, 'ad_c');

  const results = await Promise.all([
    h.marketing.recordMarketingPublish(7003),
    h.marketing.recordMarketingPublish(7003),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.ok(h.records.marketingCampaignAttribution[0].firstPublishAt > 0);
  assert.equal(await h.marketing.recordMarketingPublish(7003), false);
  assert.equal(await h.marketing.recordMarketingPublish(-1), false);
});

test('campaign landing still sends when the nonessential attribution write fails', async () => {
  const failingDb = {
    insert() {
      const query = {
        values() { return query; },
        onConflictDoNothing() { return query; },
        returning() { return query; },
        async run() { throw new Error('injected attribution write failure'); },
      };
      return query;
    },
  };
  const h = await harness({
    extraModules: marketingModule,
    moduleMocks: { sdk: { db: failingDb } },
  });

  const sent = await h.marketing.sendMarketingLanding({
    chat: { id: 7004 },
    from: { id: 7004, language_code: 'en' },
  }, 'ad_a');

  assert.equal(sent, true);
  assert.ok(h.calls.some(call => call.method === 'sendRichMessage'));
});

test('campaign summary is developer-only and aggregates counts in the database', async () => {
  const queries = [];
  const h = await harness({
    extraModules: marketingModule,
    queryHandler: query => {
      queries.push(query.query);
      return [
        { source: 'ad_a', attributed: 10, published: 3 },
        { source: 'ad_c', attributed: 1, published: 2 },
        { source: 'invalid', attributed: 100, published: 100 },
      ];
    },
  });

  const unauthorized = await h.marketing.sendMarketingCampaignSummary({
    chat: { id: 7005 },
    from: { id: 7005 },
  });
  assert.equal(unauthorized, false);
  assert.equal(queries.length, 0);

  const sent = await h.marketing.sendMarketingCampaignSummary({
    chat: { id: 7005 },
    from: { id: 8997225441 },
  });
  assert.equal(sent, true);
  assert.match(queries[0], /COUNT\(\*\) AS attributed/);
  assert.match(queries[0], /GROUP BY source/);
  assert.doesNotMatch(queries[0], /SELECT \*/);

  const message = h.calls.find(call => call.method === 'sendRichMessage');
  const table = message.args.rich_message.blocks.find(block => block.type === 'table');
  assert.deepEqual(table.cells.map(row => row.map(cell => cell.text)), [
    ['الحملة', 'دخلوا', 'نشروا', 'التحويل'],
    ['A · فضول', '10', '3', '30%'],
    ['B · بدون برمجة', '0', '0', '0%'],
    ['C · النتيجة', '1', '1', '100%'],
    ['الإجمالي', '11', '4', '36.4%'],
  ]);
});
