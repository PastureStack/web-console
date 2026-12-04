'use strict';
// Compare compiler data, never execute emitted browser JavaScript.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const hash=raw=>crypto.createHash('sha256').update(raw).digest('hex');
function resolve(root,appPath,owners,emittedFile) {
  if(!emittedFile||!/^templates\/.*\.js$/.test(appPath)||!fs.existsSync(emittedFile))return null;
  const bytes=fs.readFileSync(emittedFile);
  if(bytes.length>2*1024*1024)throw Error('Bounded emitted template required');
  const matches=[...bytes.toString('utf8').matchAll(/(?:"block"|\bblock)\s*:\s*("(?:[^"\\]|\\[\s\S])*")/g)];
  if(matches.length!==1)return null;
  let block;
  try{block=JSON.parse(matches[0][1]);}catch{return null;}
  const compiler=require(require.resolve('ember-source/ember-template-compiler/index.js',{paths:[root]}));
  const selected=[];
  for(const owner of owners) {
    const source=path.join(root,owner.target,'app',appPath.replace(/\.js$/,'.hbs'));
    if(!fs.existsSync(source))continue;
    const text=fs.readFileSync(source,'utf8').replace(/\r\n/g,'\n');
    let compiled;
    try{compiled=JSON.parse(compiler.precompile(text,{moduleName:'ui/'+appPath.replace(/\.js$/,'.hbs')}));}catch{continue;}
    if(compiled.block===block)selected.push({owner,sourceSha256:hash(text),compiledBlockSha256:hash(block),emittedSha256:hash(bytes)});
  }
  return selected.length===1?selected[0]:null;
}
module.exports={resolve};
