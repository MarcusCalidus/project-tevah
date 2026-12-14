import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../data/food.ts';
import { FORECAST_MAX_SEASONS } from '../data/forecast.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { SMITH_PRICE } from '../data/tools.ts';
import { SEASONS } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Working } from './draft.ts';
import { cropLeft, foodOnTheWay, storesLoad } from './loops.ts';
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
 *   season's meal). When it arrives is not certain, and food that comes home before it (a crop load)
 *   can make the price payable when the larder alone could not pay it. So each visit under way is
 *   counted as paid at whichever season's end leaves the food lasting least (two visits each by
 *   itself), whatever the larder holds now: the full price where the larder holds it beyond the meal,
 *   and otherwise all of the larder beyond the meal (`afterPrice`). The forecast may say too little;
 *   it never says too much.
 * - Nothing else takes food from home: storing moves it into the stores, which spoil less; learning
 *   `store_keeping` makes both spoil less. Neither is counted, and both leave more food than counted.
 * - Decision 203: storing carries food from the larder to the ark, a load at a time. A load on its way
 *   is neither in the larder nor in the stores, but it is the household's food and goes into one of
 *   them (into the stores at the ark, or back into the larder when its carrier is sent elsewhere): it
 *   is counted as if it were still in the larder, which spoils more than the stores (and a load in
 *   hand spoils not at all) and is eaten first, so the forecast may say a little too little while a
 *   load is carried, never too much, and does not drop while one is on its way. A season's end cannot
 *   eat from a load; but storing takes from the larder only beyond STORE_RESERVE, which is more than a
 *   meal and the smith's price beyond it together, so the larder always holds the meal. Future storing
 *   moves food from the larder into the stores and is not counted, as before.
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
 * The larder after the smith's price `price` may have been paid from it, at the least (step 22c, the
 * review's B1). The engine pays when the member arrives, if the larder then holds the price beyond the
 * season's meal (errands.ts); food that comes home first (a crop load) can make it payable. The food at
 * home that is counted here, `larder`, is never more than the larder then holds, so the price is taken
 * whenever that could happen: in full where the larder holds it beyond the meal, and otherwise down to
 * the meal at the most, which is what is left after a payment that food coming home made possible.
 */
function afterPrice(larder: number, price: number): number {
  return Math.min(larder, Math.max(larder - price, FOOD_PER_SEASON - PRODUCED_MIN));
}

/**
 * The fewest season ends the food lasts from this season's end on, as season.ts eats and spoils it:
 * `crop` comes into the larder before the meal of season end `cropAt` (1 = this one; 0: never), and each
 * visit to the smith under way (`visits`: the prices of the sets it names; a member pays every set they
 * carry at one arrival, two members may pay in different seasons) pays before the meal of whichever
 * season end leaves the food lasting least, or never. Season by season, for every set of visits still to
 * pay, the lowest larder and the lowest stores any order of payments leaves (each by itself, so a little
 * lower than any one order may leave): eating, spoiling and `afterPrice` never give more for less, so
 * the first season end at which one of them runs out is never later than the engine's.
 */
function lastsLeast(w: Working, crop: number, cropAt: number, visits: readonly (readonly number[])[]): number {
  const kept = w.base.learned.includes('store_keeping');
  const all = (1 << visits.length) - 1;
  // By the set of visits still to pay (a bit for each): the larder and the stores before this season end, or null.
  let stocks: ({ larder: number; stores: number } | null)[] = Array.from({ length: all + 1 }, () => null);
  stocks[all] = { larder: w.stock.larder + foodOnTheWay(w.members), stores: w.stock.stores };
  for (let seasons = 0; seasons < FORECAST_MAX_SEASONS; seasons++) {
    const next: ({ larder: number; stores: number } | null)[] = Array.from({ length: all + 1 }, () => null);
    for (let left = 0; left <= all; left++) {
      const at = stocks[left];
      if (!at) continue;
      // Each set of the visits still to pay that pays before this meal, down to none.
      for (let paying = left; ; paying = (paying - 1) & left) {
        let larder = at.larder + (seasons + 1 === cropAt ? crop : 0);
        let stores = at.stores;
        visits.forEach((prices, k) => {
          if (paying & (1 << k)) for (const p of prices) larder = afterPrice(larder, p);
        });
        if (larder + stores < FOOD_PER_SEASON - 1e-9) return seasons;
        const fromLarder = Math.min(FOOD_PER_SEASON, larder);
        larder -= fromLarder;
        stores = Math.max(0, stores - (FOOD_PER_SEASON - fromLarder));
        larder -= larder * (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
        stores -= stores * (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
        const rest = left & ~paying;
        const was = next[rest];
        next[rest] = was ? { larder: Math.min(was.larder, larder), stores: Math.min(was.stores, stores) } : { larder, stores };
        if (paying === 0) break;
      }
    }
    stocks = next;
  }
  return FORECAST_MAX_SEASONS;
}

/** Every visit to the smith under way, with a price for each set it names, not paid yet (it is paid on arrival: rules section 6). */
export function smithPrices(w: Pick<Working, 'members'>): number[][] {
  return w.members.flatMap((m) => {
    const e = m.order;
    if (!e || e.order.kind !== 'visit_smith' || (e.stage !== 'waiting' && e.stage !== 'going')) return [];
    return [e.order.sets.map(() => SMITH_PRICE)];
  });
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
  // The crop being carried home; food carried from the larder to the stores (decision 203) is no crop.
  const carried = w.members.reduce((sum, m) => sum + (m.load?.cargo === 'food' && !storesLoad(m) ? m.load.amount : 0), 0);
  const expectedCrop = growing + bundled + carried;
  const price = smithPrices(w);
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
