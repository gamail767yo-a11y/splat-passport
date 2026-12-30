import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import type { ComparisonReport } from '../src/types.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const fixture = fileURLToPath(new URL('../../examples/orbital-garden.ply', import.meta.url));
const unsupported = fileURLToPath(new URL('../../examples/malformed/unsupported-ascii-header.ply', import.meta.url));
let sandbox: string;
let original: Buffer;

before(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'splat-passport-compare-'));
  original = readFileSync(fixture);
});
after(() => {
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
});

function compare(input: string, out: string, env: NodeJS.ProcessEnv = process.env, ...args: string[]) {
  const run = spawnSync(process.execPath, [cli, 'compare', input, '--out', out, '--software', ...args], {
    env, encoding: 'utf8', timeout: 85_000, maxBuffer: 128_000,
  });
  if (run.error) throw run.error;
  const body = readFileSync(join(out, 'report.json'), 'utf8');
  const report = JSON.parse(body) as ComparisonReport;
  return { run, report, body, html: readFileSync(join(out, 'index.html'), 'utf8') };
}

function withVeryLowOpacity(bytes: Buffer): Buffer {
  const copy = Buffer.from(bytes);
  const end = copy.indexOf('end_header\n') + Buffer.byteLength('end_header\n');
  const properties = copy.subarray(0, end).toString('ascii').split('\n')
    .filter((row) => row.startsWith('property float ')).map((row) => row.split(' ')[2]);
  const opacity = properties.indexOf('opacity');
  assert.ok(opacity >= 0);
  const stride = properties.length * 4;
  for (let pos = end + opacity * 4; pos < copy.length; pos += stride) {
    copy.writeFloatLE(-80, pos);
  }
  return copy;
}

describe('two-engine capture from the installed CLI', { concurrency: false }, () => {
  let out: string;
  let result: ReturnType<typeof compare>;

  before(() => {
    out = join(sandbox, 'captured');
    result = compare(fixture, out);
  });

  test('returns two named native engine lanes or never claims capture', () => {
    assert.equal(result.run.status, 0, result.body + result.run.stderr);
    assert.equal(result.report.status, 'captured');
    assert.match(result.report.browser_version ?? '', /^\d+\.\d+\.\d+\.\d+$/u);
    assert.deepEqual(result.report.lanes.map(({ engine, version, status }) => ({ engine, version, status })), [
      { engine: 'spark', version: '2.4.0', status: 'captured' },
      { engine: 'playcanvas', version: '2.25.0', status: 'captured' },
    ]);
    assert.ok(result.report.lanes.every((lane) => /swiftshader/i.test(lane.backend ?? '')));
  });

  test('stdout points to a real report, not a successful-sounding unverified log line', () => {
    assert.deepEqual(JSON.parse(result.run.stdout), { status: result.report.status, report: 'report.json' });
    assert.equal(result.report.schema_version, 1);
    assert.equal(result.report.inspection.vertex_count, 261);
  });

  test('both PNG artifacts are opaque, the configured size and have the same clear color', () => {
    const camera = result.report.camera;
    assert.ok(camera);
    assert.deepEqual(camera.viewport, [720, 480]);
    const expectedClear = [...camera.background_rgb.map((v) => Math.round(v * 255)), 255];
    assert.deepEqual(readdirSync(out).sort(), ['index.html', 'playcanvas.png', 'report.json', 'spark.png']);
    for (const lane of result.report.lanes) {
      assert.equal(lane.image, lane.engine + '.png');
      const pixels = PNG.sync.read(readFileSync(join(out, lane.image!)));
      assert.deepEqual([pixels.width, pixels.height], camera.viewport);
      assert.deepEqual([...pixels.data.subarray(0, 4)], expectedClear);
      const changed = [...Array(4).keys()].map((c) => pixels.data[c]);
      let observed = 0;
      for (let offset = 0; offset < pixels.data.length; offset += 4) {
        if (changed.some((v, c) => Math.abs(v - pixels.data[offset + c]) > 16)) observed++;
      }
      assert.equal(observed, lane.non_background_pixels);
      assert.ok(observed > 5_000 && observed < 100_000);
    }
  });

  test('HTML names the two real images and cautions that capture is not renderer equivalence', () => {
    assert.match(result.html, /src="spark\.png"/u);
    assert.match(result.html, /src="playcanvas\.png"/u);
    assert.match(result.html, /not a guarantee of equivalent engines/iu);
    assert.doesNotMatch(result.html, /https?:\/\//u); // a completely local artifact
    assert.ok(!result.body.includes(fixture));
    assert.ok(!result.body.includes(sandbox));
  });

  test('identifies the exact input and installed engines for repeat runs', () => {
    const hash = createHash('sha256').update(original).digest('hex');
    assert.equal(result.report.input_sha256, hash);
    assert.deepEqual(result.report.renderer_packages, {'@sparkjsdev/spark': '2.4.0', three: '0.180.0', playcanvas: '2.25.0'});
    assert.ok(result.html.includes(hash));
    assert.ok(result.html.includes('three 0.180.0'));
  });

  test('explicit front is camera-identical; side and top capture real distinct views', () => {
    const implicit = result.report;
    assert.equal(implicit.camera_view, undefined);
    const front = compare(fixture, join(sandbox, 'explicit-front'), process.env, '--view', 'front');
    assert.equal(front.run.status, 0, front.body + front.run.stderr);
    assert.deepEqual(front.report.camera, implicit.camera);
    assert.equal(front.report.camera_view, 'front');
    assert.deepEqual(front.report.inspection, implicit.inspection);
    assert.equal(front.report.input_sha256, implicit.input_sha256);
    for (const [view, axis, up] of [
      ['side', 0, [0, 1, 0]], ['top', 1, [0, 0, -1]],
    ] as const) {
      const folder=join(sandbox, view);
      const compared=compare(fixture, folder, process.env, '--view', view);
      assert.equal(compared.run.status, 0, compared.body + compared.run.stderr);
      assert.equal(compared.report.schema_version, 1);
      assert.equal(compared.report.camera_view, view);
      assert.deepEqual(compared.report.inspection, implicit.inspection);
      assert.equal(compared.report.input_sha256, implicit.input_sha256);
      assert.ok(compared.report.camera && implicit.camera);
      const spec=compared.report.camera;
      assert.deepEqual(spec.target, implicit.camera.target);
      assert.deepEqual(spec.up, [...up]);
      assert.equal(spec.near, implicit.camera.near);
      assert.equal(spec.far, implicit.camera.far);
      const delta=spec.position.map((n,i)=>n-spec.target[i]!);
      assert.ok(delta[axis]>0 && delta.every((n,i)=>i===axis || n===0));
      assert.match(compared.html, new RegExp('Requested camera preset: <strong>'+view+'</strong>'));
      for (const lane of compared.report.lanes) {
        assert.equal(lane.status,'captured');
        assert.ok((lane.non_background_pixels ?? 0) > 16);
        assert.equal(lane.image, lane.engine+'.png');
        const current=PNG.sync.read(readFileSync(join(folder,lane.image!)));
        const initial=PNG.sync.read(readFileSync(join(out,lane.image!)));
        assert.deepEqual([current.width,current.height],spec.viewport);
        assert.notDeepEqual(current.data,initial.data);
      }
    }
    assert.deepEqual(readFileSync(fixture),original);
  });

  test('does not alter the input PLY', () => {
    assert.deepEqual(readFileSync(fixture), original);
  });
});

test('supported but near-uniform PLY remains inconclusive with two honest blank artifacts', () => {
  const input = join(sandbox, 'low opacity.ply');
  writeFileSync(input, withVeryLowOpacity(original), { flag: 'wx' });
  const out = join(sandbox, 'blank');
  const result = compare(input, out);
  assert.equal(result.run.status, 1, result.body + result.run.stderr);
  assert.equal(result.report.inspection.status, 'supported');
  assert.equal(result.report.status, 'inconclusive');
  assert.deepEqual(JSON.parse(result.run.stdout), { status: 'inconclusive', report: 'report.json' });
  assert.ok(result.report.browser_version);
  assert.deepEqual(result.report.lanes.map(({status, non_background_pixels}) => [status, non_background_pixels]),
    [['blank', 0], ['blank', 0]]);
  assert.deepEqual(readdirSync(out).sort(), ['index.html', 'playcanvas.png', 'report.json', 'spark.png']);
});

test('failed browser startup is unavailable, with no substitute capture or leaked executable path', () => {
  const bad = join(sandbox, 'missing-chromium');
  const out = join(sandbox, 'unavailable');
  const result = compare(fixture, out, { ...process.env, SPLAT_PASSPORT_CHROMIUM: bad });
  assert.equal(result.run.status, 2, result.body + result.run.stderr);
  assert.equal(result.report.status, 'unavailable');
  assert.equal(result.report.inspection.status, 'supported');
  assert.equal(result.report.browser_version, null);
  assert.deepEqual(result.report.lanes.map(({ status, image }) => [status, image]),
    [['unavailable', null], ['unavailable', null]]);
  assert.deepEqual(readdirSync(out).sort(), ['index.html', 'report.json']);
  assert.ok(!result.body.includes(bad));
  assert.ok(!result.run.stderr.includes(bad));
});

test('unsupported PLY is rejected before attempting to launch Chromium', () => {
  const out = join(sandbox, 'unsupported');
  const result = compare(unsupported, out, { ...process.env, SPLAT_PASSPORT_CHROMIUM: join(sandbox, 'missing-chromium') });
  assert.equal(result.run.status, 2, result.body + result.run.stderr);
  assert.equal(result.report.status, 'unsupported');
  assert.equal(result.report.browser_version, null);
  assert.equal(result.report.camera, null);
  assert.equal(result.report.renderer_packages, undefined);
  assert.deepEqual(result.report.lanes, []);
  assert.match(result.body, /No browser was started/iu);
  assert.deepEqual(readdirSync(out).sort(), ['index.html', 'report.json']);
});


test('opt-in framing recovers two visible views from the same outlier fixture bytes', () => {
  const asset = fileURLToPath(new URL('../../examples/orbital-garden-outlier.ply', import.meta.url));
  const before = readFileSync(asset);
  const full = compare(asset, join(sandbox, 'outlier-full'));
  const trimmed = compare(asset, join(sandbox, 'outlier-trimmed'), process.env, '--trim-frame-percent', '1');
  assert.equal(full.run.status, 1, full.body + full.run.stderr);
  assert.equal(trimmed.run.status, 0, trimmed.body + trimmed.run.stderr);
  assert.deepEqual(trimmed.report.inspection, full.report.inspection);
  assert.equal(trimmed.report.input_sha256, createHash('sha256').update(before).digest('hex'));
  assert.equal(trimmed.report.input_sha256, full.report.input_sha256);
  assert.equal(trimmed.report.inspection.vertex_count, 262);
  assert.ok(trimmed.report.framing);
  assert.equal(trimmed.report.framing.trimmed_rank_count_each_tail, 2);
  assert.ok(full.report.camera!.far > 100_000);
  assert.ok(trimmed.report.camera!.far < 100);
  assert.ok(trimmed.report.lanes.every(lane => (lane.non_background_pixels ?? 0) > 5_000));
  assert.match(trimmed.html, /Trimmed camera framing/);
  assert.deepEqual(readFileSync(asset), before);
});
