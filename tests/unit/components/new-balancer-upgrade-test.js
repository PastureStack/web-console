import { A } from '@ember/array';
import EmberObject from '@ember/object';
import { run } from '@ember/runloop';
import { defer, resolve, reject } from 'rsvp';
import { module, test } from 'qunit';
import Resource from 'ember-api-store/models/resource';
import PortRule from 'ui/models/portrule';
import NewBalancerComponent from 'ui/components/new-balancer/component';
import C from 'ui/utils/constants';
import inertRenderer from '../../helpers/inert-renderer';
import { createOwned, destroyOwned } from '../../helpers/owned-subject';

module('Unit | Component | new balancer upgrade');

const OLD_IMAGE = 'docker:ghcr.io/pasturestack/load-balancer-service:v0.9.34';
const NEW_IMAGE = 'docker:ghcr.io/pasturestack/load-balancer-service:v0.9.35';

function record(values) {
  return Resource.create(Object.assign({validationErrors() { return A(); }}, values));
}

function snapshot(value) {
  if ( value && typeof value.serialize === 'function' ) {
    return value.serialize();
  }
  return value;
}

function setup(extra = {}) {
  let calls = [];
  let requests = [];
  let callbacks = [];
  let oldConfig = {
    imageUuid: OLD_IMAGE, labels: {keep: 'label'},
    ports: ['18090:18090/tcp'], expose: ['18443:18443/tcp'],
    requestedHostId: '1h1', healthCheck: {port: 42, interval: 2000},
    environment: {KEEP: 'value'}, dataVolumes: ['/data:/data'],
    shmSize: 2147483648, runtime: 'runc', capAdd: ['NET_BIND_SERVICE'],
  };
  let secondary = {name: 'sidekick', imageUuid: 'docker:example/sidekick:1', environment: {KEEP: 'sidekick'}};
  let lbConfig = {
    type: 'lbConfig',
    portRules: [
      {type: 'portRule', protocol: 'http', sourcePort: 18090, targetPort: 80, serviceId: '1s-target'},
      {type: 'portRule', protocol: 'https', sourcePort: 18443, targetPort: 80, serviceId: '1s-target'},
    ],
    certificateIds: ['1c-extra'], defaultCertificateId: '1c-default',
    stickinessPolicy: {name: 'session', cookie: 'keep', mode: 'insert'},
  };
  let persisted = {launchConfig: structuredClone(oldConfig), secondaryLaunchConfigs: [structuredClone(secondary)], lbConfig: structuredClone(lbConfig)};
  let existing = record({name: 'balancer', description: 'kept description', scale: 1, lbConfig: record(lbConfig),
    launchConfig: record(structuredClone(oldConfig)),
    actionLinks: {upgrade: '/services/1s-lb?action=upgrade'},
    reload() { return resolve(this); },
  });
  let previousLaunchConfig;
  let service = record({
    id: '1s-lb', type: 'loadBalancerService', name: 'balancer', description: 'kept description', scale: 1,
    links: {self: '/services/1s-lb'}, actionLinks: {upgrade: '/services/1s-lb?action=upgrade'},
    launchConfig: record(Object.assign({}, oldConfig, {imageUuid: NEW_IMAGE})),
    secondaryLaunchConfigs: A([record(secondary)]),
    lbConfig: record(Object.assign({}, lbConfig, {
      portRules: A(lbConfig.portRules.map((rule, index) => PortRule.create(Object.assign({}, rule, {
        access: index === 0 ? 'public' : 'internal', validationErrors() { return A(); },
      })))), config: null, needsCertificate: true,
    })),
    publicEndpoints: [{instanceId: '1i-deleted', port: 18090}],
    initPorts() {},
    waitForAction(name) { calls.push(`wait:${name}`); return resolve(); },
    request(options) {
      requests.push(options);
      calls.push(options.method);
      if ( options.method === 'PUT' ) {
        Object.assign(persisted, structuredClone(options.data));
      } else {
        previousLaunchConfig = structuredClone(persisted.launchConfig);
        persisted.launchConfig = structuredClone(options.data.inServiceStrategy.launchConfig);
      }
      return resolve(null);
    },
  });
  // needsCertificate is a computed model property, not serialized API data.
  service.get('lbConfig').set('reservedKeys', service.get('lbConfig.reservedKeys').concat(['needsCertificate']));
  let component;
  run(() => {
    component = createOwned(NewBalancerComponent, Object.assign({
      renderer: inertRenderer(),
      intl: EmberObject.create({t(key) { return key; }}),
      settings: EmberObject.create({[C.SETTING.BALANCER_IMAGE]: NEW_IMAGE.replace(/^docker:/, '')}),
      service, existing, editing: true, upgradeImage: 'true',
      upgradeOptions: {batchSize: 2, intervalMillis: 3500, startFirst: true},
      validateRules() { calls.push('validateRules'); this.set('ruleErrors', []); },
      sendAction(name, value) { calls.push(name); return value; },
    }, extra), 'component');
  });
  return {component, service, existing, calls, requests, callbacks, persisted, oldConfig, secondary, lbConfig,
    previous: () => previousLaunchConfig,
    save: () => component.get('actions').save.call(component, (ok) => callbacks.push(ok)),
  };
}

function weightedSelector(options = {}, extra = {}) {
  let fixture = setup(Object.assign({validateRules: NewBalancerComponent.proto().validateRules}, extra));
  let rule = Object.assign({protocol: 'http', selector: 'qa=local', sourcePort: 19092, targetPort: 80, weight: 1}, options);
  let edited = PortRule.create(Object.assign({access: 'internal', isSelector: true, validationErrors() { return A(); }}, rule));
  fixture.existing.set('lbConfig.portRules', [Object.assign({}, rule)]);
  fixture.service.set('lbConfig.portRules', A([edited]));
  return fixture;
}

test('image-only upgrade keeps a saved local selector with weight one and no environment', async function(assert) {
  let fixture = weightedSelector();
  let before = snapshot(fixture.existing.get('lbConfig'));
  await fixture.save();
  assert.deepEqual(fixture.component.get('ruleErrors'), []);
  assert.deepEqual(fixture.requests.map((req) => req.method), ['POST'], 'native action only');
  assert.equal(fixture.requests[0].data.inServiceStrategy.launchConfig.imageUuid, NEW_IMAGE);
  assert.deepEqual(snapshot(fixture.existing.get('lbConfig')), before);
  assert.strictEqual(fixture.service.get('lbConfig.portRules.firstObject.weight'), 1);
  assert.deepEqual(fixture.callbacks, [true]);
  assert.false(fixture.component.get('saving'));
  destroyOwned(fixture.component);
});

test('the saved local selector exception cannot suppress rule validation', function(assert) {
  let cases = [
    [{}, {editing: false}, {}, 'missingEnvironment'],
    [{}, {upgradeImage: 'false'}, {}, 'missingEnvironment'],
    [{region: 'west'}, {}, {}, 'missingEnvironment'],
    [{weight: 2}, {}, {}, 'missingEnvironment'],
    [{weight: -1}, {}, {}, 'invalidWeight'],
    [{}, {}, {selector: 'qa=changed'}, 'missingEnvironment'],
    [{}, {}, {sourcePort: 0}, 'noSourcePort'],
    [{targetPort: 70000}, {}, {}, 'invalidTargetPort'],
    [{selector: ''}, {}, {}, 'noTarget'],
  ];
  cases.forEach(([original, mode, changed, key]) => {
    let fixture = weightedSelector(original, mode);
    fixture.service.get('lbConfig.portRules.firstObject').setProperties(changed);
    fixture.component.validateRules();
    assert.ok(fixture.component.get('ruleErrors').includes('newBalancer.error.' + key), key);
    assert.deepEqual(fixture.requests, []);
    destroyOwned(fixture.component);
  });
});

async function turn() {
  for (let i = 0; i < 20; i++) {
    await resolve();
  }
}

test('stale image upgrade is rejected after the fresh service read', async function(assert) {
  let fixture = setup();
  fixture.existing.set('reload', () => {
    fixture.existing.set('launchConfig.imageUuid', 'docker:ghcr.io/pasturestack/load-balancer-service:v0.9.37');
    return resolve(fixture.existing);
  });
  fixture.component.set('send', () => {});
  let result = await fixture.save();
  assert.equal(result.error.message, 'servicePage.newBalancer.upgradeImageUnavailable');
  assert.deepEqual(fixture.requests, [], 'no metadata PUT or upgrade POST');
  assert.notOk(fixture.calls.includes('done'));
  assert.deepEqual(fixture.callbacks, [false]);
  assert.false(fixture.component.get('saving'));
  destroyOwned(fixture.component);
});

test('a service replaced while waiting cannot receive the old form target', async function(assert) {
  let fixture = setup();
  let entered = defer();
  let waiting = defer();
  fixture.service.set('waitForAction', () => { entered.resolve(); return waiting.promise; });
  fixture.component.set('send', () => {});
  let operation = fixture.save();
  await entered.promise;
  fixture.existing.set('launchConfig.imageUuid', 'docker:ghcr.io/pasturestack/load-balancer-service:v0.9.37');
  waiting.resolve();
  let result = await operation;
  assert.equal(result.error.message, 'servicePage.newBalancer.upgradeImageUnavailable');
  assert.deepEqual(fixture.requests, [], 'the last preflight blocks a stale POST');
  assert.deepEqual(fixture.callbacks, [false]);
  assert.false(fixture.component.get('saving'));
  destroyOwned(fixture.component);
});

test('image target must match the recommendation rather than just a changed clone', async function(assert) {
  let fixture = setup();
  fixture.service.set('launchConfig.imageUuid', 'docker:ghcr.io/pasturestack/load-balancer-service:v0.9.33');
  fixture.component.set('send', () => {});
  let result = await fixture.save();
  assert.equal(result.error.message, 'servicePage.newBalancer.upgradeImageUnavailable');
  assert.deepEqual(fixture.requests, []);
  assert.deepEqual(fixture.callbacks, [false]);
  destroyOwned(fixture.component);
});

test('failed fresh image read preserves the original error and releases saving', async function(assert) {
  let fixture = setup();
  let error = new Error('read failed');
  fixture.existing.set('reload', () => reject(error));
  fixture.component.set('send', () => {});
  let result = await fixture.save();
  assert.strictEqual(result.error, error);
  assert.deepEqual(fixture.requests, []);
  assert.deepEqual(fixture.callbacks, [false]);
  assert.false(fixture.component.get('saving'));
  destroyOwned(fixture.component);
});

for (let last of ['user', 'scale', 'scheduling']) {
  test(`label initialization preserves the original config until ${last} is ready`, function(assert) {
    let {component, service} = setup();
    assert.deepEqual(service.get('launchConfig.labels'), {keep: 'label'}, 'the initial runloop never clears persisted labels');
    let original = {keep: 'label', 'io.rancher.sidekicks': 'sentinel', 'io.rancher.scheduler.global': 'true'};
    let sections = {
      user: A([{key: 'keep', value: 'label'}, {key: 'io.rancher.sidekicks', value: 'sentinel'}]),
      scale: A([{key: 'io.rancher.scheduler.global', value: 'true'}]),
      scheduling: A(),
    };
    run(() => service.set('launchConfig.labels', original));
    for (let section of Object.keys(sections).filter((name) => name !== last)) {
      run(() => component.get('actions').setLabels.call(component, section, sections[section]));
      assert.deepEqual(service.get('launchConfig.labels'), original, 'an incomplete section cannot overwrite the shared input');
      assert.false(component.get('labelsReady'));
    }
    run(() => component.get('actions').setLabels.call(component, last, sections[last]));
    assert.true(component.get('labelsReady'));
    assert.deepEqual(service.get('launchConfig.labels'), original, 'all user, sidekick and scheduling labels survive');
    destroyOwned(component);
  });
}

test('ready empty label sections preserve deliberate user removal', function(assert) {
  let {component, service} = setup();
  run(() => component.setProperties({
    userLabels: A([{key: 'keep', value: 'label'}]), scaleLabels: A(), schedulingLabels: A(),
  }));
  assert.true(component.get('labelsReady'));
  assert.deepEqual(service.get('launchConfig.labels'), {keep: 'label'});
  run(() => component.get('actions').setLabels.call(component, 'user', A()));
  assert.deepEqual(service.get('launchConfig.labels'), {}, 'an explicit empty user section is not replaced by stale persisted labels');
  assert.true(component.get('labelsReady'));
  destroyOwned(component);
});

test('LB label editors preserve controls they do not own while removing editable labels', function(assert) {
  let {component, service} = setup();
  let unrepresented = {
    'io.rancher.container.pull_image': 'always',
    'io.rancher.container.dns': 'true',
    'io.rancher.container.hostname_override': 'container_name',
  };
  run(() => service.set('launchConfig.labels', Object.assign({
    keep: 'label', 'io.rancher.scheduler.global': 'true',
  }, unrepresented)));
  run(() => component.setProperties({userLabels: A(), scaleLabels: A(), schedulingLabels: A()}));
  assert.true(component.get('labelsReady'));
  assert.deepEqual(service.get('launchConfig.labels'), unrepresented,
    'editable user/global labels are removed; settings without LB controls survive');
  destroyOwned(component);
});

test('image upgrade follows the UI save chain without a PUT or rollback-source pollution', async function(assert) {
  let fixture = setup();
  let {component, service, calls, requests, callbacks, oldConfig, secondary} = fixture;
  let result = await fixture.save();

  assert.strictEqual(result, service, 'completion retains the edited service');
  assert.deepEqual(calls, ['validateRules', 'wait:upgrade', 'POST', 'done'], 'validation, native upgrade and completion each run once');
  assert.equal(requests.filter((request) => request.method === 'PUT').length, 0, 'no save or full-clone PUT precedes upgrade');
  assert.equal(requests.filter((request) => request.method === 'POST').length, 1, 'exactly one native upgrade is submitted');
  assert.deepEqual(requests[0].data, {inServiceStrategy: {
    batchSize: 2, intervalMillis: 3500, startFirst: true,
    launchConfig: snapshot(service.get('launchConfig')), secondaryLaunchConfigs: [secondary],
  }}, 'full primary and secondary configuration and strategy survive the upgrade');
  assert.deepEqual(fixture.previous(), oldConfig, 'the server still captures the old image and configuration for rollback');
  assert.equal(fixture.previous().imageUuid, OLD_IMAGE);
  assert.deepEqual(fixture.persisted.lbConfig, fixture.lbConfig, 'absent custom config versus null does not trigger metadata persistence');
  assert.deepEqual(callbacks, [true]);
  assert.false(component.get('saving'));
  destroyOwned(component);
});

test('custom config whitespace normalization does not submit an image-only metadata PUT', async function(assert) {
  for (let text of ['\n# keep native custom configuration\n', '   ']) {
    let fixture = setup();
    fixture.existing.set('lbConfig.config', text);
    fixture.persisted.lbConfig.config = text;
    fixture.service.set('lbConfig.config', text.trim());
    await fixture.save();
    assert.deepEqual(fixture.requests.map((request) => request.method), ['POST'], 'normalization is not a metadata edit');
    assert.equal(fixture.persisted.lbConfig.config, text, 'original persisted configuration bytes remain unchanged');
    assert.equal(fixture.previous().imageUuid, OLD_IMAGE);
    destroyOwned(fixture.component);
  }
});

test('real custom config changes and explicit clearing still persist', async function(assert) {
  for (let text of ['timeout connect 10s', '']) {
    let fixture = setup();
    fixture.existing.set('lbConfig.config', 'timeout connect 5s');
    fixture.service.set('lbConfig.config', text);
    await fixture.save();
    assert.deepEqual(fixture.requests.map((request) => request.method), ['PUT', 'POST']);
    assert.equal(fixture.requests[0].data.lbConfig.config, text);
    destroyOwned(fixture.component);
  }
});

test('non TLS nullable controls cannot create an image-only metadata write', async function(assert) {
  let fixture = setup();
  run(() => {
    let rules = fixture.service.get('lbConfig.portRules').slice(0, 1);
    fixture.existing.set('lbConfig', record({type: 'lbConfig', portRules: fixture.lbConfig.portRules.slice(0, 1)}));
    fixture.service.set('lbConfig.portRules', A(rules));
    fixture.service.set('lbConfig.needsCertificate', false);
    fixture.service.set('lbConfig.defaultCertificateId', null);
    fixture.service.set('lbConfig.certificateIds', []);
    fixture.service.set('lbConfig.stickinessPolicy', null);
  });
  await fixture.save();
  assert.deepEqual(fixture.requests.map((request) => request.method), ['POST']);
  assert.deepEqual(fixture.callbacks, [true]);
  destroyOwned(fixture.component);
});

test('existing non TLS certificate selections survive while removing TLS still clears them', async function(assert) {
  for (let hadTls of [false, true]) {
    let fixture = setup();
    run(() => {
      fixture.service.set('lbConfig.portRules', A(fixture.service.get('lbConfig.portRules').slice(0, 1)));
      fixture.service.set('lbConfig.needsCertificate', false);
      let config = fixture.existing.get('lbConfig');
      config.set('needsCertificate', hadTls);
      config.set('reservedKeys', config.get('reservedKeys').concat(['needsCertificate']));
      if ( !hadTls ) { config.set('portRules', fixture.lbConfig.portRules.slice(0, 1)); }
    });
    await fixture.save();
    if ( hadTls ) {
      assert.deepEqual(fixture.requests.map((request) => request.method), ['PUT', 'POST']);
      assert.strictEqual(fixture.requests[0].data.lbConfig.defaultCertificateId, null);
      assert.deepEqual(fixture.requests[0].data.lbConfig.certificateIds, []);
    } else {
      assert.deepEqual(fixture.requests.map((request) => request.method), ['POST']);
      assert.equal(fixture.service.get('lbConfig.defaultCertificateId'), '1c-default');
      assert.deepEqual(fixture.service.get('lbConfig.certificateIds'), ['1c-extra']);
    }
    destroyOwned(fixture.component);
  }
});

test('real metadata edits PUT only the editable fields and retain complete LB settings', async function(assert) {
  let fixture = setup();
  let {component, service, requests} = fixture;
  run(() => {
    service.set('name', 'renamed');
    service.set('description', 'edited');
    service.set('scale', 2);
    service.set('lbConfig.config', 'timeout connect 10s');
    service.set('lbConfig.defaultCertificateId', '1c-new');
  });
  let expectedConfig = snapshot(service.get('lbConfig'));

  await fixture.save();

  assert.equal(requests.length, 2, 'bounded metadata update and native upgrade only');
  assert.deepEqual(requests[0].data, {name: 'renamed', description: 'edited', scale: 2, lbConfig: expectedConfig});
  assert.equal(requests[0].method, 'PUT');
  assert.equal(requests[1].method, 'POST');
  assert.deepEqual(fixture.persisted.lbConfig, expectedConfig, 'rules, all certificates, stickiness and custom config remain complete');
  assert.equal(fixture.previous().imageUuid, OLD_IMAGE, 'partial metadata persistence cannot alter the rollback launch config');
  destroyOwned(component);
});

test('an absent sticky-policy name materialized as null does not submit metadata', async function(assert) {
  let fixture = setup();
  let policy = {type: 'loadBalancerCookieStickinessPolicy', cookie: 'QA_ROUTE', mode: 'insert', indirect: true, nocache: true};
  run(() => {
    fixture.existing.set('lbConfig.stickinessPolicy', structuredClone(policy));
    fixture.service.set('lbConfig.stickinessPolicy', record(Object.assign({}, policy, {name: null})));
  });
  await fixture.save();
  assert.deepEqual(fixture.requests.map((request) => request.method), ['POST']);
  assert.equal(fixture.previous().imageUuid, OLD_IMAGE);
  assert.notOk(Object.prototype.hasOwnProperty.call(policy, 'name'), 'comparison does not mutate source policy');
  destroyOwned(fixture.component);
});

test('real sticky changes and clearing an explicit name still persist', async function(assert) {
  for (let change of [{cookie: 'new-session'}, {name: null}]) {
    let fixture = setup();
    run(() => fixture.service.set('lbConfig.stickinessPolicy', Object.assign({}, fixture.lbConfig.stickinessPolicy, change)));
    await fixture.save();
    assert.deepEqual(fixture.requests.map((request) => request.method), ['PUT', 'POST']);
    assert.deepEqual(fixture.requests[0].data.lbConfig.stickinessPolicy, Object.assign({}, fixture.lbConfig.stickinessPolicy, change));
    assert.notOk('launchConfig' in fixture.requests[0].data, 'metadata update cannot contaminate rollback source');
    destroyOwned(fixture.component);
  }
});

test('clearing a real LB value is not hidden by nullable custom-config equivalence', async function(assert) {
  let fixture = setup();
  run(() => fixture.service.set('lbConfig.certificateIds', null));
  await fixture.save();
  assert.equal(fixture.requests[0].method, 'PUT', 'a certificate change is still persisted');
  assert.strictEqual(fixture.requests[0].data.lbConfig.certificateIds, null);
  destroyOwned(fixture.component);
});

test('saving owns its lock until upgrade and completion hooks finish', async function(assert) {
  let waiting = defer();
  let upgrading = defer();
  let didSave = defer();
  let fixture = setup({didSave(service) { return didSave.promise.then(() => service); }});
  let {component, service, requests, callbacks} = fixture;
  run(() => {
    service.set('waitForAction', () => waiting.promise);
    service.set('doAction', () => { requests.push('upgrade'); return upgrading.promise; });
  });
  let operation = fixture.save();
  await turn();
  assert.true(component.get('saving'));
  assert.deepEqual(await fixture.save(), {saved: false, reason: 'busy'});
  waiting.resolve();
  await turn();
  assert.deepEqual(requests, ['upgrade']);
  upgrading.resolve();
  await turn();
  assert.true(component.get('saving'), 'the lock includes the completion hook');
  assert.deepEqual(callbacks, [false], 'only the duplicate has completed');
  didSave.resolve();
  await operation;
  assert.deepEqual(callbacks, [false, true]);
  assert.false(component.get('saving'));
  assert.strictEqual(component._saveOwner, null);
  destroyOwned(component);
});

for (let stage of ['metadata', 'wait', 'upgrade']) {
  test(`failure during ${stage} stops submission and retains retry ownership`, async function(assert) {
    let fixture = setup();
    let {component, service, calls, requests, callbacks} = fixture;
    let error = new Error(`${stage} failed`);
    run(() => {
      if ( stage === 'metadata' ) {
        service.set('description', 'edited');
        service.set('save', () => reject(error));
      } else if ( stage === 'wait' ) {
        service.set('waitForAction', () => reject(error));
      } else {
        service.set('doAction', () => reject(error));
      }
      component.set('send', (name, failure) => { assert.equal(name, 'error'); assert.strictEqual(failure, error); });
      component.set('errorSaving', (failure) => { assert.strictEqual(failure, error); calls.push('errorSaving'); });
    });
    let outcome = await fixture.save();
    assert.strictEqual(outcome.error, error);
    assert.notOk(calls.includes('done'), 'failure never navigates');
    assert.equal(calls.filter((call) => call === 'errorSaving').length, 1);
    assert.equal(requests.length, 0, 'no later persistence is attempted');
    assert.deepEqual(callbacks, [false]);
    assert.false(component.get('saving'));
    assert.strictEqual(component._saveOwner, null);
    destroyOwned(component);
  });
}

for (let field of ['ruleErrors', 'schedulingErrors', 'scaleErrors']) {
  test(`${field} stops the actual save chain before persistence`, async function(assert) {
    let fixture = setup({validateRules() {}});
    run(() => fixture.component.set(field, ['blocked by validation']));
    assert.deepEqual(await fixture.save(), {saved: false, reason: 'cancelled'});
    assert.deepEqual(fixture.requests, []);
    assert.deepEqual(fixture.callbacks, [false]);
    assert.false(fixture.component.get('saving'));
    destroyOwned(fixture.component);
  });
}

for (let editing of [true, false]) {
  test(`${editing ? 'ordinary edit' : 'create'} retains the generic save path`, async function(assert) {
    let fixture = setup({editing, upgradeImage: 'false', needsUpgrade: false});
    let calls = 0;
    run(() => fixture.service.set('save', () => { calls++; return resolve(fixture.service); }));
    await fixture.save();
    assert.equal(calls, 1);
    assert.deepEqual(fixture.requests, []);
    assert.deepEqual(fixture.callbacks, [true]);
    destroyOwned(fixture.component);
  });
}
