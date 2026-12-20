import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'three';
import type { CameraRig, CameraState } from '../../../src/render/camera.ts';
import type { InputTarget } from '../../../src/render/gesture.ts';
import { english, german } from '../../../src/i18n/catalog.ts';
import type { TextKey } from '../../../src/i18n/catalog.ts';
import { CONTROL_ROWS, DEVICES, STEP_ROWS } from '../../../src/ui/howto/controls.ts';
import type { KeyScope } from '../../../src/ui/howto/controls.ts';

/*
 * The keys that "How to play" names (src/ui/howto/controls.ts) held against the code that binds them:
 *  - the map's keys against the real `MapInput` (every key is tried; the ones it takes are exactly the ones the screen names or lists
 *    as an alias);
 *  - the play screen's keys (Space, 1, 2, 3, Escape) and the keys of choosing a place (arrows, Enter, Escape) against the source of
 *    `src/ui/rt/screen.ts` and `src/app/rt/map-port.ts`, because those handlers are not exported;
 *  - each key a row names against the words of the row in both languages; each placeholder of a line against the names the row gives.
 * What stays words only: Tab (the browser's own), the mouse's and the fingers' gestures (their rows are not keys), and what the
 * buttons are called, which is taken from their own keys and so cannot differ.
 */
const INPUT_MODULE = new URL('../../../src/render/input.ts', import.meta.url).href;
type MapInputCtor = new (el: unknown, target: InputTarget) => { dispose(): void };

class FakeKey extends Event {
  readonly key: string;
  readonly repeat = false;
  readonly ctrlKey = false;
  readonly metaKey = false;
  readonly altKey = false;
  constructor(type: string, key: string) {
    super(type, { cancelable: true });
    this.key = key;
  }
}

class FakeCanvas extends EventTarget {
  readonly isConnected = true;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: 800, height: 600 };
  }
  setPointerCapture(): void {}
}

/** The page's window, as the map's input listens to it. */
let page: EventTarget;
beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NAMED = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Backspace', 'Delete', 'Shift', 'F1'];
const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));

/** The scope's keys in the rows, as `KeyboardEvent.key` values (letters in lower case). */
function keysOf(scope: KeyScope): string[] {
  return [...new Set(CONTROL_ROWS.flatMap((row) => (row.keys ?? []).filter((k) => k.scope === scope).map((k) => k.key.toLowerCase())))].sort();
}

describe('the map keys that "How to play" names', () => {
  it('are exactly the keys the map takes', async () => {
    const { MapInput } = (await import(INPUT_MODULE)) as { MapInput: MapInputCtor };
    const state: CameraState = { x: 0, z: 0, dist: 10, yaw: 0 };
    const rig = {
      clamp: (s: CameraState) => s,
      holding: (s: CameraState) => s,
      turn: (s: CameraState) => s,
      panBy: (s: CameraState) => s,
      zoomAt: (s: CameraState) => s,
      size: { width: 800, height: 600 },
    } as unknown as CameraRig;
    new MapInput(new FakeCanvas(), {
      rig,
      state: () => state,
      jump: () => {},
      glide: () => {},
      anchor: () => ({ x: 0, y: 0, z: 0 }) as Vector3,
      tap: () => {},
      turnHeld: () => false,
      reduced: () => false,
      spin: () => {},
    });
    const taken: string[] = [];
    for (const key of [...PRINTABLE, ...NAMED]) {
      const down = new FakeKey('keydown', key);
      page.dispatchEvent(down);
      if (down.defaultPrevented) taken.push(key.toLowerCase());
      page.dispatchEvent(new FakeKey('keyup', key));
    }
    const named = keysOf('map');
    const also = CONTROL_ROWS.flatMap((row) => row.alsoKeys ?? []).map((k) => k.toLowerCase());
    expect([...new Set(taken)].sort()).toEqual([...named, ...also].sort());
  });
});

const source = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
/** The text between two marks of a source file. */
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  expect(start, `${from} in the source`).toBeGreaterThan(-1);
  expect(end, `${to} in the source`).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe('the play screen keys that "How to play" names', () => {
  it('are exactly the keys its handler takes', () => {
    const handler = between(source('src/ui/rt/screen.ts'), 'function onKey(event: KeyboardEvent)', "document.addEventListener('keydown', onKey)");
    const literals = [...handler.matchAll(/event\.key === '([^']+)'/g)].map((m) => m[1] as string);
    const speeds = /\{((?:\s*'\d':\s*\d+,?)+)\s*\}\[event\.key\]/.exec(handler);
    expect(speeds, 'the speed table').not.toBeNull();
    const digits = [...(speeds?.[1] ?? '').matchAll(/'(\d)':/g)].map((m) => m[1] as string);
    expect([...new Set([...literals, ...digits])].map((k) => k.toLowerCase()).sort()).toEqual(keysOf('play'));
  });
});

describe('the keys of choosing a place that "How to play" names', () => {
  it('are exactly the keys the picking takes', () => {
    const text = source('src/app/rt/map-port.ts');
    const table = /const ARROWS[^=]*=\s*\{([^}]*)\}/.exec(text);
    expect(table, 'the arrow table').not.toBeNull();
    const arrows = [...(table?.[1] ?? '').matchAll(/(Arrow\w+):/g)].map((m) => m[1] as string);
    const handler = between(text, 'const onKey = (event: RtMapKey)', 'stops.push(deps.keys(onKey))');
    const literals = [...handler.matchAll(/event\.key === '([^']+)'/g)].map((m) => m[1] as string);
    expect([...new Set([...arrows, ...literals])].map((k) => k.toLowerCase()).sort()).toEqual(keysOf('pick'));
  });
});

describe('the words of each row', () => {
  const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).sort();

  it('name every key they stand for, in English and in German', () => {
    for (const row of CONTROL_ROWS) {
      if (!row.keys) continue;
      expect(row.shown, `${row.id} says what it shows for its keys`).toBeDefined();
      for (const token of row.shown?.en ?? []) expect(english[row.text], `${row.id} en ${token}`).toContain(token);
      for (const token of row.shown?.de ?? []) expect(german[row.text], `${row.id} de ${token}`).toContain(token);
    }
  });

  it('hold a placeholder for each name the row gives, and no other, in both languages', () => {
    for (const row of [...CONTROL_ROWS, ...STEP_ROWS]) {
      const names = Object.keys(row.names ?? {}).sort();
      expect(placeholders(english[row.text]), `${row.id} en`).toEqual(names);
      expect(placeholders(german[row.text] ?? ''), `${row.id} de`).toEqual(names);
      for (const key of Object.values(row.names ?? {})) expect(english[key as TextKey], `${row.id} ${key}`).toBeDefined();
    }
  });

  it('have every device in the order of the screen, each with rows', () => {
    for (const device of DEVICES) expect(CONTROL_ROWS.some((row) => row.device === device)).toBe(true);
  });

  it('say nothing of scripture and use the fixed words', () => {
    const lines = [...CONTROL_ROWS, ...STEP_ROWS].flatMap((row) => [german[row.text], german[row.label]]);
    for (const line of lines) expect(line ?? '').not.toMatch(/Hausgemeinschaft|Haushalt/);
    const all = Object.entries(english).filter(([key]) => key.startsWith('ui.howto.'));
    for (const [key, line] of all) expect(line, key).not.toMatch(/\b(Jehovah|Genesis|verse|Bible|Flood)\b/i);
  });
});
