import { STORES_TARGET } from '../data/food.ts';
import { SKILL_DEFS } from '../data/skills.ts';
import { STAGE_EPSILON } from '../data/stages.ts';
import { DESIGN_SECTIONS, TOOL_SETS } from '../ids.ts';
import type { SectionId, StageId } from '../ids.ts';
import { toolWordOf } from '../work.ts';
import { currentOf, factsOf, isFinished } from './stages.ts';
import type { RtEvent, RtState, TickResult } from './types.ts';

/*
 * Rules section 14, "One tick", steps 3 and 4: after the members' work, stages that are finished are
 * closed, every finished design section is checked, completion is checked; then skills learned and
 * tools worn to a new word are told.
 */

/** The stage the ark waits on and the sections it waits for, or null when it can be worked on (or all is built). */
function waiting(state: Pick<RtState, 'design' | 'built'>): { readonly stage: StageId; readonly missing: readonly SectionId[] } | null {
  const stage = currentOf(state);
  if (stage === null) return null;
  const missing = factsOf(state.design).missing[stage] ?? [];
  return missing.length > 0 ? { stage, missing } : null;
}

/**
 * Steps 3 and 4 of a tick. `before` is the state the tick began with, `after` the state with the
 * members' part done. Returns the state with stages closed and checked, completion, skills learned,
 * and the events told; or the failure `design_mismatch` (the tick ends and nothing of it is kept).
 *
 * - Rules section 10: a stage that reaches its amount (tier 1's tolerance) is finished
 *   (`stage_finished`); so is one a design change finished since the last tick (`finishedUntold`). Every design section that has not passed and whose stages are all finished
 *   is compared with the commission on every tick, so that a design changed so that a stage fell away
 *   is caught too: a match passes (`section_passed`), a difference fails.
 * - When the current stage begins to wait for a design section that is not set, `design_needed` is
 *   told once with the first section missing; also at a campaign's first tick.
 * - Completion (tier 1 section 19): every section passed and the stores at their target (with tier 1's
 *   tolerance): `complete` and its event.
 * - Step 4: the skill in focus is learned when its points reach its cost (`skill_learned`), and the
 *   focus is empty again; a set of tools whose word became `worn` or `blunt` is told (`tools_worn`).
 */
export function closeTick(before: RtState, after: RtState): TickResult {
  const events: RtEvent[] = [];
  const facts = factsOf(after.design);
  for (const stage of facts.list) {
    // Finished in this tick, or by a design change since the last one.
    const told = !isFinished(before, stage) || before.finishedUntold.includes(stage);
    if (isFinished(after, stage) && told) events.push({ id: 'stage_finished', params: { stage } });
  }
  const passed = [...after.passed];
  for (const section of DESIGN_SECTIONS) {
    if (passed.includes(section)) continue;
    const stages = facts.sections[section];
    if (stages.length === 0 || !stages.every((st) => isFinished(after, st))) continue;
    if (!facts.matches[section]) return { ok: false, failure: { id: 'design_mismatch', params: { section } } };
    passed.push(section);
    events.push({ id: 'section_passed', params: { section } });
  }
  const waits = waiting(after);
  if (waits && (before.tick === 0 || waiting(before) === null)) events.push({ id: 'design_needed', params: { stage: waits.stage, section: waits.missing[0] as SectionId } });
  let complete = after.complete;
  if (!complete && DESIGN_SECTIONS.every((sec) => passed.includes(sec)) && after.stock.stores >= STORES_TARGET - STAGE_EPSILON) {
    complete = true;
    events.push({ id: 'complete', params: {} });
  }
  // Step 4.
  let { learned, focus } = after;
  if (focus !== null && after.skillPoints[focus] >= SKILL_DEFS[focus].cost) {
    events.push({ id: 'skill_learned', params: { skill: focus } });
    learned = [...learned, focus];
    focus = null;
  }
  for (const set of TOOL_SETS) {
    const word = toolWordOf(after.tools[set]);
    if (word !== 'sharp' && word !== toolWordOf(before.tools[set])) events.push({ id: 'tools_worn', params: { set, condition: word } });
  }
  // Only what changed is new; the rest stays shared with the state the core froze.
  const changed = passed.length !== after.passed.length;
  const finishedUntold = after.finishedUntold.length > 0 ? [] : after.finishedUntold;
  return { ok: true, state: { ...after, passed: changed ? passed : after.passed, complete, learned, focus, finishedUntold }, events };
}
