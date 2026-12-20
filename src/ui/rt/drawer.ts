/**
 * The drawer: everybody's work at a glance (role and place, each with its member), and the standing routine (rules section 7): which
 * ways of holding the worship evening take turns, whether rest days are kept, which evening comes next, when the family next comes home,
 * where the coming home stands, and the word when rest is not kept. Talking a disagreement through and comforting one another stand here
 * too, where the view offers them. Under the evening's switches, above comforting and above the rest switch, the line of decision 204 (`stay.ts`). A card that scrolls inside itself; built when the routine changed, its lines kept current in place.
 */
import { t } from '../../i18n/index.ts';
import { memberKey, prepareTopicKeys, seasonKey, worshipFormatKey } from '../../i18n/keys.ts';
import { rtGatheringKey, rtRoleKey, rtStayKey } from '../../i18n/rt-keys.ts';
import { MEMBERS, PREPARE_TOPICS, rt, WORSHIP_FORMATS } from '../../sim/index.ts';
import type { RtView, RtWorship } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { createCheckMark } from '../mark.ts';
import type { RtCtx } from './ctx.ts';
import { say } from './keys.ts';
import { workPlace } from './places.ts';
import type { Live, SideContent } from './side.ts';
import { setText } from './strip.ts';

/** Every way of holding the evening the player can add to the rotation: each format, and preparing once for each topic. */
const OPTIONS: readonly RtWorship[] = WORSHIP_FORMATS.flatMap<RtWorship>((format) => (format === 'prepare' ? PREPARE_TOPICS.map((topic) => ({ format, topic })) : [{ format, topic: null }]));

const same = (a: RtWorship, b: RtWorship): boolean => a.format === b.format && a.topic === b.topic;

function worshipText(entry: RtWorship): string {
  const format = t(worshipFormatKey(entry.format));
  return entry.topic ? t('ui.rt.drawer.prepare_option', { format, topic: t(prepareTopicKeys(entry.topic).title) }) : format;
}

/** The drawer's key: rebuilt when the rotation or the rest days changed. */
export function drawerKey(view: RtView): string {
  return `drawer|${JSON.stringify(view.routine.rotation)}|${view.routine.rest}`;
}

export function buildDrawer(ctx: RtCtx, view: RtView): SideContent {
  const live: Live[] = [];
  const head = h('div', 'frame-head rt-side-head');
  const title = h('h2', 'hud-h', t('ui.rt.drawer.title'));
  title.tabIndex = -1;
  title.dataset['focus'] = 'side-title';
  head.append(title, button(t('ui.rt.panel.close'), () => ctx.close(() => (ctx.ui.side = null)), { className: 'btn rt-close', focus: 'side-close' }));
  const body = h('div', 'rt-side-body');
  body.dataset['scroll'] = 'drawer';

  // ---- Who works where.
  const zones = h('section', 'rt-section');
  zones.append(h('h3', 'rt-section-h', t('ui.rt.drawer.zones')));
  const list = h('dl', 'rt-zones');
  for (const member of MEMBERS) {
    const line = h('dd');
    const role = h('span', 'rt-zone-role');
    const place = h('span', 'rt-zone-place');
    line.append(role, place);
    list.append(h('dt', undefined, t(memberKey(member))), line);
    live.push((v) => {
      const m = v.members.find((x) => x.id === member);
      if (!m) return;
      setText(role, t(rtRoleKey(m.role)));
      setText(place, say(workPlace(m.role, m.zone)));
    });
  }
  zones.append(list);

  // ---- The standing routine.
  const routine = h('section', 'rt-section');
  routine.append(h('h3', 'rt-section-h', t('ui.rt.drawer.routine')));
  const worship = h('div', 'rt-worship');
  worship.setAttribute('role', 'group');
  worship.setAttribute('aria-label', t('ui.rt.drawer.worship'));
  const worshipHead = h('h4', 'rt-sub-h', t('ui.rt.drawer.worship'));
  // The ways of holding the evening are a content item (`worship.formats`): its mark while it is not yet checked, as the turn page's plan has it.
  const worshipMark = createCheckMark('worship.formats');
  if (worshipMark) worshipHead.append(' ', worshipMark);
  worship.append(worshipHead);
  const rotation = view.routine.rotation;
  const choices = h('div', 'rt-choices');
  const toggles: HTMLElement[] = [];
  for (const option of OPTIONS) {
    const on = rotation.some((entry) => same(entry, option));
    const toggle = (): void => {
      const next = on ? rotation.filter((entry) => !same(entry, option)) : [...rotation, option];
      void ctx.act({ type: 'set_worship', rotation: next });
    };
    const node = button('', toggle, { className: 'btn rt-choice rt-toggle', focus: `worship:${option.format}:${option.topic ?? '-'}`, pressed: on });
    node.append(h('b', 'rt-choice-word', worshipText(option)), h('small', 'rt-choice-note', t(on ? 'ui.plan.on' : 'ui.plan.off')));
    choices.append(node);
    toggles.push(node);
  }
  worship.append(choices);
  if (!view.routine.arranged) worship.append(h('p', 'rt-warning', t('ui.rt.drawer.worship_none')));
  const next = h('p', 'rt-next-evening');
  const due = h('p', 'rt-next-home');
  const stay = h('p', 'rt-stay');
  worship.append(next, due, stay);
  // Decision 204: while arranging the evening would call the family home, what the stay would keep them from, last in the group (stay.ts).
  const evening = ctx.stay?.line('evening', toggles);
  if (evening) worship.append(evening);
  live.push((v) => {
    const entry = v.routine.next;
    next.hidden = entry === null;
    setText(next, entry ? t('ui.rt.drawer.next_evening', { format: worshipText(entry) }) : '');
    const tick = v.routine.dueSeason * rt.SEASON_TICKS;
    setText(due, t('ui.rt.drawer.next_coming_home', { year: rt.yearOfTick(tick), season: t(seasonKey(rt.seasonOfTick(tick))) }));
    const key = rtStayKey(v.routine.stay);
    stay.hidden = key === null;
    setText(stay, key ? t(key) : '');
  });

  const rest = h('div', 'rt-rest');
  rest.append(h('h4', 'rt-sub-h', t('ui.rt.drawer.rest')));
  const restOn = view.routine.rest;
  const restToggle = button('', () => void ctx.act({ type: 'set_rest', on: !restOn }), { className: 'btn rt-choice rt-toggle', focus: 'rest', pressed: restOn });
  restToggle.append(h('b', 'rt-choice-word', t('ui.rt.drawer.rest')), h('small', 'rt-choice-note', t(restOn ? 'ui.plan.on' : 'ui.plan.off')));
  const neglected = h('p', 'rt-warning', t('ui.rt.drawer.rest_neglected'));
  // Decision 234: while switching the rest days on would call the family home, what the stay would keep them from, directly above the
  // switch (stay.ts); switched on, it goes.
  const restStay = ctx.stay?.line('rest', [restToggle]);
  rest.append(...(restStay ? [restStay] : []), restToggle, neglected);
  live.push((v) => {
    neglected.hidden = !v.routine.restNeglected;
  });
  routine.append(worship, rest);

  // ---- Talking it through, comforting one another.
  const together = h('section', 'rt-section rt-together');
  const talk = button(t('ui.plan.talk'), () => void ctx.act({ type: 'talk' }), { className: 'btn rt-talk', focus: 'drawer-talk' });
  const comfort = button(t('ui.plan.comfort'), () => void ctx.act({ type: 'comfort' }), { className: 'btn rt-comfort', focus: 'drawer-comfort' });
  const talkLine = h('p', 'rt-gathering');
  const comfortLine = h('p', 'rt-gathering');
  // Decision 204: what the stay of comforting one another would keep the family from, directly above its button (stay.ts).
  const comfortStay = ctx.stay?.line('comfort', [comfort]);
  together.append(talk, talkLine, ...(comfortStay ? [comfortStay] : []), comfort, comfortLine);
  live.push((v) => {
    talk.hidden = !v.talkPossible;
    comfort.hidden = !v.comfortPossible;
    const talkKey = v.talk ? rtGatheringKey('talk', v.talk) : null;
    const comfortKey = v.comfort ? rtGatheringKey('comfort', v.comfort) : null;
    talkLine.hidden = talkKey === null;
    comfortLine.hidden = comfortKey === null;
    setText(talkLine, talkKey ? t(talkKey) : '');
    setText(comfortLine, comfortKey ? t(comfortKey) : '');
    together.hidden = talk.hidden && comfort.hidden && talkLine.hidden && comfortLine.hidden;
  });

  body.append(zones, routine, together);
  return { nodes: [head, body], live, label: t('ui.rt.drawer.title') };
}
