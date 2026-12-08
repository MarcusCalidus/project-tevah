"""The eight members of Noah's household as skinned figures, one shared skeleton and one set of moves.

Decision 61 (2026-12-05): the figures stand on a free base body with a skeleton, and everything a
person wears is built here by our own script. The base is "Human Basemeshes" by pistachio
(OpenGameArt, CC0; see `figures_base.py`). Of it the figures keep only what a garment leaves free:
head and neck, forearms and hands, the lower legs and feet. The hidden parts are deleted. Hands and
feet are simplified to the detail the game's camera can show, and the head is smoothed once.

Clothing is a game assumption (docs/history-notes.md, B4; decision 22): plain long garments. Men wear
a loose tunic to the calf or knee with short or elbow sleeves, a wide cloth sash, often a tailored
sleeveless vest or draped diagonal shoulder shawl, a beard, sandals, and natural bare hair or a
clearly visible woven cloth headband (no full head wraps). Women wear an ankle-length dress with a
sash, layered with a shoulder shawl, tailored overdress or waist overwrap, and natural open flowing
hair (no veils or head coverings; some wear a slim plain headband). Colours are plain earth, plant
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
]
BONE_NAMES = [b for b, _p in BONES]
PARENT = dict(BONES)
NB = len(BONES)
BI = {b: i for i, b in enumerate(BONE_NAMES)}
# bones that carry no weight: joints for props and for the whole body's motion
NO_WEIGHT = {"root", "load", "grip_l", "grip_r"}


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
            tb = 0.0 if b in ("head", "neck") else 1.0
            p.x *= 1.0 + (wide - 1.0) * tb
            p.y *= 1.0 + (deep - 1.0) * tb
            dst[b] = p
    joints["root"] = Vector((0, 0, 0))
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
# skin, hair, garment, sash, head covering. Everything about how they look is a game assumption
# (none of it is stated in the account); the "To check" list of the report names each choice.
FIGURES = {
    "noah": dict(sex="male", height=1.72, wide=1.06, deep=1.04, skin="skin_middle", hair="hair_grey", hair_style="full", beard="long",
                 sleeve_s=0.66, garment="cloth_flax", trim="cloth_earth", sash="cloth_earth", head="band", head_col="cloth_brown",
                 age=1.0, vest="cloth_walnut", vest_belted=True),
    "shem": dict(sex="male", height=1.73, wide=1.0, deep=1.0, skin="skin_olive", hair="hair_dark", hair_style="full", beard="full",
                 sleeve_s=0.66, garment="cloth_olive", trim="cloth_dark", sash="cloth_walnut", head="band", head_col="cloth_undyed",
                 age=0.0, shawl="cloth_wheat", shawl_side="l"),
    "ham": dict(sex="male", height=1.70, wide=1.10, deep=1.08, skin="skin_deep", hair="hair_black", hair_style="curly", beard="full",
                sleeve_s=0.62, garment="cloth_madder", trim="cloth_dark", sash="cloth_dark", head="none", head_col="cloth_earth",
                age=0.0, shawl="cloth_ochre", shawl_side="r"),
    "japheth": dict(sex="male", height=1.74, wide=0.95, deep=0.96, skin="skin_light", hair="hair_auburn", hair_style="full", beard="full",
                    sleeve_s=0.66, garment="cloth_ochre", trim="cloth_brown", sash="cloth_walnut", head="none", head_col="cloth_olive",
                    age=0.0, vest="cloth_brown", vest_belted=True),
    "noah_wife": dict(sex="female", height=1.60, wide=1.03, deep=1.03, skin="skin_middle", hair="hair_grey_dark", hair_style="shoulder",
                      sleeve_s=0.64, garment="cloth_wheat", trim="cloth_brown", sash="cloth_walnut", head="band_slim", head_col="cloth_undyed",
                      age=1.0, shawl="cloth_brown_light", shawl_side="l"),
    "shem_wife": dict(sex="female", height=1.61, wide=0.95, deep=0.96, skin="skin_tan", hair="hair_brown", hair_style="long",
                      sleeve_s=0.70, garment="cloth_sage", trim="cloth_olive", sash="cloth_earth", head="none", head_col="cloth_flax",
                      age=0.0, overwrap="cloth_flax"),
    "ham_wife": dict(sex="female", height=1.58, wide=1.05, deep=1.04, skin="skin_warm", hair="hair_black", hair_style="wavy",
                     sleeve_s=0.64, garment="cloth_madder_light", trim="cloth_walnut", sash="cloth_ochre", head="band_slim", head_col="cloth_ochre",
                     age=0.0, vest="cloth_walnut", vest_belted=True),
    "japheth_wife": dict(sex="female", height=1.64, wide=0.94, deep=0.95, skin="skin_light", hair="hair_blonde", hair_style="long",
                         sleeve_s=0.64, garment="cloth_teal_dull", trim="cloth_dark", sash="cloth_earth", head="none", head_col="cloth_olive",
                         age=0.0, shawl="cloth_wheat", shawl_side="r"),
}
# The people of the settlements (decision 77): the same body, head and garment scripts with other
# parameters; plainer and a little duller than the family; some men in a short tunic for work, some
# with a visible headband; women with open hair (no veils).
VILLAGERS = {
    "smith": dict(sex="male", height=1.7, wide=1.12, deep=1.08, skin="skin_warm", hair="hair_dark", hair_style="full", beard="short",
                  hem="knee", sleeve_s=0.52, garment="cloth_bark", sash="leather", head="none", head_col="cloth_dun",
                  apron=True, apron_col="leather"),
    "man_a": dict(sex="male", height=1.68, wide=1.0, deep=1.0, skin="skin_tan", hair="hair_brown", hair_style="full", beard="full",
                  hem="knee", sleeve_s=0.56, garment="cloth_dun", trim="cloth_bark", sash="cloth_bark", head="none", head_col="cloth_dun"),
    "man_b": dict(sex="male", height=1.71, wide=0.96, deep=0.96, skin="skin_deep", hair="hair_black", hair_style="curly", beard="short",
                  sleeve_s=0.66, garment="cloth_ash", trim="cloth_bark", sash="cloth_dye_red", head="band", head_col="cloth_sand",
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
    "woman_a": dict(sex="female", height=1.59, wide=1.0, deep=1.0, skin="skin_olive", hair="hair_dark", hair_style="shoulder",
                    sleeve_s=0.64, garment="cloth_ash", trim="cloth_bark", sash="cloth_bark", head="none", head_col="cloth_dun",
                    overwrap="cloth_dun"),
    "woman_b": dict(sex="female", height=1.62, wide=0.95, deep=0.95, skin="skin_deep", hair="hair_black", hair_style="wavy",
                    sleeve_s=0.64, garment="cloth_rust_dull", trim="cloth_bark", sash="cloth_dye_ochre", head="band_slim", head_col="cloth_sand"),
    "woman_c": dict(sex="female", height=1.57, wide=1.06, deep=1.04, skin="skin_light", hair="hair_brown", hair_style="long",
                    sleeve_s=0.64, garment="cloth_moss", trim="cloth_bark", sash="cloth_dun", head="none", head_col="cloth_bark",
                    shawl="cloth_sand", shawl_side="l"),
    "woman_d": dict(sex="female", height=1.6, wide=0.98, deep=0.98, skin="skin_tan", hair="hair_grey_dark", hair_style="shoulder",
                    sleeve_s=0.66, garment="cloth_sand", trim="cloth_bark", sash="cloth_dye_red", head="band_slim", head_col="cloth_bark",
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
         "veil": (0.0, 0.68, 0.5, 1.0), "wrap": (0.5, 0.68, 1.0, 1.0)}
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
    """Faces whose corners all lie in the atlas get atlas UVs (wrapping round where a ring closes)."""
    for n, (idx, mat, uvs, smooth, cols) in enumerate(p.b.faces):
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


def vest(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A tailored sleeveless vest / open over-tunic hugging the sloped shoulders and draping down
    the front with smooth curved lapel edges (zero boxy corners). When `vest_belted` is True, it
    cinches neatly at the waist under the sash; otherwise it hangs open to below the knee."""
    J = body["joints"]
    male = cfg["sex"] == "male"
    belted = cfg.get("vest_belted", True)
    knee = J["shin_l"].z
    hem = max(cut["hem_z"] + 0.08, (waist_z - 0.24) if belted else (knee - 0.10))
    col = cloth_col(cfg["vest"], 17.0)
    edge_col = col_scale(linear(cfg["vest"]), 0.78)
    z_top = collar - 0.013
    z_sh = J["upper_arm_l"].z + 0.036
    z_ch = J["upper_arm_l"].z - 0.020
    # Match tunic's own vertical heights closely so vest deforms in lockstep with tunic (zero poke-through).
    zs = [hem, (hem + waist_z) * 0.5, waist_z, J["spine"].z + 0.03, armpit, z_ch, z_sh, z_top]
    # Angular sweep from right front lapel around the back to left front lapel (continuous, smooth).
    n_cols = 11
    start = p.mark()
    rings = []
    for ri, z in enumerate(zs):
        # Smooth V-shaped front opening wider near the collar and gently angled down to the hem.
        t_up = smoothstep(waist_z, z_top, z)
        open_half = math.radians(19.0 + 13.0 * t_up)
        # Front is at -pi/2 (3*pi/2). Sweep from -pi/2 + open_half around +x, +y, -x to 3*pi/2 - open_half.
        a_start = -math.pi / 2 + open_half
        a_end = 3 * math.pi / 2 - open_half
        ease = 0.021 if (belted and abs(z - waist_z) < 0.03) else (0.024 if z < armpit else (0.016 if ri >= len(zs) - 2 else 0.020))
        ring = []
        for ci in range(n_cols):
            u = ci / (n_cols - 1)
            ang = a_start + (a_end - a_start) * u
            x, y = _tunic_point(sm, z, ang, ease=ease)
            zz = z
            # Follow the tunic's natural shoulder slope and collar dip smoothly.
            side_amt = abs(math.cos(ang))
            front_amt = max(0.0, -math.sin(ang))
            if ri == len(zs) - 1:
                zz -= (0.036 if not male else 0.030) * (front_amt ** 1.4) + 0.008 * max(0.0, math.sin(ang))
            elif ri == len(zs) - 2:
                zz -= 0.022 * (side_amt ** 1.6) + 0.012 * (front_amt ** 2)
            elif ri == len(zs) - 3:
                zz -= 0.010 * (side_amt ** 2)
            elif ri == 0:
                # Slightly rounded front bottom corners on the vest hem
                zz += 0.018 * (front_amt ** 2) + 0.010 * n3(Vector((math.cos(ang) * 2, math.sin(ang) * 2, 1.0)), 1.0, 9.0)
            pt = (x, y, zz)
            cc = col(pt)
            if ci in (0, n_cols - 1) or ri == 0:
                cc = col_mix(cc, edge_col, 0.45)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", (ang % (2 * math.pi)) / (2 * math.pi), tunic_v(zz, cut["hem_z"], waist_z, armpit, collar))
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, n_cols, "garment", closed=False, outward=lambda q: (q.x, q.y - float(sm[0][1][1]), 0.0))
    X = p.verts(start)
    p.set_weights(start, garment_weights(X, body, P, PW, hip, J["thigh_l"].z - 0.1, hem, armpit))


def shawl(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A plain woven cloth shawl draped diagonally over one shoulder, sweeping across the chest and
    back down to the opposite hip where it tucks cleanly under the waist sash. Strictly diagonal
    (about 40-45 degrees) so it never forms a perpendicular cross with the sash."""
    J = body["joints"]
    sgn = 1.0 if cfg.get("shawl_side", "l") == "l" else -1.0  # +1: left shoulder (+x) -> right hip (-x)
    col = cloth_col(cfg["shawl"], 23.0)
    edge_col = col_scale(linear(cfg["shawl"]), 0.80)
    z_sh = J["upper_arm_l"].z + 0.036
    z_bot = waist_z - 0.03
    # Sweep around the torso along a diagonal loop:
    # front waist (opposite side) -> front chest -> over the shoulder -> upper back -> back waist.
    n_along = 11
    n_across = 4
    # Parametric path (t in 0..1): 0 = front opposite hip, 0.5 = top of shoulder, 1.0 = back opposite hip
    start = p.mark()
    grid = []
    for i in range(n_along):
        t = i / (n_along - 1)
        # Smooth arch up over the shoulder at t=0.5 and back down to the opposite hip
        s = math.sin(math.pi * t)  # 0 at ends, 1 at shoulder top
        z_c = z_bot + (z_sh - z_bot) * (s ** 0.85)
        # Angle round the torso (0=+x left, -pi/2=front, pi/2=back, pi=-x right)
        if sgn > 0:
            # Start at right-front hip (-125 deg), sweep across front (-90) to left shoulder (0),
            # then across back (+90) to right-back hip (+125 deg).
            ang_c = math.radians(-128.0 + 256.0 * t)
        else:
            # Mirror: start at left-front hip (-52 deg), sweep across front (-90) to right shoulder (-180),
            # then across back (-270) to left-back hip (-308 deg).
            ang_c = math.radians(-52.0 - 256.0 * t)
        # Half-width of the draped woven shawl (generous over the shoulder and chest)
        hw = 0.068 + 0.024 * math.sin(math.pi * (t * 2.0 % 1.0))
        row = []
        for j in range(n_across):
            v = -1.0 + 2.0 * j / (n_across - 1)  # -1..+1 across the cloth strip
            # Offset across the strip perpendicular to the diagonal slope (mix of height and angle)
            dz = v * hw * (0.68 if abs(t - 0.5) > 0.12 else 0.15)
            dang = -sgn * v * (hw / 0.18) * (0.55 if abs(t - 0.5) > 0.12 else 1.25)
            z_pt = max(z_bot - 0.02, min(collar - 0.005, z_c + dz))
            ang_pt = ang_c + dang
            # Generous fold clearance on chest/back, snugger right over the shoulder top (no air gap)
            sh_top_f = max(0.0, 1.0 - abs(t - 0.5) / 0.18)
            fold_bulge = (0.022 - 0.008 * sh_top_f) + (0.008 - 0.003 * sh_top_f) * (1.0 - v * v) + 0.003 * math.cos(v * math.pi * 1.5)
            x, y = _tunic_point(sm, z_pt, ang_pt, ease=fold_bulge)
            # Over the top of the shoulder, rest snugly on the shoulder slope without floating
            zz = z_pt + 0.006 * (sh_top_f ** 1.4) * (1.0 - 0.30 * v * v)
            pt = (x, y, zz)
            cc = col(pt)
            if j in (0, n_across - 1):
                cc = col_mix(cc, edge_col, 0.35)
            vid = p.b.v(pt, cc)
            # Use tunic woven-linen atlas region (soft drape, no sash stripes)
            p.uv[vid] = atlas_uv("tunic", (0.15 + 0.7 * t) % 1.0, 0.25 + 0.35 * (0.5 + 0.5 * v))
            row.append(vid)
        grid.append(row)
    grid_faces(p, grid, n_across, "garment", closed=False, outward=lambda q: (q.x, q.y - float(sm[0][1][1]), 0.4))
    X = p.verts(start)
    p.set_weights(start, garment_weights(X, body, P, PW, hip, J["thigh_l"].z - 0.1, z_bot, armpit))


def overwrap(p, body, P, PW, cfg, cut, sm, hip, armpit, collar, waist_z, dirs, sides):
    """A contrasting woven overskirt/hip-wrap draped round the waist and hips of a woman's dress,
    falling to mid-calf with a soft diagonal overlapping front slit."""
    J = body["joints"]
    col = cloth_col(cfg["overwrap"], 29.0)
    edge_col = col_scale(linear(cfg["overwrap"]), 0.78)
    z_top = waist_z + 0.01
    z_bot = cut["hem_z"] + 0.18
    zs = [z_bot, z_bot + (z_top - z_bot) * 0.33, z_bot + (z_top - z_bot) * 0.67, z_top]
    n_cols = 13
    start = p.mark()
    rings = []
    for ri, z in enumerate(zs):
        t = (z_top - z) / max(1e-6, z_top - z_bot)  # 0 at waist, 1 at hem
        # Diagonal overlap opening in front, slightly offset to the left side
        a_start = math.radians(-68.0 + 18.0 * t)
        a_end = math.radians(274.0 - 10.0 * t)
        ring = []
        for ci in range(n_cols):
            u = ci / (n_cols - 1)
            ang = a_start + (a_end - a_start) * u
            ease = 0.023 + 0.010 * t + 0.005 * math.cos(5 * ang) * t
            x, y = _tunic_point(sm, z, ang, ease=ease)
            zz = z + (0.015 * math.sin(ang * 2.0) if ri == 0 else 0.0)
            pt = (x, y, zz)
            cc = col(pt)
            if ri == 0 or ci in (0, n_cols - 1):
                cc = col_mix(cc, edge_col, 0.4)
            vid = p.b.v(pt, cc)
            p.uv[vid] = atlas_uv("tunic", u, 0.05 + 0.45 * (1.0 - t))
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, n_cols, "garment", closed=False, outward=lambda q: (q.x, q.y - float(sm[0][1][1]), 0.0))
    X = p.verts(start)
    p.set_weights(start, garment_weights(X, body, P, PW, hip, J["thigh_l"].z - 0.1, z_bot, armpit))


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
    # Give extra clearance when wrapping over a belted vest, shawl tail, overwrap or apron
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
            sh + inward * 0.045 + Vector((0, 0, -0.012)),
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
            factors = (0.86, 0.98, 1.02, 1.04)
            r = r_base * factors[min(i, len(factors) - 1)]
        else:
            rel = AP - np.array(c)
            along = rel @ np.array(d)
            near = AP[np.abs(along) < 0.05]
            r_loc = float(np.median(np.linalg.norm((near - np.array(c)) - np.outer((near - np.array(c)) @ np.array(d), np.array(d)), axis=1))) + 0.018 if len(near) else r_base
            r = [r_base * 0.90, r_base * 1.0][i] if i < 2 else min(r_base * 1.05, r_loc)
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


# ----- hair, beards, head coverings, sandals ---------------------------------------------------------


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
    """A layer over the head's own faces (hair, a beard, a wrapped cloth): the faces whose corners are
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


def _band_phi(a, slim=False):
    """Natural headband polar angle around the head: sits cleanly across the upper forehead above
    the brow (a=0) for men, or slightly back on the crown hair for women's slim band, sloping
    smoothly down to the occiput."""
    ca = math.cos(a)  # +1 front, -1 back
    if slim:
        return math.radians(46.0 + 30.0 * (1.0 - ca) * 0.5)  # 46 deg front (on hair) -> 76 deg back
    return math.radians(56.0 + 30.0 * (1.0 - ca) * 0.5)  # 56 deg front (above brow) -> 86 deg back


def _hair_thickness(H, cfg, phi, a, seed):
    """Sculpted hair thickness at (phi, a) over the skull; gently indents under a headband so the
    band always stands proudly outside the hair and never gets swallowed by it."""
    male = cfg["sex"] == "male"
    style = cfg.get("hair_style", "full" if male else "shoulder")
    has_band = cfg.get("head") in ("band", "band_slim")
    slim = cfg.get("head") == "band_slim"
    ca = math.cos(a)
    base_t = {"full": 0.021, "curly": 0.027, "rough": 0.029, "shoulder": 0.020, "wavy": 0.024, "long": 0.021}.get(style, 0.021)
    # Fuller over the crown and back, sleeker at the front forehead so bare-headed men don't look capped
    brow_sleek = 1.0 - (0.34 if male and not has_band else 0.18) * smoothstep(0.35, 0.92, ca) * smoothstep(math.radians(28), math.radians(60), phi)
    t = base_t * (0.86 + 0.24 * max(0.0, -ca) + 0.08 * math.sin(phi)) * brow_sleek
    # Sculpted lock ridges / wave texture
    d = _head_dir(phi, a)
    if style == "curly":
        wave = 0.007 * (0.5 * math.sin(13 * a + 5 * phi) + 0.5 * n3(d * 5.0, 1.4, seed))
    elif style == "rough":
        wave = 0.010 * n3(d * 4.5, 1.6, seed) + 0.005 * math.sin(9 * a + 3 * phi)
    else:
        wave = 0.0035 * math.sin(11 * a + 1.5 * math.sin(2.5 * phi)) + 0.0025 * n3(d * 3.8, 1.2, seed)
    t += wave
    # Under a headband, real hair compresses neatly inward so the band reads cleanly outside
    if has_band:
        bp = _band_phi(a, slim=slim)
        hw = math.radians(11.0 if not slim else 7.0)
        dip = math.exp(-(((phi - bp) / hw) ** 2))
        t = max(0.005, t - (0.011 if not slim else 0.008) * dip)
    return t


def _hair_col_fn(cfg, seed):
    hair_col = linear(cfg["hair"])
    dark = col_scale(hair_col, 0.76)
    bright = col_scale(hair_col, 1.12)

    def hcol(q, groove=0.0):
        n = 0.5 + 0.5 * n3(Vector((q[0] * 24, q[1] * 24, q[2] * 24)), 1.0, seed)
        t = max(0.0, min(1.0, 0.45 + 0.4 * n + 0.25 * groove))
        return col_mix(dark, bright, t)

    return hcol


def _cap_fan(p, top_id, ring, mat):
    """Close a crown fan with guaranteed upward (+Z) outward winding."""
    na = len(ring)
    a0, a1, a2 = p.b.verts[top_id], p.b.verts[ring[0]], p.b.verts[ring[1]]
    up = (a1 - a0).cross(a2 - a0).z >= 0
    for k in range(na):
        k1 = (k + 1) % na
        p.b.face([top_id, ring[k], ring[k1]] if up else [top_id, ring[k1], ring[k]], mat)


def hair_and_beard(p, H, body, P, PW, cfg, sm):
    """Smooth parametric sculpted hair (natural full hair for men; open flowing hair for women
    draping cleanly over shoulders and upper back, zero veils) and smoothly contoured beards."""
    rng = rng_for(cfg["name"] + "hair")
    seed = rng.random() * 10.0
    hcol = _hair_col_fn(cfg, seed)
    male = cfg["sex"] == "male"
    style = cfg.get("hair_style", "full" if male else "shoulder")
    head_w = lambda n: np.tile(np.eye(NB)[BI["head"]], (n, 1))

    if male:
        _male_hair(p, H, cfg, hcol, seed, head_w)
        _male_beard(p, H, body, cfg, hcol, seed)
    else:
        _female_open_hair(p, H, body, cfg, sm, hcol, seed, style)


def _male_hair(p, H, cfg, hcol, seed, head_w):
    """Sculpted smooth-edged male hair cap with organic curved hairline, temples, and nape fullness."""
    hc = Vector(H["c"])
    na = 18
    fracs = (0.18, 0.38, 0.58, 0.78, 0.92, 1.0)
    angles = [-math.pi + 2 * math.pi * k / na for k in range(na)]

    def hairline_phi(a):
        aa = abs(a)
        # Natural full hairline: forehead (~64 deg) -> temple (~72 deg) -> over ears (~92 deg) -> nape (~124 deg)
        if aa < math.radians(42):
            u = aa / math.radians(42)
            return math.radians(64.0 + 7.0 * (u * u))
        if aa < math.radians(88):
            u = (aa - math.radians(42)) / math.radians(46)
            return math.radians(71.0 + 22.0 * smoothstep(0.0, 1.0, u))
        u = (aa - math.radians(88)) / math.radians(92)
        return math.radians(93.0 + 31.0 * smoothstep(0.0, 1.0, u))

    start = p.mark()
    r_top = _skull_radius(H, 0.01, 0.0) + _hair_thickness(H, cfg, 0.01, 0.0, seed) + 0.005
    top_pt = hc + Vector((0.0, 0.0, r_top))
    top_id = p.b.v(tuple(top_pt), hcol(top_pt, 0.35))
    rings = []
    for ri, frac in enumerate(fracs):
        is_rim = ri == len(fracs) - 1
        ring = []
        for a in angles:
            phi = hairline_phi(a) * frac
            r0 = _skull_radius(H, phi, a)
            if is_rim:
                off = -0.0025
            else:
                edge_taper = smoothstep(1.0, 0.78, frac)
                off = _hair_thickness(H, cfg, phi, a, seed) * (0.45 + 0.55 * edge_taper)
            d = _head_dir(phi, a)
            pt = hc + d * (r0 + off)
            groove = 0.5 * math.sin(11 * a + 1.5 * phi)
            ring.append(p.b.v(tuple(pt), hcol(pt, groove)))
        rings.append(ring)
    _cap_fan(p, top_id, rings[0], "hair")
    grid_faces(p, rings, na, "hair", closed=True, outward=lambda q: tuple(q - hc))
    p.set_weights(start, head_w(len(p.b.verts) - start))


def _female_open_hair(p, H, body, cfg, sm, hcol, seed, style):
    """Natural open flowing hair for women (no veil): a smoothly parted crown cap framing the face
    and cascading smoothly down around the neck, shoulders and upper back, with gentle tucked-in
    side framing and zero floating curtain flaps."""
    hc = Vector(H["c"])
    J = body["joints"]
    sh_z = J["upper_arm_l"].z + 0.032
    drop = {"shoulder": 0.14, "wavy": 0.19, "long": 0.28}.get(style, 0.19)
    z_end = sh_z - drop
    # Generous clearance over upper back & layered garments so tunic/shawl/vest never poke through
    back_pad = 0.048 if (cfg.get("shawl") or cfg.get("vest")) else 0.040

    # 1. Smooth parted crown cap covering the top of the head down to a natural flattering hairline
    na = 18
    angles = [-math.pi + 2 * math.pi * k / na for k in range(na)]

    def cap_phi(a):
        aa = abs(a)
        # Gentle soft center part across forehead (58 deg at part -> 66 deg above brows -> 84 deg at temples)
        if aa < math.radians(52):
            u = aa / math.radians(52)
            part_dip = 6.0 * math.sin(u * math.pi * 0.75)
            return math.radians(58.0 + part_dip + 22.0 * (u ** 1.4))
        return math.radians(84.0 + 16.0 * smoothstep(math.radians(52), math.pi, aa))

    start = p.mark()
    r_top = _skull_radius(H, 0.01, 0.0) + _hair_thickness(H, cfg, 0.01, 0.0, seed) + 0.005
    top_pt = hc + Vector((0.0, 0.0, r_top))
    top_id = p.b.v(tuple(top_pt), hcol(top_pt, 0.4))
    cap_rings = []
    for ri, frac in enumerate((0.20, 0.44, 0.70, 0.90, 1.0)):
        ring = []
        for a in angles:
            phi = cap_phi(a) * frac
            r0 = _skull_radius(H, phi, a)
            aa = abs(a)
            # Tuck cleanly into skin across the open forehead; behind temples keep full hair volume
            tuck_forehead = smoothstep(math.radians(58), math.radians(40), aa)
            base_off = _hair_thickness(H, cfg, phi, a, seed)
            if ri == 4:
                off = base_off * (1.0 - tuck_forehead) - 0.0025 * tuck_forehead
            else:
                off = base_off * (0.72 + 0.28 * (1.0 - tuck_forehead * frac))
            d = _head_dir(phi, a)
            pt = hc + d * (r0 + off)
            groove = 0.5 * math.sin(10 * a + 1.2 * phi)
            ring.append(p.b.v(tuple(pt), hcol(pt, groove)))
        cap_rings.append(ring)
    _cap_fan(p, top_id, cap_rings[0], "hair")
    grid_faces(p, cap_rings, na, "hair", closed=True, outward=lambda q: tuple(q - hc))
    p.set_weights(start, np.tile(np.eye(NB)[BI["head"]], (len(p.b.verts) - start, 1)))

    # 2. Flowing open hair curtain draping smoothly behind the ears and down over the shoulders/back
    # Start neatly behind the temples (a0=60 deg) so hair frames the face smoothly with zero far-side slivers
    a0 = math.radians(60.0)
    nu = 13
    curtain_angles = [a0 + (2 * math.pi - 2 * a0) * k / (nu - 1) for k in range(nu)]
    norm_a = [a - 2 * math.pi if a > math.pi else a for a in curtain_angles]

    start2 = p.mark()
    rows_s = [0.0, 0.22, 0.45, 0.70, 0.88, 1.0]
    wavy_amp = 0.011 if style == "wavy" else (0.008 if style == "long" else 0.006)
    grid = []
    anchors = []
    for a in norm_a:
        phi = cap_phi(a) * 0.90
        r0 = _skull_radius(H, phi, a)
        off = _hair_thickness(H, cfg, phi, a, seed) + 0.002
        anchors.append(hc + _head_dir(phi, a) * (r0 + off))

    for ri, s in enumerate(rows_s):
        row = []
        for ci, (a, q0) in enumerate(zip(norm_a, anchors)):
            edge_u = abs(2.0 * ci / (nu - 1) - 1.0)  # 1 at front temple edges, 0 at center back
            front_tress = edge_u ** 1.8
            # Front temple locks tuck gracefully back over the tops of the shoulders (zero far-side spikes)
            z_target = z_end + (drop * 0.76) * front_tress
            z = q0.z + (z_target - q0.z) * s
            # Sweep front edges cleanly backward over the shoulder tops so open hair drapes smoothly behind shoulders
            a_drape = a + math.copysign(math.radians(34.0) * smoothstep(0.10, 0.75, s) * front_tress, a)
            hx, hy = math.sin(a_drape), -math.cos(a_drape)
            ang_tunic = math.atan2(hy, hx) % (2 * math.pi)
            local_pad = back_pad * (1.0 - 0.50 * front_tress)
            tx, ty = _tunic_point(sm, min(z, J["neck"].z - 0.012), ang_tunic, ease=local_pad)
            # Back hair clears the shoulder blades early (no tunic poke-through); front edges hug closer to neck/shoulder
            t_back = smoothstep(0.06, 0.36, s)
            t_front = smoothstep(0.18, 0.65, s)
            t_sh = t_back * (1.0 - front_tress) + t_front * front_tress
            r_head = Vector((q0.x, q0.y))
            r_body = Vector((tx, ty))
            if front_tress > 0.25:
                r_body.x *= 1.0 - 0.30 * front_tress
                r_body.y += 0.018 * front_tress
            xy = r_head.lerp(r_body, t_sh)
            # Gentle organic wave along the hanging locks (damped on front edges so no sliver sticks out)
            wave_r = wavy_amp * math.sin(s * math.pi * 2.2 + ci * 1.1 + seed) * math.sin(s * math.pi) * (1.0 - 0.8 * front_tress)
            if style == "wavy":
                wave_r += 0.008 * math.sin(s * math.pi) * (1.0 - 0.85 * front_tress)
            xy += Vector((hx, hy)) * wave_r
            if ri == len(rows_s) - 1:
                z += 0.014 * math.sin(ci * 2.1 + seed) * (1.0 - 0.5 * front_tress)
                xy -= Vector((hx, hy)) * 0.008
            pt = Vector((xy.x, xy.y, z))
            groove = 0.65 * math.sin(ci * 1.7 + s * 2.2) - 0.22 * s
            row.append(p.b.v(tuple(pt), hcol(pt, groove)))
        grid.append(row)
    grid_faces(p, grid, nu, "hair", closed=False, outward=lambda q: (q.x - hc.x, q.y - hc.y, 0.08))
    X = p.verts(start2)
    W = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        t = max(0.0, min(1.0, (J["head"].z - x[2]) / max(0.06, J["head"].z - z_end)))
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
    p.set_weights(start2, W)


def _male_beard(p, H, body, cfg, hcol, seed):
    """Smoothly contoured sculpted beard & moustache fitted to the lower face via BVH (zero sawtooth)."""
    length = {"short": 0.014, "full": 0.032, "long": 0.072, "rough": 0.048, "none": -1.0}.get(cfg.get("beard", "none"), -1.0)
    if length < 0:
        return
    hc = Vector(H["c"])
    J = body["joints"]
    rough = cfg.get("rough", False)
    na = 13
    nr = 5
    a_max = math.radians(94.0)
    angles = [-a_max + 2 * a_max * k / (na - 1) for k in range(na)]

    def top_phi(a):
        # Smooth organic cheek & moustache line: sits neatly below nose at a=0, dips slightly at mouth
        # corners, then curves smoothly up along the cheeks to meet the sideburns!
        aa = abs(a)
        if aa < math.radians(26):
            # Moustache over upper lip
            u = aa / math.radians(26)
            return math.radians(107.0 + 4.0 * (u * u))
        if aa < math.radians(52):
            # Smooth cheek scoop beside mouth
            u = (aa - math.radians(26)) / math.radians(26)
            return math.radians(111.0 + 5.0 * math.sin(u * math.pi))
        # Sweeps up along jaw/sideburn toward ear
        u = (aa - math.radians(52)) / (a_max - math.radians(52))
        return math.radians(111.0 - 19.0 * smoothstep(0.0, 1.0, u))

    def bot_phi(a):
        aa = abs(a)
        return math.radians(156.0 - 24.0 * (aa / a_max) ** 1.6)

    start = p.mark()
    grid = []
    for ri in range(nr):
        v = ri / (nr - 1)  # 0 = upper cheek/moustache border, 1 = bottom under chin/beard tip
        row = []
        for ci, a in enumerate(angles):
            aa = abs(a)
            ca = max(0.0, math.cos(a))
            phi = top_phi(a) + (bot_phi(a) - top_phi(a)) * v
            r0 = _skull_radius(H, phi, a)
            # Edge tuck along the top border and far sideburn borders so beard merges seamlessly into skin
            edge_side = smoothstep(a_max, a_max * 0.72, aa)
            edge_top = smoothstep(0.0, 0.28, v)
            full_mask = edge_side * edge_top
            # Thick sculpted volume on chin & jaw, gently indented right around the mouth (v~0.25, |a|<20 deg)
            mouth_dip = math.exp(-((aa / math.radians(18)) ** 2)) * math.exp(-(((v - 0.28) / 0.14) ** 2))
            base_thick = (0.011 + 0.014 * ca * (v ** 0.7)) * full_mask
            base_thick += (0.008 * n3(_head_dir(phi, a) * 6.0, 1.5, seed + 2) if rough else 0.002 * math.sin(9 * a + 2 * v)) * full_mask
            base_thick = max(-0.0015, base_thick - 0.007 * mouth_dip)
            if ri == 0 or ci in (0, na - 1):
                base_thick = -0.0015
            d = _head_dir(phi, a)
            pt = hc + d * (r0 + base_thick)
            # Downward & slightly forward beard length projection: rounder jaw fullness for full beards,
            # dignified gentle taper for Noah's long patriarch beard
            chin_pow = 1.35 if length > 0.05 else 0.92
            chin_drop = (ca ** chin_pow) * (smoothstep(0.32, 1.0, v) ** 1.15)
            # Long patriarch beard tapers gracefully toward the bottom tip
            if length > 0.05 and v > 0.65:
                taper_x = 1.0 - 0.22 * smoothstep(0.65, 1.0, v) * (1.0 - 0.3 * ca)
                pt.x = hc.x + (pt.x - hc.x) * taper_x
            pt.y -= 0.22 * length * chin_drop
            pt.z -= length * chin_drop
            groove = 0.5 * math.sin(11 * a) - 0.2 * mouth_dip - 0.15 * v
            row.append(p.b.v(tuple(pt), hcol(pt, groove)))
        grid.append(row)
    grid_faces(p, grid, na, "hair", closed=False, outward=lambda q: (q.x - hc.x, q.y - hc.y - 0.05, -0.25))
    # Close the bottom underside back under the chin so the beard looks solid from below/36 deg
    if length >= 0.02:
        under_row = []
        for ci, a in enumerate(angles):
            q_bot = Vector(p.b.verts[grid[-1][ci]])
            pt_in = Vector((hc.x + (q_bot.x - hc.x) * 0.55, hc.y + 0.01, max(J["neck"].z - 0.01, q_bot.z + 0.025)))
            under_row.append(p.b.v(tuple(pt_in), col_scale(linear(cfg["hair"]), 0.62)))
        grid_faces(p, [grid[-1], under_row], na, "hair", closed=False, outward=lambda q: (0, 0, -1))
    X = p.verts(start)
    W = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        u = max(0.0, min(1.0, (H["c"][2] - H["r"][2] * 0.9 - x[2]) / 0.08))
        W[i, BI["head"]] = 1.0 - 0.35 * u
        W[i, BI["neck"]] = 0.35 * u
    p.set_weights(start, W)


def head_cover(p, H, body, P, PW, cfg, sm):
    """Clearly visible woven cloth headband (for some men, and a slimmer band for a few women with
    open hair). Built strictly OUTSIDE both skull and hair so it is never hidden beneath hair, with
    a neat flat folded knot tucked at the back-right (never protruding as side stubs)."""
    kind = cfg.get("head", "none")
    if kind not in ("band", "band_slim"):
        return
    slim = kind == "band_slim"
    hc = Vector(H["c"])
    rng = rng_for(cfg["name"] + "band")
    seed = rng.random() * 10.0
    col = cloth_col(cfg["head_col"], 11.0)
    edge_col = col_scale(linear(cfg["head_col"]), 0.78)
    na = 20
    angles = [-math.pi + 2 * math.pi * k / na for k in range(na)]
    # Band angular half-height (~4.2 cm tall on men, ~2.2 cm on women) and clear radial protrusion
    half_phi = math.radians(10.5 if not slim else 5.8)
    proud = 0.011 if not slim else 0.008

    # 4-ring rounded cross-section: bottom tuck, lower ridge, upper ridge, top tuck
    profile = (
        (1.0, 0.002),
        (0.55, proud),
        (-0.55, proud),
        (-1.0, 0.002),
    )
    start = p.mark()
    rings = []
    for pi_idx, (dv, dr) in enumerate(profile):
        ring = []
        for k, a in enumerate(angles):
            phi = _band_phi(a, slim=slim) + dv * half_phi
            r_skull = _skull_radius(H, phi, a)
            # Compute actual hair surface radius here so the headband ALWAYS clears the hair cleanly
            hair_t = _hair_thickness(H, cfg, phi, a, seed)
            # Across the lower forehead where hair hasn't started yet, hug close to the forehead skin
            in_hair = smoothstep(math.radians(32), math.radians(52), abs(a))
            if phi < math.radians(56):
                in_hair = max(in_hair, smoothstep(math.radians(56), math.radians(46), phi))
            r_surf = r_skull + hair_t * in_hair
            # Subtle wrapped cloth fold ripple along the headband
            fold = (0.0025 if not slim else 0.0015) * math.sin(a * 5.0 + dv * 2.5)
            d = _head_dir(phi, a)
            pt = hc + d * (r_surf + dr + fold)
            cc = col(pt)
            if pi_idx in (0, 3):
                cc = col_mix(cc, edge_col, 0.45)
            vid = p.b.v(tuple(pt), cc)
            p.uv[vid] = atlas_uv("wrap", k / na, 0.5 - 0.45 * dv)
            ring.append(vid)
        rings.append(ring)
    grid_faces(p, rings, na, "garment", closed=True, outward=lambda q: tuple(q - hc))

    # For men's headband, add a small flat folded tuck/tail behind the back-right of the head
    # (cleanly behind the skull at a=150 deg so it never pokes out sideways like stubs or horns!)
    if not slim:
        a_knot = math.radians(152.0)
        phi_k = _band_phi(a_knot, slim=False)
        r_k = _skull_radius(H, phi_k, a_knot) + _hair_thickness(H, cfg, phi_k, a_knot, seed) + proud
        d_k = _head_dir(phi_k, a_knot)
        knot_c = hc + d_k * r_k
        # Tangent along head circumference and downward along nape
        tang = Vector((math.cos(a_knot), math.sin(a_knot), 0.0)).normalized()
        down = Vector((d_k.x * 0.25, d_k.y * 0.25, -1.0)).normalized()
        # Small flat tucked cloth tail draping softly down over the nape
        hw = 0.018
        tail_rows = []
        for s_t, wf, out_d in ((0.0, 1.0, 0.003), (0.035, 0.92, 0.006), (0.075, 0.65, 0.002)):
            r_ids = []
            for u in (-hw * wf, hw * wf):
                q = knot_c + tang * (u + s_t * 0.18) + down * s_t + d_k * out_d
                r_ids.append(p.b.v(tuple(q), col(q)))
            tail_rows.append(r_ids)
        for ri in range(len(tail_rows) - 1):
            p.b.face([tail_rows[ri][0], tail_rows[ri][1], tail_rows[ri + 1][1], tail_rows[ri + 1][0]], "garment")
    p.set_weights(start, np.tile(np.eye(NB)[BI["head"]], (len(p.b.verts) - start, 1)))


def sandals(p, SV, zone, body, P, PW):
    """A plain sole under each foot."""
    for side in ("_l", "_r"):
        J = body["joints"]
        sel = np.array([z == "leg" for z in zone]) & (SV[:, 2] < 0.06) & ((SV[:, 0] > 0) == (side == "_l"))
        F = SV[sel]
        if not len(F):
            continue
        heel_y, toe_y = F[:, 1].max(), F[:, 1].min()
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
    sandals(p, SV, zone, body, P, PW)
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


def make_armature(joints, name="figure_rig"):
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for b, parent in BONES:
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
        if b in NO_WEIGHT:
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


def lod_object(obj, rig, target_tris):
    """A low-detail copy by collapsing edges (keeps weights, colours and the outline)."""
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
    am = cp.modifiers.new("skeleton", "ARMATURE")
    am.object = rig
    return cp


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
