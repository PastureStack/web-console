'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {fileURLToPath}=require('node:url');
const assert=require('node:assert/strict');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const textHash=file=>hash(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'));

function trackedSass(implementation,root) {
  root=path.resolve(root); const records=new Map(); let candidates;
  function sourceFile(file) {
    const actual=fs.realpathSync(file),relative=path.relative(root,actual).replace(/\\/g,'/');
    if(/^(app|vendor|node_modules)\//.test(relative) && !relative.split('/').includes('..')) return relative;
    if(!candidates) {
      candidates=new Map();
      function walk(directory) {
        if(!fs.existsSync(directory))return;
        for(const item of fs.readdirSync(directory,{withFileTypes:true})) {
          if(item.name==='.git'||item.name==='.cache')continue;
          const full=path.join(directory,item.name);
          if(item.isSymbolicLink())continue;
          if(item.isDirectory())walk(full);
          else if(item.isFile() && /\.(scss|sass|css)$/.test(item.name)) {
            if(!candidates.has(item.name))candidates.set(item.name,[]);
            candidates.get(item.name).push(full);
          }
        }
      }
      for(const name of ['app/styles','vendor','node_modules'])walk(path.join(root,name));
    }
    const expected=textHash(actual);
    const matches=(candidates.get(path.basename(actual))||[]).filter(file=>textHash(file)===expected);
    assert.equal(matches.length,1,'Sass compiler input must have one exact source owner: '+path.basename(actual));
    return path.relative(root,matches[0]).replace(/\\/g,'/');
  }
  function record(result,entry) {
    const inputs=result.loadedUrls ? result.loadedUrls.map(url=>fileURLToPath(url)) : result.stats?.includedFiles;
    assert.ok(Array.isArray(inputs)&&inputs.length,'Actual Sass compiler dependency trace is required');
    const files=new Map();
    for(const file of inputs) {
      const source=sourceFile(file),sha256=textHash(file);
      assert.ok(!files.has(source)||files.get(source)===sha256,'Conflicting Sass source identity');
      files.set(source,sha256);
    }
    const name=path.basename(entry);
    assert.match(name,/^[a-zA-Z0-9_.-]+\.(scss|sass)$/,'Named Sass entrypoint required');
    const row={entry:name,cssSha256:hash(result.css),sources:[...files].sort(([a],[b])=>a.localeCompare(b,'en')).map(([path,sha256])=>({path,sha256}))};
    assert.ok(!records.has(name)||JSON.stringify(records.get(name))===JSON.stringify(row),'Conflicting Sass compilation output');
    records.set(name,row);
    const directory=path.join(root,'build/security-browser');fs.mkdirSync(directory,{recursive:true});
    fs.writeFileSync(path.join(directory,'sass-dependencies.json'),JSON.stringify({schemaVersion:1,
      lockSha256:hash(fs.readFileSync(path.join(root,'package-lock.json'))),
      compiler:implementation.info,compilations:[...records.values()].sort((a,b)=>a.entry.localeCompare(b.entry,'en'))},null,2)+'\n');
  }
  return new Proxy(implementation,{get(target,key) {
    if(key==='compileAsync')return async(file,options)=>{const result=await target.compileAsync(file,options);record(result,file);return result;};
    if(key==='compile')return(file,options)=>{const result=target.compile(file,options);record(result,file);return result;};
    if(key==='render')return(options,callback)=>target.render(options,(error,result)=>{
      if(error)return callback(error);
      try{record(result,options.file);}catch(error){return callback(error);}
      return callback(null,result);
    });
    if(key==='renderSync')return options=>{const result=target.renderSync(options);record(result,options.file);return result;};
    return Reflect.get(target,key);
  }});
}
module.exports={trackedSass};
