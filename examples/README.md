# Original example scenes

These tiny files are generated from geometric formulas in
[`generate-fixtures.ts`](generate-fixtures.ts). They contain no photos, scans,
trained model weights, or third-party geometry.

- `orbital-garden.ply`: 261 deliberately anisotropic splats around three
  orbital bands. Looking toward the origin from +Z, look for a cyan marker
  on the left, orange on the right, violet at the top, teal at the bottom,
  and a warm-white center. Tone and blending are not expected to be pixel
  identical between engines. Center bounds: X ±1.67041015625, Y ±1.28076171875,
  Z −0.300048828125 to approximately +0.32.
- `calibration.ply`: 4 points with exactly representable Float32 center bounds
  `[-1.25, -0.75, -0.5]` to `[1.5, 0.875, 0.75]`. Useful for checking decoded
  geometry without relying on a screenshot.
- `malformed/`: intentionally unsupported or invalid records. Use these only
  to verify static inspection, not to compare renderers.

All usable examples use the [Graphdeco convention](https://github.com/graphdeco-inria/gaussian-splatting/blob/main/scene/gaussian_model.py):
binary little-endian PLY, Float32 coordinates, three SH DC coefficients, log
scales, logit opacity, and rotation quaternion in w/x/y/z order. They use
degree-zero SH only; no optional SH rest fields.

Regenerate all scene files from this checkout:

```sh
npm ci
npm run build
node dist/examples/generate-fixtures.js examples
```

Then try the exact-bounds example:

```sh
node dist/src/cli.js inspect examples/calibration.ply
```

`orbital-garden-outlier.ply` is an original copy of the 261-splat garden with one added translucent center at `(500000, 220000, -310000)`. It makes full-extent camera framing a poor view for the original ring; the optional 1% per-axis frame trim can show the ring again while retaining its untouched 262-vertex input and full bounds. It is not the upstream reporter's scene.
