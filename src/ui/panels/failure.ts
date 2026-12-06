/**
 * The panel for a failed season: the fixed headline, the failure's text with its reference, and only what the
 * controller allows next. No other history is shown or hinted, and nothing says whose fault it was.
 */
import { describeFailure } from '../../i18n/keys.ts';
import type { Failure } from '../../sim/index.ts';
import { lineText } from '../../i18n/keys.ts';
import { button, el, itemOf, markFor, mountRoot, passageLinks } from './base.ts';
import type { Mounted } from './base.ts';

export interface FailureDeps {
  readonly failure: Failure;
  /** The action types the controller allows now (`available()`). */
  readonly available: readonly string[];
  onRestart(): void;
  onReturn(): void;
  /** Opens the design screen at the failed part (only for a design mismatch). */
  onDesign?(): void;
}

export function mountFailure(host: HTMLElement, deps: FailureDeps): Mounted {
  const mounted = mountRoot(host, 'failure');
  const { root } = mounted;
  const [headline, ...rest] = describeFailure(deps.failure);
  const contentId = `failure.${deps.failure.id}`;
  const wrap = el('div', 'panel-wrap');
  const panel = el('div', 'aside-panel');
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-labelledby', 'failure-headline');
  const title = el('h1');
  title.id = 'failure-headline';
  if (headline) title.textContent = lineText(headline);
  panel.append(title);
  const mark = markFor([contentId, 'failure.headline']);
  if (mark) panel.append(mark);
  for (const line of rest) {
    const p = el('p');
    p.textContent = lineText(line);
    panel.append(p);
  }
  const links = passageLinks(itemOf(contentId)?.references ?? []);
  if (links) panel.append(links);
  const actions = el('div', 'aside-actions');
  if (deps.available.includes('restart_season')) {
    const restart = button('aside-button is-main', 'ui.failure.restart', deps.onRestart);
    restart.dataset['role'] = 'restart';
    actions.append(restart);
  }
  if (deps.failure.id === 'design_mismatch' && deps.onDesign) {
    const design = button('aside-button', 'ui.failure.look_at_design', deps.onDesign);
    design.dataset['role'] = 'design';
    actions.append(design);
  }
  if (deps.available.includes('return_to_year')) {
    const back = button('aside-button', 'ui.failure.return', deps.onReturn);
    back.dataset['role'] = 'return';
    actions.append(back);
  }
  if (actions.childElementCount > 0) panel.append(actions);
  wrap.append(panel);
  root.append(wrap);
  root.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  return mounted;
}
