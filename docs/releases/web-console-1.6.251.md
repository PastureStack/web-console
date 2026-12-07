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
