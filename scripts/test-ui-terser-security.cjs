'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {minify}=require('terser');
test('input source content is not copied when includeSources is false',async()=>{
  assert.equal(require('terser/package.json').version,'5.51.3');
  const marker='private-source-regression-marker';
  const content={version:3,file:'input.js',sources:['original.js'],sourcesContent:['/* '+marker+' */\nanswer=42;'],names:[],mappings:'AAAA'};
  const result=await minify({'input.js':'answer=42;'}, {sourceMap:{content,includeSources:false}});
  const map=JSON.parse(result.map);
  assert.ok(!map.sourcesContent||map.sourcesContent.every(v=>v==null));
  assert.ok(!result.map.includes(marker));
  const context={};vm.runInNewContext(result.code,context);assert.equal(context.answer,42);
});
test('explicit source inclusion and ordinary minification remain supported',async()=>{
  const result=await minify({'source.js':'answer=6*7;'}, {sourceMap:{includeSources:true}});
  assert.deepEqual(JSON.parse(result.map).sourcesContent,['answer=6*7;']);
  const context={};vm.runInNewContext(result.code,context);assert.equal(context.answer,42);
});
