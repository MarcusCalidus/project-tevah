"""The herd animals' sheets (`preview.py -- --animals`), written into tools/out/models/animals/.

The skinned animals are posed from the files as the game would do it: herd_<animal>.glb skinned on the
CPU from its own joints and inverse bind matrices, the joints set by a clip of herd_moves.glb.

  a_stills.png        the six still models the game loads (cattle, sheep, goat, standing and grazing):
                      the game's tilt at its closest zoom (36 degrees), at the middle zoom (50) and
                      from the side at eye height, stacked
  a_herd_rest.png     the six skinned animals (cow, bull, ewe, lamb, nanny, billy) in their rest pose
                      and their low-detail files behind them, at 36 degrees and from the side
  b_old_new.png       the old still models (back row) beside the new ones (front row), 36 and side
  c_pen_desktop.png   a stone pen with the herder and a mixed herd, the game's perspective camera on a
                      20 m hex: close (36 degrees, the hex 72 % of the view's height) and the middle
                      zoom (50 degrees) enlarged 3x
  c_pen_phone.png     the same where a hex is 44 px wide on an 844 x 390 phone (62 degrees), the pen
                      enlarged 8x
  d_clips.png         one frame of each clip (walk, idle, idle_headlow, eating) for every animal,
                      from the side (left) and at 36 degrees (right)
  d_walk.png          the cow, the ewe and the billy through the walk at six phases, from the side
  e_donkey_proposal.png  the pack's donkey in the palette, beside the cow and the ewe: a proposal
                      only, not exported (docs/history-notes.md gives no ground for one)
"""

import math
import os

import bpy
import numpy as np
from mathutils import Vector

import animals_build as AB
import models_animals as A

OLD = os.environ.get("TEVAH_OLD_ANIMALS", "")
HERD = ["cow", "bull", "ewe", "lamb", "nanny", "billy"]
STILLS = ["cattle_standing", "cattle_grazing", "sheep_standing", "sheep_grazing", "goat_standing", "goat_grazing"]


def flat(objs):
    for o in objs:
        for p in o.data.polygons:
            p.use_smooth = False
    return objs


def herd(P, name, clip=None, t=0.0, at=(0.0, 0.0), turn=0.0):
    return flat(P.figure_objects(name, clip, t, at=at, turn=turn, with_props=False, moves_file="herd_moves"))


def views(P, sc, centre, scale, res, out, el_list=((36, 0), (50, 0), (4, 0))):
    parts = []
    for k, (el, az) in enumerate(el_list):
        co = P.ortho_view(sc, centre, el, az, scale)
        p = out + f"_{k}.png"
        P.render(sc, p, res)
        parts.append(p)
        bpy.data.objects.remove(co)
    P.stack(parts, out + ".png")


def import_path(P, path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for o in new:
        for slot in o.material_slots:
            if slot.material and not slot.material.get("_previewed"):
                P.preview_material(slot.material, o.data.color_attributes[0].name)
                slot.material["_previewed"] = True
    return new[0]


def pen_scene(P):
    sc = P.reset()
    P.ground(400, Vector((0, 0, 0)))
    P.hex_outline()
    pen = P.import_model("pen_stone")
    pen.location = (0.0, 0.0, 0.0)
    herd_spots = [("cattle_standing", -2.6, 0.6, 0.0), ("cattle_grazing", 1.2, 1.4, math.pi), ("sheep_grazing", -1.0, -1.2, math.pi), ("sheep_standing", 0.4, -0.4, 0.0),
                  ("sheep_grazing", 2.6, -1.0, 0.0), ("goat_standing", -3.2, -1.3, math.pi), ("goat_grazing", 3.4, 0.6, math.pi), ("sheep_standing", -0.2, 2.2, math.pi),
                  ("goat_grazing", -6.0, -5.2, 0.2), ("sheep_grazing", -4.0, -5.6, math.pi - 0.2)]
    for n, x, y, r in herd_spots:
        o = P.import_model(n)
        o.location = (x, y, 0.0)
        o.rotation_euler = (0, 0, r)
    P.figure_objects("villager_herder", "herd", 0.4, at=(1.2, -4.6), turn=math.pi / 2 + 0.3)
    return sc


def run(P):
    out_dir = os.path.join(P.OUT, "animals")
    os.makedirs(out_dir, exist_ok=True)
    # (a) the still models in a row; the skinned animals at rest with their low-detail files
    sc = P.reset()
    P.ground(200, Vector((0, 0, 0)))
    for k, n in enumerate(STILLS):
        o = P.import_model(n)
        o.location = (-8.0 + k * 3.2, 0.0, 0.0)
    views(P, sc, (0.0, 0.0, 0.5), 19.5, (2600, 700), os.path.join(out_dir, "a_stills"))
    sc = P.reset()
    P.ground(200, Vector((0, 0, 0)))
    for k, n in enumerate(HERD):
        herd(P, f"herd_{n}", at=(-8.0 + k * 3.2, 0.0))
        herd(P, f"herd_{n}_lod1", at=(-8.0 + k * 3.2, 2.2))
    views(P, sc, (0.0, 1.1, 0.5), 19.5, (2600, 800), os.path.join(out_dir, "a_herd_rest"), ((36, 0), (4, 0)))
    # (b) old and new
    if OLD and os.path.isdir(OLD):
        sc = P.reset()
        P.ground(200, Vector((0, 0, 0)))
        for k, n in enumerate(STILLS):
            o = P.import_model(n)
            o.location = (-8.0 + k * 3.2, 0.0, 0.0)
            old = import_path(P, os.path.join(OLD, n + ".glb"))
            old.location = (-8.0 + k * 3.2, 2.6, 0.0)
        views(P, sc, (0.0, 1.3, 0.5), 19.5, (2600, 900), os.path.join(out_dir, "b_old_new"), ((36, 0), (4, 0)))
    # (c) the pen at game size
    sc = pen_scene(P)
    tan = math.tan(math.radians(P.FOV / 2))
    parts = []
    for kind, pitch, dist, res, crop, factor in (("close", P.PITCH_CLOSE, P.HEX / (2 * tan * 0.72), (1440, 900), None, 1), ("middle", P.PITCH_MIDDLE, 127.0, (1440, 900), (560, 330, 880, 570), 3)):
        co = P.stand_camera(sc, pitch, dist)
        p = os.path.join(out_dir, f"_c_{kind}.png")
        P.render(sc, p, res)
        if crop:
            P.crop_enlarge(p, crop, factor)
        parts.append(p)
        bpy.data.objects.remove(co)
    P.compose(parts, os.path.join(out_dir, "c_pen_desktop.png"))
    co = P.stand_camera(sc, P.PITCH_PHONE, P.HEX * 390 / (2 * tan * 44))
    p = os.path.join(out_dir, "c_pen_phone.png")
    sc.eevee.taa_render_samples = 16
    P.render(sc, p, (844, 390))
    P.crop_enlarge(p, (382, 160, 462, 215), 8)
    bpy.data.objects.remove(co)
    # (d) one frame of each clip for every animal; the walk at six phases
    sc = P.reset()
    P.ground(200, Vector((0, 0, 0)))
    times = {"walk": 0.3, "idle": 1.6, "idle_headlow": 1.6, "eating": 3.0}
    for r, n in enumerate(HERD):
        for c, clip in enumerate(AB.CLIPS):
            herd(P, f"herd_{n}", clip, times[clip], at=(-5.0 + c * 3.4, -r * 1.6 * 0 + 0.0 + r * 0.0))
        # each animal on its own sheet row: render, then clear
        for el, tag in ((4, "side"), (36, "tilt")):
            co = P.ortho_view(sc, (0.0, 0.0, 0.6), el, 0, 14.5)
            P.render(sc, os.path.join(out_dir, f"_d_{r}_{tag}.png"), (1500, 330))
            bpy.data.objects.remove(co)
        P.compose([os.path.join(out_dir, f"_d_{r}_side.png"), os.path.join(out_dir, f"_d_{r}_tilt.png")], os.path.join(out_dir, f"_d_{r}.png"))
        for o in [o for o in bpy.data.objects if o.name.startswith("herd_")]:
            bpy.data.objects.remove(o)
    P.stack([os.path.join(out_dir, f"_d_{r}.png") for r in range(len(HERD))], os.path.join(out_dir, "d_clips.png"))
    sc = P.reset()
    P.ground(200, Vector((0, 0, 0)))
    rows = []
    for r, n in enumerate(("cow", "ewe", "billy")):
        for c in range(6):
            herd(P, f"herd_{n}", "walk", c * 1.1667 / 6, at=(-7.5 + c * 3.0, 0.0))
        co = P.ortho_view(sc, (0.0, 0.0, 0.6), 4, 0, 19.0)
        rows.append(os.path.join(out_dir, f"_w_{r}.png"))
        P.render(sc, rows[-1], (2400, 330))
        bpy.data.objects.remove(co)
        for o in [o for o in bpy.data.objects if o.name.startswith("herd_")]:
            bpy.data.objects.remove(o)
    P.stack(rows, os.path.join(out_dir, "d_walk.png"))
    # (e) the donkey, as a proposal only
    sc = P.reset()
    P.ground(200, Vector((0, 0, 0)))
    skel = A.Skeleton("donkey")
    body = A.cattle("donkey")
    k = 0.32
    obj = AB.reduce(AB.to_object(body, "donkey", k), AB.HERD_TRIS)
    X, W, tris = AB.read(obj, skel)
    bpy.data.objects.remove(obj)
    for c, (clip, frame) in enumerate((("idle", 0), ("walk", 8), ("eating", 40))):
        R, Pp = A.pose(skel, clip, frame=frame, source="donkey")
        Q = A.skin(X / k, W, skel, R, Pp) * k
        me = bpy.data.meshes.new(f"donkey_{c}")
        me.from_pydata([tuple(q + np.array([-4.0 + c * 3.0, 0.0, 0.0])) for q in Q], [], [list(t[0]) for t in tris])
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        for poly, t in zip(me.polygons, tris):
            for kk, li in enumerate(poly.loop_indices):
                cc = t[1][kk]
                ca.data[li].color = (cc[0], cc[1], cc[2], 1.0)
        mat = bpy.data.materials.new("donkey_hide")
        P.preview_material(mat, "Color")
        me.materials.append(mat)
        ob = bpy.data.objects.new(f"donkey_{c}", me)
        bpy.context.scene.collection.objects.link(ob)
    for n, x in (("cattle_standing", -8.0), ("sheep_standing", 5.5)):
        o = P.import_model(n)
        o.location = (x, 0.0, 0.0)
    views(P, sc, (-1.2, 0.0, 0.6), 17.0, (2400, 500), os.path.join(out_dir, "e_donkey_proposal"), ((36, 0), (4, 0)))
    print("animals done", out_dir)


def run_check(P):
    """`preview.py -- --animals-check`: for CONTRIBUTING section 3, every animal in every clip (two
    moments each) seen from the game's side, from the front, from behind, from the far side, at 45
    degrees and from above (f_<animal>.png), and the herder among the herd from four sides at eye height
    and at the game's tilt (g_herder.png)."""
    out_dir = os.path.join(P.OUT, "animals")
    os.makedirs(out_dir, exist_ok=True)
    angles = ((36, 0), (20, 45), (15, 90), (15, 180), (15, 270), (89, 0))
    for n in HERD:
        rows = []
        for r, clip in enumerate(AB.CLIPS):
            for m, frac in enumerate((0.3, 0.75)):
                sc = P.reset()
                P.ground(60, Vector((0, 0, 0)))
                dur = {"walk": 1.1667, "idle": 3.3333, "idle_headlow": 3.3333, "eating": 6.0}[clip]
                herd(P, f"herd_{n}", clip, dur * frac)
                parts = []
                for k, (el, az) in enumerate(angles):
                    co = P.ortho_view(sc, (0.0, 0.0, 0.5 if n in ("cow", "bull") else 0.35), el, az, 3.2 if n in ("cow", "bull") else 2.0)
                    p = os.path.join(out_dir, f"_f_{k}.png")
                    P.render(sc, p, (360, 300))
                    parts.append(p)
                    bpy.data.objects.remove(co)
                row = os.path.join(out_dir, f"_f_row_{r}_{m}.png")
                P.compose(parts, row)
                rows.append(row)
        P.stack(rows, os.path.join(out_dir, f"f_{n}.png"))
    sc = P.reset()
    P.ground(80, Vector((0, 0, 0)))
    P.figure_objects("villager_herder", "herd", 0.4, at=(0.0, 0.0), turn=0.3)
    herd(P, "herd_ewe", "idle", 1.0, at=(-0.9, 1.0))
    herd(P, "herd_billy", "eating", 2.0, at=(0.9, 0.9), turn=math.pi)
    herd(P, "herd_cow", "idle_headlow", 1.0, at=(-1.5, -1.6))
    herd(P, "herd_nanny", "walk", 0.4, at=(1.3, -1.0), turn=0.4)
    herd(P, "herd_lamb", "eating", 3.0, at=(-0.5, -0.9))
    parts = []
    for k, (el, az) in enumerate(((36, 0), (4, 0), (4, 90), (4, 180), (4, 270), (62, 0))):
        co = P.ortho_view(sc, (0.0, 0.0, 0.8), el, az, 5.5)
        p = os.path.join(out_dir, f"_g_{k}.png")
        P.render(sc, p, (500, 500))
        parts.append(p)
        bpy.data.objects.remove(co)
    P.compose(parts, os.path.join(out_dir, "g_herder.png"))
    print("animals check done", out_dir)
