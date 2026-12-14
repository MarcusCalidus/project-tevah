"""The herd animals (decision 102, 2026-12-06): cattle from a free pack, sheep and goats of our own on
that pack's skeleton and clips, so that all share one style and one way of moving.

The pack is Quaternius's "Ultimate Animated Animal Pack" (CC0; tools/blender/animals_base.py says
where it came from and what of it is kept in base/quaternius_animals.json). Its cow and bull are
taken as they are: the mesh reduced by edge collapse, recoloured to the palette, the pack's skeleton
and weights kept. The sheep and goats are built here, in the manner of the pack's animals: a low-poly,
flat-shaded body of few, broad facets, legs of three tapering segments that end in a dark hoof, a
wedge of a head on a neck that grows out of the chest; they are weighted to the same skeleton, which
the pack's rig defines.

One skeleton for all (the cow's, 38 joints, in the pack's units), and every animal file carries its
own size in a joint of its own: `root` (at the ground, under the middle of the body) holds `size`,
whose scale is the animal's (cow 0.3, a ewe 0.18, ...), and `size` holds `body`, the pack's root. So
one clip, in the pack's units, moves every animal, and a smaller animal's body bobs and lowers its
head by less in proportion: its feet do not slide when it is moved at its own walking speed (the
moves file's `extras.walkSpeed`). The neck, head and tail of a sheep or a goat sit on joints placed
for its own shape; the legs and the trunk keep the cow's joints, so the clips' foot placements hold.

Animals face +X (the camera sees their side), as the other animal models did.
"""

import math

import numpy as np
from mathutils import Matrix, Vector

import animals_base
import tevah_lib as T
from palette import linear

# ----- the skeleton and the clips -----------------------------------------------------------------


def base(name):
    return animals_base.load()["animals"][name]


def clips_of(name):
    a = base(name)
    c = a["clips"]
    if "sameAs" in c:
        return base(c["sameAs"])["clips"], base(c["sameAs"])["moving"]
    return c, a["moving"]


class Skeleton:
    """Joint names, parents and rest positions (the pack's units, our axes)."""

    def __init__(self, name="cow", heads=None):
        a = base(name)
        self.base = name
        self.names = [j["name"] for j in a["joints"]]
        self.index = {n: i for i, n in enumerate(self.names)}
        self.parent = [self.index[j["parent"]] if j["parent"] else -1 for j in a["joints"]]
        self.heads = np.array([j["head"] for j in a["joints"]], dtype=np.float64)
        if heads:
            for n, h in heads.items():
                self.heads[self.index[n]] = h

    def copy(self):
        s = Skeleton(self.base)
        s.heads = self.heads.copy()
        return s


def qmat(q):
    w, x, y, z = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def frame_count(clip_name, source="cow"):
    clips, _m = clips_of(source)
    return len(clips[clip_name]["frames"]) - 1


def pose(skel, clip_name, t=None, frame=None, source="cow"):
    """World rotation (turn from rest) and position of every joint at time t of a clip (looping),
    or at a frame index. Positions in the pack's units. Joints the pack moves by translation take the
    pack's positions; every other joint hangs from its parent at its own rest offset."""
    clips, moving = clips_of(source)
    c = clips[clip_name]
    frames = c["frames"]
    n = len(frames) - 1
    if frame is None:
        u = (t % c["duration"]) / c["duration"] * n if c["duration"] > 0 else 0.0
        i0 = min(int(u), n - 1)
        f = u - i0
    else:
        i0, f = frame % n, 0.0
    a, b = frames[i0], frames[min(i0 + 1, n)]
    R = np.zeros((len(skel.names), 3, 3))
    for k in range(len(skel.names)):
        qa, qb = np.array(a["rot"][k]), np.array(b["rot"][k])
        if np.dot(qa, qb) < 0:
            qb = -qb
        q = qa * (1 - f) + qb * f
        R[k] = qmat(q / np.linalg.norm(q))
    at = {nm: np.array(a["at"][k]) * (1 - f) + np.array(b["at"][k]) * f for k, nm in enumerate(moving)}
    P = np.zeros((len(skel.names), 3))
    for k, nm in enumerate(skel.names):
        p = skel.parent[k]
        if nm in at:
            P[k] = at[nm]
        else:
            P[k] = P[p] + R[p] @ (skel.heads[k] - skel.heads[p])
    return R, P


def rest_pose(skel):
    n = len(skel.names)
    return np.repeat(np.eye(3)[None], n, axis=0), skel.heads.copy()


def skin(verts, W, skel, R, P):
    """Linear blend skinning: verts (n,3) in the pack's units at rest; W (n, joints)."""
    out = np.zeros_like(verts)
    for k in range(len(skel.names)):
        w = W[:, k]
        m = w > 0
        if not np.any(m):
            continue
        out[m] += w[m, None] * ((verts[m] - skel.heads[k]) @ R[k].T + P[k])
    return out


# ----- meshes -------------------------------------------------------------------------------------


class Body:
    """A mesh in the pack's units at rest on a skeleton: vertices, triangles, our material and colour
    per corner, weights (vertices x joints)."""

    def __init__(self, skel):
        self.skel = skel
        self.verts = []
        self.cols = []
        self.tris = []  # (i, j, k, material)
        self.W = []

    def v(self, p, col, weights):
        self.verts.append(np.array(p, dtype=np.float64))
        self.cols.append(tuple(col))
        w = np.zeros(len(self.skel.names))
        for n, x in weights.items():
            w[self.skel.index[n]] += x
        s = w.sum()
        self.W.append(w / s if s > 0 else w)
        return len(self.verts) - 1

    def tri(self, a, b, c, mat):
        self.tris.append((a, b, c, mat))

    def arrays(self):
        return np.array(self.verts), np.array(self.W)


def pack_body(name, colours, skel=None):
    """The pack's mesh as a Body; colours: the pack's material name -> (our material, colour or
    colour(point) )."""
    a = base(name)
    skel = skel or Skeleton(name)
    b = Body(skel)
    for p, w in zip(a["verts"], a["weights"]):
        b.v(p, (1, 1, 1), w)
    for (i, j, k), m in zip(a["tris"], a["mats"]):
        b.tri(i, j, k, m)
    return b


def to_builder(verts_m, cols, tris, colour_of):
    """A tevah_lib Builder of flat facets (the pack's look); colour_of(material, point, colour) ->
    (our material, colour)."""
    bld = T.Builder()
    for p, c in zip(verts_m, cols):
        bld.v(Vector(p), c)
    for i, j, k, m in tris:
        mat, _c = colour_of(m, None, None)
        cs = [colour_of(m, verts_m[x], cols[x])[1] for x in (i, j, k)]
        bld.face([i, j, k], mat, None, False, cols=cs)
    return bld


# ----- our own sheep and goats ---------------------------------------------------------------------
# Built in the pack's units on the cow's joints (a ewe's file then scales it by 0.18): each part is a
# few rings of 6 to 10 corners swept along the joints it hangs on, so that the facets are as broad as
# the pack's; each ring is weighted to the bone its centre lies on, blended across a joint.


def chain_weights(names, heads, end, p):
    """Weights of a point to a chain of bones (bone k runs from joint k to joint k+1, the last to
    `end`), blended over a quarter of a bone on each side of a joint."""
    pts = [np.array(h) for h in heads] + [np.array(end)]
    best, bi, bf = 1e18, 0, 0.0
    for k in range(len(pts) - 1):
        a, b = pts[k], pts[k + 1]
        d = b - a
        f = float(np.clip(np.dot(p - a, d) / max(np.dot(d, d), 1e-9), 0.0, 1.0))
        dist = float(np.linalg.norm(a + d * f - p))
        if dist < best - 1e-9:
            best, bi, bf = dist, k, f
    last = len(names) - 1
    if bf < 0.25 and bi > 0:
        t = 0.5 + 2.0 * bf
        return {names[bi - 1]: 1 - t, names[bi]: t}
    if bf > 0.75 and bi < last:
        t = 2.0 * (bf - 0.75)
        return {names[bi]: 1 - t, names[bi + 1]: t}
    return {names[bi]: 1.0}


def sweep(body, path, section, sides, weight_of, colour_of, mat, cap0=True, cap1=True, ref=(0.0, 0.0, 1.0), turn=0.0, rough=0.0, seed=0.0):
    """Rings along a path. section(i) -> (half height, half width): the height lies toward `ref`
    (up for a body, forward for a leg), the width across. weight_of(centre) and colour_of(i, point)."""
    P = [np.array(p, dtype=np.float64) for p in path]
    n = len(P)
    rings = []
    ref = np.array(ref, dtype=np.float64)
    for i in range(n):
        t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)])
        t /= np.linalg.norm(t)
        up = ref - t * np.dot(ref, t)
        up /= np.linalg.norm(up)
        side = np.cross(t, up)
        hh, hw = section(i)
        w = weight_of(P[i])
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + turn
            r = 1.0
            if rough:
                q = P[i] + up * math.cos(a) * hh + side * math.sin(a) * hw
                r += rough * T.n3(Vector(q), 0.9, seed)
            p = P[i] + up * math.cos(a) * hh * r + side * math.sin(a) * hw * r
            mat_k, col = colour_of(i, p)
            ring.append(body.v(p, col, w))
        rings.append(ring)
    def out_tri(a, b, c, outward, m):
        # wound so that the facet faces away from the path (the materials are single-sided)
        va, vb, vc = body.verts[a], body.verts[b], body.verts[c]
        if np.dot(np.cross(vb - va, vc - va), outward) < 0:
            b, c = c, b
        body.tri(a, b, c, m)

    for i in range(n - 1):
        m = colour_of(i, P[i])[0]
        mid = (P[i] + P[i + 1]) / 2
        for k in range(sides):
            a, b = rings[i][k], rings[i][(k + 1) % sides]
            c, d = rings[i + 1][(k + 1) % sides], rings[i + 1][k]
            ctr = (body.verts[a] + body.verts[b] + body.verts[c] + body.verts[d]) / 4
            out_tri(a, d, c, ctr - mid, m)
            out_tri(a, c, b, ctr - mid, m)
    for ring, end in ((rings[0], 0), (rings[-1], n - 1)):
        if (end == 0 and not cap0) or (end == n - 1 and not cap1):
            continue
        m, col = colour_of(end, P[end])
        outward = (P[0] - P[1]) if end == 0 else (P[-1] - P[-2])
        c = body.v(P[end], col, weight_of(P[end]))
        for k in range(sides):
            out_tri(c, ring[k], ring[(k + 1) % sides], outward, m)
    return rings


def J(skel, name):
    return skel.heads[skel.index[name]].copy()


def legs(body, skel, radii_front, radii_back, colour_of, sides=6):
    """Four legs along the cow's leg joints, from inside the body down to the ground."""
    for s in ("l", "r"):
        names = [f"front_upper_{s}", f"front_lower_{s}", f"front_foot_{s}", f"front_hoof_{s}"]
        heads = [J(skel, n) for n in names]
        ground = heads[-1] + np.array([0.06, 0.0, -heads[-1][2]])
        top = heads[0] + np.array([-0.25, 0.0, 0.4])
        top[1] = heads[0][1] * 0.4
        path = [top, heads[0], heads[0] * 0.5 + heads[1] * 0.5, heads[1], heads[2], heads[3] + np.array([0.0, 0.0, 0.02]), ground]
        rad = radii_front
        sweep(body, path, lambda i: (rad[i], rad[i] * 0.9), sides, lambda p: chain_weights(names, heads, ground, p),
              lambda i, p: colour_of("hoof" if i >= 5 else "leg", i, p), "hide", cap0=False, ref=(1.0, 0.0, 0.0), turn=math.pi / sides)
        names = [f"thigh_{s}", f"back_upper_{s}", f"back_lower_{s}", f"back_foot_{s}", f"back_hoof_{s}"]
        heads = [J(skel, n) for n in names]
        ground = heads[-1] + np.array([0.06, 0.0, -heads[-1][2]])
        top = heads[0] + np.array([0.1, 0.0, 0.35])
        top[1] = heads[0][1] * 0.75
        path = [top, heads[0] * 0.6 + heads[1] * 0.4, heads[1], heads[2], heads[3], heads[4] + np.array([0.0, 0.0, 0.02]), ground]
        rad = radii_back
        sweep(body, path, lambda i: (rad[i], rad[i] * 0.85), sides, lambda p: chain_weights(names, heads, ground, p),
              lambda i, p: colour_of("hoof" if i >= 5 else "leg", i, p), "hide", cap0=False, ref=(1.0, 0.0, 0.0), turn=math.pi / sides)


def trunk(body, skel, rows, colour_of, sides=10, rough=0.0, seed=0.0):
    """The trunk along x: rows of (x, centre height, half height, half width), rump to chest."""
    names = ["back", "torso_1", "torso_2", "torso_3", "neck_1"]
    xs = [J(skel, n)[0] for n in names]

    def weight(p):
        x = p[0]
        if x <= xs[0]:
            return {"back": 1.0}
        for k in range(len(xs) - 1):
            if x <= xs[k + 1]:
                f = (x - xs[k]) / (xs[k + 1] - xs[k])
                return {names[k]: 1 - f, names[k + 1]: f} if f > 0.5 else {names[k]: 1.0 - 0.6 * f, names[k + 1]: 0.6 * f}
        return {"torso_3": 1.0}

    path = [(x, 0.0, c) for x, c, _hh, _hw in rows]
    sweep(body, path, lambda i: (rows[i][2], rows[i][3]), sides, weight, lambda i, p: colour_of("body", i, p), "wool" if colour_of("mat", 0, None) == "wool" else "hide",
          ref=(0.0, 0.0, 1.0), rough=rough, seed=seed)


def barrel(x0, x1, n, centre, H, Wd, p=2.4, rise=0.0, ends=0.22):
    """Rows of a rounded trunk from x0 (rump) to x1 (chest): sections that close round at both ends
    (a superellipse along the length), denser toward the ends; `rise` lifts the chest end."""
    rows = []
    for i in range(n):
        u = i / (n - 1)
        t = 0.5 - 0.5 * math.cos(math.pi * u)
        f = max(ends, (1.0 - abs(2 * t - 1) ** p) ** (1.0 / p))
        rows.append((x0 + (x1 - x0) * t, centre + rise * t, H * f, Wd * f))
    return rows


def neck_head(body, skel, neck_rows, head_rows, colour_of, sides=8, rough=0.0, seed=0.0, lift=0.0):
    """Neck and head as one sweep from inside the chest to the muzzle. neck_rows: (point offset from
    its joint, half height, half width) for neck_1..head; head_rows: (offset from the head joint,
    half height, half width) toward the muzzle."""
    names = ["neck_1", "neck_2", "neck_3", "head"]
    heads = [J(skel, n) for n in names]
    muzzle = heads[-1] + np.array(head_rows[-1][0])
    path, sec = [], []
    start = heads[0] + np.array([-0.7, 0.0, 0.25 + lift * 0.3])
    path.append(start)
    sec.append(neck_rows[0][1:])
    for (off, hh, hw), h in zip(neck_rows, heads):
        path.append(h + np.array(off) + np.array([0.0, 0.0, lift]))
        sec.append((hh, hw))
    for off, hh, hw in head_rows:
        path.append(heads[-1] + np.array(off) + np.array([0.0, 0.0, lift]))
        sec.append((hh, hw))
    n_neck = len(neck_rows) + 1
    sweep(body, path, lambda i: sec[i], sides, lambda p: chain_weights(names, heads, muzzle, p),
          lambda i, p: colour_of("neck" if i < n_neck else "head", i, p), "hide", ref=(0.0, 0.0, 1.0), rough=rough, seed=seed, cap0=False)
    return heads[-1] + np.array([0.0, 0.0, lift])


def flap(body, base, direction, length, width, thick, colour, mat="hide", weight=None, sides=4, droop=(0.0, 0.0, 0.0)):
    """An ear: a flat, pointed leaf from base along direction (with a droop toward its tip)."""
    d = np.array(direction, dtype=np.float64)
    d /= np.linalg.norm(d)
    path = [np.array(base) + d * length * t + np.array(droop) * t * t for t in (0.0, 0.35, 0.75, 1.0)]
    wid = [width * 0.55, width, width * 0.7, width * 0.12]
    sweep(body, path, lambda i: (thick * (1 - 0.6 * i / 3), wid[i]), sides, lambda p: weight, lambda i, p: (mat, colour), mat, cap0=False, ref=(0.0, 0.0, 1.0), turn=0.0)


def horn(body, base, path_offsets, r0, r1, colour, weight, sides=5):
    path = [np.array(base) + np.array(o) for o in path_offsets]
    n = len(path) - 1
    sweep(body, path, lambda i: (r0 + (r1 - r0) * i / n,) * 2, sides, lambda p: weight, lambda i, p: ("horn", colour), "horn", cap0=False, ref=(0.0, 0.0, 1.0))


def noisy(c, p, amount, seed):
    if p is None:
        return c
    return T.col_scale(c, 1.0 + amount * T.n3(Vector(p), 0.6, seed))


def sheep(skel, kind="ewe"):
    """A sheep on the cow's joints: a deep woolly barrel that hangs below the joints of the trunk, a
    woolly neck, a narrow face, small ears held out to the side, thin legs, a short woolly tail.
    A lamb: the same with a slighter body and a larger head for its size. No horns."""
    lamb = kind == "lamb"
    wool = linear("wool_lamb" if lamb else "wool")
    wool_shade = linear("wool_shade")
    face = T.col_mix(linear("muzzle_dark"), linear("hide_dark"), 0.45)
    hoof = linear("muzzle_dark")
    b = Body(skel)
    g = 0.86 if lamb else 1.0  # girth

    def colour_of(part, i, p):
        if part == "mat":
            return "wool"
        if part == "body" or part == "neck":
            under = 0.0 if p is None else max(0.0, min(1.0, (3.0 - p[2]) / 1.0))
            return "wool", noisy(T.col_mix(wool, wool_shade, 0.35 + 0.45 * under), p, 0.06, 1.0)
        if part == "hoof":
            return "hide", hoof
        if part == "leg":
            return "hide", noisy(face, p, 0.05, 2.0)
        return "hide", noisy(face, p, 0.05, 3.0)

    rows = barrel(-3.15, 2.5, 9, 3.05, 1.68 * g, 1.5 * g, rise=0.25)
    trunk(b, skel, rows, colour_of, sides=10, rough=0.1, seed=11.0)
    hs = 1.15 if lamb else 1.0
    neck = [((0.0, 0.0, 0.2), 0.95 * g, 0.85 * g), ((0.0, 0.0, 0.15), 0.82 * g, 0.72 * g), ((0.0, 0.0, 0.1), 0.66, 0.55), ((-0.25, 0.0, 0.12), 0.55 * hs, 0.44 * hs)]
    head = [((0.25, 0.0, 0.02), 0.52 * hs, 0.4 * hs), ((0.75 * hs, 0.0, -0.32 * hs), 0.4 * hs, 0.3 * hs), ((1.15 * hs, 0.0, -0.62 * hs), 0.27 * hs, 0.21 * hs), ((1.25 * hs, 0.0, -0.7 * hs), 0.1, 0.09)]

    def neck_colour(part, i, p):
        # the wool reaches up the neck to behind the head; the face is bare
        if part == "neck" and i < 4:
            return colour_of("neck", i, p)
        return colour_of("head", i, p)

    hd = neck_head(b, skel, neck, head, neck_colour, sides=8, rough=0.05, seed=12.0)
    for s in (1, -1):
        flap(b, hd + np.array([-0.05, 0.36 * s * hs, 0.14]), (-0.75, 0.55 * s, -0.4), 0.62 * hs, 0.2 * hs, 0.06, face, weight={"head": 1.0})
    legs(b, skel, [0.5, 0.36, 0.24, 0.18, 0.16, 0.19, 0.17], [0.55, 0.4, 0.3, 0.19, 0.16, 0.19, 0.17], colour_of)
    # a short, woolly tail hanging from the rump
    t1, t2, t3 = J(skel, "tail_1"), J(skel, "tail_2"), J(skel, "tail_3")
    path = [t1 + np.array([0.25, 0.0, -0.1]), t1 + np.array([-0.45, 0.0, -0.3]), t1 + np.array([-0.75, 0.0, -0.8]), t1 + np.array([-0.82, 0.0, -1.3])]
    sweep(b, path, lambda i: (0.28 - 0.04 * i, 0.24 - 0.04 * i), 6, lambda p: chain_weights(["tail_1", "tail_2", "tail_3"], [t1, t2, t3], J(skel, "tail_4"), p),
          lambda i, p: ("wool", noisy(T.col_mix(wool, wool_shade, 0.3), p, 0.06, 4.0)), "wool", cap0=False, ref=(1.0, 0.0, 0.0))
    return b


def goat(skel, kind="nanny"):
    """A goat on the cow's joints: a lean body that leaves the legs long, the neck carried higher, a
    long face with a small beard, long ears hanging down, a short tail held up, and horns that rise a
    little and sweep back over the neck, side by side and a little apart (a V seen from above, never
    an X, never a ring). The billy is heavier, with longer, thicker horns and a longer beard."""
    billy = kind == "billy"
    hair = linear("goat_hair")
    light = linear("goat_hair_light")
    hoof = linear("muzzle_dark")
    b = Body(skel)
    g = 1.08 if billy else 1.0

    def colour_of(part, i, p):
        if part == "mat":
            return "hide"
        if part == "hoof":
            return "hide", hoof
        base_mix = 0.18 if part in ("body", "neck") else 0.08
        return "hide", noisy(T.col_mix(hair, light, base_mix + 0.25 * (0.5 + 0.5 * T.n3(Vector(p), 0.35, 7.0)) if p is not None else base_mix), p, 0.05, 5.0)

    rows = barrel(-3.1, 2.45, 9, 3.2, 1.3 * g, 1.0 * g, p=2.8, rise=0.3)
    trunk(b, skel, rows, colour_of, sides=10, rough=0.03, seed=21.0)
    neck = [((0.05, 0.0, 0.3), 0.72 * g, 0.55 * g), ((0.0, 0.0, 0.28), 0.56 * g, 0.42 * g), ((-0.05, 0.0, 0.2), 0.46, 0.36), ((-0.3, 0.0, 0.2), 0.45, 0.35)]
    head = [((0.2, 0.0, 0.08), 0.44, 0.32), ((0.75, 0.0, -0.3), 0.33, 0.23), ((1.2, 0.0, -0.62), 0.22, 0.17), ((1.3, 0.0, -0.7), 0.09, 0.08)]
    hd = neck_head(b, skel, neck, head, colour_of, sides=8, rough=0.02, seed=22.0, lift=0.15)
    face_col = T.col_mix(hair, light, 0.15)
    for s in (1, -1):
        # long ears hanging down beside the face
        flap(b, hd + np.array([-0.05, 0.26 * s, 0.1]), (-0.6, 0.28 * s, -0.75), 0.8, 0.24, 0.06, face_col, weight={"head": 1.0}, droop=(0.0, 0.0, -0.15))
        # horns: from the top of the head they rise a little and sweep back, apart (no ring, no cross);
        # each its own way (step 26e: the camera turns): the right one lower, further back and closer
        # to the other, so that the pair is not mirrored about an upright line from the front or behind
        L = 1.35 if billy else 0.85
        r0 = 0.12 if billy else 0.085
        rise, sweep_back, spread = (1.1, 0.95, 1.5) if s > 0 else (0.62, 1.3, 0.45)
        base = hd + np.array([0.05, 0.15 * s, 0.46])
        o = s * L * spread
        offs = [(0.0, 0.0, 0.0), (-0.2 * L * sweep_back, 0.04 * o, 0.3 * L * rise), (-0.55 * L * sweep_back, 0.1 * o, 0.48 * L * rise), (-0.95 * L * sweep_back, 0.16 * o, 0.44 * L * rise), (-1.2 * L * sweep_back, 0.2 * o, 0.3 * L * rise)]
        horn(b, base, offs, r0, r0 * 0.2, linear("horn"), {"head": 1.0})
    # the beard under the chin
    chin = hd + np.array([0.85, 0.0, -0.62])
    bl = 0.65 if billy else 0.35
    sweep(b, [chin + np.array([0.05, 0.0, 0.1]), chin + np.array([-0.05, 0.0, -0.35 * bl / 0.35 * 0.5]), chin + np.array([-0.15, 0.0, -bl])],
          lambda i: (0.12 - 0.04 * i, 0.08 - 0.03 * i), 4, lambda p: {"head": 1.0}, lambda i, p: ("hide", T.col_scale(hair, 0.8)), "hide", cap0=False, ref=(1.0, 0.0, 0.0))
    legs(b, skel, [0.44, 0.32, 0.2, 0.15, 0.13, 0.16, 0.14], [0.5, 0.36, 0.26, 0.16, 0.13, 0.16, 0.14], colour_of)
    # a short tail held up
    t1, t2 = J(skel, "tail_1"), J(skel, "tail_2")
    path = [t1 + np.array([0.2, 0.0, -0.25]), t1 + np.array([-0.2, 0.0, 0.0]), t1 + np.array([-0.35, 0.0, 0.35]), t1 + np.array([-0.38, 0.0, 0.6])]
    sweep(b, path, lambda i: (0.14 - 0.03 * i, 0.1 - 0.02 * i), 5, lambda p: chain_weights(["tail_1", "tail_2"], [t1, t2], J(skel, "tail_3"), p),
          lambda i, p: ("hide", T.col_scale(hair, 0.9)), "hide", cap0=False, ref=(-1.0, 0.0, 0.0))
    return b


# ----- the cattle from the pack -------------------------------------------------------------------

# the pack's material -> a palette colour (the eyes are dark: no white of an eye at this size)
CATTLE_COLOURS = {
    "cow": {"Main": "hide_brown", "Main_Light": "hide_tan", "Hooves": "muzzle_dark", "Muzzle": "hide_muzzle", "Eye_Black": "muzzle_dark", "Eye_White": "muzzle_dark", "Horns": "horn"},
    "bull": {"Main": "hide_dark", "Main_Light": "hide_brown", "Hooves": "muzzle_dark", "Muzzle": "hide_muzzle", "Eye_Black": "muzzle_dark", "Eye_White": "muzzle_dark", "Horns": "horn"},
}


# Step 26e: the pack's horns stand straight out to each side, a level bar across the head and the
# neck seen from the front or from behind (CONTRIBUTING section 3), and the camera turns. They are
# left out, and our own horns rise from the poll and sweep up and back, a little apart, each its own
# way (the left higher, shorter in its sweep and spread wider, the right lower, further back and closer
# to the other), so that
# from no side do they make one bar across the head or neck, nor a figure mirrored about an upright
# line. The ears, straight out to the sides in the pack (the same bar), are turned back and hang down
# (CATTLE_EAR_TURN). Offsets from the horn's root (pack units: x forward, y out to its side, z up).
CATTLE_HORNS = {
    1: [(0.0, 0.0, 0.0), (-0.08, 0.12, 0.28), (-0.26, 0.24, 0.55), (-0.52, 0.32, 0.72), (-0.8, 0.36, 0.74)],
    -1: [(0.0, 0.0, 0.0), (-0.14, 0.05, 0.22), (-0.4, 0.09, 0.4), (-0.75, 0.11, 0.5), (-1.08, 0.12, 0.46)],
}
CATTLE_HORN_ROOT = (3.93, 0.27, 4.27)  # on the poll, just inside the head's skin (pack units)
# the ears' root (pack units) and how far each is turned back and hangs down (degrees), by side.
# Step 26e, round 2: turned back and hanging at about half way, the ears still lay level beside the
# face seen from in front at a steep tilt (the turn back lifts an ear's line on the screen as its
# hanging lowers it). Now they hang almost straight down, flat against the cheeks, with a short bend
# at the root (CATTLE_EAR_BEND), and each is turned a little back, one more than the other: seen from
# in front little of an ear reaches out to the side, and seen from above the two make a narrow V
# back from the head, never one line across it (tests/unit/art/horns.test.ts).
CATTLE_EAR_ROOT = (3.84, 0.56, 4.1)
CATTLE_EAR_BEND = 0.07  # how far out from the root the turn grows to its whole (pack units)
CATTLE_EAR_TURN = {1: (8.0, 88.0), -1: (24.0, 86.0)}


def cattle(name):
    """The pack's mesh with our colours: each triangle its pack material's palette colour, a little
    uneven over the hide; the pack's horns replaced by our own (CATTLE_HORNS)."""
    b = pack_body(name, None)
    cmap = CATTLE_COLOURS[name]
    out = Body(b.skel)
    seed = {"cow": 31.0, "bull": 32.0}[name]
    # the pack's mesh without its horns (they are separate pieces: no corner shared with the head)
    keep = sorted({i for i, j, k, m in b.tris if m != "Horns"} | {j for i, j, k, m in b.tris if m != "Horns"} | {k for i, j, k, m in b.tris if m != "Horns"})
    new = {old: n for n, old in enumerate(keep)}
    out.verts = [b.verts[i] for i in keep]
    out.W = [b.W[i] for i in keep]
    out.cols = [(1.0, 1.0, 1.0)] * len(keep)
    for i, j, k, m in b.tris:
        if m != "Horns":
            out.tris.append((new[i], new[j], new[k], m))
    # the pack's ears stand straight out to the sides, a level bar across the head from the front, from
    # behind and from above: they hang down beside the cheeks, each turned a little back, its own way (the
    # root stays where it is, the turn grows out along the ear)
    for i, p in enumerate(out.verts):
        ay = abs(p[1])
        if ay <= CATTLE_EAR_ROOT[1] or not 3.6 < p[0] < 4.25 or p[2] < 3.85:
            continue
        s = 1.0 if p[1] > 0 else -1.0
        w = min(1.0, (ay - CATTLE_EAR_ROOT[1]) / CATTLE_EAR_BEND)
        w = w * w * (3 - 2 * w)
        back, droop = CATTLE_EAR_TURN[int(s)]
        pivot = np.array([CATTLE_EAR_ROOT[0], s * CATTLE_EAR_ROOT[1], CATTLE_EAR_ROOT[2]])
        q = p - pivot
        a = math.radians(back) * w * s  # about the upright: the tip goes back (-x)
        q = np.array([q[0] * math.cos(a) - q[1] * math.sin(a), q[0] * math.sin(a) + q[1] * math.cos(a), q[2]])
        d = -math.radians(droop) * w * s  # about the length: the tip goes down
        q = np.array([q[0], q[1] * math.cos(d) - q[2] * math.sin(d), q[1] * math.sin(d) + q[2] * math.cos(d)])
        out.verts[i] = pivot + q
    horn_col = linear(cmap["Horns"])
    bull = name == "bull"
    for s in (1, -1):
        root = np.array(CATTLE_HORN_ROOT) * np.array([1.0, s, 1.0])
        offs = [(x * (1.12 if bull else 1.0), y * s, z * (1.08 if bull else 1.0)) for x, y, z in CATTLE_HORNS[s]]
        horn(out, root, offs, 0.17 if bull else 0.14, 0.03, horn_col, {"head": 1.0}, sides=5)
    out.colour = lambda m, p: ("horn", horn_col) if m == "horn" else (("horn" if m == "Horns" else "hide"), noisy(linear(cmap[m]), p, 0.06 if m.startswith("Main") else 0.0, seed))
    return out


# Each animal: how it is made and its size (the scale of the pack's units to metres)
ANIMALS = {
    "cow": {"make": lambda s: cattle("cow"), "size": 0.30, "title": "Cow"},
    "bull": {"make": lambda s: cattle("bull"), "size": 0.31, "title": "Bull"},
    "ewe": {"make": lambda s: sheep(s, "ewe"), "size": 0.17, "title": "Ewe"},
    "lamb": {"make": lambda s: sheep(s, "lamb"), "size": 0.11, "title": "Lamb"},
    "nanny": {"make": lambda s: goat(s, "nanny"), "size": 0.185, "title": "Nanny goat"},
    "billy": {"make": lambda s: goat(s, "billy"), "size": 0.2, "title": "Billy goat"},
}
OWN = ("ewe", "lamb", "nanny", "billy")


def make(name):
    """(Body in the pack's units, colour function or None)."""
    skel = Skeleton("cow")
    b = ANIMALS[name]["make"](skel)
    if not hasattr(b, "colour"):
        b.colour = None
    return b
