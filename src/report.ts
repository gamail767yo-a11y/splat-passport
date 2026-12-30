import type { ComparisonReport } from './types.js';

export const NOTICES = [
  'Both lanes receive the same local PLY bytes, camera parameters and viewport, without file conversion.',
  'A capture is not a guarantee of equivalent engines. Sorting, cutoffs, color and blending may differ.',
  'The image-health check counts pixels differing from the top-left pixel; it is not a similarity or correctness score.',
  'A single view does not test other cameras, devices, browsers, file formats or hardware performance.',
];

const esc = (value: string): string => value.replace(/[&<>"']/g, (c) =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c] ?? c);

export function comparisonHTML(report: ComparisonReport): string {
  const cards = report.lanes.map((lane) => {
    const label = lane.engine === 'spark' ? 'Spark' : 'PlayCanvas';
    const image = lane.image === 'spark.png' || lane.image === 'playcanvas.png'
      ? '<img src="' + lane.image + '" alt="' + label + ' snapshot" width="720" height="480">' : '';
    const count = lane.status !== 'unavailable' && typeof lane.non_background_pixels === 'number'
      && Number.isFinite(lane.non_background_pixels) ? String(lane.non_background_pixels) : 'not measured';
    return '<section class="lane"><h2>' + label + ' <small>' + esc(lane.version) + '</small></h2><p class="flag">'
      + esc(lane.status) + '</p>' + image + (lane.backend ? '<p>Renderer: ' + esc(lane.backend) + '</p>' : '')
      + '<p>Non-background pixels: <strong>' + esc(count) + '</strong> (image-health count, not a similarity or quality score)</p>'
      + (lane.diagnostic ? '<p>' + esc(lane.diagnostic) + '</p>' : '') + '</section>';
  }).join('\n');
  // Explicit presets are optional v1 metadata. A legacy/implicit front report
  // keeps its original markup; rejected inputs can name a request without implying a capture.
  const view = report.camera_view
    ? '<p>Requested camera preset: <strong>' + esc(report.camera_view) + '</strong></p>' : '';
  const camera = report.camera 
    ? '<dl><dt>Viewport</dt><dd>720 × 480</dd><dt>Vertical FOV</dt><dd>' + esc(String(report.camera.vertical_fov_degrees))
      + '°</dd><dt>Camera</dt><dd><code>' + esc(JSON.stringify(report.camera.position)) + '</code></dd><dt>Target</dt><dd><code>'
      + esc(JSON.stringify(report.camera.target)) + '</code></dd>'
      + (report.camera_view ? '<dt>Up vector</dt><dd><code>' + esc(JSON.stringify(report.camera.up)) + '</code></dd>' : '')
      + '</dl>' : '';
  const provenance = (report.input_sha256 ? '<p>Input SHA-256: <code>' + esc(report.input_sha256) + '</code></p>' : '')
    + (report.renderer_packages ? '<p>Installed renderer packages: ' + Object.entries(report.renderer_packages)
      .map(([name, version]) => esc(name) + ' ' + esc(version ?? 'unknown')).join(', ') + '</p>' : '');
  const framing = report.framing
    ? '<p><strong>Trimmed camera framing</strong>: ' + esc(String(report.framing.trim_percent_each_tail_per_axis))
      + '% requested at each tail of each axis; ' + esc(String(report.framing.trimmed_rank_count_each_tail))
      + ' ranks per tail; ' + esc(String(report.framing.center_count_outside_framing_bounds))
      + ' centers outside the framing bounds. All input splats still go to both engines.</p><p>Framing bounds: <code>'
      + esc(JSON.stringify(report.framing.bounds)) + '</code></p>' : '';
  const bounds = report.inspection.bounds
    ? '<p>Center-coordinate bounds: <code>' + esc(JSON.stringify(report.inspection.bounds)) + '</code></p>' : '';
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'self\' file:; base-uri \'none\'">'
  + '<title>Splat Passport comparison</title><style>'
  + ':root{color-scheme:dark;color:#e5effd;background:#0a101e;font:16px/1.5 system-ui,sans-serif}*{box-sizing:border-box}body{margin:0}main{max-width:1220px;margin:auto;padding:24px}'
  + 'header{padding:25px 33px;background:linear-gradient(120deg,#17233a,#23351f);border:1px solid #3b4a60;border-radius:22px;color:#f4f8ff}header p{margin:.4em 0}'
  + 'h1{font-size:clamp(2rem,5vw,4rem);line-height:1.04;margin:.23em 0;letter-spacing:-.044em}.eyebrow,.flag{font-family:ui-monospace,monospace;color:#baf57c;text-transform:uppercase;letter-spacing:.08em;font-size:.8rem}.gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:20px 0}'
  + '.lane,.facts{background:#101b2e;border:1px solid #31435f;border-radius:14px;padding:14px 18px;min-width:0}.lane h2{margin:0}.lane small,.lane p:not(.flag){color:#b2c5df;font-size:.82rem}.lane img{display:block;width:100%;height:auto;background:#0e1423;border:1px solid #31435f;border-radius:8px}'
  + 'dl{display:grid;grid-template-columns:max-content 1fr;gap:.3em 1em}dd{margin:0}code{overflow-wrap:anywhere;color:#c2e2ff}li{margin:.25em 0}.facts{color:#d2e1f5}.facts h2{margin:.2em 0}@media(max-width:720px){main{padding:12px}.gallery{grid-template-columns:1fr}header{padding:17px 19px}}'
  + '</style></head><body><main><header><p class="eyebrow">Gaussian splatting / Local compatibility report</p><h1>Splat Passport</h1>'
  + '<p>One input. One camera. Two renderers.</p><p class="flag">' + esc(report.status) + '</p></header>'
  + '<div class="gallery">' + cards + '</div><section class="facts"><h2>Model and sampling scope</h2>'
  + '<p>' + esc(String(report.inspection.vertex_count ?? 'Unknown')) + ' vertices · '
  + esc(report.inspection.format ?? 'Unknown container') + '</p>'
  + (report.inspection.message ? '<p>' + esc(report.inspection.message) + '</p>' : '')
  + provenance + bounds + framing + view + camera + '<ul>' + report.notices.map((notice) => '<li>' + esc(notice) + '</li>').join('') + '</ul>'
  + '</section></main></body></html>\n';
}
