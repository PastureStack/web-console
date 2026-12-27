import { run } from '@ember/runloop';
import EmberObject from '@ember/object';
import { module, test } from 'qunit';

import StickyTableHeader from 'lacsso/mixins/sticky-table-header';

function fixture() {
  let host = document.createElement('div');

  host.style.cssText = 'position:relative;width:600px;overflow-x:auto;';
  host.innerHTML = [
    '<table style="width:1200px">',
    '  <thead>',
    '    <tr class="fixed-header-actions" style="position:fixed"></tr>',
    '    <tr class="fixed-header" style="position:fixed"><th>Name</th><th>CPU</th></tr>',
    '  </thead>',
    '  <tbody>',
    '    <tr><td style="width:600px">container-a</td><td style="width:600px">10%</td></tr>',
    '  </tbody>',
    '</table>',
  ].join('');
  document.body.appendChild(host);

  return host;
}

module('Unit | Mixin | sticky table header');

test('it follows the table scroll host horizontally', function(assert) {
  let host = fixture();
  let Subject = EmberObject.extend(StickyTableHeader);
  let subject = Subject.create({
    element: host,
    showHeader: true,
  });
  let header = host.querySelector('.fixed-header');
  let actions = host.querySelector('.fixed-header-actions');

  host.scrollLeft = 260;
  subject.syncHorizontalPosition();

  assert.equal(header.style.left, `${host.querySelector('table').getBoundingClientRect().left}px`);
  assert.equal(header.style.transform, '');
  assert.equal(header.style.width, '1200px');
  assert.equal(actions.style.width, '600px');
  assert.equal(actions.style.right, 'auto', 'the sticky RTL inset cannot override fixed positioning');

  host.scrollLeft = 80;
  subject.syncHorizontalPosition();

  assert.equal(header.style.left, `${host.querySelector('table').getBoundingClientRect().left}px`,
    'the header follows subsequent body scroll changes');

  run(() => subject.destroy());
  host.remove();
});

test('the non-floating actions fit the scroll host instead of the wide table', function(assert) {
  let host = fixture();
  let Subject = EmberObject.extend(StickyTableHeader);
  let subject = Subject.create({element: host, showHeader: true});
  let actions = host.querySelector('.fixed-header-actions');

  actions.style.position = 'relative';
  host.querySelector('.fixed-header').style.position = 'relative';
  subject.buildTableWidths();
  host.scrollLeft = 260;
  subject.syncHorizontalPosition();

  assert.strictEqual(actions.style.width, '600px', 'all controls stay within the viewport');
  assert.strictEqual(actions.style.left, '260px',
    'actions counter-scroll while the data columns move');
  host.scrollLeft = 80;
  subject.syncHorizontalPosition();
  assert.strictEqual(actions.style.left, '80px',
    'subsequent horizontal scrolls preserve the alignment');
  assert.strictEqual(host.querySelector('.fixed-header').style.width, '1200px',
    'table columns retain their independently scrollable width');

  run(() => subject.destroy());
  host.remove();
});

test('host resize waits for one animation frame and is cancelled on teardown', function(assert) {
  let host = fixture();
  let calls = 0;
  let pending = new Map();
  let view = {
    requestAnimationFrame(cb) {
      let id = pending.size;
      pending.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      pending.delete(id);
    },
  };
  let subject = EmberObject.extend(StickyTableHeader).create({
    element: host,
    onResize() { calls++; },
    _stickyHostObserver: { disconnect() {} },
  });

  subject.scheduleHostResize(view);
  subject.scheduleHostResize(view);
  assert.strictEqual(calls, 0, 'no write during observer delivery');
  assert.strictEqual(pending.size, 1, 'frame id zero is a valid pending resize');
  let cb = pending.get(0);
  pending.delete(0);
  cb();
  assert.strictEqual(calls, 1, 'one layout update for both notifications');
  subject.scheduleHostResize(view);
  assert.strictEqual(pending.size, 1, 'a later delivery can resize again');
  subject.willDestroyElement();
  assert.strictEqual(pending.size, 0);
  subject.scheduleHostResize(view);
  assert.strictEqual(pending.size, 0, 'late notifications cannot revive the observer');
  run(() => subject.destroy());
  host.remove();
});

test('a narrower panel immediately fits the sticky header and its action row', async function(assert) {
  let host = document.createElement('div');

  host.className = 'table-column-scroll-host';
  host.style.width = '940px';
  host.innerHTML = [
    '<table class="grid sortable-table lacsso">',
    '  <thead class="lacsso">',
    '    <tr class="fixed-header-actions"><th>Search</th></tr>',
    '    <tr class="fixed-header"><th>Name</th><th>CPU</th></tr>',
    '  </thead>',
    '  <tbody><tr><td>Balancer</td><td>0%</td></tr></tbody>',
    '</table>',
  ].join('');
  document.body.appendChild(host);

  try {
    let rows = Array.from(host.querySelectorAll('thead tr'));

    rows.forEach((row) => {
      row.style.width = '940px';
      assert.notOk(/(?:^|,\s*)(?:all|width|inline-size|transform)(?:,|$)/.test(getComputedStyle(row).transitionProperty),
        'table geometry must not animate');
    });
    const paint = () => new Promise((resolve) => requestAnimationFrame(resolve));

    await paint();
    await paint();
    host.style.width = '628px';
    rows.forEach((row) => row.style.width = '628px');
    await paint();
    await paint();
    assert.strictEqual(host.scrollWidth, host.clientWidth, 'no temporary horizontal scroll range');
    rows.forEach((row) => {
      assert.ok(row.getBoundingClientRect().right <= host.getBoundingClientRect().right,
        'the complete header is visible');
    });
  } finally {
    host.remove();
  }
});
