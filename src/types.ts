export type Vec3 = [number, number, number];
export type Bounds = { min: Vec3; max: Vec3 };

export type PlyInspection = {
  schema_version: 1;
  status: 'supported' | 'unsupported' | 'invalid';
  format: 'binary_little_endian' | 'ascii' | 'binary_big_endian' | null;
  vertex_count: number | null;
  properties: string[];
  bounds: Bounds | null;
  code: string | null;
  message: string | null;
};

export type Engine = 'spark' | 'playcanvas';
export type CameraView = 'front' | 'side' | 'top';
export type CameraSpec = {
  viewport: [number, number];
  position: Vec3;
  target: Vec3;
  up: Vec3;
  vertical_fov_degrees: number;
  near: number;
  far: number;
  background_rgb: Vec3;
};

export type EngineInfo = { engine: Engine; renderer: string | null; details?: string };
export type Lane = {
  engine: Engine;
  version: string;
  status: 'captured' | 'unavailable' | 'blank';
  backend: string | null;
  image: string | null;
  diagnostic: string | null;
  non_background_pixels: number | null;
};
/** Optional camera fit; complete input bounds remain in inspection.bounds. */
export type FrameTrimming = {
  trim_percent_each_tail_per_axis: number;
  trimmed_rank_count_each_tail: number;
  center_count_outside_framing_bounds: number;
  bounds: Bounds;
};

export type ComparisonReport = {
  schema_version: 1;
  status: 'captured' | 'unsupported' | 'invalid' | 'unavailable' | 'inconclusive';
  input_sha256?: string | null;
  renderer_packages?: { '@sparkjsdev/spark': string | null; three: string | null; playcanvas: string | null };
  inspection: PlyInspection;
  camera: CameraSpec | null;
  /** Explicit compare-only preset. Omission retains the legacy front view. */
  camera_view?: CameraView;
  framing?: FrameTrimming;
  browser_version: string | null;
  lanes: Lane[];
  notices: string[];
};
