"""Tents of the tent dwellers, a stone pen and market stalls. (The livestock is in models_animals.py.)

The form of tents in that age is not described in anything read: dark woven cloth over several low
poles, held by guy ropes to pegs, is a game assumption. Poles stand under the cloth's peaks (the
cloth is pulled up into a point over each pole, never a level ridge on a pole: no T), and the guy
ropes fan outward from the poles and never cross each other.
"""

import math

from tevah_lib import Builder, Matrix, Vector, col_mix, col_scale, fbm, linear, n3, path_line, ring_profile, rng_for

# ----- tents ------------------------------------------------------------------------------------------


def soft_max(values, k=0.25):
    m = max(values)
    return m + k * math.log(sum(math.exp((v - m) / k) for v in values))


def peaks(x, poles, h_sag):
    """A cloth line over a row of poles: a peak over each pole, sagging between them."""
    return soft_max([h - h_sag * abs(x - px) ** 1.2 for px, h in poles], 0.1)


def tent(name, W, D, ridge, front, back, closed=("back", "left", "right"), cell=0.35, open_front=1.0):
    """A low, long tent: the cloth rises over a row of ridge poles down the middle and over shorter
    poles along the front and back edges, peaking at each pole and sagging between. Side cloths reach
    the ground on the closed sides; the open long side (front, -y) shows the shaded inside.

    ridge, front, back: lists of (x, height). The ridge poles stand under the cloth's peaks (never a
    level ridge on a post: no T). Guy ropes fan out from the edge poles and never cross.
    """
    rng = rng_for(name)
    b = Builder()
    nx, ny = max(6, int(W / cell)), max(6, int(D / cell))

    def height(x, y):
        hr = peaks(x, ridge, 0.55)
        hf = peaks(x, front, 0.4) if front else 0.25
        hb = peaks(x, back, 0.4) if back else 0.25
        if y < 0:
            t = (y + D / 2) / (D / 2)
            z = hf + (hr - hf) * t - 0.12 * math.sin(math.pi * t)
        else:
            t = y / (D / 2)
            z = hr + (hb - hr) * t - 0.1 * math.sin(math.pi * t)
        return z + 0.025 * n3(Vector((x, y, 0)), 1.3, 3.0)

    zmax = max(h for _x, h in ridge)

    def cloth_col(x, y, under=False, z=None):
        # woven strips run the length of the tent, each with a finer weave; the cloth is darker where
        # it sags between the poles
        band = int((y + D / 2) / 0.55) % 2
        weave = 0.5 + 0.5 * math.sin((y + D / 2) * 2 * math.pi / 0.11)
        c = col_mix(linear("tent_cloth"), linear("tent_cloth_light"), 0.15 + 0.25 * band + 0.12 * weave + 0.15 * (0.5 + 0.5 * n3(Vector((x, y, 0)), 1.5, 4.0)))
        if z is not None:
            c = col_scale(c, 0.78 + 0.22 * max(0.0, min(1.0, z / zmax)))
        return col_scale(c, 0.45) if under else c

    top, bot = {}, {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            x = -W / 2 + W * i / nx
            y = -D / 2 + D * j / ny
            z = height(x, y)
            top[(i, j)] = b.v((x, y, z), cloth_col(x, y, z=z))
            bot[(i, j)] = b.v((x, y, z - 0.05), cloth_col(x, y, True))
    for i in range(nx):
        for j in range(ny):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            b.face([top[k] for k in q], "cloth", None, True)
            b.face([bot[k] for k in reversed(q)], "cloth", None, True)
    # side cloths down to the ground, hanging almost straight with a little flare at the foot
    edges = []
    if "back" in closed:
        edges.append(([(i, ny) for i in range(nx + 1)], Vector((0, 1, 0))))
    if "left" in closed:
        edges.append(([(0, j) for j in range(ny, -1, -1)], Vector((-1, 0, 0))))
    if "right" in closed:
        edges.append(([(nx, j) for j in range(ny + 1)], Vector((1, 0, 0))))
    if "front_part" in closed:
        k_end = int(nx * (1 - open_front))
        edges.append(([(i, 0) for i in range(k_end, -1, -1)], Vector((0, -1, 0))))
    for edge, outward in edges:
        mid, low = [], []
        for (i, j) in edge:
            p = b.verts[top[(i, j)]]
            m = p + outward * 0.05
            m.z = p.z * 0.5
            q = p + outward * 0.14
            q.z = 0.02
            mid.append(b.v(m, cloth_col(p.x, p.y)))
            low.append(b.v(q, col_scale(cloth_col(p.x, p.y), 0.9)))
        for k in range(len(edge) - 1):
            for upper, lower in ((([top[edge[k]], top[edge[k + 1]]]), (mid[k], mid[k + 1])), ((mid[k], mid[k + 1]), (low[k], low[k + 1]))):
                ids = [upper[0], upper[1], lower[1], lower[0]]
                b.face(ids, "cloth", None, True)
                b.face(list(reversed(ids)), "cloth", None, True, cols=[cloth_col(0, 0, True)] * 4)
    # the shaded floor inside: trodden earth, dark
    b.patch((0, 0, 0.0), lambda a: 1 / math.sqrt((math.cos(a) / (W / 2 - 0.2)) ** 2 + (math.sin(a) / (D / 2 - 0.2)) ** 2), 2, 16, lambda x, y, rel, a: 0.015, lambda c, rel: "earth_trodden", lambda p, rel: col_mix(linear("earth_deep"), linear("charcoal"), 0.4))
    # poles: under the ridge peaks (hidden in the cloth) and under the edge peaks
    rows = [(ridge, 0.0)] + ([(front, -D / 2)] if front else []) + ([(back, D / 2)] if back else [])
    k = 0
    for row, y in rows:
        for px, h in row:
            b.sweep(path_line((px, y, -0.1), (px + rng.uniform(-0.02, 0.02), y, height(px, y) - 0.06), 2), ring_profile(lambda i, s: 0.04, 6, k), "wood_hewn", linear("wood_weathered"), cap0=False, cap1=True)
            k += 1
    # guy ropes from the edge poles, each pointing away from the tent's middle (they fan, never cross)
    for row, y in rows[1:]:
        for px, h in row:
            if abs(px) < 0.5:
                continue  # no rope straight out from a middle pole (it would hang like a T under the edge)
            topp = Vector((px, y, height(px, y) - 0.03))
            d = Vector((px * 0.35, y * 1.6, 0)).normalized()
            peg = topp + d * (h * 1.3)
            peg.z = 0.05
            b.sweep(path_line(topp, peg, 6, bend=lambda t: (0, 0, -0.06 * math.sin(math.pi * t))), ring_profile(lambda i, s: 0.009, 3, k), "cord", linear("cord"), cap0=False, cap1=False)
            b.sweep(path_line(peg + Vector((0, 0, -0.15)), peg + d * 0.06 + Vector((0, 0, 0.18)), 1), ring_profile(lambda i, s: 0.022, 5, k), "wood_hewn", linear("wood"), cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
            k += 1
    return b


def tent_family():
    """The family tent: long and low, its front long side open."""
    return tent("tent_family", 8.0, 4.4, ridge=[(-3.0, 2.85), (-1.0, 3.05), (1.0, 3.0), (3.0, 2.8)], front=[(-3.8, 1.6), (-1.3, 1.78), (1.3, 1.72), (3.8, 1.55)], back=[])


def tent_small():
    """A smaller tent, its front half closed."""
    return tent("tent_small", 5.0, 3.4, ridge=[(-1.4, 2.5), (1.2, 2.6)], front=[(-2.3, 1.45), (0.0, 1.55), (2.3, 1.4)], back=[], closed=("back", "left", "right", "front_part"), open_front=0.5)


def tent_shelter():
    """An open-sided shelter: the cloth on a ridge row and on short poles along both long edges."""
    return tent("tent_shelter", 5.2, 3.6, ridge=[(-1.6, 2.8), (1.6, 2.75)], front=[(-2.5, 1.7), (0.0, 1.8), (2.5, 1.7)], back=[(-2.5, 1.55), (0.0, 1.62), (2.5, 1.55)], closed=())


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


# ----- a small market (decision 66) -------------------------------------------------------------------
# A stall is a cloth awning tied at its four corners to the tops of four poles and sagging between
# them: no beam, no pole under the middle of anything, no crossing brace, no lattice. Goods stand on
# the ground and on a low board that rests on a stone at each end. Plain cloth tones from the palette.


def pole(b, base, height, seed):
    pts = path_line(base + Vector((0, 0, -0.12)), base + Vector((0, 0, height)), 4, bend=lambda t: (0.012 * math.sin(3 * t + seed), 0.0, 0.0))
    b.sweep(pts, ring_profile(lambda i, s: 0.03 - 0.004 * i / 4, 6, seed, rough=0.08), "wood_hewn", col_mix(linear("wood_weathered"), linear("bark"), 0.3), cap0=False, cap1=True)


def awning(b, w, d, h_front, h_back, tone, seed, cell=0.25):
    nx, ny = max(4, int(w / cell)), max(3, int(d / cell))
    base = linear(tone)
    top, bot = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            x, y = -w / 2 + w * u, -d / 2 + d * v
            z = h_front + (h_back - h_front) * v
            # the cloth sags between its four tied corners, most in the middle
            su, sv = 4 * u * (1 - u), 4 * v * (1 - v)
            z -= 0.1 * su * sv + 0.04 * (su + sv) * 0.5
            z += 0.012 * n3(Vector((x, y, 0)), 2.0, seed)
            c = col_mix(col_scale(base, 0.82), base, 0.5 + 0.5 * n3(Vector((x * 3, y * 3, 0)), 1.0, seed + 1))
            top.append(b.v((x, y, z), c))
            bot.append(b.v((x, y, z - 0.01), col_scale(c, 0.55)))
    for j in range(ny):
        for i in range(nx):
            q = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]
            b.face([top[k] for k in q], "cloth", None, True)
            b.face([bot[k] for k in reversed(q)], "cloth", None, True)


def pot(b, c, kind, seed):
    c = Vector(c)
    if kind == "jar":
        prof = [(0.0, 0.0), (0.09, 0.0), (0.15, 0.12), (0.16, 0.24), (0.1, 0.36), (0.06, 0.4), (0.07, 0.43), (0.0, 0.43)]
        mat, col = "pottery", lambda j, k, p: col_mix(linear("clay_pot"), linear("clay_pot_dark"), 0.3 + 0.3 * n3(p, 3.0, seed))
    elif kind == "bowl":
        prof = [(0.0, 0.0), (0.06, 0.0), (0.13, 0.05), (0.15, 0.08), (0.12, 0.07), (0.0, 0.05)]
        mat, col = "pottery", lambda j, k, p: col_mix(linear("clay_pot"), linear("earth_light"), 0.4)
    else:  # a basket of plaited straw, a little wider at the top
        prof = [(0.0, 0.0), (0.13, 0.0), (0.16, 0.08), (0.18, 0.18), (0.15, 0.17), (0.0, 0.12)]
        mat, col = "thatch", lambda j, k, p: col_mix(linear("straw_dark"), linear("straw"), 0.5 + 0.4 * n3(p, 6.0, seed))
    b.lathe(prof, 9, mat, col, center=c, wobble=0.04, seed=seed)


def stall(name, w, d, tone, goods_board, goods_ground):
    rng = rng_for(name)
    b = Builder()
    # high enough that a seller stands under it without touching the cloth
    hf, hb = rng.uniform(2.1, 2.2), rng.uniform(1.98, 2.05)
    for sx in (-1, 1):
        for sy in (-1, 1):
            pole(b, Vector((sx * w / 2, sy * d / 2, 0.0)), hf if sy < 0 else hb, rng.random() * 5)
    awning(b, w + 0.08, d + 0.08, hf + 0.01, hb + 0.01, tone, rng.random() * 5)
    # the low board on a stone at each end
    bw, bd = w * 0.7, 0.36
    for sx in (-1, 1):
        b.blob((sx * bw * 0.42, 0.0, 0.12), (0.12, 0.16, 0.13), "rock", linear("stone"), subdiv=1, amp=0.15, seed=rng.random() * 5)
    b.rounded_box((0.0, 0.0, 0.27), (bw / 2, bd / 2, 0.025), 0.01, (4, 1, 1), "wood_hewn", linear("wood_weathered"))
    for k, kind in enumerate(goods_board):
        x = -bw / 2 + bw * (k + 0.5) / len(goods_board) + rng.uniform(-0.05, 0.05)
        pot(b, (x, rng.uniform(-0.06, 0.06), 0.295), kind, rng.random() * 5)
    for kind, (x, y) in goods_ground:
        pot(b, (x, y, 0.0), kind, rng.random() * 5)
    return b


def market_stall_a():
    return stall("market_stall_a", 2.4, 1.6, "cloth_undyed", ["bowl", "jar", "bowl", "basket"], [("jar", (-0.9, -0.95)), ("jar", (-0.6, -1.05)), ("basket", (0.8, -1.0))])


def market_stall_b():
    return stall("market_stall_b", 2.0, 1.5, "cloth_ochre", ["basket", "basket", "bowl"], [("basket", (-0.7, -0.95)), ("bowl", (0.4, -1.0)), ("bowl", (0.7, -0.9)), ("jar", (1.15, 0.2))])


def market_stall_c():
    return stall("market_stall_c", 2.6, 1.7, "cloth_sage", ["jar", "jar", "bowl", "bowl", "jar"], [("jar", (-1.0, -1.0)), ("basket", (0.2, -1.05)), ("jar", (1.45, -0.3))])


MODELS = [
    ("tent_family", "Family tent: long and low, dark woven cloth peaking over a row of poles, front side open, side cloths to the ground, guy ropes fanning out", tent_family),
    ("tent_small", "Smaller long tent of dark woven cloth, front half closed", tent_small),
    ("tent_shelter", "Open-sided shelter: cloth over a ridge row and short edge poles, no side cloths", tent_shelter),
    ("pen_stone", "Low pen of rough stones with one opening", pen_stone),
    ("market_stall_a", "Market stall: an undyed cloth awning sagging between four corner poles, pots, bowls and a basket on a low board and on the ground", market_stall_a),
    ("market_stall_b", "Market stall: an ochre cloth awning on four corner poles, baskets and bowls on a low board and on the ground", market_stall_b),
    ("market_stall_c", "Market stall: a sage cloth awning on four corner poles, jars and bowls on a low board and on the ground", market_stall_c),
]

# smooth bodies: only edges sharper than this are hard
SHARP_ANGLE = 75.0

CATEGORY = {name: ("market" if name.startswith("market") else "camp") for name, _d, _f in MODELS}
