/**
 * The selection panel: the member who gets the orders, and (when a hex is chosen) what the hex is and the orders that are
 * possible there, each with its picture, its name, the way's cost, and a refused order dashed with its reason. With no hex
 * chosen it offers "Choose on the map" and the suggested places, so that orders can be given member first as well.
 */
import { t } from '../../i18n/index.ts';
import { cargoKey, memberKey, orderKey, outlookLimitKey, outlookText, smithRepairKey, stockLimitLines, terrainKey, toolSetKey } from '../../i18n/keys.ts';
import { getMap } from '../../sim/index.ts';
import type { MemberId, Order, OrderCheck, PlayerView } from '../../sim/index.ts';
import { missingLine } from '../design/missing.ts';
import { button, h } from '../dom.ts';
import type { Ctx } from './ctx.ts';
import { glyph, orderGlyph } from './glyphs.ts';
import { orderHex, shownAmount, suggestedPlaces } from './logic.ts';
import { tileFace } from './parts.ts';
import { isExplored, orderText, placeText, regionTexts, sameOrder } from './places.ts';
import { endangered } from './season.ts';

function facts(view: PlayerView, hex: number): HTMLElement[] {
  const map = getMap();
  const mapHex = map.hexes[hex];
  if (!mapHex || !isExplored(view, hex)) return [];
  const out: HTMLElement[] = [];
  const add = (text: string): void => {
    out.push(h('li', 'fact', text));
  };
  const timber = view.timber.find((entry) => entry.hex === hex);
  if (mapHex.terrain === 'forest' && timber) add(t('ui.hex.timber', { logs: shownAmount(timber.logs) }));
  const pile = view.piles.find((entry) => entry.hex === hex);
  if (pile && pile.logs > 0) add(t('ui.hex.pile_logs', { amount: shownAmount(pile.logs) }));
  if (pile && pile.rawTar > 0) add(t('ui.hex.pile_tar', { amount: shownAmount(pile.rawTar) }));
  const field = view.fields.find((entry) => entry.hex === hex);
  if (field) add(field.household ? t('ui.hex.field_household', { sown: shownAmount(field.sown), tended: shownAmount(field.tended) }) : t('ui.hex.field_settlement'));
  if (mapHex.terrain === 'settlement') add(t(map.smiths.includes(hex) ? 'ui.hex.settlement_smith' : 'ui.hex.settlement_plain'));
  if (mapHex.terrain === 'home') add(t('ui.hex.home'));
  if (mapHex.terrain === 'ark') add(t('ui.hex.ark'));
  if (mapHex.terrain === 'tarpit') add(t('ui.hex.tarpit'));
  return out;
}

function orderRow(ctx: Ctx, member: MemberId, hex: number, order: Order, check: OrderCheck): HTMLElement {
  const current = ctx.host.plan().orders[member];
  const set = sameOrder(current, order);
  const row = button('', () => {
    if (!check.ok) return;
    void ctx.act({ type: 'set_order', member, order });
  }, { className: 'btn order-row', focus: `order:${order.task}`, disabled: !check.ok, pressed: set });
  row.dataset['task'] = order.task;
  row.dataset['possible'] = String(check.ok);
  const icon = h('span', 'ico');
  icon.append(glyph(orderGlyph(order.task)));
  const main = h('span', 'order-main');
  main.append(h('span', 'order-name', t(orderKey(order.task))));
  if (order.task === 'haul') main.append(h('span', 'order-detail', t(cargoKey(order.cargo))));
  if (order.task === 'visit_smith') for (const set of order.sets) main.append(h('span', 'order-detail', t(smithRepairKey(set))));
  if (check.ok) {
    // What the order gives and takes this season: the simulation's own arithmetic, said in words and numbers from keys.
    const outlook = ctx.host.outlookAt(member, order);
    if (outlook?.ok) {
      const view = outlook.outlook;
      for (const [title, amounts, kind] of [[t('ui.outlook.gives_title'), view.gives, 'gives'], [t('ui.outlook.takes_title'), view.takes, 'takes']] as const) {
        const shown = amounts.filter((amount) => amount.amount > 0);
        if (shown.length === 0) continue;
        const group = h('span', `order-detail outlook ${kind}`);
        group.append(h('b', 'outlook-title', title));
        for (const amount of shown) group.append(h('span', 'outlook-amount', outlookText(amount)));
        main.append(group);
      }
      if (view.wears) main.append(h('span', 'order-detail outlook-wears', t('ui.outlook.wears', { set: t(toolSetKey(view.wears)) })));
      if (view.limit === 'stock') {
        // The shortfall in the row's weight; the next step set apart, with a small arrow before it (the icon family).
        const [shortfall, next] = stockLimitLines(view.takes);
        if (shortfall) main.append(h('span', 'order-detail outlook-limit', shortfall));
        if (next) {
          const step = h('span', 'order-detail outlook-next');
          step.append(glyph('arrow'), h('span', undefined, next));
          main.append(step);
        }
      }
      else if (view.limit) main.append(h('span', 'order-detail outlook-limit', t(outlookLimitKey(view.limit))));
    }
    if (order.task !== 'stay') main.append(h('span', 'order-detail', t('ui.hex.travel', { cost: shownAmount(check.cost) })));
    if (ctx.host.isThreatened(hex) === true) main.append(h('span', 'order-detail order-warning', t('ui.hex.threatened_note')));
  } else {
    main.append(h('span', 'order-detail order-refusal', ctx.refusalText(check.reason)));
    // A design that is not set: say which part (the way to the design screen stands under the row).
    if (check.reason === 'design_not_set') {
      const which = missingLine(ctx.host.view()?.designMissing ?? [], { one: 'ui.design.missing_one', two: 'ui.design.missing_two' });
      if (which !== null) main.append(h('span', 'order-detail', which));
    }
  }
  if (set) main.append(h('span', 'order-detail order-set', t('ui.hex.ordered')));
  row.append(icon, main);
  return row;
}

export function buildSelection(ctx: Ctx, view: PlayerView): HTMLElement | null {
  const { ui, host } = ctx;
  if (!ui.hexOpen || ctx.viewing) return null;
  const member = ui.member;
  const hex = ui.hex;
  const plan = host.plan();
  const order = plan.orders[member];
  const mapHex = hex === null ? undefined : getMap().hexes[hex];

  const panel = h('section', 'frame hud-select');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', t(memberKey(member)));
  const band = h('div', 'frame-head');
  const title = h('h2', 'hud-h');
  title.append(h('span', undefined, mapHex ? (isExplored(view, hex as number) ? t(terrainKey(mapHex.terrain)) : t('ui.region_state.unexplored')) : t('ui.hex.orders_for', { member: t(memberKey(member)) })));
  band.append(title, button('×', () => ctx.closeHex(), { className: 'hud-round hud-close', focus: 'hex-close', label: t('ui.play.close') }));
  panel.append(band);

  const body = h('div', 'frame-body');
  body.dataset['scroll'] = 'select';
  const who = h('div', 'sel-id');
  const tile = h('span', 'tile is-static');
  tile.append(tileFace(member));
  const name = h('div', 'sel-name');
  name.append(h('h3', undefined, t(memberKey(member))), h('p', undefined, order ? orderText(view, order) : t('ui.plan.no_order')));
  if (endangered(ctx, member)) name.append(h('p', 'order-warning', t('ui.hex.threatened_note')));
  who.append(tile, name);
  body.append(who);

  const actions = h('div', 'row');
  actions.append(button(t('ui.plan.choose_on_map'), () => ctx.startPicking(member), { focus: `pick:${member}` }));
  const shown = orderHex(order);
  if (shown !== null && shown !== hex) actions.append(button(t('ui.plan.show_on_map'), () => ctx.showOnMap(shown), { focus: `show:${member}` }));
  if (order) actions.append(button(t('ui.plan.clear_order'), () => void ctx.act({ type: 'clear_order', member }), { focus: `clear:${member}` }));

  if (hex !== null && mapHex) {
    // The orders come first, so that as many as possible are in view; what the hex is, and the ways to choose a place, follow.
    const stack = h('div', 'stack orders');
    for (const { order: candidate, check } of host.ordersAt(member, hex) ?? []) {
      stack.append(orderRow(ctx, member, hex, candidate, check));
      if (!check.ok && check.reason === 'design_not_set') stack.append(button(t('ui.plan.open_design'), () => ctx.openScreen('design'), { focus: `design:${candidate.task}` }));
    }
    body.append(stack, actions);
    const explored = isExplored(view, hex);
    const region = regionTexts(view, hex);
    if (region) body.append(h('p', 'region-line', explored ? t('ui.hex.region', { region: region.name, state: region.state }) : region.state), h('p', 'hint', region.hint));
    const lies = facts(view, hex);
    if (lies.length > 0) {
      const list = h('ul', 'facts');
      list.append(...lies);
      body.append(list);
    }
  } else {
    body.append(actions);
    const places = suggestedPlaces(plan, host.lastPlan(), member, [getMap().ark, getMap().home]);
    if (places.length > 0) {
      body.append(h('p', 'hint', t('ui.plan.suggested')));
      const stack = h('div', 'stack');
      for (const place of places) stack.append(button(placeText(view, place), () => ctx.openHex(place, member), { className: 'btn place-row', focus: `place:${member}:${place}` }));
      body.append(stack);
    }
  }
  panel.append(body);
  return panel;
}
