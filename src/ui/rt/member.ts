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
import { memberKey, regionInKey, toolConditionKey, toolSetKey } from '../../i18n/keys.ts';
import { rtOrderKindKey, rtOrderRefusalKey, rtOrderStageKey, rtOrderWaitKey, rtRoleHintKey, rtRoleKey, rtRoleRefusalKey } from '../../i18n/rt-keys.ts';
import { getMap, rt, TOOL_SETS } from '../../sim/index.ts';
import type { MemberId, RegionId, RtOrder, RtPoint, RtRoleId, RtView, RtViewMember, ToolSet } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { tileFace } from '../play/parts.ts';
import type { OrderChoice, Question, RtCtx, SideList } from './ctx.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { alertsNaming, doingLine, tileModel, whyLine } from './logic.ts';
import { explorePlaces, listHeading, roleHasZone, settlementPlaces, workLine, zoneOptional, zonePlaces } from './places.ts';
import type { Place } from './places.ts';
import type { Live, SideContent } from './side.ts';
import { setText } from './strip.ts';

/** How often, in ticks, the refusals of a list are asked again while time runs (they change with the regions and the ways). */
const RECHECK_TICKS = 30;

const ORDERS: readonly OrderChoice[] = ['explore', 'warn', 'visit_smith'];

/** The region a point lies in (until the controller's check names the regions its yes is asked for: point 4 of the review). */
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

/** What the controller's check of a choice says before it is taken: the regions under threat that the player's yes is asked for, and
 * whether several would go to warn with the family not prepared (decision 64). */
export interface Ask {
  readonly regions: readonly RegionId[];
  readonly warners: boolean;
}

/** The question before an action, or null where nothing is to be asked: a line for each region under threat, the several warners. */
export function questionFor(member: MemberId, ask: Ask, action: RtControllerAction): Question | null {
  if (ask.regions.length === 0 && !ask.warners) return null;
  const who = said(memberKey(member));
  const lines: Said[] = ask.regions.map((region) => said('ui.rt.confirm.region_under_threat', { region_in: said(regionInKey(region)) }));
  if (ask.regions.length > 0) lines.push(said('ui.rt.confirm.only_with_yes'));
  if (ask.warners) lines.push(said('ui.forecast.several_warn_unprepared'));
  lines.push(said(ask.regions.length > 0 ? 'ui.rt.confirm.send_there' : 'ui.rt.confirm.send', { member: who }));
  // The yes for land under threat goes with the action (rules section 6); the several warners need no yes of the controller.
  return { lines, yes: said('ui.rt.confirm.yes', { member: who }), action: ask.regions.length > 0 ? ({ ...action, confirmed: true } as RtControllerAction) : action };
}

/** Asks first where the check says so; otherwise sends the action at once. `after` runs once it was taken. */
function askOrSend(ctx: RtCtx, member: MemberId, ask: Ask, action: RtControllerAction, after: () => void): void {
  const question = questionFor(member, ask, action);
  if (question) {
    ctx.open(() => (ctx.ui.question = { ...question, after }));
    return;
  }
  void ctx.act(action).then((ok) => {
    if (ok) after();
  });
}

const NOTHING_TO_ASK: Ask = { regions: [], warners: false };

export function buildMemberPanel(ctx: RtCtx, view: RtView, member: MemberId, list: SideList | null): SideContent | null {
  const m = view.members.find((x) => x.id === member);
  if (!m) return null;
  const name = t(memberKey(member));
  const live: Live[] = [];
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
    askOrSend(ctx, member, NOTHING_TO_ASK, { type: 'set_role', member, role, zone: null }, () => undefined);
  }

  let checkedAt = -Infinity;
  const recheckRoles = (v: RtView, full: boolean): void => {
    if (!full && Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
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
    where.body.append(h('p', 'rt-works-at', say(workLine(m.role, m.zone))));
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
function buildList(ctx: RtCtx, view: RtView, m: RtViewMember, list: SideList, body: HTMLElement, live: Live[]): void {
  const member = m.id;
  const back = button(t('ui.rt.member.back'), () => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null })), { className: 'btn rt-back', focus: 'list-back' });
  body.append(back);
  const title = h('h3', 'rt-section-h', say(listHeading(list)));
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

  /** What the controller says of a place now: null when it can be chosen, else why not; and what is to be asked before it is taken. */
  function checkOf(place: (typeof places)[number]): { refused: string | null; ask: Ask } {
    const regions = (notes: readonly string[]): readonly RegionId[] => (notes.includes('region_threatened') && place.point ? [regionAt(place.point)] : []);
    if (list.kind === 'role') {
      const check = ctx.host.checkRole(member, list.role, place.point);
      if (!check) return { refused: null, ask: NOTHING_TO_ASK };
      return check.ok ? { refused: null, ask: { regions: regions(check.notes), warners: false } } : { refused: t(rtRoleRefusalKey(check.reason)), ask: NOTHING_TO_ASK };
    }
    if (!place.order) return { refused: null, ask: NOTHING_TO_ASK };
    const check = ctx.host.checkOrder(member, place.order);
    if (!check) return { refused: null, ask: NOTHING_TO_ASK };
    return check.ok
      ? { refused: null, ask: { regions: regions(check.notes), warners: check.notes.includes('several_warners') } }
      : { refused: t(rtOrderRefusalKey(check.reason)), ask: NOTHING_TO_ASK };
  }

  function choosePlace(place: (typeof places)[number]): void {
    const found = checkOf(place);
    const done = (): void => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null }));
    if (list.kind === 'role') {
      const action: RtControllerAction =
        m.role === list.role ? { type: 'set_zone', member, zone: place.point } : { type: 'set_role', member, role: list.role, zone: place.point };
      askOrSend(ctx, member, found.ask, action, done);
    } else if (place.order) {
      askOrSend(ctx, member, found.ask, { type: 'order', member, order: place.order }, done);
    }
  }

  // Asked again on every change but time (a refusal must not go stale while the game is paused), and now and then while time runs.
  let checkedAt = -Infinity;
  live.push((v, full) => {
    if (!full && Math.abs(v.tick - checkedAt) < RECHECK_TICKS) return;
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
  const back = (): void => ctx.close(() => (ctx.ui.side = { kind: 'member', member, list: null }));
  const regions = (notes: readonly string[]): readonly RegionId[] => (notes.includes('region_threatened') ? [regionAt(point)] : []);
  if (list.kind === 'role') {
    const check = ctx.host.checkRole(member, list.role, point);
    const action: RtControllerAction = m.role === list.role ? { type: 'set_zone', member, zone: point } : { type: 'set_role', member, role: list.role, zone: point };
    askOrSend(ctx, member, { regions: check?.ok ? regions(check.notes) : [], warners: false }, action, back);
    return;
  }
  // Only exploring takes a point; a settlement is chosen from the list.
  if (list.order !== 'explore') return;
  const order: RtOrder = { kind: 'explore', x: point.x, y: point.y };
  const check = ctx.host.checkOrder(member, order);
  askOrSend(ctx, member, { regions: check?.ok ? regions(check.notes) : [], warners: check?.ok === true && check.notes.includes('several_warners') }, { type: 'order', member, order }, back);
}
