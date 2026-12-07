/**
 * The build-design screen: the player reads the commission for one design section, sets its values, and
 * sees what each choice takes. It shows three things and nothing else: the commission, the choices, the cost.
 *
 * It never tells which option is the commanded one. Every option of every parameter is built by the same
 * function, in the natural order (numbers ascending, the others in the order of `DESIGN_PARAMETERS`), and
 * carries nothing but its own value and whether the player chose it. Nothing is preselected.
 *
 * The screen holds no game state: only which section is open, which parameter the cost panel looks at, and
 * the last refusal. It redraws from the controller's view after every change.
 */
import { glyph } from '../play/glyphs.ts';
import type { GlyphName } from '../play/glyphs.ts';
import { chapterAddress, contentItems } from '../../content/index.ts';
import { getLanguage, t } from '../../i18n/index.ts';
import { designOptionText, designParameterKey, instructionKeys, sectionKey, stageKey } from '../../i18n/keys.ts';
import type { TextKey } from '../../i18n/index.ts';
import { DESIGN_SECTIONS } from '../../sim/index.ts';
import type { DesignOption, DesignParameterDef, DesignParameterId, DesignValues, PlayerView, SectionId } from '../../sim/index.ts';
import { createCheckMark } from '../mark.ts';
import { refusalText } from '../refusal.ts';
import { missingLine } from './missing.ts';
import { label, number } from '../text.ts';
import type { DesignHost, RefusalId } from './host.ts';
import { isSet, orderOptions, parametersOf, sectionAmount, withValue } from './stages.ts';

export interface DesignScreenOptions {
  readonly host: DesignHost;
  /** The sketch of the ark for the design values, as SVG text (`arkPlan` in `src/art`). */
  readonly plan: (design: DesignValues) => string;
  /** Leaves the screen for the map; a "back to the map" button is shown when this is given. */
  readonly onClose?: () => void;
  /** The label of that button, when "back to the map" is not what it does. */
  readonly closeLabel?: string;
  /** The part to open first. */
  readonly open?: SectionId;
  /** The controller allows no change now (after a failure): the choices are shown and cannot be pressed, with the reason. */
  readonly readOnly?: boolean;
  /** With `readOnly`: say why (a failed season). A finished game needs no line; the design is simply what it is. */
  readonly readOnlyNote?: boolean;
  /**
   * Called with the content id of the instruction panel that the screen shows (`instruction.hull`, ...) every time it is drawn,
   * and with null when the screen goes: the sound is silent while that panel is up.
   */
  readonly onPanel?: (content: string | null) => void;
}

export interface DesignScreen {
  /** Redraws from the controller's view. */
  refresh(): void;
  destroy(): void;
}

/** A cubit is about 44.5 cm (the glossary line says so); the sketch's metres come from that. */
const CUBIT_METRES = 0.445;
const CUBIT_PARAMETERS: ReadonlySet<DesignParameterId> = new Set<DesignParameterId>(['hull_length', 'hull_width', 'hull_height', 'window_gap']);

type StepState = 'not_set' | 'needed' | 'set' | 'building' | 'locked';
const STATE_KEYS: Readonly<Record<StepState, TextKey>> = {
  not_set: 'ui.design.state.not_set',
  needed: 'ui.design.state.needed',
  set: 'ui.design.state.set',
  building: 'ui.design.state.building',
  locked: 'ui.design.state.locked',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function stateOf(view: PlayerView, section: SectionId): StepState {
  if (view.lockedSections.includes(section)) return 'locked';
  if (!isSet(view.design, section)) return view.designMissing.includes(section) ? 'needed' : 'not_set';
  const inProgress = view.stages.some((stage) => stage.section === section && (stage.current || stage.built > 0));
  return inProgress ? 'building' : 'set';
}

/** The section to open first: the one that must be set now, else the one whose stage is under way. */
function firstSection(view: PlayerView): SectionId {
  return view.designNeeded ?? view.stages.find((stage) => stage.current)?.section ?? 'hull';
}

function metresOf(cubits: number): string {
  return t('ui.design.metres', { metres: Math.round(cubits * CUBIT_METRES * 10) / 10 });
}

/** Moves the focus inside a row of buttons with the arrow keys, Home and End. It does not choose. */
function arrowKeys(row: HTMLElement): void {
  row.addEventListener('keydown', (event) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const buttons = [...row.querySelectorAll<HTMLElement>('button')];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const last = buttons.length - 1;
    const next =
      event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? Math.max(0, at - 1)
        : event.key === 'ArrowRight' || event.key === 'ArrowDown'
          ? Math.min(last, at + 1)
          : event.key === 'Home'
            ? 0
            : last;
    event.preventDefault();
    buttons[next]?.focus();
  });
}

export function mountDesignScreen(root: HTMLElement, options: DesignScreenOptions): DesignScreen {
  const { host } = options;
  let open: SectionId | null = options.open ?? null;
  let refusal: RefusalId | null = null;

  const view = (): PlayerView | null => host.view();

  async function choose(section: SectionId, parameter: DesignParameterId, option: DesignOption): Promise<void> {
    // Read only: nothing is sent, whatever the controller would allow.
    if (options.readOnly === true) return;
    const result = await host.dispatch({ type: 'set_design', section, values: { [parameter]: option } });
    refusal = result.ok ? null : result.refusal;
    render();
  }

  function costContent(current: PlayerView, section: SectionId): HTMLElement {
    const box = el('div', 'cost-body');
    const design = current.design;
    const known = isSet(design, section);
    if (!known) {
      box.append(Object.assign(el('p', 'cost-note'), { textContent: t('ui.design.cost_unset') }));
    } else {
      const stages = current.stages.filter((s) => s.section === section);
      const list = el('ul', 'cost-list');
      let unknown = false;
      for (const stage of stages) {
        const item = el('li');
        if (stage.amount === null) {
          unknown = true;
          continue;
        }
        label(item, stage.material === 'pitch' ? 'ui.design.cost.pitch' : 'ui.design.cost.beams', { stage: t(stageKey(stage.stage)), amount: stage.amount });
        if (stage.built > 0) {
          const built = el('span', 'cost-built');
          built.textContent = t('ui.design.cost_built', { built: Math.floor(stage.built) });
          item.append(built);
        }
        list.append(item);
      }
      if (unknown) box.append(Object.assign(el('p', 'cost-note'), { textContent: t('ui.design.cost_needs_hull') }));
      else box.append(list);
    }

    return box;
  }

  function optionButton(section: SectionId, def: DesignParameterDef, option: DesignOption, current: PlayerView, tabbable: boolean): HTMLButtonElement {
    // One function builds every option, so that no option can differ from another by anything but its value and the player's choice.
    const button = el('button', 'option');
    button.type = 'button';
    const chosen = current.design[def.id] === option;
    button.setAttribute('aria-pressed', String(chosen));
    if (chosen) button.classList.add('is-chosen');
    if (current.lockedSections.includes(section) || options.readOnly === true) button.setAttribute('aria-disabled', 'true');
    if (options.readOnly === true) button.disabled = true;
    button.tabIndex = tabbable ? 0 : -1;
    button.dataset['focus'] = `option:${def.id}:${String(option)}`;
    button.dataset['parameter'] = def.id;
    button.dataset['value'] = String(option);
    const picture = el('span', 'option-icon');
    picture.append(glyph(PARAMETER_GLYPHS[def.id]));
    const main = el('span', 'option-main');
    main.textContent = designOptionText(def.id, option);
    button.append(picture, main);
    if (CUBIT_PARAMETERS.has(def.id)) {
      const sub = el('span', 'option-sub');
      sub.textContent = metresOf(Number(option));
      button.append(sub);
    }
    // What the section would take with this option, as an amount; it says nothing about which option to choose.
    const amount = sectionAmount(withValue(current.design, def.id, option), section);
    if (amount !== null) {
      const cost = el('span', 'option-cost');
      const pitch = current.stages.find((stage) => stage.section === section)?.material === 'pitch';
      label(cost, pitch ? 'ui.design.option_cost.pitch' : 'ui.design.option_cost.beams', { amount });
      button.append(cost);
    }
    button.addEventListener('click', () => void choose(section, def.id, option));
    return button;
  }

  /**
 * The picture of a kind of choice (the same for every option of a parameter, so that no option is told from another by its
 * picture, and none is marked: only the player's own choice differs).
 */
const PARAMETER_GLYPHS: Readonly<Record<DesignParameterId, GlyphName>> = {
  hull_material: 'fell',
  hull_length: 'measure',
  hull_width: 'measure',
  hull_height: 'measure',
  door_position: 'stay',
  deck_count: 'decks',
  compartments_layout: 'store',
  coating_sides: 'coat',
  window_gap: 'window',
};

function parameterGroup(section: SectionId, def: DesignParameterDef, current: PlayerView): HTMLElement {
    const group = el('div', 'param');
    group.setAttribute('role', 'group');
    const name = el('span', 'param-label');
    name.id = `param-${def.id}`;
    name.textContent = t(designParameterKey(def.id));
    group.setAttribute('aria-labelledby', name.id);
    const row = el('div', 'options');
    const shown = orderOptions(def.options);
    const chosenIndex = shown.findIndex((o) => current.design[def.id] === o);
    shown.forEach((option, index) => row.append(optionButton(section, def, option, current, index === Math.max(0, chosenIndex))));
    arrowKeys(row);
    group.append(name, row);
    return group;
  }

  function stepper(current: PlayerView): HTMLElement {
    const nav = el('nav', 'stepper');
    nav.setAttribute('aria-label', t('ui.design.parts_label'));
    DESIGN_SECTIONS.forEach((section, index) => {
      const state = stateOf(current, section);
      const button = el('button', 'step');
      button.type = 'button';
      button.dataset['section'] = section;
      button.dataset['state'] = state;
      button.dataset['focus'] = `step:${section}`;
      button.tabIndex = section === open ? 0 : -1;
      if (section === open) button.setAttribute('aria-current', 'step');
      const num = el('span', 'step-number');
      num.textContent = number(index + 1);
      const name = el('span', 'step-name');
      name.textContent = t(sectionKey(section));
      const status = el('span', 'step-state');
      status.textContent = t(STATE_KEYS[state]);
      // A part that is checked and built carries a tick; a part that is needed now, a dashed mark; the state is also said in words.
      const mark = el('span', `step-mark${state === 'needed' ? ' is-needed' : ''}`);
      if (state === 'locked') mark.append(glyph('check'));
      else if (state === 'needed') mark.append(glyph('empty'));
      else mark.hidden = true;
      button.append(num, name, status, mark);
      button.addEventListener('click', () => {
        open = section;
        refusal = null;
        render();
      });
      nav.append(button);
    });
    if (options.onClose) {
      const back = el('button', 'btn step-back');
      back.type = 'button';
      back.dataset['focus'] = 'back';
            back.textContent = options.closeLabel ?? t('ui.play.back_to_map');
      back.addEventListener('click', () => options.onClose?.());
      nav.prepend(back);
    }
    arrowKeys(nav);
    return nav;
  }

  function commission(section: SectionId): HTMLElement {
    const keys = instructionKeys(section);
    const panel = el('section', 'panel commission');
    panel.setAttribute('aria-labelledby', 'commission-title');
    const head = el('div', 'commission-head');
    const eyebrow = el('p', 'eyebrow');
    label(eyebrow, 'event.commission.title');
    head.append(eyebrow);
    const mark = createCheckMark(keys.content);
    if (mark) head.append(mark);
    const title = el('h2');
    title.id = 'commission-title';
    label(title, keys.title);
    const body = el('p', 'commission-body');
    label(body, keys.body);
    panel.append(head, title, body);
    const item = contentItems.find((c) => c.id === keys.content);
    const reference = item?.references[0];
    const language = getLanguage() === 'de' ? 'de' : 'en';
    const address = reference ? chapterAddress(reference, language) : undefined;
    const meta = el('p', 'commission-meta');
    if (address) {
      const link = el('a', 'commission-link');
      link.href = address;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      label(link, 'ui.design.commission_link');
      meta.append(link);
    }
    if (meta.childNodes.length > 0) panel.append(meta);
    return panel;
  }

  function sketch(current: PlayerView): HTMLElement {
    const figure = el('figure', 'panel plan');
    const art = el('div', 'plan-art');
    art.setAttribute('role', 'img');
    art.setAttribute('aria-label', t('ui.design.plan_label'));
    art.innerHTML = options.plan(current.design);
    const caption = el('figcaption');
    const d = current.design;
    const line = el('p', 'plan-size');
    if (d.hull_length !== null && d.hull_width !== null && d.hull_height !== null) {
      label(line, 'ui.design.dimensions', {
        length: designOptionText('hull_length', d.hull_length),
        width: designOptionText('hull_width', d.hull_width),
        height: designOptionText('hull_height', d.hull_height),
      });
    } else {
      label(line, 'ui.design.dimensions_unset');
    }
    const scale = el('p', 'plan-note');
    label(scale, 'ui.design.plan_scale');
    caption.append(line, scale);
    figure.append(art, caption);
    return figure;
  }

  function render(): void {
    const focused = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['focus'] : undefined;
    const current = view();
    document.title = t('ui.game_title');
    if (!current) {
      const none = el('p', 'no-game');
      label(none, 'ui.design.no_game');
      root.replaceChildren(none);
      return;
    }
    if (open === null) open = firstSection(current);
    const section = open;

    const title = el('h1', 'visually-hidden');
    label(title, 'ui.design.title');

    const params = el('section', 'panel params');
    params.setAttribute('aria-labelledby', 'params-title');
    const heading = el('h2', 'params-title');
    heading.id = 'params-title';
    label(heading, sectionKey(section));
    params.append(heading);
    for (const def of parametersOf(section)) params.append(parameterGroup(section, def, current));

    // Notes sit above the sketch, where the choices are not pushed out of their panel: a locked part, and a refusal.
    const notices = el('div', 'notices');
    if (current.lockedSections.includes(section)) {
      const note = el('p', 'locked-note');
      label(note, 'ui.refusal.design_section_locked');
      notices.append(note);
    }
    if (options.readOnly === true && options.readOnlyNote !== false) {
      const note = el('p', 'locked-note');
      label(note, 'ui.controller_refusal.season_failed');
      notices.append(note);
    }
    // What still has to be set before the stage that waits can be worked on (the hull's frame waits for the hull and the entrance).
    const waiting = missingLine(current.designMissing, { one: 'ui.design.missing_one', two: 'ui.design.missing_two' });
    if (waiting !== null) notices.append(Object.assign(el('p', 'locked-note'), { textContent: waiting }));
    const status = el('p', 'status');
    status.setAttribute('role', 'status');
    if (refusal !== null) {
      status.classList.add('is-refusal');
      status.textContent = refusalText(refusal);
    }
    notices.append(status);

    const cost = el('section', 'panel cost');
    cost.setAttribute('aria-labelledby', 'cost-title');
    const costTitle = el('h2', 'cost-title');
    costTitle.id = 'cost-title';
    label(costTitle, 'ui.design.cost_heading');
    cost.append(costTitle, costContent(current, section));

    const left = el('div', 'column column-choices');
    options.onPanel?.(instructionKeys(section).content);
    left.append(params, cost);
    const right = el('div', 'column column-reading');
    right.append(commission(section), notices, sketch(current));
    const work = el('div', 'work');
    work.append(left, right);

    root.replaceChildren(title, stepper(current), work);
    if (focused) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focused)}"]`)?.focus();
  }

  const stop = host.subscribe(() => render());
  render();
  return {
    refresh: render,
    destroy: () => {
      stop();
      options.onPanel?.(null);
      root.replaceChildren();
    },
  };
}
