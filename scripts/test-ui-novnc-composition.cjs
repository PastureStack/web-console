'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {components}=require('./novnc-source-components.cjs');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'vendor/novnc.js'),'utf8');
const provenance=JSON.parse(fs.readFileSync(path.join(root,'docs/security/browser-vendor-provenance.json')));
test('all eleven actual embedded modules keep hashes, upstream identity and distinct license notices',()=>{
  const rows=components(source,provenance);
  assert.equal(rows.length,11);assert.equal(new Set(rows.map(r=>r['bom-ref'])).size,11);
  for(const row of rows){assert.match(row.hashes[0].content,/^[a-f0-9]{64}$/);assert.ok(row.licenses.length);}
  assert.equal(rows.find(r=>r.name.endsWith('jsunzip.js')).licenses[0].expression,'Zlib');
  assert.ok(rows.find(r=>r.name.endsWith('des.js')).licenses[0].license.text.content);
});
test('unknown, missing, duplicate and reordered source boundaries are rejected',()=>{
  for(const changed of [source.replace('// bower_components/no-vnc/include/util.js','// bower_components/no-vnc/include/unknown.js'),
    source.replace('//End of bower_components/no-vnc/include/websock.js',''),
    source+'\n//End of bower_components/no-vnc/include/util.js',
    source.replace('// bower_components/no-vnc/include/util.js','// bower_components/no-vnc/include/webutil.js')]) {
    assert.throws(()=>components(changed,provenance));
  }
});
