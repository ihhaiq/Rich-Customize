import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFeatureControl,
  persistFeatureControl,
} from '../../functions/_lib/feature-control.js';

function command(status, version = 1) {
  return '/rcb_feature_control@Richminiappsbot\n' + JSON.stringify({
    protocol: 'RCB1',
    kind: 'feature_control',
    tag: '#ميزات',
    status,
    version,
  });
}

test('feature control parser accepts only valid RCB1 state changes', () => {
  assert.deepEqual(parseFeatureControl(command('active')), { active: 1, version: 1 });
  assert.deepEqual(parseFeatureControl(command('inactive', 2)), { active: 0, version: 2 });
  assert.equal(parseFeatureControl(command('other', 3)), null);
  assert.equal(parseFeatureControl(command('active', 0)), null);
  assert.equal(parseFeatureControl('/rcb_feature_control@OtherBot\n{}'), null);
});

test('feature control persistence ignores stale state changes', async () => {
  let state = { active: 1, version: 5 };
  const db = {
    prepare(query) {
      if (query.startsWith('SELECT')) {
        return { async first() { return state; } };
      }
      return {
        bind(active, version) {
          return {
            async run() {
              if (version > state.version) state = { active, version };
            },
          };
        },
      };
    },
  };

  await persistFeatureControl(db, { active: 0, version: 4 });
  assert.deepEqual(state, { active: 1, version: 5 });
  await persistFeatureControl(db, { active: 0, version: 6 });
  assert.deepEqual(state, { active: 0, version: 6 });
});
