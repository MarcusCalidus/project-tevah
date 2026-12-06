/** The plan: eight members and their orders, the worship evening, rest, the forecast, and the end of the season. */
import { t } from '../../i18n/index.ts';
import { forecastNotes, lineText, memberKey, orderKey, prepareTopicKeys, refusalKey, seasonKey, skillKey, worshipFormatKey } from '../../i18n/keys.ts';
import type { TextKey } from '../../i18n/index.ts';
import { MEMBERS, PREPARE_TOPICS, WORSHIP_FORMATS, getMap } from '../../sim/index.ts';
import type { MemberId, Output, PlayerView, PrepareTopic, SkillId, WorshipFormat } from '../../sim/index.ts';
import { button, h, select } from '../dom.ts';
import { missingLine } from '../design/missing.ts';
import { createCheckMark } from '../mark.ts';
import type { Ctx } from './ctx.ts';
import { endangered as endangeredBy, idleMembers, orderHex, shownAmount, suggestedPlaces } from './logic.ts';
import { orderText, placeText } from './places.ts';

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

const endangered = (ctx: Ctx, member: MemberId): boolean => endangeredBy(ctx.host.plan(), (hex) => ctx.host.isThreatened(hex), member);

function memberRows(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, host } = ctx;
  const plan = host.plan();
  const list = h('div', 'stack members');
  const map = getMap();
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    const open = ui.expanded === member;
    const row = button('', () => {
      ui.expanded = open ? null : member;
      ui.member = member;
      ui.notice = null;
      ctx.render();
    }, { className: 'btn member-row', focus: `plan:${member}`, pressed: open });
    row.removeAttribute('aria-pressed');
    row.setAttribute('aria-expanded', String(open));
    row.dataset['member'] = member;
    row.append(h('span', 'member-name', t(memberKey(member))), h('span', 'member-order', order ? orderText(view, order) : t('ui.plan.no_order')));
    if (endangered(ctx, member)) row.append(h('span', 'order-detail order-warning', t('ui.hex.threatened_note')));
    list.append(row);
    if (!open) continue;

    const detail = h('div', 'member-detail');
    const actions = h('div', 'row');
    actions.append(button(t('ui.plan.choose_on_map'), () => ctx.startPicking(member), { focus: `pick:${member}` }));
    const hex = orderHex(order);
    if (hex !== null) actions.append(button(t('ui.plan.show_on_map'), () => ctx.showOnMap(hex), { focus: `show:${member}` }));
    if (order) actions.append(button(t('ui.plan.clear_order'), () => void ctx.act({ type: 'clear_order', member }), { focus: `clear:${member}` }));
    detail.append(actions);
    const places = suggestedPlaces(plan, host.lastPlan(), member, [map.ark, map.home]);
    if (places.length > 0) {
      detail.append(h('p', 'hint', t('ui.plan.suggested')));
      const stack = h('div', 'stack');
      for (const place of places) {
        stack.append(button(placeText(view, place), () => ctx.openHex(place, member), { className: 'btn place-row', focus: `place:${member}:${place}` }));
      }
      detail.append(stack);
    }
    list.append(detail);
  }
  return list;
}

function worshipGroup(ctx: Ctx): HTMLElement {
  const plan = ctx.host.plan();
  const group = h('section', 'group');
  group.append(h('h3', undefined, t('worship.title')));
  const mark = createCheckMark('worship.formats');
  if (mark) group.append(mark);
  const formats: readonly (WorshipFormat | 'none')[] = ['none', ...WORSHIP_FORMATS];
  group.append(
    fieldOf(
      t('ui.plan.worship_label'),
      select(
        'worship-format',
        formats.map((format) => ({ value: format, text: format === 'none' ? t('ui.plan.worship_none') : t(worshipFormatKey(format)) })),
        plan.worship,
        (format) => void ctx.act({ type: 'set_worship', format, topic: format === 'prepare' ? (plan.prepareTopic ?? PREPARE_TOPICS[0]) : null }),
      ),
    ),
  );
  if (plan.worship === 'prepare') {
    group.append(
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
  return group;
}

function settingsGroup(ctx: Ctx): HTMLElement {
  const { host } = ctx;
  const plan = host.plan();
  const group = h('section', 'group');
  group.append(h('h3', undefined, t('ui.plan.settings')));
  group.append(switchButton(t('ui.plan.rest'), plan.rest, 'rest', (on) => void ctx.act({ type: 'set_rest', on })));
  if (host.talkPossible() === true) group.append(switchButton(t('ui.plan.talk'), plan.talk, 'talk', (on) => void ctx.act({ type: 'set_talk', on })));
  if (host.comfortPossible() === true) group.append(switchButton(t('ui.plan.comfort'), plan.comfort, 'comfort', (on) => void ctx.act({ type: 'set_comfort', on })));
  const skills = (host.skillStatus() ?? []).filter((skill) => skill.canFocus || skill.skill === plan.focusSkill);
  if (skills.length > 0) {
    const options: { value: SkillId | 'none'; text: string }[] = [{ value: 'none', text: t('ui.plan.focus_none') }];
    for (const skill of skills) options.push({ value: skill.skill, text: t(skillKey(skill.skill)) });
    group.append(
      fieldOf(
        t('ui.plan.focus_label'),
        select('focus-skill', options, plan.focusSkill ?? 'none', (value) => void ctx.act({ type: 'set_focus', skill: value === 'none' ? null : value })),
      ),
    );
  }
  return group;
}

function forecastGroup(ctx: Ctx): HTMLElement | null {
  const forecast = ctx.host.forecast();
  if (!forecast) return null;
  const group = h('section', 'group forecast');
  group.append(h('h3', undefined, t('ui.plan.forecast')));
  const list = h('ul', 'facts');
  for (const output of forecast.outputs) {
    if (output.task === 'stay') continue;
    list.append(h('li', 'fact', t(OUTPUT_KEYS[output.unit], { member: t(memberKey(output.member)), task: t(orderKey(output.task)), amount: shownAmount(output.amount) })));
  }
  for (const refused of forecast.refused) {
    list.append(h('li', 'fact fact-refused', t('ui.plan.refused', { member: t(memberKey(refused.member)), reason: t(refusalKey(refused.reason)) })));
  }
  if (list.childElementCount === 0) list.append(h('li', 'fact', t('ui.plan.forecast_nothing')));
  group.append(list);
  const notes = h('ul', 'facts');
  // What puts the family's unity at risk comes first: a season without an evening together, or without rest days.
  // Words only, from the plan as it stands; each goes away when the plan has it.
  const plan = ctx.host.plan();
  if (plan.worship === 'none') notes.append(h('li', 'fact fact-risk', t('ui.forecast.no_worship')));
  if (!plan.rest) notes.append(h('li', 'fact fact-risk', t('ui.forecast.no_rest')));
  for (const note of forecastNotes(forecast)) notes.append(h('li', 'fact', lineText(note)));
  group.append(notes);
  return group;
}

/** Gives every member the order of the last season, where it is still possible. */
async function sameAsLast(ctx: Ctx): Promise<void> {
  const last = ctx.host.lastPlan();
  if (!last) return;
  for (const member of MEMBERS) {
    const order = last.orders[member];
    if (!order) continue;
    const check = ctx.host.checkOrder(member, order);
    if (check?.ok) await ctx.host.dispatch({ type: 'set_order', member, order });
  }
  ctx.ui.notice = null;
  ctx.render();
}

export function buildPlanPanel(ctx: Ctx, view: PlayerView): HTMLElement[] {
  const { ui, host } = ctx;
  const head = h('div', 'sheet-head');
  head.append(h('h2', 'sheet-title', t('ui.plan.heading', { season: t(seasonKey(view.season)), year: view.year })));
  if (!ctx.wide || ctx.quiet) head.append(button('×', () => {
    ui.planOpen = false;
    ctx.render();
  }, { className: 'btn btn-close', focus: 'plan-close', label: t('ui.play.close') }));

  const body = h('div', 'sheet-body');
  body.dataset['scroll'] = 'plan';
  const needed = missingLine(view.designMissing, { one: 'ui.plan.design_needed', two: 'ui.plan.design_needed_two' });
  if (needed !== null) {
    const note = h('section', 'group note');
    note.append(h('p', undefined, needed), button(t('ui.plan.open_design'), () => ctx.openScreen('design'), { focus: 'open-design' }));
    body.append(note);
  }
  const rows = h('section', 'group');
  rows.append(h('h3', undefined, t('ui.plan.orders')));
  rows.append(button(t('ui.plan.same_as_last'), () => void sameAsLast(ctx), { className: 'btn', focus: 'same-as-last', disabled: host.lastPlan() === null }));
  rows.append(memberRows(ctx, view));
  body.append(rows, worshipGroup(ctx), settingsGroup(ctx));
  const forecast = forecastGroup(ctx);
  if (forecast) body.append(forecast);

  const foot = h('div', 'sheet-foot');
  const idle = idleMembers(host.plan()).length;
  if (ui.confirmEnd) {
    if (idle > 0) foot.append(h('p', 'foot-text', t('ui.plan.confirm_idle', { count: idle })));
    for (const member of MEMBERS) if (endangered(ctx, member)) foot.append(h('p', 'foot-text', t('ui.plan.confirm_danger', { member: t(memberKey(member)) })));
    const row = h('div', 'row');
    row.append(
      button(t('ui.plan.end_anyway'), () => void ctx.act({ type: 'end_season' }), { className: 'btn btn-primary', focus: 'end-season' }),
      button(t('ui.plan.keep_planning'), () => {
        ui.confirmEnd = false;
        ctx.render();
      }, { focus: 'keep-planning' }),
    );
    foot.append(row);
  } else {
    foot.append(
      button(t('ui.plan.end_season'), () => {
        if (idle > 0 || MEMBERS.some((member) => endangered(ctx, member))) {
          ui.confirmEnd = true;
          ctx.render();
        } else void ctx.act({ type: 'end_season' });
      }, { className: 'btn btn-primary', focus: 'end-season' }),
    );
  }
  return [head, body, foot];
}
