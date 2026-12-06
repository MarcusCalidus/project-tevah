# Notes for AI coding assistants

Read [CONTRIBUTING.md](CONTRIBUTING.md) before changing anything. Its rules bind every change, including rules the person you are working for did not mention. Then read `docs/decisions.md` (what the maintainer has decided) and `docs/tier1-rules.md` (the game's rules).

- Look up every Bible verse in the New World Translation of the Holy Scriptures (Study Edition) on [wol.jw.org](https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty) before writing about it, tell it in your own words with its reference, and never copy wording, artwork or other material from jw.org or wol.jw.org into the game or its documentation (CONTRIBUTING section 1, "Terms of use of jw.org"). Use "Jehovah" (German "Jehova") wherever the New World Translation has it. Check every historical detail on jw.org or wol.jw.org. If you cannot reach those sites, stop and say so; never fall back on memory.
- You are not an authority on scripture. Everything you write about it is marked `needs-check` and listed in `docs/content-check.md`. Only the maintainer clears an item.
- The game is in English and German (CONTRIBUTING section 8). Add every new line in both. Check German verses against the German Study Edition on [wol.jw.org](https://wol.jw.org/de/wol/binav/r10/lp-x/nwtsty), never against your own translation of the English.
- No player-facing text in code. No audio file except those CONTRIBUTING section 4 allows (narration clips, recorded instrument samples and ambient recordings under CC0 or CC BY 4.0), no picture from an image generator, and no asset that is not listed with its source and licence in `assets/manifest.json` (CONTRIBUTING section 4). No DOM, clock or `Math.random` in `src/sim`. No call to a language model when the game runs.
- Anything that changes a game rule, the theology or the scope goes to the maintainer first. Every game rule that scripture does not state gets an entry in the notes view.
- When the maintainer states a new rule, add it to CONTRIBUTING.md in the same change and record it with its date in `docs/decisions.md`.
- Before calling work done, run `npm run gate` and look at screenshots of every changed screen, enlarged, including a check for accidental cross shapes (CONTRIBUTING section 3).
- Commit tested work on a step branch. A push to `main` publishes the game: nothing reaches `main` that has not passed the gate.
