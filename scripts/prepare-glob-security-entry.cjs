'use strict';
// Source-build preparation only. Official raw modules stay byte-identical;
// the existing compatibility adapter avoids the opaque prebundled matcher.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const need = (ok, code) => { if (!ok) throw Error(code); };
const INTEGRITY = 'sha512-OwXjVP2svY5EyLY75Vek96C8qK43gqrt4xsZ+qSILdnaEiJPXkd62mcfUSNx/TQErQRdu5uM5kF67sfONragKw==';
const ORIGINAL = '46065b223266140254eb17d347469ab824681beaa843516bc1e0008eec612157';
const RAW = {'dist/commonjs/index.js':'be0581401dff74824abe8ecd4f177d96535fdc1fe1b6698a9b4a4a9c4448bb61',
             'dist/esm/index.js':'c1c6edeb1f365b61dba99c88592aba8bf36fde8bc6d9f7c515e78086d87e2380'};

function safe(root, name, missing = false) {
  need(typeof name === 'string' && name && !/[\\:\x00-\x1f]/.test(name)
    && name.split('/').every(p => p && p !== '.' && p !== '..'), 'GLOB_SOURCE_PATH_REQUIRED');
  let current=root;
  for (const part of name.split('/')) {
    current=path.join(current,part);
    if (!fs.existsSync(current)) { need(missing,'GLOB_SOURCE_INPUT_MISSING'); continue; }
    need(!fs.lstatSync(current).isSymbolicLink(),'GLOB_SOURCE_LINK_FORBIDDEN');
  }
  return current;
}

function prepareProject(projectRoot, check=false) {
  const root=path.resolve(projectRoot);
  need(path.resolve(fs.realpathSync(root)).toLowerCase()===root.toLowerCase(),'GLOB_REAL_PROJECT_REQUIRED');
  const lock=JSON.parse(fs.readFileSync(safe(root,'package-lock.json'),'utf8'));
  const source=fs.readFileSync(safe(root,'lib/glob-callback-default-entry.cjs.template'),'utf8').replace(/\r\n/g,'\n');
  need(source.split('require("./dist/commonjs/index.js")').length===2,'GLOB_SINGLE_RAW_ADAPTER_SOURCE_REQUIRED');
  const adapter=Buffer.from(source);
  const states=[];
  for (const [location,row] of Object.entries(lock.packages||{})) {
    if (!(row.name==='glob'||location.endsWith('node_modules/glob')) || !/^\d+\./.test(row.version||'')) continue;
    if (Number(row.version.split('.')[0])<9) continue;
    need(row.version==='14.0.6' && row.resolved==='https://registry.npmjs.org/glob/-/glob-14.0.6.tgz'
      && row.integrity===INTEGRITY && !row.link,'GLOB_ALL_AFFECTED_COPIES_MUST_BE_OFFICIAL_FIXED_RELEASE');
    const manifestFile=safe(root,location+'/package.json');
    const bytes=fs.readFileSync(manifestFile); const metadata=JSON.parse(bytes);
    need(metadata.name==='glob' && metadata.version==='14.0.6','GLOB_INSTALLED_IDENTITY_REQUIRED');
    for (const [file,hash] of Object.entries(RAW)) need(sha(fs.readFileSync(safe(root,location+'/'+file)))===hash,'GLOB_OFFICIAL_RAW_SOURCE_REQUIRED');
    const original=sha(bytes)===ORIGINAL;
    const prepared=metadata.pasturestackSourceEntry?.originalManifestSha256===ORIGINAL
      && metadata.exports['.'].require.default==='./pasturestack-compat.cjs'
      && metadata.exports['.'].import.default==='./dist/esm/index.js';
    if(prepared) {
      const restored=structuredClone(metadata);
      delete restored.pasturestackSourceEntry;
      restored.exports['.'].require.default='./dist/commonjs/index.min.js';
      restored.exports['.'].import.default='./dist/esm/index.min.js';
      need(sha(Buffer.from(JSON.stringify(restored,null,2)+'\n'))===ORIGINAL
        && metadata.pasturestackSourceEntry.adapterSha256===sha(adapter)
        && JSON.stringify(metadata.pasturestackSourceEntry.rawSources)===JSON.stringify(RAW),
        'GLOB_PREPARED_MANIFEST_MUST_PRESERVE_ALL_OTHER_FIELDS');
    }
    const adapterFile=safe(root,location+'/pasturestack-compat.cjs',true);
    need(original && !fs.existsSync(adapterFile) || prepared && fs.existsSync(adapterFile)
      && fs.readFileSync(adapterFile).equals(adapter),'GLOB_COMPLETE_ORIGINAL_OR_PREPARED_INPUT_REQUIRED');
    if(check)need(prepared,'GLOB_SOURCE_PREPARATION_REQUIRED');
    states.push({location,manifestFile,metadata,adapterFile,original});
  }
  need(states.length>0,'GLOB_LOCKED_TARGETS_REQUIRED');
  // Finish every preflight before modifying any installed package.
  if(!check)for(const state of states.filter(s=>s.original)) {
    need(sha(fs.readFileSync(state.manifestFile))===ORIGINAL,'GLOB_MANIFEST_CHANGED_BEFORE_PREPARATION');
    fs.writeFileSync(state.adapterFile,adapter,{flag:'wx'});
    state.metadata.exports['.'].require.default='./pasturestack-compat.cjs';
    state.metadata.exports['.'].import.default='./dist/esm/index.js';
    state.metadata.pasturestackSourceEntry={originalManifestSha256:ORIGINAL,adapterSha256:sha(adapter),rawSources:RAW};
    fs.writeFileSync(state.manifestFile,JSON.stringify(state.metadata,null,2)+'\n');
  }
  if(!check)return prepareProject(root,true);
  return {packages:states.map(s=>s.location).sort(),version:'14.0.6',originalManifestSha256:ORIGINAL,
    adapterSha256:sha(adapter),rawSources:RAW,runtimePatch:false};
}
module.exports={prepareProject};
