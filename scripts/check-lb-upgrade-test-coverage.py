"""Reject a green filtered run that omitted LB image direction or stale-form cases."""
from pathlib import Path
import re
import sys

REQUIRED = (
    'managed release candidate requires permission, a matching repository and newer release',
    'packaged recommendation is independent of a stale creation default',
    'a newer running release never offers the older default or recommendation',
    'stale image upgrade is rejected after the fresh service read',
    'a service replaced while waiting cannot receive the old form target',
    'image target must match the recommendation rather than just a changed clone',
    'direct update URL cannot replace an unavailable or custom image',
    'custom config whitespace normalization does not submit an image-only metadata PUT',
    'real custom config changes and explicit clearing still persist',
    'non TLS nullable controls cannot create an image-only metadata write',
    'existing non TLS certificate selections survive while removing TLS still clears them',
)


def verify(text):
    text = re.sub(r'\x1b\[[0-9;]*m', '', text)
    passed = [line for line in text.splitlines() if re.match(r'^ok\s+\d+\b', line)
              and not re.search(r'#\s*(?:skip|todo)\b', line, re.I)]
    missing = [name for name in REQUIRED if not any(name in line for line in passed)]
    if missing:
        raise ValueError('LB_TEST_COVERAGE_MISSING: ' + '; '.join(missing))
    return len(REQUIRED)


if __name__ == '__main__':
    print('LB_REQUIRED_CASES_EXECUTED=' + str(verify(Path(sys.argv[1]).read_text(encoding='utf-8'))))
