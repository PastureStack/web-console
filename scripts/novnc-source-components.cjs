'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const hash=raw=>crypto.createHash('sha256').update(raw).digest('hex');

function components(source,provenance) {
  const files=provenance.noVncModules;
  assert.ok(Array.isArray(files)&&files.length===11,'Reviewed noVNC module composition required');
  const starts=[...source.matchAll(/^\/\/ bower_components\/no-vnc\/(include\/[a-z]+\.js)\r?$/gm)];
  assert.deepEqual(starts.map(m=>m[1]),files.map(f=>f.file),'Embedded noVNC source set differs from review');
  return files.map((file,index)=>{
    const start=starts[index].index+starts[index][0].length;
    const endMarker='//End of bower_components/no-vnc/'+file.file;
    const end=source.indexOf(endMarker,start);
    assert.ok(end>start && source.indexOf(endMarker,end+endMarker.length)===-1,'Unique noVNC module boundary required');
    assert.ok(index===starts.length-1||end<starts[index+1].index,'Overlapping noVNC module boundaries');
    const body=source.slice(start,end).replace(/\r\n/g,'\n').trim();
    let licenses=[{expression:file.file==='include/jsunzip.js'?'Zlib':'MPL-2.0'}];
    if(file.file==='include/des.js') {
      const header=body.match(/^\/\*[\s\S]*?\*\//)?.[0];
      assert.ok(header&&header.includes('Widget Workshop')&&header.includes('Jef Poskanzer'),'Complete DES license notices required');
      licenses=[{license:{name:'noVNC DES upstream retained notices',text:{contentType:'text/plain',encoding:'base64',content:Buffer.from(header).toString('base64')}}}];
    }
    return {type:'file','bom-ref':'embedded-source:novnc:'+file.file,name:'vendor/novnc.js#'+file.file,
      hashes:[{alg:'SHA-256',content:hash(body)}],licenses,
      properties:[{name:'pasturestack:embedded-source-container',value:'vendor:novnc'},
        {name:'pasturestack:source-hash-normalization',value:'CRLF-to-LF-and-trim-module-boundaries'},
        {name:'pasturestack:upstream-source-commit',value:provenance.noVncCommit},
        {name:'pasturestack:upstream-source-sha256',value:file.sha256},
        {name:'pasturestack:locally-modified',value:String(!file.exactTrimmedMatch)}]};
  });
}
module.exports={components};
