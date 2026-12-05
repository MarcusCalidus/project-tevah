"""Paints the ark's timber texture, `wood_adzed`: fresh wood worked with an adze.

Writes assets/textures/wood_adzed/wood_adzed_{color,normal,rough}.webp, 512 px square, seamless.
Nothing is photographed: the surface is a height field built here from

  - the grain: fine streaks along V (the same convention as the library set `wood_hewn`: the grain
    runs along the V axis of the UVs, and the model scripts lay V along each member);
  - the adze: shallow scoops, each a few centimetres wide and about 10 to 16 cm long along the grain,
    deeper where the blade bit in and shallow where it lifted out, set in overlapping rows; where two
    scoops overlap, the lower cut wins, which leaves the low ridges between facets that a hewn face shows.

The colour map is grey detail only (the renderer multiplies it onto the palette colour that each
vertex carries, as for every texture set; see tools/blender/README.md), the normal map is in the
OpenGL convention (green = +V), the roughness map is grey. One tile is `TILE` metres: the ark's bay
(25 cubits) holds exactly eleven tiles, so that a plank running across a bay border shows no jump.

Randomness comes from numpy's PCG64 with a fixed seed; the WebP files are written by Blender with a
fixed quality and no metadata, so two runs give the same bytes (checked with Blender 5.3.0).
"""

import os

import bpy
import numpy as np

SIZE = 512
TILE = 25 * 0.445 / 11  # metres per tile (1.0114 m)
NAME = "wood_adzed"


def _value_noise(rng, size, cells_u, cells_v):
    """Tileable value noise on a cells_u x cells_v lattice, smooth-interpolated to size x size."""
    lat = rng.random((cells_v, cells_u)).astype(np.float64)
    v = np.arange(size) * cells_v / size
    u = np.arange(size) * cells_u / size
    v0 = np.floor(v).astype(int)
    u0 = np.floor(u).astype(int)
    fv = v - v0
    fu = u - u0
    fv = fv * fv * (3 - 2 * fv)
    fu = fu * fu * (3 - 2 * fu)
    v1 = (v0 + 1) % cells_v
    u1 = (u0 + 1) % cells_u
    a = lat[np.ix_(v0, u0)]
    b = lat[np.ix_(v0, u1)]
    c = lat[np.ix_(v1, u0)]
    d = lat[np.ix_(v1, u1)]
    fu2 = fu[None, :]
    fv2 = fv[:, None]
    return (a * (1 - fu2) + b * fu2) * (1 - fv2) + (c * (1 - fu2) + d * fu2) * fv2


def paint():
    """Returns (colour, normal, roughness) as float arrays of shape (SIZE, SIZE, 4), rows bottom-up."""
    rng = np.random.Generator(np.random.PCG64(20261205))
    px = TILE / SIZE  # metres per pixel
    # --- the grain: streaks along V (rows = v, columns = u)
    grain = 0.5 * _value_noise(rng, SIZE, 96, 3) + 0.25 * _value_noise(rng, SIZE, 192, 6) + 0.25 * _value_noise(rng, SIZE, 24, 2)
    # the grain wanders a little: each row is shifted by a slow, tileable offset
    wander = (_value_noise(rng, SIZE, 1, 4)[:, 0] - 0.5) * 18.0
    grain = np.stack([np.roll(grain[r], int(round(wander[r]))) for r in range(SIZE)])
    grain = (grain - grain.mean()) / (grain.std() + 1e-9)
    # a few darker resin lines
    resin = np.clip(_value_noise(rng, SIZE, 24, 2) - 0.78, 0, None) * 4.0
    # --- the adze: rows of scoops, cut into a flat face
    height = np.zeros((SIZE, SIZE), dtype=np.float64)
    cut = np.full((SIZE, SIZE), np.inf)
    facet_tone = np.zeros((SIZE, SIZE), dtype=np.float64)
    cols = 17
    col_w = SIZE / cols
    for ci in range(cols):
        v_at = rng.uniform(0, SIZE)
        v_end = v_at + SIZE
        while v_at < v_end:  # one column of scoops, each starting where the last one ended
            cu = (ci + 0.5) * col_w + rng.uniform(-0.35, 0.35) * col_w
            length = rng.uniform(0.09, 0.17) / px
            width = rng.uniform(1.3, 2.0) * col_w
            depth = rng.uniform(0.0022, 0.0042)
            tone = rng.uniform(-1.0, 1.0)
            uu = np.arange(int(cu - width), int(cu + width) + 1)
            vv = np.arange(int(v_at - 2), int(v_at + length) + 2)
            U, V = np.meshgrid(uu, vv)
            s = (U - cu) / (width / 2)
            # 0 where the blade bit in, 1 where it lifted out; the bite is a curve, not a straight edge
            t = (V - v_at + 0.3 * length * s * s) / length
            inside = (t >= 0) & (t <= 1) & (np.abs(s) <= 1)
            # deepest a little after the bite, shallow toward the lift-out; a round bottom across
            prof = np.where(inside, np.sin(np.pi * np.clip(t, 0, 1) ** 0.75) * (1 - s * s), 0.0)
            z = -depth * prof
            ui = U % SIZE
            vi = V % SIZE
            better = inside & (z < cut[vi, ui])
            cut[vi[better], ui[better]] = z[better]
            facet_tone[vi[better], ui[better]] = tone
            v_at += length * rng.uniform(0.62, 0.8)
    cut[~np.isfinite(cut)] = 0.0
    height = cut + 0.0003 * grain
    # --- normal map from the height gradient (metres per metre), wrapped for the tile
    dhdu = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) / (2 * px)
    dhdv = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) / (2 * px)
    n = np.stack([-dhdu, -dhdv, np.ones_like(height)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    normal = np.concatenate([n * 0.5 + 0.5, np.ones((SIZE, SIZE, 1))], axis=-1)
    # --- colour detail: grain streaks, a faint tone per facet, darker at the deep end of a scoop
    lum = 0.62 + 0.035 * grain - 0.12 * resin + 0.018 * facet_tone + 6.0 * height
    lum = np.clip(lum, 0.3, 0.85)
    colour = np.stack([lum, lum, lum, np.ones_like(lum)], axis=-1)
    # --- roughness: fresh cuts a little smoother than the ridges and the grain
    rough = np.clip(0.74 + 0.04 * grain + 30.0 * height + 0.05 * resin, 0.55, 0.95)
    roughness = np.stack([rough, rough, rough, np.ones_like(rough)], axis=-1)
    return colour.astype(np.float32), normal.astype(np.float32), roughness.astype(np.float32)


def _save(arr, path, srgb, quality):
    img = bpy.data.images.new(os.path.basename(path), SIZE, SIZE, alpha=False, float_buffer=False)
    if not srgb:
        img.colorspace_settings.name = "Non-Color"
    img.pixels = arr.ravel()
    sc = bpy.context.scene
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.quality = quality
    img.save_render(path, scene=sc)
    bpy.data.images.remove(img)


def build(root):
    """Paint and write the set; returns its manifest entries."""
    out = os.path.join(root, "assets", "textures", NAME)
    os.makedirs(out, exist_ok=True)
    colour, normal, rough = paint()
    entries = []
    for kind, arr, srgb, q, what in (
        ("color", colour, True, 86, "colour detail (grey, multiplied onto the palette colour)"),
        ("normal", normal, False, 92, "normal map, OpenGL convention"),
        ("rough", rough, False, 86, "roughness map"),
    ):
        path = os.path.join(out, f"{NAME}_{kind}.webp")
        _save(arr, path, srgb, q)
        entries.append({
            "path": f"assets/textures/{NAME}/{NAME}_{kind}.webp",
            "kind": "texture",
            "title": f"Fresh timber worked with an adze, grain along V, {TILE:.4f} m per tile: {what}, {SIZE} px",
            "source": "tools/blender/ark_textures.py",
            "author": "Project Tevah (own Blender script)",
            "licence": "own",
        })
    return entries
