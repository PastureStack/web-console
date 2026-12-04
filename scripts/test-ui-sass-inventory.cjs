'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const sass=require('sass');
const {trackedSass}=require('../lib/security-sass-inventory');
function fixture(run) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pst-sass-inventory-'));
  try {
    fs.mkdirSync(path.join(root,'app/styles'),{recursive:true});fs.mkdirSync(path.join(root,'tmp/merged'),{recursive:true});
    fs.writeFileSync(path.join(root,'package-lock.json'),'{}');
    fs.writeFileSync(path.join(root,'app/styles/_partial.scss'),'$color: #123456;');
    fs.writeFileSync(path.join(root,'app/styles/app-light.scss'),'@use "partial"; .test { color: partial.$color; }');
    for(const name of ['_partial.scss','app-light.scss'])fs.copyFileSync(path.join(root,'app/styles',name),path.join(root,'tmp/merged',name));
    return Promise.resolve(run(root)).finally(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));fs.rmSync(root,{recursive:true});});
  }catch(error){fs.rmSync(root,{recursive:true});throw error;}
}
test('real Dart Sass traces actual imports through a merged compiler input without changing CSS',()=>fixture(async root=>{
  const file=path.join(root,'tmp/merged/app-light.scss');
  const normal=await sass.compileAsync(file),observed=await trackedSass(sass,root).compileAsync(file);
  assert.equal(observed.css,normal.css);
  const record=JSON.parse(fs.readFileSync(path.join(root,'build/security-browser/sass-dependencies.json')));
  assert.deepEqual(record.compilations[0].sources.map(x=>x.path),['app/styles/_partial.scss','app/styles/app-light.scss']);
  assert.ok(!JSON.stringify(record).includes(root));
}));
test('ambiguous identical source owners are refused',()=>fixture(async root=>{
  fs.mkdirSync(path.join(root,'vendor'));fs.copyFileSync(path.join(root,'app/styles/_partial.scss'),path.join(root,'vendor/_partial.scss'));
  await assert.rejects(trackedSass(sass,root).compileAsync(path.join(root,'tmp/merged/app-light.scss')),/one exact source owner/);
}));
test('legacy callback exceptions remain original and are never called twice',()=>fixture(root=>{
  const file=path.join(root,'app/styles/app-light.scss'),result={css:Buffer.from('css'),stats:{includedFiles:[file]}};
  const implementation={info:'fixture',render:(_,callback)=>callback(null,result)};
  let calls=0;const original=new Error('callback-original');
  assert.throws(()=>trackedSass(implementation,root).render({file},()=>{calls++;throw original;}),error=>error===original);
  assert.equal(calls,1);
}));
