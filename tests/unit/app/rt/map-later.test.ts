import { describe, expect, it } from 'vitest';
import { laterMapPort } from '../../../../src/app/rt/map-later.ts';
import type { RtMapAdapterPort } from '../../../../src/app/rt/map-port.ts';

/** A map's port that records every call, with a yaw of its own. */
function recordingPort(calls: string[], yaw = 1): RtMapAdapterPort<unknown> {
  return {
    setView: () => undefined,
    canPick: true,
    pickPoint: () => Promise.resolve(null),
    cancelPick: () => undefined,
    moveTo: () => void calls.push('move'),
    showMember: () => void calls.push('show'),
    turnNorth: () => undefined,
    yaw,
    facingNorth: false,
    mount: () => void calls.push('mount'),
    markMember: (m) => void calls.push(`member ${m}`),
    markZone: (z) => void calls.push(`zone ${z === null ? 'null' : z.role}`),
    markAim: (p) => void calls.push(`aim ${p === null ? 'null' : `${p.x},${p.y}`}`),
    holdTurn: (held) => void calls.push(`hold ${held}`),
    onCameraChanged: () => {
      calls.push('camera listener');
      return () => void calls.push('camera stop');
    },
    onMemberTapped: () => {
      calls.push('tap listener');
      return () => undefined;
    },
    coveredBy: () => {
      calls.push('covered');
      return () => undefined;
    },
    frameArk: () => {
      calls.push('frame');
      return Promise.resolve(true);
    },
    dispose: () => void calls.push('dispose'),
  };
}

/** A port made later, whose steps are run by the test (`run`), with a count of the maps made. */
function setup() {
  const calls: string[] = [];
  const steps: (() => void)[] = [];
  let made = 0;
  const placed: unknown[] = [];
  const port = laterMapPort<unknown>({
    make: () => {
      made += 1;
      return recordingPort(calls);
    },
    place: (stage) => void placed.push(stage),
    yaw: 0,
    facingNorth: true,
    later: (fn) => void steps.push(fn),
  });
  const run = (): void => {
    for (const fn of steps.splice(0)) fn();
  };
  return { port, calls, run, made: () => made, placed };
}

const stage = { append: () => undefined };

describe('the map made only when the play screen is first seen (step 32c)', () => {
  it('nothing is made while no play screen is seen, nor for one built and hidden in the same step (the title over a stored game)', () => {
    const { port, run, made, placed } = setup();
    port.mount(stage);
    expect(placed).toEqual([stage]);
    port.markMember('noah');
    port.holdTurn(true);
    run();
    expect(made()).toBe(0);
    port.visible(true);
    port.visible(false);
    run();
    expect(made()).toBe(0);
    expect(port.made()).toBe(false);
    expect(port.yaw).toBe(0);
    expect(port.facingNorth).toBe(true);
  });

  it('a screen seen makes the map in the step after, once, and hands it everything the screen told it', () => {
    const { port, calls, run, made } = setup();
    port.mount(stage);
    const heard: { yaw: number; north: boolean }[] = [];
    port.onCameraChanged((info) => heard.push(info));
    const gone = port.onMemberTapped(() => undefined);
    gone();
    port.coveredBy(() => false);
    port.markMember('shem');
    port.markZone(null);
    port.markAim({ x: 1, y: 2 });
    port.holdTurn(false);
    port.visible(true);
    expect(made()).toBe(0);
    run();
    expect(made()).toBe(1);
    expect(calls).toEqual(['mount', 'hold false', 'member shem', 'zone null', 'aim 1,2', 'camera listener', 'covered']);
    // The compass hears the view the map starts with.
    expect(heard).toEqual([{ yaw: 1, north: false }]);
    expect(port.yaw).toBe(1);
    // From now on every call goes to the map's port; it is never made again.
    port.visible(false);
    port.visible(true);
    run();
    port.markMember(null);
    expect(made()).toBe(1);
    expect(calls.at(-1)).toBe('member null');
  });

  it('a framing of the ark asked before the map is made waits for it; a newer one or the screen letting go ends it', async () => {
    const { port, calls, run } = setup();
    const room = () => null;
    const first = port.frameArk(room);
    const second = port.frameArk(room);
    expect(await first).toBe(false);
    expect(calls).toEqual([]);
    port.visible(true);
    run();
    expect(await second).toBe(true);
    expect(calls).toContain('frame');

    const other = setup();
    const waiting = other.port.frameArk(room);
    other.port.dispose();
    expect(await waiting).toBe(false);
    other.port.visible(true);
    other.run();
    expect(other.calls).not.toContain('frame');
  });

  it('a picking, a move or a turn asked for makes the map at once, as they come only from a screen that is seen', () => {
    const { port, made } = setup();
    port.moveTo({ x: 0, y: 0 });
    expect(made()).toBe(1);
  });
});

describe('whether the map shows whole (step 33)', () => {
  /** A port whose map's marks are a flag of the test's. */
  function withMarks() {
    const marks = { whole: false };
    const steps: (() => void)[] = [];
    const port = laterMapPort<unknown>({
      make: () => recordingPort([]),
      place: () => undefined,
      yaw: 0,
      facingNorth: true,
      whole: () => marks.whole,
      later: (fn) => void steps.push(fn),
    });
    return { port, marks, run: () => steps.splice(0).forEach((fn) => fn()) };
  }

  it('is false until the map is made, even where the marks would already say so, and then answers what the page reads of the marks', () => {
    const { port, marks, run } = withMarks();
    marks.whole = true;
    expect(port.whole()).toBe(false);
    port.visible(true);
    expect(port.whole()).toBe(false);
    run();
    expect(port.made()).toBe(true);
    expect(port.whole()).toBe(true);
    marks.whole = false;
    expect(port.whole()).toBe(false);
  });

  it('counts a map that was made as whole where the page gives no way to say otherwise', () => {
    const { port, run } = setup();
    expect(port.whole()).toBe(false);
    port.visible(true);
    run();
    expect(port.whole()).toBe(true);
  });
});
