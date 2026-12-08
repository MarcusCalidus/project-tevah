"""Temporary palette for the Blender models.

The game's one palette is being written in `src/art/palette.ts` on another branch. Until it lands,
every colour a model script uses is defined here and nowhere else, so that this file can be replaced
by values taken from that palette. Colours are sRGB hex, as a designer would write them; `linear()`
converts them for vertex colours (glTF stores COLOR_0 in linear space).

Families follow the palette's four roots: earth, forest, tar black, sky. Wood, wall, straw, stone and
metal are ramps of earth. No light is baked into any of these: shading comes from the game's one sun.
"""

PALETTE = {
    # earth
    "earth_deep": "#4f3824",
    "earth": "#7d5a3a",
    "earth_light": "#a8825a",
    "earth_pale": "#cbb08a",
    # mud walls and packed-earth roofs
    "mud_dark": "#6e5036",
    "mud": "#9c7650",
    "mud_light": "#b99468",
    "mud_stain": "#5d4430",
    "whitewash": "#d8cfbd",
    "whitewash_worn": "#c4b598",
    # clay plasters of the house walls, so that houses differ from each other and from the trodden
    # yards: a pale ochre plaster and a warm limewash, both earth tones of the mud's family
    "plaster_ochre": "#c39c68",
    "plaster_ochre_pale": "#dbbf92",
    "limewash_warm": "#e3d0aa",
    # the mortar of earth between the stones of a foot course
    "mortar_earth": "#4a3a2c",
    # forest
    "needle_deep": "#0e211a",
    "needle": "#1a3629",
    "needle_light": "#3a5f42",
    "needle_young": "#5b8a43",
    "leaf_shrub": "#3d6431",
    "grass": "#6c8c38",
    "grass_dry": "#a39652",
    # bark and wood
    "bark_dark": "#352619",
    "bark": "#56402e",
    "bark_red": "#6b4430",
    "wood": "#b08656",
    "wood_light": "#cfaa77",
    "wood_end": "#dcbf92",
    "wood_weathered": "#8a7457",
    "wood_dark": "#6f5338",
    # straw
    "straw": "#d3b45e",
    "straw_dark": "#a98a3d",
    "cord": "#bfa577",
    # cloth of the tents (woven goat hair, a deep charcoal brown in strips of slightly different tone) and the animals
    "tent_cloth": "#5b4b3d",
    "tent_cloth_light": "#7a6753",
    "wool": "#d9cfb8",
    "wool_shade": "#b8ab90",
    "goat_hair": "#3a2e26",
    "goat_hair_light": "#6b5442",
    "hide_brown": "#7a4a2c",
    "hide_dark": "#4d2f1d",
    "hide_tan": "#9b6d47",
    "hide_muzzle": "#8a6450",
    "wool_lamb": "#e0d8c4",
    "horn": "#9c8f78",
    "muzzle_dark": "#2c2420",
    # coals of the smith's hearth
    "coal_glow": "#c4572a",
    # tar black
    "tar": "#121010",
    "tar_sheen": "#272320",
    "tar_crust": "#3a3029",
    # stone
    "stone_dark": "#5c564c",
    "stone": "#8b8273",
    "stone_light": "#aaa191",
    # fire place and pot
    "ash": "#8a857e",
    "charcoal": "#2a2624",
    "clay_pot": "#a2603b",
    "clay_pot_dark": "#774229",
    # metal tool heads (plain iron)
    "iron": "#4d4b48",
    "iron_edge": "#6f6c67",
    # people (decision of 2026-12-05, a game assumption): natural skin tones, varied within the family as
    # the sons are traditionally pictured (Ham dark, Shem olive, Japheth lighter, Noah and his wife a
    # middle tone); the wives vary too, not matched to their husbands. Tone only, one face for all.
    "skin_middle": "#9c6a48",
    "skin_olive": "#a07850",
    "skin_deep": "#5e3b27",
    "skin_light": "#c39274",
    "skin_tan": "#b07f5c",
    "skin_warm": "#86573a",
    # hair and beards
    "hair_black": "#1f1915",
    "hair_dark": "#2f241c",
    "hair_brown": "#4a3424",
    "hair_auburn": "#7a4226",
    "hair_blonde": "#cfa95c",
    "hair_grey": "#b0aaa0",
    "hair_grey_dark": "#6d665d",
    # garments: plain woven cloth in earth, plant and unbleached tones (no bright dye, no pattern)
    "cloth_undyed": "#c9bb9b",
    "cloth_wheat": "#c8b382",
    "cloth_flax": "#b5a684",
    "cloth_ochre": "#ad8a4c",
    "cloth_olive": "#76744a",
    "cloth_sage": "#8e8f6c",
    "cloth_teal_dull": "#5c706b",
    "cloth_brown": "#6f5239",
    "cloth_brown_light": "#8f7254",
    "cloth_walnut": "#583f2c",
    "cloth_earth": "#8a6646",
    "cloth_madder": "#8e5139",
    "cloth_madder_light": "#a26a50",
    "cloth_dark": "#4a3a2e",
    "cloth_inner": "#3a3029",
    # the people of the settlements: the same plain cloth, a little duller than the family's; a few
    # better-off people with a dyed sash
    "cloth_dun": "#958972",
    "cloth_ash": "#86807a",
    "cloth_moss": "#6b6a50",
    "cloth_rust_dull": "#7c5a4c",
    "cloth_bark": "#5c4b3c",
    "cloth_sand": "#a39578",
    "cloth_dye_red": "#86412f",
    "cloth_dye_ochre": "#9c7a3e",
    "leather": "#674a33",
    "sandal": "#4d3724",
    # sky (not used on models; the sky texture lights the scene)
    "sky": "#8ec3e6",
}


def srgb(name):
    """(r, g, b) in 0..1, sRGB."""
    h = PALETTE[name].lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def _to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear(name):
    """(r, g, b) in 0..1, linear, for vertex colours."""
    return tuple(_to_linear(c) for c in srgb(name))


def mix(a, b, t):
    """Mix two palette colours (by name) in linear space: stays on the ramp between them."""
    ca, cb = linear(a), linear(b)
    return tuple(x + (y - x) * t for x, y in zip(ca, cb))
