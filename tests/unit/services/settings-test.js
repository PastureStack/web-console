import { run } from '@ember/runloop';
import { defer, reject, resolve } from 'rsvp';
import { module, test } from 'qunit';

import SettingsService, { resolveAppName } from 'ui/services/settings';
import EmberObject from '@ember/object';
import LoadBalancerService from 'ui/models/loadbalancerservice';
import C from 'ui/utils/constants';

module('Unit | Service | settings');

test('it always provides a product name when white-label data is absent', function(assert) {
  assert.equal(resolveAppName('', 'PastureStack', false), 'PastureStack');
  assert.equal(resolveAppName(null, 'PastureStack', false), 'PastureStack');
  assert.equal(resolveAppName('pasturestack', 'PastureStack', true), 'PastureStack');
  assert.equal(resolveAppName('Custom Platform', 'PastureStack', false), 'Custom Platform');
});

test('load adopts every setting request through the shared callback adapter', function(assert) {
  let requested = [];
  let service = SettingsService.create({
    userStore: {
      all() {
        return [];
      },
      find(type, id) {
        requested.push(`${type}:${id}`);
        return id === 'second.setting' ? {then: (fulfill) => fulfill(id)} : resolve(id);
      },
    },
  });

  return service.load(['first.setting', 'second.setting']).then(() => {
    assert.deepEqual(requested.sort(), ['setting:first.setting', 'setting:second.setting'], 'Promise and thenable requests both complete');
    run(() => service.destroy());
  });
});

test('load rejects with the original asynchronous or synchronous request failure', async function(assert) {
  for (let mode of ['async', 'sync']) {
    let failure = new Error(`${mode} settings failure`);
    let service = SettingsService.create({
      userStore: {
        all() {
          return [];
        },
        find() {
          if ( mode === 'sync' ) {
            throw failure;
          }
          return reject(failure);
        },
      },
    });

    try {
      await service.load('api.host');
      assert.ok(false, `${mode} failure must reject`);
    } catch (error) {
      assert.strictEqual(error, failure, `${mode} failure is retained`);
    } finally {
      run(() => service.destroy());
    }
  }
});

test('public refresh bypasses stale cache and coalesces callers without loading private settings', async function(assert) {
  let barrier = defer(), calls = [];
  let service = SettingsService.create({access: {captureGeneration() { return 'generation-a'; }}, userStore: {
    all() { return []; },
    find(...args) { calls.push(args); return barrier.promise; },
  }});
  let first = service.refreshPublic(), second = service.refreshPublic();
  assert.strictEqual(first, second, 'all rows and reconnects share an in-flight read');
  await resolve();
  assert.deepEqual(calls, [['setting', null, {
    url: 'setting', forceReload: true, filter: {all: 'false'},
  }]], 'the existing public endpoint is forced fresh, with the original visibility boundary');
  barrier.resolve(['fresh-settings']);
  assert.deepEqual(await first, ['fresh-settings']);
  barrier = defer();
  let next = service.refreshPublic(); await resolve();
  assert.notStrictEqual(next, first, 'a later reconnect is not pinned to the previous response');
  assert.strictEqual(calls.length, 2);
  barrier.resolve([]); await next;
  run(() => service.destroy());
});

test('failed public refresh preserves its rejection and can retry after either failure kind', async function(assert) {
  for (let mode of ['sync', 'async']) {
    let failure = {status: 503}, fail = true;
    let service = SettingsService.create({access: {captureGeneration() { return 'generation-a'; }}, userStore: {
      all() { return []; },
      find() {
        if (!fail) { return resolve(['recovered']); }
        if (mode === 'sync') { throw failure; }
        return reject(failure);
      },
    }});
    try { await service.refreshPublic(); assert.ok(false, 'failure must reject'); }
    catch (error) { assert.strictEqual(error, failure, mode); }
    fail = false;
    assert.deepEqual(await service.refreshPublic(), ['recovered'], 'failed request does not lock the cache');
    run(() => service.destroy());
  }
});

test('re-reading a changed setting invalidates the real managed LB candidate', async function(assert) {
  let old = 'ghcr.io/pasturestack/load-balancer-service:v0.9.36';
  let setting = EmberObject.create({name: 'lb.instance.image.upgrade', value: old});
  let settings = SettingsService.create({access: {captureGeneration() { return 'generation-a'; }}, userStore: {
    all() { return [setting]; },
    find() {
      setting.set('value', 'ghcr.io/pasturestack/load-balancer-service:v0.9.38');
      return resolve([setting]);
    },
  }});
  let lb = LoadBalancerService.create({settings, launchConfig: EmberObject.create({imageUuid: 'docker:' + old}),
    actionLinks: {upgrade: '/loadbalancerservices/1s1?action=upgrade'}});
  assert.false(lb.get('imageUpgradeAvailable'), 'the original equal recommendation is cached');
  await settings.refreshPublic();
  assert.equal(settings.get(C.SETTING.BALANCER_UPGRADE_IMAGE), 'ghcr.io/pasturestack/load-balancer-service:v0.9.38');
  assert.equal(lb.get('imageUpgradeCandidate.toLabel'), 'v0.9.38', 'the existing yellow entry reacts without a full reload');
  run(() => { lb.destroy(); settings.destroy(); setting.destroy(); });
});

test('a replacement session waits for the old read then fetches its own current settings', async function(assert) {
  let generation = 'old', old = defer(), current = defer(), started = defer(), calls = 0;
  let settings = SettingsService.create({access: {captureGeneration() { return generation; }}, userStore: {
    all() { return []; },
    find() {
      if (++calls === 1) { return old.promise; }
      started.resolve();
      return current.promise;
    },
  }});
  let before = settings.refreshPublic(); await resolve();
  generation = 'new';
  let after = settings.refreshPublic();
  assert.notStrictEqual(before, after, 'a new login does not adopt the old authenticated request');
  assert.strictEqual(calls, 1, 'responses cannot overwrite each other out of order');
  old.resolve(['old-data']); await before;
  await started.promise;
  assert.strictEqual(calls, 2, 'new generation starts its own read after old delivery completes');
  current.resolve(['current-data']);
  assert.deepEqual(await after, ['current-data']);
  run(() => settings.destroy());
});
