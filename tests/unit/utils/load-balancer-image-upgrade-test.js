import { module, test } from 'qunit';
import { loadBalancerUpgradeImage } from 'ui/utils/load-balancer-image-upgrade';

module('Unit | Utils | load balancer image upgrade');

const REPO = 'ghcr.io/pasturestack/load-balancer-service:';

test('only a newer stable tag from the same repository is automatic', function(assert) {
  assert.strictEqual(loadBalancerUpgradeImage('docker:' + REPO + 'v0.9.34', REPO + 'v0.9.35'), 'docker:' + REPO + 'v0.9.35');
  assert.strictEqual(loadBalancerUpgradeImage(REPO + 'v0.9.9', REPO + 'v0.9.10'), 'docker:' + REPO + 'v0.9.10');
  assert.strictEqual(loadBalancerUpgradeImage('registry.example:5000/lb:1.9.9', 'registry.example:5000/lb:2.0.0'), 'docker:registry.example:5000/lb:2.0.0');
  assert.strictEqual(loadBalancerUpgradeImage(REPO + 'v0.9.36', REPO + 'v0.9.35'), null, 'never downgrade');
  assert.strictEqual(loadBalancerUpgradeImage(REPO + 'v0.9.35', REPO + 'v0.9.35'), null, 'equal versions are not upgrades');
  assert.strictEqual(loadBalancerUpgradeImage(REPO + 'v0.9.35', REPO + '0.9.35'), null, 'v prefix does not imply a different release');
});

test('custom maintenance images and uncomparable references are preserved', function(assert) {
  for (let current of [
    'registry.example.org/custom/lb:0.9.36-maintenance',
    'registry.example.org/custom/lb:0.9.36',
    REPO + 'v0.9.35@sha256:' + 'a'.repeat(64),
    REPO + 'v0.9.36-maintenance', REPO + 'latest', REPO + 'v0.9.36-rc1',
    REPO + 'v00.9.35', REPO + 'v9007199254740992.0.0', '', null, undefined,
  ]) {
    assert.strictEqual(loadBalancerUpgradeImage(current, REPO + 'v0.9.35'), null, String(current));
  }
  for (let target of [REPO + 'latest', REPO + 'v0.9.36-rc1', REPO + 'v0.9.36@sha256:abc', '', null]) {
    assert.strictEqual(loadBalancerUpgradeImage(REPO + 'v0.9.35', target), null, String(target));
  }
});
