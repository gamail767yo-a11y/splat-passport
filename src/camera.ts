import type { Bounds, CameraSpec, CameraView, Vec3 } from './types.js';

/** View from +Z (front), +X (side), or +Y (top). Top uses -Z up. */
export function fitCamera(bounds: Bounds, view: CameraView = 'front'): CameraSpec {
  const target = bounds.min.map((min, j) => min + (bounds.max[j] - min) / 2) as Vec3;
  const radius = Math.max(0.05, Math.hypot(...bounds.max.map((max, j) => (max - bounds.min[j]) / 2)));
  const vertical_fov_degrees = 42;
  const distance = 1.2 * radius / Math.tan(vertical_fov_degrees * Math.PI / 360);
  const position: Vec3 = [...target];
  const axis = view === 'side' ? 0 : view === 'top' ? 1 : 2;
  position[axis] += distance;
  const up: Vec3 = view === 'top' ? [0, 0, -1] : [0, 1, 0];
  return {
    viewport: [720, 480], position,
    target, up, vertical_fov_degrees,
    near: Math.max(0.00001, distance - radius * 1.5), far: distance + radius * 6,
    background_rgb: [14 / 255, 20 / 255, 35 / 255],
  };
}
