'use strict';

// Deterministic npm12 report shapes; no install, audit, registry, or build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { evaluateAudit, validateReviewedImports, readReviewedSources, npmInvocation, runAudit: actualRunAudit } = require('./check-ui-npm-audit');
const root = path.resolve(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const pending = JSON.parse(fs.readFileSync(path.join(root, 'docs/security/npm-vendor-pending.json'), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const now = new Date(pending.reviewedAt);
const reviewExpiry = new Date(pending.reviewUntil + 'T00:00:00Z');
const runAudit = (repoRoot, runner, platform = process.platform) => actualRunAudit(repoRoot, runner, platform, () => now);
const dependencyCounts = { prod: 8, dev: 1454, optional: 18, peer: 1, peerOptional: 0, total: 1477 };
test('lower-severity qualification binds every direct cause to verified source bytes without changing raw findings', () => {
  const {qualifyLowerAdvisories} = require('./check-ui-npm-audit');
  const packages=['node_modules/ember-cli/node_modules/minimatch'];
  const proof={status:'MINIMATCH_SOURCE_BACKPORT_VERIFIED',runtimePatch:false,
    archiveSha256:'592383262d3b5b6ac09372dcdd4306e90df73b5112020fa92a0968d5e3c65ae9',
    packages,cves:['CVE-2026-118764','CVE-2026-140006']};
  const audit={vulnerabilities:{minimatch:{severity:'moderate',nodes:packages,via:[{
    name:'minimatch',dependency:'minimatch',severity:'moderate',
    url:'https://github.com/advisories/GHSA-c859-jr93-m5j4',range:'>=7.4.0 <=11.0.7'}]}}};
  const before=JSON.stringify(audit), qualified=qualifyLowerAdvisories(audit,lock,proof);
  assert.equal(qualified.qualifiedMetaPackageCount,1);assert.equal(JSON.stringify(audit),before);
  for(const alter of [p=>p.archiveSha256='0'.repeat(64),p=>p.packages=[],p=>p.runtimePatch=true]) {
    const bad=clone(proof);alter(bad);assert.throws(()=>qualifyLowerAdvisories(audit,lock,bad));
  }
  const unknown=clone(audit);unknown.vulnerabilities.minimatch.via[0].url='https://github.com/advisories/GHSA-aaaa-bbbb-cccc';
  assert.throws(()=>qualifyLowerAdvisories(unknown,lock,proof),/UNREGISTERED/);
  const wrong=clone(audit);wrong.vulnerabilities.minimatch.nodes=['node_modules/minimatch'];
  assert.throws(()=>qualifyLowerAdvisories(wrong,lock,proof),/UNREGISTERED/);
});
const knownVia = {
  braces: [{ source: 1240992, name: 'braces', dependency: 'braces',
    title: 'braces vulnerable to stack-exhaustion denial of service through deeply nested patterns',
    url: pending.advisoryUrl, severity: 'high', cwe: ['CWE-674'],
    cvss: { score: 7.5, vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H' }, range: '<=3.0.3' }],
  micromatch: ['braces'],
  'findup-sync': ['micromatch'],
  'find-yarn-workspace-root': ['micromatch'],
  sane: ['micromatch'],
  broccoli: ['findup-sync', 'sane'],
  'ember-cli': ['broccoli', 'find-yarn-workspace-root', 'sane']
};
function report(withHigh = true, withModerate = false) {
  const vulnerabilities = {};
  if (withHigh) for (const [name, via] of Object.entries(knownVia)) vulnerabilities[name] = {
    name, severity: 'high', isDirect: name === 'ember-cli', via: clone(via),
    effects: Object.keys(knownVia).filter(n => knownVia[n].includes(name)), range: '*', nodes: ['node_modules/' + name],
    fixAvailable: { name: 'ember-cli', version: '3.3.0', isSemVerMajor: true }
  };
  if (withModerate) vulnerabilities['fast-uri'] = {
    name: 'fast-uri', severity: 'moderate', isDirect: false,
    via: [{ source: 1240091, name: 'fast-uri', dependency: 'fast-uri', title: 'Separate Moderate advisory',
      url: 'https://github.com/advisories/GHSA-hrr3-gc8f-f4qj', severity: 'moderate', cwe: ['CWE-178'],
      cvss: { score: 4.8, vectorString: null }, range: '>=3.0.0 <3.1.8' }],
    effects: [], range: '3.0.0 - 3.1.7', nodes: ['node_modules/fast-uri'], fixAvailable: true
  };
  return { auditReportVersion: 2, vulnerabilities,
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: withModerate ? 1 : 0, high: withHigh ? 7 : 0,
      critical: 0, total: (withHigh ? 7 : 0) + (withModerate ? 1 : 0) }, dependencies: clone(dependencyCounts) } };
}
function input(audit = report()) { return { audit, lock: clone(lock), pending: clone(pending), now, npmExitCode: audit.metadata.vulnerabilities.high ? 1 : 0 }; }
function fail(value, code) {
  const result = evaluateAudit(value);
  assert.equal(result.ok, false);
  assert.equal(result.outcome, 'FAIL_CLOSED');
  if (code) assert.equal(result.failureCode, code);
  return result;
}

test('clean High/Critical report passes without claiming zero Moderate or runtime unaffected', () => {
  const result = evaluateAudit(input(report(false, true)));
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'PASS_HIGH_CRITICAL_CLEAN');
  assert.equal(result.totals.moderate, 1);
  assert.equal(result.knownPending, null);
  assert.equal(result.runtimeNotAffectedClaim, false);
});
test('exact actual seven-node npm12 closure passes and keeps raw High plus separate Moderate', () => {
  const result = evaluateAudit(input(report(true, true)));
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'PASS_BUILD_VENDOR_PENDING');
  assert.equal(result.totals.high, 7);
  assert.equal(result.totals.moderate, 1);
  assert.equal(result.totals.critical, 0);
  assert.equal(result.knownPending.metavulnerabilityCount, 6);
  assert.equal(result.knownPending.upstreamPatchedVersion, null);
});
function mixedSeverityInput() {
  const value = input();
  value.audit.vulnerabilities['underscore.string'] = {
    name: 'underscore.string', severity: 'moderate', isDirect: false,
    via: [{ source: 99, name: 'underscore.string', dependency: 'underscore.string', title: 'Separate Moderate fixture',
      url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', severity: 'moderate', cwe: ['CWE-400'],
      cvss: { score: 5, vectorString: null }, range: '*' }],
    effects: ['broccoli'], range: '*', nodes: ['node_modules/underscore.string'], fixAvailable: false
  };
  value.audit.vulnerabilities.broccoli.via.push('underscore.string');
  value.audit.metadata.vulnerabilities.moderate++;
  value.audit.metadata.vulnerabilities.total++;
  return value;
}
test('reviewed High meta retains independent Moderate branches without expanding the High exception', () => {
  const result = evaluateAudit(mixedSeverityInput());
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'PASS_BUILD_VENDOR_PENDING');
  assert.equal(result.totals.high, 7);
  assert.equal(result.totals.moderate, 1);
  assert.equal(result.knownPending.metavulnerabilityCount, 6);
});
test('mixed-severity branches still require actual lock edges and reject a newly promoted High', () => {
  const edge = mixedSeverityInput();
  edge.audit.vulnerabilities.sane.via.push('underscore.string');
  fail(edge, 'METAVULNERABILITY_LOCK_EDGE_MISMATCH');
  const promoted = mixedSeverityInput();
  promoted.audit.vulnerabilities['underscore.string'].severity = 'high';
  promoted.audit.metadata.vulnerabilities.moderate--;
  promoted.audit.metadata.vulnerabilities.high++;
  fail(promoted, 'UNREVIEWED_HIGH_NODE');
});
test('lower-severity paths alone cannot manufacture a reviewed High cause', () => {
  const value = mixedSeverityInput();
  value.audit.vulnerabilities.broccoli.via = ['underscore.string'];
  fail(value, 'HIGH_WITHOUT_REVIEWED_CAUSE');
});
test('a direct Moderate on a reviewed node stays raw Moderate, while a new direct High is refused', () => {
  const value = input();
  const moderate = { ...value.audit.vulnerabilities.braces.via[0], source: 99,
    url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', severity: 'moderate' };
  value.audit.vulnerabilities.braces.via.push(moderate);
  assert.equal(evaluateAudit(value).ok, true);
  moderate.severity = 'high';
  fail(value, 'UNREVIEWED_DIRECT_ADVISORY');
});
test('unknown High or extra direct advisory cannot borrow the known package name', () => {
  const value = input();
  value.audit.vulnerabilities.braces.via[0].url = 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc';
  fail(value, 'UNREVIEWED_DIRECT_ADVISORY');
  const extra = input();
  extra.audit.vulnerabilities.braces.via.push({ ...extra.audit.vulnerabilities.braces.via[0], source: 99,
    url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' });
  fail(extra, 'UNREVIEWED_DIRECT_ADVISORY');
});
test('Critical always blocks, including a known advisory promoted to Critical', () => {
  const value = input();
  value.audit.vulnerabilities.braces.severity = 'critical';
  value.audit.metadata.vulnerabilities.high--;
  value.audit.metadata.vulnerabilities.critical++;
  assert.equal(fail(value, 'CRITICAL_VULNERABILITY').totals.critical, 1);
});

test('a Moderate wrapper cannot conceal a High or Critical direct or meta advisory', () => {
  for (const severity of ['high', 'critical']) {
    const value = input(report(true, true));
    value.audit.vulnerabilities['fast-uri'].via[0].severity = severity;
    fail(value, 'AUDIT_SEVERITY_INCONSISTENT');
  }
  const meta = input(report(true, true));
  meta.audit.vulnerabilities['fast-uri'].via = ['braces'];
  fail(meta, 'AUDIT_SEVERITY_INCONSISTENT');
});
test('version, resolved URL, integrity, and dev flag changes each invalidate exact node review', () => {
  for (const [key, val] of [['version', '3.0.4'], ['resolved', 'https://example.invalid/braces.tgz'],
    ['integrity', 'sha512-different'], ['dev', false]]) {
    const value = input(); value.lock.packages['node_modules/braces'][key] = val;
    fail(value, 'LOCK_NODE_REVIEW_MISMATCH');
  }
});
test('root version changes do not stale unchanged dependency review', () => {
  const value = input(); value.lock.packages[''].version = '1.6.999';
  assert.equal(evaluateAudit(value).ok, true);
});
test('production reachability or shipped node blocks publication boundary', () => {
  const value = input(); value.lock.packages[''].dependencies.braces = '3.0.3';
  fail(value, 'PENDING_NODE_SHIPPED');
  const shipped = input(); shipped.pending.shippedNodes = ['node_modules/braces'];
  fail(shipped, 'PENDING_POLICY_INVALID');
});
test('additional braces major/node, consumer closure, or changed edge rejects rather than broadening exception', () => {
  const value = input(); value.lock.packages['node_modules/other/node_modules/braces'] = clone(value.lock.packages['node_modules/braces']);
  fail(value, 'BRACES_NODE_MISMATCH');
  const consumer = input(); consumer.lock.packages['node_modules/other'] = { dev: true, version: '1.0.0', dependencies: { braces: '^3.0.3' } };
  fail(consumer, 'LOCK_CLOSURE_REVIEW_MISMATCH');
  const edge = input(); edge.lock.packages['node_modules/micromatch'].dependencies.braces = '*';
  fail(edge, 'LOCK_EDGE_REVIEW_MISMATCH');
});
test('all meta branches must resolve actual lock dependencies and exact advisory', () => {
  const value = input(); value.audit.vulnerabilities.broccoli.via.push('braces');
  fail(value, 'METAVULNERABILITY_LOCK_EDGE_MISMATCH');
  const missing = input(); missing.audit.vulnerabilities.micromatch.via = ['missing-package'];
  fail(missing, 'AUDIT_VIA_REFERENCE_INVALID');
});
test('meta cycle rejects even when synthetic lock graph supplies that edge', () => {
  const value = input();
  value.lock.packages['node_modules/braces'].dependencies.micromatch = '^4.0.8';
  value.pending.edges.push({ from: 'node_modules/braces', to: 'node_modules/micromatch', spec: '^4.0.8' });
  value.audit.vulnerabilities.braces.via = ['micromatch'];
  fail(value, 'METAVULNERABILITY_CYCLE');
});
test('missing closure node or inconsistent effects cannot manufacture a complete pending decision', () => {
  const value = input(); delete value.audit.vulnerabilities['ember-cli'];
  for (const v of Object.values(value.audit.vulnerabilities)) v.effects = v.effects.filter(n => n !== 'ember-cli');
  value.audit.metadata.vulnerabilities.high--; value.audit.metadata.vulnerabilities.total--;
  fail(value, 'AUDIT_HIGH_CLOSURE_INCOMPLETE');
  const effects = input(); effects.audit.vulnerabilities.braces.effects = [];
  fail(effects, 'AUDIT_METAVULNERABILITY_EFFECTS_MISMATCH');
});
test('review expiration boundary is UTC and future/invalid dates reject', () => {
  for (const at of [reviewExpiry, reviewExpiry.getTime() + 86400000, now.getTime() - 1, 'invalid']) {
    const value = input(); value.now = new Date(at); fail(value, 'PENDING_REVIEW_EXPIRED_OR_INVALID');
  }
});

test('withdrawal evidence is required without rewriting raw High severity or claiming a patch', () => {
  for (const patch of [{advisoryStatus:'active'}, {advisoryWithdrawnAt:null}, {upstreamLatestVersion:'3.0.4'}, {officialStatusSources:[]}]) {
    const value=input();Object.assign(value.pending,patch);fail(value,'PENDING_OFFICIAL_STATUS_INVALID');
  }
  const value=input(), result=evaluateAudit(value);
  assert.equal(result.totals.high,7);
  assert.equal(result.knownPending.upstreamPatchedVersion,null);
  assert.equal(value.audit.vulnerabilities.braces.severity,'high');
});

test('review passes the last millisecond before expiry and runner refuses expiry before npm', () => {
  const before = input(); before.now = new Date(reviewExpiry.getTime() - 1);
  assert.equal(evaluateAudit(before).ok, true);
  let calls = 0;
  const result = actualRunAudit(root, () => { calls++; }, 'linux', () => reviewExpiry);
  assert.equal(calls, 0);
  assert.equal(result.failureCode, 'PENDING_REVIEW_EXPIRED_OR_INVALID');
});

test('an audit crossing the review deadline fails after the npm response', () => {
  let current = new Date(reviewExpiry.getTime() - 1);
  let calls = 0;
  const result = actualRunAudit(root, () => {
    if (++calls === 1) return { status: 0, stdout: '12.0.2\n' };
    current = new Date(reviewExpiry.getTime() + 1000);
    return { status: 1, stdout: JSON.stringify(report()) };
  }, 'linux', () => current);
  assert.equal(calls, 2);
  assert.equal(result.failureCode, 'PENDING_REVIEW_EXPIRED_OR_INVALID');
});
test('npm error, malformed report, unknown shape, missing metadata and bad totals reject safely', () => {
  const error = input(); error.audit.error = { summary: 'secret-stderr-marker' }; fail(error, 'NPM_AUDIT_SHAPE_OR_ERROR');
  const shape = input(); shape.audit.auditReportVersion = 1; fail(shape, 'NPM_AUDIT_SHAPE_OR_ERROR');
  const meta = input(); delete meta.audit.metadata; fail(meta, 'NPM_AUDIT_SHAPE_OR_ERROR');
  const extra = input(); extra.audit.vulnerabilities.braces.unknown = true; fail(extra, 'NPM_VULNERABILITY_SHAPE_INVALID');
  const totals = input(); totals.audit.metadata.vulnerabilities.high = 0; totals.audit.metadata.vulnerabilities.total = 0;
  fail(totals, 'NPM_AUDIT_TOTALS_MISMATCH');
});
test('npm non-audit failures and inconsistent exit status never become allowed pending', () => {
  for (const status of [null, 2, 127, 0]) { const value = input(); value.npmExitCode = status; fail(value, 'NPM_EXIT_OR_NETWORK_ERROR'); }
});
test('main runner truly selects high JSON audit once, never install/fix, and emits no raw stderr/error', () => {
  for (const platform of ['linux', 'win32']) {
   let calls = 0;
   const result = runAudit(root, (command, args, options) => {
    calls++;
    assert.deepEqual({ command, args }, npmInvocation(platform, calls === 1));
    assert.equal(options.shell, false);
    assert.equal(options.cwd, root);
    assert.equal(args.includes('fix'), false);
    if (calls === 1) return { status: 0, stdout: '12.0.2\n' };
    return { status: 1, stdout: JSON.stringify(report()), stderr: 'private stderr marker' };
   }, platform);
   assert.equal(calls, 2, JSON.stringify(result)); assert.equal(result.ok, true);
   assert.equal(JSON.stringify(result).includes('private'), false);
  }
});
test('runner malformed JSON, network errors and thrown process errors are finite safe codes with no retry', () => {
  for (const returned of [{ status: 1, stdout: 'secret invalid body' },
    { status: 1, stdout: JSON.stringify({ error: { code: 'ENOTFOUND', detail: 'secret' } }) },
    { status: null, error: new Error('secret network failure'), stdout: '' }]) {
    let calls = 0;
    const result = runAudit(root, () => { calls++; return calls === 1 ? { status: 0, stdout: '12.0.2\n' } : returned; });
    assert.equal(calls, 2, JSON.stringify(result)); assert.equal(result.ok, false);
    assert.equal(JSON.stringify(result).includes('secret'), false);
  }
  let calls = 0;
  const result = runAudit(root, () => { calls++; throw new Error('secret thrown failure'); });
  assert.equal(calls, 1, JSON.stringify(result)); assert.equal(result.failureCode, 'NPM_PROCESS_ERROR');
  let auditCalls = 0;
  const auditThrow = runAudit(root, () => {
    auditCalls++;
    if (auditCalls === 1) return { status: 0, stdout: '12.0.2\n' };
    throw new Error('secret audit thrown failure');
  });
  assert.equal(auditCalls, 2); assert.equal(auditThrow.failureCode, 'NPM_PROCESS_ERROR');
});

test('npm version failures stop before audit on both platforms without retry or raw output', () => {
  for (const platform of ['linux', 'win32']) for (const returned of [null,
    { status: 1, stdout: '12.0.2' }, { status: 0, stdout: '11.0.0' },
    { status: 0, stdout: '12.0.2 secret additional output' }, { status: 0 },
    { status: 0, stdout: '12.0.2', signal: 'SIGTERM' },
    { status: 0, stdout: '12.0.2', error: new Error('secret process failure') }]) {
    let calls = 0;
    const result = runAudit(root, () => { calls++; return returned; }, platform);
    assert.equal(calls, 1); assert.equal(result.failureCode, 'NPM_VERSION_REQUIRED');
    assert.equal(JSON.stringify(result).includes('secret'), false);
  }
});

test('npm command mapping is literal and never probes APPDATA or executable metadata paths', () => {
  assert.deepEqual(npmInvocation('linux', true), { command: 'npm', args: ['--version'] });
  assert.deepEqual(npmInvocation('linux'), { command: 'npm', args: ['audit', '--audit-level=high', '--json'] });
  assert.deepEqual(npmInvocation('win32', true), { command: 'cmd.exe', args: ['/d', '/s', '/c', 'npm --version'] });
  assert.deepEqual(npmInvocation('win32'), { command: 'cmd.exe', args: ['/d', '/s', '/c', 'npm audit --audit-level=high --json'] });
  const saved = process.env.APPDATA;
  const oldExists = fs.existsSync;
  try {
    fs.existsSync = () => { throw new Error('Environment executable path must not be probed'); };
    for (const value of ['../../outside', 'C:\\untrusted\\npm & injected', '']) {
      process.env.APPDATA = value;
      let calls = 0;
      const result = runAudit(root, (command, args) => {
        calls++;
        assert.deepEqual({ command, args }, npmInvocation('win32', calls === 1));
        return calls === 1 ? { status: 0, stdout: '12.0.2\n' } : { status: 1, stdout: JSON.stringify(report()) };
      }, 'win32');
      assert.equal(calls, 2); assert.equal(result.ok, true);
    }
  } finally {
    fs.existsSync = oldExists;
    if (saved === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = saved;
  }
});

test('Windows launcher and npm skip implicit cwd while synchronous environment ownership is restored', () => {
  const saved = process.env.NoDefaultCurrentDirectoryInExePath;
  try {
    for (const previous of [undefined, '', 'existing-value']) for (const failure of ['none', 'version', 'audit']) {
      if (previous === undefined) delete process.env.NoDefaultCurrentDirectoryInExePath;
      else process.env.NoDefaultCurrentDirectoryInExePath = previous;
      let calls = 0;
      const result = runAudit(root, () => {
        calls++;
        assert.equal(process.env.NoDefaultCurrentDirectoryInExePath, '1');
        if ((calls === 1 && failure === 'version') || (calls === 2 && failure === 'audit')) throw new Error('safe synthetic failure');
        return calls === 1 ? { status: 0, stdout: '12.0.2\n' } : { status: 1, stdout: JSON.stringify(report()) };
      }, 'win32');
      assert.equal(process.env.NoDefaultCurrentDirectoryInExePath, previous);
      assert.equal(calls, failure === 'version' ? 1 : 2);
      assert.equal(result.ok, failure === 'none');
      if (failure !== 'none') assert.equal(result.failureCode, 'NPM_PROCESS_ERROR');
    }
  } finally {
    if (saved === undefined) delete process.env.NoDefaultCurrentDirectoryInExePath;
    else process.env.NoDefaultCurrentDirectoryInExePath = saved;
  }
});
test('reviewed runtime import boundary refuses every pending consumer while exact Ember build entry is allowed', () => {
  const sources = { 'ember-cli-build.js': "var EmberApp = require('ember-cli/lib/broccoli/ember-app');",
    'app/app.js': "import App from '@ember/application';", 'vendor/example.js': 'const braces = [1, 2];' };
  assert.doesNotThrow(() => validateReviewedImports(sources, pending));
  for (const node of pending.nodes) {
    const name = node.path.slice('node_modules/'.length);
    for (const content of ["import x from '" + name + "';", "require('" + name + "/index.js');",
      "import('" + name + "');", "app.import('node_modules/" + name + "/index.js');"]) {
      assert.throws(() => validateReviewedImports({ ...sources, 'app/changed.js': content }, pending),
        { message: 'PENDING_NODE_BROWSER_IMPORT' });
    }
  }
  assert.throws(() => validateReviewedImports({ ...sources, 'ember-cli-build.js': "app.import('node_modules/braces/index.js');" }, pending),
    { message: 'PENDING_NODE_BROWSER_IMPORT' });
});

test('cold-installed addon node_modules are audited packages, while owned source symlinks remain blocked', () => {
  const entry = (name, kind) => ({ name, isDirectory: () => kind === 'dir',
    isFile: () => kind === 'file', isSymbolicLink: () => kind === 'link' });
  const tree = { app: [entry('app.js', 'file')], config: [],
    vendor: [entry('lacsso', 'dir')],
    'vendor/lacsso': [entry('index.js', 'file'), entry('node_modules', 'dir')],
    'vendor/lacsso/node_modules': [entry('.bin', 'dir')],
    'vendor/lacsso/node_modules/.bin': [entry('rimraf', 'link')] };
  const visited = [];
  const io = { readFileSync: () => '', readdirSync: file => {
    const relative = path.relative(root, file).split(path.sep).join('/');
    visited.push(relative); return tree[relative];
  } };
  const sources = readReviewedSources(root, io);
  assert.deepEqual(Object.keys(sources), ['ember-cli-build.js', 'app/app.js', 'vendor/lacsso/index.js']);
  assert.equal(visited.includes('vendor/lacsso/node_modules'), false);
  tree['vendor/lacsso'].push(entry('source.js', 'link'));
  assert.throws(() => readReviewedSources(root, io), { message: 'BROWSER_SOURCE_SYMLINK_UNREVIEWED' });
  tree['vendor/lacsso'].pop();
  tree.app.push(entry('node_modules', 'dir'));
  assert.throws(() => readReviewedSources(root, io), { message: 'BROWSER_SOURCE_DEPENDENCY_BOUNDARY_INVALID' });
  tree.app.pop();
  tree['vendor/lacsso'][1] = entry('node_modules', 'link');
  assert.throws(() => readReviewedSources(root, io), { message: 'BROWSER_SOURCE_SYMLINK_UNREVIEWED' });
});


// Public npm12 primary report fixtures, not the failed CI run bytes. Complete
// original-parser RED evidence stays with the capture receipts; these portable
// cases exercise the current policy with the exact raw report structures.
{
const { createHash } = require('node:crypto');
const candidate = require('./check-ui-npm-audit');
const fixtureRoot = path.join(__dirname, 'fixtures/npm-audit');
const captured = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'captures-and-lock-projection.json'), 'utf8'));
function input(patched = true) {
  const selected = captured.captures[patched ? 'after' : 'before'];
  const bytes = fs.readFileSync(path.join(fixtureRoot, selected.rawFile));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), selected.rawSha256);
  const lock = clone(captured.lock);
  if (patched) Object.assign(lock.packages['node_modules/follow-redirects'], captured.patchedFollowRedirectsNode);
  // Retain historical raw bytes/time; evaluate their report shape against the
  // current short review only when its exact dependency closure is unchanged.
  assert.deepEqual(pending.nodes, captured.pending.nodes);
  assert.deepEqual(pending.edges, captured.pending.edges);
  return {audit: JSON.parse(bytes), lock, pending: clone(pending),
    now: new Date(pending.reviewedAt), npmExitCode: selected.npmExitCode};
}
const rejected = (value, code) => {
  const result = candidate.evaluateAudit(value);
  assert.equal(result.ok, false); assert.equal(result.outcome, 'FAIL_CLOSED'); assert.equal(result.failureCode, code);
};

test('captured primary raw still blocks the fixable unregistered High after normalization', () => {
  const value = input(false);
  assert.equal(value.audit.vulnerabilities['follow-redirects'].fixAvailable, true);
  rejected(value, 'UNREVIEWED_HIGH_NODE');
});

test('official patched-lock raw passes clean High/Critical without mutating raw Moderate or claiming runtime unaffected', () => {
  const value = input(), before = JSON.stringify(value.audit);
  const result = candidate.evaluateAudit(value);
  assert.equal(result.ok, true); assert.equal(result.outcome, 'PASS_HIGH_CRITICAL_CLEAN');
  assert.deepEqual(result.totals, value.audit.metadata.vulnerabilities);
  assert.equal(result.totals.high, 0); assert.equal(result.totals.critical, 0); assert.equal(result.totals.moderate, 63);
  assert.equal(result.knownPending, null); assert.equal(result.runtimeNotAffectedClaim, false);
  assert.equal(JSON.stringify(value.audit), before);
});

test('stable exact normalization removes repeated meta and identical objects while retaining different source and range', () => {
  const value = input(), via = value.audit.vulnerabilities.glob.via;
  const objects = via.filter(item => typeof item === 'object');
  assert.equal(objects.length, 2); assert.equal(objects[0].url, objects[1].url);
  assert.notEqual(objects[0].source, objects[1].source); assert.notEqual(objects[0].range, objects[1].range);
  assert.equal(candidate.exactVia(via).filter(item => typeof item === 'object').length, 2);
  const reordered = Object.fromEntries(Object.entries(objects[0]).reverse());
  assert.deepEqual(candidate.exactVia(['glob', 'glob', objects[0], reordered, objects[1]]), ['glob', objects[0], objects[1]]);
});

test('alias identity requires actual lock package name plus the exact declared npm alias edge', () => {
  for (const alter of [
    value => { value.lock.packages['node_modules/glob-real'].name = 'different-package'; },
    value => { value.lock.packages['node_modules/glob'].dependencies['glob-real'] = 'npm:different-package@13.0.6'; },
    value => { delete value.lock.packages['node_modules/glob'].dependencies['glob-real']; },
  ]) {
    const value = input(); alter(value); rejected(value, 'AUDIT_NODE_LOCK_MISMATCH');
  }
});

test('calculated advisory digest and range must match the real npm12 alias derivation', () => {
  for (const alter of [
    via => { via.source = 'A'.repeat(86) + '=='; },
    via => { via.range = '>=9'; },
    via => { via.title += ' changed'; },
  ]) {
    const value = input(), via = value.audit.vulnerabilities.glob.via.find(item => typeof item.source === 'string');
    alter(via); rejected(value, 'AUDIT_ADVISORY_SHAPE_INVALID');
  }
});

test('null-url calculated meta requires its real alias implementation-to-child lock edge', () => {
  const value = input(); delete value.lock.packages['node_modules/rimraf-real'].dependencies.glob;
  rejected(value, 'AUDIT_ADVISORY_SHAPE_INVALID');
  const unknown = input(); unknown.audit.vulnerabilities.rimraf.via[0].title = 'Unknown metadata';
  rejected(unknown, 'AUDIT_ADVISORY_SHAPE_INVALID');
});

test('npm12 nested child alias metadata retains severity and exact lock binding', () => {
  const value = input();
  const h = (name, source) => createHash('sha512').update(JSON.stringify([name, source])).digest('base64');
  const direct = value.audit.vulnerabilities.glob.via.find(v => v && Number.isSafeInteger(v.source));
  const meta = value.audit.vulnerabilities.rimraf.via.find(v => v && typeof v === 'object' && v.url === null);
  assert.ok(direct); assert.ok(meta);
  meta.source = h('rimraf', h('glob', h('glob', direct.source)));
  assert.equal(candidate.evaluateAudit(value).ok, true);
  meta.source = h('rimraf', h('glob', h('glob', h('glob', direct.source))));
  rejected(value, 'AUDIT_ADVISORY_SHAPE_INVALID');
});

test('unknown advisory keys and arbitrary null source entries remain fail closed', () => {
  const value = input(); value.audit.vulnerabilities.glob.via[0].unexpected = true;
  rejected(value, 'AUDIT_ADVISORY_SHAPE_INVALID');
  const malformed = input(); malformed.audit.vulnerabilities.glob.via.push(null);
  rejected(malformed, 'AUDIT_ADVISORY_SHAPE_INVALID');
});

test('Critical still blocks first and a newly promoted unregistered High cannot borrow alias normalization', () => {
  const critical = input(); critical.audit.vulnerabilities.glob.severity = 'critical';
  critical.audit.metadata.vulnerabilities.moderate--; critical.audit.metadata.vulnerabilities.critical++;
  rejected(critical, 'CRITICAL_VULNERABILITY');
  const high = input(); high.audit.vulnerabilities['follow-redirects'] = input(false).audit.vulnerabilities['follow-redirects'];
  high.audit.metadata.vulnerabilities.high++; high.audit.metadata.vulnerabilities.total++; high.npmExitCode = 1;
  rejected(high, 'UNREVIEWED_HIGH_NODE');
});

test('a Moderate wrapper still cannot hide a higher severity direct advisory', () => {
  const value = input(); value.audit.vulnerabilities.glob.via[0].severity = 'high';
  rejected(value, 'AUDIT_SEVERITY_INCONSISTENT');
});

test('review expiry, patched-version policy mutation and npm exit consistency keep their original gates', () => {
  const expired = input(); expired.now = reviewExpiry;
  rejected(expired, 'PENDING_REVIEW_EXPIRED_OR_INVALID');
  const policy = input(); policy.pending.upstreamPatchedVersion = '1.16.2';
  rejected(policy, 'PENDING_POLICY_INVALID');
  const status = input(); status.npmExitCode = 1;
  rejected(status, 'NPM_EXIT_OR_NETWORK_ERROR');
});
}
