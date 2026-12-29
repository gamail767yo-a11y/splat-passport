import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonHTML } from '../src/report.js';
import type { ComparisonReport } from '../src/types.js';

function fixture(name: 'outlier-full' | 'outlier-trimmed'): ComparisonReport {
  return JSON.parse(readFileSync(new URL('../../evidence/' + name + '/report.json', import.meta.url), 'utf8')) as ComparisonReport;
}

test('HTML reports measured zero for both recorded blank lanes', () => {
  const report = fixture('outlier-full');
  const html = comparisonHTML(report);
  assert.equal((html.match(/Non-background pixels: <strong>0<\/strong>/g) ?? []).length, 2);
  assert.match(html, /not a similarity or quality score/);
  assert.equal(report.lanes[0]?.non_background_pixels, 0);
});

test('HTML reports each recorded trimmed-frame count with no schema change', () => {
  const report = fixture('outlier-trimmed');
  const before = JSON.stringify(report);
  const html = comparisonHTML(report);
  const cards = html.split('<section class="lane">').slice(1).map((part) => part.split('</section>')[0]!);
  assert.equal(cards.length, 2);
  assert.match(cards[0]!, /<h2>Spark /);
  assert.match(cards[0]!, /Non-background pixels: <strong>34359<\/strong>/);
  assert.match(cards[1]!, /<h2>PlayCanvas /);
  assert.match(cards[1]!, /Non-background pixels: <strong>30978<\/strong>/);
  assert.equal(JSON.stringify(report), before);
});

test('unavailable lanes say not measured and text remains escaped', () => {
  const report = fixture('outlier-trimmed');
  const lane = report.lanes[0]!;
  lane.status = 'unavailable';
  lane.non_background_pixels = null;
  lane.image = null;
  lane.version = '<script>alert(1)</script>';
  lane.diagnostic = '<b>unavailable</b>';
  const html = comparisonHTML(report);
  assert.match(html, /Non-background pixels: <strong>not measured<\/strong>/);
  assert.doesNotMatch(html, /Non-background pixels: <strong>0<\/strong>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;unavailable&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<script>|<b>unavailable/);
});
