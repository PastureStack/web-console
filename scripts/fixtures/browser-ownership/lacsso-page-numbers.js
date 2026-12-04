define("ui/templates/components/page-numbers", ["exports", "@ember/template-factory"], function (_exports, _templateFactory) {
  "use strict";

  Object.defineProperty(_exports, "__esModule", {
    value: true
  });
  _exports.default = void 0;
  0; //eaimeta@70e063a35619d71f0,"@ember/template-factory"eaimeta@70e063a35619d71f
  var _default = _exports.default = (0, _templateFactory.createTemplateFactory)(
  /*
    <div class="lacsso pagination-container">
    <div class="lacsso btn-group btn-group-sm">
      <a class="lacsso arrow prev enabled-arrow btn bg-default" disabled={{unless (gte this.content.page 2) 'disabled'}} {{action "pageClicked" 1}}><span class="icon icon-chevron-beginning"></span></a>
      <a class="lacsso arrow prev enabled-arrow btn bg-default" disabled={{unless this.canStepBackward 'disabled'}} {{action "incrementPage" -1}}><span class="icon icon-chevron-left"></span></a>
      <div class="overview-text lacsso btn bg-default" style="border: 0;">{{if this.content.totalPages this.content.page 0}} / {{this.content.totalPages}}</div>
      <a class="lacsso arrow next enabled-arrow btn bg-default" disabled={{unless this.canStepForward 'disabled'}} {{action "incrementPage" 1}}><span class="icon icon-chevron-right"></span></a>
      <a class="lacsso arrow prev enabled-arrow btn bg-default" disabled={{if (gte this.content.page this.content.totalPages) 'disabled'}} {{action "pageClicked" this.content.totalPages}}><span class="icon icon-chevron-end"></span></a>
    </div>
  </div>
  
  */
  {
    "id": null,
    "block": "[[[10,0],[14,0,\"lacsso pagination-container\"],[12],[1,\"\\n  \"],[10,0],[14,0,\"lacsso btn-group btn-group-sm\"],[12],[1,\"\\n    \"],[11,3],[24,0,\"lacsso arrow prev enabled-arrow btn bg-default\"],[16,\"disabled\",[52,[51,[28,[37,3],[[30,0,[\"content\",\"page\"]],2],null]],\"disabled\"]],[4,[38,4],[[30,0],\"pageClicked\",1],null],[12],[10,1],[14,0,\"icon icon-chevron-beginning\"],[12],[13],[13],[1,\"\\n    \"],[11,3],[24,0,\"lacsso arrow prev enabled-arrow btn bg-default\"],[16,\"disabled\",[52,[51,[30,0,[\"canStepBackward\"]]],\"disabled\"]],[4,[38,4],[[30,0],\"incrementPage\",-1],null],[12],[10,1],[14,0,\"icon icon-chevron-left\"],[12],[13],[13],[1,\"\\n    \"],[10,0],[14,0,\"overview-text lacsso btn bg-default\"],[14,5,\"border: 0;\"],[12],[1,[52,[30,0,[\"content\",\"totalPages\"]],[30,0,[\"content\",\"page\"]],0]],[1,\" / \"],[1,[30,0,[\"content\",\"totalPages\"]]],[13],[1,\"\\n    \"],[11,3],[24,0,\"lacsso arrow next enabled-arrow btn bg-default\"],[16,\"disabled\",[52,[51,[30,0,[\"canStepForward\"]]],\"disabled\"]],[4,[38,4],[[30,0],\"incrementPage\",1],null],[12],[10,1],[14,0,\"icon icon-chevron-right\"],[12],[13],[13],[1,\"\\n    \"],[11,3],[24,0,\"lacsso arrow prev enabled-arrow btn bg-default\"],[16,\"disabled\",[52,[28,[37,3],[[30,0,[\"content\",\"page\"]],[30,0,[\"content\",\"totalPages\"]]],null],\"disabled\"]],[4,[38,4],[[30,0],\"pageClicked\",[30,0,[\"content\",\"totalPages\"]]],null],[12],[10,1],[14,0,\"icon icon-chevron-end\"],[12],[13],[13],[1,\"\\n  \"],[13],[1,\"\\n\"],[13],[1,\"\\n\"]],[],[\"div\",\"a\",\"unless\",\"gte\",\"action\",\"span\",\"if\"]]",
    "moduleName": "ui/templates/components/page-numbers.hbs",
    "isStrictMode": false
  });
});