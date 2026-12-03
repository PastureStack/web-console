# Web Console 1.6.248

Image-only LB upgrades no longer submit a metadata PUT when the shared form only
trims whitespace around existing custom HAProxy configuration. The original
persisted configuration remains untouched. Real custom configuration changes and
explicit clearing still use the native partial metadata update.

The focused native gate must execute both new regressions in addition to image
direction, stale-form, permission and rollback-preservation coverage. Prior
1.6.247 security dependency fixes and session protections remain unchanged.
Component publication and actual Server/browser deployment are separate results.
