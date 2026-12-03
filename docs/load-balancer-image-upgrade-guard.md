# Native LB automatic image upgrade guard

The 1.6.241 console considers any image that does not contain the global
`lb$instance$image` string upgradeable. The automatic upgrade route then replaces
the existing image with that setting without comparing versions or repositories.
This can replace a private patched 0.9.36 image with the default official 0.9.35.

This patch offers an automatic image upgrade only when both references have
stable three-part versions, use the same exact repository, and the configured
version is strictly newer. It preserves custom maintenance tags, digest pins,
unknown versions, equal versions, different repositories and newer images.
The route applies the same check when `upgradeImage=true`, so a stale button or
direct URL cannot bypass it. A blocked route returns a 409 before changing the
cloned launch configuration. Explicit image editing remains available.

The patch does not change the global default, Engine API, service launch labels,
CI, or running control plane. Existing 1.6.241 deployments do not implement a
per-Service image pin label. A description or arbitrary label is a reminder only.
Engine 0.183.395 reads `LB_IMAGE_UUID` as a static Archaius setting, and its Setting
model/lookup use name/value without an account or project scope. A project-local
default cannot be achieved by writing that global setting.

Focused validation without installing the complete UI toolchain:

```sh
node scripts/check-lb-image-upgrade.mjs
```

This runs production helper code plus the production model and route with
inert dependency adapters. It verifies current maintenance-image protection,
semantic version ordering, registry ports, digest pins, malformed/unknown tags,
missing upgrade permission, direct URL rejection, and unchanged explicit edits.
QUnit utility cases are also included for the regular upstream test suite.
This is not a complete Ember build or browser end-to-end test.
