/**
 * Shader code added to three.js's standard material, so that light, shadow and haze stay
 * three.js's own. Everything here is computed per pixel from the world position, so it lies on the
 * relief and stays sharp at every zoom:
 *
 * - the ground: fine grain below the painted texture's resolution, the sharper picture round a
 *   close view, the painted overlays (fog, threatened, unsafe), the hex grid as a quiet line of
 *   constant width on screen (left out over the river bed and paths), and a mist where the map ends;
 * - objects: darkened in an unsafe region, the mist where the map ends, and for trees a fine
 *   break-up of the needles that fades before it could shimmer.
 *
 * Colours come in as uniforms from `sceneColours()`; none is written here.
 */

import { Color, Vector2, Vector4 } from 'three';
import type { Material, Texture, WebGLProgramParametersWithUniforms } from 'three';

/** Uniforms shared by every patched material; set once, read by all. */
export const shared = {
  uHexData: { value: null as Texture | null },
  uHexSize: { value: new Vector2(1, 1) },
  uOverlay: { value: null as Texture | null },
  uOverlayRect: { value: new Vector4(0, 0, 1, 1) },
  uGridMask: { value: null as Texture | null },
  uMapRect: { value: new Vector4(0, 0, 1, 1) },
  uDetail: { value: null as Texture | null },
  uDetailRect: { value: new Vector4(0, 0, 0, 0) },
  uDetailOn: { value: 0 },
  uGrid: { value: new Color() },
  uUnsafe: { value: new Color() },
  uEdge: { value: new Color() },
  uZoom: { value: 0 },
  uTime: { value: 0 },
  /** The ground's photo detail (assets.ts groundLayers), where each layer lies, and whether to use it and its normals. */
  uGLayers: { value: null as Texture | null },
  uGWeights: { value: null as Texture | null },
  uGOn: { value: 0 },
  uGNormalOn: { value: 0 },
};

const COMMON = /* glsl */ `
varying vec3 vWorld;
uniform vec4 uMapRect;
uniform vec3 uEdge;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
// 0 inside the map, rising to 1 a little beyond its rim, with a soft, uneven edge.
float edgeMist(vec2 p) {
  vec2 a = uMapRect.xy - p;
  vec2 b = p - uMapRect.zw;
  float d = max(max(a.x, b.x), max(a.y, b.y));
  d += (vnoise(p * 0.9) - 0.5) * 0.5;
  return smoothstep(-0.2, 1.4, d);
}
`;

const HEX = /* glsl */ `
uniform sampler2D uHexData;
uniform vec2 uHexSize;
const float HEX_R = 0.5773503;
// Axial (q, r) of the hex under a ground point (one unit is one hex width, pointy-top).
vec2 hexRound(vec2 p) {
  float r = p.y / (1.5 * HEX_R);
  float q = p.x - r * 0.5;
  vec3 c = vec3(q, r, -q - r);
  vec3 rc = floor(c + 0.5);
  vec3 d = abs(rc - c);
  if (d.x > d.y && d.x > d.z) rc.x = -rc.y - rc.z; else if (d.y > d.z) rc.y = -rc.x - rc.z;
  return rc.xy;
}
vec2 hexCentre(vec2 a) { return vec2(a.x + a.y * 0.5, 1.5 * HEX_R * a.y); }
// R: region status (0 safe, 0.5 threatened, 1 unsafe); G: explored (1) or not (0). Off the map: explored, safe.
vec4 hexInfo(vec2 a) {
  float row = a.y;
  float col = a.x + (row - mod(row, 2.0)) * 0.5;
  if (row < 0.0 || col < 0.0 || row > uHexSize.y - 1.0 || col > uHexSize.x - 1.0) return vec4(0.0, 1.0, 0.0, 1.0);
  return texelFetch(uHexData, ivec2(int(col), int(row)), 0);
}
// Distance from a local point (relative to the hex centre) to the hex's nearest edge; 0 on the edge.
float hexEdge(vec2 l) {
  float a = abs(l.x);
  float b = abs(dot(l, vec2(0.5, 0.8660254)));
  float c = abs(dot(l, vec2(-0.5, 0.8660254)));
  return 0.5 - max(a, max(b, c));
}
`;

const VERTEX_WORLD = /* glsl */ `#include <project_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    wp = batchingMatrix * wp;
  #endif
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  vWorld = (modelMatrix * wp).xyz;
}`;

function patchVertex(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <project_vertex>', VERTEX_WORLD);
}

const END_MIST = /* glsl */ `
  #include <dithering_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge, edgeMist(vWorld.xz));
`;

/** The ground's material additions. */
export function patchGround(material: Material): void {
  material.customProgramCacheKey = () => 'tevah-ground';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
${COMMON}
${HEX}
uniform sampler2D uOverlay;
uniform vec4 uOverlayRect;
uniform sampler2D uGridMask;
uniform sampler2D uDetail;
uniform vec4 uDetailRect;
uniform float uDetailOn;
uniform vec3 uGrid;
uniform float uZoom;
uniform highp sampler2DArray uGLayers;
uniform sampler2D uGWeights;
uniform float uGOn;
uniform float uGNormalOn;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
float gDetailFade = 0.0;
vec3 gDetailN = vec3(0.0, 0.0, 1.0);
{
  vec2 p = vWorld.xz;
  // The sharper picture round a close view, faded in at its rim.
  if (uDetailOn > 0.5) {
    vec2 duv = (p - uDetailRect.xy) / uDetailRect.zw;
    vec2 inner = min(duv, 1.0 - duv);
    float k = smoothstep(0.0, 0.06, min(inner.x, inner.y));
    if (k > 0.0) {
      vec4 dc = texture2D(uDetail, duv);
      diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, k);
    }
  }
  // Fine grain below the texture's resolution, faded out before it can shimmer.
  float px = length(fwidth(p));
  float g0 = vnoise(p * 21.0 + 3.0) - 0.5;
  float g1 = vnoise(p * 66.0) - 0.5;
  float g2 = vnoise(p * 190.0 + 7.0) - 0.5;
  float f0 = 1.0 - smoothstep(0.02, 0.05, px);
  float f1 = 1.0 - smoothstep(0.006, 0.018, px);
  float f2 = 1.0 - smoothstep(0.0025, 0.0065, px);
  diffuseColor.rgb *= 1.0 + g0 * f0 * 0.16 + g1 * f1 * 0.22 + g2 * f2 * 0.2;
  diffuseColor.rgb += vec3(0.012, 0.01, -0.012) * g1 * f1;
  // Photo detail of the model set's ground textures, as luminance (the painted colour keeps the hue)
  // and a normal map, close up only. A texture tile is 2 m; a hex is 20 m.
  gDetailFade = uGOn * (1.0 - smoothstep(0.004, 0.014, px));
  if (gDetailFade > 0.001) {
    vec4 lw = texture2D(uGWeights, (p - uOverlayRect.xy) / uOverlayRect.zw);
    float wg = max(0.0, 1.0 - lw.r - lw.g - lw.b - lw.a);
    vec2 tuv = p * 10.0;
    vec4 d0 = texture(uGLayers, vec3(tuv, 0.0)) * wg;
    vec4 d1 = lw.r > 0.01 ? texture(uGLayers, vec3(tuv, 1.0)) * lw.r : vec4(0.0);
    vec4 d2 = lw.g > 0.01 ? texture(uGLayers, vec3(tuv * 1.3, 2.0)) * lw.g : vec4(0.0);
    vec4 d3 = lw.b > 0.01 ? texture(uGLayers, vec3(tuv, 3.0)) * lw.b : vec4(0.0);
    vec4 d4 = lw.a > 0.01 ? texture(uGLayers, vec3(tuv * 0.7, 4.0)) * lw.a : vec4(0.0);
    vec4 d = (d0 + d1 + d2 + d3 + d4) / max(0.001, wg + lw.r + lw.g + lw.b + lw.a);
    diffuseColor.rgb *= mix(1.0, clamp(d.a * 2.0, 0.35, 1.8), gDetailFade * 0.8);
    gDetailN = (d.xyz * 2.0 - 1.0) * uGNormalOn;
  }

  vec2 a = hexRound(p);
  vec4 me = hexInfo(a);
  float e = hexEdge(p - hexCentre(a));
  float fe = max(fwidth(e), 1e-5);

  // The hex grid: a thin dark line, the same width on screen at every zoom, quieter far out and over fog.
  float mask = texture2D(uGridMask, (p - uOverlayRect.xy) / uOverlayRect.zw).r;
  float line = 1.0 - smoothstep(0.9 * fe, 2.1 * fe, e);
  float gridAmt = mix(0.5, 0.3, uZoom) * mask * mix(0.35, 1.0, me.g);
  diffuseColor.rgb = mix(diffuseColor.rgb, uGrid, line * gridAmt);

  // The painted overlays: fog over unexplored hexes, the washes and rims of threatened and unsafe regions.
  vec4 ov = texture2D(uOverlay, (p - uOverlayRect.xy) / uOverlayRect.zw);
  diffuseColor.rgb = mix(diffuseColor.rgb, ov.rgb, ov.a);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
  if (gDetailFade > 0.001) normal = normalize(normal + (viewMatrix * vec4(gDetailN.x, 0.0, gDetailN.y, 0.0)).xyz * 0.6 * gDetailFade);`,
      )
      .replace('#include <dithering_fragment>', END_MIST);
  };
}

/**
 * Objects: darkened in an unsafe region and misted where the map ends. `fuzz` > 0 adds a fine
 * break-up of the colour (needles, straw), strongest close up and gone far out.
 */
export function patchObject(material: Material, name: string, fuzz = 0, meanLum: number | null = null): void {
  material.customProgramCacheKey = () => `tevah-object-${name}-${fuzz.toFixed(2)}-${meanLum === null ? 'x' : meanLum.toFixed(3)}`;
  // A model file's texture adds detail as luminance only: the vertex colour keeps the palette's hue.
  const map =
    meanLum === null
      ? '#include <map_fragment>'
      : /* glsl */ `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float lumT = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb *= clamp( lumT / ${Math.max(0.02, meanLum).toFixed(4)}, 0.0, 2.5 );
  diffuseColor.a *= sampledDiffuseColor.a;
#endif`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${HEX}\nuniform vec3 uUnsafe;`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `${map}
{
  vec3 w = vWorld;
  ${
    fuzz > 0
      ? `float px = length(fwidth(w));
  vec2 q = vec2(w.x + w.y * 0.71, w.z - w.y * 0.63);
  float n1 = vnoise(q * 260.0);
  float n2 = vnoise(q * 95.0 + 3.1);
  float near = 1.0 - smoothstep(0.0012, 0.004, px);
  float mid = 1.0 - smoothstep(0.003, 0.01, px);
  diffuseColor.rgb *= 1.0 + ${fuzz.toFixed(2)} * ((n1 - 0.5) * 0.8 * near + (n2 - 0.5) * 0.6 * mid);`
      : ''
  }
  vec4 me = hexInfo(hexRound(w.xz));
  if (me.r > 0.75) {
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 0.55 + uUnsafe * 0.35, 0.55);
  }
}`,
      )
      .replace('#include <dithering_fragment>', END_MIST);
  };
}

/** The water's shimmer: two slow drifting ripple fields bend the normal. `uTime` stands still for reduced motion. */
export function patchWater(material: Material): void {
  material.customProgramCacheKey = () => 'tevah-water';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\nuniform float uTime;`)
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
{
  vec2 p = vWorld.xz;
  float t = uTime;
  float r1 = sin(p.x * 15.0 + p.y * 7.0 + t * 0.9) + sin(p.x * 7.0 - p.y * 19.0 - t * 0.7);
  float r2 = sin(p.x * 40.0 - p.y * 29.0 + t * 1.3) * 0.5;
  float n = vnoise(p * 6.0 + vec2(t * 0.05, -t * 0.03)) - 0.5;
  vec3 bend = vec3(r1 * 0.03 + r2 * 0.018 + n * 0.05, 0.0, (r1 - r2) * 0.026 - n * 0.04);
  normal = normalize(normal + (viewMatrix * vec4(bend, 0.0)).xyz);
}`,
      )
      .replace('#include <dithering_fragment>', END_MIST);
  };
}
