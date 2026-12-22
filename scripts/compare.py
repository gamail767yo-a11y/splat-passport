#!/usr/bin/env python3
"""Independent fixture oracle. Requires Pillow only when checking real PNGs."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "dist/src/cli.js"
FIXTURES = {
    "calibration.ply": (
        4, (-1.25, -0.75, -0.5), (1.5, 0.875, 0.75)
    ),
    "orbital-garden.ply": (
        261, (-1.67041015625, -1.28076171875, -0.300048828125),
        (1.67041015625, 1.28076171875, 0.3199999928474426)
    ),
}

def read_fixture(path):
    """Small independent all-f32 synthetic PLY decoder, not a general loader."""
    source = path.read_bytes()
    header, marker, body = source.partition(b"end_header\n")
    assert marker
    lines = header.decode("ascii").splitlines()
    assert lines[:2] == ["ply", "format binary_little_endian 1.0"]
    element, = [line.split() for line in lines if line.startswith("element ")]
    assert element[:2] == ["element", "vertex"]
    fields = [line.split() for line in lines if line.startswith("property ")]
    assert all(len(item) == 3 and item[1] == "float" for item in fields)
    names = [field[2] for field in fields]
    assert len(names) == len(set(names))
    assert len(body) == 4 * len(names) * int(element[2])
    rows = list(struct.iter_unpack("<" + "f" * len(names), body))
    assert all(math.isfinite(value) for row in rows for value in row)
    axes = tuple(names.index(axis) for axis in ("x", "y", "z"))
    points = [tuple(row[axis] for axis in axes) for row in rows]
    by_axis = tuple(zip(*points))
    bounds = {"min": list(map(min, by_axis)), "max": list(map(max, by_axis))}
    return points, bounds, names


def invoke(*args):
    return json.loads(subprocess.check_output(["node", str(CLI), *map(str, args)],
                                              cwd=ROOT, timeout=60))


def verify_upstream(executable, path, count, bounds):
    version = subprocess.check_output([executable, "--version"], text=True, timeout=30,
                                      stderr=subprocess.STDOUT)
    assert version.split()[:2] == ["splat-transform", "v3.13.1"], version
    stdout = subprocess.check_output(
        [executable, "--quiet", "--gpu", "cpu", str(path), "--stats", "json", "null"],
        text=True, timeout=30,
    )
    report = json.loads(stdout)
    assert report["numGaussians"] == count and report["shBands"] == 0
    detail, = report["stats"]
    assert detail["numGaussians"] == count
    for bound in ("min", "max"):
        for axis, expected in zip(("x", "y", "z"), bounds[bound]):
            number = detail["data"][bound][detail["columns"].index(axis)]
            # This version prints decimal-rounded statistics.
            assert math.isclose(number, expected, rel_tol=0, abs_tol=1e-6), (
                path, bound, axis, number, expected
            )
    print(f"{path.name}: also agrees with SplatTransform 3.13.1 for count and XYZ extrema "
          "within 1e-6 scene units.")


def verify_structure(upstream):
    fixtures = {}
    for name, (count, low, high) in FIXTURES.items():
        path = ROOT / "examples" / name
        points, bounds, properties = read_fixture(path)
        assert (len(points), tuple(bounds["min"]), tuple(bounds["max"])) == (count, low, high)
        actual = invoke("inspect", path)
        assert actual["schema_version"] == 1 and actual["status"] == "supported"
        assert actual["vertex_count"] == count and actual["bounds"] == bounds
        assert actual["properties"] == properties
        fixtures[name] = (points, actual)
        print(f"{name}: {count} points; CLI agrees with Python struct and fixed geometry.")
        if upstream:
            verify_upstream(upstream, path, count, bounds)
    return fixtures


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def cross(a, b):
    return (a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0])


def unit(a):
    return tuple(value / math.sqrt(dot(a, a)) for value in a)


def project(world_point, camera):
    # Independent perspective projection; each lane receives the same spec.
    width, height = camera["viewport"]
    forward = unit(sub(camera["target"], camera["position"]))
    right = unit(cross(forward, camera["up"]))
    up = cross(right, forward)
    rel = sub(world_point, camera["position"])
    depth = dot(rel, forward)
    assert camera["near"] < depth < camera["far"]
    focal_px = height / (2 * math.tan(math.radians(camera["vertical_fov_degrees"]) / 2))
    return (round(width / 2 + focal_px * dot(rel, right) / depth),
            round(height / 2 - focal_px * dot(rel, up) / depth))


def verify_visuals(directory, fixture):
    from PIL import Image  # Optional; core metadata comparison is stdlib-only.

    points, inspection = fixture
    report = json.loads((directory / "report.json").read_text())
    assert report["schema_version"] == 1 and report["status"] == "captured", report
    assert report["inspection"] == inspection
    camera = report["camera"]
    assert camera["viewport"] == [720, 480]
    assert camera["position"][2] > camera["target"][2] and camera["up"] == [0, 1, 0]
    assert set(row["engine"] for row in report["lanes"]) == {"playcanvas", "spark"}
    projected = [project(point, camera) for point in points[:5]]
    left, right, top, bottom, center = projected
    assert left[0] < center[0] < right[0] and top[1] < center[1] < bottom[1]
    roles = ("cyan-left", "orange-right", "violet-top", "teal-bottom", "light-center")
    predicates = (
        lambda r, g, b: min(g, b) - r > 20,
        lambda r, g, b: r - g > 20 and r - b > 20,
        lambda r, g, b: min(r, b) - g > 12,
        lambda r, g, b: g - r > 20 and g - b > 10,
        lambda r, g, b: min(r, g, b) > 112 and max(r, g, b) - min(r, g, b) < 60,
    )
    for lane in report["lanes"]:
        name = lane["engine"]
        assert lane["status"] == "captured" and lane["image"] == f"{name}.png", lane
        with Image.open(directory / lane["image"]) as handle:
            assert handle.format == "PNG" and list(handle.size) == camera["viewport"]
            image = handle.convert("RGB")
        background, background_count = Counter(struct.iter_unpack("BBB", image.tobytes())).most_common(1)[0]
        assert background_count / (image.width * image.height) > 0.50
        foreground = image.width * image.height - background_count
        assert foreground > 1000, (name, background, foreground)
        for role, (x, y), matches in zip(roles, projected, predicates):
            radius = 4
            assert (radius <= x < image.width - radius and radius <= y < image.height - radius)
            patch = image.crop((x-radius, y-radius, x+radius+1, y+radius+1))
            assert sum(matches(*rgb) for rgb in struct.iter_unpack("BBB", patch.tobytes())) >= 30, (
                name, role, (x, y), image.getpixel((x, y))
            )
        print(f"{name} {lane['version']}: all five projected landmarks; "
              f"{foreground} exact non-modal RGB pixels (not a parity score).")
    print("Browser: " + str(report["browser_version"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture", type=Path, help="fresh orbital-garden compare output directory")
    parser.add_argument("--splat-transform", type=Path, help="optional pinned v3.13.1 CLI")
    args = parser.parse_args()
    fixtures = verify_structure(str(args.splat_transform.resolve()) if args.splat_transform else None)
    if args.capture:
        verify_visuals(args.capture, fixtures["orbital-garden.ply"])


if __name__ == "__main__":
    main()
