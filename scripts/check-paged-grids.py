#!/usr/bin/env python3
"""Keep the browser matrix aligned with the actual paged and shared grids."""
import argparse
import json
from pathlib import Path
import re

APP = Path(__file__).resolve().parents[1] / 'app'
GRIDS = {
    'host': 'host/containers', 'service': 'service/containers',
    'storage': 'host/storage', 'containers': 'containers/index',
    'secrets': 'secrets/index', 'list': 'admin-tab/processes/list',
    'pools': 'admin-tab/processes/pools', 'summary': 'admin-tab/processes/index',
    'log': 'service/log', 'audit': 'admin-tab/audit-logs', 'keys': 'components/api-key-audit',
}
CUSTOM = {'log', 'audit', 'keys'}
STATIC = {'summary', 'pools'}
WIDTHS = [390, 820, 1024, 1280, 1440, 1600]


def require(ok, label):
    if not ok:
        raise ValueError(label)


def inventory():
    grids = {}
    for path in APP.rglob('*.hbs'):
        body = path.read_text(encoding='utf8')
        if '{{#sortable-table' in body or ('<table' in body and re.search(
                r'container-paginatio\b|{{page-numbers\b|{{action [\x22\x27](page|next)[\x22\x27]', body)):
            grids[path.relative_to(APP).as_posix()] = 'paging=false' not in body
    expected = {path + '/template.hbs': name not in STATIC for name, path in GRIDS.items()}
    require(grids == expected, 'Update the paged-grid acceptance matrix: ' + str(grids))
    chart = (APP / 'components/info-multi-stats/template.hbs').read_text(encoding='utf8')
    for name in ('cpu', 'network', 'memory', 'storage'):
        require(re.search(r'<div class="info-graph [^>]+>\s*<div id="' + name + r'Graph"', chart),
                name + ' plot is missing its responsive wrapper')
    for name in CUSTOM:
        body = (APP / GRIDS[name] / 'template.hbs').read_text(encoding='utf8')
        require(re.search(r'<table [^>]*\bpaged-grid\b', body), name + ' missing sizing hook')
    headers = (APP / 'containers/index/controller.js').read_text(encoding='utf8')
    cells = (APP / 'components/container-row/template.hbs').read_text(encoding='utf8')
    for body, keys in [(headers, ['imageUuid', 'displayIp', 'primaryHost.displayName', 'command']),
                       (cells, ['showImageColumn', 'showIpColumn', 'showHostColumn', 'showCommandColumn'])]:
        positions = [body.index(key) for key in keys]
        require(positions == sorted(positions), 'container header and row order differ')


def verify(folder, source, archive):
    require(re.fullmatch('[0-9a-f]{40}', source) and re.fullmatch('[0-9a-f]{64}', archive),
            'full source commit and archive SHA-256 required')
    for name in GRIDS:
        r = json.loads((folder / (name + '.json')).read_text(encoding='utf8'))
        require((r['mode'], r['source'], r['archive']) == (name, source, archive), name + ' wrong build')
        require(r['status'] == 'PASS' and not r['failed'] and r['assets'], name + ' runtime')
        require(r['unhandled'] == 0 and r['cold']['width'] == 390 and
                r['cold']['overflow'] == r['cold']['page'] == r['cold']['overlap'] == 0,
                name + ' mobile first load')
        require(sorted(s['width'] for s in r['samples']) == WIDTHS, name + ' missing or repeated view')
        for sample in r['samples']:
            require(sample['page'] == sample['overflow'] == 0 and 0 <= sample['last'] <= 1 and
                    0 <= sample['overlap'] <= 1, name + ' overflow, clipped action or overlap')
            if name not in STATIC | CUSTOM:
                require(sample['navigation'] is True, name + ' unreachable pager')
        if name in STATIC:
            require(r['turn'] == 'NO_PAGER', name)
        elif r['turn'] == 'PASS':
            if name not in CUSTOM:
                require(r['edges'] == 'PASS', name + ' first and last page')
            page1, page2, restored = r['dataChanges']
            require(page1 == restored and page1 != page2 and all(re.fullmatch('[a-f0-9]{64}', h)
                    for h in r['dataChanges']), name + ' wrong records after navigation')
        else:
            require(r['turn'] == 'NO_NEXT' and r['nextDisabled'] is True, name + ' incomplete round trip')
            if name not in CUSTOM:
                require(r['pager'] in ('0 / 0', '1 / 1'), name + ' untested pages')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path)
    parser.add_argument('--source', default='')
    parser.add_argument('--archive', default='')
    args = parser.parse_args()
    inventory()
    print('Grid inventory verified:', len(GRIDS), 'views.')
    if args.evidence:
        verify(args.evidence, args.source, args.archive)
        print('Browser evidence verified:', len(GRIDS) * len(WIDTHS), 'layouts.')
    else:
        print('Inventory only. Browser evidence was not checked.')
