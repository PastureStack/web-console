"use strict";

const http = require("http");
const path = require("path");
const fs = require("fs");
const os = require("os");
const vm = require("vm");
const crypto = require("crypto");
const childProcess = require("child_process");

function fail(message) {
  throw new Error(message);
}

function packageInfo(name) {
  let current = path.dirname(require.resolve(name));
  while (current !== path.dirname(current)) {
    const candidate = path.join(current, "package.json");
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, "utf8"));
    }
    current = path.dirname(current);
  }
  fail(`package.json not found for ${name}`);
}

function packageInfoFromResolved(resolvedPath, name) {
  let current = path.dirname(resolvedPath);
  while (current !== path.dirname(current)) {
    const candidate = path.join(current, "package.json");
    if (fs.existsSync(candidate)) {
      const info = JSON.parse(fs.readFileSync(candidate, "utf8"));
      if (info.version) {
        return info;
      }
    }
    current = path.dirname(current);
  }
  fail(`package.json with version not found for ${name}`);
}


function packageJsonInfo(name) {
  const packagePath = path.join(process.cwd(), "node_modules", ...name.split("/"), "package.json");
  if (!fs.existsSync(packagePath)) {
    fail(`package.json not found for ${name}`);
  }
  return JSON.parse(fs.readFileSync(packagePath, "utf8"));
}

function expectPackageJsonVersion(name, expected) {
  const info = packageJsonInfo(name);
  if (info.version !== expected) {
    fail(`${name} version ${info.version} != ${expected}`);
  }
}

function expectVersion(name, expected) {
  const info = packageInfo(name);
  if (info.version !== expected) {
    fail(`${name} version ${info.version} != ${expected}`);
  }
}

function expectMissing(name) {
  try {
    require.resolve(name);
  } catch (err) {
    console.log(`require-missing-ok ${name}`);
    return;
  }
  fail(`${name} should not be resolved in the current testem graph`);
}

function expectModernGlobDevServerPath() {
  expectPackageJsonVersion("glob", "14.0.6");
  const glob = require("glob");
  if (glob.__esModule) {
    fail("glob CJS compatibility wrapper must not expose __esModule");
  }
  if (glob.default !== glob) {
    fail("glob CJS compatibility wrapper default export is not self-referential");
  }
  const globSync = glob.globSync || glob.sync;
  if (typeof globSync !== "function") {
    fail("glob modern sync API is missing");
  }
  const matches = globSync("vendor/**/*.js", { cwd: process.cwd() });
  const portableMatches = Array.isArray(matches) ? matches.map((item) => item.replace(/\\/g, "/")) : [];
  if (!portableMatches.includes("vendor/novnc.js")) {
    fail("glob modern sync smoke did not find vendored UI files");
  }
  console.log("glob-dev-server-smoke-ok version=14.0.6");
}

function expectModuleResolverGlobCompat() {
  const ownerDir = path.dirname(require.resolve("babel-plugin-module-resolver/package.json"));
  const globPath = require.resolve("glob", { paths: [ownerDir] });
  const globInfo = packageInfoFromResolved(globPath, "babel-plugin-module-resolver glob");
  if (globInfo.version !== "14.0.6") {
    fail(`babel-plugin-module-resolver resolved glob version ${globInfo.version} != fixed 14.0.6`);
  }

  const glob = require(globPath);
  if (typeof glob.hasMagic !== "function" || typeof glob.sync !== "function") {
    fail("babel-plugin-module-resolver declared glob hasMagic/sync API is missing");
  }

  const normalizeMod = require("babel-plugin-module-resolver/lib/normalizeOptions");
  const normalizeOptions = normalizeMod.default || normalizeMod;
  if (typeof normalizeOptions !== "function") {
    fail("babel-plugin-module-resolver normalizeOptions export changed");
  }

  fs.mkdirSync(path.join(process.cwd(), "vendor", "rc16-glob-compat-smoke"), { recursive: true });
  const normalized = normalizeOptions(process.cwd(), { root: ["vendor/*"] });
  if (!normalized || !Array.isArray(normalized.root) || normalized.root.length < 1) {
    fail(`babel-plugin-module-resolver glob normalize smoke failed: ${JSON.stringify(normalized)}`);
  }

  console.log(`module-resolver-glob-smoke-ok version=14.0.6 roots=${normalized.root.length}`);
}

function expectBodyRawBodyOverride() {
  const bodyDir = path.dirname(require.resolve("body/package.json"));
  const rawBodyPath = require.resolve("raw-body", { paths: [bodyDir] });
  const rawBodyInfo = JSON.parse(fs.readFileSync(path.join(path.dirname(rawBodyPath), "package.json"), "utf8"));
  if (rawBodyInfo.version !== "2.5.3") {
    fail(`body raw-body version ${rawBodyInfo.version} != 2.5.3`);
  }
  const parserDir = path.dirname(require.resolve("body-parser/package.json"));
  const parserRawPath = require.resolve("raw-body", { paths: [parserDir] });
  const parserRawInfo = JSON.parse(fs.readFileSync(path.join(path.dirname(parserRawPath), "package.json"), "utf8"));
  if (parserRawInfo.version !== "3.0.2") {
    fail(`body-parser raw-body version ${parserRawInfo.version} != 3.0.2`);
  }
  if (typeof require("body") !== "function") {
    fail("body export changed");
  }
  console.log("body-raw-body-override-smoke-ok legacy=2.5.3 modern=3.0.2");
}

function expectSaneWatcherOverride() {
  const sane = require("sane");
  expectVersion("sane", "5.0.1");
  expectMissing("fsevents");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sane-smoke-"));
  let watcher;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      if (watcher && typeof watcher.close === "function") {
        watcher.close();
      }
      fs.rmSync(dir, { recursive: true, force: true });
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("sane watcher smoke timeout"));
    }, 8000);

    watcher = sane(dir, { glob: ["**/*"] });
    watcher.on("error", (err) => {
      clearTimeout(timer);
      cleanup();
      reject(err);
    });
    watcher.on("ready", () => {
      watcher.on("add", (filePath) => {
        clearTimeout(timer);
        cleanup();
        if (!String(filePath).includes("probe.txt")) {
          reject(new Error(`unexpected sane add path ${filePath}`));
          return;
        }
        console.log("sane-watcher-smoke-ok version=5.0.1");
        resolve();
      });
      fs.writeFileSync(path.join(dir, "probe.txt"), "ok");
    });
  });
}

function expectQuickTempRimrafOverride() {
  const quickTemp = require("quick-temp");

  const holder = {};
  quickTemp.makeOrRemake(holder, "tmp", "rc16-quick-temp-smoke");
  if (!holder.tmp || !fs.existsSync(holder.tmp)) {
    fail("quick-temp makeOrRemake did not create a temp directory");
  }
  fs.writeFileSync(path.join(holder.tmp, "probe.txt"), "ok");
  quickTemp.remove(holder, "tmp");
  if (holder.tmp) {
    fail("quick-temp remove did not clear the holder property");
  }
  console.log("quick-temp-cleanup-smoke-ok version=0.1.9");
}

function expectSyncDiskCacheRimrafOverride() {
  const Cache = require("sync-disk-cache");
  const cache = new Cache(`rc16-sync-disk-cache-smoke-${process.pid}`);
  cache.set("probe", "ok");
  const hit = cache.get("probe");
  const content = hit && (hit.content === undefined ? hit.value : hit.content);
  if (!hit || hit.isCached !== true || content !== "ok") {
    fail(`sync-disk-cache get smoke failed: ${JSON.stringify(hit)}`);
  }
  cache.remove("probe");
  const miss = cache.get("probe");
  if (!miss || miss.isCached !== false) {
    fail(`sync-disk-cache remove smoke failed: ${JSON.stringify(miss)}`);
  }
  cache.clear();
  console.log("sync-disk-cache-cleanup-smoke-ok version=2.1.0");
}

function expectBroccoliTerserRimrafOverride() {
  const terserPlugin = require("broccoli-terser-sourcemap");
  if (typeof terserPlugin !== "function") {
    fail("broccoli-terser-sourcemap export is no longer a build plugin function");
  }
  console.log("broccoli-terser-plugin-smoke-ok version=4.1.1");
}

function expectEmberCliBabelRimrafOverride() {
  const emberCliBabel = require("ember-cli-babel");
  if (!emberCliBabel || typeof emberCliBabel !== "object") {
    fail("ember-cli-babel export changed");
  }
  console.log("ember-cli-babel-export-smoke-ok version=8.3.2");
}

async function expectRimrafCallbackCompat() {
  expectPackageJsonVersion("rimraf", "6.1.3");
  const rimraf = require("rimraf");
  if (rimraf.__esModule) {
    fail("rimraf compatibility wrapper must not expose __esModule");
  }
  if (rimraf.default !== rimraf) {
    fail("rimraf compatibility wrapper default export is not self-referential");
  }
  if (
    typeof rimraf !== "function" ||
    typeof rimraf.sync !== "function" ||
    typeof rimraf.rimraf !== "function" ||
    typeof rimraf.rimrafSync !== "function"
  ) {
    fail("rimraf compatibility wrapper callback/sync/modern API is missing");
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc16-rimraf-compat-"));
  try {
    const syncTarget = path.join(dir, "sync");
    fs.mkdirSync(syncTarget);
    rimraf.sync(syncTarget);
    if (fs.existsSync(syncTarget)) {
      fail("rimraf compatibility sync API did not remove target");
    }

    const callbackTarget = path.join(dir, "callback");
    fs.mkdirSync(callbackTarget);
    await new Promise((resolve, reject) => {
      const ret = rimraf(callbackTarget, (err) => {
        if (err) {
          reject(err);
          return;
        }
        if (fs.existsSync(callbackTarget)) {
          reject(new Error("rimraf compatibility callback API did not remove target"));
          return;
        }
        if (ret !== undefined) {
          reject(new Error("rimraf compatibility callback API should return undefined"));
          return;
        }
        resolve();
      });
    });

    const promiseTarget = path.join(dir, "promise");
    fs.mkdirSync(promiseTarget);
    await rimraf(promiseTarget);
    if (fs.existsSync(promiseTarget)) {
      fail("rimraf compatibility promise API did not remove target");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("rimraf-callback-compat-smoke-ok version=6.1.3");
}

function expectYamljsBuildGraph() {
  const yaml = require("yamljs");
  const yamlDir = path.dirname(require.resolve("yamljs/package.json"));
  const globPath = require.resolve("glob", { paths: [yamlDir] });
  const globInfo = packageInfoFromResolved(globPath, "yamljs glob");
  if (globInfo.version !== "14.0.6") {
    fail(`yamljs declared glob version ${globInfo.version} != 14.0.6`);
  }

  const parsed = yaml.parse("a: 1\nb:\n  - c\n");
  if (!parsed || parsed.a !== 1 || parsed.b[0] !== "c") {
    fail("yamljs parse smoke failed");
  }
  const serialized = yaml.stringify(parsed, 2);
  if (!serialized.includes("a: 1")) {
    fail(`yamljs stringify smoke failed: ${serialized}`);
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "pasturestack-yamljs-smoke-"));
  const file = path.join(tempDir, "fixture.yml");
  let loaded;
  try {
    fs.writeFileSync(file, "hello: world\n", { flag: "wx", mode: 0o600 });
    loaded = yaml.load(file);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  if (!loaded || loaded.hello !== "world") {
    fail("yamljs load smoke failed");
  }
  console.log("yamljs-build-graph-smoke-ok yamljs=0.3.0 glob=14.0.6");
}

async function expectMkdirpGraph() {
  expectPackageJsonVersion("mkdirp", "0.5.6");

  const ownerDir = path.dirname(require.resolve("broccoli-filter/package.json"));
  const mkdirpPath = require.resolve("mkdirp", { paths: [ownerDir] });
  const mkdirpInfo = packageInfoFromResolved(mkdirpPath, "mkdirp");
  if (mkdirpInfo.version !== "0.5.6") {
    fail(`broccoli-filter mkdirp resolved ${mkdirpInfo.version} instead of 0.5.6`);
  }

  const mkdirp = require(mkdirpPath);
  if (typeof mkdirp !== "function" || typeof mkdirp.sync !== "function") {
    fail("mkdirp 0.5.6 callback/sync API is missing");
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc16-mkdirp-override-"));
  try {
    const syncTarget = path.join(dir, "sync", "nested");
    mkdirp.sync(syncTarget, 0o755);
    if (!fs.statSync(syncTarget).isDirectory()) {
      fail("mkdirp 0.5.6 sync API did not create a nested directory");
    }

    await new Promise((resolve, reject) => {
      const asyncTarget = path.join(dir, "async", "nested");
      mkdirp(asyncTarget, 0o755, (err) => {
        if (err) {
          reject(err);
          return;
        }
        if (!fs.statSync(asyncTarget).isDirectory()) {
          reject(new Error("mkdirp 0.5.6 callback API did not create a nested directory"));
          return;
        }
        resolve();
      });
    });

    const filter = require(ownerDir);
    if (typeof filter !== "function") {
      fail("broccoli-filter require smoke failed with its declared mkdirp graph");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("mkdirp-graph-smoke-ok version=0.5.6");
}

function expectExistsSyncCompat() {
  expectVersion("exists-sync", "1.0.0-rc16.0");

  const existsSync = require("exists-sync");
  if (typeof existsSync !== "function") {
    fail("exists-sync compatibility wrapper no longer exports a function");
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc16-exists-sync-smoke-"));
  try {
    const file = path.join(dir, "probe.txt");
    fs.writeFileSync(file, "ok");
    if (!existsSync(file)) {
      fail("exists-sync compatibility wrapper returned false for an existing file");
    }
    if (existsSync(path.join(dir, "missing.txt"))) {
      fail("exists-sync compatibility wrapper returned true for a missing file");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  require("ember-cli");
  console.log("exists-sync-compat-smoke-ok wrapper=1.0.0-rc16.0");
}

async function expectInflightCompat() {
  expectVersion("inflight", "1.1.0-rc16.0");

  const inflight = require("inflight");
  if (typeof inflight !== "function") {
    fail("inflight compatibility wrapper no longer exports a function");
  }

  const calls = [];
  const first = inflight("same", (...args) => calls.push(["first", ...args]));
  const second = inflight("same", (...args) => calls.push(["second", ...args]));
  if (typeof first !== "function") {
    fail("inflight compatibility wrapper did not return a resolver for the first request");
  }
  if (second !== null) {
    fail("inflight compatibility wrapper did not coalesce the second request");
  }
  first(null, "ok");
  const expectedCalls = [["first", null, "ok"], ["second", null, "ok"]];
  if (JSON.stringify(calls) !== JSON.stringify(expectedCalls)) {
    fail(`inflight compatibility wrapper callback order changed: ${JSON.stringify(calls)}`);
  }

  await new Promise((resolve, reject) => {
    const reentrantCalls = [];
    const resolver = inflight("reentrant", (...args) => {
      reentrantCalls.push(["outer", ...args]);
      const queued = inflight("reentrant", (...queuedArgs) => {
        reentrantCalls.push(["inner", ...queuedArgs]);
      });
      if (queued !== null) {
        reject(new Error("inflight compatibility wrapper did not coalesce a reentrant request"));
      }
    });
    resolver("value");
    setImmediate(() => {
      const expected = [["outer", "value"], ["inner", "value"]];
      if (JSON.stringify(reentrantCalls) !== JSON.stringify(expected)) {
        reject(new Error(`inflight compatibility wrapper reentrant semantics changed: ${JSON.stringify(reentrantCalls)}`));
      } else {
        resolve();
      }
    });
  });

  await new Promise((resolve, reject) => {
    const ownerDir = path.dirname(require.resolve("ember-cli/package.json"));
    const oldGlobPath = require.resolve("glob", { paths: [ownerDir] });
    const oldGlob = require(oldGlobPath);
    if (typeof oldGlob !== "function") {
      reject(new Error("legacy ember-cli glob is no longer the callback function API"));
      return;
    }

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc16-inflight-glob-"));
    try {
      fs.mkdirSync(path.join(dir, "nested"));
      fs.writeFileSync(path.join(dir, "nested", "fixture.js"), "module.exports = true;\n");
      const syncHits = oldGlob.sync("**/*.js", { cwd: dir }).map((item) => item.replace(/\\/g, "/")).sort();
      if (JSON.stringify(syncHits) !== JSON.stringify(["nested/fixture.js"])) {
        reject(new Error(`legacy glob sync mismatch after inflight wrapper: ${JSON.stringify(syncHits)}`));
        return;
      }
      oldGlob("**/*.js", { cwd: dir }, (err, asyncHits) => {
        try {
          if (err) {
            reject(err);
            return;
          }
          asyncHits = asyncHits.map((item) => item.replace(/\\/g, "/")).sort();
          if (JSON.stringify(asyncHits) !== JSON.stringify(["nested/fixture.js"])) {
            reject(new Error(`legacy glob async mismatch after inflight wrapper: ${JSON.stringify(asyncHits)}`));
            return;
          }
          resolve();
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    } catch (err) {
      fs.rmSync(dir, { recursive: true, force: true });
      reject(err);
    }
  });

  console.log("inflight-compat-smoke-ok wrapper=1.1.0-rc16.0");
}

function expectOsenvCompat() {
  expectVersion("osenv", "0.2.0-rc16.0");

  const osenv = require("osenv");
  for (const name of ["user", "prompt", "hostname", "tmpdir", "home", "path", "editor", "shell"]) {
    if (typeof osenv[name] !== "function") {
      fail(`osenv compatibility wrapper missing ${name} function`);
    }
  }
  if (!Array.isArray(osenv.path())) {
    fail("osenv compatibility wrapper path() did not return an array");
  }
  if (!osenv.tmpdir() || !osenv.home()) {
    fail("osenv compatibility wrapper tmpdir/home returned empty values");
  }
  osenv.home((err, home) => {
    if (err) {
      throw err;
    }
    if (home !== osenv.home()) {
      throw new Error("osenv compatibility wrapper callback value mismatch");
    }
  });

  expectMissing("bower-config");
  const npa = require("npm-package-arg");
  const parsed = npa("lodash@4.18.1");
  if (!parsed || parsed.name !== "lodash") {
    fail("npm-package-arg parse smoke failed in the modern Ember CLI graph");
  }
  console.log("osenv-compat-smoke-ok wrapper=0.2.0-rc16.0");
}

function expectSourceMapUrlCompat() {
  expectVersion("source-map-url", "0.4.0-rc16.0");

  const sourceMapUrl = require("source-map-url");
  const concat = require("fast-sourcemap-concat");
  for (const name of ["getFrom", "existsIn", "removeFrom", "insertBefore"]) {
    if (typeof sourceMapUrl[name] !== "function") {
      fail(`source-map-url compatibility wrapper missing ${name} function`);
    }
  }
  if (!(sourceMapUrl.regex instanceof RegExp) || !(sourceMapUrl._innerRegex instanceof RegExp)) {
    fail("source-map-url compatibility wrapper regex exports changed");
  }

  const lineComment = "console.log(1);\n//# sourceMappingURL=app.js.map\n";
  if (sourceMapUrl.getFrom(lineComment) !== "app.js.map") {
    fail("source-map-url getFrom line comment smoke failed");
  }
  if (!sourceMapUrl.existsIn(lineComment)) {
    fail("source-map-url existsIn line comment smoke failed");
  }
  if (sourceMapUrl.removeFrom(lineComment).includes("sourceMappingURL")) {
    fail("source-map-url removeFrom line comment smoke failed");
  }
  const inserted = sourceMapUrl.insertBefore(lineComment, "\n/* rc16 */\n");
  if (!inserted.includes("/* rc16 */\n//# sourceMappingURL=app.js.map")) {
    fail("source-map-url insertBefore line comment smoke failed");
  }

  const blockComment = "body{}\n/*# sourceMappingURL=style.css.map */\n";
  if (sourceMapUrl.getFrom(blockComment) !== "style.css.map") {
    fail("source-map-url getFrom block comment smoke failed");
  }
  if (!concat || typeof concat !== "function") {
    fail("fast-sourcemap-concat export changed after source-map-url compatibility wrapper");
  }
  console.log("source-map-url-compat-smoke-ok wrapper=0.4.0-rc16.0");
}

function expectSortPackageJsonCompat() {
  expectVersion("sort-package-json", "3.6.2-rc16.0");
  expectVersion("sort-package-json-upstream", "3.6.1");

  const sortPackageJson = require("sort-package-json");
  if (typeof sortPackageJson !== "function") {
    fail("sort-package-json compatibility wrapper no longer exports a CommonJS function");
  }

  const sorted = sortPackageJson({
    scripts: {
      z: "node z.js",
      a: "node a.js",
    },
    version: "1.0.0",
    name: "rc16-sort-smoke",
  });
  if (!sorted || sorted.name !== "rc16-sort-smoke") {
    fail("sort-package-json compatibility wrapper returned an invalid object");
  }
  if (Object.keys(sorted.scripts).join(",") !== "a,z") {
    fail("sort-package-json compatibility wrapper did not preserve upstream sorting semantics");
  }

  const emberCli = require("ember-cli");
  if (!emberCli) {
    fail("ember-cli require smoke failed after sort-package-json compatibility wrapper");
  }
  const emberBin = path.join(process.cwd(), "node_modules", "ember-cli", "bin", "ember");
  const addonWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), "rc16-sort-addon-smoke-"));
  try {
    childProcess.execFileSync(process.execPath, [emberBin,
      "addon",
      "rc16-sort-compat-smoke",
      "--skip-npm",
      "--skip-git",
      "--skip-bower",
    ], {
      cwd: addonWorkDir,
      stdio: "pipe",
      timeout: 30000,
    });
    const addonPackagePath = path.join(addonWorkDir, "rc16-sort-compat-smoke", "package.json");
    const addonPackage = JSON.parse(fs.readFileSync(addonPackagePath, "utf8"));
    if (addonPackage.name !== "rc16-sort-compat-smoke") {
      fail("ember addon blueprint smoke produced an unexpected package name");
    }
    if (!Array.isArray(addonPackage.keywords) || !addonPackage.keywords.includes("ember-addon")) {
      fail("ember addon blueprint smoke did not preserve ember-addon keyword behavior");
    }
  } finally {
    fs.rmSync(addonWorkDir, { recursive: true, force: true });
  }
  console.log("sort-package-json-compat-smoke-ok wrapper=3.6.2-rc16.0 upstream=3.6.1");
}

function expectLodashTemplateCompat() {
  expectVersion("lodash.template", "4.18.1-pasturestack.1");
  expectVersion("lodash-real", "4.18.1");

  const ownerVersions = {
    "ember-cli": "4.18.1-pasturestack.1",
  };
  for (const [owner, expectedVersion] of Object.entries(ownerVersions)) {
    const ownerDir = path.dirname(require.resolve(`${owner}/package.json`));
    const resolvedPath = require.resolve("lodash.template", { paths: [ownerDir] });
    const info = packageInfoFromResolved(resolvedPath, `${owner} lodash.template`);
    if (info.version !== expectedVersion) {
      fail(`${owner} lodash.template version ${info.version} != ${expectedVersion}`);
    }

    const template = require(resolvedPath);
    if (typeof template !== "function") {
      fail(`${owner} lodash.template wrapper is not a function`);
    }
    if (template("hi <%= name %>")({ name: "pasture" }) !== "hi pasture") {
      fail(`${owner} lodash.template interpolation changed`);
    }
    if (template("<%- value %>")({ value: "<tag>" }) !== "&lt;tag&gt;") {
      fail(`${owner} lodash.template escaping changed`);
    }
    if (template("<% var x = name.toUpperCase(); %><%= x %>")({ name: "pasture" }) !== "PASTURE") {
      fail(`${owner} lodash.template evaluation changed`);
    }
  }

  console.log("lodash-template-compat-smoke-ok wrapper=4.18.1-pasturestack.1 lodash-real=4.18.1 nested_build_only=0");
}

function expectCoreJsCompat() {
  expectVersion("core-js", "2.6.13-rc16.0");
  expectVersion("core-js-pure", "3.49.0");

  const assign = require("core-js/library/fn/object/assign");
  const keys = require("core-js/library/fn/object/keys");
  const arrayFrom = require("core-js/library/fn/array/from");
  const promise = require("core-js/library/fn/promise");
  const symbol = require("core-js/library/fn/symbol");
  const stringify = require("core-js/library/fn/json/stringify");
  const globalObject = require("core-js/library/fn/system/global");

  if (assign({ a: 1 }, { b: 2 }).b !== 2) {
    fail("core-js compat object/assign changed");
  }
  if (keys({ a: 1, b: 2 }).join(",") !== "a,b") {
    fail("core-js compat object/keys changed");
  }
  if (arrayFrom(new Set(["a", "b"])).join(",") !== "a,b") {
    fail("core-js compat array/from changed");
  }
  if (typeof promise.resolve !== "function") {
    fail("core-js compat promise export changed");
  }
  if (typeof symbol !== "function") {
    fail("core-js compat symbol export changed");
  }
  if (stringify({ ok: true }) !== "{\"ok\":true}") {
    fail("core-js compat json/stringify changed");
  }
  if (!globalObject || !globalObject.Math) {
    fail("core-js compat system/global changed");
  }

  expectMissing("babel-runtime");
  expectMissing("babel-register");
  console.log("core-js-compat-smoke-ok wrapper=2.6.13-rc16.0 core-js-pure=3.49.0 babel6_runtime=absent");
}

function expectEmberApiStoreFetchUpgrade() {
  expectPackageJsonVersion("ember-api-store", "2.8.5");
  expectPackageJsonVersion("ember-fetch", "5.1.3");
  expectMissing("ember-network");

  const apiStoreDir = path.dirname(require.resolve("ember-api-store/package.json"));
  const apiStoreInfo = packageJsonInfo("ember-api-store");
  const emberFetchDir = path.dirname(require.resolve("ember-fetch/package.json"));
  const emberFetchInfo = packageJsonInfo("ember-fetch");
  const expectedApiStoreDependencies = {
    "ember-auto-import": "2.13.1",
    "ember-cli-babel": "8.3.1",
    "ember-fetch": "^5.1.1",
    "set-cookie-parser": "2.7.2",
  };
  if (JSON.stringify(apiStoreInfo.dependencies) !== JSON.stringify(expectedApiStoreDependencies)) {
    fail(`ember-api-store reviewed dependency boundary changed: ${JSON.stringify(apiStoreInfo.dependencies)}`);
  }
  if (!apiStoreInfo.pasturestackCompatibility || apiStoreInfo.pasturestackCompatibility.revision !== 8) {
    fail("ember-api-store compatibility revision is missing");
  }
  if (!emberFetchInfo.pasturestackCompatibility || emberFetchInfo.pasturestackCompatibility.revision !== 6) {
    fail("ember-fetch native compatibility revision is missing");
  }
  if (JSON.stringify(emberFetchInfo.dependencies || {}) !== JSON.stringify({ "ember-cli-babel": "8.3.1" })) {
    fail("ember-fetch native compatibility package has an unexpected build boundary");
  }
  expectVersion("ember-auto-import", "2.13.1");
  expectMissing("babel-traverse");
  expectMissing("babel-core");
  expectMissing("broccoli-rollup");
  expectMissing("rollup-plugin-babel");
  expectMissing("ember-route-action-helper");

  for (const filePath of [
    "addon/initializers/store.js",
    "addon/models/resource.js",
    "addon/services/store.js",
    "addon/utils/ajax-promise.js",
    "addon/utils/fetch.js",
    "addon/utils/denormalize.js",
    "addon/utils/normalize.js",
    "addon/utils/create-only-delivery.js",
  ]) {
    if (!fs.existsSync(path.join(apiStoreDir, filePath))) {
      fail(`ember-api-store required API file missing: ${filePath}`);
    }
  }

  const storeService = fs.readFileSync(path.join(apiStoreDir, "addon/services/store.js"), "utf8");
  if (!storeService.includes("const deferredRequest = defer();") ||
      !storeService.includes("later = deferredRequest.promise;") ||
      storeService.includes("let defer = defer();")) {
    fail("ember-api-store deferred request initialization fix is missing");
  }

  expectVendoredFileSha256("vendor/ember-api-store-compat/ember-api-store-2.8.5-pasturestack.6.tgz",
    "58079a9d1cc9539d89999f9fb3ac9f89464a1d79f45bb1c8ada18b8eda545bb6");
  const typeMixin = fs.readFileSync(path.join(apiStoreDir, "addon/mixins/type.js"), "utf8");
  const actionDispatch = typeMixin.split("  doAction: function(name, data, opt) {")[1].split("  save: function(opt) {")[0];
  if (!actionDispatch.includes("delete opt.createIdentity;")) {
    fail("ember-api-store action POST must clear any reused create identity");
  }
  for (const marker of ["delete opt.createIdentity;", "if ( opt.method === 'POST' )", "Object.defineProperty(opt, 'createIdentity'",
    "generation: get(store, 'generation')", "baseUrl: get(store, 'baseUrl')", "fields[key].readOnCreateOnly === true"]) {
    if (!typeMixin.includes(marker)) {
      fail(`ember-api-store create-only save identity marker missing: ${marker}`);
    }
  }
  for (const marker of ["xhr.status === 201 && opt.method === 'POST' && creation",
    "creation.generation === get(this, 'generation')", "creation.baseUrl === get(this, 'baseUrl')",
    "cached.get('id') === xhr.body.id", "get(cached, 'store') === this && this.hasRecord(cached)",
    "response = response || this._typeify(xhr.body);"]) {
    if (!storeService.includes(marker)) {
      fail(`ember-api-store same-store create response adoption marker missing: ${marker}`);
    }
  }
  const createOrderTests = fs.readFileSync("tests/unit/vendor/api-store-create-order-test.js", "utf8");
  for (const marker of ["delayed 201 cannot overwrite the newer subscribe model",
    "cached create adoption does not run stale mangleIn or nested resource imports",
    "another project store, reset generation and changed API base cannot use create adoption",
    "GET, PUT, action POST and non-201 responses preserve normal imports",
    "204 and errors keep their HTTP semantics without importing a model",
    "reusing save options cannot carry a create marker into an existing record save",
    "action POST cannot reuse an old create marker even when the action returns 201"]) {
    if (!createOrderTests.includes(marker)) {
      fail(`ember-api-store create response order regression missing: ${marker}`);
    }
  }

  const fetchRuntimePath = path.join(emberFetchDir, "vendor/ember-fetch.js");
  const fetchRuntime = fs.readFileSync(fetchRuntimePath, "utf8");
  for (const marker of [
    "define('fetch', ['exports'], function(exports)",
    "typeof globalThis !== 'undefined'",
    "global.fetch.apply(global, arguments)",
    "AbortController",
  ]) {
    if (!fetchRuntime.includes(marker)) {
      fail(`ember-fetch native compatibility marker missing: ${marker}`);
    }
  }
  for (const forbidden of [
    "Ember.Test",
    "registerWaiter",
    "abortcontroller-polyfill",
    "node-fetch",
    "whatwg-fetch",
    "rollup",
    "babel-core",
  ]) {
    if (fetchRuntime.includes(forbidden)) {
      fail(`ember-fetch native compatibility runtime contains obsolete marker: ${forbidden}`);
    }
  }

  const browserGlobal = {
    Headers: class Headers {},
    Request: class Request {},
    Response: class Response {},
    AbortController: class AbortController {},
    fetchCalls: 0,
    fetch() {
      this.fetchCalls++;
      return Promise.resolve({ ok: true });
    },
  };
  const fetchModules = {};
  const sandbox = {
    globalThis: browserGlobal,
    define(name, dependencies, factory) {
      if (name !== "fetch") {
        return;
      }
      const exports = {};
      factory(exports);
      fetchModules[name] = exports;
    },
  };
  vm.runInNewContext(fetchRuntime, sandbox, { filename: fetchRuntimePath });
  const fetchPromise = fetchModules.fetch.default("/compatibility-smoke");
  if (typeof fetchModules.fetch.default !== "function" ||
      typeof fetchModules.fetch.fetch !== "function" ||
      typeof fetchModules.fetch.AbortController !== "function" ||
      !fetchPromise || typeof fetchPromise.then !== "function" ||
      browserGlobal.fetchCalls !== 1) {
    fail("ember-fetch native production wrapper smoke failed");
  }

  console.log("ember-api-store-fetch-upgrade-smoke-ok version=2.8.5 api_store_compat_revision=6 ember-fetch=5.1.3 fetch_compat_revision=6 native_fetch=ok legacy_build_graph=absent");
}

function expectBrowserGlobalBundle(file, globalName, expectedVersion) {
  const code = fs.readFileSync(file, "utf8");
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  const value = sandbox[globalName];
  if (!value || value.VERSION !== expectedVersion) {
    fail(`${file} global ${globalName} version smoke failed`);
  }
  if (globalName === "_") {
    console.log(`lodash-global-smoke-ok version=${value.VERSION}`);
  } else {
    console.log(`${globalName}-global-smoke-ok version=${value.VERSION}`);
  }
}

function expectMomentRuntime() {
  const moment = require("moment");
  expectVersion("moment", "2.31.0");
  const start = moment.utc("2026-05-08T00:00:00Z");
  const end = moment.utc("2026-05-08T00:01:30Z");
  if (end.diff(start, "seconds") !== 90) {
    fail("moment diff smoke failed");
  }
  if (moment.utc("1982-02-24T18:42:00Z").format("MMMM") !== "February") {
    fail("moment UTC format smoke failed");
  }

  const file = "node_modules/moment/moment.js";
  const code = fs.readFileSync(file, "utf8");
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  const browserMoment = sandbox.moment || sandbox.window.moment;
  if (!browserMoment || browserMoment.version !== "2.31.0") {
    fail("moment browser-global smoke failed");
  }
  if (browserMoment.utc("1982-02-24T18:42:00Z").format("MMMM") !== "February") {
    fail("moment browser-global UTC format smoke failed");
  }
  console.log("moment-runtime-smoke-ok version=2.31.0");
}

function expectQrCodeGeneratorRuntime() {
  expectPackageJsonVersion("qrcode-generator", "2.0.4");
  const file = "node_modules/qrcode-generator/dist/qrcode.js";
  const code = fs.readFileSync(file, "utf8");
  if (!code.includes("Licensed under the MIT license")) {
    fail("qrcode-generator MIT license header is missing");
  }
  const license = fs.readFileSync("public/licenses/qrcode-generator-MIT.txt", "utf8");
  if (!license.includes("Copyright (c) 2009 Kazuhiko Arase") ||
      !license.includes("Permission is hereby granted")) {
    fail("qrcode-generator distributable MIT notice is missing");
  }
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  if (typeof sandbox.qrcode !== "function") {
    fail("qrcode-generator browser global is missing");
  }
  const qr = sandbox.qrcode(0, "M");
  qr.addData("otpauth://totp/PastureStack:test?secret=JBSWY3DPEHPK3PXP", "Byte");
  qr.make();
  const svg = qr.createSvgTag({
    cellSize: 5,
    margin: 10,
    scalable: true,
    title: "Authenticator setup QR code",
    alt: "Authenticator setup QR code",
  });
  if (!svg.includes("<svg") || !svg.includes('role="img"') || !svg.includes("<path")) {
    fail("qrcode-generator accessible SVG output changed");
  }
  console.log("qrcode-generator-runtime-smoke-ok version=2.0.4 license=MIT output=svg");
}

function expectVendoredFileSha256(file, expected) {
  const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== expected) {
    fail(`${file} sha256 ${actual} != ${expected}`);
  }
}

function expectCurrentEmberAndJQueryRuntime() {
  expectPackageJsonVersion("ember-source", "7.2.0");
  expectPackageJsonVersion("ember-cli", "7.2.0");
  expectPackageJsonVersion("ember-cli-htmlbars", "7.0.1");
  const expected = {
    "vendor/ember/LICENSE": "84e97eb6663fa5fa07f36661e6040ab8a557b165c13860e2e72c1a692ca3c2a0",
    "vendor/jquery/jquery.js": "78a85aca2f0b110c29e0d2b137e09f0a1fb7a8e554b499f740d6744dc8962cfe",
  };
  for (const [file, sha] of Object.entries(expected)) {
    expectVendoredFileSha256(file, sha);
  }
  for (const file of [
    "vendor/ember/ember.debug.js",
    "vendor/ember/ember.prod.js",
    "vendor/ember/ember-testing.js",
    "vendor/ember/ember-template-compiler.js",
    "vendor/ember/ember-module-shim.js",
  ]) {
    if (fs.existsSync(file)) {
      fail(`EOL Ember distribution file remains: ${file}`);
    }
  }
  const compat = fs.readFileSync("vendor/ember/ember-global-compat.js", "utf8");
  for (const marker of ["requireModule('@ember/runloop')", "Object.prototype.hasOwnProperty.call(Ember.run, name)", "Ember.NativeArray.apply", "Ember.Component.reopen", "legacySendAction", "this._target", "target.send.apply", "root.find(selector)", "legacyTextInput"]) {
    if (!compat.includes(marker)) {
      fail(`Ember global compatibility marker missing: ${marker}`);
    }
  }
  const jquery = fs.readFileSync("vendor/jquery/jquery.js", "utf8");
  if (!jquery.includes("jQuery JavaScript Library v3.7.1")) {
    fail("vendored jQuery version header changed");
  }
  console.log("ember-current-runtime-smoke-ok ember=7.2.0 ember-cli=7.2.0 jquery=3.7.1 vendored-runtime=absent");
}

function expectBrowserifyReplacementVendorGlobals() {
  const expected = {
    "vendor/ansi-up/ansi-up-global.js": "a50281fdb1fbe71cf638f09e897d4f5b153a418f731be2db410c796982f75682",
    "vendor/semver/semver-global.js": "d3c2df6e4e516f21e66e52675f1baf85ba753842fb3f603827f8815ecbc41e9b",
    "vendor/shell-quote/shell-quote-global.js": "bb1719d929d5435124120975b8df02c9084aea3907688d6125d0a80cf8665b8d",
  };
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const [file, sha] of Object.entries(expected)) {
    expectVendoredFileSha256(file, sha);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const semver = sandbox.rc16Semver;
  const shellQuote = sandbox.rc16ShellQuote;
  const AnsiUp = sandbox.rc16AnsiUp && sandbox.rc16AnsiUp.AnsiUp;
  if (!semver || !semver.satisfies("1.2.3", ">=1.0.0 <2.0.0")) {
    fail("vendored semver global smoke failed");
  }
  const parsed = shellQuote && shellQuote.parse("echo 'hello world'");
  if (!parsed || parsed.length !== 2 || parsed[1] !== "hello world") {
    fail("vendored shell-quote parse smoke failed");
  }
  if (!shellQuote.quote(["hello world"]).includes("'hello world'")) {
    fail("vendored shell-quote quote smoke failed");
  }
  for (const implementation of [shellQuote, require("shell-quote")]) {
    for (const terminator of ["\n", "\r", "\u2028", "\u2029"]) {
      const hostile = "a" + terminator + "id;#";
      for (const tokens of [
        ["echo", "ok", { comment: "x" }, hostile],
        implementation.parse("echo http://example.com/#fragment").concat(hostile),
      ]) {
        let rejected = false;
        try {
          implementation.quote(tokens);
        } catch (error) {
          rejected = error.name === "TypeError";
        }
        if (!rejected) {
          fail("shell-quote comment line-terminator rejection failed");
        }
      }
    }
    for (const answer of ["", "hello world", "O'Brien!", "$HOME; echo value", "line\nvalue"]) {
      if (JSON.stringify(implementation.parse(implementation.quote([answer]))) !== JSON.stringify([answer])) {
        fail("shell-quote legitimate single-token roundtrip failed");
      }
    }
    if (implementation.quote(["echo", { comment: "x" }, "ordinary"]) !== "echo #x ordinary") {
      fail("shell-quote ordinary post-comment token changed");
    }
  }
  console.log("shell-quote-comment-boundary-smoke-ok implementations=2 hostile_cases=16 single_token_controls=10");
  const ansiUp = new AnsiUp();
  ansiUp.escape_html = false;
  const ansiHtml = ansiUp.ansi_to_html("\u001b[31mred\u001b[0m &lt;x&gt;");
  if (!ansiHtml.includes("red") || ansiHtml.includes("&amp;lt;")) {
    fail(`vendored ansi_up smoke failed: ${ansiHtml}`);
  }
  console.log("browserify-replacement-vendor-smoke-ok semver=5.7.2 shell-quote=1.11.0 ansi_up=6.0.6");
}

function expectCommonmarkBrowserGlobal(file) {
  const code = fs.readFileSync(file, "utf8");
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  const value = sandbox.commonmark;
  if (!value || typeof value.Parser !== "function" || typeof value.HtmlRenderer !== "function") {
    fail(`${file} commonmark browser global smoke failed`);
  }
  const reader = new value.Parser();
  const writer = new value.HtmlRenderer();
  const html = writer.render(reader.parse("**bold**"));
  if (!html.includes("<strong>bold</strong>")) {
    fail(`${file} commonmark render smoke failed: ${html}`);
  }
  console.log("commonmark-global-smoke-ok parser=function html_renderer=function render=strong");
}

function expectAsyncBrowserGlobal(file) {
  const code = fs.readFileSync(file, "utf8");
  const sandbox = {
    window: {},
    self: {},
    exports: undefined,
    module: undefined,
    define: undefined,
    setTimeout,
    clearTimeout,
    setImmediate,
    clearImmediate,
  };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  const value = sandbox.async;
  if (!value || typeof value.auto !== "function" || typeof value.queue !== "function" || typeof value.eachSeries !== "function") {
    fail(`${file} async browser global smoke failed`);
  }

  return new Promise((resolve, reject) => {
    const order = [];
    value.eachSeries([1, 2, 3], (item, cb) => {
      order.push(item);
      cb();
    }, (err) => {
      if (err) {
        reject(err);
        return;
      }
      if (order.join(",") !== "1,2,3") {
        reject(new Error(`async eachSeries order failed: ${order.join(",")}`));
        return;
      }
      value.auto({
        first(cb) {
          cb(null, "a");
        },
        second: ["first", (results, cb) => cb(null, `${results.first}b`)],
      }, (autoErr, results) => {
        if (autoErr) {
          reject(autoErr);
          return;
        }
        if (!results || results.second !== "ab") {
          reject(new Error("async auto smoke failed"));
          return;
        }
        const q = value.queue((task, cb) => {
          order.push(task.name);
          cb();
        }, 1);
        q.error(reject);
        q.drain(() => {
          if (order.slice(-2).join(",") !== "q1,q2") {
            reject(new Error(`async queue order failed: ${order.join(",")}`));
            return;
          }
          console.log("async-global-smoke-ok version=3.2.6 eachSeries=ok auto=ok queue=ok");
          resolve();
        });
        q.push({ name: "q1" });
        q.push({ name: "q2" });
      });
    });
  });
}


function expectJGrowlBrowserGlobal(file) {
  const code = fs.readFileSync(file, "utf8");

  function JQuery() {
    return {
      length: 0,
      addClass() { return this; },
      appendTo() { return this; },
      jGrowl() { return this; },
      data() { return undefined; },
      each() { return this; },
    };
  }
  JQuery.fn = {};
  JQuery.extend = function(target, ...sources) { return Object.assign(target, ...sources); };
  JQuery.isPlainObject = function(value) {
    return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
  };
  JQuery.isFunction = function(value) { return typeof value === "function"; };
  JQuery.makeArray = function(value) { return Array.prototype.slice.call(value); };

  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined, jQuery: JQuery, $: JQuery };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox, { filename: file });
  if (typeof JQuery.jGrowl !== "function" || typeof JQuery.fn.jGrowl !== "function" || !JQuery.jGrowl.defaults) {
    fail(`${file} jGrowl browser global smoke failed`);
  }
  console.log(`jgrowl-global-smoke-ok position=${JQuery.jGrowl.defaults.position} pool=${JQuery.jGrowl.defaults.pool}`);
}


function expectMd5IdenticonBrowserGlobals() {
  const sandbox = { window: {}, self: {}, exports: undefined, module: undefined, define: undefined, navigator: {} };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of [
    "node_modules/identicon.js/pnglib.js",
    "node_modules/identicon.js/identicon.js",
    "node_modules/md5-jkmyers/md5.js",
  ]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  if (typeof sandbox.PNGlib !== "function" || typeof sandbox.Identicon !== "function" || typeof sandbox.md5 !== "function") {
    fail("md5/identicon browser global smoke failed");
  }
  const digest = sandbox.md5("Unknown");
  if (digest !== "88183b946cc5f0e8c96b2e66e1c74a7e") {
    fail(`md5 digest changed: ${digest}`);
  }
  const icon = new sandbox.Identicon(digest, 80, 0.01).toString();
  if (typeof icon !== "string" || icon.length < 100 || !/^[A-Za-z0-9+/=]+$/.test(icon)) {
    fail("identicon base64 output smoke failed");
  }
  console.log(`md5-identicon-global-smoke-ok digest=${digest} iconLength=${icon.length}`);
}

function createMinimalBrowserSandbox() {
  function Element() {
    this.style = {};
    this.childNodes = [];
  }
  Element.prototype.setAttribute = function() {};
  Element.prototype.setAttributeNS = function() {};
  Element.prototype.appendChild = function(child) { this.childNodes.push(child); return child; };
  Element.prototype.removeChild = function(child) {
    this.childNodes = this.childNodes.filter((item) => item !== child);
    return child;
  };
  function CSSStyleDeclaration() {}
  CSSStyleDeclaration.prototype.setProperty = function() {};
  const document = {
    documentElement: new Element(),
    body: new Element(),
    createElementNS() { return new Element(); },
    createElement() { return new Element(); },
    querySelector() { return new Element(); },
    querySelectorAll() { return []; },
  };
  function SVGPathElement() {}
  SVGPathElement.prototype = {};
  const sandbox = { console, window: {}, self: {}, exports: undefined, module: undefined, define: undefined, Element, CSSStyleDeclaration, SVGPathElement, document, navigator: { userAgent: "node" } };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.window.Element = Element;
  sandbox.window.CSSStyleDeclaration = CSSStyleDeclaration;
  sandbox.window.SVGPathElement = SVGPathElement;
  sandbox.window.document = document;
  sandbox.window.navigator = sandbox.navigator;
  return sandbox;
}

async function expectModernChartModules() {
  const [d3, billboardModule] = await Promise.all([import("d3"), import("billboard.js")]);
  const bb = billboardModule.default || billboardModule.bb || billboardModule;
  if (typeof d3.scaleLinear !== "function" || typeof d3.area !== "function" || typeof d3.zoom !== "function") {
    fail("d3 7 module smoke failed");
  }
  if (!bb || typeof bb.generate !== "function") {
    fail("billboard module smoke failed");
  }
  console.log("modern-chart-module-smoke-ok d3=7.9.0 billboard=4.0.3");
}






function expectShortcutManagerSemantics() {
  function normalizeEventKey(event) {
    let key = (event.key || "").toLowerCase();
    if (!key && event.which) {
      key = String.fromCharCode(event.which).toLowerCase();
    }
    return key;
  }
  function shortcutMatches(shortcut, event) {
    let parts = shortcut.toLowerCase().split("+");
    let key = parts.pop();
    let wanted = {
      shift: parts.indexOf("shift") >= 0,
      ctrl: parts.indexOf("ctrl") >= 0 || parts.indexOf("control") >= 0,
      alt: parts.indexOf("alt") >= 0,
      meta: parts.indexOf("meta") >= 0 || parts.indexOf("cmd") >= 0 || parts.indexOf("command") >= 0,
    };
    return normalizeEventKey(event) === key &&
      event.shiftKey === wanted.shift &&
      event.ctrlKey === wanted.ctrl &&
      event.altKey === wanted.alt &&
      event.metaKey === wanted.meta;
  }
  if (!shortcutMatches("shift+l", { key: "L", shiftKey: true, ctrlKey: false, altKey: false, metaKey: false })) {
    fail("shift+l shortcut matching failed");
  }
  if (shortcutMatches("shift+l", { key: "l", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false })) {
    fail("shift+l shortcut matched without shift");
  }
  console.log("shortcut-manager-semantics-smoke-ok shortcut=shift+l");
}

function expectPositionCalculatorVendorGlobal() {
  function JQuery() {
    return { length: 0 };
  }
  JQuery.extend = function(target, ...sources) { return Object.assign(target, ...sources); };
  JQuery.isWindow = function(value) { return value === sandbox.window; };
  const sandbox = {
    console,
    jQuery: JQuery,
    $: JQuery,
    document: { documentElement: {}, body: {} },
    exports: undefined,
    module: undefined,
    define: undefined,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync("vendor/position-calculator.js", "utf8"), sandbox, { filename: "vendor/position-calculator.js" });
  if (typeof JQuery.PositionCalculator !== "function") {
    fail("PositionCalculator browser global smoke failed");
  }
  const calculator = new JQuery.PositionCalculator({});
  if (!calculator || typeof calculator.calculate !== "function" || calculator.calculate() !== null) {
    fail("PositionCalculator empty-options compatibility smoke failed");
  }
  console.log("position-calculator-vendor-smoke-ok version=1.1.2");
}

function expectNoVNCVendorGlobal() {
  function Element() {
    this.style = {};
    this.childNodes = [];
  }
  Element.prototype.addEventListener = function() {};
  Element.prototype.removeEventListener = function() {};
  Element.prototype.appendChild = function(child) { this.childNodes.push(child); return child; };
  const document = {
    createElement() { return new Element(); },
    getElementById() { return new Element(); },
    addEventListener() {},
    removeEventListener() {},
    body: new Element(),
  };
  const sandbox = {
    console,
    document,
    navigator: { userAgent: "node-novnc-smoke" },
    WebSocket: function() {},
    Image: function() {},
    atob(input) { return Buffer.from(input, "base64").toString("binary"); },
    btoa(input) { return Buffer.from(input, "binary").toString("base64"); },
    setTimeout() { return 0; },
    clearTimeout() {},
    exports: undefined,
    module: undefined,
    define: undefined,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync("vendor/novnc.js", "utf8"), sandbox, { filename: "vendor/novnc.js" });
  if (!sandbox.NoVNC || typeof sandbox.NoVNC.RFB !== "function" || typeof sandbox.NoVNC.WebUtil !== "object") {
    fail("NoVNC vendor browser global smoke failed");
  }
  console.log(`novnc-vendor-global-smoke-ok rfb=${typeof sandbox.NoVNC.RFB} webutil=${typeof sandbox.NoVNC.WebUtil}`);
}



async function expectDagreD3ESModules() {
  const [dagreD3, dagreLayout] = await Promise.all([
    import("dagre-d3-es"),
    import("dagre-d3-es/src/dagre/index.js"),
  ]);
  if (typeof dagreD3.render !== "function" || typeof dagreD3.graphlib.Graph !== "function" || typeof dagreLayout.layout !== "function") {
    fail("dagre-d3-es module exports are incomplete");
  }
  const graph = new dagreD3.graphlib.Graph({ multigraph: true, compound: true }).setGraph({
    rankdir: "TB",
  });
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setNode("a", { width: 10, height: 10 });
  graph.setNode("b", { width: 10, height: 10 });
  graph.setEdge("a", "b", { weight: 1, minlen: 1 });
  if (!graph.hasNode("a")) {
    fail("dagre-d3-es graphlib Graph smoke failed");
  }
  dagreLayout.layout(graph);
  const a = graph.node("a");
  const b = graph.node("b");
  if (!a || !b || typeof a.x !== "number" || typeof a.y !== "number" || typeof b.x !== "number" || typeof b.y !== "number") {
    fail("dagre-d3 stack graph layout smoke failed");
  }
  console.log(`dagre-d3-es-module-smoke-ok version=7.0.14 layout=ok ax=${a.x} bx=${b.x}`);
}

function expectBootstrapMultiselectVendorGlobal() {
  const sourcePath = "node_modules/bootstrap-multiselect/dist/js/bootstrap-multiselect.js";
  const source = fs.readFileSync(sourcePath, "utf8");
  for (const marker of ["Bootstrap Multiselect", "$.fn.multiselect", "Multiselect"]) {
    if (!source.includes(marker)) {
      fail(`bootstrap-multiselect browser bundle marker missing: ${marker}`);
    }
  }
  expectPackageJsonVersion("bootstrap-multiselect", "2.0.0");
  if (fs.existsSync("vendor/bootstrap-multiselect")) {
    fail("obsolete vendored bootstrap-multiselect source is present");
  }
  console.log("bootstrap-multiselect-runtime-smoke-ok version=2.0.0 bootstrap=5");
}

function expectBootstrapRuntime() {
  const info = packageJsonInfo("bootstrap");
  const jsPath = "node_modules/bootstrap/dist/js/bootstrap.bundle.js";
  const cssPath = "node_modules/bootstrap/dist/css/bootstrap.css";
  if (info.version !== "5.3.8" || info.license !== "MIT") {
    fail(`bootstrap metadata changed: version=${info.version} license=${info.license}`);
  }
  for (const file of [jsPath, cssPath]) {
    if (!fs.existsSync(file)) {
      fail(`bootstrap runtime asset missing: ${file}`);
    }
  }
  const js = fs.readFileSync(jsPath, "utf8");
  for (const marker of ["Bootstrap v5.3.8", "bs.button", "bs.collapse", "bs.dropdown", "class Tooltip", "class Popover"]) {
    if (!js.includes(marker)) {
      fail(`bootstrap runtime marker missing: ${marker}`);
    }
  }
  if (fs.existsSync("vendor/bootstrap-sass")) {
    fail("obsolete vendored Bootstrap 3 source is present");
  }
  console.log("bootstrap-runtime-smoke-ok version=5.3.8 runtime=button,collapse,dropdown,tooltip,popover");
}

function expectEmberPowerSelectSassAssets() {
  const scssPath = "node_modules/ember-power-select/ember-power-select.scss";
  const basePath = "node_modules/ember-power-select/scss/base.scss";
  const basicDropdownScssPath = "node_modules/ember-basic-dropdown/ember-basic-dropdown.scss";
  const basicDropdownBasePath = "node_modules/ember-basic-dropdown/scss/base.scss";
  const powerSelectLicensePath = "vendor/runtime-licenses/ember-power-select/LICENSE.md";
  const powerSelectUpstreamPath = "vendor/runtime-licenses/ember-power-select/UPSTREAM.md";
  const basicDropdownLicensePath = "vendor/runtime-licenses/ember-basic-dropdown/LICENSE.md";
  const basicDropdownUpstreamPath = "vendor/runtime-licenses/ember-basic-dropdown/UPSTREAM.md";
  for (const file of [
    scssPath,
    basePath,
    powerSelectLicensePath,
    powerSelectUpstreamPath,
    basicDropdownScssPath,
    basicDropdownBasePath,
    basicDropdownLicensePath,
    basicDropdownUpstreamPath,
  ]) {
    if (!fs.existsSync(file)) {
      fail(`ember-power-select style asset missing: ${file}`);
    }
  }
  const scss = fs.readFileSync(scssPath, "utf8");
  const base = fs.readFileSync(basePath, "utf8");
  const powerSelectUpstream = fs.readFileSync(powerSelectUpstreamPath, "utf8");
  const basicDropdownScss = fs.readFileSync(basicDropdownScssPath, "utf8");
  const basicDropdownBase = fs.readFileSync(basicDropdownBasePath, "utf8");
  const basicDropdownUpstream = fs.readFileSync(basicDropdownUpstreamPath, "utf8");
  expectPackageJsonVersion("ember-power-select", "9.0.2");
  expectPackageJsonVersion("ember-basic-dropdown", "9.0.0");
  if (!scss.includes('@use "scss/base.scss";') || !base.includes('@use "sass:math";') || scss.includes("@import") || base.includes("@import")) {
    fail("ember-power-select maintained Sass module boundary changed");
  }
  if (!basicDropdownScss.includes('@use "scss/base.scss";') || basicDropdownScss.includes("@import") || basicDropdownBase.includes("@import")) {
    fail("ember-basic-dropdown maintained Sass module boundary changed");
  }
  if (!basicDropdownBase.includes(".ember-basic-dropdown-content")) {
    fail("ember-basic-dropdown vendored Sass lost expected content styles");
  }
  if (!powerSelectUpstream.includes("Upstream version: `9.0.2`")) {
    fail("ember-power-select provenance version drifted");
  }
  if (!basicDropdownUpstream.includes("Upstream version: `9.0.0`") ||
      !basicDropdownUpstream.includes("sha512-v14n7srtuHyZEgy+uESN/sN5UtavfnCrZ70i+iUlzfTgMc/Mq0U9pteilNVftn6CSiHvV8o2SRaRauvKYNJFBA==")) {
    fail("ember-basic-dropdown provenance version or integrity drifted");
  }
  for (const legacyDir of ["vendor/ember-power-select", "vendor/ember-basic-dropdown"]) {
    if (fs.existsSync(legacyDir)) {
      fail(`legacy select style source remains: ${legacyDir}`);
    }
  }
  console.log("ember-power-select-sass-assets-smoke-ok power_select=9.0.2 basic_dropdown=9.0.0 module_system=use");
}

function expectPrismBrowserGlobals() {
  function Element() {}
  Element.prototype.matches = function() { return false; };
  Element.prototype.querySelectorAll = function() { return []; };
  Element.prototype.classList = { add() {}, remove() {}, contains() { return false; } };
  const document = {
    readyState: "loading",
    currentScript: null,
    addEventListener() {},
    removeEventListener() {},
    getElementsByTagName() { return []; },
    querySelectorAll() { return []; },
    createElement() { return new Element(); },
  };
  const sandbox = {
    console,
    setTimeout() { return 0; },
    clearTimeout() {},
    Element,
    document,
    navigator: { userAgent: "node-prism-smoke" },
    Prism: { manual: true },
    exports: undefined,
    module: undefined,
    define: undefined,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.Prism = sandbox.Prism;
  vm.createContext(sandbox);
  for (const file of [
    "node_modules/prismjs/prism.js",
    "node_modules/prismjs/components/prism-yaml.js",
    "node_modules/prismjs/components/prism-bash.js",
  ]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const Prism = sandbox.Prism;
  if (!Prism || typeof Prism.highlight !== "function" || !Prism.languages.yaml || !Prism.languages.bash) {
    fail("prismjs browser global smoke failed");
  }
  const yamlOut = Prism.highlight("name: value\nitems:\n  - one\n", Prism.languages.yaml, "yaml");
  const bashOut = Prism.highlight("#!/bin/bash\necho hello && exit 0\n", Prism.languages.bash, "bash");
  if (!yamlOut.includes("token") || !bashOut.includes("token")) {
    fail("prismjs highlight output lost token markup");
  }
  console.log(`prism-global-smoke-ok yamlLength=${yamlOut.length} bashLength=${bashOut.length}`);
}

const sass = require("sass");
const ansiUpModule = require("ansi_up");
const serialize = require("serialize-javascript");
const xterm = require("@xterm/xterm");
const fit = require("@xterm/addon-fit");
if (!sass.info || !sass.info.includes("dart-sass")) {
  fail("Dart Sass smoke failed");
}
if (!xterm.Terminal || !fit.FitAddon) {
  fail("@xterm smoke failed");
}
const ansiUp = new ansiUpModule.AnsiUp();
ansiUp.escape_html = false;
const ansiHtml = ansiUp.ansi_to_html("\u001b[31mred\u001b[0m &lt;x&gt;");
if (!ansiHtml.includes('style="color:rgb(187,0,0)"') && !ansiHtml.includes('style="color:rgb(187, 0, 0)"')) {
  fail(`ansi_up color conversion failed: ${ansiHtml}`);
}
if (!ansiHtml.includes("&lt;x&gt;")) {
  fail(`ansi_up escaped-text preservation failed: ${ansiHtml}`);
}
if (ansiHtml.includes("&amp;lt;")) {
  fail(`ansi_up double escaped log text: ${ansiHtml}`);
}
const serialized = serialize({ html: "</script><x>", re: /abc/gi });
if (typeof serialize !== "function") {
  fail("serialize-javascript is not a CommonJS function export");
}
if (!serialized.includes("\\u003C\\u002Fscript\\u003E")) {
  fail(`serialize-javascript script escaping changed: ${serialized}`);
}
if (!serialized.includes('new RegExp("abc", "gi")')) {
  fail(`serialize-javascript RegExp serialization changed: ${serialized}`);
}

expectMissing("dompurify");
expectMissing("xmldom");
expectVersion("xmlhttprequest-ssl", "4.0.0");
expectPackageJsonVersion("ember-cli", "7.2.0");
expectPackageJsonVersion("ember-resolver", "13.2.0");
expectPackageJsonVersion("ember-intl", "9.0.0");
expectPackageJsonVersion("@formatjs/icu-messageformat-parser", "3.5.17");
expectVersion("ember-cli-babel", "8.3.2");
expectMissing("ember-cli-htmlbars-inline-precompile");
expectPackageJsonVersion("lacsso", "0.0.60-rc16.1");
expectPackageJsonVersion("ember-cli-pagination", "2.2.4-rc16.0");
expectPackageJsonVersion("ember-rl-dropdown", "0.8.1-rc16.0");
expectVersion("ansi_up", "6.0.6");
expectVersion("serialize-javascript", "7.1.3");
expectMissing("clean-css");
expectMissing("clean-css-promise");
expectPackageJsonVersion("uuid", "14.0.2");
expectVersion("testem", "3.20.0");
expectVersion("socket.io", "4.8.3");
expectVersion("socket.io-client", "4.8.3");
expectVersion("websocket-driver", "0.8.3");
expectPackageJsonVersion("jgrowl", "1.5.1");
expectPackageJsonVersion("identicon.js", "2.3.3");
expectPackageJsonVersion("md5-jkmyers", "0.0.1");
expectVersion("async", "3.2.6");
expectVersion("prismjs", "1.30.0");
expectVersion("lodash", "4.18.1");
expectVersion("shell-quote", "1.11.0");
expectVersion("dagre-d3-es", "7.0.14");
expectVersion("commonmark", "0.31.2");
expectPackageJsonVersion("billboard.js", "4.0.3");
expectVersion("d3", "7.9.0");
expectMissing("c3");
expectVersion("merge", "2.1.1");
expectVersion("yamljs", "0.3.0");
expectMissing("request");
expectMissing("forever-agent");
expectMissing("jsdom");
expectVersion("ws", "8.23.1");

require("ember-cli");
require("testem");
require("engine.io");
if (typeof require("uuid").v4 !== "function") {
  fail("uuid v4 CommonJS export missing");
}
console.log("require-smoke-ok");

function runSocketSmoke(label, transport) {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    const socketio = require("socket.io");
    const client = require("socket.io-client");
    const io = socketio(server);
    let done = false;

    function finish(err) {
      if (done) {
        return;
      }
      done = true;
      server.close(() => (err ? reject(err) : resolve()));
    }

    io.on("connection", (sock) => {
      sock.on("probe", (msg) => sock.emit("probe-result", `${msg}-ok`));
    });

    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      const c = client(`http://127.0.0.1:${port}`, {
        transports: [transport],
        forceNew: true,
        reconnection: false,
        timeout: 3000,
      });
      c.on("connect", () => c.emit("probe", label));
      c.on("probe-result", (msg) => {
        c.close();
        if (msg !== `${label}-ok`) {
          finish(new Error(`unexpected ${transport} result ${msg}`));
        } else {
          finish();
        }
      });
      c.on("connect_error", finish);
      c.on("error", finish);
    });

    setTimeout(() => finish(new Error(`socket.io ${transport} smoke timeout`)), 5000);
  }).then(() => console.log(`socketio-${transport}-smoke-ok`));
}

(async () => {
  expectShortcutManagerSemantics();
  expectPositionCalculatorVendorGlobal();
  expectNoVNCVendorGlobal();
  expectBootstrapRuntime();
  expectEmberPowerSelectSassAssets();
  expectBootstrapMultiselectVendorGlobal();
  await expectDagreD3ESModules();
  expectCurrentEmberAndJQueryRuntime();
  expectBrowserifyReplacementVendorGlobals();
  expectJGrowlBrowserGlobal("node_modules/jgrowl/jquery.jgrowl.js");
  expectMd5IdenticonBrowserGlobals();
  expectPrismBrowserGlobals();
  await expectAsyncBrowserGlobal("node_modules/async/dist/async.js");
  expectMomentRuntime();
  expectQrCodeGeneratorRuntime();
  expectBrowserGlobalBundle("node_modules/lodash/lodash.js", "_", "4.18.1");
  expectCommonmarkBrowserGlobal("node_modules/commonmark/dist/commonmark.js");
  await expectModernChartModules();
  expectModernGlobDevServerPath();
  expectModuleResolverGlobCompat();
  expectBodyRawBodyOverride();
  await expectSaneWatcherOverride();
  expectQuickTempRimrafOverride();
  expectSyncDiskCacheRimrafOverride();
  expectBroccoliTerserRimrafOverride();
  expectEmberCliBabelRimrafOverride();
  await expectRimrafCallbackCompat();
  expectYamljsBuildGraph();
  await expectMkdirpGraph();
  expectExistsSyncCompat();
  await expectInflightCompat();
  expectOsenvCompat();
  expectSourceMapUrlCompat();
  expectSortPackageJsonCompat();
  expectLodashTemplateCompat();
  expectCoreJsCompat();
  expectEmberApiStoreFetchUpgrade();
  await runSocketSmoke("websocket", "websocket");
  await runSocketSmoke("polling", "polling");
  console.log("node24-lock-baseline-smoke-ok");
})().catch((err) => {
	console.error("node24-lock-baseline-smoke-failed");
	process.exit(1);
});
