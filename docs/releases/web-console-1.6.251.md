# Web Console 1.6.251

An already-open console could keep a cached managed-image recommendation after
the Server or recommendation changed. A successful subscription reconnect did
not refresh public settings, leaving the existing yellow image-upgrade entry
hidden until a full browser reload.

Initial loading and reconnects now share a forced, coalesced public-settings
read. Returned setting names notify the existing dynamic computed consumers;
updating the store alone did not invalidate a previously hidden LB candidate.
A transient failure retains working data and retries on the existing
subscription heartbeat; healthy heartbeats do not poll. Stale session or
environment callbacks cannot initiate a refresh or mark the replacement
context failed. Only non-sensitive status codes are retained for diagnostics.

The existing Stack-row and service-detail upgrade entry, permissions, OCI
identity rules, explicit digest/custom-image choices, native upgrade strategy,
and downgrade rejection remain unchanged. No client-side registry scan,
runtime bundle patch, new timer, or private-settings access is introduced.

Focused regressions exercise real settings-to-LB reactivity, in-flight request
coalescing, synchronous/asynchronous failures, heartbeat recovery and stale
contexts. The filtered release check requires each new case to execute along
with the existing managed-image upgrade cases. Deploy through a compatible
Server release and preserve the previous image and data volumes for rollback.

The unchanged security gate also identified CVE-2026-137197 in cross-spawn and
legacy Glob copies covered by CVE-2026-144291. Build inputs now use official
cross-spawn 7.1.1 and Glob 14.0.6 for every copy. The existing raw-source CJS
compatibility entry retains the audited callback, sync, sorting and brace
detection contracts; named modern APIs and the ESM entry keep their native
semantics. Regression cases cover legitimate build calls, callback failures
and root paths containing braces. Legacy Glob/inflight copies are removed,
not accepted through a new vulnerability exception. Original npm findings and
the existing exact Minimatch backport qualification remain separate evidence.

The withdrawn braces advisory was rechecked on 2026-12-12 against the GitHub
advisory API and npm registry: no patched version exists and 3.0.3 remains
latest. Its seven locked nodes and build-only dependency closure still match
the reviewed boundary. A fresh lock-only npm audit reported 0 Critical, 0 High
and 10 Moderate; the raw report is retained separately from qualification.
The time-bounded review expires on 2026-12-19. A changed dependency closure,
new advisory, shipped node or expired review continues to block publication.
