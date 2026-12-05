/**
 * Look study: a true-3D piece of the real map round `home`, for comparison with the painted 2.5D
 * map. Not production code; nothing in src/ uses it.
 *
 * Query parameters (for the screenshot script): view=whole|middle|forest, select=col,row, still=1
 * (stops the water shimmer so pictures are repeatable).
 */
import * as THREE from 'three';
import { PALETTE, unit } from './palette.mts';
import { MapCamera } from './camera.mts';
import { ARK, HOME, SAMPLE_RECT, buildField, centre, hexAt, inSample } from './world.mts';
import { groundMesh, paintGround } from './ground.mts';
import { initUniforms, uniforms } from './mapshader.mts';
import { placePlants, plantMeshes, plantShades } from './trees.mts';
import { buildingMeshes, cropMeshes, houseShades } from './buildings.mts';
import { fordStones, riverMesh, skyEnvironment, tarMesh } from './water.mts';

const params = new URLSearchParams(location.search);
const still = params.get('still') === '1';
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = (): boolean => motionQuery.matches;

const canvas = document.getElementById('map') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = true;

const srgb = (c: readonly [number, number, number]): THREE.Color => new THREE.Color().setRGB(...unit(c), THREE.SRGBColorSpace);
const haze = srgb(PALETTE.sky.haze);

const scene = new THREE.Scene();
scene.background = haze;
scene.fog = new THREE.Fog(haze, 10, 60);

// One sun from the upper left of the screen (north-west, high), sky light from above.
const SUN_DIR = new THREE.Vector3(-0.62, 1.05, -0.5).normalize();
const sun = new THREE.DirectionalLight(srgb(PALETTE.sky.sun), 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.012;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
const sky = new THREE.HemisphereLight(srgb(PALETTE.sky.skyLight), srgb(PALETTE.sky.ground), 1.1);
scene.add(sky);

const timings: Record<string, number> = {};
const time = <R,>(name: string, f: () => R): R => {
  const t0 = performance.now();
  const r = f();
  timings[name] = Math.round(performance.now() - t0);
  return r;
};

initUniforms();
const field = time('field', () => buildField(0.1));
const plants = time('placePlants', () => placePlants(field));
const painted = time('paint', () => paintGround(field, [...plantShades(plants), ...houseShades()]));
const env = time('env', () => skyEnvironment(renderer));
const ground = time('ground', () => groundMesh(field, painted.texture));
painted.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
scene.add(ground);
const plantSet = time('plants', () => plantMeshes(plants));
scene.add(plantSet.group);
let farDetail: boolean | null = null;
scene.add(time('buildings', () => buildingMeshes(field)));
scene.add(time('crops', () => cropMeshes(field)));
scene.add(riverMesh(field, env));
scene.add(tarMesh(field, env));
scene.add(fordStones(field));

// hide=name,name: hides objects by name (for checking what makes a patch of colour).
for (const name of (params.get('hide') ?? '').split(',')) {
  const o = name ? scene.getObjectByName(name) : undefined;
  if (o) o.visible = false;
}

// ---------------------------------------------------------------------------------------------
// Render on demand: a frame is drawn only when something changed. The shimmer, if on, asks for
// a few frames a second; with reduced motion or still=1 nothing is drawn while nothing moves.

let frames = 0;
let pending = false;
let last = performance.now();
let selectFadeGoal = 0;
const SHIMMER_INTERVAL = 100;
let shimmerTimer = 0;

const cam = new MapCamera(
  canvas,
  () => invalidate(),
  (x, y) => select(x, y),
  reducedMotion,
);

function invalidate(): void {
  if (pending) return;
  pending = true;
  requestAnimationFrame(frame);
}

function fitShadow(): void {
  // The shadow map covers what is on screen, so it is sharp close up and still covers the
  // whole sample far out.
  const s = cam.state;
  const extent = Math.min(18, Math.max(1.6, s.dist * 0.62));
  const target = new THREE.Vector3(s.x, 0, s.z - extent * 0.15);
  sun.target.position.copy(target);
  sun.position.copy(target).addScaledVector(SUN_DIR, 30);
  const c = sun.shadow.camera;
  c.left = -extent;
  c.right = extent;
  c.top = extent;
  c.bottom = -extent;
  c.near = 1;
  c.far = 60;
  c.updateProjectionMatrix();
  sun.target.updateMatrixWorld();
}

function frame(now: number): void {
  pending = false;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  let moving = cam.step(dt);
  // Selection fades in over 0.4 s or more (nothing flashes).
  const f = uniforms.uSelectFade;
  if (f.value !== selectFadeGoal) {
    f.value = selectFadeGoal > f.value ? Math.min(selectFadeGoal, f.value + dt / 0.45) : Math.max(selectFadeGoal, f.value - dt / 0.45);
    moving = true;
  }
  uniforms.uZoom.value = cam.zoom;
  // Zoom classes: far out the trees switch to their coarse geometry (a third of the triangles).
  const far = cam.zoom > 0.55;
  if (far !== farDetail) {
    plantSet.setDetail(far);
    farDetail = far;
  }
  const d = cam.state.dist;
  if (scene.fog instanceof THREE.Fog) {
    scene.fog.near = d * 0.85;
    scene.fog.far = d * 3.2;
  }
  fitShadow();
  renderer.render(scene, cam.camera);
  frames++;
  document.body.dataset['frames'] = String(frames);
  if (moving) invalidate();
}

function shimmer(): void {
  if (!still && !reducedMotion()) {
    uniforms.uTime.value = performance.now() / 1000;
    invalidate();
  }
  shimmerTimer = window.setTimeout(shimmer, SHIMMER_INTERVAL);
}

const raycaster = new THREE.Raycaster();
function select(clientX: number, clientY: number): void {
  const ray = cam.rayAt(clientX, clientY);
  raycaster.ray.copy(ray.ray);
  const hit = raycaster.intersectObject(ground, false)[0];
  if (!hit) return;
  const [col, row] = hexAt(hit.point.x, hit.point.z);
  if (!inSample(col, row)) return;
  setSelected(col, row);
}

function setSelected(col: number, row: number): void {
  // The renderer only reports and marks the hex; it never carries out an order.
  uniforms.uSelected.value.set(col - (row - (row & 1)) / 2, row);
  uniforms.uSelectFade.value = 0;
  selectFadeGoal = 1;
  document.body.dataset['selected'] = `${col},${row}`;
  invalidate();
}

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  cam.resize(w, h);
}
window.addEventListener('resize', resize);
motionQuery.addEventListener('change', () => invalidate());
resize();

// Views for the screenshots.
function view(name: string | null): void {
  const { min, max } = cam.limits;
  if (name === 'middle') {
    const [x, z] = centre(12, 9);
    cam.set({ x, z, dist: Math.sqrt(min * max) * 0.95 });
  } else if (name === 'forest') {
    const [hx, hz] = centre(HOME.col, HOME.row);
    const [fx, fz] = centre(8, 9);
    cam.set({ x: (hx * 0.45 + fx * 0.55), z: (hz * 0.45 + fz * 0.55) - 0.05, dist: min * 1.9 });
  } else if (name === 'at') {
    // view=at&hex=col,row&d=factor: close on one hex (for looking at details).
    const [c, r] = (params.get('hex') ?? '9,8').split(',').map(Number) as [number, number];
    const [x, z] = centre(c, r);
    cam.set({ x, z, dist: min * Number(params.get('d') ?? '1.5') });
  } else {
    cam.set({ x: (SAMPLE_RECT.x0 + SAMPLE_RECT.x1) / 2, z: (SAMPLE_RECT.z0 + SAMPLE_RECT.z1) / 2, dist: max });
  }
}
view(params.get('view'));
const sel = params.get('select');
if (sel) {
  const [c, r] = sel.split(',').map(Number) as [number, number];
  setSelected(c, r);
  uniforms.uSelectFade.value = 1;
} else if (params.get('view') === 'forest') {
  setSelected(ARK.col, ARK.row);
  uniforms.uSelectFade.value = 1;
}
if (still) uniforms.uTime.value = 12.3;
shimmer();

// ---------------------------------------------------------------------------------------------
// Numbers for the report.

function memory(): Record<string, number> {
  let buffers = 0;
  scene.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) {
      for (const a of Object.values(g.attributes)) buffers += (a as THREE.BufferAttribute).array.byteLength;
      if (g.index) buffers += g.index.array.byteLength;
    }
    if (o instanceof THREE.InstancedMesh) buffers += o.instanceMatrix.array.byteLength;
  });
  const groundTex = painted.width * painted.height * 4 * (4 / 3);
  const shadow = sun.shadow.mapSize.x * sun.shadow.mapSize.y * 4;
  return { buffersMB: buffers / 1e6, groundTextureMB: groundTex / 1e6, shadowMapMB: shadow / 1e6 };
}

function stats(): Record<string, unknown> {
  renderer.render(scene, cam.camera);
  const withShadow = { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls };
  sun.castShadow = false;
  renderer.render(scene, cam.camera);
  const noShadow = { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls };
  sun.castShadow = true;
  renderer.render(scene, cam.camera);
  const counts: Record<string, number> = {};
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) {
      const k = o.name.split('-')[0] as string;
      if (o.name.split('-').length < 3 && k !== 'stone') return;
      counts[k] = (counts[k] ?? 0) + o.count;
    }
  });
  return {
    withShadow,
    noShadow,
    counts,
    memory: memory(),
    timings,
    groundTexture: [painted.width, painted.height],
    frames,
    limits: cam.limits,
  };
}

Object.assign(window, { __spike: { stats, frames: () => frames, camera: () => ({ ...cam.state }) } });
document.body.dataset['ready'] = '1';
void shimmerTimer;
