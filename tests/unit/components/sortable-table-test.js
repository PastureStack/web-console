import { arrayIncludes } from 'ui/helpers/array-includes';
import { createCache, getValue } from '@glimmer/tracking/primitives/cache';
import EmberObject from '@ember/object';
import ProcessPool from 'ui/models/processpool';
import { A } from '@ember/array';
import { later, run } from '@ember/runloop';
import { module, test } from 'qunit';

import SortableTableComponent from 'lacsso/components/sortable-table';
import inertRenderer from '../../helpers/inert-renderer';
import { createOwned, destroyOwned } from '../../helpers/owned-subject';

module('Unit | Component | sortable table');

test('card titles follow translated headers, locale and visibility without undefined labels', function(assert) {
  // ember-intl exposes a getter for its locale. It is not an Ember property set on intl.
  let selection = EmberObject.create({code: 'en-us'});
  let intl = {
    get primaryLocale() { return selection.get('code'); },
    t(key) {
      assert.strictEqual(key, 'generic.name');
      return this.primaryLocale === 'zh-tw' ? '名稱' : 'Name';
    },
  };
  let headers = A([
    EmberObject.create({name: 'name', translationKey: 'generic.name', displayName: 'Stale'}),
    EmberObject.create({name: 'plain', displayName: 'Host'}),
    EmberObject.create({name: 'extra'}),
    EmberObject.create({name: 'more', isActions: true}),
  ]);
  let table;
  run(() => {
    table = createOwned(SortableTableComponent, {
      renderer: inertRenderer(), prefs: EmberObject.create(), intl,
      headers, body: A([]), sortBy: 'name', paging: false,
    }, 'component');
  });
  assert.deepEqual(table.get('dt'), {name: 'Name: ', plain: 'Host: ', extra: '', more: ''});
  assert.strictEqual(table.get('dt'), table.get('dt'), 'rows share the same title map');
  run(() => selection.set('code', 'zh-tw'));
  assert.strictEqual(table.get('dt.name'), '名稱: ');
  run(() => table.get('columnOptions').objectAt(1).set('visible', false));
  assert.strictEqual(table.get('dt.plain'), undefined);
  assert.strictEqual(table.get('dt.name'), '名稱: ');
  run(() => selection.set('code', 'en-us'));
  assert.strictEqual(table.get('dt.name'), 'Name: ');
  destroyOwned(table);
});

test('pool names do not disappear when the whole name is a common suffix', function(assert) {
  let row = ProcessPool.create({name: 'ExecutorService'});
  assert.strictEqual(row.get('displayName'), 'ExecutorService');
  row.set('name', 'CoreExecutorService');
  assert.strictEqual(row.get('displayName'), 'Core');
  row.destroy();
});

function afterFilterRefresh(callback) {
  later(callback, 140);
}

test('it refreshes rows when a relationship is populated after initialization', function(assert) {
  assert.expect(8);

  let done = assert.async();
  let body = A([]);
  let component;

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      body,
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      paging: false,
    }, 'component');
  });

  assert.equal(component.get('filtered.length'), 0, 'starts empty');
  assert.equal(component.get('pagedContent.length'), 0, 'starts with an empty rendered page');

  run(() => body.pushObjects([
    EmberObject.create({id: '2', name: 'Beta'}),
    EmberObject.create({id: '1', name: 'Alpha'}),
  ]));

  afterFilterRefresh(() => {
    assert.equal(component.get('filtered.length'), 2, 'late rows become visible');
    assert.equal(component.get('pagedContent.length'), 2, 'late rows reach the rendered page');
    assert.deepEqual(component.get('filtered').mapBy('name'), ['Alpha', 'Beta'], 'late rows retain natural sorting');

    run(() => component.set('searchText', 'beta'));
    afterFilterRefresh(() => {
      assert.deepEqual(component.get('filtered').mapBy('name'), ['Beta'], 'search refreshes through the modern run-loop API');
      assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Beta'], 'search refreshes the rendered page');

      run(() => component.set('searchText', ''));
      afterFilterRefresh(() => {
        assert.equal(component.get('filtered.length'), 2, 'clearing search restores every row');
        destroyOwned(component);
        done();
      });
    });
  });
});

test('it refreshes rows when the relationship collection replaces the initial body', function(assert) {
  assert.expect(5);

  let done = assert.async();
  let component;

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      paging: false,
    }, 'component');
  });

  assert.equal(component.get('filtered.length'), 0, 'starts without a relationship collection');
  assert.equal(component.get('pagedContent.length'), 0, 'rendered page starts without relationship rows');

  run(() => component.set('body', A([
    EmberObject.create({id: '12', name: 'Container 12'}),
    EmberObject.create({id: '2', name: 'Container 2'}),
  ])));

  afterFilterRefresh(() => {
    assert.equal(component.get('filtered.length'), 2, 'replacement relationship rows become visible');
    assert.equal(component.get('pagedContent.length'), 2, 'replacement relationship rows reach the rendered page');
    assert.deepEqual(
      component.get('filtered').mapBy('name'),
      ['Container 2', 'Container 12'],
      'replacement relationship rows retain natural sorting'
    );
    destroyOwned(component);
    done();
  });
});

test('it derives initial rows after invocation attributes are received', function(assert) {
  assert.expect(3);

  let component;
  let body = A([
    EmberObject.create({id: '9', name: 'Container 9'}),
    EmberObject.create({id: '1', name: 'Container 1'}),
  ]);

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      body,
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      paging: false,
    }, 'component');
    component.set('filtered', A([]));
    component.didReceiveAttrs();
  });

  assert.equal(component.get('filtered.length'), 2, 'received body is visible before the first render');
  assert.equal(component.get('pagedContent.length'), 2, 'received body reaches the first rendered page');
  assert.deepEqual(component.get('filtered').mapBy('name'), ['Container 1', 'Container 9'], 'received body keeps natural sorting');
  destroyOwned(component);
});

test('it synchronizes page and page size without legacy string bindings', function(assert) {
  assert.expect(3);

  let component;
  let body = A([
    EmberObject.create({id: '1', name: 'Container 1'}),
    EmberObject.create({id: '2', name: 'Container 2'}),
    EmberObject.create({id: '3', name: 'Container 3'}),
  ]);

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      body,
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      perPage: 1,
      paging: true,
    }, 'component');
    component.didReceiveAttrs();
  });

  assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Container 1'], 'first page uses the requested page size');

  run(() => component.set('page', 2));
  assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Container 2'], 'changing page updates rendered rows');

  run(() => component.setProperties({page: 1, perPage: 2}));
  assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Container 1', 'Container 2'], 'changing page size updates rendered rows');

  destroyOwned(component);
});

test('it keeps the invocation page size read-only while selecting all rows', function(assert) {
  assert.expect(7);

  let prefs = EmberObject.create();
  let body = A([
    EmberObject.create({id: '1', name: 'Volume 1'}),
    EmberObject.create({id: '2', name: 'Volume 2'}),
    EmberObject.create({id: '3', name: 'Volume 3'}),
  ]);
  let component;
  let changedPageSize;

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs,
      body,
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      perPage: 1,
      pageSizeOptions: [1, 2, 0],
      perPagePreference: 'storageTableCount',
      pageSizeChanged(value) {
        changedPageSize = value;
      },
      paging: true,
    }, 'component');
    component.didReceiveAttrs();
  });

  assert.equal(component.get('perPage'), 1, 'retains the caller-owned input value');
  assert.equal(component.get('effectivePerPage'), 1, 'uses the initial input internally');

  run(() => component.send('changePerPage', '0'));

  assert.equal(component.get('perPage'), 1, 'does not write through the caller-owned input');
  assert.equal(component.get('selectedPageSize'), 0, 'keeps All selected in the control');
  assert.equal(component.get('pagedContent.length'), 3, 'renders every filtered row');
  assert.equal(prefs.get('storageTableCount'), 0, 'persists the semantic All preference');
  assert.equal(changedPageSize, 0, 'reports the semantic value to the caller-owned writable state');

  destroyOwned(component);
});

test('it clamps the current page immediately when live rows are removed', function(assert) {
  assert.expect(4);

  let body = A([
    EmberObject.create({id: '1', name: 'Volume 1'}),
    EmberObject.create({id: '2', name: 'Volume 2'}),
    EmberObject.create({id: '3', name: 'Volume 3'}),
  ]);
  let component;

  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      body,
      headers: A([
        EmberObject.create({name: 'name', searchField: 'name'}),
      ]),
      sortBy: 'name',
      perPage: 1,
      paging: true,
    }, 'component');
    component.didReceiveAttrs();
    component.set('page', 3);
  });

  assert.equal(component.get('page'), 3, 'starts on the last page');
  assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Volume 3'], 'renders the last row');

  run(() => {
    body.removeObjects(body.slice(1));
    component.didReceiveAttrs();
  });

  assert.equal(component.get('page'), 1, 'moves to the last valid page synchronously');
  assert.deepEqual(component.get('pagedContent').mapBy('name'), ['Volume 1'], 'renders the remaining row immediately');

  destroyOwned(component);
});

test('membership follows in-place replacement and plain template category arrays', function(assert) {
  const original = EmberObject.create();
  const other = EmberObject.create();
  const list = A([original]);
  const member = createCache(() => arrayIncludes([list, original]));

  assert.true(getValue(member));
  run(() => list.replace(0, 1, [other]));
  assert.false(getValue(member), 'editing a fixed-size array invalidates membership');
  run(() => list.pushObject(original));
  assert.true(getValue(member));
  assert.true(arrayIncludes([['infra', 'monitoring'], 'infra']));
  assert.false(arrayIncludes([['monitoring'], 'infra']));
  assert.strictEqual(arrayIncludes([null, original]), undefined);
});

test('paging reports real removals once and never rewrites unchanged selection', function(assert) {
  let first = EmberObject.create({id: 'one', name: 'first', translatedAvailableActions: A()});
  let last = EmberObject.create({id: 'two', name: 'last', translatedAvailableActions: A()});
  let notices = [];
  let component;
  run(() => {
    component = createOwned(SortableTableComponent, {
      renderer: inertRenderer(),
      intl: EmberObject.create({primaryLocale: 'en-us'}),
      prefs: EmberObject.create(),
      body: A([first, last]),
      headers: A([EmberObject.create({name: 'name', searchField: 'name'})]),
      sortBy: 'name',
      paging: true,
      perPage: 1,
      selectionChanged(rows) { notices.push(rows.map(row => row.id)); },
    }, 'component');
  });
  component.get('pagedContent');
  run(() => component.set('page', 2));
  assert.deepEqual(notices, [], 'initial render and empty selection do not notify');
  run(() => component.toggleMulti([last], []));
  assert.deepEqual(notices, [['two']], 'explicit selection notifies');
  run(() => component.set('page', 1));
  assert.deepEqual(notices, [['two'], []], 'a hidden selected row is cleared once');
  run(() => destroyOwned(component));
});
