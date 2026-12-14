/**
 * What a stay at home would keep the family from (decision 204): one plain line where the choice is made, as a fact and not as advice. Two
 * choices bring the whole family home outside the calendar's dates: arranging the worship evening after a coming home was due, and comforting
 * one another after Lamech's death. Where the simulation answers that the stay keeps the household from a harvest, a sowing or (the lead's
 * reading U70, 12) the tending of what is sown, the line names it, says whether it is under way or about to begin, and says that nobody will
 * be at the fields for it while the family is home. It names no number of fields and no amount (rules section 7: the line is not to promise
 * an amount), never weighs the choice against the fields and never marks either as the wise one. Where the answer is null, nothing stands.
 *
 * When the controller is asked. The answer takes some tenths of a second (the engine plays the stay forward), so it is asked only when the
 * choice comes into view and again only when what it rests on has changed in a way that can be named:
 * - the choice comes into view: a place that offers it is shown where none showed it at the last update (the overview opened, a member's
 *   panel opened, the panel of Lamech's death, comfort offered anew), or is shown again after it was gone;
 * - a new season begins while it is in view (the fields' work is the season's);
 * - the game went back (a return, a failure, another game): the tick is earlier than the answer's.
 * Never on a tick by itself, never on a refresh: a place drawn anew while the choice stays in view (a list opened, another member's panel)
 * takes the answer that is held. The question is put off the frame that shows the place (`schedule.later`, then a timer), so that the place
 * opens at once; until the answer is there the line's place is empty (hidden, so it takes no room), and when it comes the line fades in at
 * the end of its group (rt.css), with nothing after it in that group.
 */
import type { RtStayCost } from '../../app/rt-interface.ts';
import { rt } from '../../sim/index.ts';
import type { RtView } from '../../sim/index.ts';
import { h } from '../dom.ts';
import { schedule } from './budget.ts';
import { say } from './keys.ts';
import { EVENING_ASKED, offered, stayLine } from './stay-line.ts';
import type { StayChoice, StayHost } from './stay-line.ts';

export interface StayLines {
  /**
   * The line of a place that offers `choice`: a paragraph that stays empty and hidden until the answer is there. `describes` are the
   * controls of the choice: while the line stands, each is described by it (`aria-describedby`), so that a screen reader reads it with the
   * choice and not as an announcement.
   */
  line(choice: StayChoice, describes: readonly HTMLElement[]): HTMLElement;
  /** On every update of the screen: says which places show a choice, asks where the choice came into view, writes the lines. */
  update(view: RtView): void;
  /** Another game: nothing held is kept. */
  forget(): void;
}

interface Place {
  readonly node: HTMLElement;
  readonly describes: readonly HTMLElement[];
}

interface Held {
  /** The season the answer was asked in, and the tick. */
  readonly season: number;
  readonly tick: number;
  /** The answer, or `pending` while the question waits for its turn. */
  answer: RtStayCost | null | 'pending';
  /** While a question is asked again (a new season), the answer before it stands, so that the line does not blink off and on. */
  readonly before: RtStayCost | null;
}

let ids = 0;

/** The lines of one screen. `later` puts the question off the frame that shows the place (a test may run it by hand). */
export function stayLines(host: StayHost, later: (run: () => void) => void = offFrame): StayLines {
  const places: Record<StayChoice, Place[]> = { evening: [], comfort: [] };
  const held: Partial<Record<StayChoice, Held>> = {};
  /** Whether the choice was in view at the last update. */
  const inView: Record<StayChoice, boolean> = { evening: false, comfort: false };
  let lastView: RtView | null = null;

  // A place is shown while its node stands on the page: the node itself is hidden while it holds no line, so its parent is asked.
  const shown = (place: Place): boolean => {
    const parent = place.node.parentElement;
    return place.node.isConnected && parent !== null && parent.closest('[hidden]') === null;
  };

  function write(choice: StayChoice): void {
    const entry = held[choice];
    const line = !entry ? null : stayLine(entry.answer === 'pending' ? entry.before : entry.answer);
    const text = line ? say(line) : '';
    for (const place of places[choice]) {
      const node = place.node;
      if (node.textContent !== text) node.textContent = text;
      node.hidden = line === null;
      for (const control of place.describes) {
        if (line) control.setAttribute('aria-describedby', node.id);
        else if (control.getAttribute('aria-describedby') === node.id) control.removeAttribute('aria-describedby');
      }
    }
  }

  function ask(choice: StayChoice, view: RtView, again: boolean): void {
    const old = held[choice];
    const before = again && old ? (old.answer === 'pending' ? old.before : old.answer) : null;
    const entry: Held = { season: rt.seasonIndexOf(view.tick), tick: view.tick, answer: 'pending', before };
    held[choice] = entry;
    write(choice);
    later(() => {
      // Asked only if it is still the question: the choice still in view, and nothing asked since.
      if (held[choice] !== entry || !inView[choice] || !lastView || !offered(choice, lastView)) {
        if (held[choice] === entry) delete held[choice];
        return;
      }
      entry.answer = choice === 'evening' ? host.eveningCost(EVENING_ASKED) : host.comfortCost();
      write(choice);
    });
  }

  return {
    line(choice, describes) {
      const node = h('p', 'rt-stay-line');
      node.id = `rt-stay-line-${++ids}`;
      node.hidden = true;
      places[choice].push({ node, describes });
      write(choice);
      return node;
    },
    update(view) {
      lastView = view;
      for (const choice of ['evening', 'comfort'] as const) {
        places[choice] = places[choice].filter((place) => place.node.isConnected);
        const now = offered(choice, view) && places[choice].some(shown);
        const was = inView[choice];
        inView[choice] = now;
        if (!now) {
          // Out of view: the next time it comes into view it is asked again.
          if (was || held[choice]) {
            delete held[choice];
            write(choice);
          }
          continue;
        }
        const entry = held[choice];
        // Gone back in time: what was said of a later moment is not shown while the new answer is worked out.
        if (!was || !entry || view.tick < entry.tick) ask(choice, view, false);
        else if (rt.seasonIndexOf(view.tick) !== entry.season) ask(choice, view, true);
      }
    },
    forget() {
      delete held.evening;
      delete held.comfort;
      inView.evening = false;
      inView.comfort = false;
    },
  };
}

/** After the frame that shows the place has been drawn: the next frame, then a timer, so that the drawing is not held up by the question. */
function offFrame(run: () => void): void {
  schedule.later(() => setTimeout(run, 0));
}
