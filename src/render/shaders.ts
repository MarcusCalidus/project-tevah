/**
 * Shader code added to three.js's standard material, so that light, shadow and haze stay
 * three.js's own. Everything here is computed per pixel from the world position, so it lies on the
 * relief and stays sharp at every zoom:
 *
 * - the ground: fine grain below the painted texture's resolution, the sharper picture round a
 *   close view, the fields that lie over it (fields.ts, overlay.ts: the mist over unexplored land
 *   with its slow drift, the washes of the regions under threat and unsafe), and a mist where the
 *   map ends; no hex is drawn (decision 156);
 * - objects: darkened in an unsafe region, misted while the mist still covers where they stand (only
 *   while land comes out of it: explored.ts keeps everything else clear), the mist where the map
 *   ends, and for trees a fine break-up of the needles that fades before it could shimmer.
 *
 * Colours come in as uniforms from `sceneColours()`; none is written here.
 */

import { Color, ShaderChunk, Vector2, Vector4 } from 'three';
import { HEX_RADIUS } from '../art/hex.ts';
import { PLANNING_WASH_BOOST, UNSAFE_DARKEN, UNSAFE_GREY, UNSAFE_STRENGTH } from '../art/washes.ts';
import { PLANNING_WATER_ALPHA } from '../art/ground.ts';
import { MIST_CLEAR, MIST_DRIFT, MIST_EDGE_SPREAD, MIST_EDGE_TONGUE, MIST_FLOW, MIST_FULL, MIST_RANGE, PLAIN_CLEAR, PLAIN_FULL, threatInner, TONGUE_SCALE, WASH_INNER } from './fields.ts';
import { FOLIAGE_LIT, FOLIAGE_SKY, FOLIAGE_TINT, FOLIAGE_TINT_UNDER } from './lighting.ts';
import { threatLook } from './washstyle.ts';

/** How much fainter a zone's wash (zonewash.ts) is over an unsafe region, as a share: its pale tint would lift the dark wash toward a haze. */
export const ZONE_WASH_OVER_UNSAFE = 0.5;
import type { Material, Texture, WebGLProgramParametersWithUniforms } from 'three';

/** Uniforms shared by every patched material; set once, read by all. */
export const shared = {
  /** The fields over the ground as they were and as they are (overlay.ts), their mix, and the world rectangle they cover (x0, z0, width, depth). */
  uFieldA: { value: null as Texture | null },
  uFieldB: { value: null as Texture | null },
  uFieldMix: { value: 1 },
  uFieldRect: { value: new Vector4(0, 0, 1, 1) },
  /** Which hexes are hidden, as they were and as they are (overlay.ts; one texel a hex, mixed by uFieldMix), and the map's size in hexes. */
  uHiddenA: { value: null as Texture | null },
  uHiddenB: { value: null as Texture | null },
  uMapSize: { value: new Vector2(1, 1) },
  /** The mist's own clock, seconds: it runs only while motion is allowed (index.ts), so the drift stands still for reduced motion. */
  uMistTime: { value: 0 },
  /** Where the ground's photo-detail weights lie (terrain.ts). */
  uWeightsRect: { value: new Vector4(0, 0, 1, 1) },
  uMapRect: { value: new Vector4(0, 0, 1, 1) },
  uDetail: { value: null as Texture | null },
  uDetailRect: { value: new Vector4(0, 0, 0, 0) },
  uDetailOn: { value: 0 },
  /** The mist over unexplored land and the two washes (linear). */
  uMist: { value: new Color() },
  /** The mist's banks: their crowns and the hollows between them (art/palette.ts MIST_CROWN, MIST_HOLLOW, linear). */
  uMistCrown: { value: new Color() },
  uMistHollow: { value: new Color() },
  /** The one plain tone of hidden land (art/painter.ts), toward which the ground turns at the frontier. */
  uPlain: { value: new Color() },
  uThreat: { value: new Color() },
  uUnsafe: { value: new Color() },
  uEdge: { value: new Color() },
  uTime: { value: 0 },
  /** The ground's photo detail (assets.ts groundLayers), where each layer lies, and whether to use it and its normals. */
  uGLayers: { value: null as Texture | null },
  uGNormals: { value: null as Texture | null },
  uGWeights: { value: null as Texture | null },
  uGWeights2: { value: null as Texture | null },
  uGOn: { value: 0 },
  uGNormalOn: { value: 0 },
  /**
   * The faint wash of a work zone's area (zonewash.ts, decision 256), two of them while one place gives way to another: each a small
   * picture of its share (R, 0 to 1) over a world rectangle (x0, z0, width, depth), and how strongly it is laid on the ground's colour
   * now (x for the first, y for the second; 0: none). Its tone is the outline's paper tone (linear).
   */
  uZoneWashA: { value: null as Texture | null },
  uZoneWashB: { value: null as Texture | null },
  uZoneWashRectA: { value: new Vector4(0, 0, 1, 1) },
  uZoneWashRectB: { value: new Vector4(0, 0, 1, 1) },
  uZoneWashK: { value: new Vector2(0, 0) },
  uZoneWashTone: { value: new Color() },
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

/**
 * The fields over the ground (fields.ts, overlay.ts), for every shader of the map. `fieldAt(p)` is
 * the mix of the picture as it was and as it is; R holds the mist's value, G and B the washes.
 * `mistDrift(p)` is the slow drift, never more than MIST_DRIFT either way (value noise lies in
 * [0, 1)); `uMistTime` stands still for reduced motion. `mistCoverAt` draws the mist as fields.ts
 * `mistCover` does at the edge's shape there (`mistEdge`) and the tongue's A; `reach` moves its edge that
 * far further onto explored land. `plainAt` is fields.ts `plainAt`. `hiddenAt` tells hidden land by its hex's own flag (the hex under p by
 * art/hex.ts hexAtWorld, off the map the nearest rim hex), for the river's cut (fields.ts waterGone).
 */
/** MIST_DRIFT as the shader writes it (exported for its test: the drift's bound comes from this one constant). */
export const MIST_DRIFT_GLSL = MIST_DRIFT.toFixed(6);

/** The field chunk's text, for tests. */
export function fieldChunk(): string {
  return FIELD;
}

/**
 * The mist's own look (step 27, decision 212), from the point and the mist's clock only, never from
 * what lies under it (tests/unit/render/hidden-land.test.ts; mist-look.test.ts):
 * - `mistEdge(p)`: where the soft patches that shape the mist's edge stand (0 to 1), in patches of a hex
 *   or two that drift slowly, so the edge is soft and long in one place and closer and fuller in the next,
 *   and never even along a hex's side; `mistExponent` turns it into the exponent on the cover, from
 *   1 / MIST_EDGE_SPREAD to MIST_EDGE_SPREAD and 1 under a tongue (fields.ts `mistEdgeExponent`, written
 *   from the same constants);
 * - `mistHollow(p)`: how far the mist's colour lies towards its hollows (0 on a bank's crown, 1 in a
 *   hollow): large, soft banks of a hex and more, three sizes over each other, no fine grain. They
 *   drift at most MIST_FLOW world units a second, and stand still with the clock.
 */
const MIST_SHAPE = /* glsl */ `
uniform float uMistTime;
float mistEdge(vec2 p) {
  vec2 q = mat2(0.6, 0.8, -0.8, 0.6) * p;
  vec2 d = vec2(uMistTime * ${(MIST_FLOW * 0.8).toFixed(6)}, uMistTime * ${(MIST_FLOW * 0.5).toFixed(6)});
  float n = vnoise((q + d) * 0.55 + 21.0) * 0.6 + vnoise((q - d.yx) * 1.4 + 4.1) * 0.4;
  return smoothstep(0.15, 0.85, n);
}
float mistExponent(float shape, float tongue) {
  return exp2((shape * 2.0 - 1.0) * ${Math.log2(MIST_EDGE_SPREAD).toFixed(6)} * (1.0 - smoothstep(0.0, ${MIST_EDGE_TONGUE.toFixed(6)}, tongue)));
}
float mistHollow(vec2 p) {
  vec2 d = vec2(uMistTime * ${(MIST_FLOW * 0.85).toFixed(6)}, uMistTime * ${(MIST_FLOW * 0.5).toFixed(6)});
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float banks = vnoise((q + d * 0.7) * 0.42 + 5.3) * 0.5 + vnoise((p + d) * 0.7 + 11.0) * 0.35 + vnoise((q.yx - d) * 1.1 + 3.7) * 0.15;
  return smoothstep(0.15, 0.85, banks);
}
`;

/** The mist's own look, for tests. */
export function mistShapeChunk(): string {
  return MIST_SHAPE;
}

const FIELD = /* glsl */ `
${MIST_SHAPE}
uniform sampler2D uFieldA;
uniform sampler2D uFieldB;
uniform float uFieldMix;
uniform vec4 uFieldRect;
uniform sampler2D uHiddenA;
uniform sampler2D uHiddenB;
uniform vec2 uMapSize;
vec4 fieldAt(vec2 p) {
  vec2 uv = (p - uFieldRect.xy) / uFieldRect.zw;
  return mix(texture2D(uFieldA, uv), texture2D(uFieldB, uv), uFieldMix);
}
float hiddenAt(vec2 p) {
  float rf = p.y / ${(1.5 * HEX_RADIUS).toFixed(6)};
  float qf = p.x - rf * 0.5;
  float sf = -qf - rf;
  float q = floor(qf + 0.5);
  float r = floor(rf + 0.5);
  float s = floor(sf + 0.5);
  float dq = abs(q - qf);
  float dr = abs(r - rf);
  float ds = abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  int ri = int(r);
  ivec2 h = ivec2(int(q) + (ri - (ri & 1)) / 2, ri);
  h = clamp(h, ivec2(0), ivec2(uMapSize) - 1);
  return mix(texelFetch(uHiddenA, h, 0).r, texelFetch(uHiddenB, h, 0).r, uFieldMix);
}
float mistDrift(vec2 p) {
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float t = uMistTime;
  float n = vnoise(q * 1.25 + vec2(t * 0.045, -t * 0.03)) * 0.65 + vnoise(q * 2.7 + vec2(-t * 0.06, t * 0.05) + 7.3) * 0.35;
  // Bounded here, by the one constant: whatever the noise does, the drift never passes MIST_DRIFT
  // either way, which every test of the mist's edge and every placement's margin count on.
  return clamp(n * 2.0 - 1.0, -1.0, 1.0) * ${MIST_DRIFT_GLSL};
}
float frontierAt(vec4 f) {
  return (f.r * 255.0 / 127.5 - 1.0) * ${MIST_RANGE.toFixed(4)};
}
// The mist (fields.ts mistValue, mistCover): the frontier, less A (the tongue's bump where the river
// crosses the border).
float mistCoverAt(vec2 p, vec4 f, float reach) {
  float c = 1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${MIST_CLEAR.toFixed(4)}, frontierAt(f) - f.a * ${TONGUE_SCALE.toFixed(4)} + mistDrift(p) - reach);
  // The edge's shape (mistEdge, mistExponent; fields.ts mistCover): an exponent on the cover, so the edge
  // is thin and long here, thick and short there, and plain under a tongue; none and full stay none and
  // full, so the mist reaches no further either way.
  return pow(c, mistExponent(mistEdge(p), f.a));
}
// How plain the ground is (fields.ts plainAt): full on every hidden point, still.
float plainAt(vec4 f) {
  return 1.0 - smoothstep(${PLAIN_FULL.toFixed(4)}, ${PLAIN_CLEAR.toFixed(4)}, frontierAt(f));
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

/**
 * The vertex part of an object: besides vWorld, the mist's cover and the unsafe wash where the thing
 * stands, one value for the whole of an instanced or batched thing (its origin), so that a tree is
 * never misted or darkened by halves. Everything else is placed where neither reaches (explored.ts
 * `shownAt`, at every phase of the drift): the mist shows on a thing only while land comes out of it.
 */
const VERTEX_STAND = /* glsl */ `
{
  #if (defined(USE_INSTANCING) || defined(USE_BATCHING)) && !defined(TEVAH_AS_GROUND)
    vec4 o = vec4(0.0, 0.0, 0.0, 1.0);
    #ifdef USE_BATCHING
      o = batchingMatrix * o;
    #endif
    #ifdef USE_INSTANCING
      o = instanceMatrix * o;
    #endif
    vec2 stand = (modelMatrix * o).xz;
  #else
    vec2 stand = vWorld.xz;
  #endif
  vec4 sf = fieldAt(stand);
  vStandMist = mistCoverAt(stand, sf, 0.0);
  vStandUnsafe = min(1.0, sf.b / ${WASH_INNER.toFixed(4)});
  #ifdef TEVAH_AS_GROUND
    vStandThreat = sf.g;
    vStandUnsafe = sf.b;
  #endif
}`;

/**
 * The define of a double-sided material whose two faces are lit with the one normal the model gives
 * (assets.ts `ONE_NORMAL_CARDS`): three.js's own beginning of the normal, with its turn of the normal on
 * a back face left out under this define. Only the shading normal: nothing else of the chunk changes.
 */
export const ONE_NORMAL = 'TEVAH_ONE_NORMAL';
/** three.js's line that turns a double-sided face's normal round on its back. */
export const FACE_FLIP = 'normal *= faceDirection;';

/** three.js's `normal_fragment_begin` with its back-face flip of the normal guarded by ONE_NORMAL. */
export function oneNormalBegin(chunk: string): string {
  const at = chunk.indexOf(FACE_FLIP);
  if (at < 0 || chunk.indexOf(FACE_FLIP, at + 1) >= 0) throw new Error('three.js normal_fragment_begin changed: the back-face flip is not one line');
  return chunk.replace(FACE_FLIP, `#ifndef ${ONE_NORMAL}\n\t\t${FACE_FLIP}\n\t\t#endif`);
}

/**
 * The define of a material whose normals stay as the model gives them whatever way a placed copy is turned (cards.ts
 * `STILL_NORMAL_CARDS`): the normal is taken into the view without the batch's or instance's own turn. For cards whose
 * normal is the model's own light, not their face: a tuft turned all round is lit as one facing south.
 */
export const STILL_NORMAL = 'TEVAH_STILL_NORMAL';

/** three.js's `defaultnormal_vertex`, but under STILL_NORMAL without the turn of the batch or the instance. */
export const STILL_NORMAL_VERTEX = /* glsl */ `#ifdef ${STILL_NORMAL}
  vec3 transformedNormal = normalMatrix * objectNormal;
  #ifdef FLIP_SIDED
    transformedNormal = - transformedNormal;
  #endif
  #ifdef USE_TANGENT
    vec3 transformedTangent = ( modelViewMatrix * vec4( objectTangent, 0.0 ) ).xyz;
  #endif
#else
  #include <defaultnormal_vertex>
#endif`;

function patchObjectVertex(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <defaultnormal_vertex>', STILL_NORMAL_VERTEX)
    .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nvarying float vStandMist;\nvarying float vStandUnsafe;\nvarying float vStandThreat;\n${NOISE}\n${FIELD}`)
    .replace('#include <project_vertex>', `${VERTEX_WORLD}\n${VERTEX_STAND}`);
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
${FIELD}
uniform vec4 uWeightsRect;
uniform sampler2D uDetail;
uniform vec4 uDetailRect;
uniform float uDetailOn;
uniform vec3 uMist;
uniform vec3 uMistCrown;
uniform vec3 uMistHollow;
uniform vec3 uPlain;
uniform vec3 uThreat;
uniform vec3 uUnsafe;
#ifdef TEVAH_RICH
uniform highp sampler2DArray uGLayers;
uniform highp sampler2DArray uGNormals;
#endif
uniform sampler2D uGWeights;
uniform sampler2D uGWeights2;
uniform float uGOn;
uniform float uGNormalOn;
uniform sampler2D uZoneWashA;
uniform sampler2D uZoneWashB;
uniform vec4 uZoneWashRectA;
uniform vec4 uZoneWashRectB;
uniform vec2 uZoneWashK;
uniform vec3 uZoneWashTone;
// A zone's wash at ground point p: its picture's share inside its rectangle, 0 outside.
float zoneWashAt(sampler2D t, vec4 r, vec2 p) {
  vec2 u = (p - r.xy) / r.zw;
  if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return 0.0;
  return texture2D(t, u).r;
}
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
float gFogA = 0.0;
float gFogHollow = 0.0;
float gRough = 1.0;
float gPlain = 0.0;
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
  vec4 fld = fieldAt(p);
  // Toward hidden land the ground turns to the one plain tone it is painted in there (fields.ts
  // plainCover), smoothly, so the painted seam along the hexes' borders lies where both sides are plain.
  gPlain = plainAt(fld);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPlain, gPlain);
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
  // A tar pool (the second weight picture's green) takes no photo of grass or earth, no bumps of the
  // sward and no photo roughness: a dark, smooth, dull pool, as painted (step 26l).
  float gTar = texture2D(uGWeights2, (p - uWeightsRect.xy) / uWeightsRect.zw).g * (1.0 - gPlain);
  if (uGOn > 0.001) {
    float e = 0.004;
    float hb = vnoise(p * 38.0) + 0.5 * vnoise(p * 97.0 + 5.0);
    float hx = vnoise((p + vec2(e, 0.0)) * 38.0) + 0.5 * vnoise((p + vec2(e, 0.0)) * 97.0 + 5.0);
    float hz = vnoise((p + vec2(0.0, e)) * 38.0) + 0.5 * vnoise((p + vec2(0.0, e)) * 97.0 + 5.0);
    float fb = 1.0 - smoothstep(0.004, 0.014, px);
    gDetailN += vec3(hb - hx, hb - hz, 0.0) * 1.6 * fb * uGOn * (1.0 - gTar);
  }
  // Photo detail of the ground's texture sets (grass, dry grass, soil, trodden earth, gravel, rock),
  // blended by what the painted ground says lies where and by the slope: the photo's own light and
  // dark and small shifts of colour over the painted hue, its normal map and its roughness. Three
  // tiles of the same pictures (2 m, 6 m, 18 m), each turned against its own repeats; the mipmaps keep
  // them from shimmering.
  gDetailFade = uGOn * (1.0 - smoothstep(0.035, 0.09, px)) * (1.0 - gTar);
  if (gDetailFade > 0.001) {
    vec2 wuv = (p - uWeightsRect.xy) / uWeightsRect.zw;
    vec4 lw = texture2D(uGWeights, wuv);
    float ld = texture2D(uGWeights2, wuv).r;
    // The plain has lush grass only: the weights are made for all the land, hidden or not.
    lw *= 1.0 - gPlain;
    ld *= 1.0 - gPlain;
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

  // Unexplored land lies under a bank of low cloud: unlit, a warm pale tone, opaque inside, with a
  // soft, slowly drifting edge that follows no hex (mistCoverAt) and broad banks of lighter and
  // darker cloud (mistHollow).
  gFogA = mistCoverAt(p, fld, 0.0);
  if (gFogA > 0.0) gFogHollow = mistHollow(p);
  // The region washes (fields.ts): threatened light and in soft patches, unsafe dark and even.
  // The bytes are WASH_INNER well inside a region and 1 on its rim: the strengths are those within.
  diffuseColor.rgb = ${threatMix('diffuseColor.rgb', 'fld.g', 1)};
  if (fld.b > 0.0) {
    float lumW = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lumW), min(1.0, fld.b * ${(UNSAFE_GREY / WASH_INNER).toFixed(4)}));
    diffuseColor.rgb = mix(diffuseColor.rgb, uUnsafe, min(1.0, fld.b * ${(UNSAFE_STRENGTH / WASH_INNER).toFixed(4)}));
  }
  // A work zone's faint wash over the region washes (zonewash.ts): the ground's colour eased toward the paper tone, lit as the ground is.
  if (uZoneWashK.x > 0.0 || uZoneWashK.y > 0.0) {
    float zw = 0.0;
    if (uZoneWashK.x > 0.0) zw += uZoneWashK.x * zoneWashAt(uZoneWashA, uZoneWashRectA, p);
    if (uZoneWashK.y > 0.0) zw += uZoneWashK.y * zoneWashAt(uZoneWashB, uZoneWashRectB, p);
    // Over an unsafe region half as strong, so that the dark wash stays dark and the pale tint never reads as haze over it.
    zw *= 1.0 - ${ZONE_WASH_OVER_UNSAFE.toFixed(3)} * min(1.0, fld.b * ${(1 / WASH_INNER).toFixed(4)});
    diffuseColor.rgb = mix(diffuseColor.rgb, uZoneWashTone, min(1.0, zw));
  }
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
  roughnessFactor = mix(clamp(roughnessFactor * gRough, 0.25, 1.0), 1.0, gPlain);`,
      )
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  {
    // The banks' tones are close: a step of the eight-bit colour is dithered away, so no ring of a step shows.
    vec3 mist = sRGBTransferOETF(vec4(mix(uMistCrown, uMistHollow, gFogHollow), 1.0)).rgb + (h21(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mist, gFogA);
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge, edgeMist(vWorld.xz));`);
  };
}

/** A linear colour as GLSL's vec3 arguments. */
function glslVec(c: readonly number[]): string {
  return c.map((x) => x.toFixed(6)).join(', ');
}

/**
 * The light that passes between and through needles and leaves (lighting.ts FOLIAGE_SKY, FOLIAGE_LIT,
 * FOLIAGE_TINT, `foliageExtra`, which works the same out for the tests): a share of the sky's light on the
 * crown more, at the luma the sky's light gives, in the foliage's own colour as the sun shows it (on the
 * bark under the crowns, as it shows through the needles); most on the side turned from the sun and in
 * shadow, little on a face turned to the sun or lit by it (`fToSun`: the larger of the face's cosine to
 * the sun and the sun's light on it against what it gives a face turned to it in full; the map's one
 * directional light is the sun).
 */
const FOLIAGE_GLSL = /* glsl */ `
  {
    vec3 fLw = vec3(0.2126, 0.7152, 0.0722);
    vec3 fAlb = max(diffuseColor.rgb, vec3(1e-4));
    #ifdef TEVAH_FOLIAGE_UNDER
      vec3 fT = fAlb * vec3(${glslVec(FOLIAGE_TINT_UNDER)});
    #else
      vec3 fT = fAlb * vec3(${glslVec(FOLIAGE_TINT)});
    #endif
    float fToSun = 0.0;
    #if NUM_DIR_LIGHTS > 0
      float fFull = dot(directionalLights[0].color * fAlb, fLw) * RECIPROCAL_PI;
      fToSun = clamp(dot(reflectedLight.directDiffuse, fLw) / max(fFull, 1e-6), 0.0, 1.0);
      fToSun = max(fToSun, clamp(dot(normal, directionalLights[0].direction), 0.0, 1.0));
    #endif
    float fW = mix(1.0, ${FOLIAGE_LIT.toFixed(3)}, fToSun);
    reflectedLight.indirectDiffuse += ${(FOLIAGE_SKY - 1).toFixed(3)} * fW * dot(reflectedLight.indirectDiffuse, fLw) * fT / dot(fT, fLw);
  }
`;

/** The foliage's light, for tests. */
export function foliageChunk(): string {
  return FOLIAGE_GLSL;
}

/**
 * Objects: darkened in an unsafe region and misted where the map ends. `fuzz` > 0 adds a fine
 * break-up of the colour (needles, straw), strongest close up and gone far out.
 */
export function patchObject(material: Material, name: string, fuzz = 0, meanLum: number | null = null, asGround = false, foliage: 'crown' | 'under' | null = null): void {
  void name;
  // Needles and leaf cards (step 27): the sky lights a crown's shaded side and its inside more than a
  // solid surface's, as light passes between and through the needles (lighting.ts FOLIAGE_SKY).
  if (foliage) material.defines = { ...material.defines, TEVAH_FOLIAGE: '', ...(foliage === 'under' ? { TEVAH_FOLIAGE_UNDER: '' } : {}) };
  // A thing that is part of the land (a field's berm): it takes the mist and the region washes at
  // each of its own points, as the ground under it does, not one value at its model's middle.
  if (asGround) material.defines = { ...material.defines, TEVAH_AS_GROUND: '' };
  // One program for every material with the same features (three.js adds its own: map, normal map,
  // alpha test…); the texture's mean is a uniform of each material, so materials share programs and a
  // slow device compiles a handful of shaders, not one per material.
  material.customProgramCacheKey = () => `tevah-object-${fuzz.toFixed(2)}-${meanLum === null ? 'x' : 't'}${asGround ? '-g' : ''}${foliage ? `-f${foliage}` : ''}`;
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
    patchObjectVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${MIST_SHAPE}\nuniform vec3 uUnsafe;\nuniform vec3 uMist;\nuniform vec3 uMistCrown;\nuniform vec3 uMistHollow;\nuniform float uMeanLum;\nvarying float vStandMist;\nvarying float vStandUnsafe;\nvarying float vStandThreat;`)
      // The ground's plant cards: both faces lit with the model's own normal (ONE_NORMAL).
      .replace('#include <normal_fragment_begin>', oneNormalBegin(ShaderChunk.normal_fragment_begin))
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
#ifdef TEVAH_AS_GROUND
  // The ground's own washes (patchGround), at this point.
  diffuseColor.rgb = ${threatMix('diffuseColor.rgb', 'vStandThreat', 1)};
  if (vStandUnsafe > 0.0) {
    float lumW = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lumW), min(1.0, vStandUnsafe * ${(UNSAFE_GREY / WASH_INNER).toFixed(4)}));
    diffuseColor.rgb = mix(diffuseColor.rgb, uUnsafe, min(1.0, vStandUnsafe * ${(UNSAFE_STRENGTH / WASH_INNER).toFixed(4)}));
  }
#else
  // In an unsafe region (fields.ts: soft at its edge, the same for the whole thing): darker and duller.
  if (vStandUnsafe > 0.0) {
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 0.55 + uUnsafe * 0.35, ${UNSAFE_DARKEN.toFixed(3)} * vStandUnsafe);
  }
#endif
}`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n#ifdef TEVAH_FOLIAGE\n${FOLIAGE_GLSL}\n#endif`)
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (vStandMist > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, sRGBTransferOETF(vec4(mix(uMistCrown, uMistHollow, mistHollow(vWorld.xz)), 1.0)).rgb, vStandMist);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge, edgeMist(vWorld.xz));`,
      );
  };
}

/**
 * The water's shimmer: two slow drifting ripple fields bend the normal. `uTime` stands still for
 * reduced motion. `glint`: the most light the sun's glint may add to the water (`shineCap`).
 */
export function patchWater(material: Material, glint: number): void {
  material.customProgramCacheKey = () => 'tevah-water';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${FIELD}\nuniform float uTime;`)
      // The water fades with the ground's mist and ends at the border of hidden land (fields.ts
      // waterGone), under the tongue of mist that comes forward where the river crosses it.
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  vec4 wf = fieldAt(vWorld.xz);
  float wMist = max(hiddenAt(vWorld.xz), mistCoverAt(vWorld.xz, wf, 0.0));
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
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${waterGlintGlsl(glint)}`)
      .replace('#include <dithering_fragment>', END_MIST);
  };
}

/**
 * A shine `s` (linear light) eased into its ceiling `cap`: about `s` while it is faint, never more
 * than `cap`. The water's glint of the sun goes through it (render/water.ts `WATER_GLINT`).
 */
export function shineCap(s: number, cap: number): number {
  return cap * (1 - Math.exp(-s / cap));
}

/** The GLSL of `shineCap` for the sun's glint on the water, per colour channel. */
export function waterGlintGlsl(cap: number): string {
  const c = cap.toFixed(4);
  return `reflectedLight.directSpecular = ${c} * (vec3(1.0) - exp(-reflectedLight.directSpecular / ${c}));`;
}

/**
 * Eases the sun's glint off a material under a ceiling (`waterGlintGlsl`, as on the river), after
 * whatever the material already does before it compiles; its program is told apart from the same
 * material's without. The ark's coat of tar and its timber take it (render/ark.ts `shineArk`).
 */
export function capShine(material: Material, cap: number): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  const code = waterGlintGlsl(cap);
  material.customProgramCacheKey = () => `${key()}-glint-${cap.toFixed(4)}`;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${code}`);
  };
}

/**
 * The threatened wash laid on a colour (GLSL, linear), by the look in use (render/washstyle.ts): its
 * colour mixed in by the byte `g` times its strength (`boost` more in the planning view), the byte's
 * inside (threatInner) counting as the full strength.
 */
export function threatMix(c: string, g: string, boost: number): string {
  const look = threatLook();
  const col = new Color().setHex(look.colour);
  return `mix(${c}, vec3(${col.r.toFixed(5)}, ${col.g.toFixed(5)}, ${col.b.toFixed(5)}), min(1.0, ${g} * ${((look.strength * boost) / threatInner()).toFixed(4)}))`;
}

/** How much further into shown land the planning view's mist edge reaches than the land's (field value, world units): a softer edge. */
export const PLANNING_MIST_SOFT = 0.18;
/** Over how much of shown land (field value) the river's band eases into the mist before it reaches it. */
export const PLANNING_RIVER_EASE = 0.4;

/**
 * The planning view reads the region washes a little off each point, by a still bend of short waves
 * that each travel within a few degrees of one of the hexes' rows and move the point across it, so
 * that a wash's outline runs straight along no row (step 26h, round 2). Three sets of three waves:
 * the waves' lengths, their heights (world units), their angles (radians from east) and phases.
 * They move a point at most about 0.2 of a hex (the land's own washes bend up to about 0.18,
 * fields.ts WASH_BEND).
 */
export const PLANNING_WASH_BEND = [
  { length: 1.6, height: 0.055, angles: [0.09, 1.137, 2.184], phases: [0.3, 2.2, 4.0] },
  { length: 0.8, height: 0.036, angles: [-0.12, 0.927, 1.974], phases: [1.1, 5.0, 2.6] },
  { length: 0.4, height: 0.022, angles: [0.15, 1.197, 2.244], phases: [3.9, 0.7, 5.5] },
] as const;

/** Where the planning view reads the washes for ground point (x, z): the point moved by PLANNING_WASH_BEND. */
export function planningWashPoint(x: number, z: number): [number, number] {
  let dx = 0;
  let dz = 0;
  for (const set of PLANNING_WASH_BEND) {
    set.angles.forEach((a, i) => {
      const v = set.height * Math.sin(((2 * Math.PI) / set.length) * (Math.cos(a) * x + Math.sin(a) * z) + (set.phases[i] as number));
      dx -= Math.sin(a) * v;
      dz += Math.cos(a) * v;
    });
  }
  return [x + dx, z + dz];
}

const glslWashPoint = (): string => `vec2 planningWashPoint(vec2 p) {
  vec2 d = vec2(0.0);
${PLANNING_WASH_BEND.flatMap((set) => set.angles.map((a, i) => `  d += vec2(${(-Math.sin(a)).toFixed(5)}, ${Math.cos(a).toFixed(5)}) * (${set.height.toFixed(4)} * sin(${((2 * Math.PI) / set.length).toFixed(5)} * dot(p, vec2(${Math.cos(a).toFixed(5)}, ${Math.sin(a).toFixed(5)})) + ${(set.phases[i] as number).toFixed(4)}));`)).join('\n')}
  return p + d;
}`;

/**
 * The planning view's fields (planning.ts): the same mist and washes as on the land, in its flat
 * manner, over its picture. `planningFields(p, c, a, reach)` lays them on the colour `c` (linear) at
 * ground point `p`: the washes a little stronger than on the lit land (art/washes.ts
 * PLANNING_WASH_BOOST), the mist in one flat tone. `reach` (never below 0: planning.ts
 * planningMistReach) moves the mist's edge and the plain's that much further onto shown land, by a
 * still bend that breaks up the straight runs the blurred hex outline leaves along the hexes' rows
 * (step 26h); since it only ever adds mist, the planning view covers at least what the land's mist
 * covers, at every phase of its drift.
 */
export const PLANNING_FIELDS = /* glsl */ `
uniform vec3 uMist;
uniform vec3 uPlain;
uniform vec3 uThreat;
uniform vec3 uUnsafe;
${NOISE}
${FIELD}
${glslWashPoint()}
vec3 planningFields(vec2 p, vec3 c, float a, float reach) {
  vec4 f = fieldAt(p);
  // The washes read a little off the point (planningWashPoint), the mist at it.
  vec4 w = fieldAt(planningWashPoint(p));
  // The river (marked in the picture's alpha, art/ground.ts planningColourOf) is neither washed out
  // by the plain on shown land nor tinted by the washes, as on the land, where the washes lie on the
  // ground under the water: it runs on to the hex border, where it ends under the tongue of mist
  // (fields.ts).
  float water = clamp((1.0 - a) / ${(1 - PLANNING_WATER_ALPHA / 255).toFixed(4)}, 0.0, 1.0) * (1.0 - hiddenAt(p));
  float land = 1.0 - water;
  // At least the land's plain (plainAt), and as far further as the reach takes it.
  c = mix(c, uPlain, max(plainAt(f), 1.0 - smoothstep(${PLAIN_FULL.toFixed(4)}, ${PLAIN_CLEAR.toFixed(4)}, frontierAt(f) - reach)) * land);
  c = mix(c, ${threatMix('c', 'w.g', PLANNING_WASH_BOOST)}, land);
  c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), min(1.0, w.b * ${(UNSAFE_GREY / WASH_INNER).toFixed(4)}) * land);
  c = mix(c, uUnsafe, min(1.0, w.b * ${((UNSAFE_STRENGTH * PLANNING_WASH_BOOST) / WASH_INNER).toFixed(4)}) * land);
  // The mist's edge softer than on the land (its clear end PLANNING_MIST_SOFT further into shown
  // land; full where the land's is), and the river eased into it over its last stretch, so its band
  // does not end in a cut at the mist.
  float mv = frontierAt(f) - f.a * ${TONGUE_SCALE.toFixed(4)} + mistDrift(p) - reach;
  float cover = 1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_MIST_SOFT).toFixed(4)}, mv);
  float river = clamp((1.0 - a) / ${(1 - PLANNING_WATER_ALPHA / 255).toFixed(4)}, 0.0, 1.0);
  float eased = (1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_RIVER_EASE).toFixed(4)}, mv)) * river;
  return mix(c, uMist, max(cover, eased));
}
`;

/** The uniforms PLANNING_FIELDS reads: the shared ones, by reference. */
export function planningFieldUniforms(): Record<string, { value: unknown }> {
  return {
    uFieldA: shared.uFieldA,
    uFieldB: shared.uFieldB,
    uFieldMix: shared.uFieldMix,
    uFieldRect: shared.uFieldRect,
    uHiddenA: shared.uHiddenA,
    uHiddenB: shared.uHiddenB,
    uMapSize: shared.uMapSize,
    uMistTime: shared.uMistTime,
    uMist: shared.uMist,
    uPlain: shared.uPlain,
    uThreat: shared.uThreat,
    uUnsafe: shared.uUnsafe,
  };
}
