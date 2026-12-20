/**
 * What the "How to play" screen says about the controls, as data: one row per control, with the translation keys of its label and of
 * its words, the names of the game's own buttons that the words hold (each a key of its own, so that a name on a button and the name in
 * the words never differ), and, for a key of the keyboard, the `KeyboardEvent.key` values it stands for. A unit test
 * (`tests/unit/ui/howto-controls.test.ts`) holds these keys against the code that binds them: the map's keys against `src/render/input.ts`,
 * the play screen's keys and the keys of choosing a place against their sources, and each key named in the words against the words.
 */
import type { TextKey } from '../../i18n/index.ts';

export const DEVICES = ['mouse', 'keyboard', 'touch', 'time'] as const;
export type Device = (typeof DEVICES)[number];

/** Where the code binds a key: on the map (`MapInput`), on the play screen, while a place is chosen, or in the browser itself (Tab). */
export type KeyScope = 'map' | 'play' | 'pick' | 'browser';

export interface ControlRow {
  readonly id: string;
  readonly device: Device;
  readonly label: TextKey;
  readonly text: TextKey;
  /** The placeholders of `text` and the key of the name each stands for (a button or a panel of the game, as it is written there). */
  readonly names?: Readonly<Record<string, TextKey>>;
  /** The keys of the keyboard the row names, by `KeyboardEvent.key`, with where the code binds them. */
  readonly keys?: readonly { readonly key: string; readonly scope: KeyScope }[];
  /** Keys that do the same and are not named (the code takes `=` for `+`, and `_` for `−`). */
  readonly alsoKeys?: readonly string[];
  /** What the row's words show for the keys, by language: a letter, a digit or a sign stands as it is, the others by the words below. */
  readonly shown?: { readonly en: readonly string[]; readonly de: readonly string[] };
}

const choose = { choose: 'ui.plan.choose_on_map' } as const;

export const CONTROL_ROWS: readonly ControlRow[] = [
  // The mouse.
  { id: 'mouse_move', device: 'mouse', label: 'ui.howto.row_move', text: 'ui.howto.mouse_move' },
  { id: 'mouse_zoom', device: 'mouse', label: 'ui.howto.row_zoom', text: 'ui.howto.mouse_zoom' },
  { id: 'mouse_turn', device: 'mouse', label: 'ui.howto.row_turn', text: 'ui.howto.mouse_turn' },
  { id: 'mouse_north', device: 'mouse', label: 'ui.howto.row_north', text: 'ui.howto.mouse_north' },
  { id: 'mouse_select', device: 'mouse', label: 'ui.howto.row_select', text: 'ui.howto.mouse_select' },
  { id: 'mouse_planning', device: 'mouse', label: 'ui.howto.row_planning', text: 'ui.howto.mouse_planning' },
  { id: 'mouse_pick', device: 'mouse', label: 'ui.howto.row_pick', text: 'ui.howto.mouse_pick', names: choose },
  // The keyboard.
  {
    id: 'key_move',
    device: 'keyboard',
    label: 'ui.howto.row_move',
    text: 'ui.howto.key_move',
    keys: [
      { key: 'ArrowLeft', scope: 'map' },
      { key: 'ArrowRight', scope: 'map' },
      { key: 'ArrowUp', scope: 'map' },
      { key: 'ArrowDown', scope: 'map' },
    ],
    shown: { en: ['arrow keys'], de: ['Pfeiltasten'] },
  },
  {
    id: 'key_zoom',
    device: 'keyboard',
    label: 'ui.howto.row_zoom',
    text: 'ui.howto.key_zoom',
    keys: [
      { key: '+', scope: 'map' },
      { key: '-', scope: 'map' },
    ],
    alsoKeys: ['=', '_'],
    shown: { en: ['+', '−'], de: ['Plus', 'Minus'] },
  },
  {
    id: 'key_turn',
    device: 'keyboard',
    label: 'ui.howto.row_turn',
    text: 'ui.howto.key_turn',
    keys: [
      { key: 'q', scope: 'map' },
      { key: 'e', scope: 'map' },
    ],
    shown: { en: ['Q', 'E'], de: ['Q', 'E'] },
  },
  { id: 'key_pause', device: 'keyboard', label: 'ui.howto.row_pause', text: 'ui.howto.key_pause', keys: [{ key: ' ', scope: 'play' }], shown: { en: ['Space'], de: ['Leertaste'] } },
  {
    id: 'key_speed',
    device: 'keyboard',
    label: 'ui.howto.row_speed',
    text: 'ui.howto.key_speed',
    keys: [
      { key: '1', scope: 'play' },
      { key: '2', scope: 'play' },
      { key: '3', scope: 'play' },
    ],
    shown: { en: ['1', '2', '3'], de: ['1', '2', '3'] },
  },
  { id: 'key_close', device: 'keyboard', label: 'ui.howto.row_close', text: 'ui.howto.key_close', keys: [{ key: 'Escape', scope: 'play' }], shown: { en: ['Escape'], de: ['Escape'] } },
  { id: 'key_focus', device: 'keyboard', label: 'ui.howto.row_focus', text: 'ui.howto.key_focus', keys: [{ key: 'Tab', scope: 'browser' }], shown: { en: ['Tab'], de: ['Tab'] } },
  {
    id: 'key_pick',
    device: 'keyboard',
    label: 'ui.howto.row_pick',
    text: 'ui.howto.key_pick',
    keys: [
      { key: 'ArrowLeft', scope: 'pick' },
      { key: 'ArrowRight', scope: 'pick' },
      { key: 'ArrowUp', scope: 'pick' },
      { key: 'ArrowDown', scope: 'pick' },
      { key: 'Enter', scope: 'pick' },
      { key: 'Escape', scope: 'pick' },
    ],
    shown: { en: ['arrow keys', 'Enter', 'Escape'], de: ['Pfeiltasten', 'Enter', 'Escape'] },
  },
  // The touch screen.
  { id: 'touch_move', device: 'touch', label: 'ui.howto.row_move', text: 'ui.howto.touch_move' },
  { id: 'touch_zoom', device: 'touch', label: 'ui.howto.row_zoom', text: 'ui.howto.touch_zoom' },
  { id: 'touch_turn', device: 'touch', label: 'ui.howto.row_turn', text: 'ui.howto.touch_turn' },
  { id: 'touch_north', device: 'touch', label: 'ui.howto.row_north', text: 'ui.howto.touch_north' },
  { id: 'touch_select', device: 'touch', label: 'ui.howto.row_select', text: 'ui.howto.touch_select' },
  { id: 'touch_planning', device: 'touch', label: 'ui.howto.row_planning', text: 'ui.howto.touch_planning' },
  { id: 'touch_pick', device: 'touch', label: 'ui.howto.row_pick', text: 'ui.howto.touch_pick', names: choose },
  // Time, with every device (the buttons of the time bar).
  { id: 'time_pause', device: 'time', label: 'ui.howto.row_pause', text: 'ui.howto.time_pause', names: { pause: 'ui.rt.time.pause', resume: 'ui.rt.time.resume' } },
  {
    id: 'time_speed',
    device: 'time',
    label: 'ui.howto.row_speed',
    text: 'ui.howto.time_speed',
    names: { speed1: 'ui.rt.time.speed_1', speed2: 'ui.rt.time.speed_2', speed4: 'ui.rt.time.speed_4', resume: 'ui.rt.time.resume' },
  },
  { id: 'time_auto', device: 'time', label: 'ui.howto.row_auto', text: 'ui.howto.time_auto' },
];

/** The group headings, in the order of the screen. */
export const DEVICE_HEADINGS: Readonly<Record<Device, TextKey>> = {
  mouse: 'ui.howto.group_mouse',
  keyboard: 'ui.howto.group_keyboard',
  touch: 'ui.howto.group_touch',
  time: 'ui.howto.group_time',
};

/** The first steps: where things are, never which choice is wise. */
export const STEP_ROWS: readonly ControlRow[] = [
  { id: 'step_start', device: 'time', label: 'ui.howto.step_start_label', text: 'ui.howto.step_start', names: { resume: 'ui.rt.time.resume' } },
  { id: 'step_family', device: 'time', label: 'ui.howto.step_family_label', text: 'ui.howto.step_family' },
  { id: 'step_work', device: 'time', label: 'ui.howto.step_work_label', text: 'ui.howto.step_work', names: { work: 'ui.rt.member.work', change: 'ui.rt.member.change_place' } },
  {
    id: 'step_errands',
    device: 'time',
    label: 'ui.howto.step_errands_label',
    text: 'ui.howto.step_errands',
    names: { errands: 'ui.rt.member.errands', explore: 'ui.order.explore', warn: 'ui.order.warn', smith: 'ui.order.visit_smith' },
  },
  {
    id: 'step_routine',
    device: 'time',
    label: 'ui.howto.step_routine_label',
    text: 'ui.howto.step_routine',
    names: { overview: 'ui.rt.drawer.open', routine: 'ui.rt.drawer.routine', worship: 'ui.rt.drawer.worship', rest: 'ui.rt.drawer.rest' },
  },
  { id: 'step_design', device: 'time', label: 'ui.howto.step_design_label', text: 'ui.howto.step_design', names: { design: 'ui.bar.design' } },
  { id: 'step_skills', device: 'time', label: 'ui.howto.step_skills_label', text: 'ui.howto.step_skills', names: { skills: 'ui.bar.skills', focus: 'ui.skills.focus' } },
  { id: 'step_notices', device: 'time', label: 'ui.howto.step_notices_label', text: 'ui.howto.step_notices', names: { open: 'ui.rt.notice.open_text', dismiss: 'ui.hud.dismiss' } },
];
