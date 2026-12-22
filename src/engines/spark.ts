import { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import {
  Color,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import type { CameraSpec, EngineInfo } from "../types.js";

/** The harness owns the lifetime of its page, context and one captured canvas. */
export async function capture(
  canvas: HTMLCanvasElement,
  bytes: Uint8Array,
  spec: CameraSpec,
): Promise<EngineInfo> {
  const [width, height] = spec.viewport;
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: true,
    preserveDrawingBuffer: true,
  });
  if (!context) throw new Error("Spark could not create a WebGL2 context.");

  const renderer = new WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;

  const scene = new Scene();
  scene.background = new Color().setRGB(...spec.background_rgb, SRGBColorSpace);
  const camera = new PerspectiveCamera(
    spec.vertical_fov_degrees, width / height, spec.near, spec.far,
  );
  camera.position.set(...spec.position);
  camera.up.set(...spec.up);
  camera.lookAt(...spec.target);
  camera.updateMatrixWorld(true);

  const spark = new SparkRenderer({
    renderer,
    autoUpdate: false,
    enableLod: false,
    sortRadial: false,
  });
  scene.add(spark);
  let mesh: SplatMesh | undefined;
  try {
    // Own the input bytes in this lane even if the loader moves them into a worker.
    mesh = new SplatMesh({
      fileBytes: new Uint8Array(bytes),
      fileName: "asset.ply",
      enableLod: false,
      raycastable: false,
      editable: false,
    });
    await mesh.initialized;
    if (!mesh.isInitialized || mesh.numSplats < 1) {
      throw new Error("Spark decoded no renderable splats.");
    }
    scene.add(mesh);
    scene.updateMatrixWorld(true);

    // First set up the render viewport; then wait for the documented sort/update.
    renderer.render(scene, camera);
    await spark.update({ scene, camera });
    renderer.render(scene, camera);
    context.finish();
    if (context.isContextLost()) throw new Error("Spark lost its WebGL2 context.");
    if (context.getError() !== context.NO_ERROR) {
      throw new Error("Spark reported a WebGL2 drawing error.");
    }
    const debug = context.getExtension("WEBGL_debug_renderer_info");
    const device: unknown = context.getParameter(
      debug?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER,
    );
    return {
      engine: "spark",
      renderer: typeof device === "string" ? device : null,
      details: "Spark 2.4.0 / Three.js r180; WebGL2, no LOD, Z-depth sort",
    };
  } catch (error) {
    mesh?.dispose();
    spark.dispose();
    renderer.dispose();
    throw error;
  }
}
