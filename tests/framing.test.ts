import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../src/cli.js';
import { inspectPly, trimmedFrameBounds } from '../src/ply.js';
import { encodePLY, PROPERTY_NAMES, calibrationVertices, orbitalGarden } from '../examples/generate-fixtures.js';

const outlier = () => readFileSync(fileURLToPath(new URL('../../examples/orbital-garden-outlier.ply', import.meta.url)));

test('opt-in trim uses exact outer ranks and retains full asset inventory', () => {
  const bytes = outlier();
  const full = inspectPly(bytes);
  assert.equal(full.status, 'supported');
  assert.equal(full.vertex_count, 262);
  assert.equal(full.bounds?.max[0], 500_000);
  const central = trimmedFrameBounds(bytes, full, 1);
  assert.equal(central.trimmed_rank_count_each_tail, 2);
  assert.ok(central.center_count_outside_framing_bounds > 0);
  assert.ok(central.center_count_outside_framing_bounds <= 3 * 2 * central.trimmed_rank_count_each_tail);
  assert(central.bounds.max.every(n => n < 2));
  assert(central.bounds.min.every(n => n > -2));
  assert.deepEqual(inspectPly(bytes), full);
});

test('support for reordered canonical properties also applies to trimming', () => {
  const sample = orbitalGarden();
  const baseline = encodePLY(sample);
  const reordered = encodePLY(sample, [...PROPERTY_NAMES].reverse());
  assert.deepEqual(trimmedFrameBounds(baseline, inspectPly(baseline), 4), trimmedFrameBounds(reordered, inspectPly(reordered), 4));
});

test('small input does not silently promise outlier removal when trim rank is zero', () => {
  const bytes = encodePLY(calibrationVertices());
  const full = inspectPly(bytes);
  const frame = trimmedFrameBounds(bytes, full, 10);
  assert.equal(frame.trimmed_rank_count_each_tail, 0);
  assert.equal(frame.center_count_outside_framing_bounds, 0);
  assert.deepEqual(frame.bounds, full.bounds);
});

test('trimmed result is independent of vertex ordering', () => {
  const sample = orbitalGarden();
  const forward = encodePLY(sample);
  const reverse = encodePLY([...sample].reverse());
  assert.deepEqual(trimmedFrameBounds(forward, inspectPly(forward), 1), trimmedFrameBounds(reverse, inspectPly(reverse), 1));
});

test('trim when all centers tie does not manufacture outliers', () => {
  const first = calibrationVertices()[0]!;
  const bytes = encodePLY(Array.from({ length: 100 }, () => first));
  const full = inspectPly(bytes);
  const frame = trimmedFrameBounds(bytes, full, 1);
  assert.deepEqual(frame.bounds, full.bounds);
  assert.equal(frame.center_count_outside_framing_bounds, 0);
});

test('trim accepts only integer percentages 1 through 10 and is compare-only', () => {
  for (const value of ['0', '11', '1.5', '01', '']) {
    assert.equal(parseArgs(['compare', 'fixture.ply', '--out', 'output', '--trim-frame-percent', value]), null);
  }
  assert.equal(parseArgs(['inspect', 'fixture.ply', '--trim-frame-percent', '1']), null);
  assert.equal(parseArgs(['compare','fixture.ply','--out','output','--trim-frame-percent','1','--trim-frame-percent','2']), null);
  assert.deepEqual(parseArgs(['compare','fixture.ply','--trim-frame-percent','10','--out','output']), {
    kind: 'compare', path: 'fixture.ply', out: 'output', software: false, trimFramePercent: 10,
  });
});
