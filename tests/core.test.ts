import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, mkdir, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { fitCamera } from '../src/camera.js';
import { safeRenderer } from '../src/browser.js';
import { readBounded, parseArgs, outcome } from '../src/cli.js';
import { visiblePixels } from '../src/health.js';
import { comparisonHTML, NOTICES } from '../src/report.js';
import type { Bounds, CameraView, ComparisonReport, Lane } from '../src/types.js';

const base: Bounds = { min: [-2,-1,-0.5], max: [2,1,0.5] };
const camera = fitCamera(base);

function report(status: ComparisonReport['status'] = 'captured'): ComparisonReport {
  return {
    schema_version: 1, status, camera, browser_version: '161.0.8219.4',
    inspection: { schema_version: 1, status: 'supported', bounds: base,
      vertex_count: 4, format: 'binary_little_endian', code: null, message: null, properties: ['x','y','z'] },
    lanes: [],
    notices: [...NOTICES],
  };
}

function lane(override: Partial<Lane> = {}): Lane {
  return { engine:'spark', version:'2.4.0', status:'captured', backend:'Test renderer',
    image:'spark.png', diagnostic:null, non_background_pixels:108, ...override };
}

function pixels(...sample: Array<[number, number, number, number]>): Buffer {
  const image = new PNG({ width: sample.length, height: 1 });
  image.data = Buffer.from(sample.flat());
  return PNG.sync.write(image);
}
const rgba: [number, number, number, number] = [14,20,35,255];

async function withTemp(task: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'splat-policy-'));
  try { await task(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
const CLI = join(process.cwd(),'dist/src/cli.js');

test('CLI and both root lockfile versions agree with private source package metadata', async () => {
  const metadata = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(process.cwd(), 'package-lock.json'), 'utf8'));
  assert.equal(metadata.name, 'splat-passport');
  assert.equal(metadata.private, true); // GitHub archives, not a registry package.
  assert.equal(lock.version, metadata.version);
  assert.equal(lock.packages[''].version, metadata.version);
  const run = spawnSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), metadata.version);
});

test('camera targets the actual bbox center for asymmetric coordinates', () => {
  assert.deepEqual(fitCamera({min:[2,-6,0],max:[6,-2,8]}).target,[4,-4,4]);
});
test('camera looks down negative Z with positive Y up', () => {
  assert.deepEqual(camera.up,[0,1,0]);
  assert.deepEqual(camera.position.slice(0,2),camera.target.slice(0,2));
  assert.ok(camera.position[2] > camera.target[2]);
});
test('fixed viewport and vertical FOV do not vary by aspect of model', () => {
  const large = fitCamera({min:[-7,-3,-5],max:[9,3,5]});
  assert.deepEqual(large.viewport,[720,480]);
  assert.equal(large.vertical_fov_degrees,42);
});
test('camera fits all center points in front of near clip', () => {
  assert.ok(camera.position[2]-base.max[2]>camera.near);
});
test('camera fits all center points behind far clip', () => {
  assert.ok(camera.position[2]-base.min[2]<camera.far);
});
test('degenerate point bounds retain a positive camera radius', () => {
  const single = fitCamera({min:[2,3,4],max:[2,3,4]});
  assert.ok(single.position[2]>4 && single.near>0 && single.far>single.near);
});
test('shifting bounds translates camera without changing clipping distances', () => {
  const shifted = fitCamera({min:[8,9,9.5],max:[12,11,10.5]});
  assert.ok(Math.abs(shifted.position[2] - camera.position[2] - 10) < 1e-12);
  assert.equal(shifted.near,camera.near);
  assert.equal(shifted.far,camera.far);
});
test('camera distance scales with original model size', () => {
  const larger = fitCamera({min:[-20,-10,-5],max:[20,10,5]});
  assert.ok(Math.abs(larger.position[2]/camera.position[2]-10)<1e-12);
});
test('explicit front retains the legacy shape and numbers on asymmetric negative bounds', () => {
  const bounds: Bounds = { min: [-7, -8, -12], max: [-1, -2, -4] };
  const target = [-4, -5, -8];
  const radius = Math.hypot(3, 3, 4);
  const distance = 1.2 * radius / Math.tan(42 * Math.PI / 360);
  assert.deepEqual(fitCamera(bounds, 'front'), fitCamera(bounds));
  assert.deepEqual(fitCamera(bounds), {
    viewport: [720, 480], position: [target[0], target[1], target[2] + distance],
    target, up: [0, 1, 0], vertical_fov_degrees: 42,
    near: Math.max(0.00001, distance - radius * 1.5), far: distance + radius * 6,
    background_rgb: [14 / 255, 20 / 255, 35 / 255],
  });
});
test('side and top fit every bounds corner with finite orthogonal forward/up axes', () => {
  for (const bounds of [
    { min: [-7, -8, -12], max: [-1, -2, -4] },
    { min: [2, -6, 3], max: [6, -2, 7] },
    { min: [-3, 4, 2], max: [-3, 4, 2] },
  ] satisfies Bounds[]) {
    const front = fitCamera(bounds);
    const saved = JSON.stringify(bounds);
    for (const [view, axis, up] of [
      ['side', 0, [0, 1, 0]], ['top', 1, [0, 0, -1]],
    ] as const) {
      const spec = fitCamera(bounds, view);
      assert.deepEqual(spec.target, front.target);
      assert.deepEqual(spec.up, [...up]);
      assert.deepEqual(spec.viewport, front.viewport);
      assert.equal(spec.near, front.near);
      assert.equal(spec.far, front.far);
      assert.equal(spec.vertical_fov_degrees, front.vertical_fov_degrees);
      const delta = spec.position.map((n, i) => n - spec.target[i]!);
      assert.ok(delta.every(Number.isFinite));
      assert.ok(delta[axis] > 0);
      assert.ok(delta.every((n, i) => i === axis || n === 0));
      assert.equal(delta.reduce((sum, n, i) => sum + n * spec.up[i]!, 0), 0);
      assert.ok(spec.position[axis] - bounds.max[axis] > spec.near);
      assert.ok(spec.position[axis] - bounds.min[axis] < spec.far);
    }
    assert.equal(JSON.stringify(bounds), saved);
  }
});
test('clear color corresponds to same documented sRGB background', () => {
  assert.deepEqual(camera.background_rgb.map((n)=>Math.round(n*255)),[14,20,35]);
});
test('uniform image is not considered a visible model', () => {
  assert.equal(visiblePixels(pixels(rgba,rgba,rgba),[3,1]),0);
});
test('a difference of exactly 16 is ignored', () => {
  assert.equal(visiblePixels(pixels(rgba,[14,36,35,255]),[2,1]),0);
});
test('a one-channel difference of 17 qualifies', () => {
  assert.equal(visiblePixels(pixels(rgba,[14,37,35,255]),[2,1]),1);
});
test('snapshot check includes a substantial alpha discrepancy', () => {
  assert.equal(visiblePixels(pixels(rgba,[14,20,35,225]),[2,1]),1);
});
test('pixel check refuses dimensions other than the declared viewport', () => {
  assert.throws(()=>visiblePixels(pixels(rgba,rgba),[1,2]),/dimensions/);
});
test('invalid PNG bytes cannot masquerade as a blank result', () => {
  assert.throws(()=>visiblePixels(Buffer.from('not a png'),[1,1]));
});
test('renderer detail strips control sequences without removing ordinary label', () => {
  assert.equal(safeRenderer(' Test\u0000\n Renderer\u001b '),'Test Renderer');
});
test('missing or empty renderer ID is distinguishable from a known name', () => {
  assert.equal(safeRenderer(undefined),null);
  assert.equal(safeRenderer('   '),null);
  assert.equal(safeRenderer(123),null);
});
test('renderer detail has bounded maximum length', () => {
  assert.equal(safeRenderer('G'.repeat(500))?.length,200);
});
test('inspect takes exactly one model path', () => {
  assert.deepEqual(parseArgs(['inspect','path with spaces.ply']),{kind:'inspect',path:'path with spaces.ply'});
  assert.equal(parseArgs(['inspect','x.ply','y.ply']),null);
});
test('compare refuses missing output directory and empty token', () => {
  assert.equal(parseArgs(['compare','x.ply']),null);
  assert.equal(parseArgs(['compare','x.ply','--out','']),null);
});
test('tool refuses duplicate flags, including software', () => {
  assert.equal(parseArgs(['compare','x.ply','--out','x','--out','y']),null);
  assert.equal(parseArgs(['compare','x.ply','--software','--software','--out','dest']),null);
});
test('graphics mode is explicit and no extra shell text is interpreted', () => {
  assert.deepEqual(parseArgs(['compare','x.ply','--software','--out','path;name']),{
    kind:'compare',path:'x.ply',out:'path;name',software:true,
  });
  assert.equal(parseArgs(['compare','x.ply','--out','dest','--eval','x']),null);
});
test('camera view flag is bounded, compare-only, and composes with framing', () => {
  for (const view of ['front', 'side', 'top'] satisfies CameraView[]) {
    assert.deepEqual(parseArgs(['compare','x.ply','--view',view,'--trim-frame-percent','1','--out','dest']), {
      kind:'compare', path:'x.ply', out:'dest', software:false, trimFramePercent:1, view,
    });
  }
  for (const bad of ['','FRONT','back','0','./side','--software']) {
    assert.equal(parseArgs(['compare','x.ply','--out','dest','--view',bad]),null);
  }
  assert.equal(parseArgs(['compare','x.ply','--out','dest','--view']),null);
  assert.equal(parseArgs(['compare','x.ply','--out','dest','--view','top','--view','top']),null);
  assert.equal(parseArgs(['inspect','x.ply','--view','side']),null);
});
test('invalid view is rejected before creating reports and does not echo arbitrary values', async()=>withTemp(async(dir)=>{
  const dest=join(dir,'report');
  const run=spawnSync(process.execPath,[CLI,'compare','x.ply','--out',dest,'--view','private-canary-view'],{encoding:'utf8'});
  assert.equal(run.status,2);
  assert.doesNotMatch(run.stdout+run.stderr,/private-canary-view/);
  await assert.rejects(readFile(join(dest,'report.json')));
}));
test('HTML names explicit preset and up vector without inventing a camera on failure', () => {
  const explicit=report();
  explicit.camera_view='top';
  explicit.camera=fitCamera(base,'top');
  const shown=comparisonHTML(explicit);
  assert.match(shown,/Requested camera preset: <strong>top<\/strong>/);
  assert.match(shown,/<dt>Up vector<\/dt><dd><code>\[0,0,-1\]/);
  const rejected={...explicit,camera:null,status:'unsupported'} satisfies ComparisonReport;
  const missing=comparisonHTML(rejected);
  assert.match(missing,/Requested camera preset: <strong>top<\/strong>/);
  assert.doesNotMatch(missing,/<dt>Up vector|Vertical FOV/);
  assert.doesNotMatch(comparisonHTML(report()),/Requested camera preset|Up vector/);
});
test('both snapshots and near-uniform output have distinct exit statuses', () => {
  assert.equal(outcome(report('captured')),0);
  assert.equal(outcome(report('inconclusive')),1);
});
test('unsupported, invalid and environment unavailable never map to success', () => {
  assert.equal(outcome(report('unsupported')),2);
  assert.equal(outcome(report('unavailable')),2);
  assert.equal(outcome(report('invalid')),2);
});
test('HTML gallery references only fixed local captures', () => {
  const r=report();
  r.lanes=[lane(),lane({engine:'playcanvas',image:'playcanvas.png',version:'2.25.0'})];
  const html=comparisonHTML(r);
  assert.match(html,/src="spark\.png"/);
  assert.match(html,/src="playcanvas\.png"/);
  assert.doesNotMatch(html,/https?:\/\/|<script/);
});
test('HTML escapes graphics labels and arbitrary failed diagnostic text', () => {
  const r=report();
  r.lanes=[lane({ backend:'</p><script>alert(1)</script>',diagnostic:'">< & dangerous' })];
  const html=comparisonHTML(r);
  assert.doesNotMatch(html,/<script|">< & dangerous/);
  assert.match(html,/&lt;\/p&gt;&lt;script&gt;/);
  assert.match(html,/&quot;&gt;&lt; &amp; dangerous/);
});
test('HTML rejects fabricated remote or traversal image filenames', () => {
  const r=report();
  r.lanes=[lane({image:'https://example.invalid/x.png'}),lane({engine:'playcanvas',image:'../model.png'})];
  const html=comparisonHTML(r);
  assert.doesNotMatch(html,/<img|example\.invalid|\.\.\/model/);
});
test('report outputs a readable failure message without inventing snapshots', () => {
  const r=report('unsupported');
  r.inspection={...r.inspection,status:'unsupported',message:'Unsupported model layout.'};
  r.camera=null;
  const html=comparisonHTML(r);
  assert.match(html,/Unsupported model layout/);
  assert.doesNotMatch(html,/<img|Vertical FOV/);
});
test('receipt describes single sampled view, not guarantees or timings', () => {
  const html=comparisonHTML(report());
  assert.match(html,/does not test other cameras/);
  assert.match(html,/not a guarantee of equivalent engines/);
  assert.match(html,/not a similarity or correctness score/);
});
test('bounded file reading preserves selected local byte sequence', async()=>withTemp(async(dir)=>{
  const p=join(dir,'model.ply');
  await writeFile(p,Buffer.from([0,1,255,127]));
  assert.deepEqual(await readBounded(p),Buffer.from([0,1,255,127]));
  await appendFile(p,Buffer.from([55]));
  assert.deepEqual(await readBounded(p),Buffer.from([0,1,255,127,55]));
}));
test('bounded file reading rejects a directory', async()=>withTemp(async(dir)=>{
  assert.equal(await readBounded(dir),null);
}));
test('bounded file reading refuses a symlink instead of traversing it', async()=>withTemp(async(dir)=>{
  const p=join(dir,'target.ply');
  await writeFile(p,'test');
  const link=join(dir,'link.ply');
  await symlink(p,link,'file');
  await assert.rejects(readBounded(link));
}));
test('oversized local asset is rejected from metadata without allocating it', async()=>withTemp(async(dir)=>{
  const p=join(dir,'list.ply'); await writeFile(p,'x');
  await truncate(p,64*1024*1024+1);
  await assert.rejects(readBounded(p),RangeError);
}));
test('compare never overwrites a preexisting report', async()=>withTemp(async(dir)=>{
  const input=join(dir,'input.ply'); await writeFile(input,'bogus');
  const dest=join(dir,'report'); await mkdir(dest);
  const reportFile=join(dest,'report.json'); await writeFile(reportFile,'old');
  const run=spawnSync(process.execPath,[CLI,'compare',input,'--out',dest],{encoding:'utf8'});
  assert.equal(run.status,2);
  assert.equal(await readFile(reportFile,'utf8'),'old');
}));
test('invalid asset produces a report without launching configured Chromium', async()=>withTemp(async(dir)=>{
  const input=join(dir,'private-canary-name.ply'); await writeFile(input,'PRIVATE_DATA');
  const dest=join(dir,'report');
  const run=spawnSync(process.execPath,[CLI,'compare',input,'--out',dest],{encoding:'utf8',
    env:{...process.env,SPLAT_PASSPORT_CHROMIUM:'/browser-not-for-invalid-input'}});
  assert.equal(run.status,2);
  const text=await readFile(join(dest,'report.json'),'utf8');
  const parsed=JSON.parse(text) as ComparisonReport;
  assert.equal(parsed.status,'invalid');
  assert.equal(parsed.browser_version,null);
  assert.deepEqual(parsed.lanes,[]);
  assert.doesNotMatch(text,/PRIVATE_DATA|private-canary-name|browser-not-for-invalid-input/);
}));
test('missing local file does not leak its path in an inspection report', async()=>withTemp(async(dir)=>{
  const run=spawnSync(process.execPath,[CLI,'inspect',join(dir,'private-path-canary')],{encoding:'utf8'});
  assert.equal(run.status,2);
  assert.equal(JSON.parse(run.stdout).code,'unreadable');
  assert.doesNotMatch(run.stdout+run.stderr,/private-path-canary/);
}));
test('usage errors do not echo unknown user-supplied input', () => {
  const run=spawnSync(process.execPath,[CLI,'--private-argument-canary'],{encoding:'utf8'});
  assert.equal(run.status,2);
  assert.match(run.stderr,/Use --help/);
  assert.doesNotMatch(run.stderr,/private-argument-canary/);
});

