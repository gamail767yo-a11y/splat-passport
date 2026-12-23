# An actual two-renderer receipt

These PNGs were captured from the same [original MIT-licensed synthetic scene](../../examples/orbital-garden.ply), not from a photo or a downloaded model. [Generated JSON](report.json) · [Spark snapshot](spark.png) · [PlayCanvas snapshot](playcanvas.png).

To repeat from a clean checkout, install dependencies and build, then use the supported browser setup in the project README:

```sh
npm ci
npm run build
npm run browser:install
node dist/src/cli.js compare examples/orbital-garden.ply --out ./garden-report --software
```

The checked-in run used an explicit headless Chromium 143.0.7499.0 override and SwiftShader; the pinned browser may produce different pixels. The exact input SHA-256 is `911eb475849289b105094347c95c5ce66573837fa7ea9513b38bfca62ef852ab`. Compare input, camera, packages, browser and backend in each report. A healthy non-background pixel count means the view is not blank. It does not say which renderer is better, test physical GPU performance, or establish support for SOG, SPZ, or other PLY layouts.
