"""Supplement Trivy's browser lookup without converting unknown coverage to PASS.

Uses only Python's standard library. Raw OSV requests/responses and advisories
remain separate from coverage; no VEX or OS exception is applied here.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import sys
import tarfile
from urllib.parse import unquote, quote
from urllib.request import Request, urlopen

OSV = 'https://api.osv.dev/v1/'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def props(component):
    return {p['name']: p['value'] for p in component.get('properties', [])}


def flatten(items):
    for item in items:
        yield item
        yield from flatten(item.get('components', []))


def queries_for(sbom, identities):
    if sbom.get('bomFormat') != 'CycloneDX' or props(sbom.get('metadata', {})).get('pasturestack:phase') != 'runtime':
        raise ValueError('An independent browser runtime CycloneDX BOM is required')
    components = list(flatten(sbom.get('components', [])))
    refs = [c.get('bom-ref') for c in components]
    if not refs or None in refs or len(refs) != len(set(refs)):
        raise ValueError('Empty, missing or duplicate component reference')
    if identities.get('schemaVersion') != 1:
        raise ValueError('Unsupported identity-map schema')
    mapped = identities['components']
    if len({c['ref'] for c in mapped}) != len(mapped):
        raise ValueError('Duplicate vendor mapping')
    mapping = {c['ref']: c for c in mapped}
    queries, gaps, used = [], [], set()
    for c in components:
        if c.get('type') == 'file':
            continue
        if props(c).get('pasturestack:phase') == 'build':
            raise ValueError('Build components cannot enter runtime lookup')
        purl = unquote(c.get('purl', '').split('?', 1)[0].split('#', 1)[0])
        if purl.startswith('pkg:npm/'):
            name, version = purl[8:].rsplit('@', 1)
            if not name or not version:
                raise ValueError('Incomplete npm identity')
            queries.append({'ref': c['bom-ref'], 'kind': 'runtime-npm',
                            'query': {'package': {'ecosystem': 'npm', 'name': name}, 'version': version}})
            continue
        m = mapping.get(c['bom-ref'])
        if m is None:
            raise ValueError('Unreviewed vendor component: ' + c['bom-ref'])
        used.add(c['bom-ref'])
        fingerprint = props(c).get('pasturestack:source-set-sha256')
        if not re.fullmatch(r'[a-f0-9]{64}', fingerprint or '') or fingerprint != m['sourceSetSha256']:
            raise ValueError('Vendor fingerprint changed: ' + c['bom-ref'])
        if not m.get('upstreamEvidence') or not m.get('scope'):
            raise ValueError('Vendor provenance/scope is required')
        q = m.get('query')
        if q:
            if not (set(q) == {'commit'} and re.fullmatch(r'[a-f0-9]{40}', q['commit']) or
                    set(q) == {'package', 'version'} and q['package'].get('ecosystem') == 'npm' and
                    q['package'].get('name') and q['version']):
                raise ValueError('Unsupported vendor query')
            queries.append({'ref': c['bom-ref'], 'kind': m['kind'], 'query': q})
        else:
            gaps.append({'ref': c['bom-ref'], 'reason': m['remainingGap']})
        if m.get('remainingGap') and q:
            gaps.append({'ref': c['bom-ref'], 'reason': m['remainingGap']})
    if used != set(mapping):
        raise ValueError('Orphaned vendor mapping; review the current BOM')
    return queries, gaps


def verify_archive(sbom, archive):
    metadata = sbom['metadata']
    expected = props(metadata).get('pasturestack:archive-sha256')
    if not re.fullmatch(r'[a-f0-9]{64}', expected or '') or digest(archive.read_bytes()) != expected:
        raise ValueError('Archive does not match the browser BOM')
    expected_files = {}
    embedded = {}
    for parent in flatten(sbom['components']):
        children = parent.get('components', [])
        if any(c.get('bom-ref', '').startswith('embedded-source:') for c in children):
            names = {'include/' + name + '.js' for name in
                     ('util', 'webutil', 'websock', 'des', 'keysymdef', 'keyboard', 'input', 'display', 'jsunzip', 'rfb', 'keysym')}
            if (parent.get('bom-ref') != 'vendor:novnc' or len(children) != 11
                    or {c.get('bom-ref') for c in children} != {'embedded-source:novnc:' + name for name in names}):
                raise ValueError('Incomplete embedded source parent/composition')
            embedded.update({c['bom-ref']: c for c in children})
    for c in flatten(sbom['components']):
        if c.get('type') == 'file':
            if c.get('bom-ref', '').startswith('embedded-source:'):
                if (embedded.get(c.get('bom-ref')) is not c or c.get('components')
                        or props(c).get('pasturestack:embedded-source-container') != 'vendor:novnc'
                        or c.get('bom-ref') != 'embedded-source:novnc:' + c.get('name', '').removeprefix('vendor/novnc.js#')
                        or not c.get('name', '').startswith('vendor/novnc.js#include/')
                        or not re.fullmatch(r'[a-f0-9]{40}', props(c).get('pasturestack:upstream-source-commit', ''))
                        or len(c.get('hashes', [])) != 1 or c['hashes'][0].get('alg') != 'SHA-256'
                        or not re.fullmatch(r'[a-f0-9]{64}', c['hashes'][0].get('content', ''))):
                    raise ValueError('Unidentified embedded source file')
                continue
            if c.get('bom-ref') != 'file:' + c.get('name', ''):
                raise ValueError('Unidentified delivered file')
            hashes = [x['content'] for x in c.get('hashes', []) if x['alg'] == 'SHA-256']
            if len(hashes) != 1 or c['name'] in expected_files:
                raise ValueError('Missing/duplicate delivered-file hash')
            expected_files[c['name']] = hashes[0]
    actual, total = {}, 0
    with tarfile.open(archive, 'r:gz') as tar:
        for member in tar:
            path = PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts or not path.parts or len(path.parts) > 16:
                raise ValueError('Unsafe archive path')
            if member.isdir():
                continue
            total += member.size
            if not member.isfile() or member.size > 64 * 1024 * 1024 or total > 128 * 1024 * 1024 or len(actual) >= 1000:
                raise ValueError('Unexpected archive entry/size')
            if path.parts[0] != metadata['component']['version']:
                raise ValueError('Wrong archive version root')
            name = '/'.join(path.parts[1:])
            if name in actual:
                raise ValueError('Duplicate archive file')
            actual[name] = digest(tar.extractfile(member).read())
    if not expected_files or actual != expected_files:
        raise ValueError('Delivered file inventory/hash mismatch')
    return {'sha256': expected, 'verifiedFiles': len(actual)}


def request_json(endpoint, payload=None):
    raw = json.dumps(payload).encode() if payload is not None else None
    request = Request(OSV + endpoint, raw, {'Content-Type': 'application/json',
                      'User-Agent': 'PastureStack-browser-advisory-check'}, method='POST' if raw else 'GET')
    with urlopen(request, timeout=40) as response:
        data = response.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise ValueError('Oversized advisory response')
    return json.loads(data)


def lookup(queries, send, save):
    findings = []
    for offset in range(0, len(queries), 50):
        batch = queries[offset:offset + 50]
        payload = {'queries': [q['query'] for q in batch]}
        result = send('querybatch', payload)
        save('batch-%d' % offset, {'request': payload, 'response': result})
        if not isinstance(result.get('results'), list) or len(result['results']) != len(batch):
            raise ValueError('OSV batch response is incomplete')
        for q, page in zip(batch, result['results']):
            tokens, matches = set(), {}
            while True:
                if 'error' in page or not isinstance(page.get('vulns', []), list):
                    raise ValueError('OSV query failed: ' + q['ref'])
                for item in page.get('vulns', []):
                    if not re.fullmatch(r'[A-Za-z0-9_.-]+', item.get('id', '')):
                        raise ValueError('Invalid advisory ID')
                    matches[item['id']] = item
                token = page.get('next_page_token')
                if not token:
                    break
                if not isinstance(token, str) or token in tokens or len(tokens) >= 20:
                    raise ValueError('OSV pagination did not converge')
                tokens.add(token)
                request = dict(q['query'], page_token=token)
                page = send('query', request)
                save('page-%d-%d-%d' % (offset, batch.index(q), len(tokens)), {'request': request, 'response': page})
            findings += [{'ref': q['ref'], 'kind': q['kind'], 'advisoryId': ident,
                          'query': q['query']} for ident in sorted(matches)]
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('sbom', 'archive', 'identities', 'output'):
        parser.add_argument('--' + arg, type=Path, required=True)
    parser.add_argument('--require-complete', action='store_true')
    args = parser.parse_args()
    if args.output.exists() and any(args.output.iterdir()):
        raise ValueError('Use a new empty output directory; stale reports must not survive a failed run')
    args.output.mkdir(parents=True, exist_ok=True)
    raw = args.sbom.read_bytes()
    sbom = json.loads(raw)
    queries, gaps = queries_for(sbom, json.loads(args.identities.read_bytes()))
    artifact = verify_archive(sbom, args.archive)
    saved = {}

    def save(name, value):
        encoded = (json.dumps(value, indent=2, ensure_ascii=False) + '\n').encode()
        (args.output / (name + '.json')).write_bytes(encoded)
        saved[name + '.json'] = digest(encoded)

    matches = lookup(queries, request_json, save)
    ids = sorted({x['advisoryId'] for x in matches})
    with ThreadPoolExecutor(max_workers=4) as pool:
        advisories = list(pool.map(lambda ident: request_json('vulns/' + quote(ident, safe='')), ids))
    for ident, advisory in zip(ids, advisories):
        if advisory.get('id') != ident:
            raise ValueError('Advisory ID mismatch')
        save(ident, advisory)
    # Source inventory limitations remain open even when every query succeeds.
    limitations = props(sbom['metadata']).get('pasturestack:coverage-limitations')
    complete = not gaps and props(sbom['metadata']).get('pasturestack:coverage') == 'complete'
    result = {'schemaVersion': 1, 'checkedAt': datetime.now(timezone.utc).isoformat(),
              'sbomSha256': digest(raw), 'identityMapSha256': digest(args.identities.read_bytes()),
              'artifact': artifact, 'queryCount': len(queries), 'queries': queries,
              'findings': matches, 'rawFindingOccurrences': len(matches),
              'remainingGaps': gaps, 'inputInventoryLimitations': limitations,
              'fullCoverage': complete, 'rawEvidenceSha256': saved,
              'claimBoundary': 'An answered query is not proof of an exhaustive advisory index. '
                               'Related-upstream queries are not installed npm packages. '
                               'No findings are suppressed; no OS VEX is applied. '
                               'Source/inventory gaps are not closed by zero matches.'}
    save('coverage', result)
    print(json.dumps({k: result[k] for k in ('queryCount', 'rawFindingOccurrences', 'remainingGaps', 'fullCoverage')}))
    return 2 if args.require_complete and not complete else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print('BROWSER_ADVISORY_CHECK_FAILED: ' + str(error), file=sys.stderr)
        sys.exit(1)
