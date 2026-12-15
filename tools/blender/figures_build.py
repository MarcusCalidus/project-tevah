"""Builds the family's files into assets/models/ (called by build.py).

  figure_<name>.glb        one per member of the household: a skinned mesh (at most 3,200 triangles)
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

FIGURE_TRIS = 3200
LOD_TRIS = 300
FIGURE_BYTES = int(4.5 * 1024 * 1024)

SRC = figures_base.SOURCE
# for a figure with long hair down the back (step 26j, decision 218)
HAIR_NOTE = "; two more joints for the long hair down the back (hair, hair_low), which the moves turn so that it lies on the back"
HEAD_NOTE = "; head: '2 Human Head Basemeshes' by pistachio (OpenGameArt, CC0), https://opengameart.org/content/2-human-head-basemeshes, cut below the neck and scaled with the body"
CONVERSION = (
    "tools/blender/models_figures.py: base body re-posed to a relaxed stance with the arms down, scaled to the "
    "figure's height and build; the parts a garment covers deleted; hands and feet simplified, the head smoothed "
    "once; the rig reduced to 25 joints with identity rest rotations; garments, sash, hair, beard, "
    "a headband for some men, and sandals built by our own script and weighted to that skeleton; ambient occlusion baked into the colours"
)


# Every third-party source a figure is built on, each with its page and its licence's page (the CC0
# deed that each source page's licence field links to; both pages read 2026-12-05).
CC0_DEED = "https://creativecommons.org/publicdomain/zero/1.0/"
BUILT_ON = [
    {"name": "Human Basemeshes (the body)", "author": "pistachio (OpenGameArt)", "page": "https://opengameart.org/content/human-basemeshes", "licence": "CC0-1.0", "licencePage": CC0_DEED},
    {"name": "2 Human Head Basemeshes (the head)", "author": "pistachio (OpenGameArt)", "page": "https://opengameart.org/content/2-human-head-basemeshes", "licence": "CC0-1.0", "licencePage": CC0_DEED},
]


def entry(name, title, own=False, hair=False):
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
        "note": "The licence is stated in the licence field of the source page (CC0, linking creativecommons.org/publicdomain/zero/1.0); the same holds for the head's page named in the conversion.",
        "conversion": CONVERSION + (HAIR_NOTE if hair else "") + HEAD_NOTE + (", then reduced by edge collapse to at most 300 triangles" if name.endswith("_lod1") else ""),
        "builtOn": BUILT_ON,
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
    a pot held by its rim in the right hand, a water jar held in both arms in front of the body, a staff."""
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
    # water jar: held in front of the body in both arms; made upright in the world for the right hand's
    # turn in carry_jar (figures_moves.JAR_HAND), its centre where the move puts it
    from figures_moves import JAR_CENTRE, JAR_GRIP_R, JAR_HAND

    jb = T.Builder()
    jb.lathe([(0.0, 0.0), (0.07, 0.0), (0.14, 0.09), (0.15, 0.2), (0.09, 0.32), (0.055, 0.36), (0.065, 0.39), (0.0, 0.38)], 10, "pottery", linear("clay_pot"), center=(0, 0, -0.19), wobble=0.03, seed=5)
    nj = T.Builder()
    nj.merge(jb, JAR_HAND.inverted().to_4x4() @ Matrix.Translation(JAR_CENTRE - JAR_GRIP_R))
    out.append(("prop_jar", nj))
    # staff: a plain stick, 0.35 behind the grip and 1.25 in front
    sb = T.Builder()
    sb.sweep(T.path_line((0, 0.35, 0), (0, -1.25, 0), 4, bend=lambda t: (0.015 * math.sin(math.pi * t), 0, 0)), T.ring_profile(lambda i, s_: 0.016 - 0.002 * i / 4, 6, 6.0, rough=0.1), "wood_hewn", linear("wood_weathered"))
    out.append(("prop_staff", sb))
    return out


def check_file(path, name, bones=None):
    """What the exported file must hold: exactly our joints (no helper joint for unweighted vertices;
    the hair's joint only on a figure whose hair follows it: `bones`), every joint at rest without
    rotation, and the rest pose with the arms down (the wrists well below the shoulders and close to
    the body: no T, no A)."""
    import glb_io

    out = []
    doc, _blob = glb_io.read(path)
    skin = doc["skins"][0]
    names = [doc["nodes"][j]["name"] for j in skin["joints"]]
    want = list(bones if bones is not None else F.BONE_NAMES)
    if sorted(names) != sorted(want):
        out.append(f"{name}: joints {sorted(set(names) ^ set(want))} differ from the skeleton")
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


def paint_garment_atlas(root):
    """The shared garment atlas (decision 82), 512 px, laid out as models_figures.ATLAS: the long
    garment (and the coat, which shares its layout), the sleeves, the sash and the men's headbands.
    Grey detail only (the hue is in the vertex colours): the weave as a fine grain, an uneven
    dye, folds painted as shade that follow the cut (straight down from the sash, the cloth gathered
    above it, drawn diagonally under the arms, at the elbows), side seams that run from the hem to the
    shoulder and stop above the hem's band, a hem with a turned edge and a stitched line, a neck
    opening with a stitched edge, the band's weave turned at a slant. A region beside the band's is
    used by no model; it keeps the folds it had, because the normal map's slopes and the texture's
    filtering at the band's edge read into it. Nothing crosses at a right angle; no pattern, emblem or ornament. Saved as
    WebP with its normal map and roughness."""
    import numpy as np
    import models_figures as F

    size = 512
    rng = np.random.default_rng(82)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64)
    U, V = (xx + 0.5) / size, (yy + 0.5) / size  # V = 0 at the bottom of the atlas

    def value_noise(cells, seed):
        g = np.random.default_rng(seed).random((cells + 1, cells + 1))
        x, y = U * cells, V * cells
        i, j = np.floor(x).astype(int) % cells, np.floor(y).astype(int) % cells
        fx, fy = x - np.floor(x), y - np.floor(y)
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        a, b2, c, d = g[j, i], g[j, i + 1], g[j + 1, i], g[j + 1, i + 1]
        return (a * (1 - fx) + b2 * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

    h = np.zeros((size, size))  # height field for the folds (shade follows it)
    lum = 0.5 + 0.045 * (value_noise(6, 1) - 0.5) * 2 + 0.02 * (value_noise(24, 2) - 0.5) * 2  # dye
    grain = rng.normal(0.0, 1.0, (size, size))
    grain = 0.5 * grain + 0.25 * (np.roll(grain, 1, axis=1) + np.roll(grain, -1, axis=1))  # threads run across
    lum += 0.025 * grain

    def region(name):
        u0, v0, u1, v1 = F.ATLAS[name]
        m = (U >= u0) & (U < u1) & (V >= v0) & (V < v1)
        return m, (U - u0) / (u1 - u0), (V - v0) / (v1 - v0)

    def line(x, at, w):
        return np.exp(-(((x - at) / w) ** 2))

    # the long garment
    m, u, v = region("tunic")
    sash, arm = F.TUNIC_V["sash"], F.TUNIC_V["armpit"]
    below = np.clip(1.0 - v / sash, 0.0, 1.0)
    folds = (np.sin(2 * np.pi * (u * 7 + 0.13 * np.sin(2 * np.pi * u * 2))) * 0.5 + np.sin(2 * np.pi * (u * 13 + 0.3)) * 0.3
             + np.sin(2 * np.pi * (u * 19 + 0.7 + 0.2 * v)) * 0.2)
    h += m * 1.5 * folds * (0.35 + 0.65 * below ** 0.8) * (v < sash + 0.02)
    gather = line(v, sash + 0.045, 0.025) * (0.6 + 0.4 * np.sin(2 * np.pi * u * 23))
    h += m * -1.1 * gather
    # the cloth bunched just above the sash in short upright folds
    h += m * 0.6 * np.sin(2 * np.pi * u * 29) * line(v, sash + 0.03, 0.03)
    for side in (0.0, 0.5, 1.0):
        du = np.abs(u - side)
        diag = line(v - (arm - 0.02) + 1.2 * du, 0.0, 0.012) * (du < 0.09)
        h += m * -0.8 * diag
        seam = line(du, 0.0, 0.0035) * (v > 0.06)
        lum -= m * 0.07 * seam
    hem_band = (v < 0.045)
    lum -= m * 0.05 * hem_band
    lum -= m * 0.06 * line(v, 0.045, 0.004)
    stitch = (np.floor(xx / 4) % 2 == 0)
    lum -= m * 0.05 * line(v, 0.06, 0.003) * stitch
    lum -= m * 0.06 * (v > 0.985)
    lum -= m * 0.05 * line(v, 0.972, 0.003) * stitch
    # the sleeves: a few folds at the elbow and a turned edge at the open end
    m, u, v = region("sleeve")
    h += m * 1.3 * np.sin(2 * np.pi * (u * 5 + v * 1.5)) * line(v, 0.72, 0.14)
    lum -= m * 0.05 * (v > 0.93)
    lum -= m * 0.05 * line(v, 0.9, 0.01) * stitch
    # the sash: soft folds along its length, darker at its edges
    m, u, v = region("sash")
    h += m * 0.5 * np.sin(2 * np.pi * v * 3 + 0.5 * np.sin(2 * np.pi * u * 4))
    lum -= m * 0.06 * ((v < 0.12) | (v > 0.88))
    # used by no model: painted as it was, so that the band's pixels next to it stay as they are
    m, u, v = region("spare")
    h += m * 0.8 * np.sin(2 * np.pi * (u * 9 + 0.15 * np.sin(2 * np.pi * v))) * (0.4 + 0.6 * (1 - v))
    lum -= m * 0.07 * ((u < 0.05) | (u > 0.95))
    # the men's headbands: the weave turned at a slant
    m, u, v = region("band")
    h += m * 0.8 * np.sin(2 * np.pi * (v * 6 + u * 1.0))
    # shade from the folds' height, and the normal map from its slope
    lum = lum + 0.075 * h
    lum = np.clip(lum, 0.0, 1.0)
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    n = np.stack([-gx * 1.4 - 0.02 * grain, -gy * 1.4, np.ones_like(h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    rough = np.clip(0.93 - 0.04 * h + 0.02 * grain, 0.0, 1.0)
    out_dir = os.path.join(root, "assets", "textures", "garment")
    os.makedirs(out_dir, exist_ok=True)
    entries = []
    for kind, rgb, title in (
        ("color", np.stack([lum] * 3, axis=-1), "grey detail: weave, dye, painted folds, seams, hems, stitched edges (the hue comes from the vertex colours)"),
        ("normal", n * 0.5 + 0.5, "normal map (OpenGL) of the folds and the weave"),
        ("rough", np.stack([rough] * 3, axis=-1), "roughness"),
    ):
        img = bpy.data.images.new(f"garment_{kind}", size, size, alpha=False, float_buffer=False)
        if kind != "color":
            img.colorspace_settings.name = "Non-Color"
        px = np.concatenate([rgb, np.ones((size, size, 1))], axis=-1).astype(np.float32)
        img.pixels = px.ravel()
        path = os.path.join(out_dir, f"garment_{kind}.webp")
        sc = bpy.context.scene
        sc.render.image_settings.file_format = "WEBP"
        sc.render.image_settings.quality = 88
        sc.render.image_settings.color_mode = "RGB"
        img.save_render(path, scene=sc)
        bpy.data.images.remove(img)
        entries.append({"path": f"assets/textures/garment/garment_{kind}.webp", "kind": "texture", "title": f"Garment atlas for the figures, 512 px: {title}", "source": "tools/blender/figures_build.py", "author": "Project Tevah (own Blender script)", "licence": "own"})
    return entries


def build(out_dir, only=None):
    """Returns (manifest entries, report rows, problems)."""
    entries, report, problems = [], [], []
    groups = [("figure_" + n, n, "family") for n in F.ORDER] + [(n, n, "villager") for n in F.VILLAGE_ORDER] + [(n, n, "nephilim") for n in F.NEPHILIM_ORDER]
    names = [g for g in groups if not only or g[0] in only or "figures" in only]
    if not only or "figures" in only:
        T.reset_scene()
        entries.extend(paint_garment_atlas(os.path.dirname(os.path.dirname(out_dir))))
    total = 0
    for fname, n, group in names:
        T.reset_scene()
        p, body, cfg = F.build_parts(n)
        bones = F.bones_of(p.W)
        rig = F.make_armature(body["joints"], bones=bones)
        obj = F.to_skinned_object(p, fname, rig)
        T.bake_ao(obj, max_dist=0.3, strength=0.45)
        lod = F.lod_object(obj, rig, LOD_TRIS - 6, max_tris=LOD_TRIS)
        for o, suffix, limit in ((obj, "", FIGURE_TRIS), (lod, "_lod1", LOD_TRIS)):
            name = f"{fname}{suffix}"
            path = os.path.join(out_dir, name + ".glb")
            F.export_skinned([o], rig, path)
            problems.extend(check_file(path, name, bones))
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
            entries.append(entry(name, title, hair=F.HAIR_JOINT in bones))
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
