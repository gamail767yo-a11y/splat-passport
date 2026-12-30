#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { constants, realpathSync, type BigIntStats } from 'node:fs';
import { lstat, mkdir, open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPly, MAX_PLY_BYTES, trimmedFrameBounds } from './ply.js';
import { fitCamera } from './camera.js';
import { comparisonHTML, NOTICES } from './report.js';
import type { CameraView, ComparisonReport, PlyInspection } from './types.js';

const VERSION = '0.4.0';
const HELP = [
  'Splat Passport ' + VERSION,
  'Usage: splat-passport inspect <local.ply>',
  '       splat-passport compare <local.ply> --out <new-directory> [--software] [--trim-frame-percent 1..10] [--view front|side|top]',
  'Comparison: 0 = two visible snapshots, 1 = near-uniform output,',
  '            2 = unsupported input or unavailable comparison.',
  'Reports describe this one camera and do not certify equivalent rendering.',
].join('\n') + '\n';

type Options =
  | { kind: 'help' | 'version' }
  | { kind: 'inspect'; path: string }
  | { kind: 'compare'; path: string; out: string; software: boolean; trimFramePercent?: number; view?: CameraView };

function isView(value: unknown): value is CameraView {
  return value === 'front' || value === 'side' || value === 'top';
}

export function parseArgs(args: string[]): Options | null {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { kind: 'help' };
  if (args.length === 1 && ['--version', '-V'].includes(args[0])) return { kind: 'version' };
  if (!args[1] || args[1].startsWith('-')) return null;
  if (args[0] === 'inspect' && args.length === 2) return { kind: 'inspect', path: args[1] };
  if (args[0] !== 'compare') return null;
  let out: string | undefined;
  let software = false;
  let trimFramePercent: number | undefined;
  let view: CameraView | undefined;
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--out' && out === undefined && args[i + 1] && !args[i + 1].startsWith('-')) out = args[++i];
    else if (args[i] === '--software' && !software) software = true;
    else if (args[i] === '--trim-frame-percent' && trimFramePercent === undefined && /^(?:[1-9]|10)$/u.test(args[i + 1] ?? '')) {
      trimFramePercent = Number(args[++i]);
    } else if (args[i] === '--view' && view === undefined) {
      const value = args[++i];
      if (!isView(value)) return null;
      view = value;
    } else return null;
  }
  return out ? { kind: 'compare', path: args[1], out, software,
    ...(trimFramePercent === undefined ? {} : { trimFramePercent }),
    ...(view === undefined ? {} : { view }) } : null;
}

export async function readBounded(path: string): Promise<Buffer | null> {
  // Windows may not expose O_NOFOLLOW. Inspect the named final component
  // explicitly, then compare file identity before reading and before returning.
  // On platforms with O_NOFOLLOW, keep the kernel's additional protection.
  const initial = await lstat(path, { bigint: true });
  if (initial.isSymbolicLink()) throw new Error('Expected a regular local file.');
  if (!initial.isFile()) return null;
  const same = (left: BigIntStats, right: BigIntStats) =>
    left.dev === right.dev && left.ino === right.ino && left.size === right.size &&
    left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
  try {
    const type = await file.stat({ bigint: true });
    if (!type.isFile() || !same(initial, type)) return null;
    if (type.size > BigInt(MAX_PLY_BYTES)) throw new RangeError();
    const size = Number(type.size);
    const buffer = Buffer.allocUnsafe(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const final = await file.stat({ bigint: true });
    const named = await lstat(path, { bigint: true });
    return offset === size && named.isFile() && same(type, final) && same(type, named)
      ? buffer.subarray(0, offset) : null;
  } finally {
    await file.close();
  }
}

function invalid(code: string, message: string): PlyInspection {
  return { schema_version: 1, status: 'invalid', format: null,
    vertex_count: null, properties: [], bounds: null, code, message };
}

export function outcome(report: ComparisonReport): number {
  if (report.status === 'captured') return 0;
  if (report.status === 'inconclusive') return 1;
  return 2;
}

export async function main(args: string[]): Promise<number> {
  const options = parseArgs(args);
  if (!options) {
    process.stderr.write('Invalid arguments. Use --help.\n');
    return 2;
  }
  if (options.kind === 'help') { process.stdout.write(HELP); return 0; }
  if (options.kind === 'version') { process.stdout.write(VERSION + '\n'); return 0; }
  if (!('path' in options)) return 2;

  let loaded: Buffer | null = null;
  let inspection: PlyInspection;
  try {
    loaded = await readBounded(options.path);
    inspection = loaded ? inspectPly(loaded) : invalid('unreadable', 'Expected an unchanged regular local file.');
  } catch (error) {
    inspection = error instanceof RangeError
      ? invalid('file_limit', 'The PLY file exceeds the 64 MiB inspection limit.')
      : invalid('unreadable', 'Could not read an unchanged regular local file.');
  }
  if (options.kind === 'inspect') {
    process.stdout.write(JSON.stringify(inspection, null, 2) + '\n');
    return inspection.status === 'supported' ? 0 : 2;
  }

  try {
    await mkdir(options.out);
  } catch {
    process.stderr.write('Cannot create report directory. Choose a new directory with an existing writable parent.\n');
    return 2;
  }

  const report: ComparisonReport = {
    schema_version: 1, status: inspection.status === 'supported' ? 'unavailable' : inspection.status,
    input_sha256: loaded === null ? null : createHash('sha256').update(loaded).digest('hex'),
    inspection, camera: null, ...(options.view === undefined ? {} : { camera_view: options.view }),
    browser_version: null, lanes: [], notices: [...NOTICES],
  };
  if (inspection.status === 'supported' && inspection.bounds && loaded) {
    try {
      if (options.trimFramePercent !== undefined) {
        report.framing = trimmedFrameBounds(loaded, inspection, options.trimFramePercent);
        report.notices.push('Trimmed camera framing can omit distant geometry from the chosen view; no splats were removed or altered.');
      }
      report.camera = fitCamera(report.framing?.bounds ?? inspection.bounds, options.view);
      const { capturePair } = await import('./browser.js');
      const pair = await capturePair(loaded, report.camera, options.out, options.software);
      report.renderer_packages = pair.renderer_packages;
      report.browser_version = pair.browser_version;
      report.lanes = pair.lanes;
      if (pair.lanes.length === 2 && pair.lanes.every((lane) => lane.status === 'captured')) report.status = 'captured';
      else if (pair.lanes.length === 2 && pair.lanes.every((lane) => lane.status !== 'unavailable')) report.status = 'inconclusive';
    } catch {
      report.notices.push('The browser driver could not run.');
    }
  } else {
    report.notices.push('No browser was started for this input.');
  }

  try {
    await writeFile(join(options.out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    await writeFile(join(options.out, 'index.html'), comparisonHTML(report), { flag: 'wx' });
  } catch {
    process.stderr.write('Cannot finish writing the report files.\n');
    return 2;
  }
  process.stdout.write(JSON.stringify({ status: report.status, report: 'report.json' }) + '\n');
  return outcome(report);
}

function isEntryPoint(): boolean {
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); }
  catch { return false; }
}
if (isEntryPoint()) {
  process.exitCode = await main(process.argv.slice(2));
}

