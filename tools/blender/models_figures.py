"""The eight members of Noah's household as skinned figures, one shared skeleton and one set of moves.

Decision 61 (2026-12-05): the figures stand on a free base body with a skeleton, and everything a
person wears is built here by our own script. The base is "Human Basemeshes" by pistachio
(OpenGameArt, CC0; see `figures_base.py`). Of it the figures keep only what a garment leaves free:
head and neck, forearms and hands, the lower legs and feet. The hidden parts are deleted. Hands and
feet are simplified to the detail the game's camera can show, and the head is smoothed once.

Clothing is a game assumption (docs/history-notes.md, B4; decision 22): plain long garments. Men wear
a loose tunic to the calf with elbow sleeves, a wide cloth sash, a cloth wrapped on the head or a band
round it, a beard, and sandals. Women wear an ankle-length dress with a sash and a cloth over head and
shoulders. Colours are plain earth, plant and unbleached tones from the palette. No pattern, no
jewellery, nothing round behind a head, nothing that glows.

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

import figures_base
from palette import linear
from tevah_lib import Builder, col_mix, col_scale, fbm, n3, rng_for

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
    heads["load"] = Vector((ua.x * 0.95, ua.y + 0.015, ua.z + 0.085))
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


def fit_body(sex, height, wide=1.0, deep=1.0):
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
    V[:, 0] *= 1.0 + (wide - 1.0) * t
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
    return {"V": V, "F": base["F"], "W": W.copy(), "joints": joints, "tails": tails}


# ----- the figures -----------------------------------------------------------------------------------

# Each figure: base body, height of the top of the head in metres, width and depth of the build,
# skin, hair, garment, sash, head covering. Everything about how they look is a game assumption
# (none of it is stated in the account); the "To check" list of the report names each choice.
FIGURES = {
    "noah": dict(sex="male", height=1.72, wide=1.06, deep=1.04, skin="skin_c", hair="hair_grey", beard="long",
                 garment="cloth_flax", sash="cloth_brown", head="wrap", head_col="cloth_undyed", age=1.0),
    "shem": dict(sex="male", height=1.73, wide=1.0, deep=1.0, skin="skin_b", hair="hair_dark", beard="full",
                 garment="cloth_olive", sash="cloth_earth", head="band", head_col="cloth_brown", age=0.0),
    "ham": dict(sex="male", height=1.70, wide=1.12, deep=1.1, skin="skin_d", hair="hair_black", beard="full",
                garment="cloth_madder", sash="cloth_dark", head="wrap_low", head_col="cloth_earth", age=0.0),
    "japheth": dict(sex="male", height=1.74, wide=0.93, deep=0.95, skin="skin_a", hair="hair_brown", beard="short",
                    garment="cloth_ochre", sash="cloth_brown", head="band", head_col="cloth_olive", age=0.0),
    "noah_wife": dict(sex="female", height=1.60, wide=1.04, deep=1.04, skin="skin_c", hair="hair_grey_dark",
                      garment="cloth_brown_light", sash="cloth_dark", head="veil", head_col="cloth_undyed", age=1.0),
    "shem_wife": dict(sex="female", height=1.61, wide=0.95, deep=0.96, skin="skin_a", hair="hair_dark",
                      garment="cloth_sage", sash="cloth_earth", head="veil", head_col="cloth_flax", age=0.0),
    "ham_wife": dict(sex="female", height=1.58, wide=1.08, deep=1.06, skin="skin_d", hair="hair_black",
                     garment="cloth_madder_light", sash="cloth_brown", head="veil", head_col="cloth_sage", age=0.0),
    "japheth_wife": dict(sex="female", height=1.64, wide=0.94, deep=0.95, skin="skin_b", hair="hair_brown",
                         garment="cloth_earth", sash="cloth_olive", head="veil", head_col="cloth_olive", age=0.0),
}
ORDER = ["noah", "noah_wife", "shem", "shem_wife", "ham", "ham_wife", "japheth", "japheth_wife"]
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
        is_arm |= (aw > 0.5) & (t > cut["sleeve_t"] - cut["sleeve_overlap"])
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

    def mark(self):
        return len(self.b.verts)

    def set_weights(self, start, W):
        assert len(self.W) == start, (len(self.W), start)
        assert len(W) == len(self.b.verts) - start
        self.W.extend(list(W))

    def verts(self, start):
        return np.array([tuple(v) for v in self.b.verts[start:]])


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
    """The long garment: rings round the body from the hem up to the collar. Below the hips it hangs
    from the hips and flares to the hem, round both legs (never split between them)."""
    J = body["joints"]
    Wp = PW
    arm = bw(Wp, ARM_BONES)
    upper = bw(Wp, ("upper_arm_l", "upper_arm_r"))
    lower_arm = bw(Wp, ("forearm_l", "forearm_r", "hand_l", "hand_r"))
    headw = bw(Wp, ("head",))
    dirs, angles = ring_dirs(sides)
    hem = cut["hem_z"]
    hip = J["hips"].z - 0.04
    crotch = J["thigh_l"].z - 0.1
    armpit = J["upper_arm_l"].z - 0.11
    shoulder = J["upper_arm_l"].z + 0.02
    collar = J["neck"].z - 0.01
    levels = []
    z = hem
    step = (crotch - hem) / max(2, round((crotch - hem) / 0.13))
    while z < crotch - 1e-6:
        levels.append(z)
        z += step
    levels += [crotch, hip, (hip + J["spine"].z) / 2, J["spine"].z + 0.02, (J["spine"].z + armpit) / 2, armpit]
    rng = rng_for(cfg["name"] + "tunic")
    col = cloth_col(cfg["garment"], rng.random() * 10)
    hip_r = None
    rings, radii = [], []
    for li, z in enumerate(levels):
        sel = (np.abs(P[:, 2] - z) < 0.045) & (lower_arm < 0.3) & (headw < 0.4) & (arm < 0.25)
        pts = P[sel][:, :2]
        cy = float(np.median(pts[:, 1])) if len(pts) else 0.0
        c = np.array([0.0, cy])
        r = support(pts, c, dirs)
        if r is None:
            r = radii[-1].copy()
        r = r + (0.022 if z > hip else 0.03)
        if abs(z - hip) < 1e-6:
            hip_r = r.copy()
        rings.append((z, c, r))
        radii.append(r)
    # the top: from the armpits over the shoulders to a round neck opening, shaped rather than
    # measured, so the shoulders slope and round off
    za, ca, ra = rings[-1]
    neck_sel = (np.abs(P[:, 2] - (collar - 0.01)) < 0.03) & (bw(PW, ("neck",)) > 0.3) & (headw < 0.25)
    neck_pts = P[neck_sel][:, :2]
    cn = np.array([0.0, float(np.median(neck_pts[:, 1]))]) if len(neck_pts) else ca
    rn = support(neck_pts, cn, dirs)
    rn = (rn if rn is not None else np.full(sides, 0.06)) + 0.018
    half_w = abs(J["upper_arm_l"].x) + 0.06
    depth = float((ra[sides // 4] + ra[3 * sides // 4]) / 2) * 0.92
    ell = []
    for k in range(sides):
        cx_, sy_ = abs(dirs[k, 0]), abs(dirs[k, 1])
        # a rounded box (superellipse) over the shoulders
        e = 3.0
        ell.append(1.0 / ((cx_ / half_w) ** e + (sy_ / depth) ** e) ** (1.0 / e))
    ell = np.array(ell)
    r_sh = np.maximum(ra * 0.97, ell)
    c_sh = ca
    for z, c, r in ((shoulder - 0.03, ca, np.maximum(ra, 0.6 * ra + 0.4 * r_sh)), (shoulder, c_sh, r_sh), ((shoulder + collar) / 2 + 0.006, (c_sh + cn) / 2, 0.45 * r_sh + 0.55 * rn), (collar, cn, rn)):
        levels.append(z)
        rings.append((z, c, r))
        radii.append(r)
    # below the hips: hang from the hips and flare toward the hem, enclosing both legs
    hip_i = levels.index(hip)
    hip_c = rings[hip_i][1]
    out = []
    for li, (z, c, r) in enumerate(rings):
        if li < hip_i:
            # the skirt hangs from the hips: one centre for all its rings
            r = support(P[(np.abs(P[:, 2] - z) < 0.045) & (lower_arm < 0.3)][:, :2], hip_c, dirs)
            r = (r if r is not None else hip_r) + 0.03
            c = hip_c
            t = (hip - z) / (hip - hem)
            flare = hip_r * (1.0 + 0.14 * t) + 0.02 * t
            r = np.maximum(r + 0.012, flare)
            # vertical folds deepening toward the hem
            fold = 0.012 * t * np.array([n3(Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, 0.0)), 1.4, 3.0 + len(cfg["name"])) for a in angles])
            r = r + fold
        out.append((z, c, r))
    # a little smoothing between rings so that the profile hangs
    sm = []
    for li in range(len(out)):
        z, c, r = out[li]
        if 0 < li < len(out) - 4 and li not in (hip_i,):
            r = 0.25 * out[li - 1][2] + 0.5 * r + 0.25 * out[li + 1][2]
        sm.append((z, c, r))
    start = p.mark()
    vrings = []
    for z, c, r in sm:
        ring = []
        for k in range(sides):
            x = c[0] + dirs[k, 0] * r[k]
            y = c[1] + dirs[k, 1] * r[k]
            pt = (x, y, z)
            ring.append(p.b.v(pt, col(pt)))
        vrings.append(ring)
    axis_out = lambda q: (q.x, q.y - float(sm[0][1][1]), 0.0)
    grid_faces(p, vrings, sides, "garment", outward=axis_out)
    # the hem turned in: a short band inside, darker
    z0, c0, r0 = sm[0]
    inner = []
    for k in range(sides):
        pt = (c0[0] + dirs[k, 0] * (r0[k] - 0.012), c0[1] + dirs[k, 1] * (r0[k] - 0.012), z0 + 0.05)
        inner.append(p.b.v(pt, col_scale(linear(cfg["garment"]), 0.45)))
    grid_faces(p, [inner, vrings[0]], sides, "garment", outward=lambda q: (0, 0, -1))
    # the neck opening turned in: a band down to the neck, so nothing shows through it
    zc, cc, rc = sm[-1]
    lining = []
    for k in range(sides):
        pt = (cc[0] + dirs[k, 0] * (rc[k] - 0.022), cc[1] + dirs[k, 1] * (rc[k] - 0.022), zc - 0.035)
        lining.append(p.b.v(pt, col_scale(linear(cfg["garment"]), 0.3)))
    grid_faces(p, [vrings[-1], lining], sides, "garment", outward=lambda q: (0, 0, 1))
    mid = p.b.v((cc[0], cc[1], zc - 0.05), col_scale(linear(cfg["garment"]), 0.25))
    for k in range(sides):
        p.b.face([lining[k], lining[(k + 1) % sides], mid][:: 1], "garment")
    X = p.verts(start)
    Wt = garment_weights(X, body, P, PW, hip, crotch, hem, armpit)
    p.set_weights(start, Wt)
    return sm, levels, hip, armpit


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


def ring_at(sm, z):
    """Interpolated tunic ring (c, r) at height z."""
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
    start = p.mark()
    rings = []
    for dz, extra in ((-height / 2, 0.006), (-height / 2 + 0.012, 0.014), (height / 2 - 0.012, 0.014), (height / 2, 0.006)):
        c, r = ring_at(sm, z_mid + dz)
        c2, r2 = ring_at(sm, z_mid)
        rr = np.maximum(r, r2) + extra
        ring = []
        for k in range(sides):
            pt = (c2[0] + dirs[k, 0] * rr[k], c2[1] + dirs[k, 1] * rr[k], z_mid + dz)
            ring.append(p.b.v(pt, col(pt)))
        rings.append(ring)
    grid_faces(p, rings, sides, "garment", outward=lambda q: (q.x, q.y - float(c2[1]), 0.0))
    X = p.verts(start)
    p.set_weights(start, nearest_weights(X, P, PW, allowed=("hips", "spine")))


def sleeve(p, body, P, PW, cfg, side, end_t, sides=8):
    """A loose sleeve along the upper arm, ending at the elbow (men) or below it (women)."""
    J = body["joints"]
    sh = Vector(J["upper_arm" + side])
    el = Vector(J["forearm" + side])
    wr = Vector(J["hand" + side])
    inward = Vector((-sh.x, 0, 0)).normalized()
    pts = [sh + inward * 0.03 + Vector((0, 0, -0.01)), sh.lerp(el, 0.12), sh.lerp(el, 0.5), el]
    if end_t > 0:
        pts.append(el.lerp(wr, end_t))
    else:
        pts.append(el + (el - sh).normalized() * 0.05)
    col = cloth_col(cfg["garment"], 3.0)
    armw = bw(PW, ("upper_arm" + side, "forearm" + side))
    sel = armw > 0.5
    AP = P[sel]
    start = p.mark()
    rings = []
    n_pts = len(pts)
    for i, c in enumerate(pts):
        # the rings stand across the arm (the first one, inside the shoulder, too)
        d = (pts[min(max(i, 1) + 1, n_pts - 1)] - pts[max(i, 1) - 1 if i > 1 else 1]).normalized()
        u = d.cross(Vector((0, 1, 0))).normalized()
        v = d.cross(u).normalized()
        rel = AP - np.array(c)
        along = rel @ np.array(d)
        near = AP[np.abs(along) < 0.05]
        if len(near):
            perp = (near - np.array(c)) - np.outer((near - np.array(c)) @ np.array(d), np.array(d))
            r = float(np.linalg.norm(perp, axis=1).max())
        else:
            r = 0.05
        # narrow where it grows out of the shoulder, a little wider toward its open end
        r = r + 0.008 + 0.018 * (i / (n_pts - 1))
        if i == 0:
            r *= 0.75
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            pt = c + (u * math.cos(a) + v * math.sin(a)) * r
            ring.append(p.b.v(tuple(pt), col(pt)))
        rings.append(ring)
    def away(q, pts=pts):
        # outward from the sleeve's axis
        best = min(range(len(pts) - 1), key=lambda i: (q - pts[i].lerp(pts[i + 1], 0.5)).length)
        a, b2 = pts[best], pts[best + 1]
        d = (b2 - a).normalized()
        foot = a + d * (q - a).dot(d)
        return tuple(q - foot)

    grid_faces(p, rings, sides, "garment", outward=away)
    # the open end turned in, darker inside
    c = pts[-1]
    d = (pts[-1] - pts[-2]).normalized()
    inner = []
    for k in range(sides):
        q = Vector(p.b.verts[rings[-1][k]])
        pt = c + (q - c) * 0.8 - d * 0.03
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


def shell(p, SV, SF, SN, sel_v, offset, colour, mat, weights, close_edge=0.004, lining=None, displace=None):
    """A layer over the head's own faces (hair, a beard, a wrapped cloth): the faces whose corners are
    all selected, pushed out along the normals by `offset` (a number or a function of the vertex
    index), with the open edge closed back to the head so no gap shows."""
    faces = [f for f in SF if all(sel_v[i] for i in f)]
    used = sorted({i for f in faces for i in f})
    start = p.mark()
    outer, base = {}, {}
    for i in used:
        off = offset(i) if callable(offset) else offset
        q = SV[i] + SN[i] * off
        if displace is not None:
            q = q + displace(i)
        outer[i] = p.b.v(tuple(q), colour(q) if callable(colour) else colour)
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
        if len(es) != 1:
            continue
        a, b = es[0]
        for i in (a, b):
            if i not in base:
                q = SV[i] + SN[i] * close_edge
                c = colour(q) if callable(colour) else colour
                base[i] = p.b.v(tuple(q), col_scale(c, 0.6))
        # the face continues the selected face's winding: outer b -> outer a -> base a -> base b
        p.b.face([outer[b], outer[a], base[a], base[b]], mat)
    X = p.verts(start)
    p.set_weights(start, weights(X))
    return used


def head_weights(X, body, P, PW):
    return nearest_weights(X, P, PW, allowed=("head",))


def hair_and_beard(p, SV, SF, SN, zone, body, P, PW, cfg, hc, hr):
    J = body["joints"]
    c = hc
    is_head = np.array([z == "head" for z in zone])
    rel = SV - c
    hair_col = linear(cfg["hair"])
    rng = rng_for(cfg["name"] + "hair")

    def hcol(q):
        t = 0.5 + 0.5 * n3(Vector((q[0] * 30, q[1] * 30, q[2] * 30)), 1.0, rng.random())
        return col_mix(col_scale(hair_col, 0.8), hair_col, t)

    # hair: the top and back of the head down to the nape, not the face
    scalp = is_head & ((rel[:, 2] > 0.035) | ((rel[:, 1] > -0.01) & (rel[:, 2] > -0.06)) | ((rel[:, 1] > 0.03) & (SV[:, 2] > J["neck"].z + 0.03)))
    shell(p, SV, SF, SN, scalp, 0.011, hcol, "hair", lambda X: head_weights(X, body, P, PW))
    if cfg["sex"] != "male":
        return
    # the beard: one rounded mass over jaw and chin, longer for an older man
    length = {"short": 0.0, "full": 0.025, "long": 0.07}[cfg["beard"]]
    front = is_head & (rel[:, 1] < -0.02) & (rel[:, 2] < -0.03) & (SV[:, 2] > J["neck"].z + 0.01)
    chin = SV[front][np.argmin(SV[front][:, 2])] if np.any(front) else hc + np.array([0, -0.08, -0.09])
    jaw_y = float(SV[front][:, 1].max()) if np.any(front) else hc[1]
    centre = Vector((0.0, chin[1] + 0.022, chin[2] + 0.015 - length * 0.4))
    radii = (hr[0] * 0.9, 0.042, 0.04 + length * 0.5)
    start = p.mark()
    tilt = Matrix.Rotation(math.radians(-12), 3, "X")
    p.b.blob(centre, radii, "hair", lambda w, d, r: hcol(w), subdiv=1, amp=0.12, freq=2.0, seed=len(cfg["name"]), rot=tilt, cuts=(((0, 0, 1), 0.75),))
    X = p.verts(start)
    Wb = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        t = max(0.0, min(1.0, (chin[2] - x[2]) / 0.08))
        Wb[i, BI["head"]] = 1.0 - 0.5 * t
        Wb[i, BI["neck"]] = 0.5 * t
    p.set_weights(start, Wb)


def head_cover(p, SV, SF, SN, zone, body, P, PW, cfg, hc, hr, sm):
    J = body["joints"]
    rel = SV - hc
    is_head = np.array([z == "head" for z in zone])
    kind = cfg["head"]
    col = cloth_col(cfg["head_col"], 11.0)
    if kind in ("wrap", "wrap_low", "kerchief"):
        low = {"wrap": 0.005, "wrap_low": -0.012, "kerchief": 0.0}[kind]
        sel = is_head & ((rel[:, 2] > low + 0.02 * np.clip(-rel[:, 1] / hr[1], -1, 1)) | ((rel[:, 1] > 0.02) & (rel[:, 2] > low - 0.03)))
        puff = {"wrap": 0.03, "wrap_low": 0.022, "kerchief": 0.024}[kind]

        def off(i):
            # turns of a wrapped cloth: low ridges round the head, uneven
            q = SV[i]
            return puff + 0.006 * math.sin(q[2] * 95.0 + 2.0 * q[0] * 10) + 0.005 * n3(Vector((q[0] * 18, q[1] * 18, q[2] * 6)), 1.0, 5.0)

        shell(p, SV, SF, SN, sel, off, col, "garment", lambda X: head_weights(X, body, P, PW))
        if kind == "kerchief":
            kerchief_flap(p, body, P, PW, cfg, hc, hr, col)
    elif kind == "band":
        head_band(p, SV, zone, body, P, PW, cfg, hc, hr, col)
    elif kind == "veil":
        veil(p, body, P, PW, cfg, hc, hr, sm, col)


def kerchief_flap(p, body, P, PW, cfg, hc, hr, col):
    """The cloth falls from the back of the head over the nape to the top of the back."""
    J = body["joints"]
    n = 7
    start = p.mark()
    rings = []
    z_top = hc[2] + 0.0
    z_end = J["neck"].z - 0.07
    for j, s in enumerate((0.0, 0.35, 0.7, 1.0)):
        z = z_top + (z_end - z_top) * s
        ring = []
        for k in range(n):
            a = math.radians(-75 + 150 * k / (n - 1))  # around the back
            rx = (hr[0] + 0.03) * (1 + 0.25 * s)
            ry = (hr[1] + 0.03) * (1 + 0.1 * s)
            pt = (hc[0] + math.sin(a) * rx, hc[1] + math.cos(a) * ry + 0.015 * s, z)
            ring.append(p.b.v(pt, col(pt)))
        rings.append(ring)
    grid_faces(p, rings, n, "garment", closed=False, outward=lambda q: (q.x, q.y - hc[1], 0.0))
    # the lining, darker
    lin = []
    for ring in rings:
        lin.append([p.b.v(tuple(Vector(p.b.verts[i]) + (Vector(hc) - Vector(p.b.verts[i])) * Vector((1, 1, 0)) * 0.06), col_scale(linear(cfg["head_col"]), 0.5)) for i in ring])
    grid_faces(p, lin, n, "garment", closed=False, outward=lambda q: (-q.x, -(q.y - hc[1]), 0.0))
    X = p.verts(start)
    W = nearest_weights(X, P, PW, allowed=("head", "neck"))
    for i, x in enumerate(X):
        t = max(0.0, min(1.0, (hc[2] - x[2]) / max(0.05, hc[2] - (J["neck"].z - 0.07))))
        row = np.zeros(NB)
        row[BI["head"]] = 1 - t
        row[BI["neck"]] = t * 0.7
        row[BI["chest"]] = t * 0.3
        W[i] = row
    p.set_weights(start, W)


def head_band(p, SV, zone, body, P, PW, cfg, hc, hr, col):
    """A cloth band tied round the head at the brow, close to it (no ring standing off the head)."""
    n = 14
    is_head = np.array([z == "head" for z in zone])
    H = SV[is_head]
    start = p.mark()
    rings = []
    for dz, extra in ((-0.022, 0.003), (-0.016, 0.011), (0.014, 0.011), (0.02, 0.003)):
        ring = []
        for k in range(n):
            a = 2 * math.pi * k / n
            d = np.array([math.sin(a), -math.cos(a)])
            z = hc[2] + 0.03 + dz - 0.025 * (-math.cos(a) < 0) * abs(math.cos(a))  # lower at the back
            sel = np.abs(H[:, 2] - z) < 0.025
            pts = H[sel][:, :2]
            r = float(((pts - hc[:2]) @ d).max()) if len(pts) else hr[0]
            pt = (hc[0] + d[0] * (r + extra), hc[1] + d[1] * (r + extra), z)
            ring.append(p.b.v(pt, col(pt)))
        rings.append(ring)
    grid_faces(p, rings, n, "garment", outward=lambda q: (q.x, q.y - hc[1], 0.0))
    X = p.verts(start)
    p.set_weights(start, head_weights(X, body, P, PW))


def veil(p, body, P, PW, cfg, hc, hr, sm, col):
    """A woman's cloth over head and shoulders: it covers the top, sides and back of the head, leaves
    the face open, and falls over the shoulders to the upper back and the top of the chest."""
    J = body["joints"]
    nu = 9
    a0 = math.radians(58)
    rows_head = [0.0, 0.3, 0.55, 0.8, 1.0]
    rows_drape = [0.5, 1.0]
    o = 0.026
    shoulder_z = J["upper_arm_l"].z + 0.035
    z_end = shoulder_z - 0.26
    c_sh, r_sh = ring_at(sm, shoulder_z - 0.04)
    dirs, _ang = ring_dirs(len(r_sh))
    ang_tunic = np.arctan2(dirs[:, 1], dirs[:, 0])

    def tunic_r(alpha):
        # direction of alpha (0 = front, toward +x at 90 degrees) in the tunic ring's angles
        x, y = math.sin(alpha), -math.cos(alpha)
        th = math.atan2(y, x) % (2 * math.pi)
        k = th / (2 * math.pi) * len(r_sh)
        k0 = int(k) % len(r_sh)
        k1 = (k0 + 1) % len(r_sh)
        t = k - int(k)
        return float(r_sh[k0] * (1 - t) + r_sh[k1] * t)

    start = p.mark()
    grid = []
    for v in rows_head:
        phi = math.radians(8 + 100 * v)
        row = []
        for k in range(nu):
            alpha = a0 + (2 * math.pi - 2 * a0) * k / (nu - 1)
            x = hc[0] + math.sin(phi) * math.sin(alpha) * (hr[0] + o)
            y = hc[1] - math.sin(phi) * math.cos(alpha) * (hr[1] + o)
            z = hc[2] + math.cos(phi) * (hr[2] + o) + 0.01
            row.append(np.array([x, y, z]))
        grid.append(row)
    last = grid[-1]
    for s in rows_drape:
        row = []
        for k in range(nu):
            alpha = a0 + (2 * math.pi - 2 * a0) * k / (nu - 1)
            q0 = last[k]
            rr = tunic_r(alpha) + 0.045
            horiz = np.array([math.sin(alpha), -math.cos(alpha)])
            r0 = float(np.linalg.norm(q0[:2] - np.array([c_sh[0], c_sh[1]])))
            r = r0 + (rr - r0) * min(1.0, (s / 0.6)) ** 0.7
            # the front edges fall a little lower, over the chest
            zend = z_end - 0.02 * max(0.0, math.cos(alpha))
            z = q0[2] + (zend - q0[2]) * s
            xy = np.array([c_sh[0], c_sh[1]]) + horiz * r
            row.append(np.array([xy[0], xy[1], z]))
        grid.append(row)
    ids = []
    for row in grid:
        ids.append([p.b.v(tuple(q), col(q)) for q in row])
    grid_faces(p, ids, nu, "garment", closed=False, outward=lambda q: (q.x - hc[0], q.y - hc[1], q.z - hc[2] + 0.1))
    inner_col = col_scale(linear(cfg["head_col"]), 0.55)
    lin = []
    for row in grid:
        lr = []
        for q in row:
            d = q - np.array([hc[0], hc[1], q[2] if q[2] < hc[2] else hc[2]])
            d = d / max(1e-6, np.linalg.norm(d))
            lr.append(p.b.v(tuple(q - d * 0.009), inner_col))
        lin.append(lr)
    grid_faces(p, lin, nu, "garment", closed=False, outward=lambda q: (-(q.x - hc[0]), -(q.y - hc[1]), -(q.z - hc[2] + 0.1)))
    # the cut edges of the cloth: close the gap between the two layers round the face and the hem
    for k in range(nu - 1):
        p.b.face([ids[-1][k], ids[-1][k + 1], lin[-1][k + 1], lin[-1][k]], "garment")
    X = p.verts(start)
    W = np.zeros((len(X), NB))
    for i, x in enumerate(X):
        t = max(0.0, min(1.0, (J["head"].z - x[2]) / max(0.05, J["head"].z - z_end)))
        row = np.zeros(NB)
        if x[2] > J["head"].z:
            row[BI["head"]] = 1.0
        else:
            row[BI["head"]] = max(0.0, 1 - 2.2 * t)
            row[BI["neck"]] = max(0.0, 1 - abs(t - 0.4) * 2.5) * 0.6
            sidew = max(0.0, min(1.0, abs(x[0]) / 0.18))
            row[BI["chest"]] = t * (1 - 0.5 * sidew)
            row[BI["shoulder_l" if x[0] > 0 else "shoulder_r"]] = t * 0.5 * sidew
        W[i] = row / row.sum()
    p.set_weights(start, W)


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


def figure_cut(body, male):
    J = body["joints"]
    knee, ankle = J["shin_l"].z, J["foot_l"].z
    return {
        "hem_z": ankle + (knee - ankle) * 0.4 if male else ankle * 0.8,
        "sleeve_t": 0.15 if male else 0.5,
        "sleeve_overlap": 0.12,
        "collar_drop": 0.05,
        "limb_ratio": 0.26,
    }


def build_parts(name):
    """Everything of one figure in its rest pose: a Parts (geometry and weights) and its joints."""
    cfg = dict(FIGURES[name])
    cfg["name"] = name
    male = cfg["sex"] == "male"
    body = fit_body(cfg["sex"], cfg["height"], cfg["wide"], cfg["deep"])
    J = body["joints"]
    cut = figure_cut(body, male)
    P, PW = dense_points(body["V"], body["F"], body["W"])
    SV, SF, SW, zone = shown_body(body, cut)
    SN = vertex_normals(SV, SF)
    p = Parts()
    # the skin that shows
    skin = linear(cfg["skin"])
    rng = rng_for(name + "skin")
    seed = rng.random() * 10
    start = p.mark()
    for i, q in enumerate(SV):
        t = 0.5 + 0.5 * n3(Vector(q * 12.0), 1.0, seed)
        c = col_mix(col_scale(skin, 0.9), skin, t)
        p.b.v(tuple(q), c)
    for f in SF:
        p.b.face([start + i for i in f], "skin")
    p.set_weights(start, SW)
    sm, levels, hip, armpit = tunic(p, body, P, PW, cfg, cut)
    waist = (J["hips"].z + J["spine"].z) / 2 + 0.02
    sash(p, body, P, PW, cfg, sm, waist, 0.11 if male else 0.085)
    for side in ("_l", "_r"):
        sleeve(p, body, P, PW, cfg, side, cut["sleeve_t"])
    hc, hr = head_frame(SV, zone, body)
    hair_and_beard(p, SV, SF, SN, zone, body, P, PW, cfg, hc, hr)
    head_cover(p, SV, SF, SN, zone, body, P, PW, cfg, hc, hr, sm)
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
    obj = p.b.to_object(name, 60.0)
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
