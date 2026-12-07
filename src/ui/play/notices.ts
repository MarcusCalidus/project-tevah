/** Notices at the right edge: a refusal, and the report of the last season, which a tap opens again. */
import { t } from '../../i18n/index.ts';
import { refusalAnnouncement } from '../../i18n/keys.ts';
import type { PlayerView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import type { Ctx } from './ctx.ts';
import { glyph } from './glyphs.ts';
import type { GlyphName } from './glyphs.ts';

/** The notices that were there at the last drawing: only a new one slides in. */
let before = new Set<string>();

function notice(kind: string, name: GlyphName, title: string, line: string, go: () => void, focus: string): HTMLElement {
  const node = button('', go, { className: `frame hud-notice ${kind}${before.has(focus) ? '' : ' is-new'}`, focus });
  seen.add(focus);
  const icon = h('span', 'ico');
  icon.append(glyph(name));
  node.append(icon, h('b', undefined, title), h('span', 't', line));
  return node;
}

let seen = new Set<string>();

export function buildNotices(ctx: Ctx, view: PlayerView): HTMLElement {
  const { ui, host } = ctx;
  seen = new Set<string>();
  const box = h('div', 'hud-notices');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', t('ui.hud.notices_label'));
  if (ui.notice) {
    // A refusal: it stays until it is tapped. It opens the place it was about when there is one.
    box.append(
      notice('is-refusal', 'note', t('ui.hud.notice_refused'), ui.notice, () => {
        ui.notice = null;
        ctx.render();
      }, 'notice-refusal'),
    );
    box.lastElementChild?.setAttribute('aria-label', `${refusalAnnouncement(ui.notice)}. ${t('ui.hud.dismiss')}`);
  }
  if (view.turn > 0 && !ui.reportOpen && !ui.commissionOpen && host.report().entries.length > 0) {
    box.append(
      notice('is-report', 'notes', t('ui.hud.notice_report'), t('ui.hud.notice_report_line'), () => {
        ui.reportOpen = true;
        ctx.render();
      }, 'notice-report'),
    );
  }
  before = seen;
  return box;
}
