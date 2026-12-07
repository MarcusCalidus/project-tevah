# Checkpoint: compact-wide

Date: 2026-12-07

Screenshots of the compact wide layout (`data-layout='compact'`, decision 153): a window 1100 px wide or more and 600 to 739 px high, as a laptop's browser leaves it. Sizes: 1366×650 and 1100×600 in English and German, 820×1180 (`mid`) and 500×800 (`narrow`) with the season card open, and 1280×620 for the strip with its cards (`midgame-…`) and with a member chosen and "this season" open (`season-member-…`). The midgame fixture; `*-de` is German.

## What changed

- The wide layout's parts in the wide layout's places: the stocks with their names, the two cards, the portrait tiles with name tags, the round buttons with their labels, the end button.
- Made to fit the height: the cards are shorter (a smaller ark picture, a wider card, less padding), and "This season" with the plan's lines is behind its round button next to the end button. It opens as a card under the strip that ends above the notices and the end button and scrolls inside itself.
- The card shows a soft fade at its lower edge while there is more below, gone at the end (`season-end-*` shows it scrolled to its end, with the plan's lines whole); it never ends on a label whose control is hidden.
- From the keyboard, Enter on the button puts the focus into the card, Tab walks through it and goes back to the button, Escape closes it and returns to the button.
- While the card is open, a chosen member's panel steps aside (Noah stays highlighted on his tile); when the card closes the panel is back (`member-*`).
- While the question about ending the season is asked, the round button of "this season" waits.
- The name of that round button stands on a small plaster tag in every state (focused, hovered, a finger resting), in `compact`, `mid` and `narrow`.
- Under 1180 px (`full` and `compact`) the portraits are 64 px, so that the right column (490 px) never reaches the last portrait's name tag.

## What to look at

- `commission-*`: the commission fits, with its button in view.
- `midgame-*`: nothing overlaps; the strip is one row; the stocks, the buttons and the portraits show their names.
- `season-*`, `season-member-*`, `season-end-*`: the card stays inside the window and clear of the end button, the fade, the tag under the button, and the plan's lines at the end.
- `season-mid-*`, `season-narrow-*`: the same card in `mid` and `narrow`, with the button focused and its tag.
- `member-*`, `ending-*`: the member's panel scrolls inside itself; the question about ending is whole.
- `report-*`, `design-*`, `skills-*`, `notes-*`, `restore-*`: the other screens at this height (they keep their own layouts).
- `widefont-1100x600-de` and `widefont-1366x650-de`: the system's wide fallback font in German. At 1100 px the strip needs two rows (the six stocks stay on one line); at 1180 px and more it stays one row.
- No cross or plus shape where pebbles, cards or tiles meet.
