import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../data/food.ts';
import { FORECAST_MAX_SEASONS } from '../data/forecast.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { SMITH_PRICE } from '../data/tools.ts';
import { SEASONS } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Working } from './draft.ts';
import { cropLeft } from './loops.ts';
import { seasonOfTick } from './time.ts';

/*
 * Rules section 8 (step 22c): "The forecast says, as today, whether the food lasts until the next
 * harvest, from the stocks and the fields as they stand." Tier 1's forecast (queries.ts) for the game
 * in real time, worked out from what the player sees (seen.ts) and from nothing hidden. How it reads
 * the points where real time differs from the season engine:
 *
 * - The household's food is the larder and the ark's stores together, eaten at each season's end as
 *   season.ts eats it (8, from the larder first), and spoiling as season.ts spoils it.
 * - Food is food only at home. The crop that is reaped lies bundled at the field and is carried home a
 *   load at a time; a load on its way can be laid back at the field (a recall). So what lasts
 *   (`foodSeasons`, `foodLastsToHarvest`) counts the larder and the stores alone, and the crop not yet
 *   home (still to be reaped, bundled at a field, or carried) is counted only in what the crop is
 *   expected to bring (`expectedCrop`, `foodSeasonsWithCrop`).
 * - "Until the next harvest": as in tier 1, the next harvest brings food in during its season, so the
 *   meal at its end is the crop's to cover: sowing 2 meals, growing 1. In `harvest` the next harvest is
 *   next year's and the meals to cover are this season's end and the three after it (4), as tier 1
 *   counts them; but the crop of the harvest under way counts only once it is home, so at a harvest's
 *   start the food lasts only if the larder and the stores alone cover the year. `fallow` 3.
 * - The smith's price is not food eaten, but a visit to the smith that is under way may still take it
 *   from the larder when the member arrives (rules section 6: only what the larder holds beyond that
 *   season's meal). Where it arrives is not certain, so every set the visit names is counted as paid at
 *   whichever season's end leaves the food lasting least.
 */

/** Rules sections 8 and 17: the food forecast in the player's view, the food part of tier 1's `Forecast`. */
export interface RtFoodForecast {
  /** How many season ends the food at home lasts, counting this one, if no more food came in. */
  readonly foodSeasons: number;
  /** Season ends, counting this one, that the food at home must cover before the next harvest brings food in: sowing 2, growing 1, harvest 4, fallow 3. */
  readonly seasonsToHarvest: number;
  /** Whether the food at home lasts until the next harvest brings food in (`foodSeasons >= seasonsToHarvest`). */
  readonly foodLastsToHarvest: boolean;
  /**
   * The food not yet home that the household's fields are expected to bring: in `sowing` and `growing`
   * the crop of what is sown and tended so far (and `field_care`); in `harvest` the crop still to be
   * reaped; in every season what lies bundled at the fields and what is being carried home.
   */
  readonly expectedCrop: number;
  /**
   * How many season ends the food lasts, counting this one, if the expected crop comes home in time for
   * the meal at the next harvest's end (in `harvest`: at this season's end) and nothing else does.
   */
  readonly foodSeasonsWithCrop: number;
}

/** Season ends, counting this one, before the next harvest brings food in (as queries.ts counts them). */
function seasonsToHarvestOf(tick: number): number {
  const season = seasonOfTick(tick);
  return ((SEASONS.indexOf('harvest') - SEASONS.indexOf(season) + SEASONS.length - 1) % SEASONS.length) + 1;
}

/**
 * Season ends the food lasts from this season's end on, as season.ts eats and spoils it: `crop` comes
 * into the larder before the meal of season end `cropAt` (1 = this one; 0: never), and `price` (the
 * smith's, one entry for each set) is taken from the larder before the meal of season end `paidAt`,
 * each set only if the larder holds it beyond that meal.
 */
function lasts(w: Working, crop: number, cropAt: number, price: readonly number[], paidAt: number): number {
  const kept = w.base.learned.includes('store_keeping');
  let larder = w.stock.larder;
  let stores = w.stock.stores;
  let seasons = 0;
  while (seasons < FORECAST_MAX_SEASONS) {
    if (seasons + 1 === cropAt) larder += crop;
    if (seasons + 1 === paidAt) for (const p of price) if (larder - FOOD_PER_SEASON >= p - PRODUCED_MIN) larder -= p;
    if (larder + stores < FOOD_PER_SEASON - 1e-9) break;
    const fromLarder = Math.min(FOOD_PER_SEASON, larder);
    larder -= fromLarder;
    stores = Math.max(0, stores - (FOOD_PER_SEASON - fromLarder));
    larder -= larder * (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
    stores -= stores * (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
    seasons++;
  }
  return seasons;
}

/** The fewest season ends the food lasts, whichever season's end the smith's price is paid before (none when no visit is under way). */
function lastsLeast(w: Working, crop: number, cropAt: number, price: readonly number[]): number {
  let least = lasts(w, crop, cropAt, [], 0);
  if (price.length === 0) return least;
  for (let at = 1; at <= least + 1; at++) least = Math.min(least, lasts(w, crop, cropAt, price, at));
  return least;
}

/**
 * Rules section 8: the food forecast of the working copy of a seen state (seen.ts), as tier 1's
 * forecast tells it. Pure.
 */
export function foodForecast(w: Working): RtFoodForecast {
  const map = getMap();
  const season = seasonOfTick(w.base.tick);
  const seasonsToHarvest = seasonsToHarvestOf(w.base.tick);
  // The household's fields on explored land (a settlement's are never the household's).
  const fields = w.fields.filter((f) => w.explored[f.hex] === 1 && map.householdFields.includes(f.hex));
  // The crop not yet home: what the fields are expected to give and have not given yet (outside `fallow`,
  // whose crop nobody reaps), what lies bundled, and what is being carried home.
  const growing = season !== 'fallow' ? fields.reduce((sum, f) => sum + cropLeft(w, f), 0) : 0;
  const bundled = fields.reduce((sum, f) => sum + f.bundled, 0);
  const carried = w.members.reduce((sum, m) => sum + (m.load?.cargo === 'food' ? m.load.amount : 0), 0);
  const expectedCrop = growing + bundled + carried;
  // Every set a visit to the smith under way names, not paid yet (it is paid on arrival: rules section 6).
  const price = w.members.flatMap((m) => {
    const e = m.order;
    if (!e || e.order.kind !== 'visit_smith' || (e.stage !== 'waiting' && e.stage !== 'going')) return [];
    return e.order.sets.map(() => SMITH_PRICE);
  });
  const foodSeasons = lastsLeast(w, 0, 0, price);
  const cropAt = season === 'harvest' ? 1 : seasonsToHarvest + 1;
  return {
    foodSeasons,
    seasonsToHarvest,
    foodLastsToHarvest: foodSeasons >= seasonsToHarvest,
    expectedCrop,
    foodSeasonsWithCrop: lastsLeast(w, expectedCrop, cropAt, price),
  };
}
