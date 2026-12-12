import { observer, computed } from '@ember/object';
import { alias, gt } from '@ember/object/computed';
import layout from '../templates/components/page-numbers';
import Component from '@ember/component';
import Util from 'ember-cli-pagination/util';
import PageItems from 'ember-cli-pagination/lib/page-items';
import Validate from 'ember-cli-pagination/validate';

export default Component.extend({
  layout,
  currentPage: alias('content.page'),
  totalPages: alias('content.totalPages'),

  hasPages: gt('totalPages', 1),

  watchInvalidPage: observer("content", function() {
    const c = this.get('content');
    if (c && c.on && typeof this.invalidPageAction === "function") {
      c.on('invalidPage', (e) => {
        this.invalidPageAction(e);
      });
    }
  }),

  truncatePages: true,
  numPagesToShow: 10,

  validate: function() {
    if (Util.isBlank(this.get('currentPage'))) {
      Validate.internalError("no currentPage for page-numbers");
    }
    if (Util.isBlank(this.get('totalPages'))) {
      Validate.internalError('no totalPages for page-numbers');
    }
  },

  pageItemsObj: computed(function() {
    return PageItems.create({
      parent: this,
      currentPageBinding: "parent.currentPage",
      totalPagesBinding: "parent.totalPages",
      truncatePagesBinding: "parent.truncatePages",
      numPagesToShowBinding: "parent.numPagesToShow",
      showFLBinding: "parent.showFL"
    });
  }),

  //pageItemsBinding: "pageItemsObj.pageItems",

  pageItems: computed("pageItemsObj.pageItems","pageItemsObj", function() {
    this.validate();
    return this.get("pageItemsObj.pageItems");
  }),

  canStepForward: computed("currentPage", "totalPages", function() {
    const page = Number(this.get("currentPage"));
    const totalPages = Number(this.get("totalPages"));
    return page < totalPages;
  }),

  canStepBackward: computed("currentPage", function() {
    const page = Number(this.get("currentPage"));
    return page > 1;
  }),

  actions: {
    pageClicked: function(number) {
      Util.log("PageNumbers#pageClicked number " + number);
      if (!Number.isInteger(number) || number < 1 || number > this.get('totalPages')) { return; }
      this.set("currentPage", number);
      if (typeof this.action === 'function') { this.action(number); }
    },
    incrementPage: function(num) {
      const currentPage = Number(this.get("currentPage")),
           totalPages = Number(this.get("totalPages"));

      if (currentPage + num < 1 || currentPage + num > totalPages) { return; }
      this.send('pageClicked', currentPage + num);
    }
  }
});
