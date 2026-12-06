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

import { Color, Vector2, Vector3, Vector4 } from 'three';
import { srgbToLinear } from '../art/palette.ts';
import type { Rgb } from '../art/palette.ts';
import { DASH_HALF, PLANNING_RIM_PX, THREAT_DASH, UNSAFE_LINE } from '../art/rims.ts';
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
  /** The mist over unexplored land (linear), the border's width in CSS px, device pixels per CSS px. */
  uMist: { value: new Color() },
  uLinePx: { value: 1.25 },
  uPixelRatio: { value: 1 },
  uUnsafe: { value: new Color() },
  uEdge: { value: new Color() },
  uZoom: { value: 0 },
  uTime: { value: 0 },
  /** The ground's photo detail (assets.ts groundLayers), where each layer lies, and whether to use it and its normals. */
  uGLayers: { value: null as Texture | null },
  uGNormals: { value: null as Texture | null },
  uGWeights: { value: null as Texture | null },
  uGWeights2: { value: null as Texture | null },
  uGOn: { value: 0 },
  uGNormalOn: { value: 0 },
};

const NOISE = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
`;

const COMMON = /* glsl */ `
varying vec3 vWorld;
uniform vec4 uMapRect;
uniform vec3 uEdge;
${NOISE}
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
// R: region status (0 safe, 0.5 threatened, 1 unsafe); G: explored (1) or not (0). Off the map: safe,
// and explored as the rim hex nearest in rows and columns is (explored.ts sideHex), so the mist over a
// hidden rim hex goes on beyond the rim and nothing of the land or the river shows there.
vec4 hexInfo(vec2 a) {
  float row = a.y;
  float col = a.x + (row - mod(row, 2.0)) * 0.5;
  bool off = row < 0.0 || col < 0.0 || row > uHexSize.y - 1.0 || col > uHexSize.x - 1.0;
  vec4 t = texelFetch(uHexData, ivec2(int(clamp(col, 0.0, uHexSize.x - 1.0)), int(clamp(row, 0.0, uHexSize.y - 1.0))), 0);
  return off ? vec4(0.0, t.g, 0.0, 1.0) : t;
}
// Distance from a local point (relative to the hex centre) to the hex's nearest edge; 0 on the edge.
float hexEdge(vec2 l) {
  float a = abs(l.x);
  float b = abs(dot(l, vec2(0.5, 0.8660254)));
  float c = abs(dot(l, vec2(-0.5, 0.8660254)));
  return 0.5 - max(a, max(b, c));
}
// How much of the low mist over unexplored land lies on ground point p: 1 inside it (opaque), 0 on
// explored land, with a soft and uneven edge that spills a little onto explored land (explored.ts
// MIST_SPILL keeps everything that stands clear of it). The edge is measured to the borders a hex
// shares with explored hexes. "reach" moves the whole edge that far further onto explored land
// (world units): the river's water, which lies above the ground, uses it to be gone before the
// ground's mist begins, so seen at a slant it never lies over the mist.
float mistCover(vec2 p, float reach) {
  vec2 a = hexRound(p);
  vec2 l = p - hexCentre(a);
  float toExplored = 9.0;
  float toHidden = 9.0;
  for (int i = 0; i < 6; i++) {
    vec2 dir = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(1.0, -1.0) : i == 2 ? vec2(0.0, -1.0) : i == 3 ? vec2(-1.0, 0.0) : i == 4 ? vec2(-1.0, 1.0) : vec2(0.0, 1.0);
    vec2 w = normalize(hexCentre(a + dir) - hexCentre(a));
    float d = 0.5 - dot(l, w);
    if (hexInfo(a + dir).g > 0.5) toExplored = min(toExplored, d);
    else toHidden = min(toHidden, d);
  }
  float wob = (vnoise(p * 2.7 + 5.0) - 0.5) * 0.12 + (vnoise(p * 8.0 + 1.0) - 0.5) * 0.04;
  // Signed: negative inside the mist, positive on explored land.
  float sd = (hexInfo(a).g < 0.5 ? -toExplored : toHidden) + wob - reach;
  return 1.0 - smoothstep(-0.14, 0.12, sd);
}
// The mist's lightness at p (a factor on its colour): broad, soft banks of cloud, lighter on their
// crowns and a little darker between them, never lit from a side. Still: it does not move.
float mistTone(vec2 p) {
  float banks = vnoise(p * 0.42 + 11.0) * 0.65 + vnoise(p * 1.05 + 3.7) * 0.35;
  float soft = smoothstep(0.2, 0.8, banks);
  return 0.84 + 0.22 * soft;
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
  // TEVAH_RICH (set by the terrain above the low level) adds the photo detail and the small bumps;
  // without it the shader stays small, for slow devices.
  material.customProgramCacheKey = () => `tevah-ground-${material.defines?.['TEVAH_RICH'] !== undefined ? 'rich' : 'lite'}`;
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
uniform vec3 uMist;
uniform float uLinePx;
uniform float uPixelRatio;
uniform float uZoom;
#ifdef TEVAH_RICH
uniform highp sampler2DArray uGLayers;
uniform highp sampler2DArray uGNormals;
#endif
uniform sampler2D uGWeights;
uniform sampler2D uGWeights2;
uniform float uGOn;
uniform float uGNormalOn;
#ifdef TEVAH_RICH
// One layer of a photo array at ground point p and a tile of 1/scale world units, without visible
// tiling: two lookups, the second turned and shifted, blended by a slow noise, so no repeat lines up.
vec4 gTex(highp sampler2DArray s, vec2 p, float scale, float layer) {
  vec2 uv = p * scale;
  vec2 uv2 = mat2(0.799, -0.602, 0.602, 0.799) * uv + vec2(0.43, 0.71);
  float m = smoothstep(0.3, 0.7, vnoise(p * scale * 0.21 + layer * 3.1));
  return mix(texture(s, vec3(uv, layer)), texture(s, vec3(uv2, layer)), m);
}
// The ground's photo layers, weighted: lush grass, the four of the first weight picture, dry grass.
vec4 gLayers(highp sampler2DArray s, vec2 p, float scale, float wg, vec4 lw, float wdry) {
  vec4 acc = gTex(s, p, scale, 0.0) * wg;
  if (lw.r > 0.01) acc += gTex(s, p, scale, 1.0) * lw.r;
  if (lw.g > 0.01) acc += gTex(s, p, scale * 1.3, 2.0) * lw.g;
  if (lw.b > 0.01) acc += gTex(s, p, scale, 3.0) * lw.b;
  if (lw.a > 0.01) acc += gTex(s, p, scale * 0.7, 4.0) * lw.a;
  if (wdry > 0.01) acc += gTex(s, p, scale * 1.1, 5.0) * wdry;
  return acc / max(0.001, wg + wdry + lw.r + lw.g + lw.b + lw.a);
}
#endif`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
float gDetailFade = 0.0;
vec3 gDetailN = vec3(0.0, 0.0, 1.0);
float gLine = 0.0;
float gFogA = 0.0;
float gFogTone = 1.0;
float gRough = 1.0;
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
  // Small bumps of the sward and the soil, from the same noise: a normal that catches the low sun
  // (with the photo detail only, so the low level stays cheap).
#ifdef TEVAH_RICH
  if (uGOn > 0.001) {
    float e = 0.004;
    float hb = vnoise(p * 38.0) + 0.5 * vnoise(p * 97.0 + 5.0);
    float hx = vnoise((p + vec2(e, 0.0)) * 38.0) + 0.5 * vnoise((p + vec2(e, 0.0)) * 97.0 + 5.0);
    float hz = vnoise((p + vec2(0.0, e)) * 38.0) + 0.5 * vnoise((p + vec2(0.0, e)) * 97.0 + 5.0);
    float fb = 1.0 - smoothstep(0.004, 0.014, px);
    gDetailN += vec3(hb - hx, hb - hz, 0.0) * 1.6 * fb * uGOn;
  }
  // Photo detail of the ground's texture sets (grass, dry grass, soil, trodden earth, gravel, rock),
  // blended by what the painted ground says lies where and by the slope: the photo's own light and
  // dark and small shifts of colour over the painted hue, its normal map and its roughness. Three
  // tiles of the same pictures (2 m, 6 m, 18 m), each turned against its own repeats; the mipmaps keep
  // them from shimmering.
  gDetailFade = uGOn * (1.0 - smoothstep(0.035, 0.09, px));
  if (gDetailFade > 0.001) {
    vec2 wuv = (p - uOverlayRect.xy) / uOverlayRect.zw;
    vec4 lw = texture2D(uGWeights, wuv);
    float ld = texture2D(uGWeights2, wuv).r;
    // Ragged borders between the layers, not the weight picture's soft squares.
    float wob = vnoise(p * 9.0 + 17.0) - 0.5 + (vnoise(p * 31.0) - 0.5) * 0.5;
    lw = clamp(lw + wob * 0.35 * (lw * (1.0 - lw)) * 4.0, 0.0, 1.0);
    ld = clamp(ld + wob * 0.6, 0.0, 1.0);
    // Rock shows where the land is steep, whatever lies there; bare earth on a bank.
    vec3 gn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    float slope = 1.0 - abs(gn.y);
    lw.a = max(lw.a, smoothstep(0.32, 0.55, slope + wob * 0.1));
    lw.g = max(lw.g, smoothstep(0.18, 0.32, slope) * 0.5 * (1.0 - lw.a));
    float wsum = lw.r + lw.g + lw.b + lw.a;
    float wg = max(0.0, 1.0 - wsum);
    float wdry = wg * ld;
    wg -= wdry;
    float nearT = 1.0 - smoothstep(0.003, 0.009, px);
    float midT = 1.0 - smoothstep(0.012, 0.035, px);
    vec4 c = gLayers(uGLayers, p, 0.55, wg, lw, wdry);
    vec4 n = gLayers(uGNormals, p, 0.55, wg, lw, wdry);
    if (midT > 0.001) {
      c = mix(c, gLayers(uGLayers, p, 1.7, wg, lw, wdry), midT * 0.65);
      n = mix(n, gLayers(uGNormals, p, 1.7, wg, lw, wdry), midT * 0.65);
    }
    if (nearT > 0.001) {
      c = mix(c, gLayers(uGLayers, p, 5.0, wg, lw, wdry), nearT * 0.7);
      n = mix(n, gLayers(uGNormals, p, 5.0, wg, lw, wdry), nearT * 0.7);
    }
    // 0.5 is the painted colour: the photo's light and dark in full, its colour shifts in part.
    vec3 ratio = c.rgb * 2.0;
    float lumR = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    // Seen from the map's height the pictures' finest grain is averaged away: their tufts, clods and
    // grit are shown with more contrast than the photo has up close.
    vec3 tint = 1.0 + (mix(vec3(lumR), ratio, 0.3) - 1.0) * mix(2.2, 1.6, nearT);
    float strength = mix(0.85, 1.0, midT) * gDetailFade;
    diffuseColor.rgb *= mix(vec3(1.0), clamp(tint, 0.2, 2.3), strength);
    gDetailN += (n.xyz * 2.0 - 1.0) * uGNormalOn * mix(1.2, 1.6, midT) * gDetailFade;
    gRough = mix(1.0, 0.7 + 0.45 * n.a, gDetailFade);
  }
#endif

  vec2 a = hexRound(p);
  vec4 me = hexInfo(a);
  float e = hexEdge(p - hexCentre(a));
  float fe = max(fwidth(e), 1e-5);

  // The hex grid: a thin line along every border, following the relief. Its width is held in screen
  // pixels (uLinePx CSS px, times the device's pixel ratio), so it neither thickens close up nor
  // breaks up far out; it is laid on after the light (below), a little darker than what it lies on,
  // a little lighter over dark ground. Left out only where a worn path or the river bed crosses it.
  float mask = texture2D(uGridMask, (p - uOverlayRect.xy) / uOverlayRect.zw).r;
  float halfPx = 0.5 * uLinePx * uPixelRatio;
  float onEdge = e / fe;
  float cover = 1.0 - smoothstep(halfPx - 0.5, halfPx + 0.5, onEdge);
  gLine = cover * mask * mix(0.78, 0.62, smoothstep(0.4, 0.85, uZoom));

  // Unexplored land lies under a bank of low cloud: unlit, a warm pale tone, opaque inside, with a
  // soft and uneven edge (mistCover) and broad, still banks of lighter and darker cloud (mistTone).
  gFogA = mistCover(p, 0.0);
  if (gFogA > 0.0) gFogTone = mistTone(p);

  // The painted region washes and rims (threatened, unsafe) lie on explored ground.
  vec4 ov = texture2D(uOverlay, (p - uOverlayRect.xy) / uOverlayRect.zw);
  if (me.g > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, ov.rgb, ov.a);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
  normal = normalize(normal + (viewMatrix * vec4(gDetailN.x, 0.0, gDetailN.y, 0.0)).xyz * 0.8);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * gRough, 0.25, 1.0);`,
      )
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  {
    float lum = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 darker = gl_FragColor.rgb * 0.5;
    vec3 lighter = mix(gl_FragColor.rgb, vec3(0.86, 0.84, 0.76), 0.3);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(lighter, darker, smoothstep(0.12, 0.26, lum)), gLine);
    vec3 mist = sRGBTransferOETF(vec4(uMist * gFogTone, 1.0)).rgb;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mist, gFogA);
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge, edgeMist(vWorld.xz));`);
  };
}

/**
 * Objects: darkened in an unsafe region and misted where the map ends. `fuzz` > 0 adds a fine
 * break-up of the colour (needles, straw), strongest close up and gone far out.
 */
export function patchObject(material: Material, name: string, fuzz = 0, meanLum: number | null = null): void {
  void name;
  // One program for every material with the same features (three.js adds its own: map, normal map,
  // alpha test…); the texture's mean is a uniform of each material, so materials share programs and a
  // slow device compiles a handful of shaders, not one per material.
  material.customProgramCacheKey = () => `tevah-object-${fuzz.toFixed(2)}-${meanLum === null ? 'x' : 't'}`;
  // A model file's texture adds detail as luminance only: the vertex colour keeps the palette's hue.
  const map =
    meanLum === null
      ? '#include <map_fragment>'
      : /* glsl */ `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float lumT = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb *= clamp( lumT / uMeanLum, 0.0, 2.5 );
  diffuseColor.a *= sampledDiffuseColor.a;
#endif`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uMeanLum: { value: Math.max(0.02, meanLum ?? 1) } });
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${HEX}\nuniform vec3 uUnsafe;\nuniform float uMeanLum;`)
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
      .replace('#include <common>', `#include <common>\n${COMMON}\n${HEX}\nuniform float uTime;`)
      // Unexplored water lies under the mist like the land: it fades out by the same soft edge, a
      // little ahead of the ground's mist (mistCover), so it never stands over the mist with a hard cut.
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  float wMist = mistCover(vWorld.xz, 0.2);
  if (wMist > 0.98) discard;
  diffuseColor.a *= 1.0 - wMist;`,
      )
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

/**
 * The region rims of the planning view (planning.ts), drawn per pixel over its flat picture at a
 * width held in screen pixels (rims.ts PLANNING_RIM_PX), so that a threatened rim's dashes and gaps
 * and an unsafe rim's solid line stay clear on a phone as on a desktop, where the overlay picture's
 * rims (made for the 3D map) would be a pixel or less. The same rule as the overlay picture
 * (rims.ts): threatened one light dash in the middle of each outline edge, unsafe a solid dark line;
 * left out, like those, where a worn path or the river crosses them (the grid mask), so no line
 * crosses another. planningRim(uv) gives the colour (linear) and its cover, for the overlay's uv.
 */
export const PLANNING_RIMS = /* glsl */ `
uniform vec4 uOverlayRect;
uniform sampler2D uGridMask;
uniform float uPixelRatio;
uniform vec3 uRimThreat;
uniform vec3 uRimUnsafe;
${NOISE}
${HEX}
vec4 planningRim(vec2 uv) {
  vec2 p = uOverlayRect.xy + uv * uOverlayRect.zw;
  vec2 a = hexRound(p);
  vec4 me = hexInfo(a);
  if (me.g < 0.5 || me.r < 0.25) return vec4(0.0);
  bool unsafe = me.r > 0.75;
  // World units per screen pixel, and the rim's width.
  float px = max(length(fwidth(p)) * 0.7071, 1e-6);
  float width = ${PLANNING_RIM_PX.toFixed(2)} * uPixelRatio * px;
  vec2 l = p - hexCentre(a);
  float cover = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 dir = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(1.0, -1.0) : i == 2 ? vec2(0.0, -1.0) : i == 3 ? vec2(-1.0, 0.0) : i == 4 ? vec2(-1.0, 1.0) : vec2(0.0, 1.0);
    // B holds the region (overlay.ts): the outline runs where it changes, and along the map's rim.
    if (abs(hexInfo(a + dir).b - me.b) < 0.5 / 255.0) continue;
    vec2 w = normalize(hexCentre(a + dir) - hexCentre(a));
    float d = 0.5 - dot(l, w);
    float line = clamp((width - d) / px + 0.5, 0.0, 1.0);
    if (!unsafe) {
      float along = abs(dot(l, vec2(-w.y, w.x)));
      line *= clamp((${DASH_HALF.toFixed(5)} - along) / px + 0.5, 0.0, 1.0);
    }
    cover = max(cover, line);
  }
  cover *= smoothstep(0.35, 0.85, texture2D(uGridMask, uv).r);
  return vec4(unsafe ? uRimUnsafe : uRimThreat, cover);
}
`;

function linear(c: Rgb): Vector3 {
  return new Vector3(srgbToLinear(((c >> 16) & 0xff) / 255), srgbToLinear(((c >> 8) & 0xff) / 255), srgbToLinear((c & 0xff) / 255));
}

/** The uniforms PLANNING_RIMS reads: the shared ones by reference, and the rims' colours (linear). */
export function planningRimUniforms(): Record<string, { value: unknown }> {
  return {
    uHexData: shared.uHexData,
    uHexSize: shared.uHexSize,
    uOverlayRect: shared.uOverlayRect,
    uGridMask: shared.uGridMask,
    uPixelRatio: shared.uPixelRatio,
    uRimThreat: { value: linear(THREAT_DASH) },
    uRimUnsafe: { value: linear(UNSAFE_LINE) },
  };
}
