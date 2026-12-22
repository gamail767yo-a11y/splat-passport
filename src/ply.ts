import type { FrameTrimming, PlyInspection } from "./types.js";

export const MAX_PLY_BYTES = 64 * 1024 * 1024;
export const MAX_HEADER_BYTES = 64 * 1024;
export const MAX_VERTICES = 500_000;
export const MAX_PROPERTIES = 128;

const REQUIRED = [
  "x", "y", "z",
  "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
  "scale_0", "scale_1", "scale_2",
  "rot_0", "rot_1", "rot_2", "rot_3",
] as const;
const NORMALS = ["nx", "ny", "nz"] as const;
const KNOWN = new Set<string>([...REQUIRED, ...NORMALS]);
const FORMATS = new Set(["binary_little_endian", "binary_big_endian", "ascii"]);
const PLY_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/u;
const PLY_COUNT = /^[0-9]+$/u;
const PLY_VERSION = /^[0-9]+\.[0-9]+$/u;
const decoder = new TextDecoder("utf-8", { fatal: true });

type Dimensions = [number, number, number];
type Field = { name: string; type: string; isList: boolean };
type Element = { name: string; count: number; fields: Field[] };
type Header = { lines: string[]; offset: number; canonicalNewlines: boolean };
type Status = PlyInspection["status"];

/** Read only a bounded ASCII header, never decode the binary payload as text. */
function readHeader(bytes: Uint8Array): Header | "header_limit" | "invalid_header" {
  const end = Math.min(bytes.byteLength, MAX_HEADER_BYTES);
  const lines: string[] = [];
  let lineStart = 0;
  let canonicalNewlines = true;
  for (let i = 0; i < end; i++) {
    if (bytes[i] !== 10) continue;
    const hasCR = i > lineStart && bytes[i - 1] === 13;
    if (hasCR) canonicalNewlines = false;
    const lineEnd = hasCR ? i - 1 : i;
    for (let at = lineStart; at < lineEnd; at++) {
      const char = bytes[at]!;
      if ((char < 32 && char !== 9) || char > 126) return "invalid_header";
    }
    const line = decoder.decode(bytes.subarray(lineStart, lineEnd));
    lines.push(line);
    if (line.trim() === "end_header") return { lines, offset: i + 1, canonicalNewlines };
    lineStart = i + 1;
  }
  return bytes.byteLength >= MAX_HEADER_BYTES ? "header_limit" : "invalid_header";
}

function zeroCanonical(number: number): number {
  return number === 0 ? 0 : number;
}

/** Validate the supported one-element DC-only PLY preview contract without importing assets.
 * A recognized but unsupported layout does not imply its payload has been checked.
 */
export function inspectPly(bytes: Uint8Array): PlyInspection {
  let format: PlyInspection["format"] = null;
  let vertex_count: number | null = null;
  let properties: string[] = [];
  const finish = (status: Status, code: string | null, message: string | null,
                  bounds: PlyInspection["bounds"] = null): PlyInspection => ({
    schema_version: 1, status, format, vertex_count, properties, bounds, code, message,
  });
  const badHeader = () => finish("invalid", "invalid_header", "Not a well-formed PLY 1.0 header.");
  if (bytes.byteLength > MAX_PLY_BYTES) {
    return finish("invalid", "file_limit", "The PLY file exceeds the 64 MiB inspection limit.");
  }

  const header = readHeader(bytes);
  if (header === "header_limit") {
    return finish("invalid", "header_limit", "The PLY header does not end within 64 KiB.");
  }
  if (header === "invalid_header" || header.lines[0] !== "ply") return badHeader();
  const formatRow = header.lines[1]?.trim().split(/[ \t]+/u);
  if (formatRow?.length !== 3 || formatRow[0] !== "format" || !PLY_VERSION.test(formatRow[2]!)) {
    return badHeader();
  }
  const [, formatName, version] = formatRow;
  if (!FORMATS.has(formatName!)) {
    return finish("unsupported", "unsupported_format", "The declared PLY encoding is not supported.");
  }
  format = formatName as PlyInspection["format"];
  if (version !== "1.0") {
    return finish("unsupported", "unsupported_version", "Only PLY version 1.0 is supported.");
  }

  let headerStyle = header.canonicalNewlines && header.lines[1] === formatRow.join(" ") &&
    header.lines.at(-1) === "end_header";
  let extraMetadata = false;
  const elements: Element[] = [];
  let propertyCount = 0;
  let element: Element | undefined;
  for (const line of header.lines.slice(2, -1)) {
    const pieces = line.trim().split(/[ \t]+/u);
    const keyword = pieces[0];
    if (keyword === "comment") {
      if (line !== "comment" && !line.startsWith("comment ")) headerStyle = false;
      continue;
    }
    if (keyword === "obj_info") {
      extraMetadata = true;
      continue;
    }
    if (line !== pieces.join(" ")) headerStyle = false;
    if (keyword === "element") {
      const [, name, count] = pieces;
      if (pieces.length !== 3 || !PLY_NAME.test(name!) || !PLY_COUNT.test(count!)) return badHeader();
      const countNumber = Number(count);
      if (!Number.isSafeInteger(countNumber) || elements.some(e => e.name === name)) return badHeader();
      if (elements.length === 64) {
        return finish("invalid", "element_limit", "PLY inspection allows at most 64 element declarations.");
      }
      element = { name: name!, count: countNumber, fields: [] };
      elements.push(element);
      if (name === "vertex") vertex_count = countNumber;
    } else if (keyword === "property" && element) {
      const isList = pieces[1] === "list";
      const name = isList ? pieces[4] : pieces[2];
      const type = isList ? pieces[3] : pieces[1];
      const countType = isList ? pieces[2] : undefined;
      if (pieces.length !== (isList ? 5 : 3) || !PLY_NAME.test(name!) || !PLY_NAME.test(type!) ||
          (isList && !PLY_NAME.test(countType!)) || element.fields.some(f => f.name === name)) {
        return badHeader();
      }
      if (propertyCount === MAX_PROPERTIES) {
        return finish("invalid", "property_limit", "PLY inspection allows at most 128 property declarations.");
      }
      propertyCount++;
      element.fields.push({ name: name!, type: type!, isList });
    } else {
      return badHeader();
    }
  }
  if (elements.length === 0) return badHeader();
  const vertex = elements.find(e => e.name === "vertex");
  if (vertex) properties = vertex.fields.filter(p => KNOWN.has(p.name)).map(p => p.name);

  if (format !== "binary_little_endian") {
    return finish("unsupported", "unsupported_format", "Only binary little-endian PLY can be previewed.");
  }
  if (!headerStyle || extraMetadata) {
    return finish("unsupported", "unsupported_header_style",
      "The two preview engines require LF, single spaces on directives, and no obj_info metadata.");
  }
  if (!vertex || elements.length !== 1) {
    return finish("unsupported", "unsupported_element", "Preview requires exactly one vertex element.");
  }
  if (vertex.count === 0) {
    return finish("unsupported", "empty_vertex", "A zero-vertex PLY cannot be previewed.");
  }
  if (vertex.count > MAX_VERTICES) {
    return finish("invalid", "vertex_limit", "PLY inspection allows at most 500,000 vertices.");
  }
  if (vertex.fields.some(p => p.isList || p.type !== "float")) {
    return finish("unsupported", "unsupported_property", "Preview requires float32 scalar vertex properties.");
  }
  if (vertex.fields.some(p => !KNOWN.has(p.name))) {
    return finish("unsupported", "unsupported_property",
      "Vertex properties outside the DC-only Gaussian profile cannot be previewed.");
  }

  const indices = new Map<string, number>(vertex.fields.map((p, index) => [p.name, index]));
  const normalCount = NORMALS.filter(name => indices.has(name)).length;
  if (REQUIRED.some(name => !indices.has(name)) || (normalCount !== 0 && normalCount !== 3)) {
    return finish("unsupported", "unsupported_profile",
      "Preview requires the DC-only Gaussian properties and either all or no normal components.");
  }

  const stride = vertex.fields.length * 4;
  if (bytes.byteLength - header.offset !== vertex.count * stride) {
    return finish("invalid", "payload_size", "The binary payload size does not match the declared vertex count and layout.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const position = ["x", "y", "z"].map(name => indices.get(name)!);
  const scale = [indices.get("scale_0")!, indices.get("scale_1")!, indices.get("scale_2")!];
  const colorOpacity = ["f_dc_0", "f_dc_1", "f_dc_2", "opacity"].map(name => indices.get(name)!);
  const rot0 = indices.get("rot_0")!;
  const rot1 = indices.get("rot_1")!;
  const rot2 = indices.get("rot_2")!;
  const rot3 = indices.get("rot_3")!;
  const rowValues = new Float32Array(vertex.fields.length);
  const min: Dimensions = [Infinity, Infinity, Infinity];
  const max: Dimensions = [-Infinity, -Infinity, -Infinity];
  let outsideRange = false;
  for (let row = 0; row < vertex.count; row++) {
    const base = header.offset + row * stride;
    for (let field = 0; field < rowValues.length; field++) {
      const value = view.getFloat32(base + field * 4, true);
      if (!Number.isFinite(value)) {
        return finish("invalid", "non_finite", "A vertex contains a non-finite float32 value.");
      }
      rowValues[field] = value;
    }
    const length = Math.hypot(rowValues[rot0]!, rowValues[rot1]!, rowValues[rot2]!, rowValues[rot3]!);
    if (length < 1e-6) {
      return finish("invalid", "invalid_rotation", "A vertex rotation quaternion has a zero or negligible norm.");
    }
    outsideRange ||= length > 1000
      || scale.some(index => rowValues[index]! < -20 || rowValues[index]! > 12)
      || colorOpacity.some(index => Math.abs(rowValues[index]!) > 10_000);
    for (let axis = 0; axis < 3; axis++) {
      const value = zeroCanonical(rowValues[position[axis]!]!);
      if (Math.abs(value) > 1_000_000) outsideRange = true;
      min[axis] = Math.min(min[axis]!, value);
      max[axis] = Math.max(max[axis]!, value);
    }
  }

  if (outsideRange) {
    return finish("unsupported", "preview_range", "Vertex values exceed the documented local preview range.", { min, max });
  }
  return finish("supported", null, null, { min, max });
}


/** Re-read only validated coordinate fields to choose shared camera bounds.
 * No vertices, color, scale, input bytes or renderer settings are rewritten.
 */
export function trimmedFrameBounds(bytes: Uint8Array, inspected: PlyInspection, percent: number): FrameTrimming {
  if (inspected.status !== "supported" || !inspected.bounds || !inspected.vertex_count ||
      !Number.isInteger(percent) || percent < 1 || percent > 10) {
    throw new RangeError("Expected supported PLY and integer tail percentage 1...10.");
  }
  const count = inspected.vertex_count;
  const rank = Math.floor(count * percent / 100);
  if (rank === 0) return { trim_percent_each_tail_per_axis: percent, trimmed_rank_count_each_tail: 0,
    center_count_outside_framing_bounds: 0, bounds: inspected.bounds };
  const header = readHeader(bytes);
  if (typeof header === "string") throw new RangeError("Expected validated PLY header.");
  const axisOffsets = ["x", "y", "z"].map(name => inspected.properties.indexOf(name) * 4);
  const stride = inspected.properties.length * 4;
  if (axisOffsets.some(i => i < 0) || bytes.byteLength !== header.offset + stride * count) {
    throw new RangeError("Expected a matching PLY inspection.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const orderStats = new Float32Array(count);
  const min: Dimensions = [0, 0, 0], max: Dimensions = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    let location = header.offset + axisOffsets[axis]!;
    for (let i = 0; i < count; i++, location += stride) orderStats[i] = view.getFloat32(location, true);
    orderStats.sort();
    min[axis] = zeroCanonical(orderStats[rank]!);
    max[axis] = zeroCanonical(orderStats[count - rank - 1]!);
  }
  let outside = 0;
  for (let i = 0; i < count; i++) {
    const location = header.offset + stride * i;
    if (axisOffsets.some((offset, axis) => {
      const value = view.getFloat32(location + offset, true);
      return value < min[axis]! || value > max[axis]!;
    })) outside++;
  }
  return { trim_percent_each_tail_per_axis: percent, trimmed_rank_count_each_tail: rank,
    center_count_outside_framing_bounds: outside, bounds: { min, max } };
}
