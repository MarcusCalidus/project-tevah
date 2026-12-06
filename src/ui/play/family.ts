/** The family row, bottom left: eight portrait tiles, each with this season's order as a small picture. A tile chooses the member. */
import { t } from '../../i18n/index.ts';
import { memberKey } from '../../i18n/keys.ts';
import { MEMBERS } from '../../sim/index.ts';
import type { PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import type { Ctx } from './ctx.ts';
import { glyph, orderGlyph } from './glyphs.ts';
import { tileFace } from './parts.ts';
import { orderText } from './places.ts';
import { endangered } from './season.ts';

export function buildFamily(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, host } = ctx;
  const plan = host.plan();
  const row = h('div', 'hud-family');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('ui.hud.family_label'));
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    const selected = ui.hexOpen && ui.member === member;
    const label = t('ui.hud.tile_label', { member: t(memberKey(member)), order: order ? orderText(view, order) : t('ui.plan.no_order') });
    const tile = button('', () => ctx.selectMember(member), { className: `tile${selected ? ' is-selected' : ''}`, focus: `tile:${member}`, pressed: selected, label });
    tile.dataset['member'] = member;
    if (endangered(ctx, member)) tile.dataset['endangered'] = 'true';
    const badge = h('span', `badge${order ? '' : ' is-empty'}`);
    badge.append(glyph(order ? orderGlyph(order.task) : 'empty'));
    tile.append(tileFace(member), badge);
    row.append(tile);
  }
  return row;
}
