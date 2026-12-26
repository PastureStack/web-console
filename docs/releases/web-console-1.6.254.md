# Web Console 1.6.254

[Download the signed release](https://github.com/PastureStack/web-console/releases/tag/1.6.254)
or install a Server version that pins it. Server and Web Console are released independently.
Check the running Server's UI version after deployment. To roll back, restore the previous
Server image. This update requires no schema migration.

The browser now uses semver 5.7.3. Compatible lock entries use 5.7.3, 6.3.2 and 7.8.6.
The build uses postcss-selector-parser 7.1.8. The release includes the source inventory,
build and runtime CycloneDX files, original npm audit, qualification and supplemental
advisory lookup. See the [scope of those lookups](../security/browser-advisories.md).

The original archive has SHA-256
`6b9c4b82d2e5764b94f99820a1769d0d28733c7689d44b9fd9b25e2d8a322dc1`.
Verify the SLSA provenance and CycloneDX attestations against commit
`4e57d361c5969ca1d2e7763a5f6d1acc88944056`. Keep the archive intact.
