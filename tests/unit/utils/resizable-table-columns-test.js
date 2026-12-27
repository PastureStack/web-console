import { module, test } from 'qunit';
import EmberObject from '@ember/object';
import pagedArray from 'ember-cli-pagination/computed/paged-array';

import {
  columnRoleFromName,
  distributeWidths,
  fitListWidths,
  isListTable,
  fitWidths,
  hasHorizontalOverflow,
  profileForColumn,
  resizeWidths,
  startResizableTableColumns,
} from 'ui/utils/resizable-table-columns';

module('Unit | Utility | resizable table columns');

test('only the actual container table inside the sortable wrapper opts in', function(assert) {
  let wrapper = document.createElement('div');

  wrapper.className = 'container-table table-fit-content table-column-scroll-host';
  wrapper.innerHTML = '<table class="fixed grid sortable-table lacsso"><tbody><tr><td><table></table></td></tr></tbody></table>';
  assert.ok(isListTable(wrapper.firstChild));
  assert.notOk(isListTable(wrapper.querySelector('td table')));
  wrapper.className = 'storage-table table-fit-content';
  assert.ok(isListTable(wrapper.firstChild));
  wrapper.firstChild.className = 'grid';
  assert.notOk(isListTable(wrapper.firstChild));
  wrapper.firstChild.className = 'grid detail-grid';
  assert.ok(isListTable(wrapper.firstChild));
  wrapper.firstChild.className = 'grid paged-grid';
  assert.ok(isListTable(wrapper.firstChild));
});

test('service and host metrics fit the actual panel with long names and four graphs', function(assert) {
  let roles = ['state', 'name', 'metric', 'metric', 'metric', 'metric', 'ip', 'host', 'actions'];
  let profiles = roles.map(role => profileForColumn(role, role === 'metric' ? 120 : 0));
  let natural = [144, 410, 120, 120, 120, 120, 142, 236, 94];

  [820, 822, 940, 1001, 1180, 1750].forEach(budget => {
    let widths = fitListWidths(natural, budget, profiles);

    assert.strictEqual(widths.reduce((a,b) => a+b, 0), budget, 'fits ' + budget);
    assert.ok(widths.slice(2, 6).every(width => width >= 78), 'readable metrics');
    assert.ok(widths[6] >= 112 && widths[8] >= 80, 'IP and actions retained');
  });
  assert.deepEqual(fitListWidths([120, 120], 100, profiles.slice(2, 4)), [78, 78], 'never collapse metric columns');
  assert.equal(profiles[2].minWidth, 120, 'manual resize and other tables retain their own profiles');
});

test('it distributes spare width without over-expanding compact columns', function(assert) {
  let widths = distributeWidths([300, 140, 80, 70, 280], 1478);

  assert.equal(widths.reduce((total, width) => total + width, 0), 1478, 'uses the available table width');
  assert.equal(widths[2], 80, 'keeps a compact port column at its measured width');
  assert.equal(widths[3], 70, 'keeps a compact boolean column at its measured width');
  assert.ok(widths[0] > 300 && widths[1] > 140 && widths[4] > 280, 'shares spare width between data columns');
});

test('it preserves intrinsic widths when horizontal scrolling is required', function(assert) {
  assert.deepEqual(distributeWidths([500, 600, 700], 1200), [500, 600, 700]);
});

test('it fits dense monitoring tables to their smallest semantic widths', function(assert) {
  let roles = ['state', 'name', 'metric', 'metric', 'metric', 'metric', 'image', 'ip', 'actions'];
  let profiles = roles.map((role) => profileForColumn(role));
  let widths = fitWidths([118, 330, 95, 128, 119, 106, 800, 126, 90], profiles);

  assert.deepEqual(widths, [118, 330, 112, 128, 119, 112, 480, 126, 90]);
  assert.equal(widths.reduce((total, width) => total + width, 0), 1615, 'does not stretch columns just to fill spare space');
});

test('it only enables horizontal scrolling for real overflow', function(assert) {
  assert.notOk(hasHorizontalOverflow(1635, 1635), 'an exactly fitted table does not show a scrollbar');
  assert.notOk(hasHorizontalOverflow(1635.2, 1635.8), 'sub-pixel layout rounding does not show a scrollbar');
  assert.ok(hasHorizontalOverflow(1636, 1635), 'a wider table remains horizontally scrollable');
});

test('it keeps selection and action columns compact with semantic profiles', function(assert) {
  let roles = ['selection', 'state', 'name', 'ip', 'host', 'image', 'command', 'actions'];
  let hints = [40, 125, 0, 110, 0, 0, 0, 110];
  let profiles = roles.map((role, index) => profileForColumn(role, hints[index]));
  let widths = distributeWidths([720, 125, 348, 112, 348, 365, 720, 110], 1944, profiles);

  assert.equal(widths.reduce((total, width) => total + width, 0), 1944, 'uses the available table width');
  assert.equal(widths[0], 48, 'selection column uses the checkbox footprint');
  assert.equal(widths[1], 125, 'state respects its explicit compact width');
  assert.equal(widths[3], 112, 'IP address stays compact');
  assert.equal(widths[4], 240, 'host is capped at a readable width');
  assert.equal(widths[7], 110, 'action menu keeps its explicit compact width');
  assert.ok(widths[2] > 348, 'name receives useful spare width');
  assert.ok(widths[5] > 365, 'image receives useful spare width');
  assert.ok(widths[6] < 720, 'command no longer starts at the global maximum');
});

test('it derives semantic roles from sortable field names', function(assert) {
  assert.equal(columnRoleFromName('stateSort'), 'state');
  assert.equal(columnRoleFromName('primaryHost.displayName'), 'host');
  assert.equal(columnRoleFromName('displayIp'), 'ip');
  assert.equal(columnRoleFromName('imageUuid'), 'image');
  assert.equal(columnRoleFromName('command'), 'command');
  assert.equal(columnRoleFromName('createdTS'), 'date');
  assert.equal(columnRoleFromName('cpuRms'), 'metric');
  assert.equal(columnRoleFromName('memoryRms'), 'metric');
  assert.equal(columnRoleFromName('name'), 'name');
  assert.equal(columnRoleFromName('unclassifiedField'), null);
});

test('it resizes against the neighbouring column', function(assert) {
  assert.deepEqual(resizeWidths([300, 300, 200], 0, 360), [360, 240, 200]);
  assert.deepEqual(resizeWidths([300, 60, 200], 0, 360), [360, 48, 200], 'grows the table after the neighbour reaches its minimum');
});

test('page changes update the owner and the displayed rows together', function(assert) {
  const table = EmberObject.extend({
    page: 1,
    paged: pagedArray('filtered', {pageBinding: 'page'}),
  }).create();
  const content = table.get('paged');

  content.setProperties({content: [1, 2, 3], perPage: 2});
  assert.strictEqual(content.get('totalPages'), 2);
  content.set('page', 2);
  assert.strictEqual(table.get('page'), 2);
  assert.deepEqual(content.toArray(), [3]);
  table.set('page', 1);
  assert.deepEqual(content.toArray(), [1, 2]);
  content.destroy();
  table.destroy();
});

test('paged lists fit long names, descriptions and commands without losing actions', function(assert) {
  [
    'selection state name ip host image command actions',
    'identifier data data compact compact compact compact actions',
    'selection state name data date actions',
    'selection state data data actions',
    'compact data boolean compact data compact data',
    'name ip data ip data ip data',
    'data data data data data data data data actions',
  ].forEach(shape => {
    const profiles = shape.split(' ').map(role => profileForColumn(role));
    const measured = profiles.map(() => 600);

    [820, 900, 1040, 1360, 1520].forEach(width => {
      const fitted = fitListWidths(measured, width, profiles);

      assert.ok(fitted.reduce((a,b) => a + b, 0) <= width, shape + ' at ' + width);
      assert.ok(fitted.every(w => w >= 48));
    });
  });
});

test('list resize reuses measurements on the next frame and preserves manual widths', async function(assert) {
  const manager = startResizableTableColumns();
  const host = document.createElement('div');
  const table = document.createElement('table');
  const frame = () => new Promise(resolve => window.requestAnimationFrame(resolve));

  host.style.width = '1260px';
  table.className = 'grid fixed paged-grid';
  table.innerHTML = '<thead><tr><th>Name</th><th>Description</th><th>Status</th></tr></thead>' +
    '<tbody><tr><td>first</td><td>between narrow and wide views</td><td>active</td></tr></tbody>';
  host.appendChild(table);
  document.querySelector('#qunit-fixture').appendChild(host);
  try {
    await frame();
    await frame();
    const state = manager.states.get(table);
    const measured = state.listNatural;

    assert.ok(measured && measured.length === 3, 'initial measurements');
    host.style.width = '940px';
    manager.onWindowResize();
    manager.onWindowResize();
    assert.equal(manager.pending.filter(item => item.table === table).length, 1, 'one queued table');
    await frame();
    assert.strictEqual(state.listNatural, measured, 'no intrinsic remeasurement');
    assert.equal(table.clientWidth, host.clientWidth, 'shrink without waiting for the trailing timer');
    host.style.width = '1150px';
    manager.onWindowResize();
    await frame();
    assert.equal(table.clientWidth, host.clientWidth, 'grow as space becomes available');
    state.manual = true;
    const before = state.widths.slice();

    host.style.width = '990px';
    manager.onWindowResize();
    await frame();
    assert.deepEqual(state.widths, before, 'preserve user column widths');
  } finally {
    host.remove();
  }
});
