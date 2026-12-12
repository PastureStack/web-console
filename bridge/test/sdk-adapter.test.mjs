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
