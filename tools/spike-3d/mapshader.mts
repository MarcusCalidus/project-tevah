/**
 * Shader code shared by every material of the study. It is injected into three.js's standard
 * material, so lighting, shadows and haze stay three.js's own.
 *
 * - every material: fog of war over unexplored hexes and a mist where the sample ends;
 * - the ground only: fine grain, the hex grid, region overlays (threatened, unsafe) and the
 *   selection outline. All of these are computed per pixel from the world position, so they lie on
 *   the relief and stay sharp at every zoom.
 */
import * as THREE from 'three';
import { MAP, SAMPLE_RECT, GROUND_RECT, explored, hexAt, regionStatus } from './world.mts';
import { PALETTE, unit } from './palette.mts';
import { fbm, smoothstep } from './noise.mts';

/** Per hex of the whole map: R status (0 safe, 1 threatened, 2 unsafe) × 100, G explored × 255. */
function hexData(): THREE.DataTexture {
  const data = new Uint8Array(MAP.cols * MAP.rows * 4);
  for (const h of MAP.hexes) {
    const k = (h.row * MAP.cols + h.col) * 4;
    data[k] = regionStatus(h.region) * 100;
    data[k + 1] = explored(h.col, h.row) ? 255 : 0;
    data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, MAP.cols, MAP.rows, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/** Soft fog-of-war amount over the ground rectangle, with cloudy edges. */
function fogTexture(): THREE.DataTexture {
  const w = 256;
  const h = Math.round((w * (GROUND_RECT.z1 - GROUND_RECT.z0)) / (GROUND_RECT.x1 - GROUND_RECT.x0));
  const data = new Uint8Array(w * h);
  const samples: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.45, 0],
    [-0.45, 0],
    [0, 0.45],
    [0, -0.45],
    [0.32, 0.32],
    [-0.32, -0.32],
    [0.32, -0.32],
    [-0.32, 0.32],
  ];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = GROUND_RECT.x0 + ((i + 0.5) / w) * (GROUND_RECT.x1 - GROUND_RECT.x0);
      const z = GROUND_RECT.z0 + ((j + 0.5) / h) * (GROUND_RECT.z1 - GROUND_RECT.z0);
      // Explored or not, averaged over a small neighbourhood of a wobbled point: soft, cloudy edges.
      const wx = (fbm(x * 0.8, z * 0.8, 3, 3) - 0.5) * 0.7;
      const wz = (fbm(x * 0.8, z * 0.8, 5, 3) - 0.5) * 0.7;
      let fog = 0;
      for (const [dx, dz] of samples) {
        const [col, row] = hexAt(x + wx + dx, z + wz + dz);
        fog += explored(col, row) ? 0 : 1;
      }
      let f = fog / samples.length;
      f = smoothstep(0.05, 0.95, f + (fbm(x * 0.9, z * 0.9, 77, 4) - 0.5) * 0.5);
      data[j * w + i] = Math.round(f * 255);
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export const uniforms = {
  uHexData: { value: null as THREE.DataTexture | null },
  uFog: { value: null as THREE.DataTexture | null },
  uGroundRect: { value: new THREE.Vector4(GROUND_RECT.x0, GROUND_RECT.z0, GROUND_RECT.x1 - GROUND_RECT.x0, GROUND_RECT.z1 - GROUND_RECT.z0) },
  uSampleRect: { value: new THREE.Vector4(SAMPLE_RECT.x0, SAMPLE_RECT.z0, SAMPLE_RECT.x1, SAMPLE_RECT.z1) },
  uMist: { value: new THREE.Color(...unit(PALETTE.sky.mist)) },
  uEdge: { value: new THREE.Color(...unit(PALETTE.sky.haze)) },
  uGrid: { value: new THREE.Color(...unit(PALETTE.overlay.grid)) },
  uThreat: { value: new THREE.Color(...unit(PALETTE.overlay.threatened)) },
  uUnsafe: { value: new THREE.Color(...unit(PALETTE.overlay.unsafe)) },
  uSelectColor: { value: new THREE.Color(...unit(PALETTE.overlay.select)) },
  /** Axial (q, r) of the selected hex; far away when nothing is selected. */
  uSelected: { value: new THREE.Vector2(-999, -999) },
  uSelectFade: { value: 0 },
  uTime: { value: 0 },
  /** 0 at the closest zoom, 1 at the farthest: the grid and overlays adapt their weight. */
  uZoom: { value: 0 },
};

export function initUniforms(): void {
  uniforms.uHexData.value = hexData();
  uniforms.uFog.value = fogTexture();
}

const COMMON = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
uniform sampler2D uFog;
uniform vec4 uGroundRect;
uniform vec4 uSampleRect;
uniform vec3 uMist;
uniform vec3 uEdge;
varying vec3 vWorld;
float mapFog(vec2 p) {
  vec2 uv = (p - uGroundRect.xy) / uGroundRect.zw;
  return texture2D(uFog, uv).r;
}
float edgeMist(vec2 p) {
  vec2 a = uSampleRect.xy - p;
  vec2 b = p - uSampleRect.zw;
  float d = max(max(a.x, b.x), max(a.y, b.y));
  return smoothstep(-0.3, 1.6, d);
}
`;

const GROUND = /* glsl */ `
uniform sampler2D uHexData;
uniform vec3 uGrid;
uniform vec3 uThreat;
uniform vec3 uUnsafe;
uniform vec3 uSelectColor;
uniform vec2 uSelected;
uniform float uSelectFade;
uniform float uZoom;
const float SQ3 = 1.7320508;
vec2 hexRound(vec2 p) {
  float q = (SQ3 / 3.0 * p.x - p.y / 3.0);
  float r = 2.0 / 3.0 * p.y;
  vec3 c = vec3(q, r, -q - r);
  vec3 rc = floor(c + 0.5);
  vec3 d = abs(rc - c);
  if (d.x > d.y && d.x > d.z) rc.x = -rc.y - rc.z; else if (d.y > d.z) rc.y = -rc.x - rc.z;
  return rc.xy;
}
vec2 hexCentre(vec2 a) { return vec2(SQ3 * (a.x + a.y * 0.5), 1.5 * a.y); }
vec4 hexInfo(vec2 a) {
  float row = a.y;
  float col = a.x + (row - mod(row, 2.0)) / 2.0;
  if (row < 0.0 || col < 0.0 || row > ${MAP.rows - 1}.0 || col > ${MAP.cols - 1}.0) return vec4(0.0, 0.0, 0.0, 1.0);
  return texelFetch(uHexData, ivec2(int(col), int(row)), 0);
}
// Distance to the hex border (inradius minus support), the axial step to the nearest neighbour,
// and the coordinate along that edge.
float hexEdge(vec2 l, out vec2 step, out float along) {
  float a = l.x;
  float b = dot(l, vec2(0.5, 0.8660254));
  float c = dot(l, vec2(0.5, -0.8660254));
  float m = abs(a); step = vec2(sign(a), 0.0); along = l.y;
  if (abs(b) > m) { m = abs(b); step = vec2(0.0, sign(b)); along = dot(l, vec2(-0.8660254, 0.5)); }
  if (abs(c) > m) { m = abs(c); step = vec2(sign(c), -sign(c)); along = dot(l, vec2(0.8660254, 0.5)); }
  return 0.8660254 - m;
}
`;

function patchVertex(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`,
    );
}

const FINAL = /* glsl */ `
  #include <dithering_fragment>
  {
    float fogOfWar = mapFog(vWorld.xz);
    // Mist lies on the ground and thins with height, so tree tops show faintly through it.
    float lift = clamp(1.0 - max(vWorld.y - 0.3, 0.0) * 0.4, 0.8, 1.0);
    float fw = fogOfWar * 0.9 * lift;
    // The mist is not flat white: slow cloudy light and shade drift through it.
    float cloud = vnoise(vWorld.xz * 0.9) * 0.6 + vnoise(vWorld.xz * 2.7 + 5.0) * 0.4;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMist * (0.9 + 0.14 * cloud), fw);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge, edgeMist(vWorld.xz));
  }
`;

/**
 * Fog of war and edge mist for objects (trees, houses, crops, water). `fuzz` > 0 adds a fine
 * break-up of the colour (needles, straw), strongest close up and gone far out.
 */
export function patchObject(material: THREE.Material, fuzz = 0): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace(
        '#include <map_fragment>',
        fuzz > 0
          ? /* glsl */ `#include <map_fragment>
          {
            vec3 w = vWorld;
            float px = length(fwidth(w));
            vec2 a = vec2(w.x + w.y * 0.71, w.z - w.y * 0.63);
            float n1 = vnoise(a * 150.0);
            float n2 = vnoise(a * 60.0 + 3.1);
            float near = 1.0 - smoothstep(0.002, 0.007, px);
            float mid = 1.0 - smoothstep(0.005, 0.016, px);
            diffuseColor.rgb *= 1.0 + ${fuzz.toFixed(2)} * ((n1 - 0.5) * 0.8 * near + (n2 - 0.5) * 0.6 * mid);
          }`
          : '#include <map_fragment>',
      )
      .replace('#include <dithering_fragment>', FINAL);
  };
}

/** Everything for the ground. */
export function patchGround(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${GROUND}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        {
          vec2 p = vWorld.xz;
          // Fine grain that the painted texture is too coarse for, faded out before it can shimmer.
          float px = length(fwidth(p));
          float g0 = vnoise(p * 12.0 + 3.0) - 0.5;
          float g1 = vnoise(p * 38.0) - 0.5;
          float g2 = vnoise(p * 110.0 + 7.0) - 0.5;
          float f0 = 1.0 - smoothstep(0.03, 0.08, px);
          float f1 = 1.0 - smoothstep(0.01, 0.03, px);
          float f2 = 1.0 - smoothstep(0.004, 0.011, px);
          float grain = g0 * f0 * 0.14 + g1 * f1 * 0.22 + g2 * f2 * 0.2;
          // Grain changes hue a little too (yellower light tufts, bluer dark ones), not only brightness.
          diffuseColor.rgb *= 1.0 + grain;
          diffuseColor.rgb += vec3(0.02, 0.015, -0.02) * g1 * f1;

          vec2 a = hexRound(p);
          vec2 l = p - hexCentre(a);
          vec2 nstep; float along;
          float e = hexEdge(l, nstep, along);
          vec4 me = hexInfo(a);
          vec4 other = hexInfo(a + nstep);
          float status = floor(me.r * 2.55 + 0.5);
          float otherStatus = floor(other.r * 2.55 + 0.5);
          float fe = max(fwidth(e), 1e-4);

          // Unsafe: darkened ground and a solid border inside the region.
          if (status > 1.5) {
            float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 0.5 + uUnsafe * 0.3, 0.62);
            if (otherStatus < 1.5) {
              float bw = 0.07;
              float band = 1.0 - smoothstep(bw - fe, bw + fe, e);
              diffuseColor.rgb = mix(diffuseColor.rgb, uUnsafe * 0.55, band * 0.95);
            }
          }
          // Threatened: sparse stripes parallel to one family of hex edges, and a dashed border.
          if (status > 0.5 && status < 1.5) {
            float s = dot(p, vec2(-0.5, 0.8660254)) * 4.0;
            float fs = max(fwidth(s), 1e-4);
            float stripe = smoothstep(0.5 - fs, 0.5 + fs, abs(fract(s) - 0.5) * 2.0 + 0.22);
            float sAmt = mix(0.3, 0.24, uZoom);
            diffuseColor.rgb = mix(diffuseColor.rgb, uThreat, stripe * sAmt);
            if (abs(otherStatus - status) > 0.5) {
              float bw = 0.06;
              float band = 1.0 - smoothstep(bw - fe, bw + fe, e);
              float fa = max(fwidth(along), 1e-4);
              float dash = smoothstep(0.42 - fa * 6.0, 0.42 + fa * 6.0, abs(fract(along * 4.0 + 0.25) - 0.5) * 2.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, uThreat * 0.75, band * (1.0 - dash) * 0.95);
            }
          }

          // The hex grid: a thin dark line with a lighter rim, constant on screen, quieter far out.
          float lineW = 0.75;
          float line = 1.0 - smoothstep(lineW * fe, (lineW + 1.0) * fe, e);
          float rim = (1.0 - smoothstep((lineW + 1.0) * fe, (lineW + 2.2) * fe, e)) - line;
          float gridAmt = mix(0.55, 0.32, uZoom);
          diffuseColor.rgb = mix(diffuseColor.rgb, uGrid, line * gridAmt);
          diffuseColor.rgb *= 1.0 + rim * 0.08;
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 p = vWorld.xz;
          vec2 a = hexRound(p);
          if (uSelectFade > 0.0 && distance(a, uSelected) < 0.1) {
            vec2 l = p - hexCentre(a);
            vec2 nstep; float along;
            float e = hexEdge(l, nstep, along);
            float fe = max(fwidth(e), 1e-4);
            float w = max(2.5 * fe, 0.045);
            float ring = 1.0 - smoothstep(w - fe, w + fe, e);
            float inner = (1.0 - smoothstep(w, w + 6.0 * fe, e)) * (1.0 - ring);
            totalEmissiveRadiance += uSelectColor * (ring * 0.85 + inner * 0.12) * uSelectFade;
          }
        }`,
      )
      .replace('#include <dithering_fragment>', FINAL);
  };
}
