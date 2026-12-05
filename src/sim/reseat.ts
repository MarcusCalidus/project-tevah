import { FORMAT3_FOREST, FORMAT3_TERRAIN_ROWS } from './data/map-format3.ts';
import { colOf, distance, HEX_COUNT, rowOf } from './hex.ts';
import type { TerrainId } from './ids.ts';
import { getMap } from './mapgen.ts';
import { startExplored } from './newgame.ts';

/*
 * Saves, format 3 to 4 (decision 79): the map made room for the ark's footprint. The grid is the
 * same, so every hex index keeps its position, but terrain and region borders changed. `reseat`
 * puts one state of an old campaign on today's map. It works on plain data that has not been
 * checked yet: a field that does not have the expected shape is left as it is, for the checks of
 * validate.ts to refuse.
 */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isHex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < HEX_COUNT;

/** Whether a hex was forest on the map of formats 1 to 3. */
function wasForest(hex: number): boolean {
  return FORMAT3_TERRAIN_ROWS[rowOf(hex)]?.[colOf(hex)] === FORMAT3_FOREST;
}

/**
 * Where a pile on `hex` goes: `hex` itself if it has the pile's terrain, else the nearest hex that
 * has it, an explored one first, ties to the lower index.
 */
function pilePlace(hex: number, terrain: TerrainId, explored: readonly unknown[]): number {
  const map = getMap();
  if (map.hexes[hex]?.terrain === terrain) return hex;
  const candidates = map.hexes.filter((h) => h.terrain === terrain).map((h) => h.index);
  const rank = (i: number) => (explored[i] === 1 ? 0 : 1);
  candidates.sort((a, b) => rank(a) - rank(b) || distance(a, hex) - distance(b, hex) || a - b);
  return candidates[0] ?? hex;
}

/**
 * One state of a format-3 campaign on today's map:
 * - a member on water, on the footprint (other than the `ark` hex) or in a region that is `unsafe`
 *   stands at `home`;
 * - standing timber is kept where a hex was forest and still is, a new forest hex holds its full
 *   timber, every other hex none;
 * - fields follow today's list: a household field keeps its `sown` and `tended` where it was a field
 *   before; the crops of old fields that are gone go, in order of index, to the household fields
 *   that are new; settlement fields start empty;
 * - every hex that was explored stays explored, and the hexes explored at the start of a new game
 *   (round `home` and the footprint) are explored too;
 * - a pile stays on its hex where the terrain still fits (logs on forest, raw tar on a tar pit);
 *   otherwise it goes to the nearest hex that fits, an explored one first, and joins a pile there;
 * - region states, stocks and everything else are kept.
 */
export function reseat(state: unknown): unknown {
  if (!isRec(state)) return state;
  const map = getMap();
  const out: Rec = { ...state };

  if (Array.isArray(state.explored) && state.explored.length === HEX_COUNT) {
    const start = startExplored();
    out.explored = state.explored.map((e: unknown, i: number) => (start.has(i) ? 1 : e));
  }
  const explored: readonly unknown[] = Array.isArray(out.explored) ? out.explored : [];

  if (Array.isArray(state.members)) {
    const regions: readonly unknown[] = Array.isArray(state.regions) ? state.regions : [];
    const unsafe = new Set(regions.filter((r) => isRec(r) && r.status === 'unsafe').map((r) => (r as Rec).id));
    out.members = state.members.map((m: unknown) => {
      if (!isRec(m) || !isHex(m.position)) return m;
      const h = map.hexes[m.position];
      if (!h) return m;
      const away = h.terrain === 'water' || (h.terrain === 'ark' && h.index !== map.ark) || unsafe.has(h.region);
      return away ? { ...m, position: map.home } : m;
    });
  }

  if (Array.isArray(state.timber) && state.timber.length === HEX_COUNT && state.timber.every(isNum)) {
    const timber = state.timber as readonly number[];
    out.timber = map.hexes.map((h) => {
      if (h.terrain !== 'forest') return 0;
      return wasForest(h.index) ? Math.min(timber[h.index] as number, h.fullTimber) : h.fullTimber;
    });
  }

  const fieldLike = (f: unknown): f is { hex: number; sown: number; tended: number } => isRec(f) && isHex(f.hex) && isNum(f.sown) && isNum(f.tended);
  if (Array.isArray(state.fields) && state.fields.every(fieldLike)) {
    const old = state.fields as readonly { hex: number; sown: number; tended: number }[];
    const household = new Set(map.householdFields);
    const kept = new Map(old.filter((f) => household.has(f.hex)).map((f) => [f.hex, f]));
    const oldHexes = new Set(old.map((f) => f.hex));
    const lost = old.filter((f) => !household.has(f.hex) && (f.sown > 0 || f.tended > 0)).sort((a, b) => a.hex - b.hex);
    const gained = map.householdFields.filter((hex) => !oldHexes.has(hex));
    gained.forEach((hex, k) => {
      const f = lost[k];
      if (f) kept.set(hex, f);
    });
    out.fields = map.fields.map((hex) => {
      const f = kept.get(hex);
      return { hex, sown: f?.sown ?? 0, tended: f?.tended ?? 0 };
    });
  }

  const pileLike = (p: unknown): p is { hex: number; logs: number; rawTar: number } => isRec(p) && isHex(p.hex) && isNum(p.logs) && isNum(p.rawTar);
  if (Array.isArray(state.piles) && state.piles.every(pileLike) && state.piles.every((p) => Object.keys(p).length === 3)) {
    const piles: { hex: number; logs: number; rawTar: number }[] = [];
    const add = (hex: number, logs: number, rawTar: number) => {
      const pile = piles.find((p) => p.hex === hex);
      if (pile) {
        pile.logs += logs;
        pile.rawTar += rawTar;
      } else piles.push({ hex, logs, rawTar });
    };
    for (const p of state.piles as readonly { hex: number; logs: number; rawTar: number }[]) {
      const terrain = map.hexes[p.hex]?.terrain;
      if (terrain === 'forest' || terrain === 'tarpit') {
        // Whatever fits stays; the rest moves.
        const fits = terrain === 'forest' ? { logs: p.logs, rawTar: 0 } : { logs: 0, rawTar: p.rawTar };
        add(p.hex, fits.logs, fits.rawTar);
        if (terrain === 'forest' && p.rawTar > 0) add(pilePlace(p.hex, 'tarpit', explored), 0, p.rawTar);
        if (terrain === 'tarpit' && p.logs > 0) add(pilePlace(p.hex, 'forest', explored), p.logs, 0);
        continue;
      }
      if (p.logs > 0) add(pilePlace(p.hex, 'forest', explored), p.logs, 0);
      if (p.rawTar > 0) add(pilePlace(p.hex, 'tarpit', explored), 0, p.rawTar);
    }
    out.piles = piles;
  }
  return out;
}
