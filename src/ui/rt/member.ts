/**
 * A member's panel: what the member is doing now (with the errand's progress and why it waits, and the marks in words), the call home
 * while an open alert names the member, every role (the controller's `checkRole` says which can be given and why not, in words), the
 * work zone chosen from the places that fit, the three direct orders with their places, and talking a disagreement through and
 * comforting one another where the view offers them. The controller decides; the panel only asks it and says its answer.
 *
 * The panel is built when what it shows changed (another member, a list opened, a role or a zone given, newly explored land); while time
 * runs only its live lines change, and the places' and roles' refusals are asked again now and then (not on every tick).
 */
import type { RtControllerAction } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { memberKey, regionNameKey, toolConditionKey, toolSetKey } from '../../i18n/keys.ts';
import { rtOrderKindKey, rtOrderRefusalKey, rtOrderStageKey, rtOrderWaitKey, rtRoleHintKey, rtRoleKey, rtRoleRefusalKey } from '../../i18n/rt-keys.ts';
import { getMap, rt, TOOL_SETS } from '../../sim/index.ts';
import type { MemberId, RegionId, RtOrder, RtPoint, RtRoleId, RtView, RtViewMember, ToolSet } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { tileFace } from '../play/parts.ts';
import type { OrderChoice, RtCtx, SideList } from './ctx.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { alertsNaming, doingLine, tileModel, whyLine } from './logic.ts';
import { explorePlaces, roleHasZone, settlementPlaces, workPlace, zoneOptional, zonePlaces } from './places.ts';
import type { Place } from './places.ts';
import type { SideContent } from './side.ts';
import { setText } from './strip.ts';

/** How often, in ticks, the refusals of a list are asked again while time runs (they change with the regions and the ways). */
const RECHECK_TICKS = 30;

const ORDERS: readonly OrderChoice[] = ['explore', 'warn', 'visit_smith'];

/** The region a point lies in. */
const regionAt = (point: RtPoint): RegionId => getMap().hexes[rt.hexAt(point)]?.region ?? 'home_valley';

/** What the side card's key is made of for a member's panel: it is rebuilt when one of these changed. */
export function memberPanelKey(ctx: RtCtx, view: RtView, member: MemberId, list: SideList | null): string {
  const m = view.members.find((x) => x.id === member);
  if (!m) return `member:${member}:gone`;
  const zone = m.zone ? `${m.zone.x},${m.zone.y}` : '-';
  const order = m.order ? `${m.order.kind}:${m.order.settlement ?? '-'}` : '-';
  const explored = list ? view.explored.reduce((sum, x) => sum + x, 0) : 0;
  return `member:${member}|${JSON.stringify(list)}|${m.role ?? '-'}|${zone}|${order}|${explored}|${ctx.map.canPick ? 1 : 0}`;
}

/** Asks before an action whose place lies in land under threat (the player's yes, rules section 4); otherwise sends it. */
function askOrSend(ctx: RtCtx, member: MemberId, region: RegionId | null, threatened: boolean, action: RtControllerAction & { readonly confirmed?: boolean }, after: () => void): void {
  if (threatened && region !== null) {
    ctx.open(() => {
      ctx.ui.question = {
        lines: [said('ui.rt.confirm.region_threatened', { region: said(regionNameKey(region)), member: said(memberKey(member)) })],
        yes: said('ui.rt.confirm.yes', { member: said(memberKey(member)) }),
        action: { ...action, confirmed: true } as RtControllerAction,
      };
    });
    return;
  }
  void ctx.act(action).then((ok) => {
    if (ok) after();
  });
}

export function buildMemberPanel(ctx: RtCtx, view: RtView, member: MemberId, list: SideList | null): SideContent | null {
  const m = view.members.find((x) => x.id === member);
  if (!m) return null;
  const name = t(memberKey(member));
  const live: ((view: RtView) => void)[] = [];
  const nodes: Node[] = [];

  const head = h('div', 'frame-head rt-side-head');
  const face = h('span', 'rt-face rt-face-small');
  face.append(tileFace(member));
  const title = h('h2', 'hud-h', name);
  title.tabIndex = -1;
  title.dataset['focus'] = 'side-title';
  const close = button(t('ui.rt.panel.close'), () => ctx.close(() => (ctx.ui.side = null)), { className: 'btn rt-close', focus: 'side-close' });
  head.append(face, title, close);
  nodes.push(head);

  const body = h('div', 'rt-side-body');
  body.dataset['scroll'] = `member:${member}:${list ? list.kind : 'main'}`;
  nodes.push(body);

  if (list) {
    buildList(ctx, view, m, list, body, live);
    return { nodes, live, label: t('ui.rt.member.label', { member: name }) };
  }

  // ---- Now: what the member is doing, the errand, the marks in words, the call home.
  const now = section(t('ui.rt.member.now'));
  const doing = h('p', 'rt-now-doing');
  const reason = h('p', 'rt-now-why');
  const order = h('p', 'rt-now-order');
  const wait = h('p', 'rt-now-wait');
  const marks = h('ul', 'rt-now-marks');
  const recall = button(t('ui.rt.member.recall', { member: name }), () => void ctx.act({ type: 'recall', members: [member] }), { className: 'btn btn-primary rt-recall', focus: 'member-recall' });
  const callOff = button(t('ui.rt.order.call_off'), () => void ctx.act({ type: 'order', member, order: null }), { className: 'btn rt-call-off', focus: 'member-call-off' });
  now.body.append(doing, reason, order, wait, marks, recall, callOff);
  body.append(now.root);
  live.push((v) => {
    const me = v.members.find((x) => x.id === member);
    if (!me) return;
    setText(doing, say(doingLine(me)));
    const because = whyLine(me);
    reason.hidden = because === null;
    setText(reason, because ? say(because) : '');
    const line = orderLine(me);
    order.hidden = line === null;
    setText(order, line ? say(line) : '');
    wait.hidden = me.order?.waits == null;
    setText(wait, me.order?.waits ? t(rtOrderWaitKey(me.order.waits)) : '');
    callOff.hidden = me.order === null;
    const words = tileModel(me, v).marks.map((mark) => say(mark.line));
    if (words.join('\n') !== [...marks.children].map((li) => li.textContent).join('\n')) marks.replaceChildren(...words.map((word) => h('li', undefined, word)));
    marks.hidden = words.length === 0;
    recall.hidden = alertsNaming(v, member).length === 0 || me.recalled;
  });

  // ---- Work: every role, then where the member works.
  const work = section(t('ui.rt.member.work'));
  const roles = h('div', 'rt-choices');
  const roleRows = new Map<RtRoleId | null, { node: HTMLButtonElement; note: HTMLElement }>();
  for (const role of [...rt.ROLES, null] as const) {
    const row = choice(t(rtRoleKey(role)), t(rtRoleHintKey(role)), () => chooseRole(role), `role:${role ?? 'none'}`);
    row.node.setAttribute('aria-pressed', String(m.role === role));
    roleRows.set(role, row);
    roles.append(row.node);
  }
  work.body.append(roles);
  // What a role brings in a season is the simulation's to tell (docs/rtwp-rules.md section 17); the place for it stays empty until then.
  const brings = h('div', 'rt-brings');
  brings.dataset['slot'] = 'role-yield';
  brings.hidden = true;
  work.body.append(brings);
  body.append(work.root);

  function chooseRole(role: RtRoleId | null): void {
    if (role !== null && roleHasZone(role) && (!zoneOptional(role) || m?.role === role)) {
      ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'role', role } }));
      return;
    }
    askOrSend(ctx, member, null, false, { type: 'set_role', member, role, zone: null }, () => undefined);
  }

  let checkedAt = -Infinity;
  const recheckRoles = (v: RtView): void => {
    if (Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
    checkedAt = v.tick;
    const me = v.members.find((x) => x.id === member);
    for (const [role, row] of roleRows) {
      const check = ctx.host.checkRole(member, role, null);
      // A role that works in a zone is asked without one: "a zone is needed" is no refusal of the role, the list asks for the place.
      const refused = check && !check.ok && check.reason !== 'zone_needed' && check.reason !== 'zone_empty' ? check.reason : null;
      row.node.setAttribute('aria-disabled', String(refused !== null && me?.role !== role));
      setText(row.note, refused !== null && me?.role !== role ? t(rtRoleRefusalKey(refused)) : t(rtRoleHintKey(role)));
      row.node.classList.toggle('is-refused', refused !== null && me?.role !== role);
    }
  };
  live.push(recheckRoles);

  if (m.role !== null) {
    const where = section(t('ui.rt.member.where'));
    where.body.append(h('p', 'rt-works-at', t('ui.rt.member.works_at', { place: say(workPlace(m.role, m.zone)) })));
    if (roleHasZone(m.role)) {
      const role = m.role;
      where.body.append(
        button(t(m.zone ? 'ui.rt.member.change_place' : 'ui.rt.member.choose_place'), () => ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'role', role } })), {
          className: 'btn rt-open-list',
          focus: 'member-place',
        }),
      );
    }
    body.append(where.root);
  }

  // ---- Errands: the three direct orders.
  const errands = section(t('ui.rt.member.errands'));
  const orderList = h('div', 'rt-choices');
  for (const kind of ORDERS) {
    const row = choice(t(rtOrderKindKey(kind)), '', () => ctx.open(() => (ctx.ui.side = { kind: 'member', member, list: { kind: 'order', order: kind, sets: [...TOOL_SETS] } })), `order:${kind}`);
    row.note.hidden = true;
    orderList.append(row.node);
  }
  errands.body.append(orderList);
  body.append(errands.root);

  // ---- Talking a disagreement through, comforting one another: where the view offers them.
  const together = h('div', 'rt-together');
  const talk = button(t('ui.plan.talk'), () => void ctx.act({ type: 'talk' }), { className: 'btn rt-talk', focus: 'member-talk' });
  const comfort = button(t('ui.plan.comfort'), () => void ctx.act({ type: 'comfort' }), { className: 'btn rt-comfort', focus: 'member-comfort' });
  together.append(talk, comfort);
  body.append(together);
  live.push((v) => {
    talk.hidden = !v.talkPossible;
    comfort.hidden = !v.comfortPossible;
    together.hidden = talk.hidden && comfort.hidden;
  });

  return { nodes, live, label: t('ui.rt.member.label', { member: name }) };
}

/** A section of the panel with its heading. */
function section(heading: string): { root: HTMLElement; body: HTMLElement } {
  const root = h('section', 'rt-section');
  root.append(h('h3', 'rt-section-h', heading));
  const body = h('div', 'rt-section-body');
  root.append(body);
  return { root, body };
}

/** One row of a list of choices: its word, and a line under it (a hint, or why it cannot be chosen). One column: no gaps meet. */
function choice(word: string, note: string, onClick: () => void, focus: string): { node: HTMLButtonElement; note: HTMLElement } {
  const node = button('', onClick, { className: 'btn rt-choice', focus });
  const line = h('small', 'rt-choice-note', note);
  node.append(h('b', 'rt-choice-word', word), line);
  return { node, note: line };
}

/** The errand and where it stands (why it waits is a line of its own). */
function orderLine(member: RtViewMember): Said | null {
  const order = member.order;
  return order ? said('ui.rt.order.line', { order: said(rtOrderKindKey(order.kind)), stage: said(rtOrderStageKey(order.stage)) }) : null;
}

/** The list of places for a role's zone or for an order. */
function buildList(ctx: RtCtx, view: RtView, m: RtViewMember, list: SideList, body: HTMLElement, live: ((view: RtView) => void)[]): void {
  const member = m.id;
  const back = button(t('ui.rt.member.back'), () => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null })), { className: 'btn rt-back', focus: 'list-back' });
  body.append(back);
  const heading =
    list.kind === 'role' ? t('ui.rt.member.places_for', { role: t(rtRoleKey(list.role)) }) : t('ui.rt.member.places_for_order', { order: t(rtOrderKindKey(list.order)) });
  const title = h('h3', 'rt-section-h', heading);
  title.tabIndex = -1;
  title.dataset['focus'] = 'list-title';
  body.append(title);

  if (list.kind === 'order' && list.order === 'visit_smith') {
    const sets = h('div', 'rt-sets');
    sets.setAttribute('role', 'group');
    sets.setAttribute('aria-label', t('ui.rt.member.sets_label'));
    const options: readonly (readonly ToolSet[])[] = [...TOOL_SETS.map((set) => [set] as const), [...TOOL_SETS]];
    for (const option of options) {
      const label = option.length === 1 && option[0] ? t(toolSetKey(option[0])) : t('ui.rt.member.both_sets');
      const pressed = option.length === list.sets.length && option.every((set) => list.sets.includes(set));
      const pick = (): void => {
        ctx.ui.side = { kind: 'member', member, list: { ...list, sets: [...option] } };
        ctx.refresh();
      };
      sets.append(button(label, pick, { className: 'btn rt-set', focus: `set:${option.join('-')}`, pressed }));
    }
    body.append(sets);
    const state = h('ul', 'rt-tool-state');
    for (const set of TOOL_SETS) state.append(h('li', undefined, t('ui.rt.member.tool_state', { set: t(toolSetKey(set)), condition: t(toolConditionKey(view.tools[set])) })));
    body.append(state);
  }

  const places: readonly (Place & { readonly order?: RtOrder })[] =
    list.kind === 'role'
      ? zonePlaces(view, list.role)
      : list.order === 'explore'
        ? explorePlaces(view).map((place) => ({ ...place, order: place.point ? { kind: 'explore' as const, x: place.point.x, y: place.point.y } : undefined }))
        : settlementPlaces(view, list.order === 'visit_smith').map((place) => ({
            ...place,
            order: list.order === 'warn' ? { kind: 'warn' as const, settlement: place.settlement } : { kind: 'visit_smith' as const, settlement: place.settlement, sets: list.sets },
          }));

  if (ctx.map.canPick) {
    body.append(
      button(t('ui.plan.choose_on_map'), () => void pickOnMap(ctx, m, list), { className: 'btn rt-pick', focus: 'list-pick' }),
    );
  }

  const choices = h('div', 'rt-choices rt-places');
  const rows: { place: (typeof places)[number]; node: HTMLButtonElement; note: HTMLElement }[] = [];
  for (const place of places) {
    const row = choice(say(place.label), '', () => choosePlace(place), `place:${place.id}`);
    rows.push({ place, ...row });
    choices.append(row.node);
  }
  if (places.length === 0) body.append(h('p', 'rt-none', t('ui.rt.member.places_none')));
  body.append(choices);

  /** What the controller says of a place now: null when it can be chosen, else why not; and whether the player's yes is asked. */
  function checkOf(place: (typeof places)[number]): { refused: string | null; threatened: boolean; warners: boolean } {
    if (list.kind === 'role') {
      const check = ctx.host.checkRole(member, list.role, place.point);
      if (!check) return { refused: null, threatened: false, warners: false };
      return check.ok ? { refused: null, threatened: check.notes.includes('region_threatened'), warners: false } : { refused: t(rtRoleRefusalKey(check.reason)), threatened: false, warners: false };
    }
    if (!place.order) return { refused: null, threatened: false, warners: false };
    const check = ctx.host.checkOrder(member, place.order);
    if (!check) return { refused: null, threatened: false, warners: false };
    return check.ok
      ? { refused: null, threatened: check.notes.includes('region_threatened'), warners: check.notes.includes('several_warners') }
      : { refused: t(rtOrderRefusalKey(check.reason)), threatened: false, warners: false };
  }

  function choosePlace(place: (typeof places)[number]): void {
    const found = checkOf(place);
    const region = place.point ? regionAt(place.point) : null;
    const done = (): void => {
      if (found.warners) ctx.ui.note = said('ui.forecast.several_warn_unprepared');
      ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null }));
    };
    if (list.kind === 'role') {
      const action: RtControllerAction =
        m.role === list.role ? { type: 'set_zone', member, zone: place.point } : { type: 'set_role', member, role: list.role, zone: place.point };
      askOrSend(ctx, member, region, found.threatened, action, done);
    } else if (place.order) {
      askOrSend(ctx, member, region, found.threatened, { type: 'order', member, order: place.order }, done);
    }
  }

  let checkedAt = -Infinity;
  live.push((v) => {
    if (Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
    checkedAt = v.tick;
    for (const row of rows) {
      const found = checkOf(row.place);
      row.node.setAttribute('aria-disabled', String(found.refused !== null));
      row.node.classList.toggle('is-refused', found.refused !== null);
      row.note.hidden = found.refused === null;
      setText(row.note, found.refused ?? '');
    }
  });
}

/** The place picked on the map, when the map can pick (step 29b): sent as the list's choice would be. */
async function pickOnMap(ctx: RtCtx, m: RtViewMember, list: SideList): Promise<void> {
  const point = await ctx.map.pickPoint();
  if (!point) return;
  const member = m.id;
  if (list.kind === 'role') {
    const check = ctx.host.checkRole(member, list.role, point);
    const action: RtControllerAction = m.role === list.role ? { type: 'set_zone', member, zone: point } : { type: 'set_role', member, role: list.role, zone: point };
    askOrSend(ctx, member, regionAt(point), check?.ok === true && check.notes.includes('region_threatened'), action, () => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null })));
    return;
  }
  // Only exploring takes a point; a settlement is chosen from the list.
  if (list.order !== 'explore') return;
  const order: RtOrder = { kind: 'explore', x: point.x, y: point.y };
  const check = ctx.host.checkOrder(member, order);
  askOrSend(ctx, member, regionAt(point), check?.ok === true && check.notes.includes('region_threatened'), { type: 'order', member, order }, () =>
    ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null })),
  );
}
