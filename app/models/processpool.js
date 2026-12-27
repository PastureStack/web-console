import Resource from 'ember-api-store/models/resource';

export default Resource.extend({
  displayName: function() {
    let name = this.get('name') || '';
    return name.replace('Executor','').replace('Service','').trim() || name;
  }.property('name'),
});
