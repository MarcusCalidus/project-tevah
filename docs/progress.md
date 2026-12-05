# Progress

Newest entry at the top. Each entry: date, step, what changed, test status, open questions.

## 2026-12-05 · Step 0: kickoff

**What changed**

- Read the concept (`docs/Noah's Ark Cubit by Cubit — Game Concept.md`) and the rule files of paul-of-tarsus (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, at commit `527cf2a`).
- Wrote `docs/rules-extract.md`: every rule of the Paul project with its source and whether it applies here.
- Asked Marco 16 questions in four rounds; all answers are in `docs/decisions.md`.
- Wrote `docs/tier1-rules.md`: the detailed rules and provisional numbers of tier 1.
- Wrote `CLAUDE.md` (with the gate), `AGENTS.md`, `CONTRIBUTING.md`, `docs/development.md`, `README.md`, `LICENSE`, `docs/content-check.md`, `docs/glossary.md`.
- Wrote the ten subagent definitions in `.claude/agents/`, each with `model` and `effort`.

**Findings**

- The installed Claude Code (2.1.337) supports `effort` in subagent frontmatter. It is used as the kickoff table says.
- Subagents can start other subagents by default in this version. No definition lists the Agent tool, so all hand-offs stay with the lead.
- The repository `MarcusCalidus/project-tevah` already existed, private and empty. It is used as `origin`; nothing was created.
- The agent definitions were not loaded when the session began, so the first two worker runs (repository skeleton, lookup of terms and history) used the general-purpose agent with the model and effort from the kickoff table and the definition file as instructions. The definitions loaded later in the same session; from then on the named agents are used.

**Test status**

No code yet. The gate starts with step 1.

**Open questions for Marco** (none of them blocks the next steps)

1. **Names of the four season turns:** farming names (sowing, growing, harvest, fallow) or spring, summer, autumn, winter? Depends on what the account says about seasons before the Flood. Until answered: farming names, and no snow or frost in the art.
2. **The ark's shape and the name of the first build stage.** The concept says "keel and frame". This is checked in *Insight on the Scriptures* before the ark stage drawings (blocking checkpoint 2).
3. **GitHub Pages: settled 2026-12-05.** GitHub refused Pages on the private repository. On Marco's instruction the repository was made public and Pages was enabled with deployment by workflow. Address: https://marcuscalidus.github.io/project-tevah/. Nothing is deployed until the first merge that contains the workflow.
4. **No low-end phone** is available for device tests. The browser tests use CPU throttling as a stand-in, which is weaker than a real device.
5. **`docs/tier1-rules.md` is for your review.** The points most worth your eye: section 8 (what the player can set on the design screen, and that a smaller ark is cheaper but fails the check), section 11 (a region is announced as threatened one season before it becomes unsafe), section 12 (what raises and lowers unity), section 14 (Lamech's death is told when the coating begins).
6. **Release title check** (from the concept, still open): search the trademark registers and the stores for "Noah's Ark: Cubit by Cubit" before publishing under that name. Note that every merge to `main` publishes the prototype under this working title.

**Next**

Step 1: repository skeleton (build, lint, test scripts, CI, deploy workflow) by the `test-harness` agent, then step 2: simulation core and campaign harness.
