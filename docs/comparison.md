# Independent comparison

`python3 scripts/compare.py` independently decodes two original synthetic fixtures
with Python's standard-library `struct` and compares count, property order and XYZ
bounds with the built Splat Passport CLI. It also verifies the independently
specified fixture counts and extrema. This is a narrow contract check, not an
additional implementation of the supported PLY parser.

Install Chromium and make a fresh capture with the normal CLI:

```sh
npm ci
npm run build
npm run browser:install
node dist/src/cli.js compare examples/orbital-garden.ply --out ./qa-capture
python3 -m pip install Pillow # optional QA dependency; not used by the CLI
python3 scripts/compare.py --capture ./qa-capture
```

On a headless system without a physical GPU, add `--software` to the capture
command. This exercises a different backend; keep it in the evidence record.

The independent screenshot check reads both actual PNGs, works out the positions
of five colored landmarks from PLY coordinates using the report's camera, and
checks for their expected color relationships in both renderers. It does not run
the engine adapters directly or reuse their projection code. Foreground pixel
counts are descriptive and may differ between engines. This only demonstrates
orientation and local agreement for named landmarks on one fixture and camera.
No claim is made about pixel equality, compression preservation, Safari, other
formats, or native GPU performance.

[3DGS Viewers](https://www.3dgsviewers.com/compare/help) also offers synced views,
view-based SSIM and screenshot export in an interactive web tool. Splat Passport
is a local command producing named-engine capture evidence with a recorded
camera. PlayCanvas's MIT-licensed [SplatTransform](https://github.com/playcanvas/splat-transform/releases/tag/v3.13.1)
is a format converter and metadata tool; Splat Passport is not a converter.

## Optional overlapping upstream baseline

Compare only what both tools measure: vertex count and XYZ bounds of the same
two local files. With a pinned, separately installed v3.13.1 executable:

```sh
python3 scripts/compare.py --splat-transform /path/to/splat-transform
```

The script invokes `splat-transform --quiet --gpu cpu FILE --stats json null` so
the original scene is neither converted nor copied. Converter JSON prints
rounded decimals, hence the absolute 1e-6 scene-unit tolerance. Opacity, SH and
scale statistics are deliberately not compared: the upstream stats use decoded
representations, while Splat Passport reports property names and XYZ bounds.
This exercise does not compare engine quality or run time.

[Splat Lens MCP](https://github.com/Nils19/splat-lens-mcp) also inspects Gaussian PLY data and provides CPU multiview images and a WebGL viewer for agents. Its broader spatial-analysis workflow is distinct from the two pinned renderer captures in this CLI; it was not used as a performance or correctness benchmark.
