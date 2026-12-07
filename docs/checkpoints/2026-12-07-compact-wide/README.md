# Checkpoint: compact-wide

Date: 2026-12-07

Screenshots of the compact wide layout (`data-layout='compact'`, decision 153): a window 1100 px wide or more and 600 to 739 px high, as a laptop's browser leaves it. Sizes: 1366×650 and 1100×600 in English and German, and 1280×620 for the strip with its cards (`midgame-…`) and with a member chosen and "this season" open (`season-member-…`). The midgame fixture; `*-de` is German.

## What changed

- The wide layout's parts in the wide layout's places: the stocks with their names, the two cards, the portrait tiles with name tags, the round buttons with their labels, the end button.
- Made to fit the height: the cards are shorter (a smaller ark picture, a wider card, less padding), and "This season" with the plan's lines is behind its round button next to the end button; it opens as a card under the strip that scrolls inside itself and ends above the notices and the end button. While it is open, a chosen member's panel steps aside; while the question about ending the season is asked, the round button waits.
- The name of that round button stands on a small plaster tag, so that it reads over the map.
- Under 1180 px the right column is 440 px wide, so that it never reaches the last portrait's name tag.

## What to look at

- `commission-*`: the commission fits, with its button in view.
- `midgame-*`: nothing overlaps; the strip is one row; the stocks, the buttons and the portraits show their names.
- `member-*`, `season-*`, `season-member-*`, `ending-*`: the member's panel scrolls inside itself; the card of "this season" stays inside the window and clear of the end button; the question about ending is whole.
- `report-*`, `design-*`, `skills-*`, `notes-*`, `restore-*`: the other screens at this height (they keep their own layouts).
- `widefont-1100x600-de` and `widefont-1366x650-de`: the system's wide fallback font in German. At 1100 px the strip needs two rows (the six stocks stay on one line); at 1180 px and more it stays one row.
- No cross or plus shape where pebbles, cards or tiles meet.
