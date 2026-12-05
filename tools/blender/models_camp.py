"""Tents of the tent dwellers, their livestock (sheep, goats, cattle) and a stone pen.

The form of tents in that age is not described in anything read: dark woven cloth over several low
poles, held by guy ropes to pegs, is a game assumption. Poles stand under the cloth's peaks (the
cloth is pulled up into a point over each pole, never a level ridge on a pole: no T), and the guy
ropes fan outward from the poles and never cross each other.

Each animal is one body swept along a spine from tail to muzzle, so the neck grows out of the
shoulders and the head out of the neck; legs, ears, horns and tail grow out of that body. Horns
sweep back (goats) or out and up (cattle): never a ring behind the head, never a cross.
"""

import math

from tevah_lib import Builder, Matrix, Vector, col_mix, col_scale, fbm, linear, n3, path_line, ring_profile, rng_for

# ----- tents ------------------------------------------------------------------------------------------


def soft_max(values, k=0.25):
    m = max(values)
    return m + k * math.log(sum(math.exp((v - m) / k) for v in values))


def tent(name, W, D, poles, closed_sides=("back", "left", "right"), cell=0.4, ropes=True, curtain_z=0.12):
    """Cloth over poles as a height field, both faces, with curtains down the closed sides.

    poles: list of (x, y, height) inside the rectangle [-W/2, W/2] x [-D/2, D/2]; front is -y.
    """
    rng = rng_for(name)
    b = Builder()
    nx, ny = max(4, int(W / cell)), max(3, int(D / cell))
    slope = 0.55

    def height(x, y):
        vals = [h - slope * math.hypot(x - px, y - py) for px, py, h in poles]
        z = soft_max(vals, 0.12) - 0.08
        return z + 0.03 * fbm(Vector((x, y, 0)), 1.2, 3.0, 2)

    def cloth_col(x, y, under=False):
        band = int((y + D / 2) / 0.6) % 2
        c = col_mix(linear("tent_cloth"), linear("tent_cloth_light"), 0.15 + 0.25 * band + 0.2 * (0.5 + 0.5 * n3(Vector((x, y, 0)), 1.5, 4.0)))
        return col_scale(c, 0.6) if under else c

    top, bot = {}, {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            x = -W / 2 + W * i / nx
            y = -D / 2 + D * j / ny
            z = height(x, y)
            top[(i, j)] = b.v((x, y, z), cloth_col(x, y))
            bot[(i, j)] = b.v((x, y, z - 0.06), cloth_col(x, y, True))
    for i in range(nx):
        for j in range(ny):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            b.face([top[k] for k in q], "cloth", None, True)
            b.face([bot[k] for k in reversed(q)], "cloth", None, True)
    # curtains: from the edge down to near the ground, a little outward
    edges = []
    if "back" in closed_sides:
        edges.append([(i, ny) for i in range(nx + 1)])
    if "left" in closed_sides:
        edges.append([(0, j) for j in range(ny, -1, -1)])
    if "right" in closed_sides:
        edges.append([(nx, j) for j in range(ny + 1)])
    if "front_half" in closed_sides:
        edges.append([(i, 0) for i in range(nx // 2, -1, -1)])
    for edge in edges:
        low = []
        for (i, j) in edge:
            p = b.verts[top[(i, j)]]
            out = Vector((p.x, p.y, 0))
            outward = Vector((0 if 0 < i < nx else (1 if i == nx else -1), 0 if 0 < j < ny else (1 if j == ny else -1), 0))
            q = p + outward * 0.25
            q.z = curtain_z + 0.03 * n3(q, 2.0, 5.0)
            low.append(b.v(q, cloth_col(p.x, p.y)))
        for k in range(len(edge) - 1):
            a, c = top[edge[k]], top[edge[k + 1]]
            ids = [a, c, low[k + 1], low[k]]
            b.face(ids, "cloth", None, True)
            b.face(list(reversed(ids)), "cloth", None, True, cols=[cloth_col(0, 0, True)] * 4)
    # poles under the peaks
    for k, (px, py, h) in enumerate(poles):
        b.sweep(path_line((px, py, -0.1), (px + rng.uniform(-0.02, 0.02), py, h - 0.1), 2), ring_profile(lambda i, s: 0.04, 6, k), "wood_hewn", linear("wood_weathered"), cap0=False, cap1=True)
    if ropes:
        cx = sum(p[0] for p in poles) / len(poles)
        cy = sum(p[1] for p in poles) / len(poles)
        for k, (px, py, h) in enumerate(poles):
            onedge = abs(abs(px) - W / 2) < cell * 1.5 or abs(abs(py) - D / 2) < cell * 1.5
            if not onedge:
                continue
            d = Vector((px - cx, (py - cy) * 1.6, 0))
            if d.length < 1e-3:
                continue
            d.normalize()
            topp = Vector((px, py, height(px, py) - 0.02))
            peg = topp + d * (h * 1.4)
            peg.z = 0.05
            b.sweep(path_line(topp, peg, 6, bend=lambda t: (0, 0, -0.08 * math.sin(math.pi * t))), ring_profile(lambda i, s: 0.008, 3, k), "cord", linear("cord"), cap0=False, cap1=False)
            b.sweep(path_line(peg + Vector((0, 0, -0.15)), peg + d * 0.06 + Vector((0, 0, 0.18)), 1), ring_profile(lambda i, s: 0.022, 5, k), "wood_hewn", linear("wood"), cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
    return b


def tent_family():
    W, D = 7.5, 4.2
    poles = [(-3.4, -1.9, 1.6), (-1.2, -1.9, 1.7), (1.2, -1.9, 1.65), (3.4, -1.9, 1.55), (-2.2, 0.1, 2.05), (0.0, 0.0, 2.15), (2.2, 0.1, 2.0), (-3.4, 1.9, 1.15), (3.4, 1.9, 1.15)]
    return tent("tent_family", W, D, poles)


def tent_small():
    W, D = 4.2, 3.2
    poles = [(-1.8, -1.4, 1.35), (1.8, -1.4, 1.3), (-0.8, 0.1, 1.75), (0.9, 0.0, 1.7), (-1.8, 1.4, 1.0), (1.8, 1.4, 1.0)]
    return tent("tent_small", W, D, poles, closed_sides=("back", "left", "right", "front_half"))


def tent_shelter():
    """An open-sided shelter: cloth over four corner poles and two higher inner poles, no curtains."""
    W, D = 4.6, 3.4
    poles = [(-2.1, -1.5, 1.8), (2.1, -1.5, 1.8), (-2.1, 1.5, 1.7), (2.1, 1.5, 1.7), (-0.8, 0.0, 2.2), (0.8, 0.0, 2.2)]
    return tent("tent_shelter", W, D, poles, closed_sides=())


# ----- animals ----------------------------------------------------------------------------------------


def catmull(points, samples):
    pts = [Vector(p) for p in points]
    out = []
    n = len(pts)
    for s in range(samples + 1):
        u = s / samples * (n - 1)
        i = min(int(u), n - 2)
        t = u - i
        p0 = pts[max(i - 1, 0)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(i + 2, n - 1)]
        t2, t3 = t * t, t * t * t
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    return out


def interp(keys, u):
    """keys: list of (u, value tuple), u in 0..1."""
    for k in range(len(keys) - 1):
        u0, v0 = keys[k]
        u1, v1 = keys[k + 1]
        if u <= u1:
            t = (u - u0) / max(u1 - u0, 1e-6)
            t = t * t * (3 - 2 * t)
            return tuple(a + (c - a) * t for a, c in zip(v0, v1))
    return keys[-1][1]


def body(b, spine, sections, colour, mat, samples=26, sides=12, rough=0.0, seed=0.0):
    """One continuous body along a spine (tail end to muzzle). sections: (u, (half_h, half_w))."""
    pts = catmull(spine, samples)

    def prof(i, s):
        hh, hw = interp(sections, i / samples)
        out = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            r = 1 + rough * n3(Vector((math.cos(a) * 2, math.sin(a) * 2, i * 0.4)), 1.0, seed)
            out.append((math.cos(a) * hh * r, math.sin(a) * hw * r))
        return out

    col = (lambda i, k, p: colour(i / samples, p)) if callable(colour) else colour
    b.sweep(pts, prof, mat, col, cap0=True, cap1=True, up=(0, 0, 1))
    return pts


def leg(b, top, length, r0, r1, colour, hoof, mat, seed, bend=0.03, forward=1.0):
    top = Vector(top)
    # from inside the body (thick at the top, where it grows out of the flank) down to the hoof
    pts = [top + Vector((0, 0, 0.12)), top, top + Vector((bend * forward, 0, -length * 0.45)), top + Vector((-bend * 0.3 * forward, 0, -length * 0.82)), top + Vector((0, 0, -length))]
    radii = [r0 * 1.8, r0 * 1.5, r0, r1 * 1.05, r1]
    b.sweep(pts, ring_profile(lambda i, s: radii[i], 7, seed), mat, lambda i, k, p: hoof if i == 4 else colour, cap0=False, cap1=True, cap_col=hoof)


def appendage(b, pts, r0, r1, colour, mat, seed, sides=5):
    n = len(pts) - 1
    b.sweep(pts, ring_profile(lambda i, s: r0 + (r1 - r0) * i / n, sides, seed), mat, colour, cap0=False, cap1=True)


def ear(b, at, direction, size, colour, mat, seed):
    d = Vector(direction).normalized()
    c = Vector(at) + d * size * 0.6
    rot = d.to_track_quat("X", "Z").to_matrix()
    b.blob(c, (size * 0.7, size * 0.35, size * 0.12), mat, colour, subdiv=1, amp=0.1, seed=seed, rot=rot, smooth=False)


def animal(kind, grazing):
    name = f"{kind}_{'grazing' if grazing else 'standing'}"
    rng = rng_for(name)
    b = Builder()
    if kind == "sheep":
        S = 1.0
        wool, face = linear("wool"), col_mix(linear("muzzle_dark"), linear("hide_dark"), 0.5)
        hoof = linear("muzzle_dark")
        neck = [(0.46, 0, 0.74), (0.58, 0, 0.86), (0.7, 0, 0.84), (0.8, 0, 0.76)]
        if grazing:
            neck = [(0.46, 0, 0.7), (0.6, 0, 0.48), (0.7, 0, 0.24), (0.76, 0, 0.12)]
        spine = [(-0.52, 0, 0.62), (-0.4, 0, 0.68), (0.0, 0, 0.7), (0.34, 0, 0.7)] + neck
        sections = [(0.0, (0.1, 0.1)), (0.1, (0.24, 0.22)), (0.3, (0.28, 0.25)), (0.48, (0.26, 0.23)), (0.62, (0.13, 0.11)), (0.78, (0.1, 0.08)), (0.9, (0.08, 0.065)), (1.0, (0.045, 0.04))]
        colour = lambda u, p: wool if u < 0.66 else face
        body(b, spine, sections, colour, "wool", rough=0.12, seed=1.0)
        legs_at = [(0.28, 0.11), (0.28, -0.11), (-0.36, 0.11), (-0.36, -0.11)]
        for k, (x, y) in enumerate(legs_at):
            leg(b, (x, y, 0.5), 0.5, 0.045, 0.028, face, hoof, "hide", k, bend=0.015, forward=1 if x > 0 else -1)
        appendage(b, [Vector((-0.5, 0, 0.62)), Vector((-0.57, 0, 0.5)), Vector((-0.58, 0, 0.42))], 0.05, 0.03, wool, "wool", 2)
        head = Vector(neck[-2])
        for s in (1, -1):
            ear(b, head + Vector((-0.04, 0.06 * s, 0.03)), (-0.2, s, -0.4), 0.1, face, "hide", 3 + s)
    elif kind == "goat":
        hair, light = linear("goat_hair"), linear("goat_hair_light")
        hoof = linear("muzzle_dark")
        neck = [(0.42, 0, 0.78), (0.52, 0, 0.92), (0.6, 0, 0.97), (0.72, 0, 0.9)]
        if grazing:
            neck = [(0.42, 0, 0.72), (0.56, 0, 0.5), (0.66, 0, 0.26), (0.72, 0, 0.12)]
        spine = [(-0.46, 0, 0.66), (-0.36, 0, 0.7), (0.0, 0, 0.7), (0.32, 0, 0.72)] + neck
        sections = [(0.0, (0.07, 0.06)), (0.12, (0.19, 0.15)), (0.32, (0.22, 0.17)), (0.5, (0.2, 0.15)), (0.62, (0.1, 0.08)), (0.78, (0.08, 0.06)), (0.9, (0.065, 0.05)), (1.0, (0.035, 0.03))]
        colour = lambda u, p: col_mix(hair, light, 0.3 * (0.5 + 0.5 * n3(p, 4.0, 2.0)))
        body(b, spine, sections, colour, "hide", rough=0.06, seed=2.0)
        for k, (x, y) in enumerate([(0.26, 0.09), (0.26, -0.09), (-0.32, 0.09), (-0.32, -0.09)]):
            leg(b, (x, y, 0.55), 0.55, 0.04, 0.024, hair, hoof, "hide", k, bend=0.015, forward=1 if x > 0 else -1)
        # short tail turned up
        appendage(b, [Vector((-0.45, 0, 0.68)), Vector((-0.5, 0, 0.76)), Vector((-0.5, 0, 0.82))], 0.03, 0.015, hair, "hide", 5)
        head = Vector(neck[-2])
        top = head + Vector((-0.03, 0, 0.06))
        fwd = (Vector(neck[-1]) - Vector(neck[-2])).normalized()
        back = -fwd
        for s in (1, -1):
            # horns sweep back over the neck, side by side, apart (no ring, no cross)
            base = top + Vector((0, 0.035 * s, 0))
            pts = [base, base + back * 0.08 + Vector((0, 0.01 * s, 0.07)), base + back * 0.18 + Vector((0, 0.02 * s, 0.09)), base + back * 0.26 + Vector((0, 0.03 * s, 0.06))]
            appendage(b, pts, 0.022, 0.006, linear("horn"), "horn", 6 + s)
            ear(b, head + Vector((-0.02, 0.05 * s, 0.0)), (-0.2, s, -0.6), 0.1, hair, "hide", 8 + s)
        # small beard
        b.blob(Vector(neck[-1]) + Vector((-0.04, 0, -0.06)), (0.03, 0.02, 0.05), "hide", hair, subdiv=1, amp=0.1, seed=9, smooth=False)
    else:  # cattle
        hide, dark = linear("hide_brown"), linear("hide_dark")
        hoof = linear("muzzle_dark")
        neck = [(0.85, 0, 1.08), (1.05, 0, 1.12), (1.2, 0, 1.06), (1.36, 0, 0.88)]
        if grazing:
            neck = [(0.85, 0, 1.02), (1.06, 0, 0.75), (1.22, 0, 0.42), (1.3, 0, 0.16)]
        spine = [(-0.98, 0, 1.06), (-0.85, 0, 1.08), (0.0, 0, 1.02), (0.6, 0, 1.08)] + neck
        sections = [(0.0, (0.16, 0.12)), (0.08, (0.36, 0.28)), (0.3, (0.44, 0.34)), (0.5, (0.46, 0.32)), (0.62, (0.3, 0.2)), (0.76, (0.2, 0.15)), (0.88, (0.17, 0.13)), (1.0, (0.12, 0.11))]
        colour = lambda u, p: col_mix(hide, dark, (0.6 if u > 0.86 else 0.15) + 0.2 * (0.5 + 0.5 * n3(p, 1.5, 3.0)))
        body(b, spine, sections, colour, "hide", rough=0.03, seed=3.0)
        for k, (x, y) in enumerate([(0.55, 0.17), (0.55, -0.17), (-0.75, 0.17), (-0.75, -0.17)]):
            leg(b, (x, y, 0.8), 0.8, 0.075, 0.05, hide, hoof, "hide", k, bend=0.03, forward=1 if x > 0 else -1)
        # tail hanging from the rump, ending in a darker tuft
        tail = [Vector((-1.0, 0, 1.06)), Vector((-1.1, 0, 0.88)), Vector((-1.1, 0, 0.6)), Vector((-1.08, 0, 0.42))]
        appendage(b, tail, 0.03, 0.02, dark, "hide", 4)
        b.blob(tail[-1] + Vector((0, 0, -0.05)), (0.04, 0.04, 0.08), "hide", dark, subdiv=1, amp=0.15, seed=5, smooth=False)
        head = Vector(neck[-2])
        fwd = (Vector(neck[-1]) - Vector(neck[-2])).normalized()
        for s in (1, -1):
            base = head + Vector((0, 0.1 * s, 0.1)) - fwd * 0.04
            pts = [base, base + Vector((0, 0.1 * s, 0.03)), base + Vector((0.03, 0.16 * s, 0.1))]
            appendage(b, pts, 0.03, 0.008, linear("horn"), "horn", 6 + s)
            ear(b, head + Vector((-0.05, 0.11 * s, 0.02)), (-0.3, s, -0.2), 0.14, hide, "hide", 8 + s)
    return b


# ----- pen --------------------------------------------------------------------------------------------


def pen_stone():
    """A low pen of rough stones on an irregular outline with one opening toward the camera."""
    from models_buildings import block, stone_col

    rng = rng_for("pen_stone")
    b = Builder()
    n = 22
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n - math.pi / 2
        r = 1 + 0.08 * math.cos(3 * a + 1) + 0.05 * n3(Vector((math.cos(a), math.sin(a), 0)), 1.5, 4.0)
        pts.append(Vector((math.cos(a) * 5.0 * r, math.sin(a) * 3.6 * r, 0)))
    for k in range(n):
        if k in (0, n - 1):
            continue  # the opening, at the front
        p0, p1 = pts[k], pts[(k + 1) % n]
        L = (p1 - p0).length + 0.25
        ang = math.atan2(p1.y - p0.y, p1.x - p0.x)
        bb = Builder()
        h = rng.uniform(0.75, 0.95)
        block(bb, (-0.1, -0.3, -0.05), (L, 0.3, h), stone_col(80.0 + k), mat="rock", radius=0.14, amp=0.07, seed=80.0 + k, cell=0.35)
        b.merge(bb, Matrix.Translation(p0) @ Matrix.Rotation(ang, 4, "Z"))
    return b


MODELS = [
    ("tent_family", "Family tent: dark woven cloth over low poles, guy ropes fanning out to pegs", tent_family),
    ("tent_small", "Smaller tent of dark woven cloth, front half closed", tent_small),
    ("tent_shelter", "Open-sided shelter: cloth over corner poles, no walls", tent_shelter),
    ("sheep_standing", "Sheep, standing", lambda: animal("sheep", False)),
    ("sheep_grazing", "Sheep, grazing", lambda: animal("sheep", True)),
    ("goat_standing", "Goat, standing", lambda: animal("goat", False)),
    ("goat_grazing", "Goat, grazing", lambda: animal("goat", True)),
    ("cattle_standing", "Cattle, standing", lambda: animal("cattle", False)),
    ("cattle_grazing", "Cattle, grazing", lambda: animal("cattle", True)),
    ("pen_stone", "Low pen of rough stones with one opening", pen_stone),
]

CATEGORY = {name: ("animal" if any(name.startswith(a) for a in ("sheep", "goat", "cattle")) else "camp") for name, _d, _f in MODELS}
