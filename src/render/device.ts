import type { DeviceFacts } from './quality.ts';

/** Reads the facts of the browser and a WebGL context. */
export function deviceFacts(gl: WebGL2RenderingContext | null): DeviceFacts {
  let renderer = '';
  let maxTexture = 0;
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    renderer,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    shortSide: Math.min(window.screen.width, window.screen.height),
    cores: nav.hardwareConcurrency || 0,
    memory: nav.deviceMemory ?? 0,
    maxTexture,
  };
}
