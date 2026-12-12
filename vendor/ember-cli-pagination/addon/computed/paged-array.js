import { A } from '@ember/array';
import { computed } from '@ember/object';
import { alias } from '@ember/object/computed';
import PagedArray from 'ember-cli-pagination/local/paged-array';
import PagedInfiniteArray from 'ember-cli-pagination/infinite/paged-infinite-array';

function makeLocal(contentProperty,ops) {
  return computed("",function() {
    const pagedOps = {}; //{content: this.get(contentProperty)};
    pagedOps.parent = this;

    const getVal = function(key,val) {
      if (key.match(/Binding$/)) {
        return "parent."+val;
        //return Ember.Binding.oneWay("parent."+val);
      }
      else {
        return val;
      }
    };

    for (var key in ops) {
      pagedOps[key] = getVal(key,ops[key]);
    }

    // Ember no longer installs legacy *Binding properties. Keep navigation
    // and the table's selection, filtering and size changes on one page.
    const page = ops.pageBinding ? {page: alias(pagedOps.pageBinding)} : {};
    const paged = PagedArray.extend(page, {
      contentBinding: "parent."+contentProperty
    }).create(pagedOps);
    // paged.lockToRange();
    return paged;
  });
}

function makeInfiniteWithPagedSource(contentProperty /*, ops */) {
  return computed(function() {
    return PagedInfiniteArray.create({all: this.get(contentProperty)});
  });
}

function makeInfiniteWithUnpagedSource(contentProperty,ops) {
  return computed(function() {
    let all = this.get(contentProperty);
    if (all) {
      all = A(all);
    }
    ops.all = all;
    return PagedInfiniteArray.createFromUnpaged(ops);
  });
}

export default function(contentProperty,ops) {
  ops = ops || {};

  if (ops.infinite === true) {
    return makeInfiniteWithPagedSource(contentProperty,ops);
  }
  else if (ops.infinite) {
    return makeInfiniteWithUnpagedSource(contentProperty,ops);
  }
  else {
    return makeLocal(contentProperty,ops);
  }
}
