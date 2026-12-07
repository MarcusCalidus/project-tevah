# Blender model scripts

Every model in `assets/models/` is built by the Python scripts in this folder, run by Blender 5.3
without its window. Nothing is modelled by hand. Two third-party sources, both CC0 and both by
pistachio on OpenGameArt, stand under the figures (decisions 61 and 80): the base body "Human
Basemeshes", https://opengameart.org/content/human-basemeshes, kept as data in
`base/human_basemeshes.json` (written from the downloaded .blend by `figures_base.py -- --extract`),
and the head "2 Human Head Basemeshes", https://opengameart.org/content/2-human-head-basemeshes,
kept as `base/human_heads.json` (written from the two .obj files by `figures_base.py -- --extract-heads`).
Both base files are on record in `assets/manifest.json` under `buildInputs`, and every figure's entry
names both sources in its `builtOn` list.

## Commands

| Command | What it does |
| --- | --- |
| `npm run assets:build` | Paints the needle cards, builds every model into `assets/models/*.glb`, checks the budget, writes the models' entries into `assets/manifest.json`, then runs `npm run assets:manifest` to write the checksums. Uses `blender` from the `PATH`, or the program named in `BLENDER`. |
| `npm run assets:manifest` | Adds or updates the checksum of every file under `assets/` and fails on a file without an entry (`-- --check` changes nothing and fails on an out-of-date checksum). The format is described at the top of `tools/assets/manifest.ts`. |
| `blender --background --factory-startup --python tools/blender/build.py -- --only a,b` | Builds only the named models. Add `--cards` to paint the plant cards (`textures.py`) in the same run. |
| `blender --background --factory-startup --python tools/blender/preview.py` | Renders contact sheets into `tools/out/models/` (git-ignored): per page `<page>_tilt.png` (the game's view at its closest zoom, 36 degrees above the ground), `<page>_low.png` (a low side view), `<page>_top.png` (from above) and `<page>_phone.png` (the game's view where a hex is 44 px wide on a phone, 62 degrees, at that size, enlarged 4x). |
| `blender ... --python tools/blender/preview.py -- --each a,b` | One close-up per model in `tools/out/models/each/`: the 36 and 62 degree views, a low view, the 36 degree view from the side and from behind, and a top view side by side. Use this to check shapes from every side. |
| `blender ... --python tools/blender/preview.py -- --stand` | **The picture that matters for the trees.** Forty trees of mixed habits on one 20 m hex, planted as the game plants a wood, seen with the game's perspective camera at three distances side by side (close at 36 degrees, middle at 50, phone at 62 with the hex 44 px wide, enlarged 4x): `stand_full.png` with the full models, `stand_lod.png` with the low-detail ones. |
| `blender ... --python tools/blender/preview.py -- --only trees,houses` | Only the named pages (`trees`, `wood`, `houses`, `settlement`, `camp`, `animals`, `walls`, `ground`, `props`, `nature`). |
| `blender --background --factory-startup --python tools/blender/portraits.py` | Renders the portrait tile of each family member from its figure model (`assets/textures/portraits/portrait_<member>.webp`, 256 px, three-quarter view, on the palette's `forestFloor` read from `src/art/palette.ts`) and puts the files on record in `assets/manifest.json`; run `npm run assets:manifest` after it for the checksums. `-- --only noah,shem` for some members, `-- --out DIR --png` for a look outside `assets/`. |

Run them from the repository root.

## Files

| File | Holds |
| --- | --- |
| `palette.py` | The temporary palette: every colour a model uses, as sRGB hex. To be replaced by values from `src/art/palette.ts` once that lands. |
| `tevah_lib.py` | The `Builder` (sweeps along paths, lathes, noise-shaped blobs, rounded and displaced boxes, ground patches), the material list, ambient occlusion and the export. |
| `models_conifers.py` | Conifers in two habits, pine-like and cypress-like, six individuals each, two young trees of each habit, and a low-detail version of every one (`<name>_lod1.glb`) built from the same plan. |
| `models_trees.py` | Stump, felled trunk, pile of logs, and the bark and trunk helpers. |
| `textures.py` | Textures our own scripts paint: the needle cards (`assets/textures/needle_cards/`) and the plant cards (`assets/textures/plant_cards/`: grass tuft, scrub sprig, fern frond, reed stems), built as geometry and rendered with Workbench onto a transparent background. |
| `models_buildings.py` | Mud houses, the home, the store, settlement clusters, walls, wattle fence, smithy and the smith's wares, the building ground's furniture. |
| `models_camp.py` | Tents of woven goat hair in strips (peaks over every pole, folds in the sag, guy ropes on both long sides), a dry-stone pen in coursed stones, three market stalls (cloth awnings sagging and draping between four stout corner posts; pots, bowls and baskets on a low board and on the ground). |
| `animals_base.py`, `base/quaternius_animals.json` | The CC0 animal pack under the herd (decision 102): Quaternius's "Ultimate Animated Animal Pack", https://quaternius.com/packs/ultimateanimatedanimals.html. The JSON keeps the cow's and the bull's meshes, weights and skeleton and the clips walk, idle, idle_headlow and eating; the script extracted it from the pack's glTF files (`-- --extract <folder>`). On record under `buildInputs`. |
| `models_animals.py` | The herd: the pack's cow and bull recoloured to the palette; our own ewe, lamb, nanny and billy goat built in the pack's manner on its skeleton (the cow's joints); posing from the clips. |
| `animals_build.py` | Writes the six still models the game loads (`cattle_`, `sheep_`, `goat_` + `standing`/`grazing`), the skinned `herd_<animal>.glb` and `_lod1`, and `herd_moves.glb` (one skeleton and four clips for every animal; each file holds its size in a joint `size`). **Its docstring is the renderer's contract for playing them.** |
| `preview_animals.py` | `preview.py -- --animals`: the herd's sheets in `tools/out/models/animals/`. |
| `models_props.py` | Tools (axe, adze, mallet), tar seep, tar heap, pot over a fire pit. |
| `models_nature.py` | Rocks, outcrop, field bank, hedge, sheaves. |
| `models_plants.py` | The ground's dressing: grass patches and low scrub for open land, ferns, mossy rocks and an old broken stump for the forest floor, shore reeds and pebbles for the river's banks. Alpha cards with the plant cards of `textures.py`; its `finish` gives the cards normals of their own (tilted up, or out of the bush's middle) and turns every card's front to the camera's side. |
| `figures_base.py`, `base/human_basemeshes.json` | The CC0 base body (vertices, faces, weights, bones of a male and a female mesh) and the script that extracted it. |
| `models_figures.py` | The eight figures: the base re-posed to a relaxed stance, scaled per person, the covered parts deleted; garments, sash, head coverings, hair, beards, sandals; the shared 25-joint skeleton. |
| `figures_moves.py` | The eight looping moves (stand, walk, carry, fell, hew, stoop, sit_a, sit_b), solved with forward and two-bone IK, written as `figure_moves.glb`. |
| `figures_build.py` | Writes `figure_<name>.glb`, `figure_<name>_lod1.glb`, `figure_moves.glb`, `figure_props.glb`; checks budgets and that each file rests in the stance with the arms down. How the renderer loads them is in its docstring. |
| `portraits.py` | The family's portrait tiles for the interface, rendered from the figure models with the preview's skinning (`preview.py` is imported for it). |
| `glb_io.py` | A small glTF reader: the preview skins the figures from the files as the game will. |
| `models_ark.py` | The ark as a kit of bays: every build step a node (frame, decks, compartments or open holds, tar outside and inside, light gap and roof, the three entrances). The hull rests on squat single blocks under its edge (in `frame_1`), heavy corner timbers rise with the walls at the four corners, the roof's covering has a lip 0.12 m out over the light gap with a thin fascia board (short enough that the gap reads as a light line at every zoom), and the side and end entrances have a heavy frame (lintel on two jambs, flush) and a ramp of earth with planks along its slope between two edge timbers. |
| `models_ark_lod.py` | The kit in low detail (same nodes) and the far stand-ins. |
| `ark_build.py` | Bakes the shade into the kit, sets the node origins, writes `ark_bay_mid`, `ark_bay_end`, their `_lod1` files and `ark_far`, checks the ark's budget. **Its docstring is the renderer's contract: which node shows when, and with which transform for each design.** |
| `ark_textures.py` | Paints `assets/textures/wood_adzed/`: fresh timber with adze scoops, grain along V, eleven tiles to a bay (1.0114 m a tile). |
| `models_ark_gear.py` | The building ground's gear: staging sections with ramps, a notched climbing pole, beam and plank stacks, a tar pot with a stirring pole, chips, a log being hewn on trestles. |
| `preview_ark.py` | `preview.py -- --ark [a,b,c,d,e,f]`: the ark's sheets in `tools/out/models/ark/` (complete ark with people for scale; every build step; three other designs; a close view with gear; silhouettes against a level horizon; low detail and far stand-ins). |
| `build.py`, `preview.py` | The two entry points. `preview.py -- --figures` renders the family's sheets into `tools/out/models/figures/`. |

## Scale, axes, origin

- **One Blender unit is one metre.** Models have their real size: a house is about 5 m long, a pine 9 to 13 m tall.
- **A hex of the map is 20 m across its flat sides.** At 44 px per hex that is 2.2 px per metre, so a house is about 11 px and a sheep 3 px wide. This size was kept: it lets houses, trees and the ark (133.5 m long, about 6.7 hexes) share one scale. The renderer may scale props up for reading.
- **The game's camera** (the renderer's `src/render/camera.ts`): perspective, 30 degrees vertical field of view, north up, never turning; tilted 36 degrees above the ground at the closest zoom, about 62 where a hex is 44 px wide on a phone, 90 in the flat planning view. `preview.py` uses these angles (`PITCH_CLOSE`, `PITCH_MIDDLE`, `PITCH_PHONE`).
- **Axes as exported (glTF, as three.js reads it): +Y is up, the model's front faces +Z.** In Blender the scripts build with +Z up and the front facing -Y; the exporter converts (`export_yup`). The game's camera is meant to look at the front: doorways, the open side of the smithy and the opening of the hearth stones face it. Animals face +X (the camera sees their side).
- **The origin is at ground level in the centre of the model.** Exceptions: the trees' origin is the foot of the trunk. Parts that go into the ground (tree bases, stakes, foot courses) reach a little below 0, and rocks are bedded: each stone's lowest point lies 0.05 to 0.3 m below 0. `build.py` sets down any model whose lowest point is above 0, so nothing floats.

## What a model file holds

- One mesh per file, one glTF primitive per material.
- **COLOR_0** (vertex colour, linear): the palette colour of the part, with **ambient occlusion baked in** (creases, contact with the ground, interiors). No sun is baked: the light comes from the game. The AO is computed by ray casting in `tevah_lib.bake_ao` with a fixed ray set, so it is deterministic.
- **TEXCOORD_0** in metres: one UV unit is one metre of surface. Exception: foliage cards (`needle_card`, `cypress_card`) map the whole card picture, 0 to 1.
- **Materials by name** (`MATERIALS` in `tevah_lib.py`), with roughness and metalness factors; no images are embedded. A material whose name has a folder under `assets/textures/` uses that texture set: `bark_conifer`, `wood_hewn` (also for `wood_end`), `mud_wall`, `rock`, `soil`, `grass`, `earth_trodden`, `thatch`, `wood_adzed` (the ark's timber, tile 1.0114 m), `garment` (a woven-cloth set painted by `figures_build.py`, tile 0.1 m; the family's clothing, drawn double-sided). The others are plain: `needles`, `shrub`, `tar`, `tar_raw`, `tar_coat` (the ark's coat, a dull sheen), `void` (the dark of an opening), `pottery`, `iron`, `cord`, `ash`, `cloth`, `wool`, `hide`, `horn`, and `coals` (a steady emissive glow, never animated here).
- **Foliage cards** (`needle_card` uses `needle_cards/needle_twig.png`, `cypress_card` uses `needle_cards/cypress_sprig.png`; `grass_card`, `scrub_card`, `fern_card` and `reed_card` use `plant_cards/grass_tuft.png`, `scrub_sprig.png`, `fern_frond.png` and `reed_stems.png`): the picture is grey-scale detail with an alpha mask. The renderer draws these materials double-sided (the files say so: `doubleSided`) with an alpha test at 0.5, except where `CARD_ALPHA_TEST` in `src/render/assets.ts` names another (`grass_card` 0.3, `reed_card` 0.35, `cypress_card` 0.25: their thin blades and sprays would vanish in the picture's small copies); every other material is single-sided. Cards sit on a dark core mass, so a tree never shows through.
- **How we suggest the game combines them** (and how `preview.py` does it): base colour = COLOR_0 x (texture luminance / mean luminance of the texture), so that the photo gives detail and the palette keeps the hue; plus the set's normal map (OpenGL convention) and roughness map; texture tile sizes in metres are in `TILE_METRES` in `preview.py`.

## Budget (enforced by `build.py`)

- No model above 20,000 triangles.
- A tree has 300 to 1,500 triangles; its low-detail version (`<name>_lod1`, for distance) at most 150, with the same outline and tones.
- Everything under `assets/` outside `assets/audio/` stays under 32 MiB, and audio under 40 MiB on its own. The numbers are in `tools/asset-check/limits.json`, which the asset check and `build.py` both read; `build.py` enforces the first.
- The ark (`ark_build.py`): the commanded ark complete at full detail, without gear, at most 70,000 triangles; in low detail at most 7,000; all ark files together under 4 MB.

The build fails when one of these is broken. `tools/out/models/build-report.json` lists every model's triangles, bytes and size.

## Determinism

Every random choice comes from `random.Random` seeded by the model's name (`rng_for`), and all noise from `mathutils.noise` (a fixed table). The needle cards are rendered with Workbench, fixed antialiasing and no date or time in the file's metadata. A full build also removes `.glb` files in `assets/models/` that no script makes any more, and their manifest entries. Two runs of `npm run assets:build` give byte-identical `.glb` and card files (checked on 2026-12-05 with Blender 5.3.0). A different Blender version may change the files: the exporter writes its version into each file, and its float output may differ.

## Rules the scripts keep (CONTRIBUTING section 3)

- A conifer is never a stack of cones or discs, and never a symmetric tiered cone. The pine-like crown is one dense, irregular dome of overlapping needle clumps scattered over its envelope (no rings, no tiers, no hole in the middle, no long single frond), with a lower bough on one side. The cypress-like column leans, has a shoulder and a gap, and a blunt top: rounded, bent over or broken into two lobes. The low-detail trees keep this: a dark broken mass with a hint of trunk, never a cone.
- Posts stand at the ends of beams only. The wattle fence's stakes stop level with the top rod inside a closed weave. The trestle's legs splay along the beam as well as across it.
- Tools lean or are stuck at a slant with head and handle in the plane of the camera's view (the y-z plane), so from the game's view the head lies along the handle. From directly side-on (along x) they would show a T. That is accepted because the game's camera is a fixed tilted view with north up and can never look from there; if the camera ever turns, these props must be revisited.
- Foliage cards are never set as pairs crossing at right angles (plus signs from above): they fan along each bough or hug the cypress column at uneven angles. A grass tuft's two cards stand side by side 20 to 30 degrees apart, never meeting in one point; reeds lean in clumps; pebbles are faceted lumps.
- No band round a bundle: sheaves are bound with their own straw, logs and stacks have no ties or stakes.
- Spears lie along a bench, side by side, never crossing each other or a level edge; blades have no guard.
- No temple, altar, idol, image, banner or symbol; no parapet (a low lip of earth at the roof's edge holds the earth, after `docs/history-notes.md` B6); no lattice in windows; doorways with a wooden lintel on two jambs, a door of upright planks with nothing laid across them.
- Low-detail buildings (`<name>_lod1`) are the full model reduced by edge collapse in `build.py` (`DECIMATE` in the module); the hard edges are marked again after the collapse (`tevah_lib.mark_sharp`), or the low-detail house is shaded as one soft blob and does not take the sun. Budgets: the home group 6,000 triangles (low detail under 900), a settlement house 1,800 (under 300).
- Houses differ by their wall finish (mud, pale ochre plaster, warm limewash, whitewash) and roof tone, and take a stronger ambient occlusion (`AO_STRENGTH` in the module, read by `build.py`). Stone feet are courses of single flat-faced stones with staggered joints, laid only on the faces the game's camera can see.
- No snow, frost or bare winter tree; no saw.
- The ark: a long box with a flat bottom and square corners, no keel, bow, stern, rudder, sail, mast or deck house. Its walls never stand as an open grid: the uprights rise with the planking, the plate comes last. Floors and the roof are laid half a bay at a time, beams with their planks, so no row of bare beams between two walls (a ladder seen from above) is ever shown. Plank joints of the walls sit over an upright or midway between two (a butt block inside, not drawn, joins the ends), stop at their own course, and keep clear of the joints below: at least 1.8 m from the joints one and two courses below and 0.9 m from three and four below (never the same place within four courses), across bay borders too (`JOINT_SEP`, `stagger` in `models_ark.py`); a third of a plank against all of courses 2 to 4 cannot be had. Planks are 2.7 m to one bay long (1.2 m beside the entrance's opening), those over a bay border checked as the whole plank they make with the real neighbour. The bays west of the entrance's bay stand as they are and those east of it mirrored, so two bays of a kind always meet the same way round; the one border where a bay meets a mirrored one, on the entrance's bay's east side (the seam), is planned for in that bay's own walls (`_door`, or `_seam` when the entrance is elsewhere), whose planks may run to 13 m there. A plank, its coat or the wall plate that runs over a bay border takes its tone from its wall and course and lays its pattern out by the distance from that border, and the bake shades a corner on the border against the ground only (`border_fold`, `border_rng`; `ark_build.py`), so the two halves meet in one colour at every kind of border. Every pattern and the colours at the borders are checked on the assembled walls by `tests/unit/art/ark-kit.test.ts`. Deck and roof joints sit over a beam or rafter. In a middle bay no stall partition stands inside the side entrance's opening. Partitions are staggered across the passage. Entrance leaves are pivot-hung, planks one way, nothing across them; ramps are earth banks with planks along the slope and a timber along each edge, nothing across. The blocks under the hull are single timbers (never crossed cribbing); the corner timbers stop at the wall's top, under the light gap's narrower corner post. The staging has poles only at the ends of its bearers, one brace a side rising the way its ramps rise, no ladder and no lifting gear; its ramps are carried at their two ends only (no post under a ramp's middle, which from the side is a T).
