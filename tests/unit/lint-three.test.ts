import { describe, expect, it } from 'vitest';
import { checkImport } from '../../tools/eslint-rules/layers.ts';
import { lintAs } from './helpers.ts';

const only = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));
const root = process.cwd();

describe('no text in the 3D scene (decision 35)', () => {
  const canvas = async (code: string, path = 'src/render/probe.ts') => only(await lintAs(path, code), 'tevah/no-canvas-text');

  it.each([
    "import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';\nexport const a = TextGeometry;",
    "import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';\nexport const a = TextGeometry;",
    "import { FontLoader } from 'three/addons/loaders/FontLoader.js';\nexport const a = new FontLoader();",
    "import { Font } from 'three/addons/loaders/FontLoader.js';\nexport const a = Font;",
    "import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';\nexport const a = TTFLoader;",
    "import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';\nexport const a = [CSS2DRenderer, CSS2DObject];",
    "import { CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js';\nexport const a = CSS3DRenderer;",
    "import { CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';\nexport const a = CSS3DObject;",
    "import { CSS3DSprite } from 'three/addons/renderers/CSS3DRenderer.js';\nexport const a = CSS3DSprite;",
    "import { TextGeometry as T } from 'three-stdlib';\nexport const a = T;",
    "import { TextGeometry } from 'three';\nexport const a = TextGeometry;",
    "import * as THREE from 'three';\nexport const a = new THREE.TextGeometry();",
    "import * as THREE from 'three';\nexport const a = (k: string) => (THREE as Record<string, unknown>)[k];",
    "import * as THREE from 'three';\nconst { FontLoader } = THREE;\nexport const a = FontLoader;",
    "export { CSS2DObject } from 'three';",
    "export * from 'three';",
    "import Text from 'troika-three-text';\nexport const a = Text;",
    "import SpriteText from 'three-spritetext';\nexport const a = SpriteText;",
    "import { loadFont } from 'three/addons/loaders/FontLoader';\nexport const a = loadFont;",
    "export const a = () => import('troika-three-text');",
    "export const a = (n: string) => import(n);",
    "export const a = () => import('three/addons/renderers/CSS2DRenderer.js');",
  ])('fails %s', async (code) => {
    expect((await canvas(code)).length).toBeGreaterThan(0);
  });

  it('applies in every folder of src/ except src/render/label.ts', async () => {
    const code = "import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';\nexport const a = TextGeometry;";
    for (const path of ['src/render/other.ts', 'src/ui/probe.ts', 'src/art/probe.ts', 'src/app/probe.ts']) {
      expect((await canvas(code, path)).length, path).toBeGreaterThan(0);
    }
    expect(await canvas(code, 'src/render/label.ts')).toEqual([]);
  });

  it('allows a lazy import of three.js and of add-ons that are not text', async () => {
    expect(await canvas("export const a = () => import('three');\nexport const b = () => import('three/addons/loaders/GLTFLoader.js');\nexport const c = () => import(`three/addons/loaders/DRACOLoader.js`);")).toEqual([]);
  });

  it('still refuses the PixiJS classes', async () => {
    expect((await canvas("import { Text } from 'pixi.js';\nexport const a = Text;")).length).toBeGreaterThan(0);
  });

  it('accepts the rest of three.js, including textures and its loaders', async () => {
    const code = [
      "import { Scene, Mesh, TextureLoader, CanvasTexture, Texture, PerspectiveCamera } from 'three';",
      "import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';",
      "import * as THREE from 'three';",
      'export const a = [Scene, Mesh, TextureLoader, CanvasTexture, Texture, PerspectiveCamera, GLTFLoader, THREE.Group];',
    ].join('\n');
    expect(await canvas(code)).toEqual([]);
  });
});

describe('three.js in the layer table', () => {
  const ok = (from: string, spec: string) => expect(checkImport(spec, `${root}/${from}`, root), `${from} ${spec}`).toBeUndefined();
  const bad = (from: string, spec: string) => expect(checkImport(spec, `${root}/${from}`, root), `${from} ${spec}`).toBeDefined();

  it('lets the map, the art and the controller import three, and nobody else', () => {
    for (const from of ['src/render/a.ts', 'src/art/a.ts', 'src/app/a.ts']) {
      ok(from, 'three');
      ok(from, 'three/addons/loaders/GLTFLoader.js');
      ok(from, 'three/examples/jsm/controls/MapControls.js');
    }
    for (const from of ['src/ui/a.ts', 'src/sim/a.ts', 'src/audio/a.ts', 'src/content/a.ts', 'src/i18n/a.ts']) bad(from, 'three');
  });
});

describe('the network rule and three.js loaders', () => {
  const net = async (code: string, path = 'src/render/probe.ts') => only(await lintAs(path, code), 'tevah/no-network');

  it.each([
    "export const a = (l: { load(u: string): void }) => l.load('./models/tree.glb');",
    "export const a = (l: { load(u: string): void }) => l.load('models/tree.glb');",
    "export const a = (l: { load(u: string): void }) => l.load('../assets/tree.glb');",
    "export const a = (l: { loadAsync(u: string): void }) => l.loadAsync('./fonts/a.woff2');",
    "export const a = (l: { setPath(u: string): void }) => l.setPath('./models/');",
    "import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';\nexport const a = new GLTFLoader().load('./models/tree.glb', () => undefined);",
    "import { TextureLoader } from 'three';\nexport const a = new TextureLoader().load(`./textures/bark.jpg`);",
  ])('accepts a relative address into the game: %s', async (code) => {
    expect(await net(code)).toEqual([]);
  });

  it.each([
    "export const a = (l: { load(u: string): void }) => l.load('https://cdn.example.com/tree.glb');",
    "export const a = (l: { load(u: string): void }) => l.load('//cdn.example.com/tree.glb');",
    "export const a = (l: { load(u: string): void }) => l.load(`https://cdn.example.com/${'x'}.glb`);",
    "export const a = (l: { loadAsync(u: string): void }) => l.loadAsync('http://example.com/a.woff2');",
    "export const a = (l: { setPath(u: string): void }) => l.setPath('https://cdn.example.com/models/');",
    "import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';\nexport const a = new GLTFLoader().load('https://example.com/tree.glb');",
    "import { TextureLoader } from 'three';\nexport const a = new TextureLoader().load('wss://example.com/bark.jpg');",
  ])('refuses a remote address: %s', async (code) => {
    expect((await net(code)).length).toBeGreaterThan(0);
  });

  it('refuses a remote address in tooling and tests too, and still refuses fetch in src', async () => {
    expect((await net("export const a = (l: { load(u: string): void }) => l.load('https://cdn.example.com/x.glb');", 'tools/probe.ts')).length).toBeGreaterThan(0);
    expect((await net("export const a = () => fetch('./models/tree.glb');")).length).toBeGreaterThan(0);
  });
});
