import { next } from '@ember/runloop';
import { htmlSafe } from '@ember/template';
import { guidFor } from '@ember/object/internals';
import { service } from '@ember/service';
import Component from '@ember/component';
import * as d3 from 'd3';
import {
  formatPercent, formatMib, formatKbps
}
from 'ui/utils/util';

const formatters = {
  value: (value) => {
    return value;
  },
  percent: formatPercent,
  mib: formatMib,
  kbps: formatKbps
};

export default Component.extend({
  attributeBindings: ['cssSize:style', 'tooltip'],
  tagName       : 'span',
  classNames    : ['spark-line'],

  intl          : service(),
  data          : null,
  width         : null,
  height        : 20,
  min           : 0,
  max           : null,
  interpolation : 'step-after',
  formatter     : 'value',
  prefix        : '',
  type          : null,

  svg           : null,
  line          : null,
  dot           : null,
  x             : null,
  y             : null,
  tooltipModel: null,

  init() {
    this._super();
    this.set('gradientId', `${this.get('type') || 'metric'}-gradient-${guidFor(this)}`);
  },

  didInsertElement() {
    this._super();
    this.createIfReady();
  },

  hasData: function() {
    this.createIfReady();
  }.observes('data.length'),

  createIfReady() {
    if ( this.get('data.length') > 0 && !this.get('svg') && this.get('element') ) {
      this.create();
    }
  },

  cssSize: function() {
    return new htmlSafe('width: ' + this.get('width') + 'px; height: ' + this.get('height') + 'px');
  }.property('width', 'height'),

  lastValue: function() {
    var data = this.get('data');
    if (data && data.get('length')) {
      return data.objectAt(data.get('length') - 1);
    }
  }.property('data.[]'),

  tooltip: function() {
    let prefix     = this.get('prefix');
    let prefixI18n = null;
    let out        = null;

    if (prefix) {
      prefixI18n = this.get('intl').findTranslationByKey(prefix);
      out = `${this.get('intl').formatMessage(prefixI18n)} ${formatters[this.get('formatter')](this.get('lastValue'))}`;
    } else {
      out = ` ${formatters[this.get('formatter')](this.get('lastValue'))}`;
    }

    next(() => {
      if ( !this.isDestroying && !this.isDestroyed ) {
        this.set('tooltipModel', out);
      }
    });
  }.property('prefix', 'lastValue', 'formatter'),

  create() {
    var svg = d3.select(this.$()[0])
      .append('svg:svg')
      .attr('viewBox', `0 0 ${this.get('width')} ${this.get('height')}`)
      .attr('preserveAspectRatio', 'none')
      .attr('width', '100%')
      .attr('height', '100%');

    var gradient = svg.append('svg:defs')
      .append("svg:linearGradient")
      .attr('id', this.get('gradientId'))
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
      .attr('spreadMethod', 'pad');

    gradient.append('svg:stop')
      .attr('offset', '0%')
      .attr('stop-color', this.typePath())
      .attr('stop-opacity', '0.28');

    gradient.append('svg:stop')
      .attr('offset', '100%')
      .attr('stop-color', this.typePath())
      .attr('stop-opacity', '0.03');

    this.set('svg', svg);
    this.set('x', d3.scaleLinear());
    this.set('y', d3.scaleLinear());

    var line = d3.area()
      .x((d, i) => {
        return this.get('x')(i);
      })
      .y0(this.get('height'))
      .y1((d) => {
        return this.get('y')(d);
      });

    this.set('line', line);

    this.updateLine();

    svg.append('path').attr('class', 'spark-area');
    svg.append('path').attr('class', `spark-path ${this.get('type')}-path`);
    svg.append('circle').attr('fill', this.typePath()).attr('r', 2);

    this.update();
  },

  typePath: function() {
    var out;

    switch (this.get('type')) {
      case 'cpu':
        out = '#2ecc71'; //$green
        break;
      case 'memory':
        out = '#00558b'; //$blueDark
        break;
      case 'network':
        out = '#d35401'; //$orangeDark
        break;
      case 'storage':
        out = '#3a6f81'; //$teal
        break;
      default:
        break;
    }

    return out;
  },

  updateLine: function() {
    var line = this.get('line');
    var interp = this.get('interpolation');

    if (line) {
      line.curve(interp === 'step-after' ? d3.curveStepAfter : d3.curveLinear);
    }

  }.observes('interpolation'),

  update: function() {
    var svg = this.get('svg');
    var data = (this.get('data') || []).slice();
    var x = this.get('x');
    var y = this.get('y');
    var line = this.get('line');
    var width = this.get('width');
    var height = this.get('height');

    if (svg && data && x && y && line) {
      // A single reading is a point, never an invented history of zeroes.
      x.domain([0, Math.max(1, data.length - 1)]);
      x.range([2, width - 2]);

      var min = this.get('min') === null ? d3.min(data) : this.get('min');
      var max = Math.max(this.get('max') || 0, d3.max(data) || 0);
      // A collapsed [0, 0] domain maps zero to the middle of the chart.
      y.domain([min, max > min ? max : min + 1]).range([height - 2, 2]);
      line.y0(height - 2);
      svg.select('.spark-area')
        .style('fill', `url(${window.location.pathname}#${this.get('gradientId')})`)
        .attr('d', data.length > 1 ? line(data) : null);
      svg.select('.spark-path').attr('fill', 'none')
        .attr('d', data.length > 1 ? line.lineY1()(data) : null);
      svg.select('circle')
        .attr('visibility', data.length ? 'visible' : 'hidden')
        .attr('cx', width - 2)
        .attr('cy', data.length ? y(data[data.length - 1]) : null);
    }
  }.observes('data', 'data.[]', 'max', 'min'),
});
