import assert from "node:assert/strict";
import test from "node:test";
import { inspectPly, MAX_HEADER_BYTES, MAX_PLY_BYTES, MAX_VERTICES } from "../src/ply.js";

const required = [
  "x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
  "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3",
];
type Row = Record<string, number>;

function ply(rows: Row[] = [{}], values: {
  properties?: string[];
  format?: string;
  version?: string;
  type?: string;
  count?: string;
  extraHeader?: string[];
  eol?: string;
} = {}): Buffer {
  const names = values.properties ?? required;
  const lines = [
    "ply", "format " + (values.format ?? "binary_little_endian") + " " + (values.version ?? "1.0"),
    "element vertex " + (values.count ?? rows.length),
    ...names.map(name => "property " + (values.type ?? "float") + " " + name),
    ...(values.extraHeader ?? []), "end_header", "",
  ];
  const head = Buffer.from(lines.join(values.eol ?? "\n"));
  const payload = Buffer.alloc(rows.length * names.length * 4);
  rows.forEach((row, i) => names.forEach((name, field) => {
    const defaultValue = name === "rot_0" ? 1 : name.startsWith("scale_") ? -3 : 0;
    payload.writeFloatLE(row[name] ?? defaultValue, (i * names.length + field) * 4);
  }));
  return Buffer.concat([head, payload]);
}

test("a complete DC-only record yields the recognized layout and point bounds", () => {
  const r = inspectPly(ply([{ x: 1, y: 2, z: 3 }]));
  assert.deepEqual(r, {
    schema_version: 1, status: "supported", format: "binary_little_endian",
    vertex_count: 1, properties: required, bounds: { min: [1, 2, 3], max: [1, 2, 3] },
    code: null, message: null,
  });
});

test("bounding axes update independently across ordered and negative points", () => {
  const r = inspectPly(ply([{ x: -3, y: 9, z: -1 }, { x: 4, y: -2, z: 8 }, { x: 2, y: 1, z: -6 }]));
  assert.deepEqual(r.bounds, { min: [-3, -2, -6], max: [4, 9, 8] });
  assert.equal(r.vertex_count, 3);
});

test("CRLF is recognized but not promised to both engine readers", () => {
  const r = inspectPly(ply([{ x: 1.5, y: -3.25, z: 4 }], { eol: "\r\n" }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_header_style");
  assert.equal(r.vertex_count, 1);
  assert.equal(r.bounds, null);
});

test("comments and object metadata are not repeated in results", () => {
  const r = inspectPly(ply([{}], { extraHeader: ["comment synthetic_private_name", "obj_info private_path_label"] }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_header_style");
  assert.ok(!JSON.stringify(r).includes("synthetic_private_name"));
  assert.ok(!JSON.stringify(r).includes("private_path_label"));
});

test("DataView respects a sliced input's nonzero byte offset", () => {
  const file = ply([{ x: 1.25, y: 0.5, z: -3 }]);
  const bytes = new Uint8Array(file.length + 20);
  bytes.set(file, 7);
  const r = inspectPly(bytes.subarray(7, 7 + file.length));
  assert.deepEqual(r.bounds?.min, [1.25, 0.5, -3]);
});

test("recognized arbitrarily ordered properties are interpreted by name", () => {
  const r = inspectPly(ply([{ x: 1.25, y: -0.25, z: 3 }], { properties: [...required].reverse() }));
  assert.equal(r.status, "supported");
  assert.deepEqual(r.bounds?.min, [1.25, -0.25, 3]);
  assert.deepEqual(r.properties, [...required].reverse());
});

test("complete conventional normals are permitted but not used as position", () => {
  const r = inspectPly(ply([{ y: 0.5, nx: 9, ny: -9, nz: 8 }], { properties: [...required, "nx", "ny", "nz"] }));
  assert.equal(r.status, "supported");
  assert.deepEqual(r.bounds?.min, [0, 0.5, 0]);
});

test("a partial normal field set is unsupported", () => {
  const r = inspectPly(ply([{}], { properties: [...required, "nz"] }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_profile");
});

test("higher-order spherical harmonics are not misrepresented as DC-only", () => {
  const r = inspectPly(ply([{}], { properties: [...required, "f_rest_0", "f_rest_1"] }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_property");
  assert.deepEqual(r.properties, required);
  assert.match(r.message ?? "", /Higher-order spherical harmonic/);
  assert.match(r.message ?? "", /f_rest_\*/);
  assert.equal(r.bounds, null);
});

test("recognized ASCII is explicitly unsupported rather than sent to little-endian decode", () => {
  const r = inspectPly(ply([{}], { format: "ascii" }));
  assert.equal(r.format, "ascii");
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_format");
  assert.match(r.message ?? "", /ASCII PLY.*binary little-endian/);
  assert.equal(r.bounds, null);
});

test("recognized binary big-endian is reported as unsupported", () => {
  const r = inspectPly(ply([{}], { format: "binary_big_endian" }));
  assert.equal(r.format, "binary_big_endian");
  assert.equal(r.code, "unsupported_format");
  assert.match(r.message ?? "", /Big-endian PLY/);
});

test("new version is not assumed to use the original grammar", () => {
  const r = inspectPly(ply([{}], { version: "2.0" }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_version");
});

test("unsupported header labels are not copied into the manifest or diagnostics", () => {
  const unknownType = inspectPly(ply([{}], { format: "not_a_public_encoding" }));
  const unknownProperty = inspectPly(ply([{}], { properties: [...required, "private_fixture_identifier"] }));
  assert.equal(unknownType.format, null);
  assert.equal(unknownType.status, "unsupported");
  assert.equal(unknownProperty.code, "unsupported_property");
  assert.ok(!JSON.stringify([unknownType, unknownProperty]).includes("private_fixture_identifier"));
  assert.ok(!JSON.stringify([unknownType, unknownProperty]).includes("not_a_public_encoding"));
});

test("duplicate names cannot override the first property offset", () => {
  const r = inspectPly(ply([{}], { properties: [...required, "x"] }));
  assert.equal(r.status, "invalid");
  assert.equal(r.code, "invalid_header");
});

test("duplicate vertex elements are invalid independently of their counts", () => {
  const r = inspectPly(ply([{}], { extraHeader: ["element vertex 0"] }));
  assert.equal(r.code, "invalid_header");
});

test("additional elements are unsupported even when their declared count is zero", () => {
  const r = inspectPly(ply([{}], { extraHeader: ["element face 0", "property list uchar int vertex_indices"] }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_element");
});

test("a list-valued property does not silently become scalar stride", () => {
  const r = inspectPly(ply([{}], { extraHeader: ["property list uchar float additional"] }));
  assert.equal(r.code, "unsupported_property");
  assert.equal(r.bounds, null);
});

test("binary double positions are explicitly outside the float32 preview profile", () => {
  const r = inspectPly(ply([{}], { type: "double" }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_property");
});

test("a generic point cloud without all Gaussian shape fields cannot be previewed", () => {
  const r = inspectPly(ply([{}], { properties: ["x", "y", "z"] }));
  assert.equal(r.status, "unsupported");
  assert.equal(r.code, "unsupported_profile");
  assert.match(r.message ?? "", /Missing required DC color properties/);
});

test("missing DC and unrelated property diagnostics retain failure codes and hide arbitrary labels", () => {
  const missing = inspectPly(ply([{}], { properties: required.filter(name => name !== "f_dc_1") }));
  assert.equal(missing.code, "unsupported_profile");
  assert.match(missing.message ?? "", /f_dc_0, f_dc_1 or f_dc_2/);
  const withUnknown = inspectPly(ply([{}], { properties: ["x", "y", "z", "synthetic_private_label"] }));
  assert.equal(withUnknown.code, "unsupported_property");
  assert.match(withUnknown.message ?? "", /lacks required DC color properties/);
  assert.ok(!JSON.stringify(withUnknown).includes("synthetic_private_label"));
  assert.equal(withUnknown.bounds, null);
});

test("zero vertices cannot produce a plausible-looking zero bounding box", () => {
  const r = inspectPly(ply([]));
  assert.equal(r.code, "empty_vertex");
  assert.equal(r.bounds, null);
});

test("negative, fractional, and unrepresentable declared counts are invalid", () => {
  for (const count of ["-1", "1.5", "9007199254740993"]) {
    assert.equal(inspectPly(ply([{}], { count })).code, "invalid_header");
  }
});

test("vertex cap is enforced without allocating a payload for the claimed count", () => {
  const r = inspectPly(ply([{}], { count: String(MAX_VERTICES + 1) }));
  assert.equal(r.status, "invalid");
  assert.equal(r.code, "vertex_limit");
});

test("header search stops before reading beyond its bounded prefix", () => {
  const giant = Buffer.from("ply\nformat binary_little_endian 1.0\ncomment " + "a".repeat(MAX_HEADER_BYTES) + "\nend_header\n");
  assert.equal(inspectPly(giant).code, "header_limit");
});

test("property declaration cap applies before examining their payload", () => {
  const extras = Array.from({ length: 129 }, (_, i) => "property float optional_" + i);
  assert.equal(inspectPly(ply([{}], { extraHeader: extras })).code, "property_limit");
});

test("file cap is checked before interpreting a header or reading its body", () => {
  assert.equal(inspectPly(new Uint8Array(MAX_PLY_BYTES + 1)).code, "file_limit");
});

test("magic bytes and a line-terminated end_header are required", () => {
  assert.equal(inspectPly(Buffer.from("not-ply\nformat binary_little_endian 1.0\nend_header\n")).code, "invalid_header");
  assert.equal(inspectPly(Buffer.from("ply\nformat binary_little_endian 1.0\nend_header")).code, "invalid_header");
});

test("payload with less than the declared stride is invalid", () => {
  const ordinary = ply();
  const r = inspectPly(ordinary.subarray(0, ordinary.length - 1));
  assert.equal(r.code, "payload_size");
  assert.equal(r.bounds, null);
});

test("trailing bytes are not quietly ignored after all declared vertices", () => {
  const withTrailing = Buffer.concat([ply(), Buffer.from([0])]);
  assert.equal(inspectPly(withTrailing).code, "payload_size");
});

test("non-finite values in positions and optional fields are invalid", () => {
  assert.equal(inspectPly(ply([{ x: Number.NaN }])).code, "non_finite");
  assert.equal(inspectPly(ply([{ ny: Number.POSITIVE_INFINITY }], { properties: [...required, "nx", "ny", "nz"] })).code, "non_finite");
});

test("zero and negligible rotation norms are invalid", () => {
  assert.equal(inspectPly(ply([{ rot_0: 0 }])).code, "invalid_rotation");
  assert.equal(inspectPly(ply([{ rot_0: 1e-9, rot_3: 1e-9 }])).code, "invalid_rotation");
});

test("a non-unit but well-defined rotation in the preview range passes", () => {
  assert.equal(inspectPly(ply([{ rot_0: 2, rot_2: 3 }])).status, "supported");
});

test("low and high accepted scale endpoints stay inside preview limits", () => {
  assert.equal(inspectPly(ply([{ scale_0: -20, scale_1: 12 }])).status, "supported");
});

test("finite extreme geometry or color is unsupported rather than claimed malformed", () => {
  const examples: Row[] = [{ x: 1_000_001 }, { scale_0: 12.125 }, { opacity: 10001 }, { rot_0: 1001 }];
  for (const record of examples) {
    const r = inspectPly(ply([record]));
    assert.equal(r.status, "unsupported");
    assert.equal(r.code, "preview_range");
  }
});

test("a malformed later vertex still overrides a valid but out-of-range earlier point", () => {
  const r = inspectPly(ply([{ x: 1_000_001 }, { y: Number.NaN }]));
  assert.equal(r.status, "invalid");
  assert.equal(r.code, "non_finite");
  assert.equal(r.bounds, null);
});

test("negative zero is canonicalized in bounds for reproducible output", () => {
  const r = inspectPly(ply([{ x: -0, y: -0, z: -0 }]));
  assert.deepEqual(r.bounds, { min: [0, 0, 0], max: [0, 0, 0] });
  assert.equal(JSON.stringify(r), JSON.stringify(inspectPly(ply())));
});

test("tab-separated and extra-space directives stay unsupported even if their tokens parse", () => {
  const valid = ply();
  const separator = valid.indexOf(Buffer.from("end_header\n")) + "end_header\n".length;
  const header = valid.subarray(0, separator).toString("ascii");
  for (const replacement of ["element\tvertex 1", "element  vertex 1"]) {
    const r = inspectPly(Buffer.concat([Buffer.from(header.replace("element vertex 1", replacement)), valid.subarray(separator)]));
    assert.equal(r.status, "unsupported");
    assert.equal(r.code, "unsupported_header_style");
  }
});

test("an alternate float32 token does not imply renderer compatibility", () => {
  assert.equal(inspectPly(ply([{}], { type: "float32" })).code, "unsupported_property");
});

test("plain comments can contain multiple spaces and are not exposed in the result", () => {
  const r = inspectPly(ply([{}], { extraHeader: ["comment  internal_marker  extra"] }));
  assert.equal(r.status, "supported");
  assert.ok(!JSON.stringify(r).includes("internal_marker"));
});


test("float32 quaternion magnitudes preserve hypot decisions around both limits", () => {
  for (const w of [0, 2**-149, 0.999999e-6, 1e-6, 1.000001e-6, 1e-5, 0.25, 315, 317, 999.9999, 1000, 1000.0001, 3.4e38]) {
    for (const other of [0, 1e-8, -0.3, 500]) {
      const norm = Math.hypot(Math.fround(w), Math.fround(other));
      const expected = norm < 1e-6 ? "invalid_rotation" : norm > 1000 ? "preview_range" : null;
      assert.equal(inspectPly(ply([{rot_0: w, rot_1: other}])).code, expected);
    }
  }
});

test("non-finite values in optional normals take precedence over rotation or range", () => {
  const fields = [...required, "nx", "ny", "nz"].reverse();
  for (const name of fields) {
    for (const invalid of [NaN, Infinity, -Infinity]) {
      assert.equal(inspectPly(ply([{rot_0: 0, opacity: 50_000, [name]: invalid}], {properties:fields})).code, "non_finite");
    }
  }
  assert.equal(inspectPly(ply([{nx: 3.4e38, ny: 3.4e38, nz: -3.4e38}], {properties:fields})).status, "supported");
});
