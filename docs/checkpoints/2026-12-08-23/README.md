# Checkpoint: 23

Date: 2026-12-08

Screenshots of the built game at 1440×900 (desktop), 1180×820 (tablet) and 844×390 (landscape phone), in English and German, and of a phone held upright (390×844, the rotate screen) in each language.

## Files

- `compass-desktop-en-turn-1.png`
- `compass-desktop-de-turn-1.png`
- `compass-tablet-en-turn-1.png`
- `compass-tablet-de-turn-1.png`
- `compass-phone-landscape-en-turn-1.png`
- `compass-phone-landscape-de-turn-1.png`
- `compass-phone-portrait-en-turn-1.png`
- `compass-phone-portrait-de-turn-1.png`

## What changed

Step 23 of the refactor into real time with pause: the map's view can turn (the right mouse button dragged, `Q` and `E`, two fingers twisted), and a compass button beside the tracker shows where north is and turns the view back to it. The pictures are taken with `?turn=1`, facing north. Without that hook the view does not turn and the page has no compass (`docs/progress.md`, U55).

## What to look at

- The compass: a soft-cornered tile beside the tracker with one kite-shaped needle, pale while the view faces north. It is clear of the stocks, the tracker, the family's tiles and the notices in all three sizes and in both languages.
- Enlarged, the needle is one piece with one outline: no line runs across it, at north or turned.
- Nothing else on the screen has changed. Views of the turned map are not part of this checkpoint: the models are made right from every side in step 26.

