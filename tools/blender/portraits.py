"""Portrait tiles of the family for the interface (decision 103): one picture per member, made from
the member's own figure model, so the tile and the figure on the map are the same person.

Head and shoulders from a three-quarter view, in even light from the front (no light from behind,
nothing bright round the head), on a plain ground of the interface's reed green (the palette's
`forestFloor`, read from src/art/palette.ts: one palette), square, 256 px, WebP. The interface gives
the tile its soft corners; the picture itself is a plain square.

    blender --background --factory-startup --python tools/blender/portraits.py -- [--out DIR] [--only noah,ham_wife] [--png]

Writes portrait_<member>.webp into DIR (default assets/textures/portraits) and, when writing into
assets/, puts each file on record in assets/manifest.json (run `npm run assets:manifest` after it
for the checksums). The figures are posed in the first frame of their standing move and skinned on
the CPU as the preview does.
"""

import datetime
import json
import math
import os
import re
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import figures_build  # noqa: E402
import models_figures  # noqa: E402
import preview  # noqa: E402

SIZE = 256
QUALITY = 82  # WebP quality: clean at 256 px, a few kilobytes a picture
PALETTE_TS = os.path.join(preview.ROOT, "src", "art", "palette.ts")
GROUND_NAME = "forestFloor"  # the interface's reed green, the tile's own colour (--tevah-forest-floor)
OUT_DEFAULT = os.path.join(preview.ROOT, "assets", "textures", "portraits")
MANIFEST = os.path.join(preview.ROOT, "assets", "manifest.json")
TURN = 35.0  # degrees: the three-quarter view, the face turned toward the viewer's left
TILT = 6.0  # degrees: the camera a little above the eyes
FRAME = 0.56  # metres of the figure shown, from above the crown down over the shoulders


def ground_linear():
    """The ground colour, read from the game's one palette (src/art/palette.ts), in linear light."""
    with open(PALETTE_TS, encoding="utf-8") as fh:
        m = re.search(GROUND_NAME + r":\s*0x([0-9a-fA-F]{6})", fh.read())
    if not m:
        raise SystemExit(f"{GROUND_NAME} not found in {PALETTE_TS}")
    v = int(m.group(1), 16)

    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)


def scene():
    """An empty scene with the clay ground as the world (it lights evenly and shows behind the head)
    and two soft lights from the front: a key from the upper left and a weaker fill from the right."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    preview._FIG_MATS.clear()
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 64
    try:
        sc.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("ground")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    g = ground_linear()
    bg.inputs["Color"].default_value = (g[0], g[1], g[2], 1.0)
    bg.inputs["Strength"].default_value = 1.0
    for name, energy, direction in (("key", 2.2, (-0.8, 1.0, -0.9)), ("fill", 0.9, (0.9, 1.0, -0.3))):
        light = bpy.data.lights.new(name, "SUN")
        light.energy = energy
        light.angle = math.radians(25.0)  # soft: a wide light source, no hard edges on the face
        ob = bpy.data.objects.new(name, light)
        sc.collection.objects.link(ob)
        ob.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
    return sc


def render_portrait(name, path, moves_file=None):
    """One portrait of the figure file `name` (e.g. figure_noah) into `path`, posed by the stand of
    `moves_file` (default: the family's moves)."""
    sc = scene()
    objs = preview.figure_objects(name, "stand", 0.0, turn=math.radians(TURN), with_props=False, moves_file=moves_file)
    top = max(max((ob.matrix_world @ v.co).z for v in ob.data.vertices) for ob in objs)
    centre = Vector((0.0, 0.0, top + 0.05 - FRAME / 2))
    preview.ortho_view(sc, centre, TILT, 0, FRAME)
    sc.render.film_transparent = False
    if path.endswith(".webp"):
        sc.render.image_settings.file_format = "WEBP"
        sc.render.image_settings.color_mode = "RGB"
        sc.render.image_settings.quality = QUALITY
        sc.render.resolution_x = sc.render.resolution_y = SIZE
        sc.render.resolution_percentage = 100
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
    else:
        preview.render(sc, path, (SIZE, SIZE))
    return path


def record(paths):
    """Put the portraits on record in assets/manifest.json (checksums: `npm run assets:manifest`)."""
    with open(MANIFEST, encoding="utf-8") as fh:
        data = json.load(fh)
    by_path = {e["path"]: e for e in data["files"]}
    today = datetime.date.today().isoformat()
    for member, path in paths:
        rel = os.path.relpath(path, preview.ROOT).replace(os.sep, "/")
        old = by_path.get(rel, {})
        by_path[rel] = {
            "path": rel,
            "kind": "texture",
            "title": f"Portrait tile of {models_figures.TITLES[member]}: head and shoulders, three-quarter view, {SIZE} px, for the family row of the interface",
            "source": "tools/blender/portraits.py",
            "author": "Project Tevah (own Blender script)",
            "licence": "own",
            "date": old.get("date", today),
            "conversion": f"rendered from assets/models/figure_{member}.glb (standing, first frame) on the palette's {GROUND_NAME}, written as WebP quality {QUALITY}",
            "builtOn": figures_build.BUILT_ON,
            "sha256": old.get("sha256", ""),
        }
    rest = {k: v for k, v in data.items() if k != "files"}
    data = {"files": [by_path[p] for p in sorted(by_path)], **rest}
    with open(MANIFEST, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    out = OUT_DEFAULT
    if "--out" in argv:
        out = os.path.abspath(argv[argv.index("--out") + 1])
    ext = ".png" if "--png" in argv else ".webp"
    names = list(models_figures.ORDER)
    if "--only" in argv:
        names = argv[argv.index("--only") + 1].split(",")
    os.makedirs(out, exist_ok=True)
    made = []
    for n in names:
        path = render_portrait("figure_" + n, os.path.join(out, f"portrait_{n}{ext}"))
        made.append((n, path))
        print("portrait", path, os.path.getsize(path), "bytes")
    if ext == ".webp" and out.startswith(os.path.join(preview.ROOT, "assets") + os.sep):
        record(made)


if __name__ == "__main__":
    main()
