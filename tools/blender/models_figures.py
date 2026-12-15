"""The eight members of Noah's household as skinned figures, one shared skeleton and one set of moves.

Decision 61 (2026-12-05): the figures stand on a free base body with a skeleton, and everything a
person wears is built here by our own script. The base is "Human Basemeshes" by pistachio
(OpenGameArt, CC0; see `figures_base.py`). Of it the figures keep only what a garment leaves free:
head and neck, forearms and hands, the lower legs and feet. The hidden parts are deleted. Hands and
feet are simplified to the detail the game's camera can show, and the head is smoothed once.

Clothing is a game assumption (docs/history-notes.md, B4; decision 22): plain long garments. Men wear
a loose tunic to the calf or knee with short or elbow sleeves, a wide cloth sash, often a tailored
sleeveless vest or draped diagonal shoulder shawl, a beard, sandals, and natural bare hair or a
clearly visible woven cloth headband (nobody wears a head cloth or a wrap). Women wear an
ankle-length dress with a sash, layered with a shoulder shawl, tailored overdress or waist overwrap,
and their own hair, open or drawn back; no woman wears a band, a veil or any other head covering. Colours are plain earth, plant
and unbleached tones from the palette. No pattern, no jewellery, nothing round behind a head,
nothing that glows.

The skeleton (`BONES`): 26 joints, every joint's rest rotation is the identity (a bone in Blender points
straight up with no roll), so a rotation in a move means the same for every body whatever its size.
Only the joints' positions differ from figure to figure. The moves (`figure_moves.glb`, written by
`figures_moves.py`) animate rotations only, plus the translation of `root`, which rests at the origin
and so carries no body size. `grip_r` and `grip_l` sit in the palms, `load` on the right shoulder:
the renderer hangs the props of `figure_props.glb` on them.

The rest pose of every file is the relaxed stance with the arms down. Nobody is ever in a T or an A.

Blender axes: +Z up, the figure faces -Y; its left hand is at +X. glTF: +Y up, the figure faces +Z.
"""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector  # noqa: F401
from mathutils.bvhtree import BVHTree

import figures_base
from palette import linear
from tevah_lib import Builder, col_mix, col_scale, fbm, n3, ring_profile, rng_for, smoothstep

# ----- the skeleton --------------------------------------------------------------------------------

BONES = [
    ("root", None),
    ("hips", "root"),
    ("spine", "hips"),
    ("chest", "spine"),
    ("neck", "chest"),
    ("head", "neck"),
    ("load", "chest"),
    ("shoulder_l", "chest"),
    ("upper_arm_l", "shoulder_l"),
    ("forearm_l", "upper_arm_l"),
    ("hand_l", "forearm_l"),
    ("grip_l", "hand_l"),
    ("shoulder_r", "chest"),
    ("upper_arm_r", "shoulder_r"),
    ("forearm_r", "upper_arm_r"),
    ("hand_r", "forearm_r"),
    ("grip_r", "hand_r"),
    ("thigh_l", "hips"),
    ("shin_l", "thigh_l"),
    ("foot_l", "shin_l"),
    ("toe_l", "foot_l"),
    ("thigh_r", "hips"),
    ("shin_r", "thigh_r"),
    ("foot_r", "shin_r"),
    ("toe_r", "foot_r"),
    # long hair down the back (decision 218): `hair` where it leaves the head, `hair_low` where it comes
    # down onto the back. Only the figures with such hair carry these two joints (`HAIR_JOINTS`); every
    # other file keeps the 25 above
    ("hair", "head"),
    ("hair_low", "chest"),
]
BONE_NAMES = [b for b, _p in BONES]
PARENT = dict(BONES)
NB = len(BONES)
BI = {b: i for i, b in enumerate(BONE_NAMES)}
# bones that carry no weight: joints for props and for the whole body's motion
NO_WEIGHT = {"root", "load", "grip_l", "grip_r"}
# The joints of long hair down the back (step 26j, decision 218). `hair`, a child of the head, sits
# where the hair leaves the back of the head; `hair_low`, a child of the chest, where the hair comes
# down onto the back at rest (on the back's middle line, the cloth's thickness out from the skin). The
# hair between them goes over from the one to the other evenly with its height; below `hair_low` it
# follows `hair_low` alone. The moves turn `hair` so that the hair falls from the head to the point where
# the chest has taken `hair_low`, and `hair_low` so that below it the hair lies along the back down to
# the waist, as the chest and the spine bend it (figures_moves.hang_hair), whatever the neck and the
# head do.
HAIR_JOINT = "hair"
HAIR_LOW = "hair_low"
HAIR_JOINTS = (HAIR_JOINT, HAIR_LOW)
# where `hair` sits, from the head joint (the top of the neck), in the base body's units before scaling:
# behind the skull's lower back, where the women's long hair leaves the head (measured on the three)
HAIR_FROM_HEAD = (0.0, 0.057, 0.069)
# how far below `hair` the hair comes down onto the back (base units), and how far out from the skin the
# cloth under it lies (metres)
HAIR_LAND = 0.15
HAIR_CLOTH = 0.015
# where the hair below `hair_low` is aimed (metres below the chest's joint, on the back): at the small of
# the back, which the spine carries (figures_moves.hang_hair)
HAIR_WAIST = 0.12
# how fully the long hair with one lock forward (Japheth's wife) follows `hair_low` down the back; the
# rest of it rides on the chest. It reaches further down than the others' and lies on the folds of her
# shawl: with the whole turn that lays the others' hair onto the bent back, the shawl came through its
# end in the stoop, the felling and the hew; with a quarter of it, it does not, and the end still lies
# nearer the back in the felling than on the chest alone (measured on the built files, step 26j)
HAIR_LIE_LONG = 0.25


def bones_of(W):
    """The skeleton a figure's file carries: the hair's joints only where some vertex follows them."""
    W = np.asarray(W)
    if any(np.any(W[:, BI[b]] > 1e-6) for b in HAIR_JOINTS):
        return list(BONE_NAMES)
    return [b for b in BONE_NAMES if b not in HAIR_JOINTS]


def back_point(V, F_, z):
    """The middle of the back at height z (seen from behind: +y), the cloth's thickness out, or None."""
    tree = BVHTree.FromPolygons([Vector(v) for v in V], [list(f) for f in F_])
    hit = tree.ray_cast(Vector((0.0, 1.0, z)), Vector((0.0, -1.0, 0.0)), 2.0)
    return Vector((0.0, hit[0].y + HAIR_CLOTH, z)) if hit[0] is not None else None


def _map_base(name):
    """Base bone name -> our bone name."""
    side = "_l" if name.endswith(".L") else "_r" if name.endswith(".R") else ""
    stem = name.split(".")[0]
    if stem.startswith(("f_", "thumb", "palm")) or stem == "hand":
        return "hand" + side
    if stem == "heel":
        return "foot" + side
    return stem + side


# ----- maths ---------------------------------------------------------------------------------------


def rot_between(a, b):
    a = Vector(a).normalized()
    b = Vector(b).normalized()
    return a.rotation_difference(b).to_matrix()


def skin_matrices(joints, local_rot, root_offset=(0.0, 0.0, 0.0)):
    """Joint skinning matrices (4x4) for local rotations given in the rest's world-aligned axes.

    S_b = S_parent * T(h_b) * R_b * T(-h_b); S_root = T(offset) * T(h_root) * R_root * T(-h_root).
    Returns {bone: Matrix 4x4} and the world rotation of each bone {bone: Matrix 3x3}.
    """
    S, Rw = {}, {}
    for b, p in BONES:
        h = Vector(joints[b])
        R = local_rot.get(b, Matrix.Identity(3))
        M = Matrix.Translation(h) @ R.to_4x4() @ Matrix.Translation(-h)
        if p is None:
            S[b] = Matrix.Translation(Vector(root_offset)) @ M
            Rw[b] = R.copy()
        else:
            S[b] = S[p] @ M
            Rw[b] = Rw[p] @ R
    return S, Rw


def apply_skin(V, W, S):
    """Linear blend skinning: V (n,3), W (n,NB), S {bone: Matrix}."""
    mats = np.array([np.array(S[b]) for b in BONE_NAMES])  # (NB,4,4)
    Vh = np.concatenate([V, np.ones((len(V), 1))], axis=1)
    out = np.zeros_like(Vh)
    for j in range(NB):
        w = W[:, j]
        if not np.any(w):
            continue
        out += w[:, None] * (Vh @ mats[j].T)
    return out[:, :3]


# ----- the base body in the relaxed stance -----------------------------------------------------------

# Directions the limbs point to in the relaxed stance, for the left side (the right is mirrored in x).
# None keeps the base's y component of the bone's direction.
REST_AIM = {
    "upper_arm": (0.10, 0.03, -1.0),
    "forearm": (0.06, -0.14, -1.0),
    "hand": (0.02, -0.12, -1.0),
    "thigh": (0.005, None, -1.0),
    "shin": (0.0, None, -1.0),
}

_BASE_CACHE = {}


def base_body(sex):
    """The base body of one sex, re-posed into the relaxed stance (arms down, feet under the hips).

    Returns dict: V (n,3) rest positions, F faces, W (n,NB) weights on our bones, joints {bone: xyz},
    tails {bone: xyz} (the base bone's tail, posed, for limb axes)."""
    if sex in _BASE_CACHE:
        return _BASE_CACHE[sex]
    data = figures_base.load()["bodies"][sex]
    V = np.array(data["verts"], dtype=np.float64)
    F = [list(f) for f in data["faces"]]
    W = np.zeros((len(V), NB))
    for i, wd in enumerate(data["weights"]):
        for name, w in wd.items():
            W[i, BI[_map_base(name)]] += w
    s = W.sum(axis=1)
    W[s > 0] /= s[s > 0][:, None]
    heads, tails = {}, {}
    for bd in data["bones"]:
        mb = _map_base(bd["name"])
        if bd["name"].split(".")[0] in ("hips", "spine", "chest", "neck", "head", "shoulder", "upper_arm", "forearm", "hand", "thigh", "shin", "foot", "toe"):
            heads[mb] = Vector(bd["head"])
            tails[mb] = Vector(bd["tail"])
    # palm grips: between the wrist and the knuckles of the middle finger, a little toward the palm
    for side, suf in (("_l", ".L"), ("_r", ".R")):
        wrist = heads["hand" + side]
        knuckle = next(Vector(b["head"]) for b in data["bones"] if b["name"] == "f_middle.01" + suf)
        heads["grip" + side] = wrist.lerp(knuckle, 0.62)
        tails["grip" + side] = knuckle
    heads["root"] = Vector((0.0, 0.0, 0.0))
    tails["root"] = Vector((0.0, 0.0, 0.1))
    heads[HAIR_JOINT] = heads["head"] + Vector(HAIR_FROM_HEAD)
    tails[HAIR_JOINT] = heads[HAIR_JOINT] + Vector((0.0, 0.0, -0.1))
    # placed on the back by fit_body
    heads[HAIR_LOW] = heads[HAIR_JOINT] - Vector((0.0, 0.0, HAIR_LAND))
    tails[HAIR_LOW] = heads[HAIR_LOW] + Vector((0.0, 0.0, -0.1))
    # the load rests on the right shoulder, over the joint of the upper arm
    ua = heads["upper_arm_r"]
    heads["load"] = Vector((ua.x * 0.8, ua.y + 0.05, ua.z + 0.07))
    tails["load"] = heads["load"] + Vector((0, 0, 0.1))

    # pose into the relaxed stance by aiming the limbs, parent first
    local = {}
    S, Rw = skin_matrices(heads, local)
    for b, p in BONES:
        stem = b.rsplit("_", 1)[0] if b.endswith(("_l", "_r")) else b
        if stem not in REST_AIM:
            continue
        sx = 1.0 if b.endswith("_l") else -1.0
        d0 = (tails[b] - heads[b]).normalized()
        ax, ay, az = REST_AIM[stem]
        target = Vector((ax * sx, d0.y / max(1e-6, -d0.z) if ay is None else ay, az)).normalized()
        S, Rw = skin_matrices(heads, local)
        parent_rot = Rw[p]
        local[b] = rot_between(d0, parent_rot.inverted() @ target)
    S, Rw = skin_matrices(heads, local)
    V2 = apply_skin(V, W, S)
    joints = {b: (S[b] @ heads[b]) for b in BONE_NAMES}
    tails2 = {b: (S[b] @ tails[b]) for b in BONE_NAMES}
    out = {"V": V2, "F": F, "W": W, "joints": joints, "tails": tails2}
    _BASE_CACHE[sex] = out
    return out


LIMB_CHILD = {"upper_arm": "forearm", "forearm": "hand", "thigh": "shin", "shin": "foot"}


def fit_body(sex, height, wide=1.0, deep=1.0, bulk=0.0, v_shape=False):
    """The base body scaled to a height (top of the head) and a build (width and depth of the torso;
    head, hands and feet keep their size)."""
    base = base_body(sex)
    V = base["V"].copy()
    top = V[:, 2].max()
    k = height / top
    V *= k
    W = base["W"]
    keep = W[:, BI["head"]] + 0.6 * W[:, BI["neck"]]
    t = np.clip(1.0 - keep, 0.0, 1.0)
    if v_shape:
        # broad in the shoulders and chest, less so at the waist and hips
        J0 = base["joints"]
        zs = np.clip((V[:, 2] / k - J0["hips"].z) / max(1e-6, J0["chest"].z - J0["hips"].z), 0.0, 1.0)
        t = t * (0.5 + 0.5 * zs * zs * (3 - 2 * zs))
        # the arms move out with the shoulders as they are; they do not grow wider in x
        aw = np.clip(bw(W, ARM_BONES), 0.0, 1.0)
        ua_x = abs(base["joints"]["upper_arm_l"].x) * k
        shift = np.sign(V[:, 0]) * ua_x * (wide - 1.0)
        V[:, 0] = (1 - aw) * V[:, 0] * (1.0 + (wide - 1.0) * t) + aw * (V[:, 0] + shift)
        V[:, 1] *= 1.0 + (deep - 1.0) * t * (1 - aw)
        t = None
    if t is not None:
        V[:, 0] *= 1.0 + (wide - 1.0) * t
    if t is not None:
        V[:, 1] *= 1.0 + (deep - 1.0) * t
    joints, tails = {}, {}
    for b in BONE_NAMES:
        for src, dst in ((base["joints"], joints), (base["tails"], tails)):
            p = Vector(src[b]) * k
            tb = 0.0 if b in ("head", "neck") + HAIR_JOINTS else 1.0
            p.x *= 1.0 + (wide - 1.0) * tb
            p.y *= 1.0 + (deep - 1.0) * tb
            dst[b] = p
    joints["root"] = Vector((0, 0, 0))
    # the hair comes down onto the back on its middle line: the skin there, seen from behind (+y), and
    # the cloth's thickness out from it
    land = back_point(V, base["F"], joints[HAIR_JOINT].z - HAIR_LAND * k)
    if land is not None:
        joints[HAIR_LOW] = land
        tails[HAIR_LOW] = land + Vector((0.0, 0.0, -0.1))
    if bulk:
        # thicker arms and legs: each limb vertex moves away from its bone's line
        for i in range(len(V)):
            best, bwgt = None, 0.0
            for stem, child in LIMB_CHILD.items():
                for side in ("_l", "_r"):
                    w = W[i, BI[stem + side]]
                    if w > bwgt:
                        best, bwgt = (stem + side, child + side), w
            if best is None or bwgt < 0.3:
                continue
            a, c = np.array(joints[best[0]]), np.array(joints[best[1]])
            ax = c - a
            t = float(np.clip((V[i] - a) @ ax / (ax @ ax), 0.0, 1.0))
            foot = a + ax * t
            f = bulk if best[0].startswith(("upper_arm", "forearm")) else bulk * 0.6
            V[i] = foot + (V[i] - foot) * (1.0 + f * bwgt)
    return {"V": V, "F": base["F"], "W": W.copy(), "joints": joints, "tails": tails, "k": k}


# ----- the figures -----------------------------------------------------------------------------------

# Each figure: base body, height of the top of the head in metres, width and depth of the build,
# skin, hair, garment, sash, and for some men a headband. Everything about how they look is a game assumption
# (none of it is stated in the account); the "To check" list of the report names each choice.
FIGURES = {
    "noah": dict(sex="male", height=1.72, wide=1.06, deep=1.04, skin="skin_middle", hair="hair_grey", hair_style="full", recede=1.0, beard="long", cap_tone=0.7, relief=0.4, parting=-22.0,
                 sleeve_s=0.66, garment="cloth_flax", trim="cloth_earth", sash="cloth_earth", head="band", head_col="cloth_brown",
                 age=1.0, vest="cloth_walnut", vest_belted=True),
    "shem": dict(sex="male", height=1.73, wide=1.0, deep=1.0, skin="skin_olive", hair="hair_dark", hair_style="full", beard="full",
                 sleeve_s=0.66, garment="cloth_olive", trim="cloth_dark", sash="cloth_walnut", head="band", head_col="cloth_undyed",
                 age=0.0, shawl="cloth_wheat", shawl_side="l"),
    "ham": dict(sex="male", height=1.70, wide=1.10, deep=1.08, skin="skin_deep", hair="hair_black", hair_style="curly", beard="curly",
                sleeve_s=0.62, garment="cloth_madder", trim="cloth_dark", sash="cloth_dark", head="none", head_col="cloth_earth",
                age=0.0, shawl="cloth_ochre", shawl_side="r"),
    "japheth": dict(sex="male", height=1.74, wide=0.95, deep=0.96, skin="skin_light", hair="hair_auburn", hair_style="full", nape=6.0, beard="broad", parting=-34.0, sweep=9.0, fringe=10.0,
                    sleeve_s=0.66, garment="cloth_ochre", trim="cloth_brown", sash="cloth_walnut", head="none", head_col="cloth_olive",
                    age=0.0, vest="cloth_brown", vest_belted=True),
    "noah_wife": dict(sex="female", height=1.60, wide=1.03, deep=1.03, skin="skin_middle", hair="hair_grey_dark", hair_style="knot", parting=0.0,
                      sleeve_s=0.64, garment="cloth_wheat", trim="cloth_brown", sash="cloth_walnut", head="none", head_col="cloth_brown_light",
                      age=1.0, shawl="cloth_brown_light", shawl_side="l"),
    "shem_wife": dict(sex="female", height=1.61, wide=0.95, deep=0.96, skin="skin_tan", hair="hair_brown", hair_style="tail", tail_side="r", parting=8.0,
                      sleeve_s=0.70, garment="cloth_sage", trim="cloth_olive", sash="cloth_earth", head="none", head_col="cloth_flax",
                      age=0.0, overwrap="cloth_flax"),
    "ham_wife": dict(sex="female", height=1.58, wide=1.05, deep=1.04, skin="skin_warm", hair="hair_black", hair_style="wavy", parting=-14.0,
                     sleeve_s=0.64, garment="cloth_madder_light", trim="cloth_walnut", sash="cloth_ochre", head="none", head_col="cloth_earth",
                     age=0.0, vest="cloth_walnut", vest_belted=True),
    "japheth_wife": dict(sex="female", height=1.64, wide=0.94, deep=0.95, skin="skin_light", hair="hair_blonde", hair_style="long", parting=12.0, one_lock="r",
                         hair_line="swept",
                         sleeve_s=0.64, garment="cloth_teal_dull", trim="cloth_dark", sash="cloth_earth", head="none", head_col="cloth_olive",
                         age=0.0, shawl="cloth_madder_light", shawl_side="l"),
}
# The people of the settlements (decision 77): the same body, head and garment scripts with other
# parameters; plainer and a little duller than the family; some men in a short tunic for work, some
# with a visible headband; women with their own hair, open or drawn back, and no band or covering.
VILLAGERS = {
    "smith": dict(sex="male", height=1.7, wide=1.12, deep=1.08, skin="skin_warm", hair="hair_dark", hair_style="full", beard="short",
                  hem="knee", sleeve_s=0.52, garment="cloth_bark", sash="leather", head="none", head_col="cloth_dun",
                  apron=True, apron_col="leather"),
    "man_a": dict(sex="male", height=1.68, wide=1.0, deep=1.0, skin="skin_tan", hair="hair_brown", hair_style="full", beard="full",
                  hem="knee", sleeve_s=0.56, garment="cloth_dun", trim="cloth_bark", sash="cloth_bark", head="none", head_col="cloth_dun"),
    "man_b": dict(sex="male", height=1.71, wide=0.96, deep=0.96, skin="skin_deep", hair="hair_black", hair_style="curly", beard="short",
                  sleeve_s=0.66, garment="cloth_ash", trim="cloth_bark", sash="cloth_dye_red", head="band", head_col="cloth_dun",
                  vest="cloth_bark", vest_belted=True),
    "man_c": dict(sex="male", height=1.66, wide=1.08, deep=1.06, skin="skin_olive", hair="hair_dark", hair_style="full", beard="full",
                  hem="knee", sleeve_s=0.56, garment="cloth_moss", trim="cloth_bark", sash="cloth_bark", head="none", head_col="cloth_ash",
                  shawl="cloth_sand", shawl_side="l"),
    "man_d": dict(sex="male", height=1.72, wide=1.0, deep=1.0, skin="skin_middle", hair="hair_grey_dark", hair_style="full", beard="full",
                  sleeve_s=0.66, garment="cloth_sand", trim="cloth_moss", sash="cloth_dye_ochre", head="band", head_col="cloth_bark",
                  vest="cloth_moss", vest_belted=True),
    "herder": dict(sex="male", height=1.69, wide=0.97, deep=0.97, skin="skin_warm", hair="hair_black", hair_style="full", beard="full",
                   hem="knee", sleeve_s=0.56, garment="cloth_rust_dull", trim="cloth_bark", sash="cloth_bark", head="band", head_col="cloth_sand",
                   shawl="cloth_dun", shawl_side="r"),
    "woman_a": dict(sex="female", height=1.59, wide=1.0, deep=1.0, skin="skin_olive", hair="hair_dark", hair_style="knot",
                    sleeve_s=0.64, garment="cloth_ash", trim="cloth_bark", sash="cloth_bark", head="none", head_col="cloth_dun",
                    overwrap="cloth_dun"),
    "woman_b": dict(sex="female", height=1.62, wide=0.95, deep=0.95, skin="skin_deep", hair="hair_black", hair_style="wavy",
                    sleeve_s=0.64, garment="cloth_rust_dull", trim="cloth_bark", sash="cloth_dye_ochre", head="none", head_col="cloth_dun"),
    "woman_c": dict(sex="female", height=1.57, wide=1.06, deep=1.04, skin="skin_light", hair="hair_brown", hair_style="tail", tail_side="l",
                    sleeve_s=0.64, garment="cloth_moss", trim="cloth_bark", sash="cloth_dun", head="none", head_col="cloth_bark",
                    shawl="cloth_sand", shawl_side="l"),
    "woman_d": dict(sex="female", height=1.6, wide=0.98, deep=0.98, skin="skin_tan", hair="hair_grey_dark", hair_style="shoulder",
                    sleeve_s=0.66, garment="cloth_sand", trim="cloth_bark", sash="cloth_dye_red", head="none", head_col="cloth_bark",
                    vest="cloth_bark", vest_belted=True),
}
# The Nephilim (decisions 75, 76): about a head taller than other men and much broader; a short plain
# garment that leaves arms and lower legs free, a wide belt, rough hair and beard; the same face. No
# armour, helmet, mark, ornament or weapon.
NEPHILIM = {
    "a": dict(sex="male", height=2.2, wide=1.42, deep=1.32, bulk=0.45, head_scale=0.86, neck_scale=1.35, skin="skin_tan", hair="hair_dark", hair_style="rough", beard="rough", rough=True,
              hem="knee", sleeve_s=0.0, garment="cloth_bark", sash="leather", sash_h=0.17, head="none", head_col="cloth_bark"),
    "b": dict(sex="male", height=2.12, wide=1.38, deep=1.3, bulk=0.4, head_scale=0.88, neck_scale=1.3, skin="skin_warm", hair="hair_black", hair_style="rough", beard="rough", rough=True,
              hem="knee", sleeve_s=0.0, garment="cloth_ash", sash="leather", sash_h=0.17, head="none", head_col="cloth_bark"),
    "c": dict(sex="male", height=2.16, wide=1.45, deep=1.35, bulk=0.5, head_scale=0.86, neck_scale=1.4, skin="skin_olive", hair="hair_brown", hair_style="rough", beard="rough", rough=True,
              hem="knee", sleeve_s=0.0, garment="cloth_rust_dull", sash="leather", sash_h=0.17, head="none", head_col="cloth_bark"),
}
for _k, _v in VILLAGERS.items():
    FIGURES["villager_" + _k] = _v
for _k, _v in NEPHILIM.items():
    FIGURES["nephilim_" + _k] = _v

ORDER = ["noah", "noah_wife", "shem", "shem_wife", "ham", "ham_wife", "japheth", "japheth_wife"]
VILLAGE_ORDER = ["villager_" + k for k in VILLAGERS]
NEPHILIM_ORDER = ["nephilim_" + k for k in NEPHILIM]
TITLES = {
    "noah": "Noah",
    "noah_wife": "Noah's wife",
    "shem": "Shem",
    "shem_wife": "Shem's wife",
    "ham": "Ham",
    "ham_wife": "Ham's wife",
    "japheth": "Japheth",
    "japheth_wife": "Japheth's wife",
}
for _k in VILLAGERS:
    TITLES["villager_" + _k] = "A person of a settlement (" + _k.replace("_", " ") + ")"
for _k in NEPHILIM:
    TITLES["nephilim_" + _k] = "One of the Nephilim (" + _k + ")"

ARM_BONES = ("upper_arm_l", "forearm_l", "hand_l", "upper_arm_r", "forearm_r", "hand_r")
TORSO_BONES = ("hips", "spine", "chest", "neck", "shoulder_l", "shoulder_r", "thigh_l", "thigh_r", "shin_l", "shin_r")


def bw(W, names):
    return sum(W[:, BI[n]] for n in names)


def dense_points(V, F, W, per_edge=4):
    """Points spread over the body's surface with their interpolated weights (the base is coarse)."""
    P, PW = [V], [W]
    for f in F:
        for k in range(1, len(f) - 1):
            a, b, c = f[0], f[k], f[k + 1]
            for i in range(per_edge + 1):
                for j in range(per_edge + 1 - i):
                    if (i, j) in ((0, 0), (per_edge, 0), (0, per_edge)):
                        continue
                    u, v = i / per_edge, j / per_edge
                    w0 = 1 - u - v
                    P.append((w0 * V[a] + u * V[b] + v * V[c])[None, :])
                    PW.append((w0 * W[a] + u * W[b] + v * W[c])[None, :])
    return np.concatenate(P), np.concatenate(PW)


def nearest_weights(X, P, PW, allowed=None, k=6):
    """Weights for points X from the k nearest body points, by inverse distance."""
    X = np.asarray(X, dtype=np.float64)
    out = np.zeros((len(X), NB))
    PWa = PW.copy()
    if allowed is not None:
        mask = np.zeros(NB)
        for n in allowed:
            mask[BI[n]] = 1.0
        PWa = PWa * mask
        ok = PWa.sum(axis=1) > 0.05
        P, PWa = P[ok], PWa[ok]
    for i, x in enumerate(X):
        d = np.linalg.norm(P - x, axis=1)
        idx = np.argpartition(d, k)[:k]
        w = 1.0 / (d[idx] + 0.01) ** 2
        out[i] = (w[:, None] * PWa[idx]).sum(axis=0)
    s = out.sum(axis=1)
    out[s > 0] /= s[s > 0][:, None]
    return out


def limit4(W):
    """At most four influences a vertex (glTF's one set of joints), renormalised."""
    W = W.copy()
    for i in range(len(W)):
        nz = np.argsort(-W[i])
        W[i, nz[4:]] = 0.0
        s = W[i].sum()
        if s > 0:
            W[i] /= s
    return W


# ----- the parts of the body that show ---------------------------------------------------------------


def arm_param(body, V, side):
    """Position of each vertex along the forearm, 0 at the elbow and 1 at the wrist."""
    e = np.array(body["joints"]["forearm" + side])
    w = np.array(body["joints"]["hand" + side])
    ax = w - e
    return ((V - e) @ ax) / (ax @ ax)


def shown_body(body, cut):
    """Faces of the base body that a garment leaves free, as Blender data processed per island:
    the head and neck smoothed once, hands and feet simplified. Returns (V, F, W, zone) where zone is
    'head', 'arm' or 'leg' per vertex."""
    V, F, W = body["V"], body["F"], body["W"]
    J = body["joints"]
    head_w = bw(W, ("head", "neck"))
    is_head = (head_w > 0.5) & (V[:, 2] > J["neck"].z - cut["collar_drop"])
    is_arm = np.zeros(len(V), bool)
    for side in ("_l", "_r"):
        t = arm_param(body, V, side)
        aw = bw(W, ("forearm" + side, "hand" + side))
        uw = bw(W, ("upper_arm" + side,))
        sh, el = np.array(J["upper_arm" + side]), np.array(J["forearm" + side])
        ax = el - sh
        su = ((V - sh) @ ax) / (ax @ ax)
        s_arm = np.where(aw >= uw, 1.0 + t, su)
        is_arm |= ((aw + uw) > 0.5) & (np.maximum(aw, uw) > 0.0) & (s_arm > cut["sleeve_s"] - cut["sleeve_overlap"]) & ((aw > 0.5) | (cut["sleeve_s"] < 1.0))
    leg_w = bw(W, ("shin_l", "shin_r", "foot_l", "foot_r", "toe_l", "toe_r"))
    is_leg = (leg_w > 0.5) & (V[:, 2] < cut["hem_z"] + 0.06)
    zones = {"head": is_head, "arm": is_arm, "leg": is_leg}
    out_V, out_F, out_W, out_zone = [], [], [], []
    for zone, mask in zones.items():
        faces = [f for f in F if all(mask[i] for i in f)]
        used = sorted({i for f in faces for i in f})
        remap = {o: n for n, o in enumerate(used)}
        me = bpy.data.meshes.new("part_" + zone)
        me.from_pydata([tuple(V[i]) for i in used], [], [[remap[i] for i in f] for f in faces])
        ob = bpy.data.objects.new("part_" + zone, me)
        bpy.context.scene.collection.objects.link(ob)
        groups = [ob.vertex_groups.new(name=b) for b in BONE_NAMES]
        simp = ob.vertex_groups.new(name="simplify")
        for n, o in enumerate(used):
            for j in range(NB):
                if W[o, j] > 1e-4:
                    groups[j].add([n], float(W[o, j]), "REPLACE")
            s = bw(W[o : o + 1], ("hand_l", "hand_r", "foot_l", "foot_r", "toe_l", "toe_r"))[0]
            if s > 0.3:
                simp.add([n], 1.0, "REPLACE")
        if zone == "head":
            m = ob.modifiers.new("smooth", "SUBSURF")
            m.levels = 1
            m.render_levels = 1
            m.boundary_smooth = "PRESERVE_CORNERS"
        else:
            m = ob.modifiers.new("simplify", "DECIMATE")
            m.decimate_type = "COLLAPSE"
            m.ratio = cut["limb_ratio"]
            m.vertex_group = "simplify"
            m.vertex_group_factor = 1.0
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me2 = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        base = len(out_V)
        for v in me2.vertices:
            out_V.append(tuple(v.co))
            w = np.zeros(NB)
            for g in v.groups:
                gname = ob.vertex_groups[g.group].name
                if gname in BI:
                    w[BI[gname]] = g.weight
            s = w.sum()
            out_W.append(w / s if s > 0 else w)
            out_zone.append(zone)
        for p in me2.polygons:
            out_F.append([base + i for i in p.vertices])
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        bpy.data.meshes.remove(me2)
    return np.array(out_V), out_F, np.array(out_W), out_zone


# ----- garments --------------------------------------------------------------------------------------


class Parts:
    """A Builder plus a weight row for every vertex, filled part by part."""

    def __init__(self):
        self.b = Builder()
        self.W = []
        self.uv = {}  # vertex -> (u, v) in the shared garment atlas (assets/textures/garment/)

    def mark(self):
        return len(self.b.verts)

    def set_weights(self, start, W):
        assert len(self.W) == start, (len(self.W), start)
        assert len(W) == len(self.b.verts) - start
        self.W.extend(list(W))

    def verts(self, start):
        return np.array([tuple(v) for v in self.b.verts[start:]])


# The shared garment atlas (painted by figures_build.paint_garment_atlas): where each part lies.
ATLAS = {"tunic": (0.0, 0.0, 1.0, 0.5), "sleeve": (0.0, 0.5, 1.0, 0.62), "sash": (0.0, 0.62, 1.0, 0.68),
         "spare": (0.0, 0.68, 0.5, 1.0), "band": (0.5, 0.68, 1.0, 1.0)}
# heights on the long garment's own scale (0 the hem, 1 the neck opening) of the sash and the armpit
TUNIC_V = {"sash": 0.56, "armpit": 0.8}


def atlas_uv(region, u, v):
    u0, v0, u1, v1 = ATLAS[region]
    return (u0 + (u1 - u0) * u, v0 + (v1 - v0) * max(0.0, min(1.0, v)))


def tunic_v(z, hem, waist, armpit, collar):
    if z <= waist:
        return TUNIC_V["sash"] * (z - hem) / max(1e-6, waist - hem)
    if z <= armpit:
        return TUNIC_V["sash"] + (TUNIC_V["armpit"] - TUNIC_V["sash"]) * (z - waist) / max(1e-6, armpit - waist)
    return TUNIC_V["armpit"] + (1.0 - TUNIC_V["armpit"]) * (z - armpit) / max(1e-6, collar - armpit)


def apply_uvs(p):
    """Faces whose corners all lie in the atlas get atlas UVs (wrapping round where a ring closes).
    Skin, hair and leather carry no texture anywhere (the map's figure material has none, and the
    preview and portrait renders texture only the garments), so their faces get one constant UV: the
    per-face box UVs they had split every vertex at every face edge for nothing, and with them gone
    the exporter shares a vertex wherever its normal and colour agree."""
    for n, (idx, mat, uvs, smooth, cols) in enumerate(p.b.faces):
        if mat != "garment":
            p.b.faces[n] = (idx, mat, tuple((0.0, 0.0) for _ in idx), smooth, cols)
            continue
        if not all(i in p.uv for i in idx):
            continue
        uv = [list(p.uv[i]) for i in idx]
        us = [q[0] for q in uv]
        if max(us) - min(us) > 0.5:
            for q in uv:
                if q[0] < 0.5:
                    q[0] += 1.0
        p.b.faces[n] = (idx, mat, tuple(tuple(q) for q in uv), smooth, cols)


def support(P, c, dirs):
    """Support function of points P (m,2) around centre c (2,) in directions dirs (n,2)."""
    if len(P) == 0:
        return None
    return ((P - c) @ dirs.T).max(axis=0)


def ring_dirs(n):
    a = np.array([2 * math.pi * k / n for k in range(n)])
    return np.stack([np.cos(a), np.sin(a)], axis=1), a


def grid_faces(p, rings, n, mat, closed=True, flip=False, outward=None):
    """Quads between consecutive rings. With `outward(point) -> direction`, the winding is chosen so
    that most faces face that way (flip then reverses it, for an inner lining)."""
    faces = []
    for j in range(len(rings) - 1):
        for k in range(n if closed else n - 1):
            k1 = (k + 1) % n
            faces.append([rings[j][k], rings[j][k1], rings[j + 1][k1], rings[j + 1][k]])
    rev = False
    if outward is not None:
        vote = 0.0
        for f in faces:
            pts = [Vector(p.b.verts[i]) for i in f]
            nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
            cen = sum(pts, Vector()) / 4
            vote += 1 if nrm.dot(Vector(outward(cen))) > 0 else -1
        rev = vote < 0
    if flip:
        rev = not rev
    for f in faces:
        p.b.face(list(reversed(f)) if rev else f, mat)


def cloth_col(name, seed):
    base = linear(name)
    dark = col_scale(base, 0.82)

    def col(pt):
        q = Vector(pt)
        # woven cloth: an uneven tone along the threads, darker in the folds
        t = 0.5 + 0.5 * fbm(Vector((q.x * 3.0, q.y * 3.0, q.z * 9.0)), 1.0, seed, 2)
        return col_mix(dark, base, 0.35 + 0.65 * t)

    return col


def tunic(p, body, P, PW, cfg, cut, sides=14):
    """The long garment: rings round the body from the hem up to a contoured neckline with smooth,
    anatomically sloped shoulders (no horizontal shelf). Gently cinched at the waist where the sash
    ties; below the hips it flares softly to the hem round both legs (never split between them)."""
    J = body["joints"]
    Wp = PW
    arm = bw(Wp, ARM_BONES)
    lower_arm = bw(Wp, ("forearm_l", "forearm_r", "hand_l", "hand_r"))
    headw = bw(Wp, ("head",))
    dirs, angles = ring_dirs(sides)
    male = cfg["sex"] == "male"
    hem = cut["hem_z"]
    hip = J["hips"].z - 0.035
    crotch = J["thigh_l"].z - 0.1
    waist_z = (J["hips"].z + J["spine"].z) / 2 + 0.02
    armpit = J["upper_arm_l"].z - 0.095
    collar = J["neck"].z - 0.012
    levels = []
    z = hem
    step = (crotch - hem) / max(2, round((crotch - hem) / 0.14))
    while z < crotch - 1e-6:
        levels.append(z)
        z += step
    arm_cut = 0.08 if cfg.get("sleeve_s", 0.66) < 1.0 else 0.25
    levels += [crotch, hip, waist_z, J["spine"].z + 0.03, armpit]
    rng = rng_for(cfg["name"] + "tunic")
    col = cloth_col(cfg["garment"], rng.random() * 10)
    trim_col = cloth_col(cfg["trim"], rng.random() * 10 + 4.0) if cfg.get("trim") else None
    hip_r = None
    rings, radii = [], []
    for z in levels:
        sel = (np.abs(P[:, 2] - z) < 0.045) & (lower_arm < 0.3) & (headw < 0.4) & (arm < arm_cut)
        pts = P[sel][:, :2]
        cy = float(np.median(pts[:, 1])) if len(pts) else 0.0
        c = np.array([0.0, cy])
        r = support(pts, c, dirs)
        if r is None:
            r = radii[-1].copy()
        ease = 0.016 if abs(z - waist_z) < 0.025 else (0.020 if z > hip else 0.026)
        r = r + ease
        # subtle natural waist cinch under the sash (breaks the cylinder silhouette)
        if abs(z - waist_z) < 0.025:
            r = r * (0.94 if male else 0.91)
        if abs(z - hip) < 1e-6:
            hip_r = r.copy()
        rings.append((z, c, r))
        radii.append(r)

    # Smooth anatomical shoulder slope up to a natural contoured neckline:
    # armpit -> chest_hi -> shoulder_mid -> collar (monotonically narrowing, no UFO shelf).
    za, ca, ra = rings[-1]
    neck_sel = (np.abs(P[:, 2] - (collar - 0.01)) < 0.03) & (bw(PW, ("neck",)) > 0.3) & (headw < 0.25)
    neck_pts = P[neck_sel][:, :2]
    cn = np.array([0.0, float(np.median(neck_pts[:, 1]))]) if len(neck_pts) else ca
    rn = support(neck_pts, cn, dirs)
    rn = (rn if rn is not None else np.full(sides, 0.058)) + (0.013 if male else 0.015)
    ex = float(max(rn[0], rn[sides // 2])) * 1.08
    ey = float((rn[sides // 4] + rn[3 * sides // 4]) / 2) * 1.04
    rn = np.array([1.0 / math.sqrt((dirs[k, 0] / ex) ** 2 + (dirs[k, 1] / ey) ** 2) for k in range(sides)])

    sleeveless = cfg.get("sleeve_s", 0.66) <= 0.05
    ua_x = abs(J["upper_arm_l"].x)
    k_scale = cfg["height"] / 1.72
    sh_w = ua_x + (-0.042 if sleeveless else 0.028 * k_scale * (1.0 + 0.4 * cfg.get("bulk", 0.0)))
    depth_a = float((ra[sides // 4] + ra[3 * sides // 4]) / 2)

    def oval(wx, wy, exp=2.0):
        return np.array([1.0 / ((abs(dirs[k, 0]) / wx) ** exp + (abs(dirs[k, 1]) / wy) ** exp) ** (1.0 / exp) for k in range(sides)])

    d_top = depth_a * (0.84 if sleeveless else 0.93)
    r_chest_hi = np.maximum(ra * (0.88 if sleeveless else 0.96), oval(sh_w, d_top, 2.1))
    r_sh_slope = oval(0.68 * sh_w + 0.32 * ex, 0.58 * d_top + 0.42 * ey, 2.0)
    z_chest_hi = J["upper_arm_l"].z - 0.020
    z_sh_slope = J["upper_arm_l"].z + 0.044
    c_mid = 0.55 * ca + 0.45 * cn
    for z, c, r in ((z_chest_hi, 0.8 * ca + 0.2 * cn, r_chest_hi), (z_sh_slope, c_mid, r_sh_slope), (collar, cn, rn)):
        levels.append(z)
        rings.append((z, c, r))
        radii.append(r)

    # Below the hips: hang softly from the hips and flare toward the hem, enclosing both legs.
    hip_i = levels.index(hip)
    hip_c = rings[hip_i][1]
    out = []
    for li, (z, c, r) in enumerate(rings):
        if li < hip_i:
            r = support(P[(np.abs(P[:, 2] - z) < 0.045) & (lower_arm < 0.3)][:, :2], hip_c, dirs)
            r = (r if r is not None else hip_r) + 0.028
            c = hip_c
            t = (hip - z) / max(1e-6, hip - hem)
            flare_amt = 0.16 if not male else 0.12
            flare = hip_r * (1.0 + flare_amt * t) + 0.018 * t
            r = np.maximum(r + 0.01, flare)
            # Soft natural vertical drapery folds deepening toward the hem.
            fold = 0.022 * t * np.array([
                0.55 * math.cos(5 * a + len(cfg["name"]))
                + 0.45 * math.cos(7 * a - 1.2)
                + 0.45 * n3(Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, 0.0)), 1.4, 3.0 + len(cfg["name"]))
                for a in angles
            ])
            r = r + fold
        out.append((z, c, r))

    # Smooth profile transitions along the torso/skirt without flattening the waist or shoulder slope.
    sm = []
    for li in range(len(out)):
        z, c, r = out[li]
        if 0 < li < len(out) - 3 and li not in (hip_i, hip_i + 1):
            r = 0.22 * out[li - 1][2] + 0.56 * r + 0.22 * out[li + 1][2]
        sm.append((z, c, r))

    start = p.mark()
    vrings = []
    hem_seed = 2.0 + len(cfg["name"])
    n_sm = len(sm)
    for li, (z, c, r) in enumerate(sm):
        ring = []
        for k in range(sides):
            x = c[0] + dirs[k, 0] * r[k]
            y = c[1] + dirs[k, 1] * r[k]
            zz = z
            front_amt = max(0.0, -dirs[k, 1])
            side_amt = abs(dirs[k, 0])
            if li == n_sm - 1:
                # Contoured neckline: gentle V-scoop in front, slightly lower at the nape.
                dip = 0.036 if not male else 0.030
                zz -= dip * (front_amt ** 1.4) + 0.008 * max(0.0, dirs[k, 1])
            elif li == n_sm - 2:
                # Natural trapezius shoulder slope: drops gracefully toward the outer shoulders.
                zz -= 0.024 * (side_amt ** 1.6) + 0.012 * (front_amt ** 2)
            elif li == n_sm - 3:
                zz -= 0.012 * (side_amt ** 2)
            if li == 0:
                zz += 0.016 * n3(Vector((dirs[k, 0] * 2, dirs[k, 1] * 2, 0)), 1.0, hem_seed)
            pt = (x, y, zz)
            cc = col(pt)
            # Subtle woven hem border band & collar border trim (plain tonal woven edge, no pattern).
            if trim_col is not None and (li == 0 or li == n_sm - 1):
                cc = col_mix(cc, trim_col(pt), 0.55 if li == 0 else 0.45)
            dust = max(0.0, 1.0 - (zz - hem) / 0.16)
            if dust > 0:
                cc = col_mix(cc, col_mix(cc, linear("earth"), 0.45), dust)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", k / sides, tunic_v(zz, hem, waist_z, armpit, collar))
            ring.append(vid)
        vrings.append(ring)
    axis_out = lambda q: (q.x, q.y - float(sm[0][1][1]), 0.0)
    grid_faces(p, vrings, sides, "garment", outward=axis_out)
    # Turned-in hem band (darker inside)
    z0, c0, r0 = sm[0]
    inner = []
    for k in range(sides):
        pt = (c0[0] + dirs[k, 0] * (r0[k] - 0.012), c0[1] + dirs[k, 1] * (r0[k] - 0.012), p.b.verts[vrings[0][k]].z + 0.045)
        inner.append(p.b.v(pt, col_scale(linear(cfg["garment"]), 0.45)))
    grid_faces(p, [inner, vrings[0]], sides, "garment", outward=lambda q: (0, 0, -1))
    # Contoured collar turned neatly inward to meet the neck cleanly (no gaping gap behind neck).
    zc, cc_n, rc = sm[-1]
    lining = []
    for k in range(sides):
        pt = (cc_n[0] + dirs[k, 0] * (rc[k] - 0.018), cc_n[1] + dirs[k, 1] * (rc[k] - 0.018), p.b.verts[vrings[-1][k]].z - 0.025)
        lining.append(p.b.v(pt, col_scale(linear(cfg["garment"]), 0.58)))
    grid_faces(p, [vrings[-1], lining], sides, "garment", outward=lambda q: (0, 0, 1))
    X = p.verts(start)
    Wt = garment_weights(X, body, P, PW, hip, crotch, hem, armpit)
    p.set_weights(start, Wt)
    # what is laid over the tunic moves with it, so it can never sink into it when the figure moves
    p.tunic_w = (X, np.array(Wt))
    if cfg.get("vest"):
        vest(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides)
    if cfg.get("shawl"):
        shawl(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides)
    if cfg.get("overwrap"):
        overwrap(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides)
    return sm, levels, hip, armpit


def _tunic_point(sm, z, ang, ease=0.0):
    """Interpolated point on the tunic surface at height `z` and ring angle `ang` (0=+x, -pi/2=front)."""
    c, r = ring_at(sm, z)
    n = len(r)
    th = ang % (2 * math.pi)
    fk = th / (2 * math.pi) * n
    k0 = int(fk) % n
    k1 = (k0 + 1) % n
    t = fk - int(fk)
    rr = float(r[k0] * (1.0 - t) + r[k1] * t) + ease
    return c[0] + math.cos(th) * rr, c[1] + math.sin(th) * rr


def _tunic_surface(sm, z, ang, ease, male):
    """A point at nominal height `z` and ring angle `ang`, `ease` outside the tunic as the tunic is
    actually built: its top three rings are lowered toward the shoulders and the neckline's scoop,
    and its faces run straight between the rings, so a layer laid on with this never cuts into it."""
    n = len(sm)
    fa, sa, ba = max(0.0, -math.sin(ang)), abs(math.cos(ang)), max(0.0, math.sin(ang))

    def dz(li):
        if li == n - 1:
            return -((0.030 if male else 0.036) * fa ** 1.4 + 0.008 * ba)
        if li == n - 2:
            return -(0.024 * sa ** 1.6 + 0.012 * fa ** 2)
        if li == n - 3:
            return -0.012 * sa ** 2
        return 0.0

    li, f = 0, 0.0
    for k in range(n - 1):
        if sm[k][0] <= z <= sm[k + 1][0]:
            li, f = k, (z - sm[k][0]) / max(1e-6, sm[k + 1][0] - sm[k][0])
            break
    else:
        li, f = (n - 2, 1.0) if z > sm[-1][0] else (0, 0.0)
    x, y = _tunic_point(sm, z, ang, ease)
    return x, y, z + dz(li) * (1.0 - f) + dz(li + 1) * f


def vest(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A sleeveless over-tunic closed as a wrap: its two fronts meet in a V at the neck, and below the
    V one front lies over the other, its edge running down on a slant toward the left side, so no
    upright strip of the tunic shows between two fronts. Under the sash the edge stops, and the skirt
    below begins its own edge further round, so no line runs on across the sash (CONTRIBUTING
    section 3). Armholes leave the shoulder joints free; over the shoulders' tops the cloth runs on
    as a strap beside the neck. It lies on the tunic as the tunic is built, so the tunic never pokes
    through it. Belted, it ends a hand's breadth below the sash; unbelted it hangs to below the knee."""
    J = body["joints"]
    male = cfg["sex"] == "male"
    belted = cfg.get("vest_belted", True)
    knee = J["shin_l"].z
    hem = max(cut["hem_z"] + 0.08, (waist_z - 0.16) if belted else (knee - 0.10))
    col = cloth_col(cfg["vest"], 17.0)
    edge_col = col_scale(linear(cfg["vest"]), 0.7)
    tz = [s_[0] for s_ in sm]
    z_ch, z_sl, z_col = tz[-3], tz[-2], tz[-1]
    z_top = z_sl + 0.6 * (z_col - z_sl)
    z_v = armpit - 0.01
    zs = [hem, (hem + waist_z) * 0.5, waist_z - 0.018, waist_z + 0.018, J["spine"].z + 0.03, z_v, armpit, z_ch, z_sl, z_top]
    n_cols = 19
    v_top = math.radians(17.0)
    x_waist, x_skirt, x_hem = math.radians(42.0), math.radians(78.0), math.radians(96.0)
    # the angle of every vertex first, so the armholes can be cut cleanly
    spans = []
    for z in zs:
        if z >= z_v:
            v = v_top * smoothstep(z_v, z_top, z)
            spans.append((-math.pi / 2 + v, 3 * math.pi / 2 - v))
        elif z > waist_z:
            spans.append((-math.pi / 2, 3 * math.pi / 2 + max(math.radians(4.0), x_waist * smoothstep(z_v, waist_z + 0.018, z))))
        else:
            spans.append((-math.pi / 2, 3 * math.pi / 2 + x_skirt + (x_hem - x_skirt) * smoothstep(waist_z - 0.018, hem, z)))
    ang = [[a_s + (a_e - a_s) * ci / (n_cols - 1) for ci in range(n_cols)] for a_s, a_e in spans]
    # armholes: between the armpit and the shoulder's top, within 34 degrees of either side; the
    # vertices on a hole's edge are moved onto the edge's angle, so the hole is cut straight and its
    # rim shows no teeth
    hole_w = math.radians(30.0)
    in_hole = lambda a: abs(math.cos(a)) > math.cos(hole_w)
    skip = set()
    for ri in range(len(zs) - 1):
        if zs[ri] >= armpit - 1e-6 and zs[ri + 1] <= z_sl + 1e-6:
            for ci in range(n_cols - 1):
                if in_hole(0.25 * (ang[ri][ci] + ang[ri][ci + 1] + ang[ri + 1][ci] + ang[ri + 1][ci + 1])):
                    skip.add((ri, ci))
    for ri in range(len(zs)):
        for ci in range(1, n_cols - 1):
            rows_ = [r for r in (ri - 1, ri) if 0 <= r < len(zs) - 1]
            left = [(r, ci - 1) in skip for r in rows_]
            right = [(r, ci) in skip for r in rows_]
            if any(l != r_ for l, r_ in zip(left, right)):
                a = ang[ri][ci]
                k = round(a / math.pi)
                c0 = k * math.pi
                ang[ri][ci] = c0 + (hole_w if a >= c0 else -hole_w)
    start = p.mark()
    rings = []
    for ri, z in enumerate(zs):
        base = 0.006 if abs(z - waist_z) < 0.03 else (0.014 if z < waist_z else 0.009)
        ring = []
        for ci in range(n_cols):
            u = ci / (n_cols - 1)
            a = ang[ri][ci]
            # the front that ends the sweep lies over the one that begins it
            x, y, zz = _tunic_surface(sm, z, a, base + 0.006 * u, male)
            if ri == 0:
                zz += 0.010 * n3(Vector((math.cos(a) * 2, math.sin(a) * 2, 1.0)), 1.0, 9.0)
            pt = (x, y, zz)
            cc = col(pt)
            if (ci == n_cols - 1 and z > waist_z) or ri == 0 or (ci == 0 and z >= z_v) or ri == len(zs) - 1:
                cc = col_mix(cc, edge_col, 0.6)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", (a % (2 * math.pi)) / (2 * math.pi), tunic_v(zz, cut["hem_z"], waist_z, armpit, collar))
            ring.append(vid)
        rings.append(ring)
    axis_y = float(sm[0][1][1])
    fstart = len(p.b.faces)
    for ri in range(len(zs) - 1):
        for ci in range(n_cols - 1):
            if (ri, ci) not in skip:
                p.b.face([rings[ri][ci], rings[ri][ci + 1], rings[ri + 1][ci + 1], rings[ri + 1][ci]], "garment")
    for n in range(fstart, len(p.b.faces)):
        idx, mat, uvs, smooth, cols = p.b.faces[n]
        q = [p.b.verts[i] for i in idx]
        nrm = (q[1] - q[0]).cross(q[3] - q[0])
        cen = sum(q, Vector()) / 4
        if nrm.dot(Vector((cen.x, cen.y - axis_y, 0.0))) < 0:
            p.b.faces[n] = (tuple(reversed(idx)), mat, tuple(reversed(uvs)), smooth, None if cols is None else tuple(reversed(cols)))
    X = p.verts(start)
    p.set_weights(start, _follow_weights(p.tunic_w, X))


def _follow_weights(src, X, k=4):
    """Weights for a layer over the tunic: those of the nearest points of the tunic, blended by
    distance, so the layer and the tunic under it move as one."""
    SX, SW = src
    out = np.zeros((len(X), SW.shape[1]))
    for i, x in enumerate(X):
        d = np.linalg.norm(SX - x, axis=1)
        idx = np.argpartition(d, k)[:k]
        w = 1.0 / (d[idx] + 0.01) ** 2
        out[i] = (SW[idx] * w[:, None]).sum(axis=0) / w.sum()
    return limit4(out)


def shawl(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A plain woven cloth shawl draped diagonally over one shoulder, across the chest and the back
    down to the opposite hip, where both ends are tucked under the waist sash. Front and back it keeps
    its full width, laid across its own run; it climbs at an even slant of about 45 to 50 degrees
    from the sash and rounds over the shoulder. Near each end it turns to lie along the sash and goes
    under it at that slant, so the end is never an upright strip over the sash (CONTRIBUTING section
    3); that holds for either shoulder, as the two are mirror images."""
    J = body["joints"]
    sgn = 1.0 if cfg.get("shawl_side", "l") == "l" else -1.0  # +1: left shoulder (+x) -> right hip (-x)
    col = cloth_col(cfg["shawl"], 23.0)
    edge_col = col_scale(linear(cfg["shawl"]), 0.80)
    z_sh = J["upper_arm_l"].z + 0.036
    # the ends lie inside the sash's height (it is a little wider than the cloth's ends)
    z_end = waist_z + 0.008
    z_bot = z_end - 0.03
    R = 0.16  # about the torso's radius: turns an angle round it into metres along its surface
    n_along = 13
    n_across = 4
    k_rise = 1.0 / (1.0 - 0.3 / 2.0)

    def rise(u):
        """0 at the sash, 1 on the shoulder: an even slant, rounding off over the shoulder's top."""
        if u <= 0.7:
            return k_rise * u
        return k_rise * (u - (u - 0.7) ** 2 / (2 * 0.3))

    def centre(t):
        # angle round the torso: 0 = +x (left), -90 = front, +90 = back. Left shoulder: from the right
        # front hip (-128) over the left shoulder (0) to the right back hip (+128); the right mirrors it
        ang = math.radians(-128.0 + 256.0 * t) if sgn > 0 else math.radians(-52.0 - 256.0 * t)
        return ang, z_end + (z_sh - z_end) * rise(1.0 - abs(1.0 - 2.0 * t))

    start = p.mark()
    grid = []
    for i in range(n_along):
        t = i / (n_along - 1)
        ang_c, z_c = centre(t)
        a0, z0 = centre(max(0.0, t - 0.01))
        a1, z1 = centre(min(1.0, t + 0.01))
        tx, tz = (a1 - a0) * R, z1 - z0
        tl = math.hypot(tx, tz)
        nx, nz = -tz / tl, tx / tl
        if nz < 0:
            nx, nz = -nx, -nz
        # 1 at either end, 0 from a seventh of the way along: there the cloth turns to lie along the sash
        end = 1.0 - smoothstep(0.0, 0.16, min(t, 1.0 - t))
        sh_top_f = max(0.0, 1.0 - abs(t - 0.5) / 0.18)
        hw = 0.068 + 0.024 * math.sin(math.pi * (t * 2.0 % 1.0))
        row = []
        for j in range(n_across):
            v = -1.0 + 2.0 * j / (n_across - 1)  # -1..+1 across the cloth strip
            # across the strip: square to its run; over the shoulder's top mostly up the shoulder's
            # slope; at the ends along the sash
            dz = v * hw * nz * (1.0 - 0.8 * sh_top_f) * (1.0 - end)
            dang = v * hw * (nx if end < 1.0 else math.copysign(1.0, nx)) / R * (1.0 - 0.3 * end)
            z_pt = max(z_bot, min(collar - 0.005, z_c + dz))
            ang_pt = ang_c + dang
            # fold clearance on chest and back, snugger over the shoulder top (no air gap) and at the
            # ends, which go under the sash
            fold_bulge = (0.022 - 0.008 * sh_top_f) + (0.008 - 0.003 * sh_top_f) * (1.0 - v * v) + 0.003 * math.cos(v * math.pi * 1.5)
            fold_bulge *= 1.0 - 0.6 * end
            x, y = _tunic_point(sm, z_pt, ang_pt, ease=fold_bulge)
            zz = z_pt + 0.006 * (sh_top_f ** 1.4) * (1.0 - 0.30 * v * v)
            pt = (x, y, zz)
            cc = col(pt)
            if j in (0, n_across - 1):
                cc = col_mix(cc, edge_col, 0.35)
            vid = p.b.v(pt, cc)
            # the tunic's woven-linen region of the atlas (soft drape, no sash stripes)
            p.uv[vid] = atlas_uv("tunic", (0.15 + 0.7 * t) % 1.0, 0.25 + 0.35 * (0.5 + 0.5 * v))
            row.append(vid)
        grid.append(row)
    grid_faces(p, grid, n_across, "garment", closed=False, outward=lambda q: (q.x, q.y - float(sm[0][1][1]), 0.4))
    X = p.verts(start)
    p.set_weights(start, garment_weights(X, body, P, PW, hip, J["thigh_l"].z - 0.1, z_bot, armpit))


def overwrap(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A woven wrap round the hips over a woman's dress, falling to mid-calf. It is wrapped once
    round and a little more: its outer end lies over its beginning, and that edge runs down on a
    slant across the front, so no upright strip of the dress shows under the sash (CONTRIBUTING
    section 3)."""
    J = body["joints"]
    col = cloth_col(cfg["overwrap"], 29.0)
    edge_col = col_scale(linear(cfg["overwrap"]), 0.78)
    z_top = waist_z + 0.01
    z_bot = cut["hem_z"] + 0.18
    zs = [z_bot, z_bot + (z_top - z_bot) * 0.33, z_bot + (z_top - z_bot) * 0.67, z_top]
    n_cols = 17
    start = p.mark()
    rings = []
    for ri, z in enumerate(zs):
        t = (z_top - z) / max(1e-6, z_top - z_bot)  # 0 at waist, 1 at hem
        # it begins on the right front (hidden) and ends over it, the end's edge slanting from the
        # left of the front at the waist to the right of it at the hem
        a_start = math.radians(-115.0)
        a_end = math.radians(270.0 + 70.0 - 85.0 * t)
        ring = []
        for ci in range(n_cols):
            u = ci / (n_cols - 1)
            ang = a_start + (a_end - a_start) * u
            ease = 0.023 + 0.010 * t + 0.005 * math.cos(5 * ang) * t + 0.006 * u
            x, y = _tunic_point(sm, z, ang, ease=ease)
            zz = z + (0.015 * math.sin(ang * 2.0) if ri == 0 else 0.0)
            pt = (x, y, zz)
            cc = col(pt)
            if ri == 0 or ci == n_cols - 1:
                cc = col_mix(cc, edge_col, 0.4)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", (ang % (2 * math.pi)) / (2 * math.pi), 0.05 + 0.45 * (1.0 - t))
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, n_cols, "garment", closed=False, outward=lambda q: (q.x, q.y - float(sm[0][1][1]), 0.0))
    X = p.verts(start)
    p.set_weights(start, _follow_weights(p.tunic_w, X))


def garment_weights(X, body, P, PW, hip, crotch, hem, armpit):
    """Weights for a long garment. Above the hips: from the torso nearby. Below: mostly the hips, with
    the thighs and shins pulling a little at the front, so the skirt follows a step and lifts when the
    figure sits, but never splits between the legs."""
    J = body["joints"]
    torso = ("hips", "spine", "chest", "neck", "shoulder_l", "shoulder_r", "upper_arm_l", "upper_arm_r")
    W = nearest_weights(X, P, PW, allowed=torso)
    for i, x in enumerate(X):
        z = x[2]
        if z >= armpit:
            continue
        # no arm below the armpit
        for n in ("upper_arm_l", "upper_arm_r"):
            W[i, BI[n]] = 0.0
        s = W[i].sum()
        W[i] = W[i] / s if s > 0 else W[i]
        if z >= hip:
            continue
        t = min(1.0, (hip - z) / max(0.05, hip - hem))
        front = max(0.0, min(1.0, (J["hips"].y - x[1]) / 0.25))  # 0 behind the hips, 1 in front
        side = max(-1.0, min(1.0, x[0] / 0.16))
        # the back of the skirt stays with the hips (it must not swing up when the thighs lift)
        legs = 0.8 * front ** 1.5 * min(1.0, 0.4 + 1.2 * t)
        knee = max(0.0, (J["shin_l"].z + 0.05 - z) / 0.3) * 0.35 * front
        wl, wr = 0.5 * (1 + side), 0.5 * (1 - side)
        row = np.zeros(NB)
        row[BI["hips"]] = 1.0 - legs
        row[BI["thigh_l"]] = legs * (1 - knee) * wl
        row[BI["thigh_r"]] = legs * (1 - knee) * wr
        row[BI["shin_l"]] = legs * knee * wl
        row[BI["shin_r"]] = legs * knee * wr
        blend = min(1.0, (hip - z) / 0.12)
        W[i] = (1 - blend) * W[i] + blend * row
    return W


def apron(p, body, P, PW, cfg, sm, waist, cut, hip, armpit):
    """A smith's leather apron: closely contoured over the front from the chest through the belted
    waist down to below the knee (no hovering flat board, no strap crossing it)."""
    J = body["joints"]
    col = cloth_col(cfg.get("apron_col", "leather"), 13.0)
    edge_col = col_scale(linear(cfg.get("apron_col", "leather")), 0.72)
    z_top, z_bot = armpit - 0.02, cut["hem_z"] - 0.04
    rows = [z_bot, (z_bot + waist) * 0.5, waist, (waist + z_top) * 0.5, z_top]
    cols_n = 7
    start = p.mark()
    grid = []
    for ri, z in enumerate(rows):
        # Narrower bib over the chest, hugging cleanly at the waist, wider apron panel over the legs.
        half_ang = math.radians(32 if z > waist + 0.04 else (42 if z >= waist - 0.04 else 48))
        ease = 0.021 if abs(z - waist) < 0.04 else 0.025
        row = []
        for k in range(cols_n):
            u = -1.0 + 2.0 * k / (cols_n - 1)
            ang = -math.pi / 2 + u * half_ang
            x, y = _tunic_point(sm, z, ang, ease=ease)
            zz = z - (0.018 * (u * u) if ri == len(rows) - 1 else 0.0)  # softly rounded bib top
            pt = (x, y, zz)
            cc = col(pt)
            if k in (0, cols_n - 1) or ri in (0, len(rows) - 1):
                cc = col_mix(cc, edge_col, 0.45)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", 0.75 + 0.05 * u, tunic_v(zz, cut["hem_z"], waist, armpit, J["neck"].z - 0.01))
            row.append(vid)
        grid.append(row)
    grid_faces(p, grid, cols_n, "garment", closed=False, outward=lambda q: (0, -1, 0))
    X = p.verts(start)
    p.set_weights(start, garment_weights(X, body, P, PW, hip, J["thigh_l"].z - 0.1, cut["hem_z"], armpit))


def ring_at(sm, z):
    """Interpolated tunic ring (c, r) at height z."""
    if z <= sm[0][0]:
        return sm[0][1], sm[0][2]
    for li in range(len(sm) - 1):
        z0, c0, r0 = sm[li]
        z1, c1, r1 = sm[li + 1]
        if z0 <= z <= z1:
            t = (z - z0) / max(1e-6, z1 - z0)
            return c0 + (c1 - c0) * t, r0 + (r1 - r0) * t
    return sm[-1][1], sm[-1][2]


def sash(p, body, P, PW, cfg, sm, z_mid, height, sides=14):
    dirs, _a = ring_dirs(sides)
    col = cloth_col(cfg["sash"], 7.0)
    dark_edge = col_scale(linear(cfg["sash"]), 0.78)
    # extra clearance where it wraps over a belted vest, the shawl's ends tucked under it, an overwrap or an apron
    layer_bump = 0.025 if (cfg.get("vest") and cfg.get("vest_belted", True)) or cfg.get("shawl") or cfg.get("overwrap") or cfg.get("apron") else 0.005
    start = p.mark()
    rings = []
    for ri, (dz, extra) in enumerate((
        (-height / 2, 0.005 + layer_bump),
        (-height * 0.22, 0.017 + layer_bump),
        (height * 0.22, 0.017 + layer_bump),
        (height / 2, 0.005 + layer_bump),
    )):
        c, r = ring_at(sm, z_mid + dz)
        c2, r2 = ring_at(sm, z_mid)
        rr = np.maximum(r, r2) + extra
        ring = []
        for k in range(sides):
            ang = 2 * math.pi * k / sides
            # Gentle wrapped cloth fold wave along the sash
            wave = 0.003 * math.sin(ang * 3 + ri * 1.4)
            pt = (c2[0] + dirs[k, 0] * (rr[k] + wave), c2[1] + dirs[k, 1] * (rr[k] + wave), z_mid + dz)
            cc = col(pt)
            if ri in (0, 3):
                cc = col_mix(cc, dark_edge, 0.45)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("sash", k / sides, (dz + height / 2) / height)
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, sides, "garment", outward=lambda q: (q.x, q.y - float(c2[1]), 0.0))
    # Soft knotted cloth fold + short slanted draped end at the left hip (never straight down from middle)
    ang = math.radians(-28)
    d = np.array([math.cos(ang), math.sin(ang)])
    c, r = ring_at(sm, z_mid)
    x_k, y_k = _tunic_point(sm, z_mid, ang, ease=0.018 + layer_bump)
    root = np.array([x_k, y_k, z_mid - height / 2 + 0.012])
    side_v = np.array([-d[1], d[0], 0.0])
    fall = np.array([0.48, -0.18, -1.0])
    fall = fall / np.linalg.norm(fall)
    p.b.blob(tuple(root + np.array([0.0, 0.0, height * 0.42])), (0.032, 0.020, 0.028), "garment", lambda w_, d_, r_: col(w_), subdiv=1, amp=0.14, seed=3.0)
    w = 0.032
    tail_rows = []
    for s_t, wf, out_b in ((0.0, 0.85, 0.004), (0.08, 1.0, 0.012), (0.17, 0.78, 0.008)):
        r_ids = []
        for u in (-w * wf, w * wf):
            q = root + side_v * u + fall * s_t + np.array([d[0], d[1], 0.0]) * out_b
            r_ids.append(p.b.v(tuple(q), col(q)))
        tail_rows.append(r_ids)
    for ri in range(len(tail_rows) - 1):
        p.b.face([tail_rows[ri][0], tail_rows[ri][1], tail_rows[ri + 1][1], tail_rows[ri + 1][0]], "garment")
    X = p.verts(start)
    p.set_weights(start, nearest_weights(X, P, PW, allowed=("hips", "spine")))


def sleeve(p, body, P, PW, cfg, side, end_t, sides=8):
    """A natural tapered sleeve flowing smoothly out of the sloped shoulder (no bulbous puffing),
    ending mid-upper-arm or near the elbow with a clean turned cuff."""
    J = body["joints"]
    sh = Vector(J["upper_arm" + side])
    el = Vector(J["forearm" + side])
    wr = Vector(J["hand" + side])
    inward = Vector((-sh.x, 0, 0)).normalized()
    k_scale = cfg["height"] / 1.72
    if end_t >= 0:
        pts = [sh + inward * 0.03 + Vector((0, 0, 0.008)), sh + Vector((0, 0, -0.005)), sh.lerp(el, 0.48), el]
        pts.append(el.lerp(wr, end_t) if end_t > 0 else el + (el - sh).normalized() * 0.04)
    else:
        # Smooth short sleeve from inside the sloped shoulder down past the deltoid / mid-bicep
        s_end = max(0.38, 1.0 + end_t)
        pts = [
            sh + inward * (0.02 if cfg.get("vest") else 0.045) + Vector((0, 0, -0.012)),
            sh + inward * 0.008 + Vector((0, 0, -0.014)),
            sh.lerp(el, s_end * 0.55),
            sh.lerp(el, s_end),
        ]
    col = cloth_col(cfg["garment"], 3.0)
    trim_col = cloth_col(cfg["trim"], 7.0) if cfg.get("trim") else None
    armw = bw(PW, ("upper_arm" + side, "forearm" + side))
    sel = armw > 0.5
    AP = P[sel]
    start = p.mark()
    rings = []
    n_pts = len(pts)
    # Measure arm thickness cleanly at mid-upper-arm
    c_mid = np.array(sh.lerp(el, 0.52))
    d_arm = np.array((el - sh).normalized())
    UP = P[bw(PW, ("upper_arm" + side,)) > 0.8]
    near_u = UP[np.abs((UP - c_mid) @ d_arm) < 0.05]
    if len(near_u):
        perp_u = (near_u - c_mid) - np.outer((near_u - c_mid) @ d_arm, d_arm)
        r_arm = float(np.median(np.linalg.norm(perp_u, axis=1)))
    else:
        r_arm = 0.045 * k_scale
    r_base = min(max(r_arm + 0.017, 0.056 * k_scale), 0.078 * k_scale * (1.0 + 0.5 * cfg.get("bulk", 0.0)))

    for i, c in enumerate(pts):
        d = (pts[min(max(i, 1) + 1, n_pts - 1)] - pts[max(i, 1) - 1 if i > 1 else 1]).normalized()
        u = d.cross(Vector((0, 1, 0))).normalized()
        v = d.cross(u).normalized()
        if end_t < 0:
            # Smooth gentle taper out of shoulder with subtle loose drape at the hem
            # under a vest the sleeve's root is kept small, so it stays under the vest's armhole
            # instead of pushing out through its front
            factors = (0.55, 0.92, 1.02, 1.04) if cfg.get("vest") else (0.86, 0.98, 1.02, 1.04)
            r = r_base * factors[min(i, len(factors) - 1)]
        else:
            rel = AP - np.array(c)
            along = rel @ np.array(d)
            near = AP[np.abs(along) < 0.05]
            r_loc = float(np.median(np.linalg.norm((near - np.array(c)) - np.outer((near - np.array(c)) @ np.array(d), np.array(d)), axis=1))) + 0.018 if len(near) else r_base
            r = [r_base * (0.64 if cfg.get("vest") else 0.90), r_base * 1.0][i] if i < 2 else min(r_base * 1.05, r_loc)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            pt = c + (u * math.cos(a) + v * math.sin(a)) * r
            cc = col(pt)
            if trim_col is not None and i == n_pts - 1:
                cc = col_mix(cc, trim_col(pt), 0.4)
            vid = p.b.v(tuple(pt), cc)
            p.uv[vid] = atlas_uv("sleeve", k / sides, i / max(1, n_pts - 1))
            ring.append(vid)
        rings.append(ring)

    def away(q, pts=pts):
        best = min(range(len(pts) - 1), key=lambda i: (q - pts[i].lerp(pts[i + 1], 0.5)).length)
        a, b2 = pts[best], pts[best + 1]
        d = (b2 - a).normalized()
        foot = a + d * (q - a).dot(d)
        return tuple(q - foot)

    grid_faces(p, rings, sides, "garment", outward=away)
    # Turned-in cuff lip, darker inside
    c = pts[-1]
    d = (pts[-1] - pts[-2]).normalized()
    inner = []
    for k in range(sides):
        q = Vector(p.b.verts[rings[-1][k]])
        pt = c + (q - c) * 0.80 - d * 0.025
        inner.append(p.b.v(tuple(pt), col_scale(linear(cfg["garment"]), 0.45)))
    grid_faces(p, [rings[-1], inner], sides, "garment", outward=lambda q, d=d: tuple(d))
    X = p.verts(start)
    allowed = ("chest", "shoulder" + side, "upper_arm" + side, "forearm" + side)
    p.set_weights(start, nearest_weights(X, P, PW, allowed=allowed))


# ----- hair, beards, headbands, sandals --------------------------------------------------------------


def vertex_normals(V, F):
    N = np.zeros_like(V)
    for f in F:
        pts = V[f]
        n = np.zeros(3)
        for k in range(1, len(f) - 1):
            n += np.cross(pts[k] - pts[0], pts[k + 1] - pts[0])
        for i in f:
            N[i] += n
    ln = np.linalg.norm(N, axis=1)
    N[ln > 0] /= ln[ln > 0][:, None]
    return N


def head_frame(SV, zone, body):
    """Centre and radii of the head (an ellipsoid round the skull)."""
    J = body["joints"]
    idx = [i for i, z in enumerate(zone) if z == "head" and SV[i, 2] > J["head"].z - 0.01]
    H = SV[idx]
    top = H[:, 2].max()
    zc = (J["head"].z + top) / 2 + 0.01
    upper = H[H[:, 2] > zc - 0.02]
    c = np.array([0.0, float((upper[:, 1].max() + upper[:, 1].min()) / 2), zc])
    rx = float(np.abs(upper[:, 0]).max())
    ry = float((upper[:, 1].max() - upper[:, 1].min()) / 2)
    rz = float(top - zc)
    return c, (rx, ry, rz)


def shell(p, SV, SF, SN, sel_v, offset, colour, mat, weights, close_edge=0.004, lining=None, displace=None, taper=False, uvf=None):
    """A layer over the head's own faces (hair, a beard): the faces whose corners are
    all selected, pushed out along the normals by `offset` (a number or a function of the vertex
    index), with the open edge closed back to the head so no gap shows."""
    faces = [f for f in SF if all(sel_v[i] for i in f)]
    used = sorted({i for f in faces for i in f})
    start = p.mark()
    outer, base = {}, {}
    edge_count = {}
    for f in faces:
        for k in range(len(f)):
            key = tuple(sorted((f[k], f[(k + 1) % len(f)])))
            edge_count[key] = edge_count.get(key, 0) + 1
    rim = {i for key, n in edge_count.items() if n == 1 for i in key}
    for i in used:
        off = offset(i) if callable(offset) else offset
        if taper and i in rim:
            # the layer thins out to the skin at its edge: no rim, no shelf
            off = min(off, 0.0015)
        q = SV[i] + SN[i] * off
        if displace is not None and not (taper and i in rim):
            q = q + displace(i)
        outer[i] = p.b.v(tuple(q), colour(q) if callable(colour) else colour)
        if uvf is not None:
            p.uv[outer[i]] = uvf(i)
    for f in faces:
        p.b.face([outer[i] for i in f], mat)
    # boundary edges: used by one selected face only
    count = {}
    for f in faces:
        for k in range(len(f)):
            e = (f[k], f[(k + 1) % len(f)])
            key = tuple(sorted(e))
            count.setdefault(key, []).append(e)
    for key, es in count.items():
        if len(es) != 1 or taper:
            continue
        a, b = es[0]
        for i in (a, b):
            if i not in base:
                q = SV[i] + SN[i] * close_edge
                c = colour(q) if callable(colour) else colour
                base[i] = p.b.v(tuple(q), col_scale(c, 0.8))
                if uvf is not None:
                    p.uv[base[i]] = uvf(i)
        # the face continues the selected face's winding: outer b -> outer a -> base a -> base b
        p.b.face([outer[b], outer[a], base[a], base[b]], mat)
    X = p.verts(start)
    p.set_weights(start, weights(X))
    return used


def head_weights(X, body, P, PW):
    return nearest_weights(X, P, PW, allowed=("head",))


# Rings of the head from the crown down (t = cos of the polar angle; 1 is the crown): placed where the
# face needs them (brow, eyes, nose tip, mouth, chin). Below the head the same meridians run on down
# as the neck, into the shoulders, so head and neck are one smooth surface.
HEAD_T = [0.95, 0.84, 0.68, 0.5, 0.33, 0.18, 0.04, -0.1, -0.24, -0.38, -0.52, -0.66, -0.8]
HEAD_K = 16  # meridians; k = 0 runs down the middle of the face


def bump(x, mu, w):
    return math.exp(-(((x - mu) / w) ** 2))


def build_head(hc, hr, neck):
    """A rounded head with a simple, calm face and its neck, one smooth surface.

    The skull is an egg; the jaw narrows to a chin; the nose projects; the brow overhangs a little;
    the eyes are soft hollows, darker in colour (never a dot or a cut). Below the jaw the meridians
    run on as the neck (an ellipse measured on the base body: `neck` = (centre y, half width, half
    depth, joint z)) down into the shoulders, under the garment's neck opening.
    Returns arrays and per vertex: ring height t (head rings only; the neck rings get t < -1), angle
    a round the head (0 = the middle of the face), a shade factor, and its weights."""
    rx, ry, rz = hr
    ny, nx, nd, nz = neck
    V, T, A, SH, WH = [], [], [], [], []
    rows = []
    for t in HEAD_T:
        phi = math.acos(t)
        row = []
        for k in range(HEAD_K):
            a = 2 * math.pi * k / HEAD_K
            if a > math.pi:
                a -= 2 * math.pi
            ca, sa = math.cos(a), math.sin(a)
            front = max(0.0, ca)
            x = rx * math.sin(phi) * sa
            y = -ry * math.sin(phi) * ca
            z = rz * t
            # jaw and the back of the lower head narrow toward the neck; the chin stays forward
            low = smoothstep(-0.05, -0.85, t)
            x *= 1.0 - 0.3 * low
            y *= (1.0 - 0.5 * low) if ca < 0 else (1.0 - 0.08 * low)
            shade = 1.0
            # brow, eyes, nose, cheekbones, mouth, chin: broad, soft shapes
            y -= 0.007 * front ** 2 * bump(t, 0.33, 0.13)
            eye = bump(abs(a), math.radians(30), math.radians(16)) * bump(t, 0.16, 0.11)
            y += 0.006 * eye
            shade -= 0.16 * eye
            nose = bump(a, 0.0, math.radians(15)) * (bump(t, -0.2, 0.14) + 0.45 * bump(t, 0.05, 0.12))
            y -= 0.021 * nose
            x *= 1.0 + 0.05 * bump(abs(a), math.radians(62), math.radians(22)) * bump(t, -0.04, 0.14)
            y -= 0.006 * bump(a, 0.0, math.radians(25)) * bump(t, -0.45, 0.1)
            y -= 0.011 * bump(a, 0.0, math.radians(26)) * bump(t, -0.74, 0.12)
            shade -= 0.06 * bump(a, 0.0, math.radians(20)) * bump(t, -0.58, 0.07)  # under the lower lip
            row.append(len(V))
            V.append((hc[0] + x, hc[1] + y, hc[2] + z))
            T.append(t)
            A.append(a)
            SH.append(shade)
            u = smoothstep(-0.45, -0.85, t) * (1.0 if ca < 0 else 0.3)
            WH.append({"head": 1.0 - 0.4 * u, "neck": 0.4 * u})
        rows.append(row)
    # the neck: from under the jaw down into the shoulders
    for zz, scale, yshift, wts, tag in (
        (hc[2] - rz * 0.97, 1.0, -0.012, {"head": 0.55, "neck": 0.45}, -1.1),
        ((hc[2] - rz * 0.97 + nz) / 2, 0.92, -0.004, {"head": 0.2, "neck": 0.8}, -1.2),
        (nz - 0.01, 1.08, 0.004, {"neck": 0.7, "chest": 0.3}, -1.3),
        (nz - 0.07, 1.3, 0.01, {"neck": 0.3, "chest": 0.7}, -1.4),
    ):
        row = []
        for k in range(HEAD_K):
            a = 2 * math.pi * k / HEAD_K
            if a > math.pi:
                a -= 2 * math.pi
            row.append(len(V))
            V.append((hc[0] + nx * scale * math.sin(a), ny + yshift - nd * scale * math.cos(a), zz))
            T.append(tag)
            A.append(a)
            SH.append(0.93 if tag < -1.05 else 1.0)
            WH.append(wts)
        rows.append(row)
    top = len(V)
    V.append((hc[0], hc[1] + 0.004, hc[2] + rz))
    T.append(1.0)
    A.append(0.0)
    SH.append(1.0)
    WH.append({"head": 1.0})
    F = []
    for j in range(len(rows) - 1):
        for k in range(HEAD_K):
            k1 = (k + 1) % HEAD_K
            F.append([rows[j][k], rows[j + 1][k], rows[j + 1][k1], rows[j][k1]])
    for k in range(HEAD_K):
        F.append([top, rows[0][k], rows[0][(k + 1) % HEAD_K]])
    V = np.array(V)
    # wind every face outward from the axis of head and neck
    out = []
    for f in F:
        pts = V[f]
        cen = pts.mean(axis=0)
        axis = np.array([hc[0], hc[1] if cen[2] > hc[2] - rz * 0.9 else ny, min(cen[2], hc[2]) if cen[2] > hc[2] - rz * 0.9 else cen[2]])
        nrm = np.cross(pts[1] - pts[0], pts[2] - pts[0])
        if np.dot(nrm, cen - axis) < 0:
            f = list(reversed(f))
        out.append(f)
    W = np.zeros((len(V), NB))
    for i, w in enumerate(WH):
        for bname, val in w.items():
            W[i, BI[bname]] = val
    return {"V": V, "F": out, "N": vertex_normals(V, out), "t": np.array(T), "a": np.array(A), "shade": np.array(SH), "W": W, "c": np.array(hc), "r": hr}


_HEADS = {}


def tube(p, pts, radii, sides, colour, mat, weights, flat=None, up=None, cap_end=True):
    """Rings round a path (parallel transport), quads between them, a rounded cap at the end.
    radii: one per point (a number, or (a, b) for an ellipse in the ring's frame); weights: one row
    per point; flat: optional per-point offset of the ring's centre along its first axis."""
    pts = [Vector(q) for q in pts]
    n = len(pts)
    tang = []
    for i in range(n):
        a, b = pts[max(0, i - 1)], pts[min(n - 1, i + 1)]
        tang.append((b - a).normalized())
    ref = Vector(up) if up is not None else Vector((0, -1, 0))
    u = (ref - tang[0] * ref.dot(tang[0])).normalized()
    start = p.mark()
    rings, rows = [], []
    for i in range(n):
        if i > 0:
            u = (u - tang[i] * u.dot(tang[i])).normalized()
        v = tang[i].cross(u)
        r = radii[i]
        ra, rb = (r, r) if not isinstance(r, tuple) else r
        c = pts[i] + (u * flat[i] if flat else Vector())
        ring = []
        for k in range(sides):
            ang = 2 * math.pi * k / sides
            q = c + u * math.cos(ang) * ra + v * math.sin(ang) * rb
            ring.append(p.b.v(tuple(q), colour(q)))
            rows.append(weights[i])
        rings.append(ring)
    for i in range(n - 1):
        for k in range(sides):
            k1 = (k + 1) % sides
            p.b.face([rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]], mat)
    if cap_end:
        tip = pts[-1] + tang[-1] * min(radii[-1] if not isinstance(radii[-1], tuple) else max(radii[-1]), 0.03) * 0.8
        tid = p.b.v(tuple(tip), colour(tip))
        rows.append(weights[-1])
        for k in range(sides):
            p.b.face([rings[-1][k], rings[-1][(k + 1) % sides], tid], mat)
    # the winding: outward from the path
    fs = len(p.b.faces) - (n - 1) * sides - (sides if cap_end else 0)
    vote = 0
    for idx, _m, _u, _s, _c in p.b.faces[fs:fs + sides]:
        q = [p.b.verts[i] for i in idx]
        nrm = (q[1] - q[0]).cross(q[2] - q[0])
        cen = sum(q, Vector()) / len(q)
        vote += 1 if nrm.dot(cen - pts[0]) > 0 else -1
    if vote < 0:
        for m in range(fs, len(p.b.faces)):
            idx, mat_, uvs, smooth, cols = p.b.faces[m]
            p.b.faces[m] = (tuple(reversed(idx)), mat_, tuple(reversed(uvs)), smooth, cols)
    p.set_weights(start, np.array(rows))


def wrow(**kw):
    w = np.zeros(NB)
    for k, v in kw.items():
        w[BI[k]] = v
    return w / w.sum()


def limb_radius(P, PW, bones, a, b, t, minimum=0.02, k=1.0):
    """The limb's own thickness at t between joints a and b, measured on the base body."""
    a, b = np.array(a), np.array(b)
    ax = b - a
    L = float(np.linalg.norm(ax))
    d = ax / L
    c = a + ax * t
    sel = bw(PW, bones) > 0.6
    Q = P[sel]
    near = Q[np.abs((Q - c) @ d) < 0.03]
    if not len(near):
        return minimum
    perp = (near - c) - np.outer((near - c) @ d, d)
    return max(minimum, float(np.median(np.linalg.norm(perp, axis=1))) * k)


def limbs(p, body, P, PW, cfg, cut, skin, seed):
    """Round arms, hands, lower legs and feet, measured on the base body: a forearm of eight sides
    tapering to the wrist (and the upper arm where a short sleeve leaves it bare), a hand as a mitten
    with a separate thumb, slightly cupped toward the palm; a round lower leg, ankle and foot."""
    J = body["joints"]

    def scol(q):
        t = 0.5 + 0.5 * n3(Vector(q) * 12.0, 1.0, seed)
        return col_mix(col_scale(skin, 0.9), skin, t)

    s_end = cut["sleeve_s"]
    for side in ("_l", "_r"):
        sgn = 1.0 if side == "_l" else -1.0
        sh, el, wr, gr = (np.array(J[b + side]) for b in ("upper_arm", "forearm", "hand", "grip"))
        pts, radii, W = [], [], []
        if s_end < 1.0:
            # the bare upper arm, from inside the short sleeve (or the shoulder) to the elbow
            t0 = max(0.0, s_end - 0.25)
            if s_end <= 0.05:
                # no sleeve: smoothly rounded deltoid cap curving inward into the shoulder inside the tunic
                cap_r = 0.058 * body["k"] * (1.0 + 1.3 * cfg.get("bulk", 0.0))
                pts.append(sh + np.array([-sgn * 0.055, 0.0, 0.012]))
                radii.append(cap_r * 0.45)
                W.append(wrow(**{"shoulder" + side: 0.55, "upper_arm" + side: 0.2, "chest": 0.25}))
                pts.append(sh + np.array([-sgn * 0.020, 0.0, 0.015]))
                radii.append(cap_r * 0.82)
                W.append(wrow(**{"shoulder" + side: 0.4, "upper_arm" + side: 0.5, "chest": 0.1}))
            r_fore = limb_radius(P, PW, ("forearm" + side,), el, wr, 0.15, 0.02, 1.05)
            for t in np.linspace(t0, 1.0, 4)[:-1]:
                pts.append(sh + (el - sh) * t)
                r = limb_radius(P, PW, ("upper_arm" + side,), sh, el, max(0.15, t), 0.03, 1.05)
                cap = 0.058 * body["k"] * (1.0 + 1.3 * cfg.get("bulk", 0.0)) * (1.0 - 0.12 * t)
                radii.append(min(max(r, 0.85 * cap), cap))
                W.append(wrow(**{"upper_arm" + side: 1.0 - 0.3 * max(0.0, t - 0.7) / 0.3, "shoulder" + side: 0.3 * max(0.0, 0.2 - t) / 0.2 + 1e-6}))
        for t in (0.0, 0.3, 0.6, 0.85, 1.0):
            pts.append(el + (wr - el) * t)
            cap = 0.046 * body["k"] * (1.0 + 1.1 * cfg.get("bulk", 0.0))
            radii.append(min(cap, max(0.85 * cap, limb_radius(P, PW, ("forearm" + side,), el, wr, min(0.9, max(0.1, t)), 0.02, 1.05))) * (1.0 - 0.3 * t))
            if t == 0.0:
                W.append(wrow(**{"upper_arm" + side: 0.5, "forearm" + side: 0.5}))
            elif t == 1.0:
                W.append(wrow(**{"forearm" + side: 0.6, "hand" + side: 0.4}))
            else:
                W.append(wrow(**{"forearm" + side: 1.0}))
        if s_end >= 1.0:
            # the forearm starts inside its sleeve
            pts, radii, W = pts[0:], radii, W
        if radii and radii[0] == 0.0:
            radii[0] = radii[1] * 0.85  # the top of the arm, rounded into the shoulder under the garment
        tube(p, pts, radii, 8, scol, "skin", W, cap_end=False)
        # the hand: a mitten from the wrist to the finger tips, cupped toward the palm, and a thumb
        d = Vector(gr - wr).normalized()
        n_palm = Vector((-sgn, 0.0, 0.0))  # the palm faces the body
        n_palm = (n_palm - d * n_palm.dot(d)).normalized()
        L = float(np.linalg.norm(gr - wr)) * 2.35
        hw = 0.043 * body["k"] * (1.0 + 0.5 * cfg.get("bulk", 0.0))
        ht = 0.024 * body["k"] * (1.0 + 0.5 * cfg.get("bulk", 0.0))
        hp, hr_, hW = [], [], []
        for t, wf, tf in ((0.0, 0.8, 1.15), (0.25, 1.0, 1.0), (0.55, 1.0, 0.95), (0.8, 0.85, 0.85), (1.0, 0.55, 0.7)):
            q = Vector(wr) + d * (L * t) + n_palm * (0.012 * t * t)
            hp.append(q)
            hr_.append((ht * tf, hw * wf))
            hW.append(wrow(**{"hand" + side: 1.0}))
        tube(p, hp, hr_, 6, scol, "skin", hW, up=tuple(n_palm))
        fwd = n_palm.cross(d).normalized()
        if fwd.y > 0:
            fwd = -fwd  # the thumb is on the front side
        tb = Vector(wr) + d * (L * 0.2) + fwd * (hw * 0.7) + n_palm * 0.012
        td = (d * 0.85 + fwd * 0.18 + n_palm * 0.3).normalized()
        tl = L * 0.4
        tube(p, [tb, tb + td * tl * 0.5, tb + td * tl], [0.012 * body["k"], 0.011 * body["k"], 0.009 * body["k"]], 4, scol, "skin",
             [wrow(**{"hand" + side: 1.0})] * 3)
    # the lower legs and feet, where the garment leaves them free
    for side in ("_l", "_r"):
        kn, an, toe = (np.array(J[b + side]) for b in ("shin", "foot", "toe"))
        top_t = max(0.0, min(0.9, (kn[2] - (cut["hem_z"] + 0.08)) / max(1e-6, kn[2] - an[2])))
        pts, radii, W = [], [], []
        for t in np.linspace(top_t, 1.0, 5):
            pts.append(kn + (an - kn) * t)
            cap = 0.062 * body["k"] * (1.0 + 1.0 * cfg.get("bulk", 0.0)) * (1.0 - 0.38 * t)
            radii.append(min(cap, max(0.85 * cap, limb_radius(P, PW, ("shin" + side,), kn, an, min(0.92, max(0.08, t)), 0.025, 1.04))))
            W.append(wrow(**{"shin" + side: 1.0 - 0.4 * max(0.0, t - 0.85) / 0.15, "foot" + side: 0.4 * max(0.0, t - 0.85) / 0.15 + 1e-6}))
        tube(p, pts, radii, 8, scol, "skin", W, cap_end=False)
        # the foot: from the heel under the ankle to the toes, flat below, rounded above
        heel = Vector((an[0], an[1] + 0.045 * body["k"], 0.035))
        ball = Vector((toe[0], toe[1] + 0.02, 0.03))
        tip = Vector((toe[0] + 0.004 * (1 if side == "_l" else -1), toe[1] - 0.075 * body["k"], 0.022))
        mid = Vector((an[0], an[1] - 0.01, 0.06))
        fw = 0.045 * body["k"] * (1.0 + 0.3 * cfg.get("bulk", 0.0))
        tube(p, [heel, mid, ball, tip], [(0.035, fw * 0.75), (0.045, fw * 0.95), (0.03, fw), (0.016, fw * 0.75)], 6, scol, "skin",
             [wrow(**{"foot" + side: 1.0}), wrow(**{"foot" + side: 1.0}), wrow(**{"foot" + side: 0.5, "toe" + side: 0.5}), wrow(**{"toe" + side: 1.0})],
             flat=[0.0, 0.0, 0.0, 0.0], up=(0, 0, 1))


def fit_head(cfg, body):
    """The head base mesh fitted to a figure: scaled as the body was, cut below the neck (it goes on
    under the garment's neck opening), weighted to head, neck and chest; a heavier head for the
    Nephilim by scale only. Returns the same arrays as the old built head: positions, faces,
    normals, per vertex the height t on the head (1 the crown, -1 the chin, below -1 the neck) and
    the angle a round it (0 the middle of the face), a shade (soft cavity shading: eye sockets, the
    corners of nose and mouth, never a dot), weights, the head's centre and radii."""
    import figures_base

    if not _HEADS:
        _HEADS.update(figures_base.load_heads()["heads"])
    data = _HEADS[cfg["sex"]]
    J = body["joints"]
    k = body["k"]
    V = np.array(data["verts"]) * k
    F = [list(f) for f in data["faces"]]
    neck_z = J["neck"].z
    cut_z = neck_z - 0.075
    # keep the head and a neck: nothing of the shoulders
    keep = (V[:, 2] > cut_z) & ((V[:, 2] > neck_z + 0.03) | (np.hypot(V[:, 0], V[:, 1] - J["neck"].y) < 0.125 * k))
    faces = [f for f in F if all(keep[i] for i in f)]
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    V = V[used]
    F = [[remap[i] for i in f] for f in faces]
    # the head's frame from the mesh itself
    top = float(V[:, 2].max())
    face = V[(V[:, 1] < np.median(V[:, 1]) - 0.04) & (np.abs(V[:, 0]) < 0.03)]
    chin = float(face[:, 2].min()) if len(face) else top - 0.24 * k
    head = V[V[:, 2] > chin]
    c = np.array([0.0, float((head[:, 1].max() + head[:, 1].min()) / 2), (top + chin) / 2])
    r = (float(np.percentile(np.abs(head[:, 0]), 92)), float((head[:, 1].max() - head[:, 1].min()) / 2), (top - chin) / 2)
    hs = cfg.get("head_scale", 1.0)
    ns = cfg.get("neck_scale", 1.0)
    if hs != 1.0 or ns != 1.0:
        # a tall man's head is not scaled with his body: smaller, set down onto the neck; the jaw
        # and neck a little heavier (by scale only, the same face)
        anchor = np.array([0.0, c[1], neck_z])
        for i in range(len(V)):
            q = V[i] - anchor
            if V[i, 2] > neck_z:
                jaw = 1.0 + 0.07 * max(0.0, min(1.0, (c[2] - V[i, 2]) / r[2]))
                V[i] = anchor + np.array([q[0] * hs * jaw, q[1] * hs, q[2] * hs])
            else:
                V[i] = anchor + np.array([q[0] * ns, q[1] * ns, q[2]])
        top = float(V[:, 2].max())
        chin = neck_z + (chin - neck_z) * hs
        c = np.array([0.0, anchor[1] + (c[1] - anchor[1]) * hs, (top + chin) / 2])
        r = (r[0] * hs * 1.04, r[1] * hs, (top - chin) / 2)
    # one plain neck down into the collar: the base head's neck below the chin is open and flares
    # toward the shoulders, and its slopes stood out beside the collar as thin fins of skin with gaps
    # between them (the check of decision 118). It is left out, and a plain neck takes its place: an
    # oval tube from inside the jaw down past the collar, widening to just inside the garment's neck
    # opening (measured as the tunic measures it), so no gap shows between neck and collar. Behind the
    # ears the nape is held within the oval as it widens into the back of the skull.
    BV, BW = body["V"], body["W"]
    collar = J["neck"].z - 0.01
    sel = (np.abs(BV[:, 2] - (collar - 0.01)) < 0.03) & (BW[:, BI["neck"]] > 0.3) & (BW[:, BI["head"]] < 0.25)
    pts = BV[sel][:, :2]
    ncy = float(np.median(pts[:, 1])) if len(pts) else float(J["neck"].y)
    ex = float(np.abs(pts[:, 0]).max()) + 0.006 if len(pts) else 0.07 * k
    ey = float((pts[:, 1].max() - pts[:, 1].min()) / 2) + 0.006 if len(pts) else 0.07 * k
    ns_ = cfg.get("neck_scale", 1.0)
    nx, ny = 0.058 * k * ns_, 0.062 * k * ns_
    chin_z = c[2] - r[2]
    nape_top = c[2] - 0.3 * r[2]
    for i in range(len(V)):
        x, y, z = V[i]
        if z < nape_top and y > c[1] + 0.25 * r[1]:
            w = smoothstep(chin_z, nape_top, z)
            ax, ay = nx + (r[0] - nx) * w, ny + (r[1] - ny) * w
            cy = ncy + (c[1] - ncy) * w
            e = math.hypot(x / ax, (y - cy) / ay)
            if e > 1.0:
                V[i, 0], V[i, 1] = x / e, cy + (y - cy) / e
    F = [f for f in F if float(np.mean([V[i][2] for i in f])) >= chin_z - 0.012]
    used = sorted({i for f in F for i in f})
    remap = {o: n for n, o in enumerate(used)}
    V = V[used]
    F = [[remap[i] for i in f] for f in F]
    sides = 10
    rings = ((c[2] - 0.42 * r[2], 0.90 * nx, 0.90 * ny), (chin_z - 0.004, nx, ny), (collar, ex, ey), (collar - 0.06, ex, ey))
    start = len(V)
    tube_v = []
    for z, ax, ay in rings:
        for kk in range(sides):
            ang = 2 * math.pi * kk / sides
            tube_v.append((math.cos(ang) * ax, ncy + math.sin(ang) * ay, z))
    # where the head is small on a heavy neck (the Nephilim) the tube stood out of the nape by up to
    # 2 cm, and the two surfaces showed through each other behind the neck as a jagged pale patch:
    # wherever a ring comes out of the nape it is taken back to 6 mm inside it
    head_tree = BVHTree.FromPolygons([Vector(tuple(v)) for v in V], [list(f) for f in F])
    for ti in range(len(tube_v)):
        x, y, z = tube_v[ti]
        if y <= ncy:
            continue
        d = Vector((x, y - ncy, 0.0)).normalized()
        hit = head_tree.ray_cast(Vector((0.0, ncy, z)), d, 0.3)
        if hit[0] is None:
            continue
        r_head = hit[3]
        r_tube = math.hypot(x, y - ncy)
        if r_tube > r_head:
            s_ = max(0.0, r_head - 0.006) / r_tube
            tube_v[ti] = (x * s_, ncy + (y - ncy) * s_, z)
    V = np.concatenate([V, np.array(tube_v)])
    for ri in range(len(rings) - 1):
        for kk in range(sides):
            k1 = (kk + 1) % sides
            a0, a1 = start + ri * sides + kk, start + ri * sides + k1
            b0, b1 = a0 + sides, a1 + sides
            F.append([a0, b0, b1, a1])
    # the ears lie close to the skull: the base head's ears stand out from it as pointed fins, which
    # read as horns beside the head from the front and from above (the check of decision 118). Each
    # ear is brought in to half of what it stood out, and its top further, so it ends round.
    dx = np.abs(V[:, 0] - c[0])
    ear = dx > r[0] * 0.97
    tt = (V[:, 2] - c[2]) / r[2]
    side = r[0] * 0.93
    Vh = V.copy()
    for i in range(len(V)):
        if dx[i] > side and -0.7 < tt[i] < 0.6 and V[i, 1] > c[1] - 0.03:
            f = 0.5 * (1.0 - 0.6 * smoothstep(0.0, 0.45, tt[i]))
            V[i, 0] = c[0] + math.copysign(side + (dx[i] - side) * f, V[i, 0] - c[0])
            Vh[i, 0] = c[0] + math.copysign(side, V[i, 0] - c[0])  # under the hair: flat to the skull
    N = vertex_normals(V, F)
    Nh = vertex_normals(Vh, F)
    t = (V[:, 2] - c[2]) / r[2]
    a = np.arctan2(V[:, 0] - c[0], -(V[:, 1] - c[1]))
    # soft cavity shade from the mesh's own shape (gentler so low-poly faces stay warm and smooth)
    nb = [set() for _ in V]
    for f in F:
        for i in f:
            nb[i].update(f)
    shade = np.ones(len(V))
    for i in range(len(V)):
        m = np.mean(V[list(nb[i] - {i})], axis=0) if len(nb[i]) > 1 else V[i]
        conc = float(np.dot(N[i], m - V[i]))
        shade[i] = 1.0 - min(0.14, max(0.0, conc) * 6.0)
    W = np.zeros((len(V), NB))
    head_z = J["head"].z
    for i, q in enumerate(V):
        z = q[2]
        if z >= head_z:
            W[i, BI["head"]] = 1.0
        elif z >= neck_z:
            u = (z - neck_z) / max(1e-6, head_z - neck_z)
            W[i, BI["head"]] = u
            W[i, BI["neck"]] = 1.0 - u
        else:
            u = min(1.0, (neck_z - z) / 0.07)
            W[i, BI["neck"]] = 1.0 - 0.7 * u
            W[i, BI["chest"]] = 0.7 * u
    bvh = BVHTree.FromPolygons([tuple(v) for v in Vh], F)
    return {"V": V, "F": F, "N": N, "t": t, "a": a, "shade": shade, "W": W, "c": c, "r": r, "ear": ear, "Vh": Vh, "Nh": Nh, "bvh": bvh}


def _head_dir(phi, a):
    """Unit direction from head centre: phi=0 crown (+z), phi=pi/2 equator; a=0 front (-y), +pi/2 left (+x)."""
    sp = math.sin(phi)
    return Vector((sp * math.sin(a), -sp * math.cos(a), math.cos(phi)))


def _skull_radius(H, phi, a):
    """Exact distance from head centre H['c'] to the tucked-ear skull mesh along (phi, a)."""
    hc = Vector(H["c"])
    rx, ry, rz = H["r"]
    d = _head_dir(phi, a)
    ell = 1.0 / math.sqrt((d.x / rx) ** 2 + (d.y / ry) ** 2 + (d.z / rz) ** 2)
    loc, _n, _idx, dist = H["bvh"].ray_cast(hc, d, ell * 1.45)
    if loc is not None and 0.45 * ell < dist < 1.35 * ell:
        return float(dist)
    return float(ell)


def _smooth_table(x, table):
    """Smooth piecewise interpolation in a table of (x, value) pairs, x ascending, clamped at its ends."""
    if x <= table[0][0]:
        return table[0][1]
    for (x0, v0), (x1, v1) in zip(table, table[1:]):
        if x <= x1:
            t = (x - x0) / max(1e-9, x1 - x0)
            return v0 + (v1 - v0) * t * t * (3 - 2 * t)
    return table[-1][1]


def _wrap(a):
    """An angle in (-pi, pi]."""
    return math.atan2(math.sin(a), math.cos(a))


# ----- hair ------------------------------------------------------------------------------------------
#
# Hair lies over the skull (the head mesh with its ears laid flat: `H["bvh"]`) and is placed by
# direction from the head's centre: phi from the crown (0) down, a round the head (0 the middle of the
# face, +90 degrees the figure's left). A style is a spec (`_hair_spec`): where the hairline runs (by
# |a|, in degrees from the crown), how thick the hair lies, how far a lock reaches past the line, and
# what hangs below the skull. The columns of every hair grid alternate between a lock (thicker, a
# little longer, lighter) and the groove between two locks, so that the outline is broken and the
# surface reads as hair from every side and at the game's size. Nothing is a smooth dome with a
# level rim: that read as a cap.

# the men's hairline: a little fringe over the forehead, the temples, down in front of the ear into
# the beard, over the upper half of the ear, behind it and down to the nape
MALE_LINE = [(0, 61), (28, 62), (48, 71), (64, 86), (78, 101), (92, 99), (108, 97), (130, 107), (155, 121), (180, 127)]
# an old man's forehead is higher, most at the temples (Noah)
MALE_RECEDE = [(0, -4), (28, -5), (48, -9), (64, -4), (80, 0)]
# close curls stop a little higher round the ears and at the nape
MALE_LINE_CURLY = [(0, 62), (28, 63), (48, 71), (64, 85), (78, 99), (92, 96), (108, 94), (130, 102), (155, 113), (180, 118)]
# the women's hairline round the face; behind the ears the line where the hair leaves the skull
# (open hair hangs from under it) or, for hair drawn back, the nape
FEMALE_LINE_OPEN = [(0, 57), (20, 59), (40, 66), (56, 81), (70, 100), (90, 104), (120, 106), (180, 108)]
# swept back over the temples and behind the ears, so the cheek's outline stays free
FEMALE_LINE_SWEPT = [(0, 57), (20, 59), (40, 66), (56, 78), (70, 88), (86, 94), (100, 101), (120, 106), (180, 108)]
FEMALE_LINE_BACK = [(0, 57), (20, 59), (40, 66), (56, 81), (70, 98), (90, 103), (120, 113), (150, 121), (180, 125)]


def _hair_spec(cfg):
    """Everything about one figure's hair that the cap, the hanging hair and the band share."""
    male = cfg["sex"] == "male"
    style = cfg.get("hair_style", "full" if male else "long")
    band = cfg.get("head") in ("band", "band_slim")
    s = {"style": style, "male": male, "band": cfg.get("head") if band else None, "parting": None, "curl": 0.0, "noise": 0.0, "na": 24}
    if male:
        line = MALE_LINE_CURLY if style == "curly" else MALE_LINE
        rec = cfg.get("recede", 0.0)
        s["line"] = [(x, v + rec * _smooth_table(x, MALE_RECEDE)) for x, v in line]
        s["tips"] = {
            "full": [(0, 5), (30, 4), (60, 2), (90, 3.5), (130, 8), (180, 11)],
            "curly": [(0, 2), (60, 2), (120, 3), (180, 4)],
            "rough": [(0, 6), (60, 3), (90, 6), (180, 12)],
        }.get(style, [(0, 5), (30, 4), (60, 2), (90, 3.5), (130, 8), (180, 11)])
        if band:
            # under a band the fringe lies under the cloth: no lock reaches down onto the forehead
            s["tips"] = [(0, 0), (36, 0), (60, 2)] + [q for q in s["tips"] if q[0] >= 90]
        s["thick"] = {"full": (0.016, 0.024, 0.028), "curly": (0.019, 0.023, 0.024), "rough": (0.021, 0.029, 0.033)}.get(style, (0.016, 0.024, 0.028))
        s["lip"] = [(0, 0.14), (40, 0.22), (70, 0.4), (180, 0.4)]
        s["relief"] = cfg.get("relief", {"curly": 0.12, "rough": 0.3}.get(style, 0.26))
        s["na"] = 28
        if style == "curly":
            s["curl"] = 0.013
        # clumps of locks, so the outline is never a smooth dome
        s["noise"] = {"rough": 0.007, "curly": 0.0}.get(style, 0.0045)
        if cfg.get("nape"):
            s["line"] = [(x, v + (cfg["nape"] if x >= 150 else cfg["nape"] * smoothstep(110, 150, x))) for x, v in s["line"]]
        s["fracs"] = (0.1, 0.24, 0.4, 0.56, 0.7, 0.82, 0.92, 1.0)
        s["parting"] = cfg.get("parting")
        if cfg.get("fringe"):
            # a fringe that is uneven and swept to one side, locks over the tops of the ears
            fr = cfg["fringe"]
            s["tips"] = [(0, fr), (40, fr * 0.8), (70, 4), (90, fr * 0.7), (120, 7)] + [q for q in s["tips"] if q[0] >= 130]
        s["sweep"] = cfg.get("sweep", 0.0)
    else:
        back = style in ("knot", "tail")
        s["line"] = FEMALE_LINE_SWEPT if cfg.get("hair_line") == "swept" else (FEMALE_LINE_BACK if back else FEMALE_LINE_OPEN)
        s["tips"] = [(0, 0), (40, 2), (70, 8), (100, 10), (140, 5), (180, 3.5)] if style == "wavy" else [(0, 0), (40, 1), (80, 2.5), (180, 3.5)]
        s["thick"] = {"wavy": (0.023, 0.033, 0.031), "knot": (0.015, 0.02, 0.019)}.get(style, (0.017, 0.025, 0.024))
        s["lip"] = [(0, 0.12), (40, 0.2), (70, 0.5), (180, 0.6)]
        s["relief"] = 0.3 if style == "wavy" else 0.24
        s["parting"] = cfg.get("parting", None if style == "tail" else 0.0)
        s["fracs"] = (0.1, 0.25, 0.42, 0.6, 0.76, 0.9, 1.0)
        s["noise"] = 0.004 if style == "wavy" else 0.0
        # long hair hanging down the back from under the cap: the cap's back edge stays plain
        s["plain_back"] = style in ("wavy", "long")
    return s


def _band_phi(a, slim=False):
    """Where a band runs round the head (polar angle): across the forehead at the hairline in front,
    rising a little over the temples, so that hair shows under it above the ears and at the nape.
    The narrower kind ("band_slim", which no figure wears now) would lie on the hair behind the
    hairline."""
    ca = math.cos(a)
    if slim:
        return math.radians(50.0 + 22.0 * (1.0 - ca) * 0.5)
    return math.radians(60.0 + 24.0 * (1.0 - ca) * 0.5)


def _band_half(slim):
    return math.radians(4.5 if slim else 7.0)


def _band_dip(spec, phi, a):
    """How much the hair is pressed down under the band at (phi, a), 0..1."""
    if not spec["band"]:
        return 0.0
    slim = spec["band"] == "band_slim"
    bp = _band_phi(a, slim)
    return math.exp(-(((phi - bp) / (_band_half(slim) * 1.15)) ** 2))


def _hair_thick(spec, phi, a):
    """The hair's thickness over the skull at (phi, a), before locks and the thinning at its edge:
    thinner on top, fuller over the ears and at the back; pressed down under a band."""
    t_top, t_side, t_back = spec["thick"]
    s_ = math.sin(min(phi, math.pi / 2))
    back = max(0.0, -math.cos(a))
    t = t_top + (t_side - t_top) * s_ + (t_back - t_side) * s_ * back
    dip = _band_dip(spec, phi, a)
    return max(0.004, t - 0.009 * dip)


def _rim(spec, a, k=None, jit=1.0):
    """The hair's edge (polar angle) at angle a; on a lock column (k even) a lock reaches past it."""
    aa = math.degrees(abs(_wrap(a)))
    base = math.radians(_smooth_table(aa, spec["line"]))
    if spec.get("sweep"):
        # swept to one side: lower over one side of the forehead, higher over the other
        base += math.radians(spec["sweep"] * max(-1.0, min(1.0, math.degrees(_wrap(a)) / 45.0)) * (1.0 - smoothstep(50.0, 95.0, aa)))
    if k is None:
        return base
    tip = math.radians(_smooth_table(aa, spec["tips"]))
    if spec.get("plain_back"):
        # under long back hair the cap's lower back edge is a plain line: a lock tip there would
        # stand as a tooth over the hanging sheet, seen from behind and from above
        tip *= 1.0 - smoothstep(86.0, 108.0, aa)
    return base + (tip * jit if k % 2 == 0 else -0.15 * tip)


def _hair_col_fn(cfg, seed, tone=1.0):
    hair_col = col_scale(linear(cfg["hair"]), tone)
    # very dark hair shows its locks by a wider step to the light (along its own ramp)
    lum = 0.2126 * hair_col[0] + 0.7152 * hair_col[1] + 0.0722 * hair_col[2]
    # light (grey) hair shows its locks by deeper grooves
    dark = col_scale(hair_col, 0.72 if lum < 0.25 else 0.6)
    bright = col_scale(hair_col, 1.12 if lum > 0.03 else 1.75)

    def hcol(q, groove=0.0):
        n = 0.5 + 0.5 * n3(Vector((q[0] * 24, q[1] * 24, q[2] * 24)), 1.0, seed)
        t = max(0.0, min(1.0, 0.42 + 0.3 * n + 0.32 * groove))
        return col_mix(dark, bright, t)

    return hcol


def hair_and_beard(p, H, body, P, PW, cfg, sm):
    """The figure's hair (and a man's beard and moustache), all built over the head by our own
    script: men bare-headed with full hair over the ears; women with their hair open or drawn back
    (no veil, no head cloth)."""
    rng = rng_for(cfg["name"] + "hair")
    seed = rng.random() * 10.0
    hcol = _hair_col_fn(cfg, seed)
    spec = _hair_spec(cfg)
    # the hair on the head may be a shade darker than the beard (an old man's beard greys first)
    _hair_cap(p, H, cfg, spec, _hair_col_fn(cfg, seed, cfg.get("cap_tone", 1.0)), seed)
    if spec["male"]:
        _beard(p, H, body, cfg, hcol, seed)
        return
    if spec["style"] == "knot":
        _hair_knot(p, H, cfg, spec, hcol, seed)
    for k, sd in enumerate(_sheets(cfg, spec)):
        _hair_sheet(p, H, body, cfg, spec, sm, hcol, seed, sd, str(k))


PH_HANG = math.radians(98.0)


def _hair_point(H, phi, a, r):
    """The point `r` from the head's centre along (phi, a); below the widest part of the head the
    hair hangs: never further out than it would fall from there, so it never stands off as a brim
    where the skull turns in toward the jaw and the nape."""
    hc = Vector(H["c"])
    pt = hc + _head_dir(phi, a) * r
    if phi <= PH_HANG:
        return pt
    t = r - _skull_radius(H, phi, a)
    q_e = hc + _head_dir(PH_HANG, a) * (_skull_radius(H, PH_HANG, a) + t)
    hang_z = q_e.z - (phi - PH_HANG) * (q_e - hc).length
    hs = Vector((pt.x - hc.x, pt.y - hc.y, 0.0))
    lim = Vector((q_e.x - hc.x, q_e.y - hc.y, 0.0)).length
    if hs.length > lim:
        hs = hs * (lim / max(1e-6, hs.length))
    return Vector((hc.x + hs.x, hc.y + hs.y, hang_z))


def _hair_cap(p, H, cfg, spec, hcol, seed):
    """The hair over the skull: rings from the crown down to the hairline, the columns alternating
    lock and groove, the locks reaching past the line in uneven tips; the edge keeps some thickness
    over the ears and at the nape (a lip back down to the skin) and thins to almost nothing over the
    forehead. A parting (women) is a narrow gap in front down to the scalp."""
    hc = Vector(H["c"])
    na = spec["na"]
    part = spec["parting"]
    if part is None:
        angles = [-math.pi + 2 * math.pi * k / na for k in range(na)]
        closed = True
    else:
        gap = math.radians(2.4)
        p0 = math.radians(part)
        angles = [p0 + gap + (2 * math.pi - 2 * gap) * k / (na - 1) for k in range(na)]
        closed = False
    rng = rng_for(cfg["name"] + "locks")
    jit = [0.55 + 0.45 * rng.random() for _ in range(na)]
    # locks and grooves in an uneven order (never a strict alternation, which reads as pleats)
    sign = [1.0 if (k % 2 == 0) != (rng.random() < 0.3) else -1.0 for k in range(na)]
    # near the crown the columns are shifted and thickened unevenly, so the top is never a regular fan
    swirl = [(rng.random() - 0.5) * 0.9 * (2 * math.pi / na) for _ in range(na)]
    tuft = [(rng.random() - 0.5) * 0.008 for _ in range(na)]
    fracs = spec["fracs"]
    start = p.mark()
    rings, rim_phi = [], []
    for ri, frac in enumerate(fracs):
        ring = []
        for k, a0_ in enumerate(angles):
            crown_w = 1.0 - smoothstep(0.1, 0.56, frac)
            a = a0_ + (swirl[k] + 0.5) * crown_w * (0.0 if (not closed and k in (0, na - 1)) else 1.0)
            base = _rim(spec, a)
            rim = _rim(spec, a, k, jit[k])
            w_tip = smoothstep(0.72, 1.0, frac)
            phi = base * frac + (rim - base) * w_tip
            if ri == len(fracs) - 1:
                rim_phi.append(phi)
            r0 = _skull_radius(H, phi, a)
            t = _hair_thick(spec, phi, a)
            dip = _band_dip(spec, phi, a)
            lock = sign[k] * jit[k]
            relief_k = 1.0
            if spec.get("plain_back"):
                # no lock relief along the lower back edge either: the edge over the sheet is a plain line
                relief_k = 1.0 - smoothstep(0.55, 0.9, frac) * smoothstep(96.0, 118.0, math.degrees(abs(_wrap(a))))
            t *= 1.0 + spec["relief"] * smoothstep(0.1, 0.42, frac) * lock * (1.0 - dip) * relief_k
            d = _head_dir(phi, a)
            curl = 0.0
            if spec["curl"]:
                curl = max(0.0, n3(d * 4.2, 1.0, seed)) * 2.4 - 0.25
                # the curls lie close over the crown: no tuft stands up at the top
                curl *= smoothstep(0.1, 0.45, frac)
                t += spec["curl"] * curl * (1.0 - dip)
            if spec["noise"]:
                t += spec["noise"] * n3(d * 3.2, 1.0, seed + 3.0) * smoothstep(0.15, 0.5, frac)
            t += tuft[k] * crown_w
            aa = math.degrees(abs(_wrap(a)))
            lip = _smooth_table(aa, spec["lip"])
            t *= 1.0 - (1.0 - lip) * smoothstep(0.78, 1.0, frac)
            if spec["band"]:
                # under and beside a band the locks lie no higher than the band's own bed, so the band is
                # one unbroken strip all the way round: hair shows above and below it, never over it
                slim = spec["band"] == "band_slim"
                near = 1.0 - smoothstep(_band_half(slim) * 1.2, _band_half(slim) * 2.6, abs(phi - _band_phi(a, slim)))
                bed = _hair_thick(spec, phi, a) - 0.001
                if t > bed:
                    t += (bed - t) * near
            pt = _hair_point(H, phi, a, r0 + t)
            groove = 0.55 * lock * smoothstep(0.24, 0.6, frac) * (1.0 - min(1.0, 4.0 * spec["curl"] / 0.009)) + 0.7 * curl - 0.25 * dip
            ring.append(p.b.v(tuple(pt), hcol(pt, groove)))
        rings.append(ring)
    # the crown: one vertex at the mean height of the first ring, so no peak stands up
    r_mean = float(np.mean([(Vector(p.b.verts[i]) - hc).length for i in rings[0]]))
    # the whorl lies a little behind the top and to one side
    top_pt = hc + Vector((0.006, 0.014, r_mean * 0.995))
    top_id = p.b.v(tuple(top_pt), hcol(top_pt, 0.2))
    _cap_fan(p, top_id, rings[0], "hair", closed=closed)
    grid_faces(p, rings, na, "hair", closed=closed, outward=lambda q: tuple(q - hc))
    # the edge: a lip from the hair's outer edge back down to the skin, a little below it
    under = []
    for k, a in enumerate(angles):
        phi = rim_phi[k] + math.radians(1.0)
        q = hc + _head_dir(phi, a) * (_skull_radius(H, phi, a) - 0.0015)
        if phi > PH_HANG:
            # just inside the hanging edge, above the skin
            o = Vector(p.b.verts[rings[-1][k]])
            hz = Vector((o.x - hc.x, o.y - hc.y, 0.0))
            q = Vector((hc.x + hz.x * 0.93, hc.y + hz.y * 0.93, o.z + 0.004))
        under.append(p.b.v(tuple(q), col_scale(hcol(q, -0.4), 0.85)))
    crown = hc + Vector((0, 0, 0.3))
    grid_faces(p, [rings[-1], under], na, "hair", closed=closed, outward=lambda q: tuple((q - hc).normalized() + (q - crown).normalized()))
    if not closed:
        # the parting: each side of the gap turns down to the scalp
        for k, sgn in ((0, 1.0), (na - 1, -1.0)):
            a = angles[k]
            col = [r[k] for r in rings]
            low = []
            for ri, frac in enumerate(fracs):
                phi = _rim(spec, a) * frac
                q = hc + _head_dir(phi, a) * (_skull_radius(H, phi, a) - 0.001)
                low.append(p.b.v(tuple(q), col_scale(hcol(q, -0.6), 0.8)))
            side = Vector((math.cos(a), math.sin(a), 0.0)) * -sgn
            for ri in range(len(fracs) - 1):
                p.b.face([col[ri], col[ri + 1], low[ri + 1], low[ri]], "hair")
            _orient_last(p, len(fracs) - 1, side)
    p.set_weights(start, np.tile(np.eye(NB)[BI["head"]], (len(p.b.verts) - start, 1)))
    return angles, rim_phi


def _orient_last(p, n, direction):
    """Turn the last n faces to face `direction`."""
    d = Vector(direction)
    for m in range(len(p.b.faces) - n, len(p.b.faces)):
        idx, mat, uvs, smooth, cols = p.b.faces[m]
        q = [p.b.verts[i] for i in idx]
        nrm = (q[1] - q[0]).cross(q[2] - q[0])
        if nrm.dot(d) < 0:
            p.b.faces[m] = (tuple(reversed(idx)), mat, tuple(reversed(uvs)), smooth, None if cols is None else tuple(reversed(cols)))


def _cap_fan(p, top_id, ring, mat, closed=True):
    """Close a crown fan with upward (+Z) outward winding."""
    na = len(ring)
    a0, a1, a2 = p.b.verts[top_id], p.b.verts[ring[0]], p.b.verts[ring[1]]
    up = (a1 - a0).cross(a2 - a0).z >= 0
    for k in range(na):
        k1 = (k + 1) % na
        p.b.face([top_id, ring[k], ring[k1]] if up else [top_id, ring[k1], ring[k]], mat)


def _hair_weights(X, J, z_low):
    """Hanging hair: the head's above the jaw, then the neck, then the chest and the shoulder on its
    side, so that it follows the head and lies on the shoulders."""
    W = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        t = max(0.0, min(1.0, (J["head"].z - x[2]) / max(0.06, J["head"].z - z_low)))
        row = np.zeros(NB)
        if x[2] > J["head"].z:
            row[BI["head"]] = 1.0
        else:
            row[BI["head"]] = max(0.0, 1.0 - 2.1 * t)
            row[BI["neck"]] = max(0.0, 1.0 - abs(t - 0.35) * 2.6) * 0.65
            sidew = max(0.0, min(1.0, abs(x[0]) / 0.18))
            row[BI["chest"]] = t * (1.0 - 0.45 * sidew)
            row[BI["shoulder_l" if x[0] > 0 else "shoulder_r"]] = t * 0.45 * sidew
        s_w = row.sum()
        W[i] = row / s_w if s_w > 0 else np.eye(NB)[BI["head"]]
    return W


def _body_radius(sm, z, ang, ease):
    """Distance from the garment's axis to its surface (plus ease) at height z and tunic angle ang."""
    c, _r = ring_at(sm, z)
    x, y = _tunic_point(sm, z, ang, ease=ease)
    return math.hypot(x - c[0], y - c[1]), c


def _sheets(cfg, spec):
    """The hanging hair of an open or gathered style, as sheets (degrees round the head from the face;
    `rest` says where each column comes to lie on the shoulders, as an angle round the body)."""
    style = spec["style"]
    back_rest = lambda narrow: (lambda a, u: math.pi + (a - math.pi) * (1.0 - narrow))
    if style == "long" and cfg.get("one_lock"):
        # open hair that leaves the face and the neck free: it leaves the head behind the ears and
        # falls down the back; one broad lock comes forward over one shoulder (the one the shawl
        # leaves free) and lies on the body from the collarbone down. Never round the face.
        sg = 1.0 if cfg["one_lock"] == "l" else -1.0

        def side(a):
            # the angle measured from the lock's side of the face (98 = behind that ear)
            b = math.degrees(a) % 360.0
            return b if sg > 0 else 360.0 - b

        def rest(a, u):
            b = side(a)
            if b <= 130.0:
                r = 24.0 + 12.0 * (b - 98.0) / 32.0
            elif b <= 156.0:
                r = 36.0 + (170.0 - 36.0) * smoothstep(130.0, 156.0, b)
            else:
                r = 180.0 + (b - 180.0) * 0.42
            r = math.radians(r)
            return r if sg > 0 else 2 * math.pi - r

        def drop(a):
            b = side(a)
            short = smoothstep(124.0, 131.0, b) * (1.0 - smoothstep(150.0, 158.0, b))
            long_ = 0.22 + 0.04 * smoothstep(140.0, 170.0, b)
            return long_ + (-0.065 - long_) * short

        a0, a1 = (98, 262) if sg > 0 else (-262, -98)
        return [dict(a0=a0, a1=a1, nu=15, rest=rest, drop=0.32, drop_fn=drop, t=0.022, wave=0.006, waves=1.2, rise=0.0, tip=0.08,
                     relief=0.35, groove=1.2, back=True, lie=HAIR_LIE_LONG)]
    if style == "long":
        return [dict(a0=70, a1=290, nu=15, rest=back_rest(0.45), drop=0.32, t=0.022, wave=0.008, waves=1.3, rise=0.07, tip=0.1, back=True)]
    if style == "wavy":
        return [dict(a0=98, a1=262, nu=13, rest=back_rest(0.74), drop=0.2, t=0.028, wave=0.012, waves=1.8, rise=0.07, tip=0.14, back=True)]
    if style == "shoulder":
        return [dict(a0=88, a1=272, nu=13, rest=back_rest(0.55), drop=-0.035, t=0.018, wave=0.004, waves=1.0, rise=0.02, tip=0.4)]
    if style == "tail":
        # all of it gathered on one side behind the ear and brought forward over that shoulder
        sgn = -1.0 if cfg.get("tail_side", "r") == "r" else 1.0
        lo, hi = (96, 162) if sgn > 0 else (-162, -96)
        rest = (lambda s_: (lambda a, u: s_ * math.radians(56.0 - 24.0 * (u if s_ < 0 else 1.0 - u))))(sgn)
        return [dict(a0=lo, a1=hi, nu=7, rest=rest, drop=0.24, hold=0.06, t=0.026, wave=0.005, waves=1.0, rise=0.07, tip=0.08)]
    return []


def _hair_sheet(p, H, body, cfg, spec, sm, hcol, seed, sd, tag):
    """Hair hanging from under the cap: an outer and an inner layer, closed at the sides and the
    ends. Each column leaves the head just under the cap's edge, falls, and by the shoulders' top has
    come to its place (`rest`): behind the shoulders, or in front of them. Locks alternate across it
    (thicker, longer, lighter) and end in uneven tips; it waves, thins toward its ends and never
    reaches the sash."""
    hc = Vector(H["c"])
    J = body["joints"]
    sh_z = J["upper_arm_l"].z + 0.03
    collar = J["neck"].z - 0.012
    rest_z = collar + 0.01
    layered = bool(cfg.get("shawl") or cfg.get("vest"))
    pad = 0.024 if layered else 0.012
    nu = sd["nu"]
    a0, a1 = math.radians(sd["a0"]), math.radians(sd["a1"])
    rng = rng_for(cfg["name"] + "sheet" + tag)
    jit = [0.6 + 0.4 * rng.random() for _ in range(nu)]
    back = bool(sd.get("back"))
    rows = sd.get("rows", (0.0, 0.14, 0.3, 0.47, 0.64, 0.82, 1.0))
    # everything built so far that the hair can lie on: skin, garment, sash, vest, shawl
    body_faces = [f[0] for f in p.b.faces if f[1] in ("skin", "garment")]
    body_tree = BVHTree.FromPolygons([Vector(v) for v in p.b.verts], [list(f) for f in body_faces])

    def outermost(cz, n, reach):
        """Distance from the point cz out to the outermost layer of the body along n, looking no
        further out than `reach` (so an arm beside the body is never taken for a layer), or 0."""
        hit = body_tree.ray_cast(cz + n * reach, -n, reach)
        return reach - hit[3] if hit[0] is not None else 0.0

    start = p.mark()
    outer, inner = [], []
    for ri, s in enumerate(rows):
        orow, irow = [], []
        for ci in range(nu):
            u = ci / (nu - 1)
            a = a0 + (a1 - a0) * u
            edge = abs(2 * u - 1)
            lock = 1.0 if ci % 2 == 0 else -1.0
            # long hair down the back comes out from under the cap's plain edge as one smooth piece;
            # its locks (relief and shade) grow in below the edge, so no row of teeth shows there
            top_k = smoothstep(0.02, 0.3, max(0.0, (s - 0.14) / 0.86)) if back else 1.0
            rim = _rim(spec, a)
            t_h = _hair_thick(spec, rim, a)
            drop_c = sd["drop_fn"](a) if sd.get("drop_fn") else sd["drop"]
            tip_d = max(drop_c, 0.1) if sd.get("drop_fn") else drop_c
            if back:
                # long hair down the back ends in one soft rounded edge, longest in the middle, never
                # in separate lock tips (which a bend would lift off the back one by one)
                z_end = sh_z - drop_c + sd["rise"] * edge ** 2 - 0.4 * sd["tip"] * tip_d * (1.0 - edge ** 2)
            else:
                z_end = sh_z - drop_c + sd["rise"] * edge ** 2 + (-sd["tip"] * tip_d * jit[ci] if lock > 0 else 0.5 * sd["tip"] * tip_d)
            phi1 = rim + math.radians(5)
            # long hair down the back leaves the head from under the cap's lip, inside its plain
            # edge, so that the edge overlaps it as one line; other hair leaves it outside the edge
            out_k = 0.5 * _smooth_table(math.degrees(abs(_wrap(a))), spec["lip"]) if back else 0.75
            q1 = _hair_point(H, phi1, a, _skull_radius(H, phi1, a) + t_h * out_k + (0.0 if back else 0.004))
            if s == 0.0:
                phi = rim - math.radians(14)
                d = _head_dir(phi, a)
                r0 = _skull_radius(H, phi, a)
                q_in, q_out = hc + d * (r0 + 0.15 * t_h), hc + d * (r0 + 0.5 * t_h)
            elif s <= 0.14:
                d = _head_dir(phi1, a)
                q_in, q_out = _hair_point(H, phi1, a, _skull_radius(H, phi1, a) + 0.002), q1
            else:
                f = (s - 0.14) / 0.86
                z = q1.z + (z_end - q1.z) * f
                zc = min(z, collar)
                c, _r = ring_at(sm, zc)
                ang_t = sd["rest"](a, u) - math.pi / 2
                rz = max(rest_z, q1.z - sd["early"]) if sd.get("early") else rest_z
                h = 1.0 if q1.z <= rz else smoothstep(q1.z, rz, z)
                if sd.get("hold") and q1.z - sd["hold"] > rz:
                    # it falls past the cheek first, then tucks in under the jaw against the neck
                    h = smoothstep(q1.z - sd["hold"], rz, z)
                # it falls straight from where it leaves the head and is drawn across to its place
                # (never swung round the neck at the head's width); the body pushes it out
                R_t, _c = _body_radius(sm, zc, ang_t, pad)
                x = q1.x + (c[0] + math.cos(ang_t) * R_t - q1.x) * h
                y = q1.y + (c[1] + math.sin(ang_t) * R_t - q1.y) * h
                ang = math.atan2(y - c[1], x - c[0])
                R_body, _c = _body_radius(sm, zc, ang, pad)
                # the garment pushes the hair out only where the hair reaches it: above the
                # neckline there is nothing but the neck under it
                R_body *= smoothstep(collar + 0.03, collar - 0.005, z)
                if back and math.cos(ang - math.pi / 2) > 0.5:
                    # long hair down the back lies on the outermost layer under it (the shawl or the
                    # vest where they are), never inside it, from the neck down
                    R0, _c = _body_radius(sm, zc, ang, 0.0)
                    lay = outermost(Vector((c[0], c[1], z)), Vector((math.cos(ang), math.sin(ang), 0.0)), R0 + 0.05)
                    if lay > 0 and z < collar:
                        R_body = lay + 0.009
                    else:
                        R_body = max(R_body, lay + 0.007)
                R = max(math.hypot(x - c[0], y - c[1]), R_body)
                wave = sd["wave"] * math.sin(2 * math.pi * sd["waves"] * f + 0.9 * ci + seed) * math.sin(math.pi * min(1.0, f * 1.2))
                R_in = max(R_body - 0.003, R + wave)
                relief = sd.get("relief", spec["relief"]) * ((1.0 - smoothstep(0.45, 0.95, f)) * top_k if back else 1.0)
                th = sd["t"] * (1.0 + relief * lock * jit[ci]) * (1.0 - 0.5 * smoothstep(0.55, 1.0, f))
                if ri == len(rows) - 1:
                    th *= 0.35
                n = Vector((math.cos(ang), math.sin(ang), 0.0))
                cz = Vector((c[0], c[1], z))
                q_in = cz + n * R_in
                q_out = cz + n * (R_in + th + 0.35 * max(0.0, wave))
            groove = 0.55 * sd.get("groove", 1.0) * lock * jit[ci] * top_k - 0.15 * s
            orow.append(p.b.v(tuple(q_out), hcol(q_out, groove)))
            irow.append(p.b.v(tuple(q_in), col_scale(hcol(q_in, groove - 0.3), 0.8)))
        outer.append(orow)
        inner.append(irow)
    axis_y = float(sm[0][1][1])
    out_dir = lambda q: (q.x, q.y - axis_y, 0.05)
    grid_faces(p, outer, nu, "hair", closed=False, outward=out_dir)
    grid_faces(p, inner, nu, "hair", closed=False, outward=lambda q: tuple(-x for x in out_dir(q)))
    # the ends and the two edges, from the outer layer to the inner
    for ci in range(nu - 1):
        p.b.face([outer[-1][ci], outer[-1][ci + 1], inner[-1][ci + 1], inner[-1][ci]], "hair")
    _orient_last(p, nu - 1, (0, 0, -1))
    for ci, sgn in ((0, -1.0), (nu - 1, 1.0)):
        for ri in range(len(rows) - 1):
            p.b.face([outer[ri][ci], outer[ri + 1][ci], inner[ri + 1][ci], inner[ri][ci]], "hair")
        mid = Vector(p.b.verts[outer[len(rows) // 2][ci]])
        nxt = Vector(p.b.verts[outer[len(rows) // 2][ci - int(sgn)]])
        _orient_last(p, len(rows) - 1, tuple(mid - nxt))
    X = p.verts(start)
    if not back:
        W = _hair_weights(X, J, sh_z - sd["drop"])
        # where it lies on the cloth it moves with the cloth, so a bend or a stoop never pushes the
        # body through it
        F_ = _follow_weights(p.tunic_w, X)
        for i, x in enumerate(X):
            bl = smoothstep(collar + 0.03, collar - 0.03, x[2])
            if bl > 0:
                W[i] = (1.0 - bl) * W[i] + bl * F_[i]
    else:
        # long hair down the back: each point moves as the body's surface right under it moves (the
        # head where it leaves the head, then the neck), taking only the trunk's share, so a raised
        # arm or a hunched shoulder never lifts it; from the collar down the chest alone carries
        # it. Graded so from the head over the neck to the chest, it stays on the back as one piece
        # in a stoop or a swing, instead of being bent by the waist's weights under it or bridging
        # from the head to the shoulder blades as a stiff sheet
        W = _surface_weights(p, start, X, TRUNK)
        cy = J["neck"].y
        for i, x in enumerate(X):
            bl = smoothstep(collar - 0.02, collar - 0.08, x[2]) * smoothstep(cy - 0.02, cy + 0.04, x[1])
            if bl > 0:
                row = np.zeros(NB)
                row[BI["chest"]] = 1.0
                W[i] = (1.0 - bl) * W[i] + bl * row
        # the hair's own joints (step 26j, decision 218): what hangs behind the shoulders follows
        # `hair` where it leaves the head and goes over to `hair_low` evenly down to where it comes
        # onto the back, and below that follows `hair_low`; the moves turn both so that it lies on the
        # back as the trunk lies (`HAIR_JOINTS`). Where it leaves the head the head carries it. A column
        # that comes to rest in front of a shoulder (the forward lock) keeps the weights above: it lies
        # on the body
        fall_row = np.eye(NB)[BI[HAIR_JOINT]]
        # how fully it follows `hair_low` down the back, the rest on the chest (`HAIR_LIE_LONG`)
        lie_k = sd.get("lie", 1.0)
        lie_row = lie_k * np.eye(NB)[BI[HAIR_LOW]] + (1.0 - lie_k) * np.eye(NB)[BI["chest"]]
        z_top, z_land = J[HAIR_JOINT].z, J[HAIR_LOW].z
        for ri, s in enumerate(rows):
            on_joint = smoothstep(HAIR_ROWS[0], HAIR_ROWS[1], s)
            for ci in range(nu):
                u = ci / (nu - 1)
                a = a0 + (a1 - a0) * u
                behind = abs(_wrap(sd["rest"](a, u)))
                k = on_joint * smoothstep(HAIR_BEHIND[0], HAIR_BEHIND[1], math.degrees(behind))
                if k <= 0:
                    continue
                for j in (0, 1):
                    i = (ri * nu + ci) * 2 + j
                    lie = min(1.0, max(0.0, (z_top - X[i][2]) / (z_top - z_land)))
                    W[i] = (1.0 - k) * W[i] + k * ((1.0 - lie) * fall_row + lie * lie_row)
    p.set_weights(start, limit4(W))


# Long hair down the back on the hair's joint (step 26j): from which row of the sheet (0 where it leaves
# the head, 1 at its end) it follows the joint fully, and from which angle round the body (degrees from
# the face) a column counts as lying behind the shoulders
HAIR_ROWS = (0.14, 0.3)
HAIR_BEHIND = (70.0, 115.0)


TRUNK = ("hips", "spine", "chest", "neck", "head")


def _surface_weights(p, start, X, keep=None):
    """Weights for points X lying over the body: those of the nearest point of the skin or the cloth
    built so far (everything before index `start`), blended over that face's corners. With `keep`,
    only those bones (the rest of a row goes to the chest)."""
    V = [Vector(v) for v in p.b.verts[:start]]
    faces = [f[0] for f in p.b.faces if f[1] in ("skin", "garment") and max(f[0]) < start]
    tree = BVHTree.FromPolygons(V, [list(f) for f in faces])
    Wb = np.array(p.W[:start])
    out = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        loc, _n, fi, _d = tree.find_nearest(Vector(tuple(x)))
        idx = faces[fi]
        d = np.array([(V[j] - loc).length for j in idx])
        w = 1.0 / (d + 1e-4) ** 2
        out[i] = (Wb[list(idx)] * w[:, None]).sum(axis=0) / w.sum()
    if keep is not None:
        mask = np.zeros(NB)
        for n in keep:
            mask[BI[n]] = 1.0
        lost = (out * (1.0 - mask)).sum(axis=1)
        out = out * mask
        out[:, BI["chest"]] += lost
    return out


def _hair_knot(p, H, cfg, spec, hcol, seed):
    """Hair drawn back from a parting into a low knot at the nape: a round lump of hair with its
    turns showing as grooves."""
    hc = Vector(H["c"])
    phi, a = math.radians(112), math.pi
    r0 = _skull_radius(H, phi, a)
    t = _hair_thick(spec, phi, a)
    d = _head_dir(phi, a)
    centre = hc + d * (r0 + t + 0.018)
    rng = rng_for(cfg["name"] + "knot")
    sd = rng.random() * 5.0

    def col(w, dd, r):
        ang = math.atan2(dd.z, dd.x)
        return hcol(w, 0.5 * math.sin(ang * 3.0 + dd.y * 4.0 + sd))

    start = p.mark()
    p.b.blob(tuple(centre), (0.046, 0.034, 0.038), "hair", col, subdiv=2, amp=0.1, freq=2.4, seed=sd)
    p.set_weights(start, np.tile(np.eye(NB)[BI["head"]], (len(p.b.verts) - start, 1)))


# ----- beards ----------------------------------------------------------------------------------------
#
# A beard is a moustache over the upper lip and a beard that begins under the lower lip, so that the
# mouth shows between them; its upper edge runs down the cheek from the sideburn to the corner of the
# mouth. Its locks alternate as the hair's do and end in uneven tips. Shapes differ: Noah's long and
# tapering, Shem's full and rounded, Ham's short and curled close, Japheth's full and broad.
# Angles are those of the shared male head (the face's nose tip lies at about 104 degrees from the
# crown, the mouth at about 119, the lower lip's lower edge at about 126, the chin at 136 to 146).

BEARDS = {
    # length: how far the chin's locks hang below the jaw; taper: how much it narrows to its end;
    # thick: its thickness on the jaw; fwd: how far it juts forward; tips: extra length of a lock
    "long": dict(length=0.10, taper=0.5, thick=0.014, fwd=0.2, tips=0.22, curl=0.0),
    "full": dict(length=0.046, taper=0.3, thick=0.014, fwd=0.22, tips=0.2, curl=0.0),
    "broad": dict(length=0.052, taper=0.06, thick=0.016, fwd=0.2, tips=0.16, curl=0.0),
    "short": dict(length=0.018, taper=0.1, thick=0.010, fwd=0.2, tips=0.12, curl=0.0),
    "curly": dict(length=0.026, taper=0.12, thick=0.013, fwd=0.2, tips=0.1, curl=0.006),
    "rough": dict(length=0.058, taper=0.2, thick=0.017, fwd=0.2, tips=0.28, curl=0.0),
}


def _beard(p, H, body, cfg, hcol, seed):
    kind = cfg.get("beard", "none")
    if kind not in BEARDS:
        return
    bd = BEARDS[kind]
    hc = Vector(H["c"])
    J = body["joints"]
    rough = cfg.get("rough", False)
    na = 15
    nr = 6
    a_max = math.radians(95.0)
    angles = [-a_max + 2 * a_max * k / (na - 1) for k in range(na)]
    rng = rng_for(cfg["name"] + "beard")
    jit = [0.55 + 0.45 * rng.random() for _ in range(na)]
    # the upper edge: under the lower lip, up beside the mouth to its corner, along the cheek to the
    # sideburn, where it meets the hair over the ear
    top_tab = [(0, 127), (15, 127), (27, 117), (40, 110), (55, 104), (72, 98), (95, 94)]
    bot_tab = [(0, 151), (40, 148), (70, 138), (95, 126)]
    start = p.mark()
    grid = []
    for ri in range(nr):
        v = ri / (nr - 1)
        row = []
        for ci, a in enumerate(angles):
            aa = math.degrees(abs(a))
            ca = max(0.0, math.cos(a))
            lock = 1.0 if ci % 2 == 0 else -1.0
            phi = math.radians(_smooth_table(aa, top_tab) + (_smooth_table(aa, bot_tab) - _smooth_table(aa, top_tab)) * v)
            r0 = _skull_radius(H, phi, a)
            d = _head_dir(phi, a)
            edge = smoothstep(0.0, 0.3, v) * smoothstep(a_max, a_max * 0.8, abs(a))
            th = bd["thick"] * (0.55 + 0.45 * ca) * edge
            th *= 1.0 + 0.3 * lock * jit[ci] * smoothstep(0.2, 0.6, v)
            if bd["curl"]:
                th += bd["curl"] * (abs(n3(d * 8.0, 1.0, seed + 5.0)) * 2.0 - 0.3) * edge
            if rough:
                th += 0.006 * n3(d * 5.0, 1.0, seed + 2.0) * edge
            th = th if ri > 0 else 0.0015
            pt = hc + d * (r0 + th)
            # the beard hangs from the chin and jaw: forward and down, most in the middle
            drop = (ca ** 1.3) * (smoothstep(0.25, 1.0, v) ** 1.1)
            length = bd["length"] * (1.0 + (bd["tips"] * jit[ci] if lock > 0 else -0.5 * bd["tips"]) * smoothstep(0.6, 1.0, v))
            if bd["taper"]:
                w = 1.0 - bd["taper"] * smoothstep(0.35, 1.0, v) * drop
                pt.x = hc.x + (pt.x - hc.x) * w
            pt.y -= bd["fwd"] * length * drop
            pt.z -= length * drop
            groove = 0.5 * lock * jit[ci] * smoothstep(0.15, 0.5, v) - 0.1 * v
            row.append(p.b.v(tuple(pt), hcol(pt, groove)))
        grid.append(row)
    grid_faces(p, grid, na, "hair", closed=False, outward=lambda q: (q.x - hc.x, q.y - hc.y - 0.05, -0.25))
    # the underside, back under the chin, so the beard is solid from below and from the side
    under_row = []
    for ci, a in enumerate(angles):
        q_bot = Vector(p.b.verts[grid[-1][ci]])
        q_in = Vector((hc.x + (q_bot.x - hc.x) * 0.7, min(q_bot.y + 0.035 + 0.25 * bd["length"], hc.y - 0.02), max(J["neck"].z + 0.01, q_bot.z + 0.02)))
        under_row.append(p.b.v(tuple(q_in), col_scale(linear(cfg["hair"]), 0.6)))
    grid_faces(p, [grid[-1], under_row], na, "hair", closed=False, outward=lambda q: (0, 0.3, -1))
    X = p.verts(start)
    W = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        u = max(0.0, min(1.0, (H["c"][2] - H["r"][2] * 0.9 - x[2]) / 0.08))
        W[i, BI["head"]] = 1.0 - 0.35 * u
        W[i, BI["neck"]] = 0.35 * u
    p.set_weights(start, W)
    _moustache(p, H, cfg, bd, hcol, seed)


def _moustache(p, H, cfg, bd, hcol, seed):
    """Over the upper lip, from one corner of the mouth to the other, its ends falling past the
    corners into the beard; a little parted under the nose."""
    hc = Vector(H["c"])
    pts, radii, W = [], [], []
    full = 1.0 if bd["length"] > 0.03 else 0.8
    for a_deg, phi_deg, w in ((-31, 125, 0.55), (-25, 119, 0.9), (-15, 115.5, 1.0), (-5, 114.5, 0.85), (5, 114.5, 0.85), (15, 115.5, 1.0), (25, 119, 0.9), (31, 125, 0.55)):
        a, phi = math.radians(a_deg), math.radians(phi_deg)
        d = _head_dir(phi, a)
        pts.append(hc + d * (_skull_radius(H, phi, a) + 0.0035))
        radii.append((0.0042 * w * full, 0.0058 * w * full))
        W.append(wrow(head=1.0))
    col = lambda q: hcol(q, 0.15)
    tube(p, pts, radii, 5, col, "hair", W, up=(0, -1, 0), cap_end=False)


# ----- head bands -----------------------------------------------------------------------------------


def head_cover(p, H, body, P, PW, cfg, sm):
    """A narrow band of plain woven cloth round the head (some men), lying on the hair: the hair is
    pressed under it and shows above and below it at the temples, over the ears and at the nape; in
    front it crosses the forehead at the hairline. It is one unbroken strip all the way round, with no
    lock over it; its ends are knotted flat behind, a low swelling of the strip itself, so that
    nothing hangs from it or stands up above or below it (CONTRIBUTING section 3)."""
    kind = cfg.get("head", "none")
    if kind not in ("band", "band_slim"):
        return
    slim = kind == "band_slim"
    spec = _hair_spec(cfg)
    hc = Vector(H["c"])
    col = cloth_col(cfg["head_col"], 11.0)
    edge_col = col_scale(linear(cfg["head_col"]), 0.8)
    na = 28
    angles = [-math.pi + 2 * math.pi * k / na for k in range(na)]
    half_phi = _band_half(slim)
    proud = 0.0045 if not slim else 0.0035
    profile = ((1.0, 0.0025), (0.5, proud), (-0.5, proud), (-1.0, 0.0025))
    # the flat knot behind, a little to the figure's right of the middle
    a_knot = math.radians(158.0)

    def surface(phi, a):
        """The hair's outer surface where the band lies (or the skin where there is no hair)."""
        r = _skull_radius(H, phi, a)
        # as far down as the longest lock tips reach, so that no tip shows through the band where it
        # crosses the hairline at the temples
        rim = _rim(spec, a) + math.radians(_smooth_table(math.degrees(abs(_wrap(a))), spec["tips"]))
        cover = smoothstep(rim + math.radians(2), rim - math.radians(4), phi)
        return r + _hair_thick(spec, phi, a) * cover

    start = p.mark()
    rings = []
    for pi_idx, (dv, dr) in enumerate(profile):
        ring = []
        for k, a in enumerate(angles):
            knot = 0.0 if slim else math.exp(-((_wrap(a - a_knot) / 0.2) ** 2))
            phi = _band_phi(a, slim) + dv * half_phi * (1.0 + 0.2 * knot)
            # the weave's slight folds only ever lift the band off the hair, never sink it in
            fold = (0.0015 if not slim else 0.001) * (0.5 + 0.5 * math.sin(a * 5.0 + dv * 2.5))
            lift = 0.004 * knot * (1.0 - 0.6 * abs(dv))
            pt = hc + _head_dir(phi, a) * (surface(phi, a) + dr + fold + lift)
            cc = col(pt)
            if pi_idx in (0, 3):
                cc = col_mix(cc, edge_col, 0.45)
            elif knot > 0.3:
                cc = col_mix(cc, edge_col, 0.3 * knot)
            vid = p.b.v(tuple(pt), cc)
            p.uv[vid] = atlas_uv("band", k / na, 0.5 - 0.45 * dv)
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, na, "garment", closed=True, outward=lambda q: tuple(q - hc))
    p.set_weights(start, np.tile(np.eye(NB)[BI["head"]], (len(p.b.verts) - start, 1)))


def built_feet(p):
    """The feet as `limbs` built them: every vertex of a skin face below 6 cm."""
    ids = {i for idx, mat, _uv, _s, _c in p.b.faces if mat == "skin" for i in idx}
    return np.array([tuple(p.b.verts[i]) for i in sorted(ids) if p.b.verts[i].z < 0.06])


def sandals(p, SV, zone, body, P, PW, feet=None):
    """A plain sole under each foot. The sole is measured on the base body's foot (`SV`), or on the
    feet as built (`feet`, from `built_feet`): the Nephilim's feet are thickened by their bulk and
    stand wider than the base body's, and a sole measured on the base body lay half beside the foot,
    to its inner side (docs/progress.md R14; step 26g)."""
    for side in ("_l", "_r"):
        J = body["joints"]
        if feet is not None:
            F = feet[(feet[:, 0] > 0) == (side == "_l")]
        else:
            sel = np.array([z == "leg" for z in zone]) & (SV[:, 2] < 0.06) & ((SV[:, 0] > 0) == (side == "_l"))
            F = SV[sel]
        if not len(F):
            continue
        heel_y, toe_y = F[:, 1].max(), F[:, 1].min()
        if feet is not None:
            # under the foot as built: the middle of its width, a few millimetres over each side
            xm = float(F[:, 0].min() + F[:, 0].max()) / 2
            hw = float(F[:, 0].max() - F[:, 0].min()) / 2 + 0.004
        else:
            xm = float(np.median(F[:, 0]))
            hw = float(np.percentile(np.abs(F[:, 0] - xm), 90)) + 0.008
        start = p.mark()
        col = linear("sandal")
        pts = []
        for y, wf in ((heel_y + 0.008, 0.75), ((heel_y + toe_y) / 2, 1.0), (toe_y - 0.006, 0.8)):
            pts.append([(xm - hw * wf, y), (xm + hw * wf, y)])
        rows = []
        for z in (-0.002, 0.012):
            row = []
            for (a, b) in pts:
                row.append(p.b.v((a[0], a[1], z), col))
                row.append(p.b.v((b[0], b[1], z), col))
            rows.append(row)
        lo, hi = rows
        for k in range(2):
            i0, i1 = 2 * k, 2 * k + 2
            p.b.face([hi[i0], hi[i0 + 1], hi[i1 + 1], hi[i1]], "hide", smooth=False)
            p.b.face([lo[i1], lo[i1 + 1], lo[i0 + 1], lo[i0]], "hide", smooth=False)
        ring = [0, 2, 4, 5, 3, 1]
        for k in range(6):
            a, b = ring[k], ring[(k + 1) % 6]
            p.b.face([lo[a], lo[b], hi[b], hi[a]], "hide", smooth=False)
        # a thong strap from between the toes to both sides of the ankle (a V, never across the foot)
        toe = Vector((xm, toe_y + 0.05, 0.03))
        for sx in (-1, 1):
            ank = Vector((xm + sx * hw * 0.95, heel_y - 0.05, 0.05))
            p.b.sweep([toe, toe.lerp(ank, 0.5) + Vector((0, 0, 0.015)), ank], ring_profile(lambda i, s_: 0.0055, 4, 1.0), "hide", col, cap0=False, cap1=False)
        X = p.verts(start)
        p.set_weights(start, nearest_weights(X, P, PW, allowed=("foot" + side, "toe" + side)))


def orient_from(p, fstart, centre):
    """Turn the faces added since `fstart` so they face away from `centre` (closed convex parts)."""
    c = Vector(centre)
    for n in range(fstart, len(p.b.faces)):
        idx, mat, uvs, smooth, cols = p.b.faces[n]
        pts = [p.b.verts[i] for i in idx]
        nrm = Vector((0, 0, 0))
        for k in range(1, len(pts) - 1):
            nrm += (pts[k] - pts[0]).cross(pts[k + 1] - pts[0])
        cen = sum(pts, Vector()) / len(pts)
        if nrm.dot(cen - c) < 0:
            p.b.faces[n] = (tuple(reversed(idx)), mat, tuple(reversed(uvs)), smooth, None if cols is None else tuple(reversed(cols)))


# ----- one figure ------------------------------------------------------------------------------------


def figure_cut(body, cfg):
    """Where the garment ends: hem height and sleeve end (s along the arm: 0 shoulder, 1 elbow, 2 wrist)."""
    J = body["joints"]
    knee, ankle = J["shin_l"].z, J["foot_l"].z
    male = cfg["sex"] == "male"
    hem = cfg.get("hem", "calf" if male else "ankle")
    hem_z = {"calf": ankle + (knee - ankle) * 0.4, "ankle": ankle * 0.8, "knee": knee - 0.03}[hem]
    sleeve_s = cfg.get("sleeve_s", 1.15 if male else 1.5)
    return {
        "hem_z": hem_z,
        "sleeve_s": sleeve_s,
        "sleeve_t": sleeve_s - 1.0,
        "sleeve_overlap": 0.12,
        "collar_drop": 0.05,
        "limb_ratio": 0.22,
    }


def build_parts(name):
    """Everything of one figure in its rest pose: a Parts (geometry and weights) and its joints."""
    cfg = dict(FIGURES[name])
    cfg["name"] = name
    male = cfg["sex"] == "male"
    body = fit_body(cfg["sex"], cfg["height"], cfg["wide"], cfg["deep"], cfg.get("bulk", 0.0), cfg.get("bulk", 0.0) > 0)
    J = body["joints"]
    cut = figure_cut(body, cfg)
    P, PW = dense_points(body["V"], body["F"], body["W"])
    SV, SF, SW, zone = shown_body(body, cut)
    SN = vertex_normals(SV, SF)
    p = Parts()
    hc, hr = head_frame(SV, zone, body)
    # the base head is replaced by our own (a face with brow, nose, cheeks and jaw); its neck stays
    # the base body's head and neck are replaced by ours (one smooth surface); hands and feet stay
    # the base body's limbs are angular at this resolution: arms, hands, lower legs and feet are
    # rebuilt round below, measured on the base body (decision of the third figure pass)
    keep_face = []
    used = sorted({i for f in keep_face for i in f})
    remap = {o: n for n, o in enumerate(used)}
    skin = linear(cfg["skin"])
    rng = rng_for(name + "skin")
    seed = rng.random() * 10
    start = p.mark()
    for o in used:
        q = SV[o]
        t = 0.5 + 0.5 * n3(Vector(q * 12.0), 1.0, seed)
        p.b.v(tuple(q), col_mix(col_scale(skin, 0.9), skin, t))
    for f in keep_face:
        p.b.face([start + remap[i] for i in f], "skin")
    p.set_weights(start, SW[used])
    # the head: the CC0 head base mesh of the same author (decision 80), in the base body's own space,
    # scaled with the body; one face for all (the male mesh for men, the female mesh for women)
    H = fit_head(cfg, body)
    hc, hr = H["c"], H["r"]
    limbs(p, body, P, PW, cfg, cut, skin, seed)
    start = p.mark()
    for i, q in enumerate(H["V"]):
        t = 0.5 + 0.5 * n3(Vector(q * 12.0), 1.0, seed)
        p.b.v(tuple(q), col_scale(col_mix(col_scale(skin, 0.93), skin, t), H["shade"][i]))
    for f in H["F"]:
        p.b.face([start + i for i in f], "skin")
    p.set_weights(start, H["W"])
    sm, levels, hip, armpit = tunic(p, body, P, PW, cfg, cut)
    waist = (J["hips"].z + J["spine"].z) / 2 + 0.02
    sash(p, body, P, PW, cfg, sm, waist, cfg.get("sash_h", 0.11 if male else 0.085))
    if cfg.get("apron"):
        apron(p, body, P, PW, cfg, sm, waist, cut, hip, armpit)
    if cut["sleeve_s"] > 0.05:
        for side in ("_l", "_r"):
            sleeve(p, body, P, PW, cfg, side, cut["sleeve_t"])
    hair_and_beard(p, H, body, P, PW, cfg, sm)
    head_cover(p, H, body, P, PW, cfg, sm)
    fs = len(p.b.faces)
    # the Nephilim (the only figures with bulk) take their soles from the feet as built; everyone
    # else's are measured as before, so that their files stay as they are
    sandals(p, SV, zone, body, P, PW, built_feet(p) if cfg.get("bulk") else None)
    # each sole is a closed box: face away from its own middle
    sole_faces = list(range(fs, len(p.b.faces)))
    half = len(sole_faces) // 2
    for part in (sole_faces[:half], sole_faces[half:]):
        if not part:
            continue
        ids = {i for n in part for i in p.b.faces[n][0]}
        cen = sum((p.b.verts[i] for i in ids), Vector()) / len(ids)
        for n in part:
            idx, mat, uvs, smooth, cols = p.b.faces[n]
            pts = [p.b.verts[i] for i in idx]
            nrm = Vector((0, 0, 0))
            for k in range(1, len(pts) - 1):
                nrm += (pts[k] - pts[0]).cross(pts[k + 1] - pts[0])
            fc = sum(pts, Vector()) / len(pts)
            if nrm.dot(fc - cen) < 0:
                p.b.faces[n] = (tuple(reversed(idx)), mat, tuple(reversed(uvs)), smooth, cols)
    return p, body, cfg


def make_armature(joints, name="figure_rig", bones=None):
    """The figure's armature: every joint of `BONES`, or only those named in `bones` (`bones_of`)."""
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for b, parent in BONES:
        if bones is not None and b not in bones:
            continue
        eb = arm.edit_bones.new(b)
        h = Vector(joints[b])
        eb.head = h
        eb.tail = h + Vector((0.0, 0.0, 0.05))
        eb.roll = 0.0
        eb.use_connect = False
        if parent:
            eb.parent = arm.edit_bones[parent]
        eb.use_deform = b not in NO_WEIGHT
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def to_skinned_object(p, name, rig):
    apply_uvs(p)
    obj = p.b.to_object(name, 85.0)  # smooth: no hard facet edges on skin or cloth
    W = np.array(p.W)
    # every vertex follows some joint: one left without weight takes its nearest weighted neighbour's
    X = np.array([tuple(v) for v in p.b.verts])
    empty = W.sum(axis=1) < 1e-6
    if np.any(empty):
        donors = np.nonzero(~empty)[0]
        for i in np.nonzero(empty)[0]:
            j = donors[np.argmin(np.linalg.norm(X[donors] - X[i], axis=1))]
            W[i] = W[j]
    W = limit4(W)
    groups = {}
    for j, b in enumerate(BONE_NAMES):
        if b in NO_WEIGHT or b not in rig.data.bones:
            continue
        groups[j] = obj.vertex_groups.new(name=b)
    for i in range(len(W)):
        for j in np.nonzero(W[i] > 1e-4)[0]:
            if int(j) in groups:
                groups[int(j)].add([i], float(W[i, j]), "REPLACE")
    obj.parent = rig
    m = obj.modifiers.new("skeleton", "ARMATURE")
    m.object = rig
    return obj


def lod_object(obj, rig, target_tris, max_tris=None):
    """A low-detail copy by collapsing edges (keeps weights, colours and the outline). With `max_tris`,
    a body with long hair down the back keeps the curve of its back under it (`lod_back_under_hair`)."""
    tris = sum(len(pl.vertices) - 2 for pl in obj.data.polygons)
    cp = obj.copy()
    cp.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(cp)
    for m in list(cp.modifiers):
        cp.modifiers.remove(m)
    dm = cp.modifiers.new("lod", "DECIMATE")
    dm.decimate_type = "COLLAPSE"
    dm.ratio = target_tris / tris
    dm.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(cp.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    # the collapse can leave a face twice over the same three corners (where the two layers of a thin
    # garment edge fold onto each other): those copies are removed here, not by the exporter's warning
    me.validate(verbose=False)
    cp.modifiers.remove(dm)
    cp.data = me
    cp.name = obj.name + "_lod1"
    cp.parent = rig
    if max_tris:
        lod_back_under_hair(cp, obj, max_tris)
    am = cp.modifiers.new("skeleton", "ARMATURE")
    am.object = rig
    return cp


def _weights_at(me, names, tree, faces, co):
    """The vertex weights (by joint name) at the nearest point to `co` on the given faces of a mesh,
    the corners' weights mixed by where that point lies."""
    from mathutils.interpolate import poly_3d_calc

    hit = tree.find_nearest(co)
    pl = faces[hit[2]]
    share = poly_3d_calc([me.vertices[k].co for k in pl.vertices], hit[0])
    w = {}
    for k, s in zip(pl.vertices, share):
        for g in me.vertices[k].groups:
            if g.weight > 0:
                w[names[g.group]] = w.get(names[g.group], 0.0) + s * g.weight
    return w


def lod_back_under_hair(cp, full, max_tris):
    """A low-detail body keeps the curve of its back under long hair (step 26j).

    The collapse leaves the back of a low-detail body one large triangle or two, from the shoulders down
    to the hips; when the figure stoops, their middle cuts some 6 cm under the full body's curve, and the
    hair, which follows the back as on the full body, stands off above it. So each of those triangles
    under the hair down the back gets one corner more, in its middle (it lies in the triangle's plane, so
    the body at rest keeps its shape), which follows the joints the full body's cloth at that place
    follows. Two triangles more for each, within `max_tris`."""
    me = cp.data
    names = {g.index: g.name for g in cp.vertex_groups}
    if HAIR_LOW not in names.values():
        return
    mats = [m.name if m else "" for m in me.materials]
    cloth = [pl for pl in me.polygons if mats[pl.material_index] not in ("hair", "skin")]
    tree = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [list(pl.vertices) for pl in cloth])
    low = {}
    hair_verts = {i for pl in me.polygons if mats[pl.material_index] == "hair" for i in pl.vertices}
    for i in sorted(hair_verts):
        v = me.vertices[i]
        w = {names[g.group]: g.weight for g in v.groups}
        # the hair lying down the back (it follows `hair_low` and the chest more than the head), behind the body's middle
        if w.get(HAIR_LOW, 0.0) > 0 and w.get(HAIR_LOW, 0.0) + w.get("chest", 0.0) >= 0.5 and v.co.y > 0:
            fi = cloth[tree.find_nearest(v.co)[2]].index
            low[fi] = min(low.get(fi, v.co.z), v.co.z)
    # where there is not room for all of them, those under the hair's free end first
    room = (max_tris - triangles(cp)) // 2
    under = sorted(low, key=lambda f: (low[f], f))[:max(0, room)]
    if not under:
        return
    fm = full.data
    fnames = {g.index: g.name for g in full.vertex_groups}
    fmats = [m.name if m else "" for m in fm.materials]
    fcloth = [pl for pl in fm.polygons if fmats[pl.material_index] not in ("hair", "skin")]
    ftree = BVHTree.FromPolygons([v.co.copy() for v in fm.vertices], [list(pl.vertices) for pl in fcloth])
    gi = {g.name: g.index for g in cp.vertex_groups}
    # the shading stays as it was: each corner keeps its normal, and a new corner gets the normal the
    # triangle had in its middle (the mean of its corners'), so the light across it is unchanged
    before = {(pl.index, me.loops[li].vertex_index): me.corner_normals[li].vector.copy()
              for pl in me.polygons for li in pl.loop_indices}
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    f_tag = bm.faces.layers.int.new("lod_face")
    v_tag = bm.verts.layers.int.new("lod_vert")
    for f in bm.faces:
        f[f_tag] = f.index
    for v in bm.verts:
        v[v_tag] = v.index
    dl = bm.verts.layers.deform.verify()
    res = bmesh.ops.poke(bm, faces=[bm.faces[f] for f in sorted(under)], center_mode="MEAN")
    for v in res["verts"]:
        v[v_tag] = -1
        w = _weights_at(fm, fnames, ftree, fcloth, v.co)
        top = sorted(w.items(), key=lambda e: (-e[1], e[0]))[:4]
        total = sum(x for _, x in top)
        v[dl].clear()
        for n, x in top:
            v[dl][gi[n]] = x / total
    bm.to_mesh(me)
    bm.free()
    me.update()
    faces_of = me.attributes["lod_face"].data
    verts_of = me.attributes["lod_vert"].data
    normals = []
    for pl in me.polygons:
        of = faces_of[pl.index].value
        for li in pl.loop_indices:
            ov = verts_of[me.loops[li].vertex_index].value
            if ov >= 0:
                normals.append(before[(of, ov)])
            else:
                mean = sum((n for (f, _), n in before.items() if f == of), Vector())
                normals.append(mean.normalized())
    me.attributes.remove(me.attributes["lod_face"])
    me.attributes.remove(me.attributes["lod_vert"])
    me.normals_split_custom_set([tuple(n) for n in normals])
    me.update()


def triangles(obj):
    return sum(len(pl.vertices) - 2 for pl in obj.data.polygons)


def export_skinned(objs, rig, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_image_format="NONE",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        export_morph=False,
        export_skins=True,
        export_def_bones=False,
        export_influence_nb=4,
        export_copyright="Project Tevah",
        export_loglevel=-1,
    )
