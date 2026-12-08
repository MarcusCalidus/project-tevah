import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import type { Layout } from '../../../src/ui/play/logic.ts';

/*
 * compass.ts is type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has no DOM library, so the module is loaded
 * from a computed address, and what it needs is typed here by hand.
 */
interface CompassPort {
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(): void;
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
}
interface Made {
  readonly node: unknown;
  refresh(): void;
  dispose(): void;
}
interface CompassModule {
  compassFor(port: CompassPort & { readonly canTurn: boolean }): Made | null;
  compassPlace(layout: Layout): 'tracker' | 'head';
  createCompass(port: CompassPort): Made;
  needleDegrees(yaw: number): number;
}
const MODULE = '../../../src/ui/play/compass.ts';
let compassFor: CompassModule['compassFor'];
let compassPlace: CompassModule['compassPlace'];
let createCompass: CompassModule['createCompass'];
let needleDegrees: CompassModule['needleDegrees'];
beforeAll(async () => {
  ({ compassFor, compassPlace, createCompass, needleDegrees } = (await import(/* @vite-ignore */ MODULE)) as CompassModule);
});

/*
 * The compass over the map (src/ui/play/compass.ts). The unit tests run without a browser, so the page's document is a small stand-in
 * that keeps what the compass sets: its attributes, its children and its listeners. What a real browser does with a button (Enter and
 * Space are clicks) is for the browser tests.
 */

class Fake {
  className = '';
  type = '';
  title = '';
  textContent = '';
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: Fake[] = [];
  readonly listeners = new Map<string, (() => void)[]>();
  readonly tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'class') this.className = value;
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  append(...nodes: Fake[]): void {
    this.children.push(...nodes);
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  dispatch(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  all(): Fake[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
}

const compassOf = (port: CompassPort): { node: Fake; needle: Fake; refresh(): void; dispose(): void } => {
  const made = createCompass(port);
  const node = made.node as unknown as Fake;
  const needle = node.all().find((n) => n.className === 'compass-needle');
  if (!needle) throw new Error('the compass has no needle');
  return { node, needle, refresh: made.refresh, dispose: made.dispose };
};

interface FakePort extends CompassPort {
  yaw: number;
  facingNorth: boolean;
  turned: number;
  subscribers: Set<(info: { yaw: number; north: boolean }) => void>;
  say(yaw: number, north: boolean): void;
}

function portAt(yaw: number): FakePort {
  const port: FakePort = {
    yaw,
    facingNorth: yaw === 0,
    turned: 0,
    subscribers: new Set(),
    turnNorth() {
      port.turned++;
    },
    onCameraChanged(fn) {
      port.subscribers.add(fn);
      return () => port.subscribers.delete(fn);
    },
    // What the map does: its yaw changes, and in the frame that draws it the subscribers are told.
    say(next, north) {
      port.yaw = next;
      port.facingNorth = north;
      for (const fn of port.subscribers) fn({ yaw: next, north });
    },
  };
  return port;
}

/** The angle of the needle as the page has it: the SVG `rotate(angle 16 16)` on its group. */
const rotation = (needle: Fake): number => {
  const match = /^rotate\((-?[\d.e+-]+) 16 16\)$/.exec(needle.getAttribute('transform') ?? '');
  if (!match) throw new Error(`no rotation on the needle: ${needle.getAttribute('transform')}`);
  return Number(match[1]);
};

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new Fake(tag),
    createElementNS: (_namespace: string, tag: string) => new Fake(tag),
  });
  setLanguage('en');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('en');
});

describe('where the compass is', () => {
  it('there is none where the view cannot turn, and one where it can', () => {
    const port = portAt(0);
    expect(compassFor({ ...port, canTurn: false, onCameraChanged: port.onCameraChanged })).toBeNull();
    // Not even a listener on the camera is left behind.
    expect(port.subscribers.size).toBe(0);
    const made = compassFor({ ...port, canTurn: true, onCameraChanged: port.onCameraChanged });
    expect(made).not.toBeNull();
    expect(port.subscribers.size).toBe(1);
  });

  it('every layout has its place: beside the tracker in the landscape ones, in the head in the upright ones', () => {
    const expected = { full: 'tracker', compact: 'tracker', phone: 'tracker', mid: 'head', narrow: 'head' } satisfies Record<Layout, string>;
    for (const [layout, place] of Object.entries(expected)) expect(compassPlace(layout as Layout), layout).toBe(place);
  });
});

describe('the button', () => {
  it('is a real button of its own, reached by the keyboard, never disabled, with its name and its tooltip from the one key', () => {
    const { node } = compassOf(portAt(0));
    expect(node.tag).toBe('button');
    expect(node.type).toBe('button');
    // Reached by Tab: no negative tabindex, and neither `disabled` (it would leave the tab order) nor `hidden`.
    for (const name of ['tabindex', 'disabled', 'hidden', 'aria-hidden']) expect(node.getAttribute(name)).toBeNull();
    expect(node.getAttribute('aria-label')).toBe('Turn the view to north');
    expect(node.title).toBe('Turn the view to north');
  });

  it('is named in German, and again when the language changes', () => {
    setLanguage('de');
    const made = compassOf(portAt(0));
    expect(made.node.getAttribute('aria-label')).toBe('Ansicht nach Norden drehen');
    expect(made.node.title).toBe('Ansicht nach Norden drehen');
    setLanguage('en');
    made.refresh();
    expect(made.node.getAttribute('aria-label')).toBe('Turn the view to north');
    expect(made.node.title).toBe('Turn the view to north');
  });

  it('gets its name through the key, and has no word of its own: in the pseudo-language the name is the looked-up line, and nothing else is text', () => {
    setLanguage('xx');
    const { node } = compassOf(portAt(0));
    const looked = t('ui.map.turn_north');
    expect(looked).not.toBe('Turn the view to north');
    expect(node.getAttribute('aria-label')).toBe(looked);
    expect(node.title).toBe(looked);
    // No letter on the picture (not an N, not a name of a point of the compass).
    expect(node.all().map((n) => n.textContent)).toEqual(node.all().map(() => ''));
    // The only words on the button are its name and its tooltip, and both are the looked-up line; the picture inside carries none.
    for (const n of node.all().slice(1)) for (const name of ['aria-label', 'aria-labelledby', 'title', 'alt']) expect(n.getAttribute(name), `${name} of a <${n.tag}>`).toBeNull();
  });

  it('is one shape in one piece: exactly one polygon inside the needle, no second colour, no seam, no dot (CONTRIBUTING section 3)', () => {
    const { node, needle } = compassOf(portAt(0));
    expect(needle.children.map((n) => `${n.tag}.${n.className}`)).toEqual(['polygon.compass-kite']);
    // Nothing else in the picture: no circle for a pivot, no line, no second polygon.
    expect(node.all().filter((n) => !['button', 'svg', 'g', 'polygon'].includes(n.tag))).toEqual([]);
    expect(node.all().filter((n) => n.tag === 'polygon')).toHaveLength(1);
  });

  it('the polygon is a kite that tells north by its shape alone: the tip on top, long towards north, widest clearly below the middle, a short tail', () => {
    const { needle } = compassOf(portAt(0));
    const points = (needle.children[0]?.getAttribute('points') ?? '').split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    expect(points).toHaveLength(4);
    const [tip, right, tail, left] = points as [[number, number], [number, number], [number, number], [number, number]];
    // Symmetric about the needle's axis (x 16, where it turns).
    expect(tip[0]).toBe(16);
    expect(tail[0]).toBe(16);
    expect(right[0] - 16).toBeCloseTo(16 - left[0], 9);
    expect(right[1]).toBe(left[1]);
    // The tip is the topmost point and the tail the lowest; the widest point lies between them.
    expect(tip[1]).toBeLessThan(right[1]);
    expect(right[1]).toBeLessThan(tail[1]);
    // North's length is clearly more than the tail's (at least twice), so the widest point is well below the middle of the shape.
    const north = right[1] - tip[1];
    const south = tail[1] - right[1];
    expect(north).toBeGreaterThanOrEqual(2 * south);
    expect(right[1]).toBeGreaterThan((tip[1] + tail[1]) / 2 + 2);
    // Slim, and tall: the picture is taller than wide.
    expect(tail[1] - tip[1]).toBeGreaterThan(2 * (right[0] - left[0]));
    // It stays inside the 32 by 32 picture however it is turned about (16, 16).
    for (const [x, y] of points) expect(Math.hypot(x - 16, y - 16)).toBeLessThanOrEqual(16);
  });
});

describe('the needle points to where north is on the screen', () => {
  // A view that faces `yaw` east of north has north at that angle to the left of straight up (counterclockwise on the screen). In screen
  // coordinates (x right, y down) that direction is (-sin yaw, -cos yaw): facing east, north is to the left; facing south, it is at the bottom.
  const northOnScreen = (yaw: number): [number, number] => [-Math.sin(yaw), -Math.cos(yaw)];
  // A needle drawn pointing up and turned by SVG rotate(a) (clockwise for a positive a) points to (sin a, -cos a).
  const pointing = (degrees: number): [number, number] => [Math.sin((degrees * Math.PI) / 180), -Math.cos((degrees * Math.PI) / 180)];

  it.each([
    ['north', 0],
    ['a quarter turn east', Math.PI / 2],
    ['a half turn', Math.PI],
    ['three quarters round', (3 * Math.PI) / 2],
    ['an odd angle', 1.234],
    ['almost all the way round', 2 * Math.PI - 0.01],
  ])('when the view faces %s', (_name, yaw) => {
    const { needle } = compassOf(portAt(yaw));
    const [wantX, wantY] = northOnScreen(yaw);
    const [gotX, gotY] = pointing(rotation(needle));
    expect(gotX).toBeCloseTo(wantX, 9);
    expect(gotY).toBeCloseTo(wantY, 9);
  });

  it('quarter turns: east puts north to the left, west to the right, south at the bottom', () => {
    const at = (yaw: number): [number, number] => {
      const [x, y] = pointing(rotation(compassOf(portAt(yaw)).needle));
      return [Math.round(x), Math.round(y) + 0];
    };
    expect(at(0)).toEqual([0, -1]);
    expect(at(Math.PI / 2)).toEqual([-1, 0]);
    expect(at(Math.PI)).toEqual([0, 1]);
    expect(at((3 * Math.PI) / 2)).toEqual([1, 0]);
  });

  it('needleDegrees is the yaw turned back, within a half turn either way, and never a negative zero', () => {
    expect(needleDegrees(0)).toBe(0);
    expect(Object.is(needleDegrees(0), 0)).toBe(true);
    expect(needleDegrees(Math.PI / 2)).toBeCloseTo(-90, 9);
    expect(needleDegrees(Math.PI)).toBeCloseTo(180, 9);
    expect(needleDegrees((3 * Math.PI) / 2)).toBeCloseTo(90, 9);
    expect(needleDegrees(2 * Math.PI - 0.1)).toBeCloseTo((0.1 * 180) / Math.PI, 9);
  });
});

describe('a tap does what it says', () => {
  // Enter and Space on a button are clicks in every browser, so the compass listens to the click only: a key listener of its own would call twice.
  it('a click turns the view to north, once; at north nothing is called', () => {
    const port = portAt(1);
    const { node } = compassOf(port);
    node.dispatch('click');
    expect(port.turned).toBe(1);
    port.say(0, true);
    node.dispatch('click');
    expect(port.turned).toBe(1);
  });

  it('is asked each time, not remembered: facing north at the click is what counts', () => {
    const port = portAt(0);
    const { node } = compassOf(port);
    node.dispatch('click');
    expect(port.turned).toBe(0);
    // The view turned without the compass being told (no notification yet): the click still asks the map, which knows.
    port.yaw = 2;
    port.facingNorth = false;
    node.dispatch('click');
    expect(port.turned).toBe(1);
  });

  it('listens to the click and to nothing else, so that a key (a click from the browser) and a tap each make one call', () => {
    const { node } = compassOf(portAt(1));
    expect([...node.listeners.keys()]).toEqual(['click']);
    expect(node.listeners.get('click')).toHaveLength(1);
  });
});

describe('the needle follows the camera, in the frame that draws it', () => {
  it('a change of the yaw alone, told by the notification, turns the needle and the calm', () => {
    const port = portAt(0);
    const { node, needle } = compassOf(port);
    expect(node.dataset['north']).toBe('true');
    expect(rotation(needle)).toBe(0);
    port.say(Math.PI / 2, false);
    expect(rotation(needle)).toBeCloseTo(-90, 9);
    expect(node.dataset['north']).toBe('false');
    port.say(Math.PI, false);
    expect(rotation(needle)).toBeCloseTo(180, 9);
    port.say(0, true);
    expect(rotation(needle)).toBe(0);
    expect(node.dataset['north']).toBe('true');
  });

  it('the notification is the only way: nothing is read again by itself, and a view that was not told is not guessed', () => {
    const port = portAt(0);
    const { needle } = compassOf(port);
    // The map's yaw changes without any notification: the needle waits for it (the map tells in the frame that draws the change).
    port.yaw = Math.PI / 2;
    expect(rotation(needle)).toBe(0);
  });

  it('a redraw of the screen reads the map once more (the language may have changed), and is not the way the needle moves', () => {
    const port = portAt(Math.PI / 2);
    const { needle, refresh } = compassOf(port);
    port.yaw = Math.PI;
    refresh();
    expect(rotation(needle)).toBeCloseTo(180, 9);
  });

  it('stops listening when the screen goes', () => {
    const port = portAt(0);
    const { needle, dispose } = compassOf(port);
    dispose();
    expect(port.subscribers.size).toBe(0);
    port.say(1, false);
    expect(rotation(needle)).toBe(0);
  });
});

describe('the style sheet', () => {
  const css = readFileSync('src/ui/play/play.css', 'utf8');
  const block = css.slice(css.indexOf('The compass (src/ui/play/compass.ts)'));

  it('has the compass block', () => {
    expect(block.length).toBeGreaterThan(500);
  });

  it('puts no transition on the needle: the camera\'s easing is the movement', () => {
    const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? '').trim(), body: m[2] ?? '' }));
    for (const rule of rules) {
      if (!/compass-needle|svg\.compass-pic/.test(rule.selector) || !/transition/.test(rule.body)) continue;
      // Where a transition is set on the picture, it lists a colour or opacity only, and never the transform that turns the needle.
      expect(rule.body, rule.selector).not.toMatch(/transition[^;]*(transform|all|rotate)/);
      expect(rule.body, rule.selector).toMatch(/transition: (?:none|(?:fill|opacity) [\d.]+s ease-out)/);
    }
    // The needle's own rule says that there is none.
    expect(block).toMatch(/\.compass-needle \{\s*transition: none;/);
  });

  it('eases a colour only for a player who has not asked for reduced motion, and over more than 0.4 s', () => {
    for (const m of block.matchAll(/transition: (?:fill|opacity) ([\d.]+)s/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(0.4);
    for (const m of block.matchAll(/([^{}]*)\{[^{}]*transition: (?:fill|opacity)/g)) {
      // Each such rule stands inside the no-preference query.
      const before = block.slice(0, block.indexOf(m[0]));
      expect(before.lastIndexOf('@media (prefers-reduced-motion: no-preference)')).toBeGreaterThan(before.lastIndexOf('/* Beside the tracker'));
    }
  });

  it('colours the needle through its one shape only: every fill in the block is on the kite (its calm tone at north is the same shape, not a second colour)', () => {
    expect(block).not.toMatch(/compass-(?:north|south)/);
    const fills = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /(?:^|[\s;])fill:/.test(m[2] ?? ''));
    expect(fills.length).toBeGreaterThan(0);
    for (const m of fills) expect((m[1] ?? '').trim(), 'a rule with a fill').toMatch(/compass-kite$/);
  });

  it('has no colour literal: the colours come from the palette\'s variables', () => {
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(block).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
  });

  it('is at least 44 by 44 CSS pixels', () => {
    expect(block).toMatch(/\.hud-compass \{[^}]*width: 48px;[^}]*height: 48px;/);
  });
});
