import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { onRequestGet } from '../../functions/miniapp/api/performance.js';
import { DEVELOPER_IDS } from '../../tgcloud/lib/developer-access.js';

const BOT_TOKEN = '123456:test-token-for-local-test';
const DEVELOPER_ID = DEVELOPER_IDS[0];

function signedInitData(userId) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: userId }),
  });
  const data = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const hash = createHmac('sha256', secret).update(data).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

function context(windowMinutes, userId = DEVELOPER_ID) {
  const queries = [];
  const db = {
    prepare(query) {
      const statement = {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async run() {
          return { success: true };
        },
        async all() {
          queries.push({ query, values: this.values });
          return { results: [] };
        },
      };
      return statement;
    },
  };
  const url = new URL('https://example.test/miniapp/api/performance');
  if (windowMinutes !== undefined) {
    url.searchParams.set('window_minutes', String(windowMinutes));
  }
  return {
    queries,
    env: { BOT_TOKEN, DB: db },
    request: new Request(url, {
      headers: { 'X-Telegram-Init-Data': signedInitData(userId) },
    }),
  };
}

test('developer performance metrics can read no more than the retained 14-day window', async () => {
  for (const windowMinutes of [undefined, 1, 60, 24 * 60, 14 * 24 * 60]) {
    const requestContext = context(windowMinutes);
    const response = await onRequestGet(requestContext);
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.window_minutes, windowMinutes ?? 60);
    const query = requestContext.queries.find(({ query: value }) => (
      value.includes('SELECT metric, SUM(samples)')
    ));
    assert.ok(query);
    const currentMinute = Math.floor(Date.now() / 60000);
    assert.ok(query.values[0] <= currentMinute);
    assert.ok(currentMinute - query.values[0] < result.window_minutes);
  }
});

test('performance metrics reject invalid windows before querying D1', async () => {
  for (const windowMinutes of [0, -1, 1.5, 'not-a-number', 14 * 24 * 60 + 1]) {
    const requestContext = context(windowMinutes);
    const response = await onRequestGet(requestContext);

    assert.equal(response.status, 400);
    assert.equal(requestContext.queries.length, 0);
  }
});

test('performance metric history remains restricted to configured developers', async () => {
  const requestContext = context(1440, DEVELOPER_ID + 1);
  const response = await onRequestGet(requestContext);

  assert.equal(response.status, 403);
  assert.equal(requestContext.queries.length, 0);
});
