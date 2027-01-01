# Splat Passport

**[▶ Watch the short video walkthrough (MP4)](https://github.com/gamail767yo-a11y/splat-passport/releases/download/v0.2.0/splat-passport-motion.mp4)**

**Capture one Gaussian splat in Spark and PlayCanvas with the same camera.** This local TypeScript CLI produces side-by-side PNGs and a machine-readable report when a splat looks wrong in one viewer. It never edits, converts or uploads the source file.

[**View the demo — no installation**](https://gamail767yo-a11y.github.io/splat-passport/) · [Read the synthetic evidence](VERIFICATION.md) · [Full-framing report](evidence/outlier-full/index.html) · [Trimmed-framing report](evidence/outlier-trimmed/index.html) · [MIT License](LICENSE)

**[Download v0.4.0 (Node.js 22+)](https://github.com/gamail767yo-a11y/splat-passport/releases/tag/v0.4.0)** · [CLI archive](https://github.com/gamail767yo-a11y/splat-passport/releases/download/v0.4.0/splat-passport-0.4.0.tgz) · [Source ZIP](https://github.com/gamail767yo-a11y/splat-passport/releases/download/v0.4.0/splat-passport-v0.4.0-source.zip) · [SHA256SUMS](https://github.com/gamail767yo-a11y/splat-passport/releases/download/v0.4.0/SHA256SUMS) · [Installed CLI quickstart](#try-the-published-cli). v0.4.0 adds explicit front/side/top camera presets and clearer diagnostics for unsupported PLY profiles. Linux and native Windows x64 source and packed-consumer gates passed; the canonical archive was rebuilt on Linux, then installed and captured on native Windows. No macOS, physical GPU or browser parity claim. [v0.3.0 remains available](https://github.com/gamail767yo-a11y/splat-passport/releases/tag/v0.3.0). This is a GitHub archive, not an npm registry package.

[Worked example: A distant point made the whole scene look empty](docs/field-note.md)

### See what a single distant splat can do

Both engines received the same original synthetic 262-vertex PLY. The default full-extent camera produced blank frames. Fitting the camera to the central bounds with `--trim-frame-percent 1` recovered a view without removing points.

| Full extent (Spark, 0 non-background pixels) | 1% framing trim (Spark, 34,359 non-background pixels) |
| --- | --- |
| ![Actual Spark full-extent capture, near-uniform](evidence/outlier-full/spark.png) | ![Actual Spark trimmed-framing capture, visible colored scene](evidence/outlier-trimmed/spark.png) |

PlayCanvas observed 0 / 30,978 foreground pixels in the same two tests. [Compare actual full captures](evidence/outlier-full/report.json) and [trimmed captures](evidence/outlier-trimmed/report.json), including both engines, camera, bounds and browser. These tests used software WebGL2 on a synthetic scene; the counts are image-health observations, not an engine-quality or similarity score.

**Without installation:** see the [original full Spark PNG](evidence/outlier-full/spark.png), [trimmed Spark PNG](evidence/outlier-trimmed/spark.png), [full PlayCanvas PNG](evidence/outlier-full/playcanvas.png) and [trimmed PlayCanvas PNG](evidence/outlier-trimmed/playcanvas.png) directly in the repository.

The comparison JSON and HTML include an SHA-256 fingerprint of the input bytes and the installed versions of Spark, Three.js and PlayCanvas. Check those along with the camera, graphics backend and browser version before comparing runs. Matching fields do not guarantee pixel-identical output across machines. A fingerprint can link copies of a private scene; consider that before sharing.

**Scope:** v0.4.0 reads a static binary little-endian DC-only Gaussian PLY subset, not general PLY or SOG/SPZ/RAD. The CLI requires Node 22+, and capture requires the pinned Chromium. Safari, mobile and physical Mac GPU behavior are not verified.

## Try the published CLI

1. Download `splat-passport-0.4.0.tgz` and `SHA256SUMS` from the linked v0.4.0 release into the same new directory. Verify the CLI hash against the manifest with `sha256sum splat-passport-0.4.0.tgz` (Linux), `shasum -a 256 splat-passport-0.4.0.tgz` (macOS), or `Get-FileHash -Algorithm SHA256 -LiteralPath .\splat-passport-0.4.0.tgz` (PowerShell). The expected CLI SHA-256 is `6034d85935bed436b13c4c3008091505ba299afd944aa42125cb6540670a5f45`. Stop if the checksum differs.
2. In that new disposable npm project, keep the verified archive in the directory and run:

   ```sh
   npm init -y
   npm install --save-exact ./splat-passport-0.4.0.tgz
   npx --no-install splat-passport --version
   npx --no-install splat-passport inspect node_modules/splat-passport/examples/orbital-garden.ply
   ```

   Expect version `0.4.0` and an inspection of the bundled 261-vertex scene. This step does not need a browser. npm may fetch dependencies.
3. For real software-rendered front/side/top comparisons, install the supported Chromium Headless Shell from the consumer project directory and run:

   ```sh
   npx --no-install playwright install --only-shell chromium
   npx --no-install splat-passport compare node_modules/splat-passport/examples/orbital-garden.ply --software --view side --out passport-side
   ```

   Open `passport-side/index.html` for two captures. On Linux, the browser installation may also need system libraries (see the source instructions below). Use a fresh output directory for every run.

[Main Linux CI](https://github.com/gamail767yo-a11y/splat-passport/actions/runs/52748980434) and [native Windows x64 CI](https://github.com/gamail767yo-a11y/splat-passport/actions/runs/52748980418) passed 121 unit tests, 11 browser checks and fresh packed-consumer checks. [Exact artifact verification](https://github.com/gamail767yo-a11y/splat-passport/actions/runs/52757315486) rebuilt the canonical archive and installed those same bytes on Windows to capture all three viewpoints. These are software graphics tests, not hardware performance results.

## Install a locally packed CLI (Node.js 22+)

In the source checkout, run `npm ci`, then `npm pack`. This builds the CLI and writes the source checkout package (here, `splat-passport-0.4.0.tgz`). In a **different npm project**, run:

```sh
npm install /absolute/path/to/splat-passport-0.4.0.tgz
npx --no-install splat-passport --version
```

Try `npx --no-install splat-passport inspect node_modules/splat-passport/examples/orbital-garden.ply`. Inspection needs no browser. For two-renderer capture, follow the browser setup below. These steps do not rely on a public npm release.

## Try it from source

Use Node.js 22 or later and npm. Use the source checkout below or extract a source archive.

From a new source checkout:

```sh
git clone https://github.com/gamail767yo-a11y/splat-passport.git
cd splat-passport
npm ci
npm run build
```

Start with the bundled **Orbital Garden** fixture, a synthetic scene with 261 Gaussians generated for this project. The inspect command does not need a browser:

```sh
node dist/src/cli.js inspect ./examples/orbital-garden.ply
```

To capture a comparison after installing the supported Chromium build:

```sh
npm run browser:install
npm run demo
```

Version 0.4.0 accepts one local **binary little-endian 3D Gaussian Splatting PLY** in its static, `float`-property, DC-only subset (base color without view-dependent spherical harmonics). A `.ply` extension alone does not qualify: arbitrary point clouds and ASCII or big-endian PLY are outside the supported subset. The header uses LF line endings and one ASCII space between directive tokens, matching the tested PlayCanvas loader. The tool does not silently rewrite an input layout. The limits are 64 MiB and 500,000 vertices. SPZ, SOG, RAD and streamed/paged inputs are outside this version. Only pass trusted assets that you have permission to render. Choose a new output directory. The demo writes to the new `splat-passport-demo/` directory. Open its `index.html` to review the side-by-side captures and keep `report.json` with them to record the settings and outcome. Compare output images are `spark.png` and `playcanvas.png` when both lanes render. Review the images before sharing: even without the source file, screenshots can show private locations or content.

Use your own local file or choose a different directory for another demo:

```sh
node dist/src/cli.js inspect ./my-scene.ply
node dist/src/cli.js compare ./my-scene.ply --out ./my-scene-passport
node dist/src/cli.js compare ./examples/orbital-garden.ply --out ./second-demo
```

On a machine without a compatible hardware WebGL2 context, the explicit
`--software` option asks Chromium for an ANGLE software renderer. It is
intended for trusted local fixtures and never selected automatically by Splat
Passport:

```sh
node dist/src/cli.js compare ./examples/orbital-garden.ply --out ./software-demo --software
```

`npm run demo -- --software` is the same opt-in for the one-command demo.
For troubleshooting only, set `SPLAT_PASSPORT_CHROMIUM` to the absolute path
of a compatible local Chromium executable. An override may behave differently
from the bundled build; use the report's browser and backend fields when
comparing runs.

## Exit codes

| Code | Inspect | Compare |
| --- | --- | --- |
| 0 | Supported input profile. | Both renderers produced visible captures at this camera. |
| 1 | Not used. | The comparison is inconclusive: at least one result is nearly uniform. |
| 2 | Invalid or unsupported input. | Invalid or unsupported input, unavailable renderer, or setup/output error. |

The inspector's JSON also records the format, count, properties and bounds
when known. The JSON `message` distinguishes common unsupported inputs:
ASCII encoding (use binary little-endian PLY 1.0), missing DC color
(`f_dc_0`, `f_dc_1`, `f_dc_2`), and higher-order SH (`f_rest_*`).
The existing `code` and exit 2 stay stable; these messages do not mean an
unsupported payload has been validated. The supported static profile also
requires float32 position, opacity, scale and rotation fields, with all or no
normals. A PLY may be a valid asset for other viewers even if unsupported here;
Splat Passport will not convert it or generate substitute captures. See the
[PlayCanvas PLY format guide](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/ply/)
for wider Gaussian PLY context.

Those are structural checks, not proof that the asset is visually
correct. A comparison can still write an explanatory report without PNGs
when it rejects an input or cannot initialize the browser.

## Read the result, not a verdict

- Splat Passport passes the same camera pose, projection and viewport to both renderers. This makes framing comparable; it does not make the engines equivalent. Sorting, blending, color handling and texture interpretation may visibly differ.
- A successful capture is evidence for this asset and configuration only. It is not a pixel-parity test, a visual-quality rating, a validation certificate, or a guarantee for every asset of the same format.
- Capture uses the pinned Playwright Chromium (1.66.1) with WebGL2, Three.js 0.180.0 / Spark 2.4.0 and PlayCanvas 2.25.0. Software graphics are distinct from a Mac's physical GPU. Neither software results nor elapsed times predict performance on Apple Silicon, a phone, Safari or a different renderer release.
- Missing WebGL2 and renderer errors are reported as unavailable rather than disguised as working renders. There is no fallback image that substitutes for either engine.

## Why this exists

[Spark issue #520](https://github.com/sparkjsdev/spark/issues/520) was opened on December 8, 2026 after a scene in SOGv3 looked different in Spark 2.4.0 and PlayCanvas. [Spark issue #519](https://github.com/sparkjsdev/spark/issues/519) was opened on December 7, 2026 about a paged RAD decode stall on iOS Safari. These are separate reports motivating small, reproducible evidence bundles, not bugs this tool fixes or claims to reproduce.

The [Spark viewer](https://sparkjs.dev/viewer/) and [SuperSplat](https://developer.playcanvas.com/user-manual/supersplat/editor/import-export/) are good for inspecting and editing scenes interactively. A manual side-by-side comparison also works. Splat Passport narrows that workflow to a repeatable command and artifacts under the same camera settings; it is not a replacement for either project.

## Development

```sh
npm test                  # builds and runs the browser-free tests
npm run test:browser      # requires the browser installed above
```

Use a small synthetic or appropriately licensed fixture when reporting a problem. Include both engine/browser versions and note hardware versus software WebGL. Do not include unpublished client or personal captures unless you have permission.


### Inspect a second reproducible camera direction

The development checkout supports `--view front|side|top` for `compare` only.
The default is unchanged: **front** looks toward the center from +Z with +Y up.
**Side** looks from +X with +Y up; **top** looks from +Y with -Z up. All three
use the same bounds-based distance, clip planes, vertical field of view and
viewport. These are world-axis presets, not automatic model orientation.

```sh
node dist/src/cli.js compare examples/orbital-garden.ply --out garden-side --view side
node dist/src/cli.js compare examples/orbital-garden.ply --out garden-top --view top
```

Use a fresh output directory for each view; add `--software` deliberately when
hardware WebGL2 is unavailable. An explicit preset adds optional
`camera_view` metadata in report schema v1 and a corresponding label in HTML;
when it is absent, the legacy/default view is front. Both lanes use the same
selected camera; the input bytes, original bounds and vertex inventory are
unchanged. The option also combines with the optional framing trim below.
A second view is additional evidence that can expose different visible
features, not a guarantee of correctness, renderer equivalence or performance.
The published v0.4.0 archive includes this option; v0.3.0 predates it.

### Recover a useful camera view when a few centers are very far away

The default camera still frames the full center bounds. `--trim-frame-percent N`
(whole `N` from 1 to 10) uses the `floor(vertex_count × N / 100)`-th interior
coordinate ranks at **both tails of each axis** to fit the same camera for both
renderers. Small inputs may have a zero rank. The report records actual rank,
framing bounds and the number of centers outside that box. Those centers may be
out of view, but both engines still receive the original PLY bytes. This is a
camera diagnostic, not a cleanup, renderer fix, or recommended cutoff for every
asset. The report retains the complete untrimmed inventory.

```sh
node dist/src/cli.js compare examples/orbital-garden-outlier.ply --out outlier-full --software
node dist/src/cli.js compare examples/orbital-garden-outlier.ply --out outlier-trimmed --software --trim-frame-percent 1
```

This original synthetic asset adds one distant, translucent splat. In a nearby
[October 8, 2026 SuperSplat user report](https://github.com/playcanvas/supersplat/issues/1068),
distant outliers dominated camera depth bounds and caused a different sorting
artifact. The reported upstream issue is closed; Splat Passport does not
reproduce that renderer bug or prove renderers equivalent. This additional
camera mode instead makes bounds-driven framing easier to diagnose.

Contributions and small reproductions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). For release/source archive checks, see [docs/releasing.md](docs/releasing.md).

[MIT License](LICENSE).
