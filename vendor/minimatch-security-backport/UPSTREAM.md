# Official minimatch security backports

Revision `10.2.6-pasturestack.2` also carries the official escape/unescape and
brace-preservation fix for CVE-2026-140006 from commit
`784603e09641970d2ba2caf8c73a95d1015cc67d` (minimatch 11.0.8). The original npm
archive has SHA256 `1dc838a033c6105308d3d49c1881f9304b2b6821683dfe4815c37f8e19e7956a`.
The only adaptation maps version 11's private allow-Windows-escape symbol to
version 10's existing public `allowWindowsEscape` option. Eight stale source
maps are omitted; all three changed TypeScript sources and exact file hashes
are retained. The original npm name/version remain visible in the installed
lock and SBOM, with separate exact backport qualification for both CVEs.

This source-packaged dependency preserves the minimatch 10.2.6 matcher API and
applies the preprocessing fix released in minimatch 11.0.1 for
[CVE-2026-118764](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249).
It is not a runtime patch or an upstream 10.x release.

The exact upstream 10.2.6 npm archive is retained with SHA256
`5a3d2c8074a28229665727e47b8a1090941856a7962905efe05d20d3760355f8`.
Its registry integrity is
`sha512-vpLQEs+VLCr1nU0BXS07maYoFwlDAH0gngQuuttxIwutDFEMHq2blX+8vpgxDdK3J1PwjCJiep77OitTZ4Ll1A==`.
The signed upstream fix tag resolves to commit
`47afe882784638ccdee8d30e0b7516aed2b589a9`; the retained `src/index.ts` from that
commit has SHA256 `eff2f23257708f4bd102cf94d746c8f26f5887e993e6de0f3c139bdae924c37b`.

The original preprocessing fix is also retained: the existing
`braceExpandMax` bounds `**/..` preprocessing expansion, and sets above 1000
rows skip the redundant pairwise optimization. No custom limit or matcher is
introduced. CommonJS and ESM distributions receive the same fix. `matchOne`,
`makeRe`, RegExp pattern entries, dependency declarations and the remaining
upstream distribution files retain their existing API/behavior.

Patched index JavaScript is not misrepresented as a fresh TypeScript build.
The affected upstream source maps are omitted, their references are removed,
and the patched TypeScript source plus file hashes are included for review.
The original license is retained. Reproduce/check the immutable archive with
`python scripts/build-minimatch-security-backport.py --build` (creation only)
or without `--build` (read-only byte-for-byte verification).

The reviewed glob 14 CommonJS wrapper uses the official `glob-real/raw` export
with its separately locked official minimatch 11 dependency. Legacy build
callers retain this version 10 API. The upstream default bundle is not used.
The focused dependency/entry guard rejects first-party default imports
that would bypass the reviewed raw route. Raw vulnerability reports remain
separate from this exact-artifact backport qualification.
