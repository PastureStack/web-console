"""Focused regressions for browser lookup, unknown coverage and artifact binding."""
import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('scan', Path(__file__).with_name('scan-browser-advisories.py'))
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)


def fixture():
    sbom = {'bomFormat': 'CycloneDX', 'metadata': {'properties': [
        {'name': 'pasturestack:phase', 'value': 'runtime'},
        {'name': 'pasturestack:coverage', 'value': 'incomplete'}]},
        'components': [{'bom-ref': 'npm:a', 'type': 'library', 'purl': 'pkg:npm/%40scope/a@1.2.3'},
                       {'bom-ref': 'vendor:x', 'type': 'data', 'properties': [
                           {'name': 'pasturestack:source-set-sha256', 'value': 'a' * 64}]}]}
    identity = {'schemaVersion': 1, 'components': [{'ref': 'vendor:x', 'sourceSetSha256': 'a' * 64,
        'scope': 'static font', 'upstreamEvidence': ['https://example.org/upstream'],
        'remainingGap': 'No supported advisory ecosystem'}]}
    return sbom, identity


class BrowserAdvisories(unittest.TestCase):
    def test_incomplete_coverage_cannot_pass_full_acceptance(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            sbom, mapping = fixture()
            for name, value in [('sbom', sbom), ('map', mapping)]:
                (root / name).write_text(json.dumps(value))
            args = ['check', '--sbom', str(root / 'sbom'), '--archive', str(root / 'archive'),
                    '--identities', str(root / 'map'), '--output', str(root / 'report'), '--require-complete']
            with patch('sys.argv', args), patch.object(scan, 'verify_archive', return_value={'verifiedFiles': 1}), \
                    patch.object(scan, 'request_json', return_value={'results': [{}]}), patch('sys.stdout', new=io.StringIO()):
                self.assertEqual(scan.main(), 2)
            report = json.loads((root / 'report/coverage.json').read_text())
            self.assertFalse(report['fullCoverage'])
            self.assertEqual(report['rawFindingOccurrences'], 0)

    def test_stale_success_directory_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'coverage.json').write_text('{"fullCoverage":true}')
            args = ['check', '--sbom', 'unused', '--archive', 'unused', '--identities', 'unused', '--output', str(root)]
            with patch('sys.argv', args), self.assertRaisesRegex(ValueError, 'stale reports'):
                scan.main()

    def test_runtime_npm_and_unknown_font_are_distinct(self):
        q, gaps = scan.queries_for(*fixture())
        self.assertEqual(q[0]['query'], {'package': {'ecosystem': 'npm', 'name': '@scope/a'}, 'version': '1.2.3'})
        self.assertEqual(len(q), 1)
        self.assertEqual(gaps[0]['ref'], 'vendor:x')

    def test_changed_vendor_fails_instead_of_reusing_review(self):
        sbom, mapping = fixture()
        sbom['components'][1]['properties'][0]['value'] = 'b' * 64
        with self.assertRaisesRegex(ValueError, 'fingerprint changed'):
            scan.queries_for(sbom, mapping)

    def test_unmapped_new_vendor_fails(self):
        sbom, mapping = fixture()
        sbom['components'].append({'type': 'library', 'bom-ref': 'vendor:new'})
        with self.assertRaisesRegex(ValueError, 'Unreviewed'):
            scan.queries_for(sbom, mapping)

    def test_orphan_mapping_fails(self):
        sbom, mapping = fixture()
        sbom['components'].pop()
        with self.assertRaisesRegex(ValueError, 'Orphaned'):
            scan.queries_for(sbom, mapping)

    def test_duplicate_refs_fail(self):
        sbom, mapping = fixture()
        sbom['components'].append(copy.deepcopy(sbom['components'][0]))
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            scan.queries_for(sbom, mapping)

    def test_related_upstream_is_not_installed_package(self):
        sbom, mapping = fixture()
        mapping['components'][0].update(kind='related-upstream-npm',
            query={'package': {'ecosystem': 'npm', 'name': 'bootstrap'}, 'version': '3.4.1'})
        q, gaps = scan.queries_for(sbom, mapping)
        self.assertEqual(q[1]['kind'], 'related-upstream-npm')
        self.assertEqual(len(gaps), 1)
        self.assertNotIn('purl', sbom['components'][1])

    def test_incomplete_batch_is_error_not_zero_findings(self):
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            scan.lookup([{'ref': 'a', 'query': {}, 'kind': 'runtime-npm'}],
                        lambda *args: {'results': []}, lambda *args: None)

    def test_network_failure_propagates(self):
        def unavailable(*args):
            raise TimeoutError('OSV unavailable')
        with self.assertRaises(TimeoutError):
            scan.lookup([{'ref': 'a', 'query': {}, 'kind': 'runtime-npm'}], unavailable, lambda *args: None)

    def test_pages_preserve_all_findings_and_raw_responses(self):
        pages = iter([{'results': [{'vulns': [{'id': 'GHSA-one'}], 'next_page_token': 'next'}]},
                      {'vulns': [{'id': 'GHSA-two'}]}])
        saved = []
        q = [{'ref': 'a', 'query': {}, 'kind': 'related-upstream-npm'}]
        findings = scan.lookup(q, lambda *args: next(pages), lambda *args: saved.append(args))
        self.assertEqual([x['advisoryId'] for x in findings], ['GHSA-one', 'GHSA-two'])
        self.assertEqual(len(saved), 2)

    def test_repeated_pagination_token_fails(self):
        pages = iter([{'results': [{'next_page_token': 'loop'}]}, {'next_page_token': 'loop'}])
        with self.assertRaisesRegex(ValueError, 'converge'):
            scan.lookup([{'ref': 'a', 'query': {}, 'kind': 'runtime-npm'}],
                        lambda *args: next(pages), lambda *args: None)

    def test_per_query_error_is_not_zero_findings(self):
        with self.assertRaisesRegex(ValueError, 'query failed'):
            scan.lookup([{'ref': 'a', 'query': {}, 'kind': 'runtime-npm'}],
                        lambda *args: {'results': [{'error': 'failed'}]}, lambda *args: None)

    def test_archive_file_hashes_and_exact_membership(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / 'artifact.tar.gz'
            data = b'actual delivered bytes'
            with tarfile.open(p, 'w:gz') as tar:
                entry = tarfile.TarInfo('1.2.3/assets/a.js')
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
            sbom, _ = fixture()
            sbom['metadata']['component'] = {'version': '1.2.3'}
            sbom['metadata']['properties'].append({'name': 'pasturestack:archive-sha256', 'value': scan.digest(p.read_bytes())})
            sbom['components'] = [{'type': 'file', 'bom-ref': 'file:assets/a.js', 'name': 'assets/a.js',
                                   'hashes': [{'alg': 'SHA-256', 'content': scan.digest(data)}]}]
            self.assertEqual(scan.verify_archive(sbom, p)['verifiedFiles'], 1)
            sbom['components'].append({'type': 'file', 'bom-ref': 'embedded-source:novnc:include/util.js',
                                      'name': 'vendor/novnc.js#include/util.js'})
            with self.assertRaisesRegex(ValueError, 'Unidentified embedded'):
                scan.verify_archive(sbom, p)
            sbom['components'].pop()
            sbom['components'][0]['hashes'][0]['content'] = '0' * 64
            with self.assertRaisesRegex(ValueError, 'mismatch'):
                scan.verify_archive(sbom, p)


if __name__ == '__main__':
    unittest.main()
