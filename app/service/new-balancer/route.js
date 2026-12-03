import { hash } from 'rsvp';
import { service } from '@ember/service';
import Route from '@ember/routing/route';
import C from 'ui/utils/constants';
import RequireCreatePermission from 'ui/mixins/require-create-permission';
import { loadBalancerUpgradeImage } from 'ui/utils/load-balancer-image-upgrade';

export default Route.extend(RequireCreatePermission, {
  settings: service(),

  requiredCreateType: 'loadBalancerService',
  requiredUpdateType: 'loadBalancerService',
  updateWhenQueryParam: 'upgrade',

  model: function(params/*, transition*/) {
    var store = this.get('store');

    var dependencies = {
      allHosts: store.findAll('hosts'),
      allCertificates: store.findAll('certificate'),
    };

    if ( params.serviceId )
    {
      dependencies['existingService'] = store.find('service', params.serviceId);
    }

    return hash(dependencies).then((hash) => {
      let service;
      if ( hash.existingService ) {
        if ( params.upgrade+'' === 'true' ) {
          service = hash.existingService.clone();

          if ( params.upgradeImage+'' === 'true' ) {
            let target = loadBalancerUpgradeImage(service.get('launchConfig.imageUuid'), this.get(`settings.${C.SETTING.BALANCER_IMAGE}`));
            if ( !target ) {
              let error = new Error('Automatic load balancer image changes require a newer stable version from the same repository. Use an explicit image edit for custom images or digest pins.');
              error.status = 409;
              error.code = 'Conflict';
              error.title = 'Load balancer image upgrade blocked';
              throw error;
            }
            service.set('launchConfig.imageUuid', target);
          }

          hash.existing = hash.existingService;
        } else {
          service = hash.existingService.cloneForNew();
        }

        delete hash.existingService;
        delete service.instanceIds;
      } else {
        service = store.createRecord({
          type: 'loadBalancerService',
          name: '',
          description: '',
          scale: 1,
          stackId: params.stackId,
          startOnCreate: true,
          launchConfig: store.createRecord({
            imageUuid: 'docker:' + this.get(`settings.${C.SETTING.BALANCER_IMAGE}`),
            type: 'launchConfig',
            restartPolicy: {name: 'always'},
          }),
          lbConfig: store.createRecord({
            type: 'lbConfig',
            config: '',
            certificateIds: [],
            stickinessPolicy: null,
            portRules: [
              store.createRecord({
                type: 'portRule',
                protocol: 'http',
                priority: 1,
                access: 'public',
              }),
            ],
          }),
        });
      }

      hash.service = service;
      return hash;
    });
  },

  resetController: function (controller, isExisting/*, transition*/) {
    if (isExisting)
    {
      controller.set('tab', 'ssl');
      controller.set('stickiness', 'none');
      controller.set('stackId', null);
      controller.set('serviceId', null);
      controller.set('upgrade', null);
      controller.set('upgradeImage', null);
    }
  },

  actions: {
    cancel: function() {
      this.goToPrevious();
    },
  }
});
