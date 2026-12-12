import { A } from '@ember/array';
import EmberObject from '@ember/object';
import { run } from '@ember/runloop';
import { module, test } from 'qunit';
import Stats from 'ui/mixins/container-spark-stats';
import Spark from 'ui/components/spark-line/component';
import inertRenderer from '../../helpers/inert-renderer';
import { createOwned, destroyOwned } from '../../helpers/owned-subject';

module('Unit | Component | container spark');

test('visible metrics start with one real sample and retain the RMS window', function(assert) {
  let instance = EmberObject.create({id: '1i1'});
  let stats = EmberObject.extend(Stats).create({model: {instances: A([instance])}});

  try {
    run(() => {
      stats.setVisibleStatsInstances([instance]);
      stats.onDataPoint({id:'1i1',mem_used_mb:19});
    });
    for (let key of ['cpu','memory','network','storage']) {
      assert.deepEqual([...instance.get(key+'Spark')], [key === 'memory' ? 19 : 0]);
    }
    run(() => {
      stats.setVisibleStatsInstances([]);
      stats.onDataPoint({id:'1i1',mem_used_mb:21});
      stats.setVisibleStatsInstances([instance]);
    });
    assert.deepEqual([...instance.get('memorySpark')], [19,21], 'no padding after switching pages');
    assert.strictEqual(instance.get('memoryRms'), Math.sqrt(401));
  } finally {
    run(() => stats.destroy());
  }
});

test('a single sample is a dot and an idle series stays on the baseline', function(assert) {
  let el = document.createElement('span');
  let subject = run(() => createOwned(Spark, {
    renderer: inertRenderer(), intl: EmberObject.create(), $: () => [el],
    type:'cpu', width:72, height:25, data:A([0]), max:0
  }, 'component'));

  try {
    run(() => subject.create());
    assert.strictEqual(el.querySelector('.spark-area').getAttribute('d'), null);
    assert.strictEqual(el.querySelector('circle').getAttribute('cy'), '23');
    run(() => subject.set('data', A([0,0])));
    assert.ok(/^M2,23(L70,23)+$/.test(el.querySelector('.spark-path').getAttribute('d')), 'all values map to the lower baseline');
    run(() => subject.set('data', A([0,4])));
    assert.strictEqual(el.querySelector('circle').getAttribute('cy'), '2');
    assert.notOk(el.innerHTML.includes('NaN'));
  } finally {
    destroyOwned(subject);
  }
});
