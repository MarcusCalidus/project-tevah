import { DESIGN_PARAMETERS, MEMBERS, getMap, neighbours, rt } from '../../src/sim/index.ts';
import type {
  Failure,
  FailureId,
  MemberId,
  PrepareTopic,
  RegionId,
  RtAction,
  RtEvent,
  RtOrder,
  RtOrderCheck,
  RtPoint,
  RtRoleId,
  RtView,
  RtViewMember,
  RtWorship,
  SectionId,
  SkillId,
  TaskId,
  ToolSet,
} from '../../src/sim/index.ts';
import { LINE_SHARE, ROLE_TASKS, RULES, SKILL_PRACTICE, seasonWork } from './rt-rules.ts';

/*
 * The reference policy of the engine in ticks: a careful player (docs/rtwp-rules.md section 19: "the design as
 * commanded, the routine arranged, roles by need, every alert answered").
 *
 * IT IS THE PLAYER. It sees what the player sees and acts as the player acts, by construction:
 * - its one input is `PolicyInput`: the view (`RtView`, which holds no hidden value: no unity number, no violence
 *   level, no time at which a region changes), the events the ticks told since it was last asked, why it is asked now,
 *   and `checkOrder`, which the session binds to the state as the controller does for the interface. There is no state
 *   in it and no way to reach one;
 * - its one output is a list of actions, which the session carries out through `rtEngine.act`;
 * - this module imports nothing that holds or advances a state (no `rtEngine`, no `RtState`): a unit test reads its
 *   imports and fails on any of the lint rule's holders;
 * - the fixed map (`getMap`) is read only where the player sees it: the terrain, the region, the fertility and the
 *   timber of explored land, and for unexplored land its place and nothing else.
 *
 * It decides at a season's start and when the session asks because something happened (an event, a member who
 * became idle, an errand that ended), never on every tick. Every rule below says why; where it needs a number, the
 * number is a rule value (`rt-rules.ts`) or something it has measured, and the comment says which.
 */

/** Why the policy is asked now. `failure`: the campaign failed and is back at a restore point (rules section 13). */
export type Trigger = 'start' | 'season' | 'event' | 'idle' | 'errand_done' | 'failure';

export interface PolicyInput {
  /** What the player sees (frozen by the engine). */
  readonly view: RtView;
  /** The events told since the policy was last asked, in order. */
  readonly events: readonly RtEvent[];
  readonly triggers: readonly Trigger[];
  /** Whether a direct order can be given, as the interface asks it before it sends one. */
  readonly checkOrder: (member: MemberId, order: RtOrder) => RtOrderCheck;
  /**
   * The failure the panel shows, with its reason, when the campaign has just returned to a restore point (rules
   * section 13: "Not yet as commanded"); null otherwise. The view is already the state returned to.
   */
  readonly failure: Failure | null;
}

/** A policy: from what the player sees to what the player does. It may remember what it saw, as a player does. */
export type Policy = (input: PolicyInput) => readonly RtAction[];

export interface PolicyDef {
  readonly name: string;
  readonly description: string;
  /**
   * A careless policy: the failure it is built to reach (rules section 19). Its first failure of that kind is its own;
   * every other failure, and every failure of the careful player, is unexpected (the session records which).
   */
  readonly expects?: FailureId;
  /** A new player with an empty memory, for one campaign. */
  make(): Policy;
}

const SEASON_TICKS = rt.SEASON_TICKS;
const SEASONS_PER_YEAR = 4;

/**
 * The one rule a careless policy changes (rules section 19: "a design that cuts corners, an alert ignored, no worship
 * evening, too few farmers"), until its failure; from the restore point on it plays as the careful player.
 */
export type Careless = 'design' | 'threat' | 'worship' | 'farmers';

/** What a player remembers between decisions. */
interface Memory {
  /** The tick of the last warning that arrived (a `warn_response` was told); −Infinity before the first. */
  lastWarnArrival: number;
  /** The fields of the farming year and their farmers, decided at its sowing; the year they were decided for. */
  fields: readonly FieldPlan[];
  farmersYear: number;
  /** What the crop of each year measured came to, as a share of what the plan counted on (`cropShare`); the last year measured. */
  shares: number[];
  shareYear: number;
  /**
   * What the player changed after a failure (rules section 13: the same choices lead to the same failure): after
   * `food_out`, the crop planned with a quarter more margin for each; after `member_in_danger`, no zone and no errand in
   * that region for the rest of the campaign; after `unity_lost`, a talk taken as soon as it is offered and a warning
   * only every second year.
   */
  foodFailures: number;
  avoid: RegionId[];
  unityFailures: number;
  /** The careless policy's one changed rule while it holds; null for the careful player. */
  careless: Careless | null;
}

/** A player's memory at the start of a campaign. */
export function newMemory(careless: Careless | null = null): Memory {
  return { lastWarnArrival: -Infinity, fields: [], farmersYear: -1, shares: [], shareYear: -1, foodFailures: 0, avoid: [], unityFailures: 0, careless };
}

/** The roles in a fixed order: the order in which slots are filled and actions sent. */
const ROLE_ORDER: readonly RtRoleId[] = ['farmer', 'joiner', 'hewer', 'hauler', 'feller', 'pitch_worker', 'tar_gatherer', 'storekeeper'];

/** The member who runs the errands: Noah, as the season engine's careful player sends him. */
const ERRAND_RUNNER: MemberId = 'noah';
/** The roles that work in a zone away from home and the building ground. */
const ZONE_ROLES: readonly RtRoleId[] = ['farmer', 'feller', 'tar_gatherer'];

/** The practice group of a role's first task (for choosing who takes a role). */
const ROLE_GROUP: Readonly<Record<RtRoleId, string>> = {
  feller: 'fell',
  hauler: 'haul',
  hewer: 'hew',
  joiner: 'join',
  tar_gatherer: 'tar',
  pitch_worker: 'tar',
  farmer: 'farm',
  storekeeper: 'store',
};

/** What the player can work out from the view about places and ways. */
class Sight {
  readonly view: RtView;
  readonly map = getMap();
  readonly net;
  private readonly status: ReadonlyMap<string, string>;
  private readonly avoid: readonly RegionId[];

  /** `avoid`: regions the player keeps out of after a member was in danger there (`Memory.avoid`). */
  constructor(view: RtView, avoid: readonly RegionId[] = []) {
    this.view = view;
    this.net = rt.buildNetwork(view.explored, view.regions);
    this.status = new Map(view.regions.map((r) => [r.id, r.status]));
    this.avoid = avoid;
  }

  explored(hex: number): boolean {
    return this.view.explored[hex] === 1;
  }

  /** An explored hex whose region is `safe` (the player sees the region of land that is explored) and not one the player keeps out of. */
  safe(hex: number): boolean {
    const h = this.map.hexes[hex];
    return h !== undefined && this.explored(hex) && this.status.get(h.region) === 'safe' && !this.avoid.includes(h.region);
  }

  /** The ticks of the way from `a` to `b` in the household's network, or null where none leads. */
  ticks(a: number, b: number): number | null {
    const way = rt.wayBetween(this.net, a, b);
    return way ? rt.wayTicks(way) : null;
  }

  /** The ticks of a load's round trip from the building ground to `hex` and back loaded (rules section 3). */
  roundTrip(hex: number): number | null {
    const way = rt.wayBetween(this.net, this.map.ark, hex);
    return way ? rt.wayTicks(way) + rt.wayTicks(way, RULES.LOADED_PACE) : null;
  }

  learned(skill: SkillId): boolean {
    return this.view.skills.some((s) => s.skill === skill && s.learned);
  }

  /**
   * The logs standing on an explored forest hex; 0 for land not yet explored. The view lists every forest hex with its
   * timber, explored or not, which the player does not see on the map: the careful player does not read it there.
   */
  timber(hex: number): number {
    if (!this.explored(hex)) return 0;
    return this.view.timber.find((t) => t.hex === hex)?.logs ?? 0;
  }

  within(hex: number, point: RtPoint, reach: number): boolean {
    const c = rt.centreOf(hex);
    const dx = c.x - point.x;
    const dy = c.y - point.y;
    return dx * dx + dy * dy <= reach * reach;
  }
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/* ------------------------------------------------------------------------------------------------------------------
 * Food (tier 1 section 9, rules section 8)
 * ------------------------------------------------------------------------------------------------------------------ */

function spoilage(sight: Sight): { readonly larder: number; readonly stores: number } {
  const kept = sight.learned('store_keeping');
  return { larder: kept ? RULES.LARDER_SPOILAGE_KEPT : RULES.LARDER_SPOILAGE, stores: kept ? RULES.STORES_SPOILAGE_KEPT : RULES.STORES_SPOILAGE };
}

/**
 * Decision 203 (step 22g): the food a storekeeper, or a farmer who stores, has taken from the larder and carries to the
 * ark, as the player sees it on the map: a load of food in the hands of a storekeeper, or of a member who is at the
 * ark with it, lays it in there or is on the stretch to it (the crop is carried from the fields home, never to the ark).
 * It is the household's food: it goes into the stores, or back into the larder when its carrier is called home or
 * given another role. The game's own forecast counts it as still in the larder (src/sim/rt/food.ts), and so does the
 * careful player (`larderSeen`). Left out, the larder looked a load or two short while the stores were filled: on seed
 * 2 the comfort after Lamech's death was refused at tick 82200 with 69 food in the larder and 19.5 in a storekeeper's
 * hands, where the larder had held 85 and the comfort was taken before the storekeeper walked.
 */
function foodForTheStores(sight: Sight): number {
  // Before food may go into the ark, nobody carries any there (a crop carried home past the ark is not for the stores).
  if (!storingAllowed(sight)) return 0;
  const ark = sight.map.ark;
  const forTheStores = (m: RtViewMember) => m.role === 'storekeeper' || m.doing === 'store' || m.place === ark || m.heading?.to === ark;
  return sum(sight.view.members.map((m) => (m.load?.cargo === 'food' && forTheStores(m) ? m.load.amount : 0)));
}

/** The larder as the careful player counts it: what it holds and the food on its way from it to the stores (`foodForTheStores`). */
function larderSeen(sight: Sight): number {
  return sight.view.stock.larder + foodForTheStores(sight);
}

/**
 * Larder and stores after `seasons` season ends of eating and spoiling, as the player can work it out from the rules; from
 * the larder as the player counts it (`larderSeen`), or as given. With `part`, the larder or the stores alone.
 */
function foodAfter(sight: Sight, seasons: number, from: number = larderSeen(sight), part: 'both' | 'larder' | 'stores' = 'both'): number {
  const rate = spoilage(sight);
  let larder = from;
  let stores = sight.view.stock.stores;
  for (let k = 0; k < seasons; k++) {
    const fromLarder = Math.min(RULES.FOOD_PER_SEASON, larder);
    larder -= fromLarder;
    stores = Math.max(0, stores - (RULES.FOOD_PER_SEASON - fromLarder));
    larder *= 1 - rate.larder;
    stores *= 1 - rate.stores;
  }
  return part === 'larder' ? larder : part === 'stores' ? stores : larder + stores;
}

/** Whether larder and stores feed the household at the next `seasons` season ends, without anything carried in meanwhile. */
function lasts(sight: Sight, seasons: number, from: number): boolean {
  const rate = spoilage(sight);
  let larder = from;
  let stores = sight.view.stock.stores;
  for (let k = 0; k < seasons; k++) {
    if (larder + stores < RULES.FOOD_PER_SEASON) return false;
    const fromLarder = Math.min(RULES.FOOD_PER_SEASON, larder);
    larder = (larder - fromLarder) * (1 - rate.larder);
    stores = (stores - (RULES.FOOD_PER_SEASON - fromLarder)) * (1 - rate.stores);
  }
  return true;
}

/** The food the larder must hold when a crop is in so that the household eats at the next `meals` season ends, the larder spoiling after each. */
function needFor(sight: Sight, meals: number): number {
  const keep = 1 - spoilage(sight).larder;
  let total = 0;
  for (let k = 0; k < meals; k++) total += keep ** k;
  return (RULES.FOOD_PER_SEASON * total) / keep ** Math.max(0, meals - 1);
}

/** Whether a coming home is due at the start of the `fallow` of the farming year that holds season index `season` (rules section 7). */
function homeInFallow(sight: Sight, season: number): boolean {
  const r = sight.view.routine;
  const fallow = season - (season % SEASONS_PER_YEAR) + 3;
  return (r.arranged || r.rest) && r.dueSeason === fallow;
}

/**
 * Season ends, this one included, before the next crop is in the larder. Measured, not ruled: the crop is reaped in
 * `harvest` and lies bundled at the fields; farmers carry a load home only when a field holds a full one, and the rest
 * when nothing is left to reap, so most of it reaches the larder in `fallow`, after the harvest's meal: from `sowing`
 * three meals (sowing, growing, harvest), from `fallow` none. In a year whose `fallow` begins with a coming home, the
 * evening and the rest fill half that season (rules section 7: 12 and 17 seconds of its 60), and the crop is carried in
 * after it: one meal more (measured: seed 2, tick 14399, `food_out` with 25 food bundled at a field).
 */
function seasonsToCrop(sight: Sight, season: number = Math.floor(sight.view.tick / SEASON_TICKS)): number {
  const left = [3, 2, 1, 0][season % SEASONS_PER_YEAR] as number;
  if (!homeInFallow(sight, season)) return left;
  const r = sight.view.routine;
  const over = r.stay === 'rest' || (r.stay === 'none' && season % SEASONS_PER_YEAR === 3 && sight.view.tick >= r.dueSeason * SEASON_TICKS);
  return over ? left : left + 1;
}

/** The food the household needs from one crop to the next: four meals, five when the next year's `fallow` begins with a coming home. */
function yearNeed(sight: Sight): number {
  const season = Math.floor(sight.view.tick / SEASON_TICKS);
  const nextYear = season - (season % SEASONS_PER_YEAR) + SEASONS_PER_YEAR;
  return needFor(sight, SEASONS_PER_YEAR + (homeInFallow(sight, nextYear) || coming(sight, nextYear) ? 1 : 0));
}

/** Whether the calendar puts a coming home into the `fallow` of the year that begins at season index `season` (every third year: the routine's next date plus whole spans of three years). */
function coming(sight: Sight, season: number): boolean {
  const r = sight.view.routine;
  if (!(r.arranged || r.rest)) return false;
  const fallow = season + 3;
  return fallow >= r.dueSeason && (fallow - r.dueSeason) % (3 * SEASONS_PER_YEAR) === 0;
}

/** The household's fields that the player sees. */
function householdFields(sight: Sight) {
  return sight.view.fields.filter((f) => f.household && sight.explored(f.hex));
}

/**
 * What one farmer sows on a field in a `sowing` season, worked out from the rules: a season's work at `farm`
 * (BASE_WORK × RT_WORK_FACTOR.farm: `seasonWork`) × FARM_FACTOR for a whole season at work. A farmer who is a
 * farmer in `fallow` is at the field when `sowing` begins (rules section 5: never a
 * walk that could not be back when sowing begins), and so sows the whole season. Only when the family is at home as
 * `sowing` begins (the coming home fills that `fallow`: rules section 7) does the walk from home come off; in the first
 * year the first evening (EVENING_TICKS) as well. Tending is the same work, so a farmer alone on a field tends what it
 * sowed, the whole of `growing`, and is at the field when `harvest` begins. Measured on the bench (tools/out/rt-bench.md:
 * one farmer on a field brings home what tier 1 gives in a plain year).
 */
function sowRate(sight: Sight, hex: number, firstYear: boolean, fromHome: boolean): number {
  const full = seasonWork('farm') * RULES.FARM_FACTOR;
  if (!firstYear && !fromHome) return full;
  const walk = sight.ticks(sight.map.home, hex) ?? SEASON_TICKS;
  const left = Math.max(0, SEASON_TICKS - walk - (firstYear && sight.view.year === 1 ? RULES.EVENING_TICKS : 0));
  return (full * left) / SEASON_TICKS;
}

/**
 * The points whose zone takes in one household field and no other (a zone takes in every field within
 * FIELD_ZONE_REACH_MM of its point), sought among the hex centres: one per field that has one. One field to a zone,
 * because the farmers of a zone all go to its nearest field that still needs the season's work, so the field farther
 * off gets its work last and can run on into the next season (measured with 300-tick seasons and walks by the ways:
 * seed 4, ticks 10075 to 10225, eight farmers of one zone tended one field, walked 150 ticks to the other and arrived
 * in `harvest`). Since decision 193 the walk between two fields of a zone is straight and short, but the order of the
 * work is the same, and one field to a zone lets the plan give each field its own farmers.
 */
function fieldPoints(sight: Sight): Map<number, RtPoint> {
  const all = householdFields(sight).map((f) => f.hex);
  const out = new Map<number, RtPoint>();
  for (let hex = 0; hex < sight.map.hexes.length; hex++) {
    const point = rt.centreOf(hex);
    const fields = all.filter((h) => sight.within(h, point, RULES.FIELD_ZONE_REACH_MM));
    if (fields.length === 1 && !out.has(fields[0] as number)) out.set(fields[0] as number, point);
  }
  return out;
}

/** Whether food can go into the ark now: the storekeeper's role can be given (rules section 4). */
function storingAllowed(sight: Sight): boolean {
  const compartments = sight.view.stages.find((s) => s.stage === 'compartments');
  return sight.learned('food_drying') && compartments !== undefined && compartments.finished && sight.view.lockedSections.includes('compartments');
}

/** A field of the farming year: its zone's point and how many farmers work it. */
interface FieldPlan {
  readonly hex: number;
  readonly point: RtPoint;
  readonly farmers: number;
  /** The crop the plan counts on from this field. */
  readonly crop: number;
}

/**
 * The share of the crop the plan counts on that the careful player expects to reap: measured, the lowest of the last
 * three years (`measureCrop`); 1 before the first measure. The plan's own numbers leave out the time lost to walks
 * across the turn of a season (rules section 5: a member decides its next step when it arrives, so a farmer who set
 * off from the field in a season's last ticks walks on into the next; measured, seed 1, ticks 2999 to 3180, a farmer
 * walked home and back at the start of `harvest`) and the coming home that cuts a harvest short (rules section 7).
 */
function cropShare(memory: Memory): number {
  return memory.shares.length === 0 ? 1 : Math.max(0.1, Math.min(1, ...memory.shares.slice(-3)));
}

/**
 * The farming year, decided before it: at the start, and then at the start of each `fallow` for the year after it, so
 * that every farmer is at its field when `sowing` begins (rules section 5). One farmer to a field: alone on a field a
 * farmer sows the whole of `sowing` and tends the whole of `growing` (SOWN_MAX is not reached by a season's work at
 * `farm`), so nobody leaves the field before the season turns and walks on into the next (measured on the bench of step
 * 22: two farmers on one field sowed it full before the season ended and walked off; on the bench of 2026-12-08, after
 * the farmer's rules of U53, two tend it full and bring home what tier 1 gives, one brings home half as much again).
 * The fields are taken by the crop one farmer gets from them (its fertility, and in a year that starts from
 * home its walk), each with a zone of its own (`fieldPoints`), until the crop covers the year: the food until the
 * next crop (four meals, `needFor`) with the season engine's careful margin (REFERENCE_FOOD_MARGIN), less what will
 * still be in the larder and the stores when it is in, the crop counted at the share the careful player measured
 * (`cropShare`); while food can go into the ark, also the stores still missing and what they lose in a year. Only when
 * every field has its farmer does a field get a second one. A field whose crop still lies bundled keeps its farmer, who
 * carries it in. At least one farmer.
 */
function planFarming(sight: Sight, memory: Memory, firstYear: boolean): readonly FieldPlan[] {
  const v = sight.view;
  const season = Math.floor(v.tick / SEASON_TICKS);
  // From the start: the meals of `sowing` and `growing` come before the crop; from `fallow`, also that of `fallow`.
  const bundled = sum(householdFields(sight).map((f) => f.bundled));
  const meals = firstYear ? 2 : 3;
  // While food can go into the ark, what the stores still lack is aimed for on top of the year's need, so the stores
  // are not counted as food left over as well: counted twice, a household with stores of 175 planned one farmer and
  // never filled them (measured: seed 33, 2026-12-08, every stage built by year 38, the stores at 140 to 190 until
  // year 70 while six members waited as hewers).
  const storing = storingAllowed(sight);
  const left = foodAfter(sight, meals, larderSeen(sight) + bundled, storing ? 'larder' : 'both');
  // After a `food_out` the player plans with more margin: a quarter more for each (`Memory.foodFailures`).
  let aim = needFor(sight, SEASONS_PER_YEAR) * RULES.REFERENCE_FOOD_MARGIN * (1 + 0.25 * memory.foodFailures);
  // What the stores lack is spread over the years the rest of the build will take (`buildYearsLeft`): aimed for in one
  // year, it took more farmers than the household has, and all eight farmed for two to three years while the coating
  // stood (measured: fourth pass, candidate A, seed 9, years 36 to 39, the coating twelve years in all).
  if (storing) {
    const stores = foodAfter(sight, meals, larderSeen(sight) + bundled, 'stores');
    aim += Math.max(0, RULES.STORES_TARGET - stores) / buildYearsLeft(sight) + RULES.STORES_TARGET * spoilage(sight).stores * SEASONS_PER_YEAR;
  }
  const care = sight.learned('field_care') ? RULES.FIELD_CARE_FACTOR : 1;
  const fromHome = !firstYear && homeInFallow(sight, season);
  const points = fieldPoints(sight);
  const home = sight.map.home;
  const walkOf = (hex: number) => sight.ticks(home, hex) ?? Infinity;
  // A coming home in the `fallow` of the planned year (rules section 7): its farmers are called home before the end of
  // its `harvest`, each setting off in time to be home when `fallow` begins, and a field's crop that is not reaped by
  // then is lost when the fields are cleared (measured: seed 8, year 3, one farmer to a field, 11 to 17 of each
  // field's crop lost). What is reaped lies bundled until after the stay, so it reaches the larder after that
  // `fallow`'s meal (measured: seed 1, ticks 3000 to 3300, two farmers reaped 27 of a field's 46 and carried none; the
  // household failed with `food_out` at the end of that `fallow`). So in that year the crop counts only what the
  // farmers reap in the ticks they have, HARVEST_FACTOR × a season's work at `farm` each with the team factor (tier 1
  // section 9), and it must feed one meal more.
  const yearStart = firstYear ? season - (season % SEASONS_PER_YEAR) : season + 1;
  const homeYear = coming(sight, yearStart);
  if (homeYear) aim += needFor(sight, SEASONS_PER_YEAR + 1) - needFor(sight, SEASONS_PER_YEAR);
  const cropOf = (hex: number, farmers: number) => {
    const rate = sowRate(sight, hex, firstYear, fromHome);
    // Sowing and tending are the same work, with the team factor, up to SOWN_MAX and up to what is sown (tier 1 section
    // 9). Measured on the bench of 2026-12-08 (a season's work at `farm` 15): one farmer brought home 1.5 times tier 1's
    // 19.8 food a year, two on one field exactly tier 1's (the field sown and tended full). The bench of step 22 (10 a
    // season) had two farmers tend about three quarters of it, which this estimate took as a factor of 0.75; with 15 a
    // season that factor counted a second farmer as adding nothing.
    const team = Math.min(RULES.TEAM_MAX, 1 + RULES.TEAM_STEP * (farmers - 1));
    const sown = Math.min(RULES.SOWN_MAX, farmers * team * rate);
    const crop = 2 * sown * (sight.map.hexes[hex]?.fertility ?? 0) * care;
    if (!homeYear || farmers === 0) return crop;
    // They reap from the start of `harvest` (a farmer whose fields need nothing stays within reach of them until the
    // next season begins: rules section 5) until they must set off home.
    const reapTicks = Math.max(0, SEASON_TICKS - walkOf(hex));
    return Math.min(crop, (farmers * team * RULES.HARVEST_FACTOR * seasonWork('farm') * reapTicks) / SEASON_TICKS);
  };
  // In that year two farmers to a field, the nearest fields first: they reap twice as fast and are called home last.
  const fields = [...points.keys()].sort((a, b) => (homeYear ? walkOf(a) - walkOf(b) : 0) || cropOf(b, 1) - cropOf(a, 1) || walkOf(a) - walkOf(b) || a - b);
  const keep = new Set(householdFields(sight).filter((f) => f.bundled > 0 && points.has(f.hex)).map((f) => f.hex));
  const share = cropShare(memory);
  let want = Math.max(0, aim - left);
  const farmersOn = new Map<number, number>();
  // After a coming home the crop of the year before still lies bundled at its fields as `sowing` begins: the field's
  // own work comes first (rules section 5), so such a field gets two farmers, who sow it full before the season ends
  // and then fetch it. The same where the larder alone does not feed the household until the next harvest: a lone
  // farmer who cannot sow the field full in a season never gets to the bundle before `harvest` (measured: seed 22,
  // year 10, 20 food bundled at a field through `sowing` and `growing`, and the household failed with `food_out`).
  const bridged = lasts(sight, firstYear ? 2 : 3, larderSeen(sight));
  for (const hex of [...keep]) {
    farmersOn.set(hex, fromHome || !bridged ? 2 : 1);
    want -= cropOf(hex, 1) * share;
  }
  for (const pass of homeYear ? [2] : [1, 2]) {
    for (const hex of fields) {
      if (want <= 0 && farmersOn.size > 0) break;
      if (sum([...farmersOn.values()]) >= MEMBERS.length) break;
      const now = farmersOn.get(hex) ?? 0;
      if (now >= pass) continue;
      want -= (cropOf(hex, pass) - cropOf(hex, now)) * share;
      farmersOn.set(hex, pass);
    }
  }
  const planned = [...farmersOn].map(([hex, farmers]) => ({ hex, point: points.get(hex) as RtPoint, farmers, crop: cropOf(hex, farmers) }));
  // The careless policy `few_farmers`: one farmer on the first field of the plan, whatever the year needs.
  if (memory.careless === 'farmers') return planned.slice(0, 1).map((p) => ({ ...p, farmers: 1, crop: cropOf(p.hex, 1) }));
  return planned;
}

/**
 * The years the rest of the build will take, as the player can reckon it: the work left on every line but the
 * stores (`workLeft`, in member-seasons), shared by the members who do not farm now, four seasons a year; at least one.
 */
function buildYearsLeft(sight: Sight): number {
  const work = workLeft(sight, 1, null, null).work;
  const build = sum(ROLE_ORDER.filter((r) => r !== 'farmer' && r !== 'storekeeper').map((r) => work[r] ?? 0));
  const farmers = sight.view.members.filter((m) => m.role === 'farmer').length;
  const builders = Math.max(1, MEMBERS.length - Math.max(1, farmers));
  return Math.max(1, Math.ceil(build / builders / SEASONS_PER_YEAR));
}

/**
 * The farming year in `growing` or `harvest`, after a return to a restore point in the middle of it: the fields sown
 * this year, or holding a crop that is not yet home, each with the farmers its zone has now (at least one), and the
 * crop that its sowing promises. The sowing is over, so a plan made as if from the year's start would move farmers to
 * fields nobody sowed and leave the sown ones untended and unreaped (measured: `no_worship`, seed 2, back to the start
 * of `harvest` in year 4: a field-by-field plan from the year's start, nothing reaped that harvest, `food_out` a year
 * later; 5 of 40 careless runs of the fourth pass met a second `food_out` that way).
 */
function sownFields(sight: Sight, memory: Memory): readonly FieldPlan[] {
  const points = fieldPoints(sight);
  const care = sight.learned('field_care') ? RULES.FIELD_CARE_FACTOR : 1;
  const on = (point: RtPoint) => sight.view.members.filter((m) => m.role === 'farmer' && m.zone !== null && m.zone.x === point.x && m.zone.y === point.y).length;
  const sown = householdFields(sight)
    .filter((f) => (f.sown > 0 || f.bundled > 0) && points.has(f.hex))
    .map((f) => {
      const point = points.get(f.hex) as RtPoint;
      return { hex: f.hex, point, farmers: Math.max(1, on(point)), crop: 2 * f.sown * (sight.map.hexes[f.hex]?.fertility ?? 0) * care + f.bundled };
    });
  // Nothing sown: the year's plan as from its start, so that the farmers are at their fields for the next `sowing`.
  return sown.length > 0 ? sown : planFarming(sight, memory, true);
}

/* ------------------------------------------------------------------------------------------------------------------
 * Places: woods, tar pits, settlements
 * ------------------------------------------------------------------------------------------------------------------ */

/** The forests a wood zone at `point` takes in that the player sees (explored), and whether all of it lies in safe land. */
function woodZone(sight: Sight, point: RtPoint): { readonly land: readonly number[]; readonly timber: number; readonly safe: boolean } {
  const land = sight.map.forests.filter((h) => sight.explored(h) && sight.within(h, point, RULES.WOOD_ZONE_REACH_MM));
  const reachable = land.filter((h) => sight.safe(h) && sight.ticks(sight.map.home, h) !== null);
  return { land: reachable, timber: sum(reachable.map((h) => sight.timber(h))), safe: land.every((h) => sight.safe(h)) };
}

/**
 * The fellers' wood. Kept while it holds at least a year's felling for them (a season's work at `fell` × FELL_FACTOR
 * each, four seasons: the timber the player sees standing on its explored land) and none of its land lies in a region
 * that is not safe; otherwise the nearest wood to the building ground (by the way's ticks: the haul is the long walk)
 * that holds a year's felling for them, all of it in safe land; failing that, the safe wood with the most timber. Null
 * when no wood with timber is known. Kept down to a season's felling instead, a wood was worked to crumbs (pieces that
 * had regrown a few logs) before the fellers moved on, and haulers fetched piles of under 20 logs (P7 of the fourth
 * pass, candidate A: 61 % of the loads of logs; the what-if with a year's felling: 24.3 logs a load against 20.5).
 */
function chooseWood(sight: Sight, current: RtPoint | null, fellers: number): RtPoint | null {
  const season = Math.max(1, fellers) * seasonWork('fell') * RULES.FELL_FACTOR;
  if (current) {
    const zone = woodZone(sight, current);
    if (zone.safe && zone.timber >= season * SEASONS_PER_YEAR) return current;
  }
  let near: { point: RtPoint; ticks: number } | null = null;
  let most: { point: RtPoint; timber: number } | null = null;
  for (const hex of sight.map.forests) {
    if (!sight.safe(hex) || sight.timber(hex) <= 0) continue;
    const ticks = sight.ticks(sight.map.ark, hex);
    if (ticks === null) continue;
    const point = rt.centreOf(hex);
    const zone = woodZone(sight, point);
    if (!zone.safe) continue;
    if (zone.timber >= season * SEASONS_PER_YEAR && (!near || ticks < near.ticks)) near = { point, ticks };
    if (!most || zone.timber > most.timber) most = { point, timber: zone.timber };
  }
  return near?.point ?? most?.point ?? null;
}

/** The nearest tar pit to the building ground that the player sees, in safe land and with every pit of its zone safe, or null. */
function choosePit(sight: Sight): number | null {
  let best: { hex: number; ticks: number } | null = null;
  for (const hex of sight.map.tarpits) {
    if (!sight.safe(hex)) continue;
    const point = rt.centreOf(hex);
    const zone = sight.map.tarpits.filter((p) => sight.within(p, point, RULES.TAR_ZONE_REACH_MM) || neighbours(p).includes(hex));
    if (!zone.every((p) => !sight.explored(p) || sight.safe(p))) continue;
    const ticks = sight.ticks(sight.map.ark, hex);
    if (ticks !== null && (!best || ticks < best.ticks)) best = { hex, ticks };
  }
  return best?.hex ?? null;
}

/** The settlements the player sees, in safe land, that a way reaches, nearest from home first; with a smith only, if asked. */
function settlements(sight: Sight, smith: boolean): number[] {
  return sight.map.settlements
    .filter((h) => sight.safe(h) && (!smith || sight.map.smiths.includes(h)))
    .map((h) => ({ h, t: sight.ticks(sight.map.home, h) }))
    .filter((x): x is { h: number; t: number } => x.t !== null)
    .sort((a, b) => a.t - b.t || a.h - b.h)
    .map((x) => x.h);
}

/* ------------------------------------------------------------------------------------------------------------------
 * The work still to do, in member-seasons, by role
 * ------------------------------------------------------------------------------------------------------------------ */

interface Needs {
  /** Member-seasons of work left for each role that can do it now. */
  readonly work: Partial<Record<RtRoleId, number>>;
  readonly wood: RtPoint | null;
  readonly pit: number | null;
  /** Of the haulers' work, the member-seasons of raw tar, and the pit it is fetched from. */
  readonly tarHaul: number;
  readonly tarFrom: number | null;
}

/**
 * The work still to do for each role that can do it now, in member-seasons at what a member of the line brings (a
 * season's work at the task, BASE_WORK × RT_WORK_FACTOR, times the task's factor, times the share the bench measured:
 * LINE_SHARE; practice, team, skills and tools left out, which raise every line alike). Counted at the base rate, the
 * fellers, who walk to their pieces, were given too few, and hewers waited for logs 28 % of their time (P2 of the
 * fourth pass). The tick engine's factor may differ by task (on 2026-12-08 it was 3 for the tar's tasks and storing),
 * so it is counted per line: left out, the tar's lines would be given twice the members they need. Downstream from what is
 * already at hand: beams still to build in, less beams held, are hewn; less logs at the site, are hauled (loads of
 * HAUL_LOAD, as many a season as the round trip to the wood allows, measured on the ways); less logs on piles, are
 * felled. The same for the coating: pitch still to coat, less pitch, is boiled; less raw tar at the site, is hauled
 * from the pit; less raw tar on piles, is gathered. The storekeeper fills the stores to their target. A line counts
 * only where its role can do it now: joiners once `carpentry` is learned and while a timber stage is under way;
 * pitch workers once `tar_boiling` is learned; raw tar is hauled only then (the hauler's rule); a feller needs a wood,
 * a gatherer a tar pit, both known and safe; a storekeeper food above the larder's reserve. With a `reach`, a wood or a
 * pit whose way home takes longer is not worked (see `homeReachLimit`).
 */
function workLeft(sight: Sight, fellers: number, currentWood: RtPoint | null, reach: number | null): Needs {
  const v = sight.view;
  const stages = v.stages.filter((s) => !s.finished);
  const beamsLeft = sum(stages.filter((s) => s.material === 'beams').map((s) => Math.max(0, (s.amount ?? 0) - s.built)));
  const pitchLeft = sum(stages.filter((s) => s.material === 'pitch').map((s) => Math.max(0, (s.amount ?? 0) - s.built)));
  const carried = (cargo: string) => sum(v.members.map((m) => (m.load?.cargo === cargo ? m.load.amount : 0)));
  const logsSite = v.stock.logs + carried('logs');
  // Only piles at a wood or a tar pit count as work done. A load laid down on the way (where its carrier was given
  // another role or called home) can lie there for good, and counting it held the work it stands for back (measured:
  // seed 12 with faster work, an experiment, 11 raw tar on a pile 567 ticks from the site, no gatherer given, the
  // coating 4 short of its 480 for 24 years).
  const atSource = (hex: number) => sight.map.tarpits.includes(hex) || sight.map.forests.includes(hex);
  const logsPiles = sum(v.piles.filter((p) => atSource(p.hex)).map((p) => p.logs));
  const rawSite = v.stock.rawTar + carried('raw_tar');
  // Raw tar on a pile counts as gathered only where it can be fetched now (its land safe and a way to it), at a pit or
  // where a carrier laid it down, and is hauled from where it lies (`tarFrom`): the fullest such pile, else the chosen
  // pit. Counted wherever it lay, 30 raw tar on a pile at a pit of the far uplands, unsafe or cut off for years at a
  // time, stood for the coating's last 30 pitch: nobody gathered anew, the one hauler had a zone at the chosen pit, and
  // the coating waited 30 years (measured: seed 38, after the cures of 2026-12-08, years 37 to 67). And with the zone
  // at a pit only, 37 raw tar laid down in the home valley by recalled haulers lay there while six pitch workers waited
  // (measured: `no_worship`, seed 10, years 44 to 62).
  const fetchable = v.piles.filter((p) => p.rawTar > 0.01 && sight.safe(p.hex) && sight.roundTrip(p.hex) !== null);
  const rawPiles = sum(fetchable.map((p) => p.rawTar));
  const base = seasonWork;
  const work: Partial<Record<RtRoleId, number>> = {};
  let tarHaul = 0;
  let tarFrom: number | null = null;
  const add = (role: RtRoleId, n: number) => {
    if (n > 0) work[role] = (work[role] ?? 0) + n;
  };
  const near = (hex: number | null) => reach === null || (hex !== null && (sight.ticks(hex, sight.map.home) ?? Infinity) / RULES.LOADED_PACE <= reach);
  const chosenWood = chooseWood(sight, currentWood, fellers);
  const wood = chosenWood && near(rt.hexAt(chosenWood)) ? chosenWood : null;
  const chosenPit = choosePit(sight);
  const pit = near(chosenPit) ? chosenPit : null;
  const perHaul = (hex: number | null): number | null => {
    const trip = hex === null ? null : sight.roundTrip(hex);
    return trip === null ? null : (RULES.HAUL_LOAD * SEASON_TICKS) / Math.max(1, trip);
  };

  const timberStage = v.currentStage !== null && v.stages.find((s) => s.stage === v.currentStage)?.material === 'beams';
  if (timberStage && sight.learned('carpentry')) add('joiner', beamsLeft / (base('join') * RULES.JOIN_FACTOR * LINE_SHARE.joiner));
  const toHew = Math.max(0, beamsLeft - v.stock.beams);
  add('hewer', toHew / (base('hew') * RULES.HEW_FACTOR * LINE_SHARE.hewer));
  const logHaul = perHaul(chosenWood ? rt.hexAt(chosenWood) : null);
  if (logHaul !== null) add('hauler', Math.max(0, toHew - logsSite) / logHaul);
  if (wood) add('feller', Math.max(0, toHew - logsSite - logsPiles) / (base('fell') * RULES.FELL_FACTOR * LINE_SHARE.feller));

  if (pitchLeft > 0) {
    const tarKnown = sight.learned('tar_boiling');
    // `hull_coating` is learned only by boiling and coating, and nobody coats before it is learned: once the coating is
    // the current stage or the next and it is not learned, the tar's line keeps one member each at gathering, hauling
    // and boiling, though the pitch is all there, so that it is practised (measured: seeds 32, 42 and 57, 2026-12-08,
    // with the tar's work at three times tier 1's, all 480 pitch boiled by year 30 before the focus could be on it, no
    // pitch worker after, and the ark waited at the coating until year 70).
    const open = v.stages.filter((s) => !s.finished);
    const k = Math.max(0, open.findIndex((s) => s.stage === v.currentStage));
    const practise = tarKnown && !sight.learned('hull_coating') && open.slice(k, k + 2).some((s) => s.stage === 'coating');
    const atLeast = (role: RtRoleId, n: number) => add(role, practise ? Math.max(n, 1) : n);
    if (tarKnown) {
      const coating = v.currentStage === 'coating' && sight.learned('hull_coating');
      atLeast('pitch_worker', (Math.max(0, pitchLeft - v.stock.pitch) / (base('boil_tar') * RULES.BOIL_FACTOR) + (coating ? pitchLeft / (base('coat') * RULES.COAT_FACTOR) : 0)) / LINE_SHARE.pitch_worker);
      tarFrom = [...fetchable].sort((a, b) => b.rawTar - a.rawTar || a.hex - b.hex)[0]?.hex ?? chosenPit;
      const perTarHaul = perHaul(tarFrom);
      if (perTarHaul !== null) {
        tarHaul = Math.max(practise ? 1 : 0, Math.max(0, pitchLeft - v.stock.pitch - rawSite) / perTarHaul);
        atLeast('hauler', Math.max(0, pitchLeft - v.stock.pitch - rawSite) / perTarHaul);
      }
    }
    if (pit !== null) atLeast('tar_gatherer', Math.max(0, pitchLeft - v.stock.pitch - rawSite - rawPiles) / (base('gather_tar') * RULES.GATHER_FACTOR * LINE_SHARE.tar_gatherer));
  }
  // A load on its way to the stores is still storekeeper's work (laid in at the ark), also while the larder is at its reserve.
  if (storingAllowed(sight) && (v.stock.larder > RULES.STORE_RESERVE || foodForTheStores(sight) > 0)) add('storekeeper', Math.max(0, RULES.STORES_TARGET - v.stock.stores) / (base('store') * RULES.STORE_FACTOR));
  return { work, wood, pit, tarHaul, tarFrom };
}

/**
 * The order in which a line of work gets its first member: the timber line first, from the wood to the ark (a line
 * with nobody in it stops everything after it, and the lines after the felling have nothing to work on until logs come:
 * measured, seed 6 from tick 3000, logs lay on piles while joiners waited because the shares had rounded the hauler
 * away; and seed 1 at tick 0, with two members free the hewer and the hauler waited for logs nobody felled; farmers hew
 * when the fields need nothing), then the coating's line the same way, then the stores.
 */
const FIRST_MEMBER: readonly RtRoleId[] = ['feller', 'hauler', 'hewer', 'joiner', 'tar_gatherer', 'pitch_worker', 'storekeeper'];

/**
 * Shares `count` members out over the lines that have work: first one member to each line, in the order of
 * FIRST_MEMBER, while members are left; then each further member to the line that would otherwise finish last (the
 * fewest members for its work), so that every line ends at about the same time. On a tie, the line with more work.
 */
function apportion(work: Partial<Record<RtRoleId, number>>, count: number): Record<RtRoleId, number> {
  const out = Object.fromEntries(ROLE_ORDER.map((r) => [r, 0])) as Record<RtRoleId, number>;
  const lines = FIRST_MEMBER.filter((r) => (work[r] ?? 0) > 0);
  let left = count;
  for (const r of lines) {
    if (left <= 0) break;
    out[r] = 1;
    left -= 1;
  }
  while (left > 0 && lines.length > 0) {
    const next = [...lines].sort((a, b) => out[a] / (work[a] ?? 1) - out[b] / (work[b] ?? 1) || (work[b] ?? 0) - (work[a] ?? 0))[0] as RtRoleId;
    out[next] += 1;
    left -= 1;
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------
 * The policy
 * ------------------------------------------------------------------------------------------------------------------ */

function commandedValues(section: SectionId): Record<string, string | number> {
  return Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
}

/**
 * The hull with its corners cut, for the careless policy `careless_design`: every parameter of the section at an option
 * that is not the commanded one, the smallest number where it is a number (a shorter, narrower, lower hull of any wood).
 * The hull is the first section checked (its frame is the first stage), so the mismatch comes soonest.
 */
const CUT_SECTION: SectionId = 'hull';
function cutValues(section: SectionId): Record<string, string | number> {
  return Object.fromEntries(
    DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => {
      const others = p.options.filter((o) => o !== p.commanded);
      const numbers = others.filter((o): o is number => typeof o === 'number');
      return [p.id, numbers.length > 0 ? Math.min(...numbers) : (others[0] ?? p.commanded)];
    }),
  );
}

/**
 * The design as commanded: every section that is not set yet is set at once, from the first decision on, so that no
 * stage ever waits for a part (rules section 10). Every section can be set at the start; a locked one is never touched.
 * With `cut` (the careless policy), the hull is set with its corners cut instead (`cutValues`).
 */
function planDesign(view: RtView, cut = false): RtAction[] {
  const sections = [...new Set(DESIGN_PARAMETERS.map((p) => p.section))];
  const wanted = (section: SectionId) => (cut && section === CUT_SECTION ? cutValues(section) : commandedValues(section));
  return sections
    .filter((section) => !view.lockedSections.includes(section) && DESIGN_PARAMETERS.some((p) => p.section === section && view.design[p.id] !== wanted(section)[p.id]))
    .map((section) => ({ type: 'set_design', section, values: wanted(section) }));
}

/** Prepare for violence while a region is not safe (what the player sees), otherwise for ridicule, as the season engine's careful player does. */
function prepareTopic(view: RtView): PrepareTopic {
  return view.regions.some((r) => r.status !== 'safe') ? 'violence' : 'ridicule';
}

/**
 * The routine (rules section 7): the worship evening arranged at the start, as a rotation of all four formats so that
 * each evening differs from the one before (tier 1 section 12: a different format counts), and rest days left on.
 * Before an evening of `prepare` is called, its topic follows what the player sees: the rotation is given again,
 * starting at that entry, so that it stays the next one (a changed rotation starts at its first entry). With
 * `noWorship` (the careless policy `no_worship`) the evening is never arranged; rest days stay on.
 */
function planRoutine(view: RtView, noWorship = false): RtAction[] {
  const r = view.routine;
  const out: RtAction[] = [];
  if (noWorship) {
    // Nothing arranged.
  } else if (!r.arranged) {
    const rotation: RtWorship[] = [
      { format: 'account', topic: null },
      { format: 'retell', topic: null },
      { format: 'prayer', topic: null },
      { format: 'prepare', topic: prepareTopic(view) },
    ];
    out.push({ type: 'set_worship', rotation });
  } else if (r.next?.format === 'prepare' && r.next.topic !== prepareTopic(view) && r.stay === 'none') {
    const k = r.rotation.findIndex((e) => e.format === 'prepare');
    const turned = [...r.rotation.slice(k), ...r.rotation.slice(0, k)].map((e) => (e.format === 'prepare' ? { format: e.format, topic: prepareTopic(view) } : e));
    out.push({ type: 'set_worship', rotation: turned });
  }
  if (!r.rest) out.push({ type: 'set_rest', on: true });
  return out;
}

/**
 * Talking a disagreement through (rules section 7): taken when it is offered, but not while a coming home is called or
 * under way, nor in a season at whose start one is due (the evening waits until the talk is over, and the evening and
 * the rest would then run on into `sowing`); and while a member it calls home is a farmer, only in `fallow` (the
 * fields' work of sowing, growing and harvest cannot be made up: rules section 8), and only if the four can be home and
 * the talk over before `sowing` begins (measured: seed 4, tick 5700, a talk taken while Noah was away on an errand ran
 * on into `sowing`). An open disagreement costs unity each season (tier 1 section 12), so it is taken at the first
 * season that allows it.
 */
function planTalk(sight: Sight, atOnce = false): RtAction[] {
  const view = sight.view;
  if (!view.talkPossible || !view.disagreement) return [];
  const called = new Set<MemberId>([view.disagreement.a, view.disagreement.b].flatMap((h) => [h, `${h}_wife` as MemberId]));
  const four = view.members.filter((m) => called.has(m.id));
  if (view.routine.stay !== 'none' || view.routine.dueSeason === Math.floor(view.tick / SEASON_TICKS)) return [];
  // After a `unity_lost` (`Memory.unityFailures`) the talk is taken as soon as it is offered, whatever the fields need.
  if (!atOnce && four.some((m) => m.role === 'farmer')) {
    if (view.season !== 'fallow') return [];
    // It must be over before `sowing`: the farthest of the four walks home, then they sit together (RULES.TALK_TICKS).
    const home = (m: RtViewMember) => sight.ticks(m.place ?? m.heading?.to ?? sight.map.home, sight.map.home) ?? Infinity;
    if (Math.max(...four.map(home)) + RULES.TALK_TICKS > SEASON_TICKS - view.seasonTicks) return [];
  }
  return [{ type: 'talk' }];
}

/**
 * Comforting one another after Lamech's death (rules section 7): everybody comes home and stays two seasons, counted
 * from when the last one is home. Taken when it is offered and the food lasts through it: the larder and the stores
 * must feed the household until a crop sown after the stay is in, so that the stay never starves the household. The
 * stay ends two seasons after the farthest member is home (each walks home from where they are or are heading, at the
 * loaded pace if they carry something, as the player sees on the map); the first `sowing` that begins after that is
 * the first the farmers can sow whole, and the crop is in `seasonsToCrop` after it. Counted from the season's start
 * instead, a stay taken at the start of `harvest` while a tar gatherer was a season's walk away seemed to end as
 * `sowing` began; it ran a third of the way into it, nothing was sown that year, and the household failed with
 * `food_out` two years later (measured: seed 18 with the factors of candidate A, ticks 82800 to 84627, `food_out` at
 * tick 87599). If that never holds in the two seasons it is offered, it is not taken: the household is not put in
 * danger of `food_out` for it.
 */
function planComfort(sight: Sight): RtAction[] {
  const v = sight.view;
  if (!v.comfortPossible) return [];
  const season = Math.floor(v.tick / SEASON_TICKS);
  const home = sight.map.home;
  const walkHome = (m: RtViewMember) => {
    const from = m.place !== null ? [m.place] : m.heading ? [m.heading.from, m.heading.to] : [home];
    const ticks = Math.max(...from.map((h) => sight.ticks(h, home) ?? Infinity));
    return m.load ? ticks / RULES.LOADED_PACE : ticks;
  };
  const together = v.tick + Math.max(0, ...v.members.map(walkHome));
  if (!Number.isFinite(together)) return [];
  const stayEnds = Math.ceil((together + 2 * SEASON_TICKS) / SEASON_TICKS);
  const sowing = stayEnds + ((SEASONS_PER_YEAR - (stayEnds % SEASONS_PER_YEAR)) % SEASONS_PER_YEAR);
  const meals = sowing + seasonsToCrop(sight, sowing) - season;
  return foodAfter(sight, meals) >= RULES.FOOD_PER_SEASON ? [{ type: 'comfort' }] : [];
}

/**
 * Before a coming home at the start of `fallow` (rules section 7), how far from home a zone may lie this season, in
 * ticks of the way home with a load (LOADED_PACE): the family is called as soon as its farthest member must set off,
 * and from then a farmer who is at home waits there instead of going back to the fields (measured: seed 4, tick 6600,
 * and seed 1, tick 24600, a harvest left unreaped while a tar gatherer and a feller walked home from far). So a zone
 * whose walk home would call the family before this season ends is left at the season's start, unless it is no
 * farther than the farmers' farthest field (they set off then anyway). Null when no coming home is that near: no limit.
 */
function homeReachLimit(sight: Sight, memory: Memory): number | null {
  const v = sight.view;
  const r = v.routine;
  const season = Math.floor(v.tick / SEASON_TICKS);
  if (!(r.arranged || r.rest) || r.dueSeason % SEASONS_PER_YEAR !== 3 || r.dueSeason <= season) return null;
  const fields = Math.max(0, ...memory.fields.map((p) => sight.ticks(p.hex, sight.map.home) ?? 0)) / RULES.LOADED_PACE;
  const untilCall = (r.dueSeason - season - 1) * SEASON_TICKS;
  return Math.max(fields, untilCall);
}

/** The practice levels a member has in the groups a set of tools serves (felling: fell; shaping: hew and join). */
function timberPractice(m: RtViewMember): number {
  return (m.practice.fell ?? 0) + (m.practice.hew ?? 0) + (m.practice.join ?? 0);
}

/** The failure each careless policy is built to reach. */
const CARELESS_FAILURE: Readonly<Record<Careless, FailureId>> = { design: 'design_mismatch', threat: 'member_in_danger', worship: 'unity_lost', farmers: 'food_out' };

/**
 * The answer to the alerts (rules section 11): every alert that lists a member who is not recalled yet is answered with
 * a recall of its region, which brings home everybody it lists, in the tick it is seen (the session asks the policy at
 * once on the alert's event, and again on every tick in which something happened).
 */
function planRecall(view: RtView): RtAction[] {
  // A member listed by two alerts is brought home by the first recall (which ends the danger from both): the second
  // is sent only for members the first does not bring.
  const covered = new Set<MemberId>(view.members.filter((m) => m.recalled).map((m) => m.id));
  const out: RtAction[] = [];
  for (const a of view.alerts) {
    if (a.members.every((id) => covered.has(id))) continue;
    for (const id of a.members) covered.add(id);
    out.push({ type: 'recall', region: a.region });
  }
  return out;
}

/**
 * Members the careful player leaves as they are while an alert is answered: everybody an alert lists, and everybody
 * recalled who is not home yet. A role, a zone or an order would end their recall (rules section 6) and send them on
 * from where they stand; once home, they are planned for as everybody else.
 */
function heldMembers(view: RtView): ReadonlySet<MemberId> {
  const home = getMap().home;
  const listed = new Set<MemberId>(view.alerts.flatMap((a) => a.members));
  for (const m of view.members) if (m.recalled && m.place !== home) listed.add(m.id);
  return listed;
}

/** Everybody an alert lists: whom the player of `ignore_threat` leaves as they are. */
function listedMembers(view: RtView): ReadonlySet<MemberId> {
  return new Set<MemberId>(view.alerts.flatMap((a) => a.members));
}

class Player {
  private readonly memory: Memory;

  constructor(careless: Careless | null = null) {
    this.memory = newMemory(careless);
  }

  decide(input: PolicyInput): RtAction[] {
    const view = input.view;
    if (input.failure !== null) this.afterFailure(input.failure, view);
    for (const e of input.events) if (e.id === 'warn_response') this.memory.lastWarnArrival = view.tick;
    const careless = this.memory.careless;
    const sight = new Sight(view, this.memory.avoid);
    this.measureCrop(sight);
    // The alerts first (rules section 11). The careless policy `ignore_threat` leaves them unanswered: it recalls nobody,
    // and leaves everybody an alert lists as they are, as the careful player does while a recall brings them home, so
    // that nobody is moved out by a new role or zone either (`listedMembers`). A member who is inside works on there
    // (rules section 5).
    const recalls = careless === 'threat' ? [] : planRecall(view);
    const held = careless === 'threat' ? listedMembers(view) : heldMembers(view);
    // Roles before errands: giving a role ends an errand, giving an errand keeps the role (rules section 6).
    const busy = new Set<MemberId>(view.members.filter((m) => m.order !== null).map((m) => m.id));
    const actions: RtAction[] = [
      ...recalls,
      ...planRoutine(view, careless === 'worship'),
      ...planTalk(sight, this.memory.unityFailures > 0),
      ...planComfort(sight),
      ...planDesign(view, careless === 'design'),
    ];
    // The design first: the work of every role follows from the stages' amounts, which a section sets. The session
    // asks again once these actions are carried out, and the roles are planned from the design as it is then.
    if (actions.some((a) => a.type === 'set_design')) return actions;
    const roles = this.planRoles(sight, busy, held, input.triggers);
    actions.push(...roles.actions);
    actions.push(...this.planErrands(sight, input, busy, held));
    actions.push(...planFocus(sight, roles.planned));
    return actions;
  }

  /**
   * Back at a restore point after a failure (rules section 13). The careless policy's own failure ends its one changed
   * rule: from here it plays as the careful player. Any other failure changes what the careful player does from now on
   * (`Memory`): the same choices would lead to the same failure. The warning that arrived after the point returned to
   * did not happen, and the farming year is planned anew from where it stands (the margin may have grown): in `fallow`
   * the year after it, at the start of `sowing` this year, and in `growing` or `harvest`, when the fields are sown,
   * the fields as they are (`sownFields`).
   */
  private afterFailure(failure: Failure, view: RtView): void {
    const m = this.memory;
    if (m.careless !== null && CARELESS_FAILURE[m.careless] === failure.id) m.careless = null;
    else if (failure.id === 'food_out') m.foodFailures += 1;
    else if (failure.id === 'unity_lost') m.unityFailures += 1;
    else if (failure.id === 'member_in_danger') {
      const region = failure.params.region as RegionId | undefined;
      if (region !== undefined && !m.avoid.includes(region)) m.avoid.push(region);
    }
    if (m.lastWarnArrival > view.tick) m.lastWarnArrival = -Infinity;
    const sight = new Sight(view, m.avoid);
    m.fields = view.season === 'fallow' ? planFarming(sight, m, false) : view.season === 'sowing' ? planFarming(sight, m, true) : sownFields(sight, m);
    m.farmersYear = view.season === 'fallow' ? view.year + 1 : view.year;
  }

  /** In `fallow` the year's crop is reaped (rules section 8: reaping is `harvest` work): what it came to, against the plan. */
  private measureCrop(sight: Sight): void {
    const v = sight.view;
    const m = this.memory;
    if (v.season !== 'fallow' || m.shareYear === v.year || m.farmersYear !== v.year || m.fields.length === 0) return;
    m.shareYear = v.year;
    const reaped = new Map(householdFields(sight).map((f) => [f.hex, f.reaped]));
    const planned = sum(m.fields.map((p) => p.crop));
    if (planned > 0) m.shares.push(sum(m.fields.map((p) => reaped.get(p.hex) ?? 0)) / planned);
  }

  /**
   * Direct orders (rules section 6), each given to a member who has none:
   * - the smith, as soon as a set of tools is no longer `sharp` (the first word the player sees: tier 1 section 22),
   *   with the sets that are not sharp and not already on their way, if the larder can spare their price
   *   (SMITH_PRICE each) and still holds a season's meal and lasts until the crop is in; else the worse set alone, or
   *   none yet. The member with the least practice in the timber work the tools serve goes, a farmer only when nobody
   *   else can, to the nearest smith in safe land;
   * - exploring, while land that is needed is not yet seen: woods while the known timber is less than the logs the
   *   ark still needs, a tar pit while none is known and pitch is still needed, a smith and a settlement while none is
   *   known. Noah goes (he warns too, and the season engine's careful player sends him), one errand at a time;
   * - a warning visit when none has arrived for WARN_REMINDER_SEASONS (the yearly reminder's span): Noah, to the
   *   nearest settlement in safe land. The rules give no number; once a year is what the season engine's careful
   *   player does (every second year after a `unity_lost`: `Memory.unityFailures`).
   * No order goes to a member who is `held` (an alert lists them, or they are recalled and not home yet), and none
   * into a `threatened` region: the careful player never gives the yes (the order check's note `region_threatened`).
   * An errand that could not be back before the next coming home waits for it (rules section 5): the engine holds it.
   */
  private planErrands(sight: Sight, input: PolicyInput, busy: Set<MemberId>, held: ReadonlySet<MemberId>): RtAction[] {
    const out: RtAction[] = [];
    const v = sight.view;
    const give = (member: MemberId, order: RtOrder): boolean => {
      if (busy.has(member) || held.has(member)) return false;
      const check = input.checkOrder(member, order);
      if (!check.ok || check.notes.includes('region_threatened')) return false;
      busy.add(member);
      out.push({ type: 'order', member, order });
      return true;
    };

    // The smith.
    const due: ToolSet[] = (['felling', 'shaping'] as const).filter((set) => v.tools[set] !== 'sharp' && !v.toolsAway.includes(set));
    const onTheWay = v.members.some((m) => m.order?.kind === 'visit_smith');
    if (due.length > 0 && !onTheWay) {
      const word = (set: ToolSet) => (v.tools[set] === 'blunt' ? 2 : 1);
      const worst = [...due].sort((a, b) => word(b) - word(a));
      const spare = (n: number) => {
        // The price is paid from the larder itself; whether the food lasts after it counts the food on its way to the stores too.
        const after = v.stock.larder - n * RULES.SMITH_PRICE;
        return after >= RULES.FOOD_PER_SEASON && foodAfter(sight, seasonsToCrop(sight), after + foodForTheStores(sight)) >= RULES.FOOD_PER_SEASON;
      };
      const sets = spare(worst.length) ? worst : spare(1) ? worst.slice(0, 1) : [];
      const smiths = settlements(sight, true);
      if (sets.length > 0 && smiths.length > 0) {
        const candidates = v.members
          .filter((m) => !busy.has(m.id) && !held.has(m.id))
          .sort((a, b) => Number(a.role === 'farmer') - Number(b.role === 'farmer') || timberPractice(a) - timberPractice(b) || MEMBERS.indexOf(a.id) - MEMBERS.indexOf(b.id));
        outer: for (const m of candidates) {
          for (const hex of smiths) if (give(m.id, { kind: 'visit_smith', settlement: hex, sets })) break outer;
        }
      }
    }

    // Exploring.
    if (!v.members.some((m) => m.order?.kind === 'explore') && this.exploreNeeded(sight)) {
      const point = exploreTarget(sight, input);
      if (point) give(ERRAND_RUNNER, { kind: 'explore', x: point.x, y: point.y });
    }

    // The warning.
    const warning = v.members.some((m) => m.order?.kind === 'warn');
    const span = RULES.WARN_REMINDER_SEASONS * (1 + this.memory.unityFailures) * SEASON_TICKS;
    if (!warning && v.tick - this.memory.lastWarnArrival >= span) {
      for (const hex of settlements(sight, false)) if (give(ERRAND_RUNNER, { kind: 'warn', settlement: hex })) break;
    }
    return out;
  }

  private exploreNeeded(sight: Sight): boolean {
    const v = sight.view;
    const stages = v.stages.filter((s) => !s.finished);
    const beamsLeft = sum(stages.filter((s) => s.material === 'beams').map((s) => Math.max(0, (s.amount ?? 0) - s.built)));
    const pitchLeft = sum(stages.filter((s) => s.material === 'pitch').map((s) => Math.max(0, (s.amount ?? 0) - s.built)));
    const logsHeld = v.stock.beams + v.stock.logs + sum(v.piles.map((p) => p.logs));
    const known = sum(sight.map.forests.filter((h) => sight.safe(h) && sight.ticks(sight.map.home, h) !== null).map((h) => sight.timber(h)));
    if (known < beamsLeft - logsHeld) return true;
    if (pitchLeft > 0 && choosePit(sight) === null) return true;
    return settlements(sight, true).length === 0 || settlements(sight, false).length === 0;
  }

  /**
   * Roles by need (rules section 4). First the farmers for the year (`planFarming`), decided in the `fallow` before it, each on a
   * field of the plan; the others are shared out over the lines of work that have work (`workLeft`, `apportion`). A
   * member on an errand keeps the role (giving a role would end the errand) and does not count for it. The shares are
   * made anew at a season's start and when a line has work and nobody, or somebody and no work; in between the roles
   * stay, so that nobody is moved back and forth. Members who have a role that is still wanted keep it; the open places
   * go to the members with the most practice in their work, Noah last for a role in a zone (he runs the errands). A
   * member left over hews. Zones: the fellers share the
   * chosen wood, a gatherer the chosen tar pit; no zone lies in land that is not safe, and a zone in land that has
   * turned so is moved (rules section 5). A role whose place is not known now is not given: the member hews.
   * A member who is `held` (an alert lists them, or they are recalled and not home yet) keeps the role and counts for
   * it, and is given nothing. A recalled member who is home is given the role again (with its zone, moved if its land
   * is no longer safe), so that they go back to work that lies outside the land under threat instead of waiting at
   * home until every region they were recalled from is safe again (rules section 6).
   */
  private planRoles(
    sight: Sight,
    busy: ReadonlySet<MemberId>,
    held: ReadonlySet<MemberId>,
    triggers: readonly Trigger[],
  ): { actions: RtAction[]; planned: Record<MemberId, RtRoleId> } {
    const v = sight.view;
    // The farmers and their fields are decided before the farming year and kept through it: a zone moved in `growing`
    // or `harvest` would leave sown fields out of it (measured: seed 1, tick 2700, a field of 20 sown never tended).
    if (this.memory.farmersYear < 0) {
      this.memory.fields = planFarming(sight, this.memory, true);
      this.memory.farmersYear = v.year;
    } else if (v.season === 'fallow' && this.memory.farmersYear !== v.year + 1) {
      this.memory.fields = planFarming(sight, this.memory, false);
      this.memory.farmersYear = v.year + 1;
    }
    const farmers = Math.max(1, sum(this.memory.fields.map((p) => p.farmers)));
    const fellersNow = v.members.filter((m) => m.role === 'feller').length;
    const currentWood = v.members.find((m) => m.role === 'feller' && m.zone)?.zone ?? null;
    const needs = workLeft(sight, Math.max(1, fellersNow), currentWood, homeReachLimit(sight, this.memory));
    // A member on an errand keeps the role (a role would end the errand) but does not count for it: the errand runner is
    // away most of the time (measured: seed 1, years 1 to 3, Noah away exploring while he was the only hewer).
    // A farmer too: the errand runner kept the farmer's role on an errand far off and the year's only field went
    // unsown while the farmer who stood there was made a hauler (measured with faster work, an experiment: seed 2,
    // year 41, the field reached at the end of `sowing`, 2 of 20 sown; the household failed with `food_out`).
    const away = (m: RtViewMember) => busy.has(m.id);
    const builders = MEMBERS.length - farmers - v.members.filter(away).length;
    const counts = Object.fromEntries(ROLE_ORDER.map((r) => [r, v.members.filter((m) => m.role === r && !away(m)).length])) as Record<RtRoleId, number>;
    // Roles are shared out anew at a season's start and when the reach of the zones changes, and kept in between, so
    // that nobody is moved back and forth on every small change of the work left. A line that has work and nobody
    // in it, or a member in a line with no work left, is put right at once.
    const lacking = ROLE_ORDER.some((r) => r !== 'farmer' && ((counts[r] === 0 && (needs.work[r] ?? 0) > 0) || (counts[r] > 0 && (needs.work[r] ?? 0) <= 0)));
    const anew = triggers.includes('start') || triggers.includes('season') || triggers.includes('failure') || lacking || v.members.some((m) => m.role === null) || counts.farmer !== farmers;
    let target: Record<RtRoleId, number>;
    if (anew) {
      target = apportion(needs.work, builders);
      // A member left over hews at the building ground: hewing is the work between the logs and the hull, and a hewer
      // with no logs waits there. Not a farmer: a second farmer on a field finishes its season's work early and walks
      // off it (measured on the bench: two farmers on a field tend 15 of 20).
      target.hewer = (target.hewer ?? 0) + Math.max(0, builders - sum(Object.values(target)));
      // While pitch workers are planned and raw tar is to be hauled from the pit, one hauler is kept for it (below:
      // `tarHauler`), on top of a hauler for the logs while logs are to be hauled; the member comes from the line with
      // the most members for its work.
      const logHaul = (needs.work.hauler ?? 0) - needs.tarHaul > 0 ? 1 : 0;
      if (target.pitch_worker > 0 && needs.tarHaul > 0 && needs.tarFrom !== null && target.hauler < logHaul + 1) {
        const from = ROLE_ORDER.filter((r) => r !== 'farmer' && r !== 'hauler' && target[r] > 1).sort((a, b) => target[b] / (needs.work[b] ?? 1) - target[a] / (needs.work[a] ?? 1))[0];
        if (from !== undefined) {
          target[from] -= 1;
          target.hauler += 1;
        }
      }
      target.farmer = farmers;
    } else {
      target = counts;
    }

    // Who takes which role: those on an errand keep theirs, then those who have the role keep it, then by practice.
    const planned = {} as Record<MemberId, RtRoleId>;
    const open = { ...target };
    const free: RtViewMember[] = [];
    for (const m of v.members) {
      if ((busy.has(m.id) || held.has(m.id)) && m.role !== null) {
        planned[m.id] = m.role;
        if (!away(m)) open[m.role] -= 1;
      }
    }
    // In `fallow`, when the farming year is decided, Noah does not keep a role in a zone: he runs the errands, and a
    // field whose only farmer is away on one goes unsown (measured: seed 11, year 26, Noah the only farmer, away to warn
    // in `growing`, 10 food reaped; the household failed with `food_out`). He takes it again below if nobody else is free.
    const keeps = (m: RtViewMember) => !(anew && v.season === 'fallow' && m.id === ERRAND_RUNNER && m.role !== null && ZONE_ROLES.includes(m.role));
    for (const m of v.members) {
      if (planned[m.id]) continue;
      if (m.role !== null && open[m.role] > 0 && keeps(m)) {
        planned[m.id] = m.role;
        open[m.role] -= 1;
      } else {
        free.push(m);
      }
    }
    // Noah runs the errands (exploring, the warning): he takes a role in a zone (fields, a wood, a tar pit) only when
    // nobody else is free, so that a zone's work is not left while he is away; at the building ground others go on.
    const errandRunner = (m: RtViewMember, role: RtRoleId) => Number(m.id === ERRAND_RUNNER && ZONE_ROLES.includes(role));
    for (const role of ROLE_ORDER) {
      while (open[role] > 0 && free.length > 0) {
        const group = ROLE_GROUP[role];
        free.sort((a, b) => errandRunner(a, role) - errandRunner(b, role) || (b.practice[group as never] ?? 0) - (a.practice[group as never] ?? 0) || MEMBERS.indexOf(a.id) - MEMBERS.indexOf(b.id));
        const m = free.shift() as RtViewMember;
        planned[m.id] = role;
        open[role] -= 1;
      }
    }
    for (const m of free) planned[m.id] = 'farmer';

    const fellers = MEMBERS.filter((id) => planned[id] === 'feller').length;
    const wood = chooseWood(sight, currentWood, fellers);
    const pit = needs.pit;
    // Each farmer to a field of the year's plan: those already on a field of it stay, the others fill what is open;
    // one left over goes to the first field.
    const fieldOf = new Map<MemberId, RtPoint>();
    const plan = this.memory.fields;
    const room = new Map(plan.map((p, k) => [k, p.farmers]));
    const at = (point: RtPoint | null) => plan.findIndex((p) => point !== null && p.point.x === point.x && p.point.y === point.y);
    // Members on an errand last: a field's place goes first to a farmer who is free to work it.
    const farmerIds = v.members.filter((m) => planned[m.id] === 'farmer').sort((a, b) => Number(busy.has(a.id)) - Number(busy.has(b.id)));
    for (const m of farmerIds) {
      const k = m.role === 'farmer' ? at(m.zone) : -1;
      if (k >= 0 && (room.get(k) ?? 0) > 0) {
        fieldOf.set(m.id, plan[k]!.point);
        room.set(k, (room.get(k) ?? 0) - 1);
      }
    }
    for (const m of farmerIds) {
      if (fieldOf.has(m.id)) continue;
      const k = plan.findIndex((_, i) => (room.get(i) ?? 0) > 0);
      const target = plan[k >= 0 ? k : 0];
      if (k >= 0) room.set(k, (room.get(k) ?? 0) - 1);
      fieldOf.set(m.id, target ? target.point : rt.centreOf(sight.map.home));
    }
    // P4 of the fourth pass: pitch workers waited for raw tar while it lay on piles at the pit (the hauler's rule fetches
    // logs first until the coating is next; measured: the middle campaign of the third pass, raw tar on piles of 140 to
    // 330 from year 4 to 16, pitch workers waiting 37 % of their time). A player gives one hauler a zone at the pit (a
    // zone may say where from: rules section 4) while pitch workers are planned and raw tar is to be hauled from it
    // (`Needs.tarFrom`: where the raw tar lies): the hauler who has it already, else the last hauler in the family's
    // order.
    const haulers = MEMBERS.filter((id) => planned[id] === 'hauler' && !busy.has(id));
    const pitPoint = needs.tarFrom === null ? null : rt.centreOf(needs.tarFrom);
    const atPit = (m: RtViewMember | undefined) => m?.zone !== null && m?.zone !== undefined && pitPoint !== null && m.zone.x === pitPoint.x && m.zone.y === pitPoint.y;
    const tarHauler =
      pitPoint !== null && needs.tarHaul > 0 && MEMBERS.some((id) => planned[id] === 'pitch_worker')
        ? (haulers.find((id) => atPit(v.members.find((m) => m.id === id))) ?? (haulers.length > 1 || (needs.work.hauler ?? 0) - needs.tarHaul <= 0 ? haulers[haulers.length - 1] : undefined))
        : undefined;
    const zoneFor = (role: RtRoleId, id: MemberId): RtPoint | null | undefined => {
      if (role === 'hauler') return id === tarHauler ? pitPoint : undefined;
      if (role === 'feller') return wood;
      if (role === 'farmer') return fieldOf.get(id) ?? (plan[0]?.point ?? null);
      if (role === 'tar_gatherer') return pit === null ? null : rt.centreOf(pit);
      return undefined;
    };
    const actions: RtAction[] = [];
    for (const m of v.members) {
      let role = planned[m.id];
      const zone = zoneFor(role, m.id);
      // A role that needs a place and has none known now is not given: the member hews instead (work at the site).
      if (zone === null) role = 'hewer';
      const point = zoneFor(role, m.id);
      const same = (a: RtPoint | null, b: RtPoint | null | undefined) => (b === undefined ? true : a !== null && b !== null && a.x === b.x && a.y === b.y);
      const regive = m.recalled && m.place === sight.map.home;
      // A hauler who no longer hauls the raw tar loses the zone at the pit.
      const unzone = role === 'hauler' && point === undefined && m.role === 'hauler' && m.zone !== null;
      if (unzone && !busy.has(m.id) && !held.has(m.id)) {
        actions.push({ type: 'set_zone', member: m.id, zone: null });
        continue;
      }
      if (m.role === role && same(m.zone, point) && !regive) continue;
      if (busy.has(m.id) || held.has(m.id)) continue;
      if (m.role === role && point && !regive) actions.push({ type: 'set_zone', member: m.id, zone: point });
      else actions.push(point ? { type: 'set_role', member: m.id, role, zone: point } : { type: 'set_role', member: m.id, role });
      planned[m.id] = role;
    }
    return { actions, planned };
  }
}

/**
 * Where to explore: the edge of the explored land where one `explore` order shows the most land not yet seen (the
 * hexes within EXPLORE_REACH_MM of the point that are not explored: their place is all the player knows of them) for
 * the walk there and back. The point is the centre of an unexplored hex next to explored land; the first that the
 * interface accepts (`checkOrder`) without asking for the yes into a `threatened` region is taken.
 */
function exploreTarget(sight: Sight, input: PolicyInput): RtPoint | null {
  const map = sight.map;
  const candidates: { point: RtPoint; score: number; hex: number }[] = [];
  for (let hex = 0; hex < map.hexes.length; hex++) {
    if (sight.explored(hex)) continue;
    const from = neighbours(hex).filter((n) => sight.explored(n));
    if (from.length === 0) continue;
    const ticks = Math.min(...from.map((n) => sight.ticks(map.home, n) ?? Infinity));
    if (ticks === Infinity) continue;
    const point = rt.centreOf(hex);
    let unseen = 0;
    for (let h = 0; h < map.hexes.length; h++) if (!sight.explored(h) && sight.within(h, point, RULES.EXPLORE_REACH_MM)) unseen += 1;
    candidates.push({ point, hex, score: unseen / (2 * ticks + 1) });
  }
  candidates.sort((a, b) => b.score - a.score || a.hex - b.hex);
  for (const c of candidates.slice(0, 12)) {
    const check = input.checkOrder(ERRAND_RUNNER, { kind: 'explore', x: c.point.x, y: c.point.y });
    if (check.ok && !check.notes.includes('region_threatened')) return c.point;
  }
  return null;
}

/**
 * The skill in focus (tier 1 section 6). First what the build needs soon: the skill of the current stage and of the
 * next, each after the skill it requires; `tar_boiling` once a member gathers tar (pitch workers and the haul of raw
 * tar wait for it); `hull_coating` once a member boils (it is learned only by boiling and coating); `field_care` and `food_drying` once the compartments are current or next (food goes into the ark
 * after them). Then what speeds the most work: `felling_craft`, `log_sledges`, `field_care`, `store_keeping` once
 * storing has begun; then the later stages' skills in their order. Of these, the first that can be the focus and whose
 * practice task some member does in the plan (learning counts time at that work); if none is practised, the first
 * that can be the focus.
 */
function planFocus(sight: Sight, planned: Record<MemberId, RtRoleId>): RtAction[] {
  const v = sight.view;
  const info = new Map(v.skills.map((s) => [s.skill, s]));
  const order: SkillId[] = [];
  const push = (skill: SkillId) => {
    const s = info.get(skill);
    if (!s || s.learned || order.includes(skill)) return;
    if (s.requires) push(s.requires);
    order.push(skill);
  };
  const open = v.stages.filter((s) => !s.finished);
  const k = open.findIndex((s) => s.current);
  for (const s of open.slice(Math.max(0, k), Math.max(0, k) + 2)) push(s.skill);
  const roles = Object.values(planned);
  if (roles.includes('tar_gatherer')) push('tar_boiling');
  // `hull_coating` is learned by boiling and coating, and the coating cannot begin without it: learned while pitch
  // workers still boil, or the ark can wait at the coating with all its pitch boiled and nobody practising it
  // (measured: seed 1 with faster walking and work, compartments finished in year 37, pitch 481 in stock, the focus
  // on `store_keeping`, and no coating in the 23 years after).
  if (roles.includes('pitch_worker')) push('hull_coating');
  if (open.slice(Math.max(0, k), Math.max(0, k) + 2).some((s) => s.stage === 'compartments')) push('food_drying');
  for (const skill of ['felling_craft', 'log_sledges', 'field_care'] as const) push(skill);
  if (storingAllowed(sight)) push('store_keeping');
  for (const s of open) push(s.skill);
  push('food_drying');
  push('store_keeping');
  const tasks = new Set<TaskId>(roles.flatMap((r) => ROLE_TASKS[r]));
  const can = order.filter((s) => info.get(s)?.canFocus);
  const pick = can.find((s) => SKILL_PRACTICE[s].some((t) => tasks.has(t))) ?? can[0] ?? null;
  return pick !== null && pick !== v.focus ? [{ type: 'set_focus', skill: pick }] : [];
}

/** The careful player as a policy: a new memory for each campaign. */
export const CAREFUL: PolicyDef = {
  name: 'reference',
  description:
    'The careful player: the design as commanded, the routine arranged, roles by need, every alert answered with a recall, the smith before tools are low, a warning once a year.',
  make() {
    const player = new Player();
    return (input) => player.decide(input);
  },
};

/** A careless policy: the careful player with one rule changed until its failure, and the careful player from its restore point on. */
function careless(name: string, rule: Careless, description: string): PolicyDef {
  return {
    name,
    description,
    expects: CARELESS_FAILURE[rule],
    make() {
      const player = new Player(rule);
      return (input) => player.decide(input);
    },
  };
}

/**
 * The careless policies of rules section 19 ("a design that cuts corners, an alert ignored, no worship evening, too few
 * farmers"): each reaches its failure, and from the restore point on plays as the careful player.
 */
export const CARELESS: readonly PolicyDef[] = [
  careless('careless_design', 'design', 'The hull with its corners cut (every parameter of the section off the commanded value) until the frame is checked: design_mismatch.'),
  careless('ignore_threat', 'threat', 'No alert answered: nobody recalled, and everybody an alert lists left as they are: member_in_danger.'),
  careless('no_worship', 'worship', 'The worship evening never arranged (rest days on): unity_lost.'),
  careless('few_farmers', 'farmers', 'One farmer on one field, whatever the year needs: food_out.'),
];

export const POLICIES: readonly PolicyDef[] = [CAREFUL, ...CARELESS];

/** The policy's parts, for the unit tests and the harness's own checks. */
export const internals = {
  Sight,
  planComfort,
  buildYearsLeft,
  seasonFelling: (fellers: number) => Math.max(1, fellers) * seasonWork('fell') * RULES.FELL_FACTOR,
  woodLand: (sight: Sight, point: RtPoint) => woodZone(sight, point).land,
  workLeft,
  apportion,
  planFarming,
  fieldPoints,
  chooseWood,
  choosePit,
  foodAfter,
  yearNeed,
  planDesign,
  planRecall,
  heldMembers,
  cutValues,
};
