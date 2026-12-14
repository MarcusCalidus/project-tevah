/**
 * The food forecast in words (step 29d, docs/rtwp-rules.md sections 8 and 15). The simulation tells it (`view().food`, `RtFoodForecast`);
 * this file only says it, and never works anything out from the stocks of its own. It may say too little and never too much: whether the
 * food lasts is the simulation's `foodLastsToHarvest`, and nothing here rounds towards "it lasts".
 *
 * - The lines (the card of the food stocks and the notice say the same): "lasts until the next harvest", or "won't last", with how many
 *   seasons it does last and, where a crop is expected, how many with the crop. The numbers are seasons, whole. Where the food does not cover
 *   even the meal at this season's end (0 seasons), the line says that, in words of its own.
 * - The notice for food that will not last pauses nothing. It comes when the forecast turns to "won't last" and stands while it does; it
 *   goes by itself when the forecast says "it lasts" again. Dismissed by the player, it stays away until the forecast has said "it lasts" in
 *   between, or a new season has begun and the food still does not last (the lead's reading, step 29d).
 */
import type { RtFoodForecast } from '../../app/rt-interface.ts';
import type { RtView } from '../../sim/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/**
 * What the forecast says: one line where the food lasts, otherwise a line for the food and, where a crop is expected, a line with the crop.
 * Seasons are whole numbers as the simulation counts them; a zero has lines of its own, and where the meal at this season's end is covered
 * neither by the food nor by the food with the crop, the two lines do not say the same twice.
 */
export function foodLines(food: RtFoodForecast): readonly Said[] {
  if (food.foodLastsToHarvest) return [said('ui.forecast.food_lasts')];
  const crop = food.expectedCrop > 0;
  // Not even this season's meal, with or without the crop: the crop's line already says that the meal is not covered, so the first line
  // stops at the harvest (nothing is said twice, nothing true is left out: that food won't last, that a crop is expected, and that it does not help).
  if (food.foodSeasons <= 0 && crop && food.foodSeasonsWithCrop <= 0) return [said('ui.rt.forecast.food_short_lead'), said('ui.rt.forecast.food_short_crop_none')];
  const lines = [food.foodSeasons > 0 ? said('ui.forecast.food_short', { seasons: food.foodSeasons }) : said('ui.rt.forecast.food_short_none')];
  if (crop) lines.push(food.foodSeasonsWithCrop > 0 ? said('ui.forecast.food_short_crop', { seasons: food.foodSeasonsWithCrop }) : said('ui.rt.forecast.food_short_crop_none'));
  return lines;
}

/** The season the game is in, by name and year: a dismissed notice stays away until this changes. */
export const seasonId = (view: Pick<RtView, 'season' | 'year'>): string => `${view.year}:${view.season}`;

/**
 * Whether the notice stands, and what the player's dismissal is after this view: forgotten once the forecast says "it lasts", and forgotten
 * when a new season has begun (the notice stands again if the food still does not last). Pure; the screen keeps the dismissal between views.
 */
export function foodNotice(view: Pick<RtView, 'food' | 'season' | 'year'>, dismissed: string | null): { readonly stands: boolean; readonly dismissed: string | null } {
  if (view.food.foodLastsToHarvest) return { stands: false, dismissed: null };
  const kept = dismissed === seasonId(view) ? dismissed : null;
  return { stands: kept === null, dismissed: kept };
}
