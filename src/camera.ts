import type { Bounds, CameraSpec, Vec3 } from './types.js';

export function fitCamera(bounds: Bounds): CameraSpec {
  const target = bounds.min.map((min, j) => min + (bounds.max[j] - min) / 2) as Vec3;
  const radius = Math.max(0.05, Math.hypot(...bounds.max.map((max, j) => (max - bounds.min[j]) / 2)));
  const vertical_fov_degrees = 42;
  const distance = 1.2 * radius / Math.tan(vertical_fov_degrees * Math.PI / 360);
  return {
    viewport: [720, 480], position: [target[0], target[1], target[2] + distance],
    target, up: [0, 1, 0], vertical_fov_degrees,
    near: Math.max(0.00001, distance - radius * 1.5), far: distance + radius * 6,
    background_rgb: [14 / 255, 20 / 255, 35 / 255],
  };
}
