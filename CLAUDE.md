# Project Tevah (Noah's Ark: Cubit by Cubit)

@AGENTS.md

@CONTRIBUTING.md

## The gate: playtest must pass

Nothing is merged into `main` unless all of this passes on the branch, in one run of `npm run gate`:

1. `npm run lint` and `npm run typecheck`
2. `npm run strings`: every key has its text in English and German, and no translation is stale
3. `npm run content:sync`: `docs/content-check.md` and the content index agree
4. `npm run test:unit`
5. `npm run campaign -- --quick`: the headless campaign harness plays seeded campaigns to the end without an unexpected failure
6. `npm run build`
7. `npm run test:e2e`: the browser tests at 1440×900, 1180×820 and 844×390, in English and German

If the gate fails three times on the same problem, stop that line of work and report it in `docs/progress.md`. Never weaken, skip or delete a check to get past it.

On GitHub the gate runs in parts (decided 2026-12-07): CI runs the same commands as `npm run gate` on the exact commit, split over several jobs (the checks in one, the browser tests shared out by window size), and its check named `gate` is green only when every job of the gate has succeeded and every one has built the same site. A unit test (`tests/unit/ci-workflow.test.ts`) fails when CI's commands and the gate's differ. Locally `npm run gate` stays one command and one run.

A merge into `main` publishes the game, so the order is always: gate, review by the `reviewer` agent, merge.

During the refactor to real time (decided 2026-12-14, decision 232): a step is merged into `refactor/rtwp`, which publishes nothing, after its review and after CI's job `checks` has passed on its head commit. The browser jobs still run on the pull request; a red one is cured before the next step builds on it. The whole gate must have passed on `refactor/rtwp` before the closing steps, and nothing about `main` changes.

## How work is organised

- The lead agent plans, delegates, integrates and reviews. Worker tasks go to the subagents in `.claude/agents/`. Subagents do not start other subagents.
- One branch per step (`step/NN-name`), one pull request per step.
- **The real-time refactor (issue 37) is built on the branch `refactor/rtwp`** (decided 2026-12-07). Its steps are branches off it, and their pull requests go into `refactor/rtwp`, where CI runs the whole gate and publishes nothing. Nothing of it reaches `main` before the whole refactor has passed `npm run gate` and the maintainer's playtest. Since its closing steps (32c to 32e) the branch holds the game in real time only; the turn-based engine and interface are deleted, and what stays of them is what a saved game of a published version needs to load. `docs/rtwp-plan.md` says what was built.
- **Texts and notes about scripture are reviewed before they are pushed.** The repository is public. Anything that tells what a verse or a publication says (game texts, `docs/history-notes.md`, the glossary) is committed locally, checked by the `reviewer` agent for its shape against CONTRIBUTING section 1, corrected, and only then pushed.
- After every step: update `docs/progress.md`. After every step that changes what is on screen: `npm run checkpoint -- <step>`.
- Stop and ask the maintainer before: deleting files outside the build output, adding a dependency with a non-permissive license, changing a hard rule, or any change to theology, game rules or scope.

## Where things are

- `docs/Noah's Ark Cubit by Cubit — Game Concept.md`: the concept. Source of truth for scope and decisions.
- `docs/decisions.md`: the maintainer's decisions, with dates.
- `docs/rtwp-rules.md`: the rules of the game in real time with pause (issue 37), and `docs/rtwp-plan.md`: how and in which steps it is rebuilt.
- `docs/tier1-rules.md`: the detailed rules of the turn-based tier 1, on which the real-time rules build.
- `docs/rules-extract.md`: which rules of the Paul of Tarsus project apply here.
- `docs/development.md`: the code's structure and the scripts.
- `docs/content-check.md`: every text the maintainer still has to check on wol.jw.org.
- `docs/progress.md`: what was done, test status, open questions.
