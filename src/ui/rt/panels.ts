/**
 * What stands over the screen while the game is paused for it: the commission at the start (its intro, then the instruction panels, as
 * the turn-based screen shows them), an event that always pauses with its text (with what decision 173 offers on it: talking a
 * disagreement through, comforting one another), the season in a few lines (decision 201) when the game paused at a season's end, a
 * failure that holds the game, a question before an order, and a text a notice opened. Closing a panel never starts time; the panels
 * say so. Which panel stands is worked out from the clock and the interface's own state (`panelFor`), without the DOM.
 *
 * Where a panel offers choices (the ways on after a failure, yes and no, an event's offer and Close), they stand as equals: none is
 * drawn as the one to take.
 */
import type { ClockView, HeldFailure, Pause, TickedEvent } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { describeFailure, FAILURE_HEADLINE_KEY, lineText, seasonKey } from '../../i18n/keys.ts';
import { rtEventTitleKey } from '../../i18n/rt-keys.ts';
import { rt } from '../../sim/index.ts';
import type { RtEvent, RtRestorePoint, RtView } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { itemOf, markFor, passageLinks } from '../panels/base.ts';
import { START_INSTRUCTIONS, instructionBlock, textBlockOf } from '../play/places.ts';
import type { TextBlock } from '../play/places.ts';
import { textPanel } from '../play/report.ts';
import type { Question, RtCtx } from './ctx.ts';
import { said, say } from './keys.ts';
import type { Said } from './keys.ts';
import { eventLine, isTextEvent, latestPause, pauseLine, seasonLines } from './logic.ts';

export type Panel =
  | { readonly kind: 'failure'; readonly held: HeldFailure }
  | { readonly kind: 'question'; readonly question: Question }
  | { readonly kind: 'reading'; readonly event: TickedEvent }
  | { readonly kind: 'commission'; readonly pause: Pause }
  | { readonly kind: 'event'; readonly pause: Pause; readonly event: RtEvent }
  | { readonly kind: 'season'; readonly pause: Pause };

/** A pause's own name, for remembering that its panel was closed. */
export const pauseId = (pause: Pause): string => `${pause.cause}:${pause.tick}:${pause.event?.id ?? '-'}:${JSON.stringify(pause.event?.params ?? {})}`;

/** A held failure's own name, for remembering that the player closed its panel: its id, parameters and the tick it paused at. */
export function failureId(held: HeldFailure, clock: ClockView): string {
  const tick = clock.pausedBy.find((pause) => pause.cause === 'failure')?.tick ?? -1;
  return `${held.failure.id}:${JSON.stringify(held.failure.params)}:${tick}`;
}

/**
 * The panel that stands now, or null: a failure first (until the player closes it by staying where the game went back to), then the
 * first pause not yet closed that has a panel of its own (the commission, an event that always pauses, the season in a few lines), then
 * a question, then a text being read. It goes by what stands paused (`pausedBy`, empty while time runs), never by whether the clock runs:
 * a pause that comes while a question or a text stands is shown over it at once, and the question or the text stands again once the
 * pause's panel is closed. The other pauses have no panel (the player's own, a hidden page, an alert, a loaded or carried-over game, the
 * ark complete): the time bar says why, and a question or a text over it says why too (`panelTime`).
 */
export function panelFor(
  clock: ClockView,
  failure: HeldFailure | null,
  question: Question | null,
  reading: TickedEvent | null,
  closed: ReadonlySet<string>,
  failureSeen: string | null = null,
): Panel | null {
  if (failure && failureId(failure, clock) !== failureSeen) return { kind: 'failure', held: failure };
  for (const pause of clock.pausedBy) {
    if (closed.has(pauseId(pause))) continue;
    if (pause.cause === 'start' && pause.event?.id === 'commission') return { kind: 'commission', pause };
    if (pause.cause === 'event' && pause.event) return { kind: 'event', pause, event: pause.event };
    if (pause.cause === 'season_end') return { kind: 'season', pause };
  }
  if (question) return { kind: 'question', question };
  if (reading) return { kind: 'reading', event: reading };
  return null;
}

/** The panel's key: it is built again only when this changes. */
export function panelKey(panel: Panel | null, commissionStep: number): string {
  if (!panel) return '';
  switch (panel.kind) {
    case 'failure':
      return `failure:${panel.held.failure.id}:${JSON.stringify(panel.held.offers)}`;
    case 'question':
      return `question:${JSON.stringify(panel.question)}`;
    case 'reading':
      return `reading:${panel.event.tick}:${panel.event.event.id}`;
    case 'commission':
      return `commission:${commissionStep}`;
    default:
      return `${panel.kind}:${pauseId(panel.pause)}`;
  }
}

/** The texts the commission shows at the start, one at a time: its intro, then the instruction panels. */
export function commissionSteps(): readonly TextBlock[] {
  const steps: TextBlock[] = [textBlockOf({ id: 'commission', params: {} })];
  for (const id of START_INSTRUCTIONS) {
    const block = instructionBlock(id);
    if (block) steps.push(block);
  }
  return steps;
}

/** The season that a pause at a season's end closed: its year and turn of the year, from the tick before the pause. */
export function endedSeason(pause: Pause): { readonly year: number; readonly season: ReturnType<typeof rt.seasonOfTick> } {
  const tick = Math.max(0, pause.tick - 1);
  return { year: rt.yearOfTick(tick), season: rt.seasonOfTick(tick) };
}

/** The line of a way back after a failure. */
export function restoreLine(point: RtRestorePoint): Said {
  return point.kind === 'season' ? said('ui.rt.failure.back_season') : said('ui.rt.failure.back_year', { year: point.year });
}

/** What an event's panel offers beside Close (decision 173), where the view says it can be taken. */
export function eventOffer(event: RtEvent, view: RtView | null): { readonly action: 'talk' | 'comfort'; readonly label: 'ui.plan.talk' | 'ui.plan.comfort' } | null {
  if (event.id === 'disagreement' && view?.talkPossible) return { action: 'talk', label: 'ui.plan.talk' };
  if (event.id === 'lamech_death' && view?.comfortPossible) return { action: 'comfort', label: 'ui.plan.comfort' };
  return null;
}

export interface PanelParts {
  readonly nodes: readonly Node[];
  /** The `data-focus` of what takes the focus when the panel opens. */
  readonly focus: string;
  /** What Escape does, or null where Escape closes nothing (a failure, the commission). */
  readonly escape: (() => void) | null;
}

function head(title: string): HTMLElement {
  const node = h('div', 'sheet-head');
  const heading = h('h2', 'sheet-title', title);
  heading.id = 'rt-panel-title';
  node.append(heading);
  return node;
}

function sheet(body: readonly Node[]): HTMLElement {
  const node = h('div', 'sheet-body');
  node.dataset['scroll'] = 'panel';
  node.append(...body);
  return node;
}

function foot(...nodes: Node[]): HTMLElement {
  const node = h('div', 'sheet-foot');
  node.append(...nodes);
  return node;
}

const pausedNote = (): HTMLElement => h('p', 'rt-paused-note', t('ui.rt.panel.paused_note'));

/**
 * Under a question or a text, time may run (neither pauses the game, and only these two panels can stand while it runs): the panel
 * says why the game stands (the time bar's line, which the panel covers) and that it stays paused, while it stands, and offers to pause
 * or resume it, since the time bar lies under the panel. A pause that has a panel of its own is shown over the question or the text at
 * once (`panelFor`), so this toggle never starts time past a pause the player has not seen. The screen keeps it in step (`syncPanelTime`).
 */
function panelTime(ctx: RtCtx): HTMLElement {
  const row = h('div', 'rt-panel-time');
  const why = h('p', 'rt-panel-why');
  const note = pausedNote();
  const toggle = button('', () => void ctx.act({ type: ctx.host.clock().running ? 'pause' : 'resume' }), { className: 'btn rt-panel-toggle', focus: 'panel-time' });
  const words = h('div', 'rt-panel-time-words');
  words.append(why, note);
  row.append(words, toggle);
  syncPanelTime(row, ctx.host.clock());
  return row;
}

/** Says why the game stands and that it stays paused, while it stands, and names the toggle by what it does now. */
export function syncPanelTime(root: { querySelector(selector: string): Element | null }, clock: ClockView): void {
  const why = root.querySelector('.rt-panel-why');
  const note = root.querySelector('.rt-panel-time .rt-paused-note');
  const toggle = root.querySelector('.rt-panel-toggle');
  const pause = latestPause(clock);
  if (why instanceof HTMLElement) {
    why.hidden = pause === null;
    const text = pause ? say(pauseLine(pause)) : '';
    if (why.textContent !== text) why.textContent = text;
  }
  if (note instanceof HTMLElement) note.hidden = clock.running;
  if (toggle instanceof HTMLElement) {
    const text = t(clock.running ? 'ui.rt.time.pause' : 'ui.rt.time.resume');
    if (toggle.textContent !== text) toggle.textContent = text;
  }
}

/** The way that stays where the game went back to: for a design that does not match, on to the design that must be corrected. */
export function stayLine(held: HeldFailure): Said {
  return said(held.failure.id === 'design_mismatch' ? 'ui.rt.failure.to_design' : 'ui.rt.failure.stay');
}

/**
 * Builds a panel. `done` closes it (the panel's own close; for a failure, staying where the game went back to). Every action goes to the
 * controller through `ctx.act`.
 */
export function buildPanel(ctx: RtCtx, panel: Panel, done: () => void): PanelParts {
  switch (panel.kind) {
    case 'failure': {
      const [headline, ...rest] = describeFailure(panel.held.failure);
      const contentId = `failure.${panel.held.failure.id}`;
      const body: Node[] = rest.map((line) => h('p', 'rt-failure-line', lineText(line)));
      const mark = markFor([contentId, 'failure.headline']);
      if (mark) body.push(mark);
      const links = passageLinks(itemOf(contentId)?.references ?? []);
      if (links) body.push(links);
      body.push(pausedNote());
      // The game has gone back already (rules section 13): the first way stays there; the others are the earlier points the controller
      // offers. They stand as equals: none is marked as the one to take.
      const stay = button(say(stayLine(panel.held)), done, { className: 'btn rt-restore rt-restore-here', focus: 'restore:stay' });
      const offers = panel.held.offers.map((point, index) =>
        button(say(restoreLine(point)), () => void ctx.act({ type: 'return_to', point }), { className: 'btn rt-restore', focus: `restore:${index}` }),
      );
      return { nodes: [head(headline ? lineText(headline) : t(FAILURE_HEADLINE_KEY)), sheet(body), foot(stay, ...offers)], focus: 'restore:stay', escape: null };
    }
    case 'question': {
      const q = panel.question;
      const body: Node[] = q.lines.map((line) => h('p', 'rt-question-line', say(line)));
      body.push(panelTime(ctx));
      // Yes and No stand as equals: the question never tells which is wise.
      const yes = button(say(q.yes), () => {
        // Time may have run on while the question stood: the simulation is asked again. Where it would now ask something else, the
        // question stands again with its new lines and nothing is sent; where it would ask nothing, the action goes without the yes.
        const fresh = q.again ? q.again() : q;
        if (fresh && JSON.stringify([fresh.lines, fresh.action]) !== JSON.stringify([q.lines, q.action])) {
          const again = q.again;
          ctx.ui.question = { ...fresh, ...(q.after ? { after: q.after } : {}), ...(again ? { again } : {}) };
          ctx.refresh();
          ctx.announce?.(t('ui.rt.confirm.changed'));
          return;
        }
        done();
        void ctx.act(fresh ? fresh.action : (q.plain ?? q.action)).then((ok) => {
          if (ok) q.after?.();
          ctx.refresh();
        });
      }, { className: 'btn', focus: 'question-yes' });
      const no = button(t('ui.rt.confirm.no'), done, { className: 'btn', focus: 'question-no' });
      return { nodes: [head(t('ui.rt.confirm.title')), sheet(body), foot(yes, no)], focus: 'question-no', escape: done };
    }
    case 'reading': {
      const event = panel.event.event;
      const block = isTextEvent(event) ? textPanel(textBlockOf(event)) : h('p', undefined, say(eventLine(event)?.line ?? said(rtEventTitleKey(event.id))));
      const close = button(t('ui.rt.panel.close'), done, { className: 'btn btn-primary', focus: 'panel-close' });
      return { nodes: [head(t(rtEventTitleKey(event.id))), sheet([block, panelTime(ctx)]), foot(close)], focus: 'panel-close', escape: done };
    }
    case 'commission': {
      const steps = commissionSteps();
      const step = Math.min(ctx.ui.commissionStep, steps.length - 1);
      const block = steps[step];
      const last = step >= steps.length - 1;
      const next = last
        ? button(t('ui.rt.panel.close'), done, { className: 'btn btn-primary', focus: 'commission-next' })
        : button(t('ui.reportview.next_text'), () => {
            ctx.ui.commissionStep = step + 1;
            ctx.refresh();
          }, { className: 'btn btn-primary', focus: 'commission-next' });
      const body: Node[] = block ? [textPanel(block)] : [];
      if (last) body.push(pausedNote());
      return { nodes: [head(t('ui.reportview.before')), sheet(body), foot(next)], focus: 'commission-next', escape: null };
    }
    case 'event': {
      const event = panel.event;
      const body: Node[] = [];
      if (isTextEvent(event)) body.push(textPanel(textBlockOf(event)));
      else {
        const line = eventLine(event);
        if (line) body.push(h('p', 'rt-event-line', say(line.line)));
      }
      body.push(pausedNote());
      // Decision 173: the disagreement's beginning offers to talk it through, Lamech's death to comfort one another, where the view says
      // they can be taken; beside Close, as equals.
      const offer = eventOffer(event, ctx.host.view());
      const close = button(t('ui.rt.panel.close'), done, { className: offer ? 'btn' : 'btn btn-primary', focus: 'panel-close' });
      const offerButton = offer
        ? button(t(offer.label), () => {
            done();
            void ctx.act({ type: offer.action });
          }, { className: 'btn rt-offer', focus: `offer:${offer.action}` })
        : null;
      // Decision 204: where comfort is offered, what its stay would keep the family from, directly above its button, read before the choice
      // (stay.ts): it comes in once when the answer is there, and the game stands while the panel does, so it does not change after that.
      const stayNode = offer?.action === 'comfort' && offerButton ? ctx.stay?.line('comfort', [offerButton]) : undefined;
      const buttons: Node[] = offerButton ? [...(stayNode ? [stayNode] : []), offerButton, close] : [close];
      const title = isTextEvent(event) ? t('ui.play.dialog') : t(rtEventTitleKey(event.id));
      return { nodes: [head(title), sheet(body), foot(...buttons)], focus: 'panel-close', escape: done };
    }
    case 'season': {
      const ended = endedSeason(panel.pause);
      const lines = seasonLines(ctx.host.seasonEvents().ended);
      const list = h('ul', 'facts rt-season-lines');
      for (const line of lines) list.append(h('li', 'fact', say(line)));
      const body: Node[] = lines.length > 0 ? [list] : [h('p', 'rt-season-nothing', t('ui.rt.season.nothing'))];
      body.push(pausedNote());
      const close = button(t('ui.rt.panel.close'), done, { className: 'btn btn-primary', focus: 'panel-close' });
      return { nodes: [head(t('ui.rt.season.title', { year: ended.year, season: t(seasonKey(ended.season)) })), sheet(body), foot(close)], focus: 'panel-close', escape: done };
    }
  }
}
