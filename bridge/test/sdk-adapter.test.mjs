import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, resolve, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

test('installed SDK resolves the locked Hono adapter and can load it', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
  const sdk = createRequire(import.meta.resolve('@modelcontextprotocol/sdk/server/index.js'));
  const entry = sdk.resolve('@hono/node-server');
  const folder = resolve(dirname(entry), '..');
  const key = relative(root, folder).split(sep).join('/');
  const installed = JSON.parse(await readFile(resolve(folder, 'package.json'), 'utf8'));
  assert.equal(installed.name, '@hono/node-server');
  assert.equal(installed.version, lock.packages[key]?.version);
  assert.equal(typeof sdk('@hono/node-server').serve, 'function');
});

test('SDK dependencies handle a local Hono request and a spaced stdio argument', async () => {
  const sdk = createRequire(import.meta.resolve('@modelcontextprotocol/sdk/server/index.js'));
  const {Hono} = sdk('hono');
  const app = new Hono();
  app.get('/health', c => c.json({ready: true}));
  const result = await app.request('/health');
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {ready: true});

  const spawn = sdk('cross-spawn');
  const child = spawn.sync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', 'bridge test'],
    {encoding: 'utf8', timeout: 10000});
  assert.equal(child.status, 0);
  assert.equal(child.stdout, 'bridge test');
});
