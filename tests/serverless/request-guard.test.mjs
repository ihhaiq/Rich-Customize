import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './harness.mjs';

const requestModule = { requests: 'lib/request-guard' };

test('Mini App reads leave the reserved write capacity inside the global limit', async () => {
  const h = await harness({ extraModules: requestModule });

  for (let index = 0; index < 100; index += 1) {
    const userId = 7000 + Math.floor(index / 15);
    assert.equal(
      await h.requests.allowMiniAppEndpointRequest(userId, 'pages'),
      true,
    );
  }
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7100, 'pages'), false);

  for (let index = 0; index < 20; index += 1) {
    const userId = 7200 + Math.floor(index / 5);
    assert.equal(
      await h.requests.allowMiniAppEndpointRequest(userId, 'save'),
      true,
    );
  }
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7300, 'save'), false);
  assert.equal(
    h.records.requestWindows.find(row => row.key === 'miniapp_endpoint:global')
      .timestamps.length,
    120,
  );
});

test('an initial write is not counted against the read budget', async () => {
  const h = await harness({ extraModules: requestModule });
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7350, 'save'), true);

  for (let index = 0; index < 100; index += 1) {
    const userId = 7360 + Math.floor(index / 15);
    assert.equal(
      await h.requests.allowMiniAppEndpointRequest(userId, 'pages'),
      true,
    );
  }
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7370, 'pages'), false);
});

test('Mini App per-action user limits remain separate', async () => {
  const h = await harness({ extraModules: requestModule });

  for (let index = 0; index < 6; index += 1) {
    assert.equal(await h.requests.allowMiniAppEndpointRequest(7400, 'save'), true);
  }
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7400, 'save'), false);
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7400, 'delete'), true);
});

test('legacy global timestamps preserve write reserve during rollout', async () => {
  const h = await harness({ extraModules: requestModule });
  const now = Date.now();
  h.records.requestWindows.push({
    key: 'miniapp_endpoint:global',
    timestamps: Array(100).fill(now),
    version: 1,
    expiresAt: Math.floor(now / 1000) + 10,
  });

  assert.equal(await h.requests.allowMiniAppEndpointRequest(7500, 'pages'), false);
  assert.equal(await h.requests.allowMiniAppEndpointRequest(7501, 'save'), true);
});

test('expired timestamps no longer consume the Mini App read budget', async () => {
  const h = await harness({ extraModules: requestModule });
  const now = Date.now();
  h.records.requestWindows.push({
    key: 'miniapp_endpoint:global',
    timestamps: Array.from({ length: 100 }, () => ({
      timestamp: now - 10001,
      kind: 'read',
    })),
    version: 1,
    expiresAt: Math.floor(now / 1000) + 10,
  });

  assert.equal(await h.requests.allowMiniAppEndpointRequest(7600, 'pages'), true);
  assert.equal(
    h.records.requestWindows.find(row => row.key === 'miniapp_endpoint:global')
      .timestamps.length,
    1,
  );
});

test('concurrent Mini App writes never exceed the global ceiling', async () => {
  const h = await harness({ extraModules: requestModule });
  const requests = Array.from({ length: 150 }, (_, index) => (
    h.requests.allowMiniAppEndpointRequest(
      8000 + Math.floor(index / 6),
      'publish',
    )
  ));

  const results = await Promise.all(requests);
  const allowed = results.filter(Boolean).length;
  assert.ok(allowed > 0);
  assert.ok(allowed <= 120);
});

test('page-code lookups are limited per user and globally', async () => {
  const h = await harness({ extraModules: requestModule });
  for (let index = 0; index < 15; index += 1) {
    assert.equal(await h.requests.allowPageLookup(8800), true);
  }
  assert.equal(await h.requests.allowPageLookup(8800), false);

  for (let index = 0; index < 104; index += 1) {
    assert.equal(await h.requests.allowPageLookup(9000 + index), true);
  }
  assert.equal(await h.requests.allowPageLookup(9200), false);
  assert.equal(
    h.records.requestWindows.find((row) => row.key === 'page_lookup:global')
      .timestamps.length,
    120,
  );
});
