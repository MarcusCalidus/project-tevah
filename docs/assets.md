# Assets and their sources

This page lists the models, textures and fonts that ship with the game. It is generated from `assets/manifest.json` by `npm run assets:doc` and must not be edited by hand: `npm run assets` fails when the page and the manifest differ. Everything that is not listed under "From others" was made by this project's own scripts.

## From others

| What it is | Kind | Author | Source page | Licence | Fetched | How it was changed | Files |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bare farm soil | texture | Amal Kumar (All), Poly Haven | [polyhaven.com/a/farm_soil](https://polyhaven.com/a/farm_soil) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/soil/soil_color.webp`<br>`assets/textures/soil/soil_normal.webp`<br>`assets/textures/soil/soil_rough.webp` |
| Conifer (pine) bark | texture | Dimitrios Savva (All), Poly Haven | [polyhaven.com/a/pine_bark](https://polyhaven.com/a/pine_bark) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/bark_conifer/bark_conifer_color.webp`<br>`assets/textures/bark_conifer/bark_conifer_normal.webp`<br>`assets/textures/bark_conifer/bark_conifer_rough.webp` |
| Dry grass ground | texture | Charlotte Baglioni (All), Poly Haven | [polyhaven.com/a/grass_ground](https://polyhaven.com/a/grass_ground) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/grass_dry/grass_dry_color.webp`<br>`assets/textures/grass_dry/grass_dry_normal.webp`<br>`assets/textures/grass_dry/grass_dry_rough.webp` |
| Dry rock surface | texture | Dimitrios Savva (Photography), Rico Cilliers (Processing), Poly Haven | [polyhaven.com/a/rock_boulder_dry](https://polyhaven.com/a/rock_boulder_dry) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/rock/rock_color.webp`<br>`assets/textures/rock/rock_normal.webp`<br>`assets/textures/rock/rock_rough.webp` |
| Gravelly river sand | texture | Dario Barresi (All), Poly Haven | [polyhaven.com/a/gravelly_sand](https://polyhaven.com/a/gravelly_sand) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/sand_gravel/sand_gravel_color.webp`<br>`assets/textures/sand_gravel/sand_gravel_normal.webp`<br>`assets/textures/sand_gravel/sand_gravel_rough.webp` |
| Ham; Ham's wife; Japheth; Japheth's wife; Noah; Noah's wife; Shem; Shem's wife; One of the Nephilim (a); One of the Nephilim (b); One of the Nephilim (c); A person of a settlement (herder); A person of a settlement (man a); A person of a settlement (man b); A person of a settlement (man c); A person of a settlement (man d); A person of a settlement (smith); A person of a settlement (woman a); A person of a settlement (woman b); A person of a settlement (woman c); A person of a settlement (woman d) | model | pistachio (OpenGameArt); clothing, hair and conversion: Project Tevah | [opengameart.org/content/human-basemeshes](https://opengameart.org/content/human-basemeshes) | [CC0-1.0](https://opengameart.org/content/human-basemeshes) | 2026-12-05 | tools/blender/models_figures.py: (settings for each file in assets/manifest.json) | <details><summary>42 files</summary>`assets/models/figure_ham.glb`<br>`assets/models/figure_ham_lod1.glb`<br>`assets/models/figure_ham_wife.glb`<br>`assets/models/figure_ham_wife_lod1.glb`<br>`assets/models/figure_japheth.glb`<br>`assets/models/figure_japheth_lod1.glb`<br>`assets/models/figure_japheth_wife.glb`<br>`assets/models/figure_japheth_wife_lod1.glb`<br>`assets/models/figure_noah.glb`<br>`assets/models/figure_noah_lod1.glb`<br>`assets/models/figure_noah_wife.glb`<br>`assets/models/figure_noah_wife_lod1.glb`<br>`assets/models/figure_shem.glb`<br>`assets/models/figure_shem_lod1.glb`<br>`assets/models/figure_shem_wife.glb`<br>`assets/models/figure_shem_wife_lod1.glb`<br>`assets/models/nephilim_a.glb`<br>`assets/models/nephilim_a_lod1.glb`<br>`assets/models/nephilim_b.glb`<br>`assets/models/nephilim_b_lod1.glb`<br>`assets/models/nephilim_c.glb`<br>`assets/models/nephilim_c_lod1.glb`<br>`assets/models/villager_herder.glb`<br>`assets/models/villager_herder_lod1.glb`<br>`assets/models/villager_man_a.glb`<br>`assets/models/villager_man_a_lod1.glb`<br>`assets/models/villager_man_b.glb`<br>`assets/models/villager_man_b_lod1.glb`<br>`assets/models/villager_man_c.glb`<br>`assets/models/villager_man_c_lod1.glb`<br>`assets/models/villager_man_d.glb`<br>`assets/models/villager_man_d_lod1.glb`<br>`assets/models/villager_smith.glb`<br>`assets/models/villager_smith_lod1.glb`<br>`assets/models/villager_woman_a.glb`<br>`assets/models/villager_woman_a_lod1.glb`<br>`assets/models/villager_woman_b.glb`<br>`assets/models/villager_woman_b_lod1.glb`<br>`assets/models/villager_woman_c.glb`<br>`assets/models/villager_woman_c_lod1.glb`<br>`assets/models/villager_woman_d.glb`<br>`assets/models/villager_woman_d_lod1.glb`</details> |
| Lightly clouded midday sky | texture | Greg Zaal (Original), Jarod Guest (Sky edits), Poly Haven | [polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | none: the 1k .hdr file as downloaded (three.js loads it with its RGBELoader, no decoder) | `assets/textures/sky/sky_day_1k.hdr` |
| Lush grass | texture | ambientCG | [ambientcg.com/a/Grass004](https://ambientcg.com/a/Grass004) | [CC0-1.0](https://docs.ambientcg.com/license/) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/grass/grass_color.webp`<br>`assets/textures/grass/grass_normal.webp`<br>`assets/textures/grass/grass_rough.webp` |
| Reed thatch (used for straw and reeds, not for roofs) | texture | Rob Tuytel (All), Poly Haven | [polyhaven.com/a/reed_roof_04](https://polyhaven.com/a/reed_roof_04) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/thatch/thatch_color.webp`<br>`assets/textures/thatch/thatch_normal.webp`<br>`assets/textures/thatch/thatch_rough.webp` |
| Rough plaster (used as mud plaster detail) | texture | Rob Tuytel (All), Poly Haven | [polyhaven.com/a/white_plaster_rough_01](https://polyhaven.com/a/white_plaster_rough_01) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/mud_wall/mud_wall_color.webp`<br>`assets/textures/mud_wall/mud_wall_normal.webp`<br>`assets/textures/mud_wall/mud_wall_rough.webp` |
| Rough weathered wood grain | texture | Rob Tuytel (All), Poly Haven | [polyhaven.com/a/rough_wood](https://polyhaven.com/a/rough_wood) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/wood_hewn/wood_hewn_color.webp`<br>`assets/textures/wood_hewn/wood_hewn_normal.webp`<br>`assets/textures/wood_hewn/wood_hewn_rough.webp` |
| Trodden, compacted earth | texture | Christopher Melani (All), Poly Haven | [polyhaven.com/a/park_dirt](https://polyhaven.com/a/park_dirt) | [CC0-1.0](https://polyhaven.com/license) | 2026-12-05 | cwebp (settings for each file in assets/manifest.json) | `assets/textures/earth_trodden/earth_trodden_color.webp`<br>`assets/textures/earth_trodden/earth_trodden_normal.webp`<br>`assets/textures/earth_trodden/earth_trodden_rough.webp` |

## Our own

| Script | Files | Kinds | Folder |
| --- | --- | --- | --- |
| [`tools/blender/ark_textures.py`](../tools/blender/ark_textures.py) | 3 | texture | `assets/textures/wood_adzed/` |
| [`tools/blender/figures_build.py`](../tools/blender/figures_build.py) | 4 | model, texture | `assets/models/`, `assets/textures/garment/` |
| [`tools/blender/figures_moves.py`](../tools/blender/figures_moves.py) | 2 | model | `assets/models/` |
| [`tools/blender/models_ark.py`](../tools/blender/models_ark.py) | 2 | model | `assets/models/` |
| [`tools/blender/models_ark_gear.py`](../tools/blender/models_ark_gear.py) | 10 | model | `assets/models/` |
| [`tools/blender/models_ark_lod.py`](../tools/blender/models_ark_lod.py) | 3 | model | `assets/models/` |
| [`tools/blender/models_buildings.py`](../tools/blender/models_buildings.py) | 25 | model | `assets/models/` |
| [`tools/blender/models_camp.py`](../tools/blender/models_camp.py) | 13 | model | `assets/models/` |
| [`tools/blender/models_conifers.py`](../tools/blender/models_conifers.py) | 32 | model | `assets/models/` |
| [`tools/blender/models_nature.py`](../tools/blender/models_nature.py) | 9 | model | `assets/models/` |
| [`tools/blender/models_props.py`](../tools/blender/models_props.py) | 6 | model | `assets/models/` |
| [`tools/blender/models_trees.py`](../tools/blender/models_trees.py) | 3 | model | `assets/models/` |
| [`tools/blender/textures.py`](../tools/blender/textures.py) | 2 | texture | `assets/textures/needle_cards/` |

## Totals

| Kind | From others: files | From others: size | Our own: files | Our own: size |
| --- | --- | --- | --- | --- |
| models | 42 | 3.76 MB | 106 | 7.33 MB |
| textures | 31 | 10.28 MB | 8 | 315.5 KB |
| fonts | 0 | 0 B | 0 | 0 B |
| all | 73 | 14.04 MB | 114 | 7.64 MB |
