import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { fetchesLogs, loadMove, LOAD_MOVES, sledgesLearned, timberShown, walkMoveOf } from '../../../src/art/rt-family.ts';
import { LOG_LENGTH, LOG_LIFT, LOG_RADIUS, PULL_SIDE, SLEDGE, sledgeGeometry, sledgeLogHeight, TOW } from '../../../src/art/rt-timber.ts';
import { onScreen, PEOPLE_TILTS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { MEMBERS } from '../../../src/sim/index.ts';
import type { RtView, RtViewMember } from '../../../src/sim/index.ts';

/**
 * Step 25c (decision 130): what of timber moved by hand a member shows, read from the view alone, and
 * the shapes of the rope's reach and the sledge against CONTRIBUTING section 3.
 */

type Who = Pick<RtViewMember, 'doing' | 'load' | 'role'>;
const skills = (...learned: string[]): Pick<RtView, 'skills'> => ({ skills: ['log_sledges', 'tar_boiling', 'carpentry'].map((skill) => ({ skill, learned: learned.includes(skill) })) as unknown as RtView['skills'] });
const none = skills();
const sledges = skills('log_sledges');
const both = skills('log_sledges', 'tar_boiling');
const logs = { cargo: 'logs', amount: 45 } as const;

describe('timber moved by hand, from the view (art/rt-family.ts)', () => {
  it('pulls a load of logs (drag) and carries the crop and raw tar as before (carry)', () => {
    expect(LOAD_MOVES).toEqual({ food: 'carry', raw_tar: 'carry', logs: 'drag' });
    expect(loadMove(null)).toBe('walk');
    expect(loadMove({ cargo: 'logs', amount: 30 })).toBe('drag');
    expect(loadMove({ cargo: 'food', amount: 30 })).toBe('carry');
    expect(loadMove({ cargo: 'raw_tar', amount: 30 })).toBe('carry');
  });

  it('shows no prop for a member without a load, with the crop or with raw tar', () => {
    for (const view of [none, sledges, both]) {
      for (const load of [null, { cargo: 'food', amount: 30 }, { cargo: 'raw_tar', amount: 45 }] as const) {
        for (const doing of ['carry', 'walk_home', 'idle', 'walk_to_work'] as const) {
          for (const role of [null, 'hauler', 'farmer', 'feller'] as const) expect(timberShown({ doing, load, role }, view), `${doing} ${role} ${load?.cargo}`).toEqual({ prop: null, laden: false });
        }
      }
    }
  });

  it('shows a load of logs as one log, or with log sledges learned as the laden sledge', () => {
    for (const role of ['hauler', 'feller', null] as const) {
      expect(timberShown({ doing: 'carry', load: logs, role }, none)).toEqual({ prop: 'log', laden: true });
      expect(timberShown({ doing: 'carry', load: logs, role }, sledges)).toEqual({ prop: 'sledge', laden: true });
      expect(walkMoveOf({ doing: 'carry', load: logs, role }, none)).toBe('drag');
    }
    expect(sledgesLearned(none)).toBe(false);
    expect(sledgesLearned(sledges)).toBe(true);
  });

  it('pulls the empty sledge out where the view tells that logs are fetched, and walks plainly without sledges', () => {
    const out = (role: Who['role']): Who => ({ doing: 'walk_to_pile', load: null, role });
    expect(fetchesLogs(out('feller'), none)).toBe(true);
    expect(fetchesLogs(out('hauler'), none)).toBe(true);
    // Once tar boiling is learned raw tar can lie where either goes (a feller can be sent for a load laid
    // down on a forest hex): the view does not tell which is fetched, and both walk out plainly.
    expect(fetchesLogs(out('hauler'), both)).toBe(false);
    expect(fetchesLogs(out('feller'), both)).toBe(false);
    expect(timberShown(out('feller'), both)).toEqual({ prop: null, laden: false });
    expect(walkMoveOf(out('feller'), both)).toBe('walk');
    expect(timberShown(out('feller'), sledges)).toEqual({ prop: 'sledge', laden: false });
    for (const role of ['farmer', 'storekeeper', 'tar_gatherer', null] as const) expect(fetchesLogs(out(role), none), String(role)).toBe(false);
    expect(timberShown(out('hauler'), sledges)).toEqual({ prop: 'sledge', laden: false });
    expect(walkMoveOf(out('hauler'), sledges)).toBe('drag');
    expect(timberShown(out('hauler'), none)).toEqual({ prop: null, laden: false });
    expect(walkMoveOf(out('hauler'), none)).toBe('walk');
    expect(timberShown(out('hauler'), both)).toEqual({ prop: null, laden: false });
    expect(timberShown({ doing: 'walk_to_work', load: null, role: 'feller' }, sledges)).toEqual({ prop: null, laden: false });
  });
});

/** The head's height of each of the eight (the head joint and the middle of the head above it), metres. */
function headHeights(): number[] {
  return MEMBERS.map((m) => {
    const json = JSON.parse(figureJson(m)) as { nodes: { name?: string; translation?: number[]; children?: number[] }[] };
    // Up the chain from the root to the head joint.
    const parent = new Map<number, number>();
    json.nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
    const head = json.nodes.findIndex((n) => n.name === 'head');
    let y = 0;
    for (let i: number | undefined = head; i !== undefined; i = parent.get(i)) y += json.nodes[i]?.translation?.[1] ?? 0;
    return y + 0.11;
  });
}

/** The JSON chunk of a figure's file (the joints' rest places). */
function figureJson(member: string): string {
  const glb = readFileSync(`assets/models/figure_${member}.glb`);
  const len = glb.readUInt32LE(12);
  return glb.subarray(20, 20 + len).toString('utf8');
}

describe('the rope\'s reach keeps every round end clear of the head (CONTRIBUTING section 3)', () => {
  // The round ends a walker may see behind its own head: the dragged log's front end, and the front ends of the logs on a sledge.
  const ends: { back: number; up: number }[] = [{ back: TOW, up: LOG_RADIUS + LOG_LIFT }, ...SLEDGE.logs.map(([, z], i) => ({ back: TOW + z, up: sledgeLogHeight(i) }))];
  const heads = headHeights();

  it('reads the heads from the figures', () => {
    expect(heads.length).toBe(8);
    for (const h of heads) {
      expect(h).toBeGreaterThan(1.4);
      expect(h).toBeLessThan(1.8);
    }
  });

  it(`seen from every side at every tilt people are drawn at, no round end lies within a head and a half of the head of the one who pulls (TOW ${TOW} m)`, () => {
    let checked = 0;
    let least = Infinity;
    for (const head of heads) {
      for (const tilt of PEOPLE_TILTS) {
        for (let yaw = 0; yaw < 360; yaw += 5) {
          const a = (yaw * Math.PI) / 180;
          // The walker at the origin facing the camera's yaw turned by `a`: the thing pulled lies behind, the camera looks north.
          const h = onScreen(0, head, 0, tilt);
          for (const e of ends) {
            // Behind the walker, PULL_SIDE to its right (the walker faces (sin a, cos a); its right is (-cos a, sin a)).
            const b = onScreen(-Math.sin(a) * e.back - Math.cos(a) * PULL_SIDE, e.up, -Math.cos(a) * e.back + Math.sin(a) * PULL_SIDE, tilt);
            if (b.depth <= h.depth + 0.05) continue;
            const gap = Math.hypot(h.u - b.u, h.v - b.v) - LOG_RADIUS;
            least = Math.min(least, gap);
            checked++;
            expect(gap, `head ${head.toFixed(2)} m, tilt ${((tilt * 180) / Math.PI).toFixed(0)}°, turned ${yaw}°`).toBeGreaterThanOrEqual(ROUND_CLEAR + 0.05);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // A little less reach would not hold (TOW is about the least that does).
    expect(least).toBeLessThan(ROUND_CLEAR + 0.4);
  });
});

describe('the sledge (art/rt-timber.ts)', () => {
  const g = sledgeGeometry();
  const pos = g.getAttribute('position');
  const v = new Vector3();
  const box = new Box3().setFromBufferAttribute(pos as never);

  it('is a long sledge on two runners, the bridle\'s point at its front', () => {
    expect(box.min.z).toBeGreaterThan(-0.05);
    expect(box.max.z).toBeCloseTo(SLEDGE.end, 1);
    expect(box.max.x - box.min.x).toBeLessThan(2 * (SLEDGE.half + SLEDGE.runnerWidth));
    expect(box.min.y).toBeGreaterThan(-0.01);
  });

  it('has no cross-piece past the runners: nothing lies outside them across, but the bridle ahead of their tips', () => {
    const outer = SLEDGE.half + SLEDGE.runnerWidth / 2 + 1e-6;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.z < SLEDGE.tip - 0.01) continue;
      expect(Math.abs(v.x), `vertex ${i} at z ${v.z.toFixed(2)}`).toBeLessThanOrEqual(outer + 0.02);
    }
  });

  it('hides its cross-pieces: below the runners\' top (from the side), under the deck (from above), well inside its ends (from in front and behind at every tilt)', () => {
    const top = SLEDGE.runnerDepth;
    for (const z of SLEDGE.cross) {
      expect(z).toBeGreaterThan(SLEDGE.deckFrom + 0.3);
      expect(z).toBeLessThan(SLEDGE.end - 0.6);
    }
    // Uneven places: not mirrored about the middle of the deck.
    const mid = (SLEDGE.deckFrom + SLEDGE.end) / 2;
    expect(Math.abs(SLEDGE.cross[0] - mid - (mid - SLEDGE.cross[1]))).toBeGreaterThan(0.2);
    // The deck's poles lie side by side with no gap, from the outer face of one runner to that of the other (sledgeGeometry's spacing).
    const span = SLEDGE.half + SLEDGE.runnerWidth / 2 - SLEDGE.poleRadius;
    expect((2 * span) / (SLEDGE.poles - 1)).toBeLessThanOrEqual(2 * SLEDGE.poleRadius);
    // From in front or behind, a sight line that passes under the deck's edge reaches the ground before a cross-piece.
    for (const tilt of PEOPLE_TILTS) {
      const reach = top / Math.tan(tilt);
      expect(SLEDGE.cross[0] - SLEDGE.deckFrom).toBeGreaterThan(reach);
      expect(SLEDGE.end - SLEDGE.cross[1]).toBeGreaterThan(reach);
    }
  });

  it('carries its logs lengthwise, their length the piles\' log', () => {
    expect(SLEDGE.logs.length).toBeGreaterThanOrEqual(2);
    expect(SLEDGE.logs.length).toBeLessThanOrEqual(3);
    expect(LOG_LENGTH).toBe(4);
    // Every log rests on the deck or in the groove of two, never higher than a log above them.
    for (let i = 0; i < SLEDGE.logs.length; i++) expect(sledgeLogHeight(i)).toBeLessThan(SLEDGE.runnerDepth + 2 * SLEDGE.poleRadius + 4 * LOG_RADIUS);
  });
});

