# Splat Passport 0.2.0 verification

Built from the revised cloud source copy with a fresh locked `npm ci` (Node 24.24.0). `npm test`: 108 passed. `npm run test:browser`: 9 passed, exact Chromium Headless Shell 161.0.8219.4 with WebGL2 / software SwiftShader. No desktop computer or physical GPU was used.

The actual `inspect` command confirmed 262 synthetic vertices and complete original bounds with maximum x = 500,000. The actual `compare` command loaded the same asset in Spark 2.4.0 and PlayCanvas 2.25.0, using an identical camera across each pair. The output is in [`evidence`](evidence/):

| Camera | CLI exit | Far plane | Pixels not near clear color (Spark / PlayCanvas) |
|---|---:|---:|---:|
| Full extent | 1 (inconclusive) | 2,866,027.79 | 0 / 0 |
| 1% framing trim | 0 (captured) | 19.01 | 34,359 / 30,978 |

Full counts and bounds remained identical; the suite independently checked that the input PLY bytes stayed unchanged. Pixel counts describe these snapshots, not similarity, correctness, upstream depth-sort fixes or performance. SOG, SPZ, RAD, non-DC PLY, hardware WebGL, Mac, Safari and mobile are not verified by this release. Public reports that motivated the change are linked in README; our original synthetic scene is not their upstream reproduction.
