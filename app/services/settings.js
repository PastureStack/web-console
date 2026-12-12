import { alias } from '@ember/object/computed';
import { Promise, resolve } from 'rsvp';
import { isArray } from '@ember/array';
import Evented from '@ember/object/evented';
import Service, { service } from '@ember/service';
import C from 'ui/utils/constants';
import { minorVersion } from 'ui/utils/parse-version';
import { displayOrchestrationName } from 'ui/utils/orchestration-name';
import promiseToCallback from 'ui/utils/promise-to-callback';

export function normalizeName(str) {
  return str.replace(/\./g, C.SETTING.DOT_CHAR).toLowerCase();
}

export function denormalizeName(str) {
  return str.replace(new RegExp('['+C.SETTING.DOT_CHAR+']','g'),'.').toLowerCase();
}

export function resolveAppName(whiteLabel, defaultName, useDefaultBrand) {
  let value = (whiteLabel || '').trim();

  return !value || useDefaultBrand ? defaultName : value;
}

export default Service.extend(Evented, {
  access: service(),
  cookies: service(),
  projects: service(),
  intl: service(),
  userStore: service('user-store'),

  all: null,
  promiseCount: 0,

  init() {
    this._super();
    this.set('all', this.get('userStore').all('activesetting'));
  },

  unknownProperty(key) {
    var obj = this.findByName(key);
    if ( obj )
    {
      var val = obj.get('value');
      if ( val === 'false' )
      {
        return false;
      }
      else if ( val === 'true' )
      {
        return true;
      }
      else
      {
        return val;
      }
    }

    return null;
  },

  setUnknownProperty(key, value) {
    var obj = this.findByName(key);

    if ( value === undefined )
    {
      // Delete by set to undefined is not needed for settings
      throw new Error('Deleting settings is not supported');
    }

    if ( !obj )
    {
      obj = this.get('userStore').createRecord({
        type: 'setting',
        name: denormalizeName(key),
      });
    }

    this.incrementProperty('promiseCount');

    obj.set('value', value+''); // Values are all strings in settings.
    obj.save().then(() => {
      this.notifyPropertyChange(normalizeName(key));
    }).catch((err) => {
      console.log('Error saving setting:', err);
    }).finally(() => {
      this.decrementProperty('promiseCount');
    });

    return value;
  },

  promiseCountObserver: function() {

    if (this.get('promiseCount') <= 0) {
      this.trigger('settingsPromisesResolved');
    }
  }.observes('promiseCount'),

  findByName(name) {
    return this.get('asMap')[normalizeName(name)];
  },

  loadAll() {
    return this.get('userStore').find('setting');
  },

  refreshPublic() {
    // Initial loading and subscription reconnects share one request. Public
    // settings must be re-read after a Server update, never widened to all.
    let access = this.get('access');
    let generation = access.captureGeneration();
    if ( this._publicRefresh ) {
      if ( this._publicRefreshGeneration === generation ) {
        return this._publicRefresh;
      }
      // A new login must not inherit a request made with the previous token.
      // Finish the old read first so it cannot later overwrite the fresh one.
      return this._publicRefresh.then(() => this.refreshPublic(), () => this.refreshPublic());
    }

    let pending = resolve().then(() => {
      if ( generation !== access.captureGeneration() ) { return []; }
      return this.get('userStore').find('setting', null, {
        url: 'setting', forceReload: true, filter: {all: 'false'},
      }).then((settings) => {
        if ( generation !== access.captureGeneration() ) { return []; }
        // Classic computed consumers observe the dynamic normalized key, not
        // the underlying ActiveSetting value. A read must notify it just as a
        // successful settings save does; refreshing the store alone is stale.
        settings.forEach((setting) => {
          let name = setting && typeof setting.get === 'function' ? setting.get('name') : setting && setting.name;
          if ( typeof name === 'string' ) { this.notifyPropertyChange(normalizeName(name)); }
        });
        return settings;
      });
    }).finally(() => {
      if ( this._publicRefresh === pending ) {
        this._publicRefresh = null;
      }
    });
    this._publicRefresh = pending;
    this._publicRefreshGeneration = generation;
    return pending;
  },

  load(names) {
    if ( !isArray(names) ) {
      names = [names];
    }

    var userStore = this.get('userStore');

    var promise = new Promise((resolve, reject) => {
      async.eachLimit(names, 3, function(name, cb) {
        return promiseToCallback(
          () => userStore.find('setting', denormalizeName(name)),
          cb
        );
      }, function(err) {
        if ( err ) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    return promise;
  },

  asMap: function() {
    var out = {};
    (this.get('all')||[]).forEach((setting) => {
      var name = normalizeName(setting.get('name'));
      out[name] = setting;
    });

    return out;
  }.property('all.@each.{name,value}'),

  uiVersion: function() {
    return 'v' + this.get('app.version');
  }.property('app.version'),

  issueUrl: function() {
    var str = '*Describe your issue here*\n\n\n---\n| Useful | Info |\n| :-- | :-- |\n' +
      `|Versions|PastureStack \`${this.get('rancherVersion')||'-'}\` ` +
        `Orchestration Engine: \`${this.get('cattleVersion')||'-'}\` ` +
        `Web Console: \`${this.get('uiVersion')||'--'}\` |\n`;

      if ( this.get('access.enabled') )
      {
        str += `|Access|\`${this.get('access.provider').replace(/config/,'')}\` ${this.get('access.admin') ? '\`admin\`' : ''}|\n`;
      }
      else
      {
        str += '|Access|`Disabled`|\n';
      }

      str += `|Orchestration|\`${displayOrchestrationName(this.get('projects.current.orchestration'))}\`|\n`;
      str += `|Route|\`${this.get('app.currentRouteName')}\`|\n`;

    var url = C.EXT_REFERENCES.GITHUB + '/issues/new?body=' + encodeURIComponent(str);
    return url;
  }.property('app.currentRouteName','access.{provider,admin}','cattleVersion','rancherVersion','uiVersion','projects.current.orchestration'),

  rancherImage: alias(`asMap.${C.SETTING.IMAGE_RANCHER}.value`),
  rancherVersion: alias(`asMap.${C.SETTING.VERSION_RANCHER}.value`),
  composeVersion: alias(`asMap.${C.SETTING.VERSION_COMPOSE}.value`),
  cattleVersion: alias(`asMap.${C.SETTING.VERSION_CATTLE}.value`),
  cliVersion: alias(`asMap.${C.SETTING.VERSION_CLI}.value`),
  dockerMachineVersion: alias(`asMap.${C.SETTING.VERSION_MACHINE}.value`),
  goMachineVersion: alias(`asMap.${C.SETTING.VERSION_GMS}.value`),

  _plValue: function() {
    return this.get(`cookies.${C.COOKIE.PL}`) || '';
  }.property(`cookies.${C.COOKIE.PL}`),

  isRancher: function() {
    let value = this.get('_plValue').toLowerCase();
    return !value || value === C.COOKIE.PL_RANCHER_VALUE.toLowerCase() || value === 'rancher' || value === 'pasturestack';
  }.property('_plValue'),

  isOSS: function() {
    return ['ghcr.io/pasturestack/server','pasturestack/server','rancher/server'].includes(this.get('rancherImage'));
  }.property('rancherImage'),

  appName: function() {
    return resolveAppName(this.get('_plValue'), this.get('app.appName'), this.get('isRancher'));
  }.property('isRancher','_plValue'),

  minDockerVersion: alias(`asMap.${C.SETTING.MIN_DOCKER}.value`),

  minorVersion: function() {
    let version = this.get('rancherVersion');
    if ( !version )
    {
      return null;
    }

    return minorVersion(version);
  }.property('rancherVersion'),

  docsBase: function() {
    return C.EXT_REFERENCES.DOCS;
  }.property()
});
