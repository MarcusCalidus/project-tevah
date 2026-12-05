"""Builds the family's files into assets/models/ (called by build.py).

  figure_<name>.glb        one per member of the household: a skinned mesh (at most 2,200 triangles)
                           and the shared skeleton, in the rest pose (the relaxed stance, arms down);
                           no animation inside
  figure_<name>_lod1.glb   the same at most 300 triangles, same skeleton, for distance
  figure_moves.glb         the skeleton's nodes and the seven moves as animations; no mesh
  villager_<name>.glb, nephilim_<a|b|c>.glb  the people of the settlements and the Nephilim, same skeleton
  villager_moves.glb       their moves (smith, talk_a, talk_b, eat, sell, browse, carry_jar, herd,
                           stand_heavy, walk_heavy); props in extras.props
  figure_props.glb         the props the moves use (axe, adze, sack, hammer, tongs, bowl, pot, jar,
                           staff), one node each, modelled in the
                           frame of the joint they hang on

How the renderer uses them (also in tools/blender/README.md): load each figure file and the moves
file once; for a figure, clone its scene with SkeletonUtils.clone, create an AnimationMixer on the
clone and play a clip of the moves file on it (tracks bind to the joints by name; only `root` is
translated). For `fell` and `hew` add a clone of `prop_axe` or `prop_adze` as a child of the joint
`grip_r`; for `carry`, `prop_sack` under `load` (the table is in the moves file's `extras.props`).
A walking figure is moved over the ground at `extras.walkSpeed` metres per second.
"""

import math
import os

import bpy
from mathutils import Matrix, Vector

import figures_base
import figures_moves
import models_figures as F
import models_props
import tevah_lib as T
from palette import linear

FIGURE_TRIS = 2200
LOD_TRIS = 300
FIGURE_BYTES = int(4.5 * 1024 * 1024)

SRC = figures_base.SOURCE
CONVERSION = (
    "tools/blender/models_figures.py: base body re-posed to a relaxed stance with the arms down, scaled to the "
    "figure's height and build; the parts a garment covers deleted; hands and feet simplified, the head smoothed "
    "once; the rig reduced to 25 joints with identity rest rotations; garments, sash, head covering, hair, beard "
    "and sandals built by our own script and weighted to that skeleton; ambient occlusion baked into the colours"
)


def entry(name, title, own=False):
    path = f"assets/models/{name}.glb"
    if own:
        return {"path": path, "kind": "model", "title": title, "source": "tools/blender/figures_moves.py", "author": "Project Tevah (own Blender script)", "licence": "own"}
    return {
        "path": path,
        "kind": "model",
        "title": title,
        "source": SRC["source"],
        "author": SRC["author"] + "; clothing, hair and conversion: Project Tevah",
        "licence": SRC["licence"],
        "licencePage": SRC["licencePage"],
        "note": "The licence is stated in the licence field of the source page (CC0, linking creativecommons.org/publicdomain/zero/1.0).",
        "conversion": CONVERSION + (", then reduced by edge collapse to at most 300 triangles" if name.endswith("_lod1") else ""),
    }


def export_static(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_image_format="NONE",
        export_cameras=False, export_lights=False, export_extras=False, export_animations=False,
        export_morph=False, export_skins=False, export_copyright="Project Tevah", export_loglevel=-1,
    )


def props():
    """Axe and adze as held in the right hand at rest (handle forward through the fist, the blade
    down), the sack lying front to back on the right shoulder."""
    out = []
    rx = Matrix.Rotation(math.radians(90), 4, "X")
    for name, b, grip in (("prop_axe", models_props.axe(0.72), 0.2), ("prop_adze", models_props.adze(0.46), 0.1)):
        nb = T.Builder()
        nb.merge(b, Matrix.Translation(Vector((0.0, grip, 0.0))) @ rx)
        out.append((name, nb))
    sack = T.Builder()
    rng = T.rng_for("prop_sack")
    base = linear("cloth_earth")
    sack.blob((0.0, 0.05, -0.01), (0.12, 0.17, 0.11), "cloth", lambda w, d, r: T.col_mix(T.col_scale(base, 0.75), base, 0.5 + 0.5 * T.n3(w * 8.0, 1.0, 2.0)), subdiv=2, amp=0.12, freq=1.8, seed=rng.random() * 5,
              cuts=(((0, 0, -1), 0.55),), rot=T.Matrix.Rotation(math.radians(-32), 3, "X"))
    # it sags over the shoulder: the ends hang lower than the middle
    for i, v in enumerate(sack.verts):
        v.z -= 0.6 * (v.y ** 2)
    out.append(("prop_sack", sack))
    out.extend(village_props())
    return out


def village_props():
    """Props of daily life in the settlements, each in the frame of the joint it hangs on (the hand's
    rest frame: the handle forward through the fist, a blade or a face down):
    a smith's hammer (its head set off-centre on the handle, the face longer than the peen), tongs
    (two rods opening a little toward their end, holding a short bar), a bowl held on the left hand,
    a pot held by its rim in the right hand, a water jar upright on the right shoulder, a staff."""
    from figures_moves import BOWL_HAND

    out = []
    wood, iron = linear("wood"), linear("iron")
    # hammer: handle forward (-y) from 0.06 behind the grip to 0.3 in front; the head across it,
    # 0.075 below the handle and 0.035 above
    hb = T.Builder()
    hb.sweep([Vector((0, 0.06, 0)), Vector((0, -0.31, 0))], T.ring_profile(lambda i, s_: 0.016, 6, 1.0), "wood_hewn", wood)
    hb.rounded_box((0.0, -0.3, -0.02), (0.022, 0.026, 0.055), 0.008, (1, 1, 2), "iron", iron)
    out.append(("prop_hammer", hb))
    # tongs: two iron rods from the grip forward, a little apart toward the jaws, a short bar in the jaws
    tb = T.Builder()
    for dz in (-0.012, 0.012):
        tb.sweep([Vector((0, 0.08, dz * 0.3)), Vector((0, -0.25, dz)), Vector((0, -0.44, dz * 1.8))], T.ring_profile(lambda i, s_: 0.008, 5, 2.0), "iron", iron)
    tb.rounded_box((0.0, -0.48, 0.0), (0.015, 0.05, 0.015), 0.004, (1, 1, 1), "iron", linear("coal_glow"))
    out.append(("prop_tongs", tb))
    # bowl: upright in the world while the left hand holds it turned by BOWL_HAND
    bb = T.Builder()
    bb.lathe([(0.0, 0.0), (0.05, 0.0), (0.1, 0.035), (0.11, 0.06), (0.09, 0.055), (0.0, 0.035)], 10, "pottery", linear("clay_pot"), center=(0, 0, 0), wobble=0.03, seed=3)
    inv = BOWL_HAND.inverted().to_4x4()
    nb = T.Builder()
    nb.merge(bb, inv @ Matrix.Translation(Vector((0.0, 0.0, 0.03))))
    out.append(("prop_bowl", nb))
    # pot: held by its rim, hanging below the hand
    pb = T.Builder()
    pb.lathe([(0.0, -0.26), (0.07, -0.26), (0.13, -0.17), (0.13, -0.09), (0.08, -0.03), (0.07, 0.0), (0.0, -0.02)], 10, "pottery", linear("clay_pot_dark"), center=(0, 0, 0), wobble=0.03, seed=4)
    out.append(("prop_pot", pb))
    # water jar: upright on the shoulder
    jb = T.Builder()
    jb.lathe([(0.0, 0.0), (0.06, 0.0), (0.13, 0.1), (0.14, 0.22), (0.08, 0.36), (0.05, 0.4), (0.06, 0.43), (0.0, 0.42)], 10, "pottery", linear("clay_pot"), center=(0, 0, -0.02), wobble=0.03, seed=5)
    out.append(("prop_jar", jb))
    # staff: a plain stick, 0.35 behind the grip and 1.25 in front
    sb = T.Builder()
    sb.sweep(T.path_line((0, 0.35, 0), (0, -1.25, 0), 4, bend=lambda t: (0.015 * math.sin(math.pi * t), 0, 0)), T.ring_profile(lambda i, s_: 0.016 - 0.002 * i / 4, 6, 6.0, rough=0.1), "wood_hewn", linear("wood_weathered"))
    out.append(("prop_staff", sb))
    return out


def check_file(path, name):
    """What the exported file must hold: exactly our joints (no helper joint for unweighted vertices),
    every joint at rest without rotation, and the rest pose with the arms down (the wrists well below
    the shoulders and close to the body: no T, no A)."""
    import glb_io

    out = []
    doc, _blob = glb_io.read(path)
    skin = doc["skins"][0]
    names = [doc["nodes"][j]["name"] for j in skin["joints"]]
    if sorted(names) != sorted(F.BONE_NAMES):
        out.append(f"{name}: joints {sorted(set(names) ^ set(F.BONE_NAMES))} differ from the skeleton")
    for j in skin["joints"]:
        r = doc["nodes"][j].get("rotation", [0, 0, 0, 1])
        if abs(r[3]) < 0.99999:
            out.append(f"{name}: joint {doc['nodes'][j]['name']} rests rotated")
    world = glb_io.world_matrices(doc)
    by = {doc["nodes"][j]["name"]: world[j][:3, 3] for j in skin["joints"]}
    for side in ("_l", "_r"):
        sh, wr = by["upper_arm" + side], by["hand" + side]
        if not (sh[1] - wr[1] > 0.4 and abs(wr[0]) - abs(sh[0]) < 0.1):
            out.append(f"{name}: rest pose arm{side} is not down (shoulder {sh.round(2)}, wrist {wr.round(2)})")
    return out


def paint_cloth(root):
    """A small tiling woven-cloth texture set for the material `garment` (assets/textures/garment/):
    a plain weave of 16 threads a tile (the tile is 0.1 m; see preview.TILE_METRES), grey detail for
    the colour (the palette's hue stays in the vertex colours), an OpenGL normal map and a roughness
    map. Painted here with a fixed random seed, saved as lossless WebP."""
    import numpy as np

    size, threads = 128, 16
    cell = size // threads
    rng = np.random.default_rng(61)
    warp_tone = rng.normal(0.0, 0.05, threads)
    weft_tone = rng.normal(0.0, 0.05, threads)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64)
    i, j = (xx // cell).astype(int), (yy // cell).astype(int)
    fx, fy = (xx % cell + 0.5) / cell, (yy % cell + 0.5) / cell
    over = (i + j) % 2 == 0  # the warp thread lies on top here
    warp_h = np.sin(np.pi * fx) * (0.6 + 0.4 * np.sin(np.pi * fy))
    weft_h = np.sin(np.pi * fy) * (0.6 + 0.4 * np.sin(np.pi * fx))
    h = np.where(over, warp_h, weft_h)
    tone = np.where(over, warp_tone[i], weft_tone[j])
    lum = np.clip(0.5 + 0.06 * (h - 0.5) + 0.5 * tone, 0.0, 1.0)
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    k = 0.6
    n = np.stack([-gx * k, -gy * k, np.ones_like(h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    rough = np.clip(0.95 - 0.08 * h, 0.0, 1.0)
    out_dir = os.path.join(root, "assets", "textures", "garment")
    os.makedirs(out_dir, exist_ok=True)
    entries = []
    for kind, rgb, title in (
        ("color", np.stack([lum] * 3, axis=-1), "grey detail of a plain weave (the hue comes from the model's vertex colours)"),
        ("normal", n * 0.5 + 0.5, "normal map (OpenGL) of a plain weave"),
        ("rough", np.stack([rough] * 3, axis=-1), "roughness of a plain weave"),
    ):
        img = bpy.data.images.new(f"garment_{kind}", size, size, alpha=False, float_buffer=False)
        if kind != "color":
            img.colorspace_settings.name = "Non-Color"
        px = np.concatenate([rgb, np.ones((size, size, 1))], axis=-1)[::-1].astype(np.float32)
        img.pixels = px.ravel()
        path = os.path.join(out_dir, f"garment_{kind}.webp")
        img.filepath_raw = path
        img.file_format = "WEBP"
        sc = bpy.context.scene
        sc.render.image_settings.file_format = "WEBP"
        sc.render.image_settings.quality = 100
        sc.render.image_settings.color_mode = "RGB"
        img.save_render(path, scene=sc)
        bpy.data.images.remove(img)
        entries.append({"path": f"assets/textures/garment/garment_{kind}.webp", "kind": "texture", "title": f"Woven cloth for the family's garments: {title}", "source": "tools/blender/figures_build.py", "author": "Project Tevah (own Blender script)", "licence": "own"})
    return entries


def build(out_dir, only=None):
    """Returns (manifest entries, report rows, problems)."""
    entries, report, problems = [], [], []
    groups = [("figure_" + n, n, "family") for n in F.ORDER] + [(n, n, "villager") for n in F.VILLAGE_ORDER] + [(n, n, "nephilim") for n in F.NEPHILIM_ORDER]
    names = [g for g in groups if not only or g[0] in only or "figures" in only]
    if not only or "figures" in only:
        T.reset_scene()
        entries.extend(paint_cloth(os.path.dirname(os.path.dirname(out_dir))))
    total = 0
    for fname, n, group in names:
        T.reset_scene()
        p, body, cfg = F.build_parts(n)
        rig = F.make_armature(body["joints"])
        obj = F.to_skinned_object(p, fname, rig)
        T.bake_ao(obj, max_dist=0.3, strength=0.45)
        lod = F.lod_object(obj, rig, LOD_TRIS - 6)
        for o, suffix, limit in ((obj, "", FIGURE_TRIS), (lod, "_lod1", LOD_TRIS)):
            name = f"{fname}{suffix}"
            path = os.path.join(out_dir, name + ".glb")
            F.export_skinned([o], rig, path)
            problems.extend(check_file(path, name))
            tris = F.triangles(o)
            size = os.path.getsize(path)
            total += size
            if tris > limit:
                problems.append(f"{name}: {tris} triangles, above {limit}")
            top = max(v.co.z for v in o.data.vertices)
            report.append({"name": name, "category": "figure_lod" if suffix else "figure", "triangles": tris, "bytes": size, "height": round(top, 3)})
            print(f"built {name:24s} figure   {tris:6d} tris {size / 1024:7.1f} KiB  height {top:.2f} m")
            what = {"family": "a member of Noah's household", "villager": "a person of the settlements", "nephilim": "about a head taller and much broader than other men"}[group]
            title = f"{F.TITLES[n]}: {what}, skinned, in the relaxed stance" + (" (low detail for distance)" if suffix else "")
            entries.append(entry(name, title))
    if not only or "figures" in only or "figure_moves" in only:
        path = os.path.join(out_dir, "figure_moves.glb")
        extras = figures_moves.write_moves(path)
        size = os.path.getsize(path)
        total += size
        report.append({"name": "figure_moves", "category": "figure_moves", "triangles": 0, "bytes": size, "extras": extras})
        print(f"built figure_moves  {size / 1024:7.1f} KiB  {extras}")
        entries.append(entry("figure_moves", "The family's moves: the shared skeleton (joint positions from the base body of the figures) with seven looping animations: stand, walk, carry, fell, hew, stoop, sit", own=True))
        T.reset_scene()
        objs = []
        for name, b in props():
            objs.append(b.to_object(name, 50.0))
            T.bake_ao(objs[-1], max_dist=0.15, strength=0.4, ground=False)
        path = os.path.join(out_dir, "figure_props.glb")
        export_static(objs, path)
        size = os.path.getsize(path)
        total += size
        report.append({"name": "figure_props", "category": "figure_props", "triangles": sum(F.triangles(o) for o in objs), "bytes": size})
        print(f"built figure_props  {size / 1024:7.1f} KiB")
        e = entry("figure_props", "Props the moves hold: an axe and an adze, a sack; for the settlements a smith's hammer and tongs, a bowl, a pot, a water jar and a herder's staff", own=True)
        e["source"] = "tools/blender/figures_build.py"
        entries.append(e)
        path = os.path.join(out_dir, "villager_moves.glb")
        extras = figures_moves.write_moves(path, figures_moves.VILLAGE_MOVES, figures_moves.VILLAGE_PROPS, ("carry_jar", "herd", "walk_heavy"))
        size = os.path.getsize(path)
        total += size
        report.append({"name": "villager_moves", "category": "figure_moves", "triangles": 0, "bytes": size, "extras": extras})
        print(f"built villager_moves  {size / 1024:7.1f} KiB  {extras}")
        entries.append(entry("villager_moves", "Moves of daily life in the settlements and of the Nephilim on the shared skeleton: smith, talk_a, talk_b, eat, sell, browse, carry_jar, herd, stand_heavy, walk_heavy", own=True))
    if not only and total > FIGURE_BYTES:
        problems.append(f"figure files together {total} bytes, above {FIGURE_BYTES}")
    return entries, report, problems
