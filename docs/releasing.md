# GitHub archive release checklist

Splat Passport is distributed as source and a locally installable npm archive
on GitHub, **not an npm registry package**. Keep `private: true` in
`package.json`. Preparing a version does not create or approve a release.
Never overwrite a published artifact or move an existing tag.

## Prepare and verify the candidate

1. Choose a version for the intended changes. The package version in
   `package.json`, both root version fields in `package-lock.json`, and
   `splat-passport --version` must agree. The source version alone does not
   establish that a GitHub release exists.
2. Use a clean checkout at one exact commit. Record its SHA and Node/npm
   versions (Node.js 22+; hosted tests use Node.js 22). Run:

   ```sh
   git rev-parse HEAD
   npm ci
   npm test
   npm run browser:install
   npm run test:browser
   npm run demo -- --software
   ```

   On Linux, add `-- --with-deps` to browser installation if needed. The
   synthetic demo must use a new output directory, never overwrite evidence.
   Require green Linux and native Windows CI at the intended reviewed commit;
   do not infer macOS, physical GPU, Safari, or other platform behavior from
   these tests.
3. In a clean checkout, create the candidate with `npm pack` into an empty
   output directory. Repeat from a second clean checkout of the same commit
   with the same Node/npm versions and lockfile; compare SHA-256 and bytes.
   If different, record and resolve the cause before release. No local build
   or pack is a registry publish.
4. Verify the *exact* candidate tarball in a separate disposable npm project;
   use the actual package filename, not a source import:

   ```sh
   npm install --save-exact /absolute/path/to/splat-passport-VERSION.tgz
   npx --no-install splat-passport --version
   npx --no-install splat-passport inspect node_modules/splat-passport/examples/orbital-garden.ply
   npx --no-install splat-passport compare node_modules/splat-passport/examples/orbital-garden.ply --software --view side --out candidate-side
   npx --no-install splat-passport compare node_modules/splat-passport/examples/orbital-garden.ply --software --view top --out candidate-top
   ```

   Replace the illustrative version placeholder with the candidate's exact
   filename. Install the supported pinned Chromium browser first. Confirm the
   reported version, 261 vertices, exact input SHA-256, selected camera and
   two genuine renderer PNGs and HTML reports. Verify the input and archive
   remain unchanged. A normal consumer installation may fetch dependencies;
   the npm archive pins direct dependency versions but does not contain the
   source lockfile. The tagged source plus `npm ci` is the locked build path.
   Software captures are not performance or engine-equivalence claims.

## Publish only after approval

After the candidate's independent review and required CI pass, obtain release
approval, then tag the exact accepted commit and create the source ZIP from
that tag. For example, once v0.4.0 is explicitly approved (not before):

```sh
TAG=v0.4.0
git archive --format=zip --prefix=splat-passport-$TAG/ --output=../splat-passport-$TAG-source.zip "$TAG"
python3 -m zipfile -t ../splat-passport-$TAG-source.zip
```

Verify that the ZIP's Git archive comment identifies the intended commit,
that the source contains its lockfile, and that it preserves the recorded
`evidence/outlier-full/` and `evidence/outlier-trimmed/` reports with relative
images and JSON. They are recorded proof, not a hosted live renderer.
Generate `SHA256SUMS` from the separately verified exact tarball and source
ZIP; attach both files and that manifest only after checking names and hashes.
The release notes should identify the exact tag/commit, tested runtimes and
limitations. Keep the previous release unchanged, and mark the new release
stable/latest only when that is the approved release state.
