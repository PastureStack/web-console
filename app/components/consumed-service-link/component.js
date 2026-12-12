import Component from '@ember/component';

// Both service detail and stack preview pass classic named arguments.
// Register the pod explicitly so the resolver treats it as a component.
export default Component.extend({
  tagName: '',
  link: null,
  stackId: null,
});
