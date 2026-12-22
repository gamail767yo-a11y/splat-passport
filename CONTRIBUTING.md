# Contributing to Splat Passport

Small reproducible reports, fixes and documentation are welcome. This project is early-stage and developed with AI assistance; tests and transparent limits are important.

## Setup and checks

- Use Node.js 22+ and `npm ci` for locked dependencies.
- `npm test` builds and runs browser-free tests.
- `npm run browser:install -- --with-deps` installs the pinned Chromium and its Linux dependencies. Elsewhere use `npm run browser:install`.
- `npm run test:browser` exercises the synthetic assets.
- On a headless system with no hardware WebGL2, `npm run demo -- --software` exercises the explicit software backend. Use a fresh output directory for every compare.

When filing a report, use an original synthetic or appropriately licensed fixture; do not upload client files or personal scene imagery. Include engine versions, browser/version, hardware versus software WebGL, format, command, exit code, and sanitized capture if safe. Reports must not claim renderer equivalence or performance from the supported image-health counters.

## Scope

v0.2 supports the stated local binary little-endian DC-only PLY subset. Support for another format requires a separate design and fixtures rather than pretending an arbitrary PLY is supported. Check for an existing issue; discuss broad renderer/parser changes before coding. Preserve fail-closed behavior and source bytes. Include meaningful tests and any limits. See [verification](VERIFICATION.md) and [MIT license](LICENSE).
