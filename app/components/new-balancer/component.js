import EmberObject from '@ember/object';
import { once } from '@ember/runloop';
import { alias } from '@ember/object/computed';
import { service } from '@ember/service';
import Component from '@ember/component';
import NewOrEdit from 'ui/mixins/new-or-edit';
import C from 'ui/utils/constants';
import { resolve } from 'rsvp';
import { loadBalancerImageCandidate, sameImageReference } from 'ui/utils/image-reference';

function serialized(value) {
  return value && typeof value.serialize === 'function' ? value.serialize() : value;
}

function ordered(value) {
  if ( Array.isArray(value) ) {
    return value.map(ordered);
  }
  if ( value && typeof value === 'object' ) {
    let result = {};
    Object.keys(value).sort().forEach((key) => { result[key] = ordered(value[key]); });
    return result;
  }
  return value;
}

function comparableMetadata(key, value) {
  if ( key === 'description' && value == null ) {
    return null;
  }
  if ( key === 'lbConfig' && value ) {
    value = Object.assign({}, value);
    // The nullable custom-config string is materialized by the form. Its
    // absent and null representations both mean no custom configuration.
    if ( value.config == null ) {
      delete value.config;
    } else if ( typeof value.config === 'string' ) {
      // The shared form trims strings before saving. Leading/trailing config
      // whitespace alone is not an edit and must not produce an image-only PUT.
      value.config = value.config.trim();
      if ( !value.config ) {
        delete value.config;
      }
    }
    // Ember materializes the inherited optional resource name as null on a
    // nested policy. It has no effect when absent/null, and must not turn an
    // untouched image-only form into a metadata write.
    if ( value.stickinessPolicy && value.stickinessPolicy.name == null ) {
      value.stickinessPolicy = Object.assign({}, value.stickinessPolicy);
      delete value.stickinessPolicy.name;
    }
    ['defaultCertificateId', 'stickinessPolicy'].forEach((field) => {
      if ( value[field] == null ) { delete value[field]; }
    });
    if ( value.certificateIds == null ||
        (Array.isArray(value.certificateIds) && value.certificateIds.length === 0) ) {
      delete value.certificateIds;
    }
  }
  return JSON.stringify(ordered(value));
}

export default Component.extend(NewOrEdit, {
  intl                      : service(),
  settings                  : service(),

  service                   : null,
  editing                   : null,
  existing                  : null,
  allHosts                  : null,
  allCertificates           : null,
  upgradeImage              : null,

  isGlobal                  : null,
  isRequestedHost           : null,
  upgradeOptions            : null,
  hasUnsupportedPorts       : false,

  // Errors from components
  ruleErrors                : null,
  schedulingErrors          : null,
  scaleErrors               : null,

  primaryResource           : alias('service'),
  launchConfig              : alias('service.launchConfig'),

  init() {
    this._super(...arguments);
    this.labelsChanged();
    this.get('service').initPorts();
    this.updatePorts();
  },

  actions: {
    done() {
      this.sendAction('done');
    },

    cancel() {
      this.sendAction('cancel');
    },

    setScale(scale) {
      this.set('service.scale', scale);
    },

    setLabels(section,labels) {
      this.set(section+'Labels', labels);
    },

    setUpgrade(upgrade) {
      this.set('upgradeOptions', upgrade);
    },

    setGlobal(bool) {
      this.set('isGlobal', bool);
    },
  },

  headerLabel: function() {
    let k;
    if ( this.get('needsUpgrade') ) {
      k = 'newBalancer.header.upgrade';
    } else if ( this.get('existing') ) {
      k = 'newBalancer.header.edit';
    } else {
      k = 'newBalancer.header.add';
    }

    return this.get('intl').t(k);
  }.property('intl._locale','needsUpgrade','isService','isVm','service.secondaryLaunchConfigs.length'),

  // ----------------------------------
  // Ports
  // ----------------------------------
  updatePorts() {
    let rules = this.get('service.lbConfig.portRules')||[];
    let publish = [];
    let expose = [];

    // Set ports and publish on the launch config
    rules.forEach((rule) => {
      // The inner one eliminates null/undefined, then the outer one
      // converts integers to string (so they can be re-parsed later)
      let srcStr = ((rule.get('sourcePort')||'')+'').trim();
      let src = parseInt(srcStr,10);
      if ( !src || src < 1 || src > 65535 ) {
        return;
      }

      let entry = src+":"+src+"/"+rule.get('ipProtocol');
      if ( rule.get('access') === 'public' ) {
        // Source IP applies only to public rules
        let ip = rule.get('sourceIp');
        if ( ip ) {
          // IPv6
          if ( ip.indexOf(":") >= 0 && ip.substr(0,1) !== '[' ) {
            entry = '['+ip+']:' + entry;
          } else {
            entry = ip + ':' + entry;
          }
        }

        publish.push(entry);
      } else {
        expose.push(entry);
      }
    });

    this.get('service.launchConfig').setProperties({
      ports: publish.uniq(),
      expose: expose.uniq(),
    });
  },

  shouldUpdatePorts: function() {
    once(this,'updatePorts');
  }.observes('service.lbConfig.portRules.@each.{sourceIp,sourcePort,access,protocol}'),


  validateRules() {
    let intl = this.get('intl');
    let rules = this.get('service.lbConfig.portRules');
    let errors = [];
    let seen = {};
    // Some persisted same-environment selectors explicitly carry weight 1.
    // Only an unchanged LB configuration can take the native image-only path.
    let unchangedForImage = this.get('editing') && this.get('upgradeImage')+'' === 'true' &&
      this.get('existing.lbConfig') &&
      comparableMetadata('lbConfig', serialized(this.get('service.lbConfig'))) ===
      comparableMetadata('lbConfig', serialized(this.get('existing.lbConfig')));

    // Set ports and publish on the launch config
    // And also do a bunch of validation while we're here
    rules.forEach((rule) => {
      // The inner one eliminates null/undefined, then the outer one
      // converts integers to string (so they can be re-parsed later)
      let srcStr = ((rule.get('sourcePort')||'')+'').trim();
      let tgtStr = ((rule.get('targetPort')||'')+'').trim();
      let wgtStr = ((rule.get('weight')||'')+'').trim();

      if ( !srcStr ) {
        errors.push(intl.t('newBalancer.error.noSourcePort'));
        return;
      }

      let src = parseInt(srcStr,10);
      if ( !src || src < 1 || src > 65535 ) {
        errors.push(intl.t('newBalancer.error.invalidSourcePort', {num: srcStr}));
      } else if ( !tgtStr ) {
        tgtStr = srcStr;
      }

      let tgt = parseInt(tgtStr,10);
      if ( !tgt || tgt < 1 || tgt > 65535 ) {
        errors.push(intl.t('newBalancer.error.invalidTargetPort', {num: tgtStr}));
        return;
      }

      if ( rule.isSelector ) {
        if (wgtStr || rule.region || rule.environment) {
          let wgt = parseInt(wgtStr,10);
          if ( isNaN(wgt) || wgt < 0 ) {
            errors.push(intl.t('newBalancer.error.invalidWeight', {num: wgt}));
            return;
          }

          if ( !rule.environment && !(unchangedForImage && !rule.region && wgtStr === '1') ) {
            errors.push(intl.t('newBalancer.error.missingEnvironment'));
            return;
          }

          rule.setProperties({
            weight: wgt,
          });

          if(!rule.region) {
            delete rule['region'];
          }
        } else {
          delete rule['weight'];
          delete rule['region'];
          delete rule['environment'];
        }
      }

      let sourceIp = rule.get('sourceIp');
      let key;
      if ( sourceIp ) {
        key = '['+sourceIp+']:' + src;
      } else {
        key = '[0.0.0.0]:' + src;
      }

      let access = rule.get('access');
      let id = access + '-' + rule.get('protocol') + '-' + src;

      if ( seen[key] ) {
        if ( seen[key] !== id ) {
          errors.push(intl.t('newBalancer.error.mixedPort', {num: src}));
        }
      } else {
        seen[key] = id;
      }

      if ( !rule.get('serviceId') && !rule.get('selector') ) {
        errors.push(intl.t('newBalancer.error.noTarget'));
      }

      // Make ports always numeric
      rule.setProperties({
        sourcePort: src,
        targetPort: tgt,
      });
    });

    this.set('ruleErrors', errors);
  },

  needsUpgrade: function() {
    function arrayToStr(map) {
      map = map || {};
      let out = [];
      let keys = Object.keys(map);
      keys.sort();
      keys.forEach((key) => {
        out.push(key + '=' + map[key]);
      });

      return JSON.stringify(out);
    }

    function removeKeys(map,keys) {
      map = map || {};
      keys.forEach((key) => {
        delete map[key];
      });

      return map;
    }

    if ( !this.get('editing') )
    {
      return false;
    }

    if ( this.get('upgradeImage')+'' === 'true' ) {
      return true;
    }

    // Label arrays are updated one at a time and make this flap,
    // so ignore them until they're all set
    if ( !this.get('labelsReady') ) {
      return false;
    }

    let old = removeKeys(this.get('existing.launchConfig.labels'),C.LABELS_TO_IGNORE);
    let neu = removeKeys(this.get('service.launchConfig.labels'),C.LABELS_TO_IGNORE);
    return arrayToStr(old) !== arrayToStr(neu);
  }.property(
    'editing',
    'upgradeImage',
    'service.launchConfig.labels'
  ),

  upgradeInfo: function() {
    let from = (this.get('existing.launchConfig.imageUuid')||'').replace(/^docker:/,'');
    let to = (this.get('service.launchConfig.imageUuid')||'').replace(/^docker:/,'');

    if ( this.get('upgradeImage')+'' === 'true' ) {
      return EmberObject.create({
        from: from,
        to: to,
      });
    }
  }.property('existing.launchConfig.imageUuid','service.launchConfig.imageUuid'),

  // ----------------------------------
  // Labels
  // ----------------------------------
  userLabels: null,
  scaleLabels: null,
  schedulingLabels: null,
  labelsReady: false,

  labelsChanged: function() {
    once(this,'mergeLabels');
  }.observes(
    'userLabels.@each.{key,value}',
    'scaleLabels.@each.{key,value}',
    'schedulingLabels.@each.{key,value}'
  ),

  mergeLabels() {
    let user = this.get('userLabels');
    let scale = this.get('scaleLabels');
    let scheduling = this.get('schedulingLabels');

    // Child editors initialize at different times and read the same launch
    // config. An incomplete merge can erase labels before the later editors
    // have read them. Empty arrays are ready and still allow explicit removal.
    let ready = !!(user && scale && scheduling);
    this.set('labelsReady', ready);
    if ( !ready ) {
      return;
    }
    var out = {};

    // Shared label editors hide keys owned by other feature controls. This LB
    // form owns global scale and affinity, but has no DNS/pull-image/etc.
    // controls. Preserve those unrepresented values instead of deleting them.
    let current = this.get('launchConfig.labels') || {};
    C.SYSTEM_LABELS_WITH_CONTROL.forEach((key) => {
      if ( key !== C.LABEL.SCHED_GLOBAL && Object.prototype.hasOwnProperty.call(current, key) ) {
        out[key] = current[key];
      }
    });

    (this.get('userLabels')||[]).forEach((row) => { out[row.key] = row.value; });
    (this.get('scaleLabels')||[]).forEach((row) => { out[row.key] = row.value; });
    (this.get('schedulingLabels')||[]).forEach((row) => { out[row.key] = row.value; });

    var config = this.get('launchConfig');
    if ( config )
    {
      this.set('launchConfig.labels', out);
    }
  },

  editLabel: function() {
    return (this.get('needsUpgrade') ? 'action.upgrade' : 'action.edit');
  }.property('needsUpgrade'),

  // ----------------------------------
  // Save
  // ----------------------------------
  willSave() {
    this.validateRules();
    return this._super();
  },

  validate: function() {
    let intl = this.get('intl');

    var errors = [];
    // Errors from components
    errors.pushObjects(this.get('ruleErrors')||[]);
    errors.pushObjects(this.get('schedulingErrors')||[]);
    errors.pushObjects(this.get('scaleErrors')||[]);

    if (!this.get('service.launchConfig.ports.length') && !this.get('service.launchConfig.expose.length') )
    {
      errors.push(intl.t('newBalancer.error.noRules'/*just right*/));
    }

    if ( this.get('service.lbConfig.needsCertificate') && !this.get('service.lbConfig.defaultCertificateId')) {
      errors.push(intl.t('newBalancer.error.needsCertificate'));
    } else if ( !this.get('service.lbConfig.needsCertificate') &&
        (!this.get('existing') || this.get('existing.lbConfig.needsCertificate')) ) {
      // Clear TLS selections when creating without TLS or removing TLS rules,
      // never as a side effect of opening an existing non-TLS image update.
      this.set('service.lbConfig.defaultCertificateId', null);
      this.set('service.lbConfig.certificateIds', []);
    }

    if ( errors.length )
    {
      this.set('errors',errors.uniq());
      return false;
    }

    // Generic validation
    this._super();
    errors = this.get('errors')||[];

    errors.pushObjects(this.get('service').validationErrors());

    if ( errors.length )
    {
      this.set('errors',errors.uniq());
      return false;
    }

    return true;
  },

  doSave() {
    if ( this.get('editing') && this.get('needsUpgrade') )
    {
      let service = this.get('service');
      let existing = this.get('existing');
      let fields = {};
      ['name', 'description', 'scale', 'lbConfig'].forEach((key) => {
        let value = serialized(service.get(key));
        let previous = serialized(existing.get(key));
        if ( comparableMetadata(key, value) !== comparableMetadata(key, previous) ) {
          fields[key] = value;
        }
      });

      let strategy = {
        batchSize: this.get('upgradeOptions.batchSize'),
        intervalMillis: this.get('upgradeOptions.intervalMillis'),
        startFirst: this.get('upgradeOptions.startFirst'),
        launchConfig: serialized(service.get('launchConfig')),
        secondaryLaunchConfigs: (service.get('secondaryLaunchConfigs') || []).map(serialized),
      };

      let verifyImageTarget = () => {
        if ( this.get('upgradeImage')+'' !== 'true' ) { return resolve(); }
        // An open form is not ownership of the still-current service revision.
        // Check the captured outbound payload, never replace it with a default.
        return resolve().then(() => existing.reload()).then(() => {
          let recommended = this.get(`settings.${C.SETTING.BALANCER_UPGRADE_IMAGE}`) ||
            this.get(`settings.${C.SETTING.BALANCER_IMAGE}`);
          let candidate = loadBalancerImageCandidate(existing.get('launchConfig.imageUuid'),
            recommended, existing.get('actionLinks.upgrade'));
          if ( !candidate || sameImageReference(strategy.launchConfig.imageUuid, candidate.to) !== true ) {
            throw new Error(this.get('intl').t('servicePage.newBalancer.upgradeImageUnavailable'));
          }
        });
      };

      // The native upgrade captures previous launch configs from persistence.
      // Saving the full edited clone first destroys that rollback source and
      // can also resend stale publicEndpoints. Only separately editable service
      // metadata uses PUT: ServiceUpgrade does not accept those fields.
      return verifyImageTarget().then(() => {
        if ( Object.keys(fields).length ) {
          return service.save({data: fields});
        }
      }).then(() => service.waitForAction('upgrade')).then(verifyImageTarget).then(() => {
        return service.doAction('upgrade', {inServiceStrategy: strategy});
      }).then(() => service);
    }
    else if ( this.get('editing') )
    {
      return this._super.apply(this,arguments).then(() => undefined);
    }
    else
    {
      return this._super.apply(this,arguments);
    }
  },

  doneSaving(savedService) {
    this.sendAction('done', savedService || this.get('service'));
    return savedService;
  },
});
