'use strict';
function prepareProject(root,check=false) {
  const minimatch=require('./apply-minimatch-security-backport.cjs').applyProject(root,check);
  const glob=require('./prepare-glob-security-entry.cjs').prepareProject(root,check);
  return {minimatch,glob,runtimePatch:false};
}
module.exports={prepareProject};
if(require.main===module) {
  const args=process.argv.slice(2);
  if(args.length>1 || args.length===1 && args[0]!=='--check')throw Error('CLOSED_BUILD_PREPARATION_ARGUMENTS_REQUIRED');
  console.log(JSON.stringify(prepareProject(require('node:path').resolve(__dirname,'..'),args[0]==='--check')));
}
