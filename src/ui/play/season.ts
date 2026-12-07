/** "This season": the worship evening, rest and the skill in focus; the plan's lines in words; and the round button that ends the season. */
import { t } from '../../i18n/index.ts';
import { forecastNotes, lineText, memberKey, orderKey, prepareTopicKeys, refusalKey, skillKey, unityHintKey, worshipFormatKey } from '../../i18n/keys.ts';
import type { TextKey } from '../../i18n/index.ts';
import { MEMBERS, PREPARE_TOPICS, WORSHIP_FORMATS } from '../../sim/index.ts';
import type { MemberId, Output, PlayerView, PrepareTopic, SkillId, WorshipFormat } from '../../sim/index.ts';
import { missingLine } from '../design/missing.ts';
import { button, h, select } from '../dom.ts';
import { createCheckMark } from '../mark.ts';
import type { Ctx } from './ctx.ts';
import { glyph } from './glyphs.ts';
import { endangered as endangeredBy, endLabel, idleMembers, shownAmount } from './logic.ts';

const OUTPUT_KEYS: Readonly<Record<Output['unit'], TextKey>> = {
  logs: 'ui.plan.output.logs',
  raw_tar: 'ui.plan.output.raw_tar',
  beams: 'ui.plan.output.beams',
  pitch: 'ui.plan.output.pitch',
  food: 'ui.plan.output.food',
  sown: 'ui.plan.output.sown',
  tended: 'ui.plan.output.tended',
  hexes: 'ui.plan.output.hexes',
  sets: 'ui.plan.output.sets',
  none: 'ui.plan.output.none',
};

export const endangered = (ctx: Ctx, member: MemberId): boolean => endangeredBy(ctx.host.plan(), (hex) => ctx.host.isThreatened(hex), member);

function switchButton(text: string, on: boolean, focus: string, onToggle: (next: boolean) => void): HTMLButtonElement {
  const node = button(text, () => onToggle(!on), { className: 'btn switch', focus, pressed: on });
  node.setAttribute('role', 'switch');
  node.removeAttribute('aria-pressed');
  node.setAttribute('aria-checked', String(on));
  node.append(h('span', 'switch-state', t(on ? 'ui.plan.on' : 'ui.plan.off')));
  return node;
}

function fieldOf(labelText: string, control: HTMLElement): HTMLElement {
  const wrap = h('div', 'field');
  const label = h('label', 'field-label', labelText);
  label.htmlFor = control.id;
  wrap.append(label, control);
  return wrap;
}

/** Gives every member the order of the last season, where it is still possible. */
async function sameAsLast(ctx: Ctx): Promise<void> {
  const last = ctx.host.lastPlan();
  if (!last) return;
  let given = false;
  for (const member of MEMBERS) {
    const order = last.orders[member];
    if (!order) continue;
    const check = ctx.host.checkOrder(member, order);
    if (check?.ok) given = (await ctx.host.dispatch({ type: 'set_order', member, order })).ok || given;
  }
  // However many orders were copied, there is one stroke.
  if (given) ctx.sound('sound.order_given');
  ctx.ui.notice = null;
  ctx.render();
}

/** The controls of the season: the evening and its mark, rest, talk and comfort where they can be chosen, the skill in focus, "same as last season". */
export function buildSeasonCard(ctx: Ctx, bare = false): HTMLElement {
  const { host } = ctx;
  const plan = host.plan();
  const box = h('div', bare ? 'season-controls' : 'frame hud-season season-controls');
  if (!bare) {
    const band = h('div', 'frame-head');
    band.append(h('h2', 'hud-h', t('ui.hud.this_season')));
    box.append(band);
  }
  const body = h('div', 'frame-body');
  body.append(button(t('ui.plan.same_as_last'), () => void sameAsLast(ctx), { className: 'btn', focus: 'same-as-last', disabled: host.lastPlan() === null }));
  const mark = createCheckMark('worship.formats');
  const formats: readonly (WorshipFormat | 'none')[] = ['none', ...WORSHIP_FORMATS];
  const worship = fieldOf(
    t('ui.plan.worship_label'),
    select(
      'worship-format',
      formats.map((format) => ({ value: format, text: format === 'none' ? t('ui.plan.worship_none') : t(worshipFormatKey(format)) })),
      plan.worship,
      (format) => void ctx.act({ type: 'set_worship', format, topic: format === 'prepare' ? (plan.prepareTopic ?? PREPARE_TOPICS[0]) : null }),
    ),
  );
  if (mark) worship.append(mark);
  body.append(worship);
  if (plan.worship === 'prepare') {
    body.append(
      fieldOf(
        t('ui.plan.topic_label'),
        select(
          'worship-topic',
          PREPARE_TOPICS.map((topic) => ({ value: topic, text: t(prepareTopicKeys(topic).title) })),
          plan.prepareTopic ?? PREPARE_TOPICS[0],
          (topic: PrepareTopic) => void ctx.act({ type: 'set_worship', format: 'prepare', topic }),
        ),
      ),
    );
  }
  body.append(switchButton(t('ui.plan.rest'), plan.rest, 'rest', (on) => void ctx.act({ type: 'set_rest', on })));
  if (host.talkPossible() === true) body.append(switchButton(t('ui.plan.talk'), plan.talk, 'talk', (on) => void ctx.act({ type: 'set_talk', on })));
  if (host.comfortPossible() === true) body.append(switchButton(t('ui.plan.comfort'), plan.comfort, 'comfort', (on) => void ctx.act({ type: 'set_comfort', on })));
  const skills = (host.skillStatus() ?? []).filter((skill) => skill.canFocus || skill.skill === plan.focusSkill);
  if (skills.length > 0) {
    const options: { value: SkillId | 'none'; text: string }[] = [{ value: 'none', text: t('ui.plan.focus_none') }];
    for (const skill of skills) options.push({ value: skill.skill, text: t(skillKey(skill.skill)) });
    body.append(fieldOf(t('ui.plan.focus_label'), select('focus-skill', options, plan.focusSkill ?? 'none', (value) => void ctx.act({ type: 'set_focus', skill: value === 'none' ? null : value }))));
  }
  box.append(body);
  return box;
}

/**
 * Everything the plan and the forecast say, in words: what puts the family's unity at risk first (no evening, no rest), then a
 * member who would end the season in a threatened region, the notes (food, worn tools, the stage waiting for its design, several
 * of them warning unprepared, how long the building takes), the orders that are refused, and what each order is expected to give.
 */
export function buildPlanLines(ctx: Ctx, view: PlayerView): HTMLElement {
  const { host } = ctx;
  const plan = host.plan();
  const box = h('section', 'frame hud-plan');
  box.setAttribute('aria-label', t('ui.hud.plan_label'));
  const band = h('div', 'frame-head');
  band.append(h('h2', 'hud-h', t('ui.plan.forecast')));
  const list = h('ul', 'facts');
  list.dataset['scroll'] = 'plan-lines';
  if (plan.worship === 'none') list.append(h('li', 'fact fact-risk', t('ui.forecast.no_worship')));
  if (!plan.rest) list.append(h('li', 'fact fact-risk', t('ui.forecast.no_rest')));
  // A skill could be learned and none is in focus: said in a line of its own (the skill in focus stays from season to season until it is learned or changed: decision 123).
  if (plan.focusSkill === null && (host.skillStatus() ?? []).some((info) => info.canFocus)) list.append(h('li', 'fact fact-focus', t('ui.forecast.no_focus')));
  // Where unity is not at its best, the advice that goes with its word (a word and a hint, never a number).
  if (view.unity !== 'close') list.append(h('li', 'fact fact-unity', t(unityHintKey(view.unity))));
  for (const member of MEMBERS) if (endangered(ctx, member)) list.append(h('li', 'fact fact-danger', t('ui.plan.confirm_danger', { member: t(memberKey(member)) })));
  const needed = missingLine(view.designMissing, { one: 'ui.plan.design_needed', two: 'ui.plan.design_needed_two' });
  if (needed !== null) list.append(h('li', 'fact fact-design', needed));
  const forecast = host.forecast();
  if (forecast) {
    for (const note of forecastNotes(forecast)) {
      // What the design still lacks is said once in this list (the line above), not twice.
      if (needed !== null && note.key.startsWith('ui.forecast.stage_needs_design')) continue;
      list.append(h('li', 'fact', lineText(note)));
    }
    for (const refused of forecast.refused) {
      list.append(h('li', 'fact fact-refused', t('ui.plan.refused', { member: t(memberKey(refused.member)), reason: t(refusalKey(refused.reason)) })));
    }
    let any = false;
    for (const output of forecast.outputs) {
      if (output.task === 'stay') continue;
      any = true;
      list.append(h('li', 'fact fact-output', t(OUTPUT_KEYS[output.unit], { member: t(memberKey(output.member)), task: t(orderKey(output.task)), amount: shownAmount(output.amount) })));
    }
    if (!any) list.append(h('li', 'fact', t('ui.plan.forecast_nothing')));
  }
  box.append(band, list);
  return box;
}

/** The question before a season ends with members without an order, or in danger. */
function buildConfirm(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui } = ctx;
  const plan = ctx.host.plan();
  const idle = idleMembers(plan).length;
  const needed = missingLine(view.designMissing, { one: 'ui.plan.design_needed', two: 'ui.plan.design_needed_two' });
  const box = h('section', 'frame hud-confirm');
  box.setAttribute('role', 'region');
  const body = h('div', 'frame-body');
  body.dataset['scroll'] = 'confirm';
  if (idle > 0) body.append(h('p', 'foot-text', t('ui.plan.confirm_idle', { count: idle })));
  if (needed !== null) body.append(h('p', 'foot-text', needed));
  if (plan.worship === 'none') body.append(h('p', 'foot-text', t('ui.forecast.no_worship')));
  for (const member of MEMBERS) if (endangered(ctx, member)) body.append(h('p', 'foot-text', t('ui.plan.confirm_danger', { member: t(memberKey(member)) })));
  const row = h('div', 'row');
  row.append(
    button(t('ui.plan.end_anyway'), () => void ctx.act({ type: 'end_season' }), { className: 'btn btn-primary', focus: 'end-season' }),
    button(t('ui.plan.keep_planning'), () => {
      ui.confirmEnd = false;
      ctx.render();
    }, { focus: 'keep-planning' }),
  );
  // The way to what is still open stands beside ending anyway.
  if (needed !== null) row.append(button(t('ui.plan.open_design'), () => ctx.openScreen('design'), { focus: 'confirm-design' }));
  if (plan.worship === 'none') {
    row.append(
      button(t('ui.plan.choose_evening'), () => {
        ui.confirmEnd = false;
        // Where "this season" is folded into a card, the card opens with the evening's choice in view.
        if (ctx.layout !== 'full') ui.popover = 'season';
        ctx.render();
        document.querySelector<HTMLElement>('[data-focus="worship-format"]')?.focus({ preventScroll: true });
      }, { focus: 'confirm-evening' }),
    );
  }
  body.append(row);
  box.append(body);
  return box;
}

/** The round button that ends the season, with what is still to do on its label; or the question, while it is asked. */
export function buildEnd(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, host } = ctx;
  if (ui.confirmEnd) return buildConfirm(ctx, view);
  const state = endLabel(host.plan(), view.designMissing);
  const text =
    state.kind === 'idle' ? t('ui.hud.end_idle', { count: state.count }) : state.kind === 'design' ? t('ui.hud.end_design') : state.kind === 'worship' ? t('ui.hud.end_worship') : t('ui.plan.end_season');
  const node = h('button', `hud-end${state.kind === 'ready' ? ' is-ready' : ''}`);
  node.type = 'button';
  node.dataset['focus'] = 'end-season';
  node.dataset['state'] = state.kind;
  node.append(h('span', 'label', text), h('span', 'disc'));
  node.querySelector('.disc')?.append(glyph('turn'));
  node.addEventListener('click', () => {
    // Whenever the label names something still to do, or a member would end in a threatened region, a press asks first.
    if (state.kind !== 'ready' || MEMBERS.some((member) => endangered(ctx, member))) {
      ui.confirmEnd = true;
      // The question takes the card's place: a card that hangs from the strip would cover its buttons.
      ui.popover = null;
      ctx.render();
    } else void ctx.act({ type: 'end_season' });
  });
  return node;
}
