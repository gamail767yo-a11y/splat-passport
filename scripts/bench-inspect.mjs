#!/usr/bin/env node
// Compare two built CLI entrypoints. Each timing includes Node startup, file I/O, inspection and JSON output.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const inputs = process.argv.slice(2);
if (inputs.length !== 2) {
  console.error('Usage: node scripts/bench-inspect.mjs BASELINE/dist/src/cli.js CANDIDATE/dist/src/cli.js');
  process.exit(2);
}
const paths = inputs.map(p => resolve(p));
const fixture = readFileSync(new URL('../examples/orbital-garden.ply', import.meta.url));
const end = fixture.indexOf('end_header\n') + 'end_header\n'.length;
const header = fixture.subarray(0, end).toString('ascii'), rows = fixture.subarray(end);
const templateCount = 261;
assert.equal(rows.length, templateCount * 56);
const dir = mkdtempSync(join(tmpdir(), 'splat-inspect-bench-'));
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
try {
  for (const count of [25_000, 200_000]) {
    const file = join(dir, 'replicated-garden.ply');
    const contents = Buffer.alloc(count * 56);
    for (let i = 0; i < contents.length; i += rows.length) rows.copy(contents, i);
    writeFileSync(file, Buffer.concat([Buffer.from(header.replace('element vertex 261\n', 'element vertex ' + count + '\n')), contents]));
    const times = [[], []]; let expected;
    for (let sample = 0; sample < 19; sample++) {
      for (const lane of sample % 2 === 0 ? [0, 1] : [1, 0]) {
        const start = performance.now();
        const run = spawnSync(process.execPath, [paths[lane], 'inspect', file], {encoding: 'utf8', timeout: 30_000});
        const elapsed = performance.now() - start;
        assert.equal(run.status, 0, run.error?.message ?? run.stderr);
        assert.equal(JSON.parse(run.stdout).vertex_count, count);
        expected ??= run.stdout;
        assert.equal(run.stdout, expected, 'CLI output differs');
        if (sample >= 2) times[lane].push(elapsed);
      }
    }
    const values = times.map(v => Number(median(v).toFixed(2)));
    console.log(JSON.stringify({vertices: count, measured_pairs: times[0].length, node: process.version,
      baseline_median_ms: values[0], candidate_median_ms: values[1],
      candidate_wins: times[0].filter((t, i) => t > times[1][i]).length}));
  }
} finally { rmSync(dir, {recursive: true, force: true}); }
