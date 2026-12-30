import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  calibrationVertices,
  encodePLY,
  fixtureFiles,
  makeHeader,
  orbitalGarden,
  PROPERTY_NAMES,
} from '../examples/generate-fixtures.js';
import { inspectPly } from '../src/ply.js';

const examples = new URL('../../examples/', import.meta.url);
const calibration = await readFile(new URL('calibration.ply', examples));
const garden = await readFile(new URL('orbital-garden.ply', examples));
const exactBounds = { min: [-1.25, -0.75, -0.5], max: [1.5, 0.875, 0.75] };
const gardenBounds = {
  min: [-1.67041015625, -1.28076171875, -0.300048828125],
  max: [1.67041015625, 1.28076171875, 0.3199999928474426],
};
const floatProperties = PROPERTY_NAMES.map(name => ({ type: 'float', name }));
const baseHeader = makeHeader(4, floatProperties);
const baseBody = calibration.subarray(baseHeader.length);

function vertices(buffer: Buffer): number[][] {
  // Independent positional check of the original fixture geometry.
  const marker = Buffer.from('end_header\n');
  const end = buffer.indexOf(marker);
  assert(end >= 0);
  const offset = end + marker.length;
  const body = buffer.subarray(offset);
  assert.equal(body.length % 56, 0);
  return Array.from({ length: body.length / 56 }, (_, row) =>
    Array.from({ length: 14 }, (_, col) => body.readFloatLE(row * 56 + col * 4)));
}

function approximately(a: number, b: number, tolerance = 1e-6): void {
  assert(Math.abs(a - b) <= tolerance, `expected ${b}, received ${a}`);
}

test('checked-in orbital binary is reproducible from analytic geometry', () => {
  assert.deepEqual(garden, encodePLY(orbitalGarden()));
  assert.equal(garden.length, 15_037);
});

test('four-point calibration file is byte-identical to the generator result', () => {
  assert.deepEqual(calibration, encodePLY(calibrationVertices()));
  assert.equal(baseBody.length, 4 * 56);
});

test('distributable generator recreates the whole small corpus through its entrypoint', async () => {
  const output = await mkdtemp(join(tmpdir(), 'splat-fixture-regenerate-'));
  try {
    const script = fileURLToPath(new URL('../examples/generate-fixtures.js', import.meta.url));
    const run = spawnSync(process.execPath, [script, output], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    for (const [path, buffer] of fixtureFiles()) {
      assert.deepEqual(await readFile(join(output, path)), buffer, path);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('the five visual markers occupy cardinal positions and the center', () => {
  const markers = vertices(garden).slice(0, 5);
  const wanted = [[-1.56, .04, .22], [1.56, .04, .22], [0, 1.18, .22], [0, -1.18, .22], [0, 0, .32]];
  markers.forEach((v, row) => wanted[row]!.forEach((n, col) => approximately(v[col]!, n)));
});

test('degree-zero SH channels decode to five known RGB marker colors', () => {
  const expected = [[.13, .86, .98], [.99, .39, .12], [.69, .40, .99], [.14, .97, .73], [.94, .98, .94]];
  for (const [i, v] of vertices(garden).slice(0, 5).entries()) {
    const rgb = v.slice(3, 6).map(dc => .5 + dc * .28209479177387814);
    rgb.forEach((value, j) => approximately(value, expected[i]![j]!));
  }
});

test('opacity is logit-encoded and does not accidentally store raw alpha', () => {
  const all = vertices(garden);
  const alphas = all.map(v => 1 / (1 + Math.exp(-v[6]!)));
  approximately(alphas[0]!, .96);
  assert(alphas.every(a => a > .60 && a < .97));
  assert(all[0]![6]! > 1);
});

test('scale is logarithmic and retains anisotropic axis ratios', () => {
  const raw = vertices(calibration)[0]!.slice(7, 10);
  raw.forEach((value, i) => {
    approximately(Math.exp(value), [0.1875, 0.125, 0.0625][i]!);
    assert(value < 0);
  });
});

test('fixture uses normalized quaternions with w first and nontrivial rotations', () => {
  const all = vertices(calibration);
  assert.deepEqual(all[0]!.slice(10), [1, 0, 0, 0]);
  approximately(all[1]![10]!, Math.SQRT1_2);
  approximately(all[1]![13]!, Math.SQRT1_2);
  for (const v of vertices(garden)) approximately(Math.hypot(...v.slice(10)), 1);
});

test('orbital garden is accepted and reports independent byte-derived center bounds', () => {
  const inspection = inspectPly(garden);
  assert.equal(inspection.status, 'supported');
  assert.equal(inspection.format, 'binary_little_endian');
  assert.equal(inspection.vertex_count, 261);
  assert.deepEqual(inspection.bounds, gardenBounds);
  assert.deepEqual(inspection.properties, [...PROPERTY_NAMES]);
});

test('calibration world bounds use all axes and preserve negative coordinates', () => {
  const result = inspectPly(calibration);
  assert.equal(result.status, 'supported');
  assert.equal(result.vertex_count, 4);
  assert.deepEqual(result.bounds, exactBounds);
});

test('reordered scalar declarations keep the same decoded geometry', () => {
  const reorder = [...PROPERTY_NAMES].reverse();
  const reordered = inspectPly(encodePLY(calibrationVertices(), reorder));
  assert.equal(reordered.status, 'supported');
  assert.deepEqual(reordered.bounds, exactBounds);
  assert.deepEqual(reordered.properties, reorder);
});

test('CRLF framing never reaches incompatible renderer adapters', () => {
  const result = inspectPly(encodePLY(calibrationVertices(), PROPERTY_NAMES, { lineEnding: '\r\n' }));
  assert.equal(result.status, 'unsupported');
  assert.equal(result.code, 'unsupported_header_style');
  assert.equal(result.vertex_count, 4);
  assert.equal(result.bounds, null);
});

test('optional float32 normals do not shift the remaining attributes', () => {
  const normals = ['nx', 'ny', 'nz'].map(name => ({ type: 'float', name }));
  const fields = [...floatProperties.slice(0, 3), ...normals, ...floatProperties.slice(3)];
  const withNormals = Buffer.alloc(4 * 68);
  for (let i = 0; i < 4; i++) {
    const offset = i * 56;
    baseBody.copy(withNormals, i * 68, offset, offset + 12);
    baseBody.copy(withNormals, i * 68 + 24, offset + 12, offset + 56);
  }
  const result = inspectPly(Buffer.concat([makeHeader(4, fields), withNormals]));
  assert.equal(result.status, 'supported');
  assert.deepEqual(result.bounds, exactBounds);
  assert.equal(result.properties.length, 17);
});

test('Float32 body length is checked before reporting success for padded input', async () => {
  const p = inspectPly(await readFile(new URL('malformed/padded.ply', examples)));
  assert.equal(p.status, 'invalid');
  assert.equal(p.code, 'payload_size');
  assert.equal(p.bounds, null);
});

test('truncating even one partly encoded field cannot return partial geometry', async () => {
  const p = inspectPly(await readFile(new URL('malformed/truncated.ply', examples)));
  assert.equal(p.status, 'invalid');
  assert.equal(p.code, 'payload_size');
  assert.equal(p.bounds, null);
});

test('ASCII format is reported as unsupported, not as a successful binary parse', async () => {
  const p = inspectPly(await readFile(new URL('malformed/unsupported-ascii-header.ply', examples)));
  assert.equal(p.status, 'unsupported');
  assert.equal(p.format, 'ascii');
  assert.equal(p.code, 'unsupported_format');
});

test('big-endian format is not silently interpreted as little-endian', async () => {
  const p = inspectPly(await readFile(new URL('malformed/unsupported-big-endian.ply', examples)));
  assert.equal(p.status, 'unsupported');
  assert.equal(p.format, 'binary_big_endian');
  assert.equal(p.code, 'unsupported_format');
});

test('incompatible double scalar cannot shift record width silently', async () => {
  const p = inspectPly(await readFile(new URL('malformed/wrong-scalar.ply', examples)));
  assert.equal(p.status, 'unsupported');
  assert.equal(p.bounds, null);
});

test('a valid record layout missing a critical opacity field is unsupported', () => {
  const missing = PROPERTY_NAMES.filter(name => name !== 'opacity');
  const data = encodePLY(calibrationVertices(), missing);
  const p = inspectPly(data);
  assert.equal(p.status, 'unsupported');
  assert.equal(p.bounds, null);
});

test('duplicate coordinate declaration is structurally invalid', async () => {
  const p = inspectPly(await readFile(new URL('malformed/duplicate-x.ply', examples)));
  assert.equal(p.status, 'invalid');
  assert.equal(p.bounds, null);
});

test('nonfinite x invalidates structural bounds instead of emitting NaN', async () => {
  const p = inspectPly(await readFile(new URL('malformed/non-finite-x.ply', examples)));
  assert.equal(p.status, 'invalid');
  assert.equal(p.code, 'non_finite');
  assert.equal(p.bounds, null);
});

test('nonfinite non-position attributes are rejected too', () => {
  const bad = Buffer.from(calibration);
  bad.writeFloatLE(Number.POSITIVE_INFINITY, baseHeader.length + PROPERTY_NAMES.indexOf('scale_1') * 4);
  const p = inspectPly(bad);
  assert.equal(p.status, 'invalid');
  assert.equal(p.code, 'non_finite');
});

test('unapproved property names are not echoed in inspection reports', () => {
  const marker = 'DUMMY_LOCAL_METADATA';
  const badHeader = makeHeader(4, [...floatProperties.slice(0, -1), { type: 'float', name: marker }]);
  const p = inspectPly(Buffer.concat([badHeader, baseBody]));
  assert.notEqual(p.status, 'supported');
  assert(!JSON.stringify(p).includes(marker));
});

test('zero-record fixture cannot become supported empty bounds', () => {
  const p = inspectPly(makeHeader(0, floatProperties));
  assert.notEqual(p.status, 'supported');
  assert.equal(p.bounds, null);
});

test('partial rotation or SH set cannot be silently inferred from known coordinates', () => {
  for (const attribute of ['rot_1', 'f_dc_2'] as const) {
    const p = inspectPly(encodePLY(calibrationVertices(), PROPERTY_NAMES.filter(name => name !== attribute)));
    assert.notEqual(p.status, 'supported');
    assert.equal(p.bounds, null);
  }
});

test('public inspect CLI emits the exact calibration bounds with successful status', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const path = fileURLToPath(new URL('calibration.ply', examples));
  const run = spawnSync(process.execPath, [cli, 'inspect', path], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.status, 'supported');
  assert.equal(report.vertex_count, 4);
  assert.deepEqual(report.bounds, exactBounds);
  assert(!run.stdout.includes(path));
});

test('public inspect CLI rejects a padded fixture without a false-success receipt', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const path = fileURLToPath(new URL('malformed/padded.ply', examples));
  const run = spawnSync(process.execPath, [cli, 'inspect', path], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.status, 'invalid');
  assert.equal(report.code, 'payload_size');
  assert.equal(report.bounds, null);
  assert(!run.stdout.includes(path));
});

test('inspect CLI distinguishes ASCII, missing DC and higher-order SH without changing exit 2', async () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const directory = await mkdtemp(join(tmpdir(), 'splat-unsupported-'));
  try {
    const variants = [
      { input: Buffer.from('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n0\n'),
        code: 'unsupported_format', message: /ASCII PLY/ },
      { input: encodePLY(calibrationVertices(), PROPERTY_NAMES.filter(name => name !== 'f_dc_0')),
        code: 'unsupported_profile', message: /Missing required DC color/ },
      { input: Buffer.concat([makeHeader(4, [...floatProperties, { type: 'float', name: 'f_rest_0' }]), Buffer.alloc(4 * 60)]),
        code: 'unsupported_property', message: /Higher-order spherical harmonic/ },
    ];
    for (const [i, variant] of variants.entries()) {
      const path = join(directory, 'synthetic-private-path-' + i + '.ply');
      await writeFile(path, variant.input);
      const run = spawnSync(process.execPath, [cli, 'inspect', path], { encoding: 'utf8' });
      assert.equal(run.status, 2, run.stderr);
      assert.equal(run.stderr, '');
      const report = JSON.parse(run.stdout);
      assert.equal(report.status, 'unsupported');
      assert.equal(report.code, variant.code);
      assert.match(report.message, variant.message);
      assert.equal(report.bounds, null);
      assert(!run.stdout.includes(path));
      assert.deepEqual(await readFile(path), variant.input);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
