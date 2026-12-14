/**
 * What a stay at home would keep the family from (decision 204): one plain line where the choice is made, as a fact and not as advice. Two
 * choices bring the whole family home outside the calendar's dates: arranging the worship evening after a coming home was due, and comforting
 * one another after Lamech's death. Where the simulation answers that the stay keeps the household from a harvest, a sowing or (the lead's
 * reading U70, 12) the tending of what is sown, the line names it, says whether it is under way or about to begin, and says that nobody will
 * be at the fields for it while the family is home. It names no number of fields and no amount (rules section 7: the line is not to promise
 * an amount), never weighs the choice against the fields and never marks either as the wise one. Where the answer is null, nothing stands.
 *
 * When the controller is asked. The answer is the game's own statement, so it must hold while it stands; it takes up to some tenths of a
 * second (the engine plays the stay forward), so it is not asked on every tick. While a choice is in view it is asked:
 * - when it comes into view: a place that offers it is shown where none showed it at the last update (the overview opened, a member's
 *   panel opened, the panel of Lamech's death, comfort offered anew), or is shown again after it was gone;
 * - while the clock stands, whenever the state it stands on is another than the answer's (the view is the state's: a tick that stopped
 *   the clock, a pause, the rest switch, a role, an order, anything the player changes): a paused game shows the answer of its own moment;
 * - while time runs: at a new season, on a change of speed, on a change of what the player has set that the answer rests on (`workOf`:
 *   the routine, each member's role, zone, order or errand and recall, the gatherings, the skill in focus), and otherwise once every
 *   REASK_MS of real time (not ticks: at 4× a count of ticks would ask every second), so that no line outlives its truth by more than that;
 * - when the game went back (a return, a failure, another game): then nothing of the later answer shows meanwhile.
 * Otherwise the line before stands until the new answer is there. A place drawn anew while the choice stays in view (a list opened,
 * another member's panel) takes the answer that is held.
 *
 * What it costs. Each question runs in a task of its own, after the frame that shows the place has been painted (`schedule.later`, then a
 * timer), and never two in one task: with two questions waiting (the evening's and comfort's, both in the overview), a painted frame comes
 * between them. No question starts while a pointer is pressed anywhere on the page (on the map, a panel or a button): it waits until the
 * pointer lifts. Nothing is asked while the page is hidden, or for a place that a panel of the game covers (the panel over the overview):
 * it is asked when it can be read again.
 *
 * Where it stands. Before the choice: under the evening's switches with the paragraph that advises arranging it, and directly above the
 * button that comforts. When the answer comes, the line's box is put in once, with its text already in it, so that it has its final height
 * at once: what stands under it moves once, by that height, and not again when its fade (opacity only, rt.css) ends. While the game is
 * paused on the panel of Lamech's death the state cannot change (the panel holds every other control), so nothing moves there after that.
 * Where time can run (the overview, a member's panel), a new answer may change the line, or take it away, while the place is open; then
 * the buttons under it move by the difference of its height. While a pointer is over the button or pressed on it (the finger a moving
 * button would betray), nothing is moved: a line that would change keeps its box, empty, and a line that would come is not yet put in,
 * until the pointer has left the button. The focus holds nothing: for a keyboard, and after a click, the text and the description follow
 * the answer at once.
 */
import type { RtStayCost } from '../../app/rt-interface.ts';
import { rt } from '../../sim/index.ts';
import type { RtView } from '../../sim/index.ts';
import { h } from '../dom.ts';
import { schedule } from './budget.ts';
import { say } from './keys.ts';
import { EVENING_ASKED, offered, stayLine } from './stay-line.ts';
import type { StayChoice, StayHost } from './stay-line.ts';

/** While time runs, a line held longer than this (real milliseconds) is asked again. */
export const REASK_MS = 6000;

export interface StayLines {
  /**
   * The line of a place that offers `choice`: a paragraph that stays empty and hidden until the answer is there. `describes` are the
   * controls of the choice: while the line stands, each is described by it (`aria-describedby`), so that a screen reader reads it with the
   * choice and not as an announcement.
   */
  line(choice: StayChoice, describes: readonly HTMLElement[]): HTMLElement;
  /** On every update of the screen: says which places show a choice, asks where an answer is due, writes the lines. */
  update(view: RtView): void;
  /** Another game: nothing held is kept. */
  forget(): void;
}

interface Place {
  readonly node: HTMLElement;
  readonly describes: readonly HTMLElement[];
  /** Whether the line's box is kept, empty and at its height, while a pointer is on the choice's button. */
  kept: boolean;
}

/** Controls a pointer is over or pressed on (a touch is over its control from its press to its lift). */
const pointed = new WeakSet<HTMLElement>();

/** Follows the pointer on `control`; `release` runs when it has left. */
function watch(control: HTMLElement, release: () => void): void {
  control.addEventListener('pointerenter', () => pointed.add(control));
  const leave = (): void => {
    pointed.delete(control);
    release();
  };
  control.addEventListener('pointerleave', leave);
  control.addEventListener('pointercancel', leave);
}

/**
 * What the player has set that the answer rests on, beyond the tick (staycost.ts plays from the routine, the gatherings, each member's
 * role, zone, way, errand and recall, the season of Lamech's death, the skills and the regions): the routine as the view gives it, each
 * member's role, zone, order (its kind, place, tools and stage, without how far it has come) and recall, the two gatherings and the skill
 * in focus. The regions change at a season's end or with an alert, which stops the clock; the skills are learned at a season's end.
 */
function workOf(view: RtView): string {
  return JSON.stringify([
    view.routine,
    view.members.map((m) => [m.role, m.zone, m.order ? [m.order.kind, m.order.settlement, m.order.point, m.order.sets, m.order.stage] : null, m.recalled, m.consent]),
    view.talk,
    view.comfort,
    view.focus,
  ]);
}

interface Held {
  /** The moment the answer is of: its view (the state's), tick and season, what the player had set, the clock, and when it was asked. */
  view: RtView | null;
  tick: number;
  season: number;
  work: string;
  running: boolean;
  speed: number;
  at: number;
  /** The answer, or `pending` while the question waits for its turn. */
  answer: RtStayCost | null | 'pending';
  /** While a question is asked again, the answer before it stands, so that the line does not blink off and on. */
  before: RtStayCost | null;
}

let ids = 0;

/** The lines of one screen. `later` puts a question off the frame that shows the place (a test may run it by hand). */
export function stayLines(host: StayHost, later: (run: () => void) => void = offFrame): StayLines {
  const places: Record<StayChoice, Place[]> = { evening: [], comfort: [] };
  const held: Partial<Record<StayChoice, Held>> = {};
  /** Whether the choice was in view at the last update, and whether a panel of the game covers every place of it. */
  const inView: Record<StayChoice, boolean> = { evening: false, comfort: false };
  const covered: Record<StayChoice, boolean> = { evening: false, comfort: false };
  let lastView: RtView | null = null;

  // Questions wait in turn, one to a task; none starts while a pointer is pressed on the page or the page is hidden.
  const queue: StayChoice[] = [];
  let scheduled = false;
  const pressed = new Set<number>();
  const doc = document;
  doc.addEventListener('pointerdown', (event) => pressed.add((event as PointerEvent).pointerId), true);
  const lift = (event: Event): void => {
    pressed.delete((event as PointerEvent).pointerId);
    if (pressed.size === 0) kick();
  };
  doc.addEventListener('pointerup', lift, true);
  doc.addEventListener('pointercancel', lift, true);
  doc.addEventListener('visibilitychange', () => kick());

  // A place is shown while its node stands on the page: the node itself is hidden while it holds no line, so its parent is asked.
  const shown = (place: Place): boolean => {
    const parent = place.node.parentElement;
    return place.node.isConnected && parent !== null && parent.closest('[hidden]') === null;
  };
  // A panel of the game (a dialog that holds the game's other controls) covers every place outside it.
  const coveredNow = (place: Place): boolean => {
    const modal = doc.querySelector('.rt-overlay:not([hidden]) [aria-modal="true"]');
    return modal !== null && place.node.closest('[aria-modal="true"]') === null;
  };

  function write(choice: StayChoice): void {
    const entry = held[choice];
    const line = !entry ? null : stayLine(entry.answer === 'pending' ? entry.before : entry.answer);
    const text = line ? say(line) : '';
    for (const place of places[choice]) {
      const node = place.node;
      const changes = node.textContent !== text || node.hidden !== (line === null);
      if (changes && place.describes.some((control) => pointed.has(control))) {
        // A pointer is on the button: nothing under it moves. A line that stands keeps its box, empty (what it said may no longer hold),
        // and is described by nothing; a line that is not there yet waits.
        if (!node.hidden && !place.kept) {
          place.kept = true;
          node.style.setProperty('height', `${String(node.getBoundingClientRect().height)}px`);
          node.textContent = '';
          for (const control of place.describes) if (control.getAttribute('aria-describedby') === node.id) control.removeAttribute('aria-describedby');
        }
        continue;
      }
      if (place.kept) {
        place.kept = false;
        node.style.setProperty('height', '');
      }
      if (node.textContent !== text) node.textContent = text;
      node.hidden = line === null;
      for (const control of place.describes) {
        if (line) control.setAttribute('aria-describedby', node.id);
        else if (control.getAttribute('aria-describedby') === node.id) control.removeAttribute('aria-describedby');
      }
    }
  }

  function kick(): void {
    if (scheduled || queue.length === 0) return;
    scheduled = true;
    later(run);
  }

  /** One question, then the next in a later task, after a painted frame. */
  function run(): void {
    scheduled = false;
    if (pressed.size > 0 || doc.hidden) return; // the lift, or the page shown again, kicks it on
    const choice = queue.shift();
    if (choice) {
      const entry = held[choice];
      if (entry && entry.answer === 'pending') {
        if (!inView[choice] || !lastView || !offered(choice, lastView)) delete held[choice];
        else if (!covered[choice]) {
          const view = lastView;
          const clock = host.clock();
          entry.answer = choice === 'evening' ? host.eveningCost(EVENING_ASKED) : host.comfortCost();
          entry.view = view;
          entry.tick = view.tick;
          entry.season = rt.seasonIndexOf(view.tick);
          entry.work = workOf(view);
          entry.running = clock.running;
          entry.speed = clock.speed;
          entry.at = schedule.now();
          write(choice);
        }
        // Covered: it stays pending, and is asked when the place can be read again.
      }
    }
    kick();
  }

  function ask(choice: StayChoice, view: RtView, again: boolean): void {
    const old = held[choice];
    const before = again && old ? (old.answer === 'pending' ? old.before : old.answer) : null;
    const clock = host.clock();
    held[choice] = { view: null, tick: view.tick, season: rt.seasonIndexOf(view.tick), work: workOf(view), running: clock.running, speed: clock.speed, at: schedule.now(), answer: 'pending', before };
    write(choice);
    if (!queue.includes(choice)) queue.push(choice);
    kick();
  }

  /** Whether the answer held no longer is of the moment the game stands on. */
  function stale(entry: Held, view: RtView): boolean {
    const clock = host.clock();
    if (!clock.running) return view !== entry.view;
    return (
      rt.seasonIndexOf(view.tick) !== entry.season ||
      (entry.running && clock.speed !== entry.speed) ||
      workOf(view) !== entry.work ||
      schedule.now() - entry.at >= REASK_MS
    );
  }

  return {
    line(choice, describes) {
      const node = h('p', 'rt-stay-line');
      node.id = `rt-stay-line-${String(++ids)}`;
      node.hidden = true;
      places[choice].push({ node, describes, kept: false });
      for (const control of describes) watch(control, () => write(choice));
      write(choice);
      return node;
    },
    update(view) {
      lastView = view;
      for (const choice of ['evening', 'comfort'] as const) {
        places[choice] = places[choice].filter((place) => place.node.isConnected);
        const showing = places[choice].filter(shown);
        const now = offered(choice, view) && showing.length > 0;
        const was = inView[choice];
        inView[choice] = now;
        covered[choice] = showing.length > 0 && showing.every(coveredNow);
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
        else if (entry.answer === 'pending') {
          if (!covered[choice] && !queue.includes(choice)) {
            queue.push(choice);
            kick();
          }
        } else if (!covered[choice] && stale(entry, view)) ask(choice, view, true);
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

/** After the frame that shows the place has been painted: the next frame, then a timer, so that the drawing is not held up by the question. */
function offFrame(run: () => void): void {
  schedule.later(() => setTimeout(run, 0));
}
