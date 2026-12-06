/** The tracker, top left: what is being built and how far, and what is being learned. A tap opens the design or the skills. */
import { t } from '../../i18n/index.ts';
import { skillKey, stageKey } from '../../i18n/keys.ts';
import type { PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { number } from '../text.ts';
import type { Ctx } from './ctx.ts';
import { glyph } from './glyphs.ts';
import { arkProgress, pebbles } from './ark-progress.ts';
import { stageOf } from './parts.ts';
import { toolPicture } from './tools.ts';
import { stageLine } from './stage-line.ts';

function head(name: Parameters<typeof glyph>[0], text: string): HTMLElement {
  const band = h('div', 'frame-head');
  const title = h('h2', 'hud-h');
  title.append(glyph(name), h('span', undefined, text));
  band.append(title);
  return band;
}

function building(ctx: Ctx, view: PlayerView): HTMLElement {
  const stage = stageOf(view);
  const node = button('', () => ctx.openScreen('design'), { className: 'frame hud-card hud-building', focus: 'building' });
  node.append(head('design', t('ui.hud.building')));
  const body = h('div', 'frame-body');
  if (!stage) {
    body.append(h('p', 'what', t('ui.bar.stage_none')));
  } else if (stage.designMissing.length > 0 || stage.amount === null) {
    // The frame waits for its design: which parts are still to set, and the way to the design screen.
    // Until the hull is set only the plain footprint: the picture tells nothing of the design.
    body.append(arkProgress(t('ui.hud.building'), 0, false), h('p', 'what', stageLine(view)), h('span', 'go', t('ui.plan.open_design')));
  } else {
    body.append(arkProgress(t(stageKey(stage.stage)), stage.amount > 0 ? stage.built / stage.amount : 0, true));
    body.append(h('p', 'what', t(stageKey(stage.stage))));
    body.append(h('p', 'figs', t('ui.hud.stage_figs', { built: Math.floor(stage.built), amount: stage.amount })));
    const forecast = ctx.host.forecast();
    if (forecast) body.append(h('p', 'years', forecast.yearsLeft === null ? t('ui.forecast.years_unknown') : t('ui.forecast.years_left', { years: forecast.yearsLeft })));
  }
  node.append(body);
  return node;
}

function learning(ctx: Ctx): HTMLElement {
  const plan = ctx.host.plan();
  const node = button('', () => ctx.openScreen('skills'), { className: 'frame hud-card hud-learning', focus: 'learning' });
  node.append(head('skills', t('ui.hud.learning')));
  const body = h('div', 'frame-body');
  const info = (ctx.host.skillStatus() ?? []).find((skill) => skill.skill === plan.focusSkill);
  if (!info) {
    body.append(h('p', 'what', t('ui.hud.skill_none_line')));
  } else {
    const row = h('div', 'learn-row');
    const words = h('div', 'learn-words');
    words.append(h('p', 'what', t(skillKey(info.skill))), pebbles(t(skillKey(info.skill)), info.cost > 0 ? info.points / info.cost : 0));
    row.append(toolPicture(info.skill), words);
    body.append(row);
  }
  node.append(body);
  return node;
}

export function buildTracker(ctx: Ctx, view: PlayerView): HTMLElement {
  const tracker = h('div', 'hud-tracker');
  // On the landscape phone, with the longest texts, the two cards scroll inside themselves rather than reach over the family row.
  tracker.dataset['scroll'] = 'tracker';
  tracker.append(building(ctx, view), learning(ctx));
  return tracker;
}

/** Kept for the layout test: the number a stock shows, in the language's own format. */
export const shown = number;
