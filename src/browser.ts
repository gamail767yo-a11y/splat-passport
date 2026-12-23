import { fileURLToPath } from 'node:url';
import { join, isAbsolute } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium, type Browser } from 'playwright';
import { rendererPackages } from './provenance.js';
import { visiblePixels } from './health.js';
import type { CameraSpec, Engine, EngineInfo, Lane } from './types.js';

const ORIGIN = 'https://splat-passport.invalid';
const BROWSER_TIMEOUT_MS = 25_000;
const installed = rendererPackages();
const VERSIONS: Record<Engine, string> = { spark: installed['@sparkjsdev/spark'] ?? 'unknown', playcanvas: installed.playcanvas ?? 'unknown' };
const ENGINES: Engine[] = ['spark', 'playcanvas'];

const HTML = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden}canvas{display:block}</style><canvas></canvas><script defer src="/viewer.js"></script>';
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self' blob:; worker-src blob:; img-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

type BrowserResult = { ok: true; info: EngineInfo } | { ok: false; stage: 'asset' | 'engine' };

function unavailable(engine: Engine, diagnostic: string): Lane {
  return { engine, version: VERSIONS[engine], status: 'unavailable', backend: null,
    image: null, diagnostic, non_background_pixels: null };
}

export function safeRenderer(renderer: unknown): string | null {
  if (typeof renderer !== 'string') return null;
  const clean = renderer.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 200);
  return clean || null;
}

async function bundle(engine: Engine, camera: CameraSpec): Promise<Buffer> {
  const path = fileURLToPath(new URL('./engines/' + engine + '.js', import.meta.url));
  const script = [
    'import {capture} from ' + JSON.stringify(path) + ';',
    'const camera = ' + JSON.stringify(camera) + ';',
    'async function run() {',
    '  let stage = "asset";',
    '  try {',
    '    const response = await fetch("/asset.ply", {redirect:"error", credentials:"omit"});',
    '    if (!response.ok) throw Error();',
    '    const bytes = new Uint8Array(await response.arrayBuffer());',
    '    stage = "engine";',
    '    const canvas = document.querySelector("canvas");',
    '    canvas.width = camera.viewport[0]; canvas.height = camera.viewport[1];',
    '    const info = await capture(canvas, bytes, camera);',
    '    window.__splatPassport = {ok:true, info};',
    '  } catch { window.__splatPassport = {ok:false, stage}; }',
    '}',
    'void run();',
  ].join('\n');
  const result = await build({
    stdin: { contents: script, sourcefile: 'browser-viewer.js', resolveDir: fileURLToPath(new URL('../..', import.meta.url)) },
    write: false, bundle: true, outfile: 'viewer.js', platform: 'browser', format: 'iife',
    target: 'chrome130', conditions: ['production'], logLevel: 'silent', minify: true,
  });
  if (result.outputFiles.length !== 1) throw new Error('Viewer cannot bundle to one script');
  return Buffer.from(result.outputFiles[0].contents);
}

async function lane(
  browser: Browser, engine: Engine, bytes: Buffer, camera: CameraSpec, out: string,
): Promise<Lane> {
  const js = await bundle(engine, camera).catch(() => null);
  if (!js) return unavailable(engine, 'Engine bundle could not be loaded.');
  const context = await browser.newContext({
    viewport: { width: camera.viewport[0], height: camera.viewport[1] },
    deviceScaleFactor: 1, serviceWorkers: 'block', acceptDownloads: false,
  });
  try {
    await context.routeWebSocket('**/*', (socket) => socket.close());
    await context.route('**/*', async (route) => {
      const url = route.request().url();
      if (route.request().method() !== 'GET') return route.abort();
      if (url === ORIGIN + '/') {
        return route.fulfill({ body: HTML, contentType: 'text/html; charset=utf-8',
          headers: { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' } });
      }
      if (url === ORIGIN + '/viewer.js') return route.fulfill({ body: js, contentType: 'application/javascript' });
      if (url === ORIGIN + '/asset.ply') return route.fulfill({ body: bytes, contentType: 'application/octet-stream' });
      return route.abort();
    });
    const page = await context.newPage();
    let failed = false;
    page.on('pageerror', () => { failed = true; });
    await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded', timeout: BROWSER_TIMEOUT_MS });
    await page.waitForFunction(() => '__splatPassport' in window, undefined, { timeout: BROWSER_TIMEOUT_MS });
    const result = await page.evaluate(
      () => (window as Window & { __splatPassport?: BrowserResult }).__splatPassport,
    );
    if (failed || !result || !result.ok || result.info.engine !== engine) {
      return unavailable(engine, result && !result.ok && result.stage === 'asset'
        ? 'Could not deliver local PLY bytes to the viewer.'
        : 'Engine did not produce a usable, sorted frame.');
    }
    const png = await page.locator('canvas').screenshot({ type: 'png', timeout: BROWSER_TIMEOUT_MS });
    const count = visiblePixels(png, camera.viewport);
    const image = engine + '.png';
    await writeFile(join(out, image), png, { flag: 'wx' });
    const blank = count < 16;
    return { engine, version: VERSIONS[engine], status: blank ? 'blank' : 'captured',
      backend: safeRenderer(result.info.renderer), image, non_background_pixels: count,
      diagnostic: blank ? 'Near-uniform image; a visual capture could not be confirmed.' : null };
  } catch {
    return unavailable(engine, 'Browser capture failed or did not settle before the timeout.');
  } finally {
    await context.close().catch(() => {});
  }
}

export async function capturePair(
  bytes: Buffer, camera: CameraSpec, out: string, software = false,
): Promise<{ browser_version: string | null; renderer_packages: typeof installed; lanes: Lane[] }> {
  let browser: Browser | undefined;
  try {
    const executablePath = process.env.SPLAT_PASSPORT_CHROMIUM;
    if (executablePath && !isAbsolute(executablePath)) throw new Error('Chromium override must be absolute');
    browser = await chromium.launch({
      headless: true, timeout: BROWSER_TIMEOUT_MS, executablePath,
      args: software ? ['--use-gl=angle', '--use-angle=swiftshader'] : [],
    });
  } catch {
    return { browser_version: null, renderer_packages: installed, lanes: ENGINES.map((e) => unavailable(e,
      'Chromium could not start. Install the pinned browser shell or check the absolute executable override.')) };
  }
  try {
    const lanes: Lane[] = [];
    for (const engine of ENGINES) {
      lanes.push(await lane(browser, engine, bytes, camera, out)
        .catch(() => unavailable(engine, 'Could not open an isolated browser context.')));
    }
    return { browser_version: browser.version(), renderer_packages: installed, lanes };
  } finally {
    await browser.close().catch(() => {});
  }
}

