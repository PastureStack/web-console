import EmberObject from '@ember/object';
import { run } from '@ember/runloop';
import { defer, reject, resolve } from 'rsvp';
import { module, test } from 'qunit';
import AuthenticatedRoute from 'ui/authenticated/route';
import C from 'ui/utils/constants';

const Subject = AuthenticatedRoute.extend({
  init() {},
  forStr() { return '(public-settings-test)'; },
});

function subject(settings) {
  let tab = EmberObject.create({[C.TABSESSION.PROJECT]: '1a5'});
  let route = Subject.create({settings, 'tab-session': tab,
    access: {captureGeneration() { return 'generation-a'; }},
    subscribeSocket: {getMetadata() { return {authGeneration: 'generation-a', projectId: '1a5'}; }},
  });
  route.send = () => { throw new Error('Public setting refresh must not dispatch logout or revoke tokens'); };
  return route;
}

module('Unit | Route | authenticated public settings refresh');

test('initial loading and a native reconnect use the same public refresh service', async function(assert) {
  let barrier = defer(), calls = 0;
  let route = subject({refreshPublic() { calls++; return barrier.promise; }});
  assert.strictEqual(route.loadPublicSettings(), barrier.promise, 'initial load delegates to the existing settings service');
  let pending = route.subscribeConnected(1, 250);
  assert.true(route.get('connected'), 'normal subscription lifecycle is retained');
  await resolve();
  assert.strictEqual(calls, 2, 'reconnect asks the shared service to refresh');
  barrier.resolve();
  assert.deepEqual(await pending, {status: 'ready'});
  assert.strictEqual(route.get('publicSettingsRefreshError'), null);
  route.subscribePing();
  assert.strictEqual(calls, 2, 'healthy heartbeats do not poll settings');
  run(() => route.destroy());
});

test('transient read failure keeps the socket and retries only on its next heartbeat', async function(assert) {
  let fail = true, calls = 0;
  let route = subject({refreshPublic() { calls++; return fail ? reject({status: 503}) : resolve(); }});
  assert.deepEqual(await route.subscribeConnected(2, 500), {status: 'retry-on-heartbeat', httpStatus: 503});
  assert.true(route.get('connected'), 'public settings failure does not tear down the authenticated socket');
  assert.deepEqual(route.get('publicSettingsRefreshError'), {status: 503}, 'only a non-sensitive diagnostic is retained');
  fail = false;
  assert.deepEqual(await route.subscribePing(), {status: 'ready'});
  assert.strictEqual(calls, 2);
  assert.strictEqual(route.get('publicSettingsRefreshError'), null);
  route.subscribePing(); assert.strictEqual(calls, 2, 'no timer or continuous polling was added');
  run(() => route.destroy());
});

test('stale session and environment connections cannot initiate or complete a refresh', async function(assert) {
  let calls = 0, barrier = defer();
  let route = subject({refreshPublic() { calls++; return barrier.promise; }});
  route.set('access', {captureGeneration() { return 'generation-b'; }});
  assert.deepEqual(await route.refreshPublicSettings(), {status: 'stale'});
  assert.strictEqual(calls, 0);
  route.set('access', {captureGeneration() { return 'generation-a'; }});
  let pending = route.refreshPublicSettings(); await resolve();
  route.set(`tab-session.${C.TABSESSION.PROJECT}`, '1a9');
  barrier.reject({status: 401});
  assert.deepEqual(await pending, {status: 'stale'});
  assert.notOk(route.get('publicSettingsRefreshError'), 'old failure does not mark the replacement environment');
  assert.deepEqual(await route.refreshPublicSettings(), {status: 'stale'});
  assert.strictEqual(calls, 1, 'wrong-project connection never requests another settings read');
  run(() => route.destroy());
});

test('a synchronous refresh failure is observed without an unhandled rejection', async function(assert) {
  let route = subject({refreshPublic() { throw {status: 503}; }});
  assert.deepEqual(await route.subscribeConnected(1, 100), {status: 'retry-on-heartbeat', httpStatus: 503});
  run(() => route.destroy());
});
