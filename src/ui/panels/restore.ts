/**
 * Return to an earlier year: the years as a list; choosing one says plainly what is lost and asks once before
 * the callback goes out. Returning deletes every later restore point (docs/tier1-rules.md, section 15).
 * The game in real time (step 29c) also offers the start of this season, as the first row (`season`); the turn-based game passes none.
 */
import { t } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import type { SeasonId } from '../../sim/index.ts';
import type { AnyRefusal } from '../refusal.ts';
import { refusalText } from '../refusal.ts';
import { arrowKeys, button, el, mountRoot } from './base.ts';
import type { Mounted } from './base.ts';

export interface RestoreDeps {
  /** The years one can return to, from `restoreYears()`. */
  readonly years: readonly number[];
  /** The token of the stored game when the campaign is complete (the return writes over it), else undefined. */
  readonly token?: string | undefined;
  /** Carries out the return. Called once, after the question. */
  onRestore(year: number, token: string | undefined): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: AnyRefusal }>;
  /** Closes the panel without doing anything. */
  onCancel(): void;
  /** Called after a successful return. */
  onDone?(): void;
  /** The start of this season, offered first, with the same question (the game in real time only). */
  readonly season?: { readonly year: number; readonly season: SeasonId; onRestore(token: string | undefined): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: AnyRefusal }> };
}

export function mountRestore(host: HTMLElement, deps: RestoreDeps): Mounted {
  let chosen: number | 'season' | null = null;
  let message: string | null = null;
  const cancelChoice = (): void => {
    const year = chosen;
    chosen = null;
    render();
    if (year === 'season') host.querySelector<HTMLElement>('[data-role="season"]')?.focus();
    else if (year !== null) host.querySelector<HTMLElement>(`.year-button[data-year="${year}"]`)?.focus();
  };
  const mounted = mountRoot(host, 'restore', () => (chosen !== null ? cancelChoice() : deps.onCancel()));
  const { root } = mounted;

  function render(): void {
    root.replaceChildren();
    const wrap = el('div', 'panel-wrap');
    const panel = el('div', 'aside-panel');
    // In real time the start of this season stands above the years: the dialog then holds to the window and the years scroll in what is left.
    if (deps.season) panel.classList.add('with-season');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', 'restore-heading');
    const heading = el('h1', undefined, 'ui.restore.heading');
    heading.id = 'restore-heading';
    panel.append(heading);
    const season = deps.season;
    const seasonName = season ? t(seasonKey(season.season)) : '';
    if (chosen === 'season' && season) {
      panel.append(el('p', 'restore-warning', 'ui.rt.restore.season_warning', { season: seasonName, year: season.year }));
      const actions = el('div', 'aside-actions');
      const yes = button('aside-button is-main', 'ui.rt.restore.season_confirm', () => {
        void season.onRestore(deps.token).then((result) => {
          if (result.ok) {
            deps.onDone?.();
            return;
          }
          message = refusalText(result.refusal);
          chosen = null;
          render();
        });
      });
      yes.dataset['role'] = 'confirm';
      const no = button('aside-button', 'ui.restore.cancel', cancelChoice);
      no.dataset['role'] = 'cancel';
      actions.append(yes, no);
      panel.append(actions);
    } else if (chosen !== null && chosen !== 'season') {
      const year = chosen;
      panel.append(el('p', 'restore-warning', 'ui.restore.warning', { year }));
      const actions = el('div', 'aside-actions');
      const yes = button('aside-button is-main', 'ui.restore.confirm', () => {
        void deps.onRestore(year, deps.token).then((result) => {
          if (result.ok) {
            deps.onDone?.();
            return;
          }
          message = refusalText(result.refusal);
          chosen = null;
          render();
        });
      }, { year });
      yes.dataset['role'] = 'confirm';
      const no = button('aside-button', 'ui.restore.cancel', cancelChoice);
      no.dataset['role'] = 'cancel';
      actions.append(yes, no);
      panel.append(actions);
    } else {
      if (message) {
        const status = el('p', 'aside-notice is-refusal');
        status.setAttribute('role', 'status');
        status.textContent = message;
        panel.append(status);
      }
      if (season) {
        // The start of this season first: the nearest point to go back to.
        panel.append(el('p', undefined, 'ui.rt.restore.intro'));
        const row = button('aside-button season-button', 'ui.rt.restore.season', () => {
          chosen = 'season';
          render();
        }, { season: seasonName, year: season.year });
        row.dataset['role'] = 'season';
        panel.append(row);
      }
      if (deps.years.length === 0) {
        if (!season) panel.append(el('p', undefined, 'ui.restore.none'));
      } else {
        if (!season) panel.append(el('p', undefined, 'ui.restore.intro'));
        const list = el('div', 'year-list');
        list.setAttribute('role', 'group');
        list.setAttribute('aria-labelledby', 'restore-heading');
        for (const year of deps.years) {
          const b = button('year-button', 'ui.restore.year', () => {
            chosen = year;
            render();
          }, { year });
          b.dataset['year'] = String(year);
          list.append(b);
        }
        arrowKeys(list);
        panel.append(list);
      }
      const actions = el('div', 'aside-actions');
      const back = button('aside-button', 'ui.restore.back', deps.onCancel);
      back.dataset['role'] = 'back';
      actions.append(back);
      panel.append(actions);
    }
    wrap.append(panel);
    root.append(wrap);
    // The newest year is the one most likely wanted, and it stands last: a list that scrolls opens at its end and the focus is on that year
    // (the order of the keys stays the reading order, oldest first).
    const years = root.querySelector<HTMLElement>('.year-list');
    if (years) years.scrollTop = years.scrollHeight;
    (root.querySelector<HTMLElement>('[data-role="season"]') ?? root.querySelector<HTMLElement>('.year-button:last-child') ?? root.querySelector<HTMLElement>('[data-role="cancel"], [data-role="back"]'))?.focus({ preventScroll: true });
  }

  render();
  return mounted;
}
