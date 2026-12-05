# Checkpoint: build-design screen

Date: 2026-12-05

Screenshots of the build-design screen (`?fixture=<name>&screen=design`) at 1440×900 (desktop), 1180×820 (tablet) and 844×390 (landscape phone), in English. German follows once the translator has written the new `ui.design.*` lines. Four fixtures give four states: `start` (nothing set), `design` (the decks wait to be set), `midgame` (hull checked, decks under way) and `late` (hull, decks and compartments checked, coating under way), each with two parts open.

## Files

- `start-hull-*`, `start-window-*`: nothing set; the hull's four parameters; the window's single parameter
- `design-open-*`, `design-coating-*`: the part that waits to be set; a part that is not set
- `midgame-hull-*`: a checked part (values shown, frame doubled, note above the sketch); `midgame-decks-*`: a part under way with its cost lines
- `late-open-*`, `late-door-*`: coating under way; the entrance
- `sketch-*-en.png`: the schematic of the ark alone, enlarged, for five designs, to check CONTRIBUTING section 3 point by point

## What to look at

- The commission (parchment panel, link, "not yet checked" mark) and the choices side by side: is it clear what to read and what to set?
- Nothing marks one option as right: no preselection, no order, no colour, no icon. Every option shows its own cost as an amount.
- The sketch: a long box with a flat bottom and square corners; decks as slabs, compartments as partitions that never cross a deck; the window as a gap under a roof that rises one cubit towards the middle (at 1 to 3 cubits it is a thin band, to scale); the entrance in the side, at one end or on top. The person beside the ark is 3.9 cubits tall, to scale, so on the phone he is a few pixels.
