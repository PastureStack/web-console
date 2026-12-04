'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function visit(module, modules, entries, generated) {
  if (module.resource) {
    const file = module.resource.split('?')[0].replace(/\\/g, '/');
    const index = file.indexOf('/node_modules/');
    if(index>=0)modules.add(file.slice(index+1));
    else {
      assert.ok(entries.has(path.resolve(file)), 'Unknown non-package Webpack source: '+path.basename(file));
      const name=path.basename(file);
      assert.match(name,/^[a-zA-Z0-9_.-]+\.cjs$/,'Named Auto Import entrypoint required');
      const ref='generated:entry/'+name;
      const row={owner:'ember-auto-import',name,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hashKind:'entry-source'};
      assert.ok(!generated[ref]||JSON.stringify(generated[ref])===JSON.stringify(row),'Conflicting generated module');
      generated[ref]=row;modules.add(ref);
    }
  }
  for (const child of module.modules || []) visit(child, modules, entries, generated);
}

function collectInventory(compilation, entryFiles=[]) {
  const entries=new Set(entryFiles.map(file=>path.resolve(file))),generatedSources={};
  const modules = new Set(), byAsset = new Map(), assetSHA256 = {};
  for (const module of compilation.modules) visit(module, modules, entries, generatedSources);
  for (const chunk of compilation.chunks) {
    const selected = new Set();
    for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) visit(module, selected, entries, generatedSources);
    for (const file of chunk.files) {
      assert.ok(!file.startsWith('/') && !file.split('/').includes('..'), 'unsafe emitted asset name');
      const asset = compilation.getAsset(file);
      assert.ok(asset && asset.source, 'emitted chunk asset source is missing');
      const content = asset.source.source();
      assetSHA256[file] = crypto.createHash('sha256').update(content).digest('hex');
      const runtimeRef='generated:webpack-runtime/'+file;
      generatedSources[runtimeRef]={owner:'webpack',name:file,sha256:assetSHA256[file],hashKind:'compilation-asset'};
      modules.add(runtimeRef);
      if (!byAsset.has(file)) byAsset.set(file, new Set());
      for (const resource of selected) byAsset.get(file).add(resource);
      byAsset.get(file).add(runtimeRef);
    }
  }
  assert.ok(byAsset.size > 0, 'emitted chunk inventory is empty');
  return {
    modules: [...modules].sort(),
    generatedSources:Object.fromEntries(Object.entries(generatedSources).sort(([a],[b])=>a.localeCompare(b,'en'))),
    assetModules: Object.fromEntries([...byAsset].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([file, values]) => [file, [...values].sort()])),
    assetSHA256: Object.fromEntries(Object.entries(assetSHA256).sort(([a], [b]) => a.localeCompare(b, 'en')))
  };
}

// Opt-in build evidence, outside dist. Never alters modules or runtime code.
class SecurityModuleInventoryWebpackPlugin {
  apply(compiler) {
    const captured = new WeakMap();
    // Capture final optimized bytes while sources are still available. At the
    // done hook Webpack may replace emitted sources with SizeOnlySource.
    compiler.hooks.thisCompilation.tap('SecurityModuleInventory', compilation => {
      compilation.hooks.processAssets.tap({
        name: 'SecurityModuleInventory',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT
      }, () => {
        const entries=Object.values(compiler.options.entry).flatMap(entry=>entry.import||[]);
        captured.set(compilation, collectInventory(compilation,entries));
      });
    });
    compiler.hooks.done.tap('SecurityModuleInventory', stats => {
      if (stats.hasErrors()) return;
      const inventory = captured.get(stats.compilation);
      assert.ok(inventory, 'optimized asset inventory was not captured');
      const directory = path.join(__dirname, '../build/security-browser');
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(path.join(directory, 'webpack-modules.json'), JSON.stringify({
        schemaVersion: 1,
        lockSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../package-lock.json'))).digest('hex'),
        ...inventory
      }, null, 2) + '\n');
    });
  }
}
module.exports = SecurityModuleInventoryWebpackPlugin;
module.exports.collectInventory = collectInventory;
