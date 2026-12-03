#!/usr/bin/env node
// Focused, dependency-free checks of the production helper/model/route.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const helperSource = read('app/utils/load-balancer-image-upgrade.js');
const {loadBalancerUpgradeImage} = await import('data:text/javascript;base64,' + Buffer.from(helperSource).toString('base64'));
const repo = 'ghcr.io/pasturestack/load-balancer-service:';
const maintenance = 'docker:registry.example.org/custom/lb:0.9.36-maintenance';
let assertions = 0;
function equal(actual, expected) {
  assert.equal(actual, expected);
  assertions++;
}

for (const [current, configured, expected] of [
  [repo + 'v0.9.34', repo + 'v0.9.35', 'docker:' + repo + 'v0.9.35'],
  [repo + 'v0.9.9', repo + 'v0.9.10', 'docker:' + repo + 'v0.9.10'],
  ['docker:' + repo + 'v0.9.35', 'docker:' + repo + 'v0.10.0', 'docker:' + repo + 'v0.10.0'],
  ['registry.example:5000/lb:1.9.9', 'registry.example:5000/lb:2.0.0', 'docker:registry.example:5000/lb:2.0.0'],
  [repo + 'v0.9.36', repo + 'v0.9.35', null],
  [repo + 'v0.9.35', repo + 'v0.9.35', null],
  [repo + 'v0.9.35', repo + '0.9.35', null],
  [maintenance, repo + 'v0.9.35', null],
  ['registry.example.org/custom/lb:0.9.36', repo + 'v0.9.37', null],
  [repo + 'v0.9.35@sha256:' + 'a'.repeat(64), repo + 'v0.9.36', null],
  [repo + 'v0.9.35', repo + 'v0.9.36@sha256:abc', null],
  [repo + 'v0.9.36-maintenance', repo + 'v0.9.37', null],
  [repo + 'v0.9.35', repo + 'v0.9.36-rc1', null],
  [repo + 'latest', repo + 'v0.9.36', null],
  [repo + 'v00.9.35', repo + 'v0.9.36', null],
  [repo + 'v9007199254740992.0.0', repo + 'v0.9.36', null],
  [null, repo + 'v0.9.36', null], [repo + 'v0.9.35', undefined, null],
]) {
  equal(loadBalancerUpgradeImage(current, configured), expected);
}

const constants = {SETTING: {BALANCER_IMAGE: 'lb$instance$image'}};
const context = vm.createContext({
  C: constants, loadBalancerUpgradeImage,
  service() {}, escapeHtml(value) { return value; },
  Service: {extend(value) { return value; }},
  Route: {extend(...values) { return values.at(-1); }},
  RequireCreatePermission: {},
  async hash(values) {
    const entries = await Promise.all(Object.entries(values).map(async ([key, value]) => [key, await value]));
    return Object.fromEntries(entries);
  },
});
vm.runInContext('Function.prototype.property = function() { return this; };', context);
vm.runInContext(read('app/models/loadbalancerservice.js').replace(/^import .*;\r?\n/gm, '')
  .replace('export default LoadBalancerService;', 'globalThis.lbModel = LoadBalancerService;'), context);
vm.runInContext(read('app/service/new-balancer/route.js').replace(/^import .*;\r?\n/gm, '')
  .replace('export default Route.extend', 'globalThis.lbRoute = Route.extend'), context);

for (const [current, configured, action, expected] of [
  [maintenance, repo + 'v0.9.35', '/upgrade', false],
  [repo + 'v0.9.36', repo + 'v0.9.35', '/upgrade', false],
  [repo + 'v0.9.34', repo + 'v0.9.35', '/upgrade', true],
  [repo + 'v0.9.34', repo + 'v0.9.35', null, false],
]) {
  equal(context.lbModel.imageUpgradeAvailable.call({get(key) {
    return {'launchConfig.imageUuid': current, 'settings.lb$instance$image': configured, 'actionLinks.upgrade': action}[key];
  }}), expected);
}

async function routeCase(current, configured, automatic, blocked, expected) {
  let changed = 0;
  let image = current;
  const original = {
    clone() { return {get() { return image; }, set(key, value) { equal(key, 'launchConfig.imageUuid'); image = value; changed++; }}; },
  };
  const store = {findAll() { return Promise.resolve([]); }, find() { return Promise.resolve(original); }};
  const instance = {get(key) { return {store, 'settings.lb$instance$image': configured}[key]; }};
  let result;
  let error;
  try {
    result = await context.lbRoute.model.call(instance, {serviceId: '1s-lb', upgrade: 'true', upgradeImage: automatic});
  } catch (caught) {
    error = caught;
  }
  equal(!!error, blocked);
  if ( blocked ) {
    equal(error.status, 409);
    equal(error.code, 'Conflict');
    equal(changed, 0);
  } else {
    equal(result.existing, original);
    equal(changed, automatic === 'true' ? 1 : 0);
  }
  equal(image, expected);
}

await routeCase(maintenance, repo + 'v0.9.35', 'true', true, maintenance);
await routeCase(repo + 'v0.9.36', repo + 'v0.9.35', 'true', true, repo + 'v0.9.36');
await routeCase(repo + 'v0.9.35', repo + 'v0.9.35', 'true', true, repo + 'v0.9.35');
await routeCase(repo + 'v0.9.34', repo + 'v0.9.35', 'true', false, 'docker:' + repo + 'v0.9.35');
await routeCase(maintenance, repo + 'v0.9.35', 'false', false, maintenance);
console.log(JSON.stringify({passed: true, assertions, helperCases: 18, modelCases: 4, routeCases: 5, dependenciesInstalled: false}));
