# Browser dependency advisory coverage

The browser artifact, source inventory, vulnerability lookup and applicability
review are separate results. No successful build or zero-finding report closes
unknown inputs. These checks supplement the Server's Trivy gate; they do not
replace that gate or apply the operating-system VEX to browser code.

## Run against an immutable release

Download the original archive and runtime BOM from the same Web Console release
and verify their published checksums. Then run with Python 3.10 or later:

```sh
python scripts/test-browser-advisories.py
python scripts/scan-browser-advisories.py \
  --sbom web-console-runtime.cdx.json \
  --archive web-console.tar.gz \
  --identities docs/security/browser-vendor-advisory-map.json \
  --output browser-advisory-report
```

The script verifies the archive SHA-256 and exact delivered file set/hashes,
checks every non-npm vendor fingerprint, queries OSV, follows pagination, and
retains requests, responses and complete advisory documents. Unknown mappings,
changed source fingerprints, missing results and network errors fail. Successful
report generation alone does not mean acceptance: read `fullCoverage`, gaps and
raw findings in `coverage.json`.

Add `--require-complete` to reject incomplete coverage with exit code 2.
Other failures return 1. A failed execution must not be combined with an older
coverage report as a fresh success. Use a new output directory for each run.

The candidate producer workflow runs this lookup against its actual archive and
runtime BOM and retains the report directory with the candidate artifact.
Network or response failures stop that step. Retaining a report is not full
coverage acceptance: the explicit gaps and raw matches remain review inputs,
and the Server's existing release finding gate remains independent.

The [reviewed vendor map](browser-vendor-advisory-map.json) binds related upstream
queries to existing local source hashes. It does not invent npm packages for
modified CSS, fonts, a Git-only plugin or a historical concatenated bundle.
Source changes require a new review and fingerprint; do not simply copy a new
hash to make the check pass. [Source evidence](browser-vendor-provenance.json)
records the upstream comparisons and six font name tables.

## Current qualified scope

Web Console 1.6.250's original archive SHA-256 is
`6702f1f7a79305517a46a6b6c4975548f756b4ed4fb262d166ad037751c1e413`;
runtime BOM SHA-256 is
`81d38e6cef4f57a4d3cbcde3d92399fa37075a7ec69509d4ddf383f0f64e6d35`.
The successful immutable producer [47335442125](https://github.com/PastureStack/web-console/actions/runs/47335442125)
verified all 126 delivered files and answered 101 advisory queries. Its runtime
source inventory is complete, including eleven embedded noVNC modules, actual
Sass compiler sources, generated Webpack owners and the selected compiled
pagination template. The four theme/RTL CSS outputs are byte-identical to 1.6.249.

Advisory-index coverage remains incomplete for Lato and exhaustive
PositionCalculator repository indexing. The three related-upstream findings
below remain raw; their reviewed source applicability is not a patched-version
claim. The original build npm report retains 10 Moderate meta-package findings
rooted in two exact, byte-verified official Minimatch source backports. Glob and
Terser use official fixed releases. Raw and qualified reports are published
separately; none of these build packages is represented as an unmodified newer
npm package. Ruby is absent before and after the isolated Node release producer;
the hosted runner's separate SDK inventory remains separately scoped.

## Historical 1.6.246 evidence

Web Console 1.6.246's original archive SHA-256 is
`43fbf48ac556d9f798aed6d8f132c4f1fd5f906c561efd7d4dbd4a4ac2576eec`;
runtime BOM SHA-256 is
`c15801e3fc224a1e574f0661f9c0bd3baa6a0821259b013102b6eacc4d6eec2e`.
The 2026-11-30 supplemental run verified all 126 delivered files and answered
99 queries: 94 runtime npm identities, four related upstream npm identities,
and one exact Git commit. All raw findings remain in the report.

| Vendor source | Established identity / lookup | Remaining boundary |
| --- | --- | --- |
| Bootstrap 3 layout | Modified 3.4.1 CSS; related bootstrap 3.4.1 lookup | Package findings concern JavaScript; review delivered code separately |
| Bootswatch Cosmo | Modified 3.3.1 Sass; integrity-verified upstream npm archive | Local Sass adaptations are not the entire upstream package |
| Lucide outlines | lucide-static 1.25.0 source manifest; upstream npm lookup | Generated font also includes first-party artwork |
| PositionCalculator | 1.1.2, exact upstream dist file, Git commit query | OSV does not attest exhaustive repository indexing |
| noVNC | Modified 0.5.1 core; related upstream advisory lookup | New producers model all eleven retained source modules and licenses; KVM acceptance remains separate |
| Lato | All six fonts identify 1.104 and SIL OFL | Automated vulnerability-index coverage is unknown |

The generator now records the established noVNC, Cosmo and Lato identities for
future artifacts. Published historical BOMs remain immutable; this supplemental
report enriches their provenance instead of rewriting release assets.

The run returned three related-upstream advisory matches:
[CVE-2025-1647](https://github.com/advisories/GHSA-q58r-hwc8-rm9j),
[CVE-2024-6485](https://github.com/advisories/GHSA-vxmc-5x29-h64v), and
[CVE-2017-18635](https://github.com/advisories/GHSA-49rv-g7w5-m8xx).
The first two concern Bootstrap 3 JavaScript, while this console retains only
Bootstrap 3 presentation rules and uses Bootstrap 5.3.8 JavaScript. The noVNC
advisory affects the upstream UI/status consumers that are not part of this
bundle; the local VM component uses an escaped Ember status binding. These are
scoped applicability conclusions, not patched package versions or a blanket
exception for future JavaScript changes. Preserve the raw matches and check
the exact delivered module/source evidence before reusing a disposition.

## Instrumented producers

From 1.6.250 the producer traces actual Dart Sass loaded sources and binds both
themes and RTL final CSS files, identifies actual Webpack entry/runtime owners,
and compares the real compiled template block to select a unique addon owner.
The noVNC source-module BOM includes module hashes, upstream commit and retained
MPL, Zlib and DES notices. The compiler sidecar is retained as
`browser-sass-dependencies.json`; unknown sources still fail or retain an explicit
inventory limitation. Historical BOMs and their incomplete status are immutable.

`pasturestack:coverage` describes source inventory only. Advisory-index gaps stay
in `coverage.json.remainingGaps`; `fullCoverage` remains false when any exist,
even if the actual archive's source inventory is complete. Lato and exhaustive
PositionCalculator repository indexing remain external lookup boundaries.
No zero-match query is a blanket safety claim.

No runtime JavaScript, styles, login/session behavior, API authorization or
service image is changed by these lookup tools and provenance corrections.
