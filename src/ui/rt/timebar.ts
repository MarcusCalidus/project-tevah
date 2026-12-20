/**
 * The time bar, where the turn-based screen had its button to end the season: pause and resume, the speeds 1×, 2× and 4×, the season's
 * medal with how far the season has run (a ring that fills round the medal) and the year, and, while paused, why, in words. A speed is
 * chosen apart from the pause: choosing one never starts time (the controller's `set_speed`), so the speeds stand in a group of their
 * own beside the button that starts and stops. Built once; only what time drives changes in place.
 */
import type { Speed } from '../../app/rt-interface.ts';
import { t } from '../../i18n/index.ts';
import { seasonKey } from '../../i18n/keys.ts';
import { SEASONS } from '../../sim/index.ts';
import type { RtView, SeasonId } from '../../sim/index.ts';
import { button, h } from '../dom.ts';
import { seasonMedal } from '../play/season-medal.ts';
import type { RtCtx } from './ctx.ts';
import { rtGlyph } from './glyphs.ts';
import { say } from './keys.ts';
import { timeModel } from './logic.ts';
import { setText } from './strip.ts';
import { setWordsWhole } from '../text.ts';

const SPEED_KEYS = {
  1: { label: 'ui.rt.time.speed_1', name: 'ui.rt.time.speed_1_name' },
  2: { label: 'ui.rt.time.speed_2', name: 'ui.rt.time.speed_2_name' },
  4: { label: 'ui.rt.time.speed_4', name: 'ui.rt.time.speed_4_name' },
} as const;

export interface TimeBar {
  readonly node: HTMLElement;
  update(view: RtView): void;
}

export function buildTimeBar(ctx: RtCtx): TimeBar {
  const bar = h('section', 'frame rt-timebar');
  bar.setAttribute('aria-label', t('ui.rt.time.label'));
  const row = h('div', 'rt-time-row');

  const toggle = button('', () => void ctx.act({ type: ctx.host.clock().running ? 'pause' : 'resume' }), { className: 'btn btn-primary rt-pause', focus: 'time-toggle' });
  const pauseSign = rtGlyph('pause');
  const resumeSign = rtGlyph('resume');
  const toggleText = h('span', 'rt-pause-text');
  toggle.append(pauseSign, resumeSign, toggleText);

  const speeds = h('div', 'rt-speeds');
  speeds.setAttribute('role', 'group');
  speeds.setAttribute('aria-label', t('ui.rt.time.speed_label'));
  const speedButtons = new Map<Speed, HTMLButtonElement>();
  for (const speed of [1, 2, 4] as const) {
    const node = button(t(SPEED_KEYS[speed].label), () => void ctx.act({ type: 'set_speed', speed }), { className: 'btn rt-speed', focus: `speed:${speed}` });
    node.title = t(SPEED_KEYS[speed].name);
    node.dataset['speed'] = String(speed);
    speedButtons.set(speed, node);
    speeds.append(node);
  }

  const calendar = h('div', 'rt-calendar');
  const ring = h('span', 'rt-ring');
  ring.setAttribute('aria-hidden', 'true');
  // The four medals are made once; the season shows its own (nothing is built again while time runs).
  const medals = new Map(SEASONS.map((id) => [id, seasonMedal(id)] as const));
  for (const medal of medals.values()) {
    medal.classList.add('is-off');
    ring.append(medal);
  }
  const words = h('span', 'rt-calendar-words');
  words.setAttribute('aria-hidden', 'true');
  const year = h('b');
  const season = h('i');
  words.append(year, season);
  const spoken = h('span', 'visually-hidden');
  calendar.append(ring, words, spoken);

  row.append(toggle, speeds, calendar);
  const why = h('p', 'rt-why');
  bar.append(row, why);

  let medalSeason: SeasonId | null = null;
  let shareShown = '';

  function update(view: RtView): void {
    const model = timeModel(view, ctx.host.clock());
    bar.dataset['running'] = String(model.running);
    pauseSign.classList.toggle('is-off', !model.running);
    resumeSign.classList.toggle('is-off', model.running);
    setText(toggleText, t(model.running ? 'ui.rt.time.pause' : 'ui.rt.time.resume'));
    for (const [speed, node] of speedButtons) {
      const pressed = String(speed === model.speed);
      if (node.getAttribute('aria-pressed') !== pressed) node.setAttribute('aria-pressed', pressed);
    }
    if (medalSeason !== model.season) {
      medalSeason = model.season;
      for (const [id, medal] of medals) medal.classList.toggle('is-off', id !== model.season);
      ring.dataset['season'] = model.season;
    }
    const share = (Math.round(model.share * 100) / 100).toFixed(2);
    if (share !== shareShown) {
      shareShown = share;
      ring.style.setProperty('--share', share);
    }
    setText(year, t('ui.hud.year', { year: model.year }));
    setText(season, t(seasonKey(model.season)));
    setText(spoken, say(model.calendar));
    why.hidden = model.paused === null;
    setWordsWhole(why, model.paused ? say(model.paused) : '');
  }

  return { node: bar, update };
}
