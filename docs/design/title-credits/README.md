# Title Screen & Credits Screen Design Prototype

Visual design prototype for **Noah's Ark: Cubit by Cubit (Project Tevah)**, prepared on 2026-12-07 as a reference for integration during the Real-Time with Pause refactor ([Issue #37](https://github.com/MarcusCalidus/project-tevah/issues/37), Phase 3).

## Contents

- [`title-credits-preview.html`](title-credits-preview.html) — Self-contained interactive prototype showing both the **Title Screen** and **Credits & Sources Screen** in English and German (`Has Save` / `Fresh Start`, `Sound On` / `Off`), using the exact `PALETTE` tokens from `src/art/palette.ts` and the bundled `Literata` & `Source Sans 3` fonts.
- [`render_title_sunset.py`](render_title_sunset.py) — Reproducible Blender 5.3 script that renders the static 1920×1080 3D sunset backdrop strictly from Project Tevah's own `.glb` models and PBR textures in `assets/`.
- [`title-3d-sunset.webp`](title-3d-sunset.webp) — Rendered static 3D sunset backdrop (153 KB): half-built 134 m Ark with scaffolding, open side entrance & ramp, Noah's mud courtyard home at human scale, family members working in the distance, grazing hornless ewes & lambs close by in the lower-right foreground, and horizon mountain ridges under golden sunset clouds.

## Reproducing the 3D Sunset Backdrop

Run from the repository root with Blender 5.3 installed:

```bash
blender --background --factory-startup --python-exit-code 1 --python docs/design/title-credits/render_title_sunset.py
cwebp -q 90 docs/design/title-credits/title-3d-sunset.png -o docs/design/title-credits/title-3d-sunset.webp
```

## Compliance with `CONTRIBUTING.md`

- **One palette & bundled fonts (§4):** Every UI token derives from `src/art/palette.ts`; typography uses `Literata` and `Source Sans 3` (`assets/fonts/`).
- **No AI image generator (§4):** The sunset backdrop is rendered in Blender directly from the repository's own `.glb` assets and CC0 PBR textures.
- **No prohibited symbols (§3):** No sun orb, halo, sky rays, cross/`T` icon shapes, Christmas-tree conifers, snow, or rain; hornless ewes & lambs in foreground; single-column Credits rows avoid 4-corner `+` grid gaps; Ark has flat bottom, square ends, side entrance & ramp, and no keel/bow/rudder/sail.
- **Independent non-commercial notice & attribution (§1, §4, §9):** Credits screen opens with the independent non-commercial disclaimer, links to `wol.jw.org` (never copying scripture text), and lists every third-party source from `docs/assets.md`.

## Notes for Wiring Into the App (`refactor/rtwp` Phase 3)

1. Move `render_title_sunset.py` into `tools/blender/title_scene.py`, output `assets/textures/title/title_sunset.webp`, and register it in `assets/manifest.json` (`licence: "own"`, `source: "tools/blender/title_scene.py"`) + `docs/assets.md`.
2. Update `src/ui/title/` and `src/ui/panels/frames.css` to replace the boxed SVG layout with the full-bleed backdrop + left-anchored clay-and-reed plaque and aligned top-right Language/Sound pills.
3. Add a dedicated `src/ui/credits/` screen wired into `src/ui/shell.ts`, pulling third-party entries cleanly from a generated/shared credits data module (staying in sync with `assets/manifest.json`).
4. Move every new/changed player-visible string into `src/lang/en/` and `src/lang/de/` (`needs-check` in `docs/content-check.md`, zero player-facing text in code), and run `npm run gate` with enlarged screenshot review across desktop, tablet, and landscape phone.
