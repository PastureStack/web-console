'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const modern=require(path.join(root,'node_modules/glob/dist/commonjs/index.js'));
const source=fs.readFileSync(path.join(root,'lib/glob-callback-default-entry.cjs.template'),'utf8');
const exported={exports:{}};
vm.runInNewContext(source,{module:exported,require(name){assert.equal(name,'./dist/commonjs/index.js');return modern;}},{filename:'official-glob-compat-entry.cjs'});
const glob=exported.exports;

test('official Glob compatibility retains actual sync, callback and brace detection build contracts',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'glob-consumer-'));
 try{
  for(const file of ['z.json','a.json','b.yaml'])fs.writeFileSync(path.join(dir,file),'fixture');
  assert.deepEqual(Array.from(glob.sync('*.json',{cwd:dir})),['a.json','z.json']);
  assert.deepEqual(Array.from(glob.sync('*.json',{cwd:dir,sync:true,nosort:true})).sort(),['a.json','z.json']);
  assert.equal(glob.hasMagic('{a,z}.json'),true,'old rimraf must not treat brace patterns as literal paths');
  assert.equal(glob.hasMagic('a.json'),false);
  let calls=0;
  await glob('*.json',{cwd:dir},(error,files)=>{calls++;assert.ifError(error);assert.deepEqual(Array.from(files).sort(),['a.json','z.json']);});
  assert.equal(calls,1);
  assert.equal(glob.globSync,modern.globSync,'named modern API is unchanged');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('callback errors are consumed once while callback throws keep the original rejection',async()=>{
 let calls=0;
 await glob({},(error)=>{calls++;assert.ok(error instanceof Error||error?.message);});
 assert.equal(calls,1,'sync core validation is adopted before callback delivery');
 const failure=new Error('callback failed');
 await assert.rejects(glob([],()=>{calls++;throw failure;}),error=>error===failure);
 assert.equal(calls,2,'a callback exception cannot invoke the callback twice');
});

test('absolute ignore keeps excluding a file when its root includes braces',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'glob-{a,b}-'));
 try{
  fs.writeFileSync(path.join(dir,'skip.log'),'private-fixture');fs.writeFileSync(path.join(dir,'keep.log'),'public-fixture');
  const files=glob.sync('/*',{cwd:dir,root:dir,ignore:['/skip.log'],nodir:true});
  assert.deepEqual(Array.from(files).map(f=>path.basename(f)),['keep.log']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
