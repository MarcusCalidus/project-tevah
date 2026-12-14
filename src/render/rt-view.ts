/**
 * The game in real time (step 25b): the view of the engine in ticks as the map's layers take it, and
 * the keys that say which layer has something to do.
 *
 * The map is fed up to 40 times a second (MapView.setRtView), and in nearly every call only the
 * members' points differ. So each layer is keyed by what it reads of the view: a call in which no
 * layer's key changed does no work in that layer and allocates nothing there (the keys are compared
 * value by value against copies kept in typed arrays). `RtSync.next` says which layers are due and
 * counts each, for the tests and the numbers (`counts`).
 *
 * The adapter: `groundOf(view)` is what the layers read of a view (`GroundView`, art/ground-view.ts),
 * which the engine in ticks' view has in the same shape as the season engine's; a new one is made
 * only when something a layer reads changed, so that the layers' own caches (keyed by the view object)
 * keep finding what they made.
 */

import type { GameMap, RtView } from '../sim/index.ts';
import { beamStacks, logPiles, siteKey, tarHeapSize } from '../art/ark.ts';
import type { FieldLook } from '../art/ground.ts';
import type { GroundView } from '../art/ground-view.ts';
import { timberLevel } from '../art/placement.ts';

export type { GroundView } from '../art/ground-view.ts';

/** What the layers read of a view of the engine in ticks: the ground (all of it but the members). */
export function groundOf(view: RtView): GroundView {
  return {
    season: view.season,
    explored: view.explored,
    regions: view.regions,
    piles: view.piles,
    fields: view.fields,
    timber: view.timber,
    stock: view.stock,
    design: view.design,
    stages: view.stages,
    currentStage: view.currentStage,
  };
}

/** The look of a field for a view: the household's show their own crop, a settlement's follow the year (as `setView` draws them). */
export function fieldLook(season: GroundView['season'], field: GroundView['fields'][number]): FieldLook {
  const seasonal: FieldLook = season === 'sowing' ? 'sown' : season === 'growing' ? 'growing' : season === 'harvest' ? 'ripe' : 'bare';
  return field.household ? (field.sown > 0 ? seasonal : 'bare') : seasonal;
}

const LOOK_CODE: Readonly<Record<FieldLook, number>> = { bare: 1, sown: 2, growing: 3, ripe: 4 };

/** Which layers have something to do for a view. */
export interface RtDue {
  /** The first view: everything is built. */
  first: boolean;
  /** The explored land changed: the land's shape, the mist, the herds, the village people. */
  mist: boolean;
  /** A region's state changed: the washes, the Nephilim. */
  washes: boolean;
  /** A field's look changed: the ground's fields, the crops, the planning view's fields. */
  fields: boolean;
  /** Something the map's objects show changed (land, standing timber, a field, a pile, the ark's outline, the site's piles). */
  cover: boolean;
  /** The design or the stages changed: the ark is grown (it places only the pieces that changed). */
  ark: boolean;
  /** The building ground's layout changed (its key, art/ark.ts `siteKey`): the gear, the places there. */
  site: boolean;
  /** Something changed on the ground at all: a new GroundView. */
  ground: boolean;
}

/** How often each layer was due since the map was mounted. */
export interface RtCounts {
  views: number;
  land: number;
  mist: number;
  washes: number;
  fields: number;
  crops: number;
  cover: number;
  herds: number;
  villagers: number;
  ark: number;
  site: number;
  ground: number;
}

/** The keys of every layer, kept from the last view, and which are due for the next. */
export class RtSync {
  private readonly map: GameMap;
  private readonly hexes: number;
  private explored: Uint8Array;
  private regions: string[] = [];
  private looks: Uint8Array;
  private timber: Uint8Array;
  private pileLogs: Int16Array;
  private pileTar: Int16Array;
  /** Hexes with a pile in the last view, so that a pile gone is seen. */
  private pileHexes: number[] = [];
  private stock = [-1, -1, -1, -1];
  private design: GroundView['design'] | null = null;
  private stages: number[] = [];
  private stage: string | null = '';
  private siteKeyNow = '';
  private groundNow: GroundView | null = null;
  private seen = false;
  readonly due: RtDue = { first: false, mist: false, washes: false, fields: false, cover: false, ark: false, site: false, ground: false };
  readonly counts: RtCounts = { views: 0, land: 0, mist: 0, washes: 0, fields: 0, crops: 0, cover: 0, herds: 0, villagers: 0, ark: 0, site: 0, ground: 0 };

  constructor(map: GameMap) {
    this.map = map;
    this.hexes = map.hexes.length;
    this.explored = new Uint8Array(this.hexes);
    this.looks = new Uint8Array(this.hexes);
    this.timber = new Uint8Array(this.hexes);
    this.pileLogs = new Int16Array(this.hexes);
    this.pileTar = new Int16Array(this.hexes);
  }

  /** The ground as the layers read it now (a new object only when something on it changed). */
  get ground(): GroundView | null {
    return this.groundNow;
  }

  /** The building ground's key for the ground now (art/ark.ts `siteKey`). */
  get siteKey(): string {
    return this.siteKeyNow;
  }

  /** Forgets every key: the next view builds everything (a return, a loaded game). */
  forget(): void {
    this.seen = false;
  }

  /** Compares a view with the last one and says which layers are due (`due`, reused). */
  next(view: RtView): RtDue {
    const d = this.due;
    const first = !this.seen;
    this.seen = true;
    this.counts.views++;
    d.first = first;
    d.mist = this.sameExplored(view) ? first : true;
    d.washes = this.sameRegions(view) ? first : true;
    d.fields = this.sameLooks(view) ? first : true;
    const timber = !this.sameTimber(view);
    const piles = !this.samePiles(view);
    const stock = !this.sameStock(view);
    const ark = !this.sameArk(view);
    d.ark = ark || first;
    // The building ground's layout reads the design, the work, the stocks in steps and the standing
    // woods (art/ark.ts `siteKey`): its key is worked out only when one of them changed.
    let fresh: GroundView | null = null;
    d.site = false;
    if (first || ark || stock || timber || d.mist) {
      fresh = groundOf(view);
      const key = siteKey(this.map, fresh);
      if (key !== this.siteKeyNow || first) {
        this.siteKeyNow = key;
        d.site = true;
      }
    }
    // The ark's outline on the building ground (objects.ts): the design's size until the frame's first timbers lie.
    const outline = !this.sameOutline(view);
    // Progress alone changes nothing the ground's layers draw (the ark is grown from the view itself).
    d.ground = first || d.mist || d.washes || d.fields || timber || piles || stock || d.site || outline;
    if (d.ground) {
      this.groundNow = fresh ?? groundOf(view);
      this.counts.ground++;
    }
    d.cover = first || d.mist || d.fields || timber || piles || d.site || outline;
    if (d.mist) {
      this.counts.land++;
      this.counts.mist++;
      this.counts.herds++;
      this.counts.villagers++;
    }
    if (d.washes) this.counts.washes++;
    if (d.fields) {
      this.counts.fields++;
      this.counts.crops++;
    }
    if (d.cover) this.counts.cover++;
    if (d.ark) this.counts.ark++;
    if (d.site) this.counts.site++;
    return d;
  }

  private sameExplored(view: RtView): boolean {
    let same = true;
    const e = view.explored;
    for (let i = 0; i < this.hexes; i++) {
      const v = (e[i] ?? 0) > 0 ? 1 : 0;
      if (this.explored[i] !== v) {
        this.explored[i] = v;
        same = false;
      }
    }
    return same;
  }

  private sameRegions(view: RtView): boolean {
    let same = this.regions.length === view.regions.length;
    if (!same) this.regions.length = view.regions.length;
    view.regions.forEach((r, i) => {
      if (this.regions[i] !== r.status) {
        this.regions[i] = r.status;
        same = false;
      }
    });
    return same;
  }

  private sameLooks(view: RtView): boolean {
    // Every hex that had a look and has none now changes too: marked, then compared.
    let same = true;
    const seen = this.scratch(view.fields.length);
    view.fields.forEach((f, k) => {
      const code = LOOK_CODE[fieldLook(view.season, f)];
      seen[k] = f.hex;
      if (this.looks[f.hex] !== code) {
        this.looks[f.hex] = code;
        same = false;
      }
    });
    for (let i = 0; i < this.hexes; i++) {
      if (this.looks[i] === 0) continue;
      let found = false;
      for (let k = 0; k < view.fields.length && !found; k++) found = seen[k] === i;
      if (!found) {
        this.looks[i] = 0;
        same = false;
      }
    }
    return same;
  }

  private scratchArray: Int32Array = new Int32Array(64);
  private scratch(n: number): Int32Array {
    if (this.scratchArray.length < n) this.scratchArray = new Int32Array(n * 2);
    return this.scratchArray;
  }

  private sameTimber(view: RtView): boolean {
    let same = true;
    for (const t of view.timber) {
      const h = this.map.hexes[t.hex];
      const level = h ? timberLevel(t.logs / (h.fullTimber || 1)) + 1 : 0;
      if (this.timber[t.hex] !== level) {
        this.timber[t.hex] = level;
        same = false;
      }
    }
    return same;
  }

  /** Piles in the steps the map draws them in (objects.ts: a fifth of a full pile). */
  private samePiles(view: RtView): boolean {
    let same = true;
    for (const p of view.piles) {
      const logs = Math.ceil(p.logs / 5);
      const tar = Math.ceil(p.rawTar / 5);
      if (this.pileLogs[p.hex] !== logs || this.pileTar[p.hex] !== tar) {
        this.pileLogs[p.hex] = logs;
        this.pileTar[p.hex] = tar;
        same = false;
      }
    }
    for (const hex of this.pileHexes) {
      if (view.piles.some((p) => p.hex === hex)) continue;
      if (this.pileLogs[hex] !== 0 || this.pileTar[hex] !== 0) same = false;
      this.pileLogs[hex] = 0;
      this.pileTar[hex] = 0;
    }
    if (!same || this.pileHexes.length !== view.piles.length) this.pileHexes = view.piles.map((p) => p.hex);
    return same;
  }

  /** The stocks in the steps the building ground shows them in (art/ark.ts `siteKey`). */
  private sameStock(view: RtView): boolean {
    const s = view.stock;
    const logs = logPiles(s.logs).length;
    const beams = beamStacks(s.beams);
    const tar = tarHeapSize(s.rawTar);
    const pitch = Math.round(s.pitch * 10) / 10 > 0 ? 1 : 0;
    const k = this.stock;
    if (k[0] === logs && k[1] === beams && k[2] === tar && k[3] === pitch) return true;
    k[0] = logs;
    k[1] = beams;
    k[2] = tar;
    k[3] = pitch;
    return false;
  }

  private sameOutline(view: RtView): boolean {
    const begun = view.stages.some((s) => s.stage === 'frame' && (s.built > 0 || s.finished));
    const length = typeof view.design.hull_length === 'number' && !begun ? view.design.hull_length : -1;
    const width = typeof view.design.hull_width === 'number' ? view.design.hull_width : -1;
    const key = length * 100000 + width;
    if (this.outlineCode === key) return true;
    this.outlineCode = key;
    return false;
  }
  private outlineCode = Number.NaN;

  /** The design, the current stage and each stage's progress. */
  private sameArk(view: RtView): boolean {
    let same = this.stage === view.currentStage;
    this.stage = view.currentStage;
    const d = view.design;
    const last = this.design;
    if (last !== d) {
      if (!last) same = false;
      else for (const key in d) if ((d as Record<string, unknown>)[key] !== (last as Record<string, unknown>)[key]) same = false;
      this.design = d;
    }
    const st = this.stages;
    const n = view.stages.length * 3;
    if (st.length !== n) {
      st.length = n;
      same = false;
    }
    view.stages.forEach((s, i) => {
      const a = s.built;
      const b = s.finished ? 1 : 0;
      const c = s.amount ?? -1;
      if (st[i * 3] !== a || st[i * 3 + 1] !== b || st[i * 3 + 2] !== c) {
        st[i * 3] = a;
        st[i * 3 + 1] = b;
        st[i * 3 + 2] = c;
        same = false;
      }
    });
    return same;
  }
}
