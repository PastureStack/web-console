'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {resolve}=require('./resolve-compiled-template-owner.cjs');
const root=path.resolve(__dirname,'..');
const owners=[{target:'vendor/ember-cli-pagination',location:'node_modules/ember-cli-pagination'},
  {target:'vendor/lacsso',location:'node_modules/lacsso'}];
const fixture=path.join(__dirname,'fixtures/browser-ownership/lacsso-page-numbers.js');
test('actual published compiler output resolves the overriding addon without guessing',()=>{
  const result=resolve(root,'templates/components/page-numbers.js',owners,fixture);
  assert.equal(result?.owner.location,'node_modules/lacsso');
  assert.match(result.compiledBlockSha256,/^[a-f0-9]{64}$/);
});
test('a different or missing compiled block cannot select an owner',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'pst-template-owner-'));
  try {
    const file=path.join(directory,'changed.js');
    for(const body of ['var block="different";', 'var ordinary="no template";']) {
      fs.writeFileSync(file,body);
      assert.equal(resolve(root,'templates/components/page-numbers.js',owners,file),null);
    }
    assert.equal(resolve(root,'components/arbitrary.js',owners,fixture),null);
  }finally{
    assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));
    fs.rmSync(directory,{recursive:true});
  }
});
