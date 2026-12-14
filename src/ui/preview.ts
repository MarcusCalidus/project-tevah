/**
 * A development hook: mounts one of the side screens by name, with example `deps` made from a controller
 * (`?fixture=<name>&screen=<title|credits|menu|notes|skills|failure|complete|restore>`; `credits` is the title with its credits open). The controller is handed in by
 * `src/app/main.ts`; this file knows it only through the small interface below. The play screen's shell does
 * the real wiring; this is for looking at each piece alone and for the browser tests.
 */
import { keepReferencesWhole } from './references.ts';
import { setLanguage, t } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import type { RaisedNoticeId, SavingStatus, Stored } from '../app/controller-interface.ts';
import { seasonOf } from '../sim/index.ts';
import type { Failure, PlayerView, SeasonPlan, SkillId, SkillInfo } from '../sim/index.ts';
import { mountNotes } from './notes/screen.ts';
import type { Mounted } from './panels/base.ts';
import { mountComplete } from './panels/complete.ts';
import { mountFailure } from './panels/failure.ts';
import { mountRestore } from './panels/restore.ts';
import type { AnyRefusal } from './refusal.ts';
import { mountSkills } from './skills/screen.ts';
import { mountTitle } from './title/screen.ts';
import type { ActionOutcome } from './title/screen.ts';
import type { TitleAction } from './title/flow.ts';

export const PREVIEW_SCREENS = ['title', 'credits', 'menu', 'notes', 'skills', 'failure', 'complete', 'restore'] as const;
export type PreviewScreen = (typeof PREVIEW_SCREENS)[number];
export const isPreviewScreen = (name: string | null): name is PreviewScreen => PREVIEW_SCREENS.includes(name as PreviewScreen);

export type PreviewAction =
  | TitleAction
  | { readonly type: 'set_focus'; readonly skill: SkillId | null }
  | { readonly type: 'restart_season' }
  | { readonly type: 'return_to_year'; readonly year: number; readonly token?: string | undefined };

/** What the preview reads from the controller (the real controller has all of it). */
export interface PreviewController {
  view(): PlayerView | null;
  plan(): SeasonPlan;
  report(): { readonly failure: Failure | null };
  saving(): SavingStatus;
  stored(): Stored;
  notice(): { readonly id: RaisedNoticeId; readonly token: string } | null;
  available(): readonly string[];
  skillStatus(): readonly SkillInfo[] | null;
  restoreYears(): readonly number[] | null;
  subscribe(listener: () => void): () => void;
  dispatch(action: PreviewAction): Promise<ActionOutcome>;
}

const SAMPLE_FAILURE: Failure = { id: 'design_mismatch', params: { section: 'hull' } };

export function showPreview(app: HTMLElement, first: PreviewScreen, controller: PreviewController): void {
  document.title = t('ui.game_title');
  document.documentElement.lang = 'en';
  const host = document.createElement('main');
  host.className = 'preview-host';
  const rotate = document.createElement('div');
  rotate.className = 'screen rotate-screen';
  rotate.setAttribute('role', 'status');
  rotate.textContent = t('ui.rotate_device');
  app.replaceChildren(host, rotate);
  keepReferencesWhole(app);
  let sound = true;
  let current: Mounted | null = null;

  const spot = () => {
    const view = controller.view();
    return view ? { year: view.year, season: seasonOf(view.turn) } : null;
  };
  // The preview's controller always holds the fixture's game, so a new or loaded game drops it (`replace`); a fixed seed stands in for the real one.
  const dispatch = (action: PreviewAction): Promise<ActionOutcome> => {
    const holds = controller.view() !== null;
    if (action.type === 'new_campaign') return controller.dispatch({ ...action, seed: 1, replace: holds || action.replace === true });
    if (action.type === 'load_save' && holds) return controller.dispatch({ ...action, replace: true });
    return controller.dispatch(action);
  };
  const go = (screen: PreviewScreen): void => {
    current?.dispose();
    current = mount(screen);
  };

  function mount(screen: PreviewScreen): Mounted {
    const view = controller.view();
    switch (screen) {
      case 'title':
      case 'credits':
      case 'menu':
        return mountTitle(host, {
          mode: screen === 'menu' ? 'menu' : 'start',
          ...(screen === 'credits' ? { credits: true } : {}),
          current: screen === 'menu' ? spot : () => null,
          stored: () => controller.stored(),
          notice: () => controller.notice(),
          saving: () => controller.saving(),
          subscribe: (listener) => controller.subscribe(listener),
          sound,
          onSound: (on) => {
            sound = on;
          },
          onLanguage: (language: Exclude<Language, 'xx'>) => {
            setLanguage(language);
            document.documentElement.lang = language;
          },
          dispatch,
          onPlay: () => go('skills'),
          onBack: () => go('skills'),
          onRestore: () => go('restore'),
          onNotes: () => go('notes'),
        });
      case 'notes':
        return mountNotes(host, { onBack: () => go('title') });
      case 'skills':
        return mountSkills(host, {
          skills: controller.skillStatus() ?? view?.skills ?? [],
          focus: controller.plan().focusSkill,
          onFocus: (skill) => void dispatch({ type: 'set_focus', skill }).then(() => go('skills')),
          onBack: () => go('menu'),
        });
      case 'failure':
        return mountFailure(host, {
          failure: controller.report().failure ?? SAMPLE_FAILURE,
          available: controller.available(),
          onRestart: () => void dispatch({ type: 'restart_season' }),
          onReturn: () => go('restore'),
        });
      case 'complete':
        return mountComplete(host, { onTitle: () => go('title') });
      case 'restore':
        return mountRestore(host, {
          years: controller.restoreYears() ?? [],
          token: (() => {
            const stored = controller.stored();
            return view?.complete && stored.state === 'present' ? stored.token : undefined;
          })(),
          onRestore: (year, token): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: AnyRefusal }> => dispatch({ type: 'return_to_year', year, token }),
          onCancel: () => go('menu'),
          onDone: () => go('skills'),
        });
    }
  }
  go(first);
}
