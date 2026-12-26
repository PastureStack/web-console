# Vendored semver Browser Bundle

- Source package: `semver@5.7.3` from the npm registry. The original Browserify wrapper is unchanged.
- Source file: `semver.js` bundled with browserify standalone name `rc16Semver`.
- License: ISC.

This preserves the existing Rancher UI semver behavior while removing `ember-browserify` and `npm:semver` from the application build path.

The standalone module body comes from the unmodified `package/semver.js` in the 5.7.3 tarball. Verify the archive using `sha512-kM18BPOqTi0+TB68703/GJRpAML5Me+IDQsR1J26YB3EFKKNEyHIVZuWDX7+WKQB3tHwDwgk24BfhdpWUbytvQ==`.
