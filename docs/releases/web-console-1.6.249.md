# Web Console 1.6.249

LB image updates compare all known optional LB metadata using their native
empty-value semantics. A non-TLS service's absent default certificate, empty
extra-certificate list or absent stickiness policy no longer becomes a metadata
write merely because the form materializes null/empty controls.

Existing non-TLS services retain stored certificate selections; removing TLS
rules still clears them, and explicit real changes or clearing still persist.
The prior custom-configuration whitespace fix remains. All image direction,
fresh-read, permission, session and native rollback protections remain.

The focused producer requires eleven executed regression cases, including the
new non-TLS controls and stored-selection cases. Source and native CI acceptance
remain separate from the final Server/browser deployment.
