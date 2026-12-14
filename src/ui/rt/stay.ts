/**
 * What a stay at home would keep the family from (decision 204): one plain line where the choice is made, as a fact and not as advice. Three
 * choices bring the whole family home outside the calendar's dates: arranging the worship evening after a coming home was due, comforting
 * one another after Lamech's death, and switching the rest days on (decision 234: a rest alone where rest has been neglected, or a coming
 * home under way made longer by its rest). Where the simulation answers that the stay keeps the household from a harvest, a sowing or
 * (the lead's reading U70, 12) the tending of what is sown, the line names it, says whether it is under way or about to begin, and says
 * that nobody will be at the fields for it while the family is home. It names no number of fields and no amount (rules section 7: the line is not to promise
 * an amount), never weighs the choice against the fields and never marks either as the wise one. Where the answer is null, nothing stands.
 *
 * When the controller is asked. The answer is the game's own statement, so it must hold while it stands; it takes up to some tenths of a
 * second (the engine plays the stay forward; step 22k: in a worker where one runs), so it is not asked on every tick. While a choice is in
 * view it is asked:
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
 * What it costs. The questions due are sent after the frame that shows the place has been painted (`schedule.later`, then a timer), all
 * of them in that one task (step 22k): sending only hands the question to the controller, whose answer comes later (worked out in a worker,
 * or where none runs on the main thread, one question to a task as before), and the questions sent together are asked on one state, whose
 * play the engine then shares between them. A question that is being worked out is asked again where the moment it was asked on no longer
 * holds (as an answer would be), and the answer of an ask that is no longer the one held is dropped here, in one place. No question is
 * sent while a pointer is pressed anywhere on the page (on the map, a panel or a button): it waits until the pointer lifts; and an answer
 * that comes during a press (it was sent before) is written when the press lifts, so that nothing on the page moves under a finger. A
 * press is counted once per pointer and forgotten when the pointer lifts or is cancelled, when the window loses the focus and when the
 * page is hidden or shown (a lift outside the window is never heard). Should a question that is due wait behind a press for
 * REASK_MS, the line that stands is no longer vouched for: it is taken out of its box (the box kept at its height, empty and describing
 * nothing, as under a pointer on its button) until the answer is there; where the press is on the line's own button, the rule of that
 * button holds instead. Nothing is asked while the page is hidden, or for a place that a panel of the game covers (the panel over the
 * overview): it is asked when it can be read again. When the screen is thrown away (`dispose`), its listeners go, nothing waits, and an
 * answer that would still come is dropped.
 *
 * Where it stands. Before the choice: under the evening's switches with the paragraph that advises arranging it, directly above the
 * button that comforts, and directly above the rest switch (only while it is off: switched on, the answer is null and the line goes). When the answer comes, the line's box is put in once, with its text already in it, so that it has its final height
 * at once: what stands under it moves once, by that height, and not again when its fade (opacity only, rt.css) ends. While the game is
 * paused on the panel of Lamech's death the state cannot change (the panel holds every other control), so nothing moves there after that.
 * Where time can run (the overview, a member's panel), a new answer may change the line, or take it away, while the place is open; then
 * the buttons under it move by the difference of its height. While a pointer is over the button or pressed on it (the finger a moving
 * button would betray), nothing is moved: a line that would change keeps its box, empty, and a line that would come is not yet put in,
 * until the pointer has left the button. The focus holds nothing: for a keyboard, and after a click, the text and the description follow
 * the answer at once.
 */
import type { RtStayAnswer, RtStayCost } from '../../app/rt-interface.ts';
import { rt } from '../../sim/index.ts';
import type { RtView } from '../../sim/index.ts';
import { h } from '../dom.ts';
import { schedule } from './budget.ts';
import { say } from './keys.ts';
import { EVENING_ASKED, offered, STAY_CHOICES, stayLine } from './stay-line.ts';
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
  /** The screen is thrown away: the listeners go, nothing waits any longer, and nothing is asked or written after this. */
  dispose(): void;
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
 * What the answer rests on beyond the tick, as the view shows it (staycost.ts plays from the routine, the gatherings, each member's role,
 * zone, way, errand and recall, the season of Lamech's death, the skills and the regions as they stand): the routine, each member's role,
 * zone, order (its kind, place, tools and stage, without how far it has come) and recall, the two gatherings, the skill in focus, each
 * region's state and the window of each threatened region (its alert's season). A region may change while time runs without stopping the
 * clock (a region safe or unsafe again never pauses, a threatened one only with the player's switch for alerts), so it is in the key; the
 * skills are learned at a season's end.
 */
function workOf(view: RtView): string {
  return JSON.stringify([
    view.regions.map((r) => [r.id, r.status]),
    view.alerts.map((a) => [a.region, a.unsafeAfter]),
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
  /** The answer, or `pending` while the question waits for its turn or for its answer. */
  answer: RtStayCost | null | 'pending';
  /** Whether the question has been sent and its answer is awaited (step 22k), and the way to stop the limit on that wait. */
  asked: boolean;
  stopLimit?: () => void;
  /**
   * When the question became due (real milliseconds), and whether the line before it is taken out: after waiting REASK_MS behind a
   * press, or (step 22k) after its answer has been awaited REASK_MS. A question asked again while its line is taken out keeps it out.
   */
  due: number;
  blank: boolean;
  /** While a question is asked again, the answer whose line is shown stands, so that the line does not blink off and on. */
  before: RtStayCost | null;
}

let ids = 0;

/**
 * The lines of one screen. `later` puts a question off the frame that shows the place and may return a way to cancel it (a test may run it
 * by hand); `after` runs a function after some real milliseconds and returns a way to cancel it (a test runs it by hand).
 */
export function stayLines(host: StayHost, later: (run: () => void) => (() => void) | void = offFrame, after: (ms: number, run: () => void) => () => void = timer): StayLines {
  const places: Record<StayChoice, Place[]> = { evening: [], comfort: [], rest: [] };
  const held: Partial<Record<StayChoice, Held>> = {};
  /** Whether the choice was in view at the last update, and whether a panel of the game covers every place of it. */
  const inView: Record<StayChoice, boolean> = { evening: false, comfort: false, rest: false };
  const covered: Record<StayChoice, boolean> = { evening: false, comfort: false, rest: false };
  let lastView: RtView | null = null;
  /** The answer whose line was last written, for each choice: what a question asked again keeps standing (`before`). */
  const shownAnswer: Record<StayChoice, RtStayCost | null> = { evening: null, comfort: null, rest: null };
  /** The timers of the questions whose answers are awaited (cancelled by `dispose`). */
  const limits = new Set<() => void>();

  // Questions wait for a painted frame and are sent together; none is sent while a pointer is pressed on the page or the page is hidden.
  const queue: StayChoice[] = [];
  let scheduled = false;
  let cancel: (() => void) | null = null;
  let disposed = false;
  // The pointers pressed on the page, by id: a second press of the same pointer counts once.
  const pressed = new Set<number>();
  const doc = document;
  const press = (event: Event): void => {
    pressed.add((event as PointerEvent).pointerId);
  };
  // The last press lifted: an answer that came during the press is written now (step 22k), and the questions that waited are sent.
  const released = (): void => {
    for (const choice of STAY_CHOICES) write(choice);
    kick();
  };
  const lift = (event: Event): void => {
    pressed.delete((event as PointerEvent).pointerId);
    if (pressed.size === 0) released();
  };
  // A lift outside the window is never heard: losing the focus, or the page hidden or shown, forgets every press.
  const forgetPresses = (): void => {
    pressed.clear();
    released();
  };
  const listening: [EventTarget, string, (event: Event) => void, boolean][] = [
    [doc, 'pointerdown', press, true],
    [doc, 'pointerup', lift, true],
    [doc, 'pointercancel', lift, true],
    [doc, 'visibilitychange', forgetPresses, false],
    [window, 'blur', forgetPresses, false],
  ];
  for (const [target, type, fn, capture] of listening) target.addEventListener(type, fn, capture);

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

  /** A line that stands keeps its box at its height, empty, and describes nothing; a line that is not there yet stays out. */
  function keep(place: Place): void {
    const node = place.node;
    if (node.hidden || place.kept) return;
    place.kept = true;
    node.style.setProperty('height', `${String(node.getBoundingClientRect().height)}px`);
    node.textContent = '';
    for (const control of place.describes) if (control.getAttribute('aria-describedby') === node.id) control.removeAttribute('aria-describedby');
  }

  /**
   * Writes the line of `choice` into its places. While a pointer is pressed anywhere on the page nothing is moved: only a line that is no
   * longer vouched for is taken out of its box (kept at its height); everything else is written when the press lifts (`released`).
   */
  function write(choice: StayChoice): void {
    if (disposed) return;
    const entry = held[choice];
    const answer = !entry ? null : entry.answer === 'pending' ? entry.before : entry.answer;
    const line = stayLine(answer);
    const text = line ? say(line) : '';
    // The line before a question that has waited too long behind a press, or for its answer, is no longer vouched for.
    const blank = entry?.answer === 'pending' && entry.blank;
    const pressing = pressed.size > 0;
    if (!pressing && !blank) shownAnswer[choice] = answer;
    for (const place of places[choice]) {
      const node = place.node;
      const onButton = place.describes.some((control) => pointed.has(control));
      if (blank && !onButton) {
        keep(place);
        continue;
      }
      const changes = node.textContent !== text || node.hidden !== (line === null);
      if (changes && (onButton || (pressing && line === null))) {
        // A pointer is on the button, or pressed on the page and the line is going: nothing moves. A line that stands keeps its box,
        // empty (what it said may no longer hold), and is described by nothing; a line that is not there yet waits.
        keep(place);
        continue;
      }
      // A pointer pressed on the page: a new line waits until it lifts.
      if (changes && pressing) continue;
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
    if (disposed || scheduled || queue.length === 0) return;
    scheduled = true;
    cancel = later(run) ?? null;
  }

  /** The questions due, after a painted frame, all in this one task: each is sent, and its answer is taken when it comes (`receive`). */
  function run(): void {
    scheduled = false;
    cancel = null;
    if (disposed) return;
    if (pressed.size > 0 || doc.hidden) return; // the lift, or the page shown again, kicks it on
    for (const choice of queue.splice(0)) {
      const entry = held[choice];
      if (!entry || entry.answer !== 'pending' || entry.asked) continue;
      if (!inView[choice] || !lastView || !offered(choice, lastView)) delete held[choice];
      else if (!covered[choice]) send(choice, entry, lastView);
      // Covered: it stays pending, and is asked when the place can be read again.
    }
  }

  /** Sends the question of `entry` on the moment `view` shows, and takes its answer when it comes. */
  function send(choice: StayChoice, entry: Held, view: RtView): void {
    const clock = host.clock();
    entry.asked = true;
    entry.view = view;
    entry.tick = view.tick;
    entry.season = rt.seasonIndexOf(view.tick);
    entry.work = workOf(view);
    entry.running = clock.running;
    entry.speed = clock.speed;
    entry.at = schedule.now();
    // Awaited for REASK_MS (a worker that does not answer: the controller then works it out on the main thread): the line that stands
    // is no longer vouched for, and is taken out until the answer is there.
    const limit = after(REASK_MS, () => {
      limits.delete(limit);
      if (disposed || held[choice] !== entry || !entry.asked || entry.blank) return;
      entry.blank = true;
      write(choice);
    });
    limits.add(limit);
    entry.stopLimit = () => {
      limits.delete(limit);
      limit();
    };
    const answer = choice === 'evening' ? host.eveningCost(EVENING_ASKED) : choice === 'comfort' ? host.comfortCost() : host.restCost();
    answer.then(
      (given) => receive(choice, entry, given),
      () => receive(choice, entry, 'failed'),
    );
  }

  /**
   * An answer comes. An answer `dropped` (overtaken in the controller) is asked again at once; a question that failed is asked again at
   * the next update, as one that has not been sent. What reaches the screen is decided in one place, `write`, which reads only the
   * question held now (`held[choice]`): an answer to a question no longer held changes nothing there, and an answer that comes while a
   * pointer is pressed on the page is written when it lifts.
   */
  function receive(choice: StayChoice, entry: Held, given: RtStayAnswer | 'failed'): void {
    if (disposed || entry.answer !== 'pending') return;
    entry.asked = false;
    entry.stopLimit?.();
    if (given === 'failed') return;
    if (given === 'dropped') {
      if (!queue.includes(choice)) queue.push(choice);
      kick();
      return;
    }
    entry.answer = given;
    write(choice);
  }

  function ask(choice: StayChoice, view: RtView, again: boolean): void {
    const old = held[choice];
    // Asked again: the line shown stands (not an answer that came during a press and is not written yet), and stays out of its box if
    // it was taken out.
    const before = again ? shownAnswer[choice] : null;
    const clock = host.clock();
    const now = schedule.now();
    const blank = again && old?.answer === 'pending' && (old.blank || (old.asked && now - old.at >= REASK_MS));
    held[choice] = { view: null, tick: view.tick, season: rt.seasonIndexOf(view.tick), work: workOf(view), running: clock.running, speed: clock.speed, at: now, answer: 'pending', asked: false, before, due: now, blank };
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
      if (disposed) return;
      lastView = view;
      for (const choice of STAY_CHOICES) {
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
        else if (entry.answer === 'pending' && entry.asked) {
          // Being worked out: asked again where the moment it was asked on no longer holds (the newest ask wins; its answer is dropped).
          if (!covered[choice] && stale(entry, view)) ask(choice, view, true);
        } else if (entry.answer === 'pending') {
          if (!covered[choice] && !queue.includes(choice)) {
            queue.push(choice);
            kick();
          }
          // Due for REASK_MS and held back by a press: the line before it is taken out until the answer is there.
          if (!entry.blank && pressed.size > 0 && schedule.now() - entry.due >= REASK_MS) {
            entry.blank = true;
            write(choice);
          }
        } else if (!covered[choice] && stale(entry, view)) ask(choice, view, true);
      }
    },
    forget() {
      for (const choice of STAY_CHOICES) {
        delete held[choice];
        inView[choice] = false;
      }
    },
    dispose() {
      disposed = true;
      for (const [target, type, fn, capture] of listening) target.removeEventListener(type, fn, capture);
      queue.length = 0;
      for (const stop of limits) stop();
      limits.clear();
      cancel?.();
      cancel = null;
      scheduled = false;
      pressed.clear();
    },
  };
}

/** After `ms` real milliseconds; returns the way to cancel it. */
function timer(ms: number, run: () => void): () => void {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
}

/**
 * After the frame that shows the place has been painted: the next frame, then a timer, so that the drawing is not held up by the
 * question. Returns the way to cancel both.
 */
function offFrame(run: () => void): () => void {
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const next = (): void => {
    frame = null;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, 0);
  };
  if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(next);
  else timer = setTimeout(next, 0);
  return () => {
    if (frame !== null) cancelAnimationFrame(frame);
    if (timer !== null) clearTimeout(timer);
  };
}
