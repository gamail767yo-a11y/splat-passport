import {
  Application, Asset, Color, Entity, GAMMA_SRGB, RESOLUTION_FIXED, TONEMAP_NONE, WebglGraphicsDevice,
} from 'playcanvas';
import type { CameraSpec, EngineInfo } from '../types.js';

/** Native PlayCanvas asset loader and sorted GSplat frame, not a converted stand-in. */
export async function capture(
  canvas: HTMLCanvasElement, bytes: Uint8Array, spec: CameraSpec,
): Promise<EngineInfo> {
  const [width, height] = spec.viewport;
  const app = new Application(canvas, {
    devtools: false,
    graphicsDeviceOptions: { alpha: false, antialias: false, preserveDrawingBuffer: true },
  });
  app.setCanvasResolution(RESOLUTION_FIXED, width, height);

  const device = app.graphicsDevice;
  if (!(device instanceof WebglGraphicsDevice)) throw new Error('Expected PlayCanvas WebGL2');
  device.maxPixelRatio = 1;
  const gl = device.gl;

  const blob = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
  try {
    const asset = new Asset('Model', 'gsplat', { url: blob, filename: 'asset.ply' });
    await new Promise<void>((resolve, reject) => {
      asset.once('load', () => resolve());
      asset.once('error', () => reject(new Error('PlayCanvas PLY asset did not load')));
      app.assets.add(asset);
      app.assets.load(asset);
    });
    if (!asset.resource) throw new Error('PlayCanvas produced no GSplat resource');

    const camera = new Entity('Shared camera');
    camera.addComponent('camera', {
      clearColor: new Color(...spec.background_rgb),
      fov: spec.vertical_fov_degrees,
      horizontalFov: false, nearClip: spec.near, farClip: spec.far,
      toneMapping: TONEMAP_NONE, gammaCorrection: GAMMA_SRGB,
    });
    camera.setPosition(...spec.position);
    camera.lookAt(...spec.target, ...spec.up);
    app.root.addChild(camera);

    const splat = new Entity('PLY');
    splat.addComponent('gsplat', { asset, unified: true });
    app.root.addChild(splat);

    const gsplatSystem = app.systems.gsplat;
    if (!gsplatSystem) throw new Error('GSplat system is missing');
    const sortedFrame = new Promise<void>((resolve) => {
      const registration = gsplatSystem.on('frame:ready', (readyCamera, _layer, ready, loadingCount) => {
        if (readyCamera === camera.camera && ready === true && loadingCount === 0) {
          registration.off();
          requestAnimationFrame(() => resolve());
        }
      });
    });
    app.start();
    await sortedFrame;
    gl.finish();
    app.autoRender = false;
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('PlayCanvas WebGL2 draw unsuccessful');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const deviceName: unknown = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    return { engine: 'playcanvas', renderer: typeof deviceName === 'string' ? deviceName : null };
  } catch (error) {
    app.destroy();
    throw error;
  } finally {
    URL.revokeObjectURL(blob);
  }
}

