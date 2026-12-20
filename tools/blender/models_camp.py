"""Tents of the tent dwellers, a stone pen and market stalls. (The livestock is in models_animals.py.)

The form of tents in that age is not described in anything read: dark woven cloth over several low
poles, held by guy ropes to pegs, is a game assumption. Poles stand under the cloth's peaks (the
cloth is pulled up into a point over each pole, never a level ridge on a pole: no T), and the guy
ropes fan outward from the poles on both long sides and never cross each other or a pole.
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


def tent(name, W, D, ridge, front, back, closed=("back", "left", "right"), cell=0.25, open_front=1.0):
    """A low, long tent of woven goat hair: the cloth rises over a row of ridge poles down the middle
    and over shorter poles along the front and back edges, pushed up into a point over each pole and
    sagging between, with soft folds in the sag that run along the woven strips. Side cloths reach
    the ground on the closed sides, hanging in a few soft folds; the open long side (front, -y) shows
    the shaded inside.

    ridge, front, back: lists of (x, height). Every pole stands under a peak of the cloth (never a
    level ridge on a post: no T); the edge poles stand a little inside the cloth's edge. Guy ropes run
    from the edge poles' peaks out to pegs on both long sides, fanning away from the middle so they
    never cross each other or a pole; the middle pole of a row has none (a rope straight out from it
    would hang like a T under the edge). The pegs stay close enough that from the far side of the tent
    they are hidden behind its ridge.
    """
    rng = rng_for(name)
    b = Builder()
    nx, ny = max(6, int(W / cell)), max(6, int(D / cell))
    inset = 0.14  # the edge poles stand this far inside the cloth's edge
    corner = 0.04  # the end poles of an edge row stand right under the cloth's corner
    # the end poles of the edge rows go to the corners, so the cloth's corner peaks over its pole and
    # no tip of cloth runs on past a pole top (a short T at the tent's end)
    def to_corners(row):
        if not row:
            return row
        far = max(abs(px) for px, _h in row)
        return [((W / 2 - corner) * math.copysign(1, px) if abs(px) == far else px, h) for px, h in row]

    front, back = to_corners(front), to_corners(back)

    def edge_y(px, row, side):
        far = max(abs(q) for q, _h in row)
        return side * (D / 2 - (corner if abs(px) == far else inset))

    def ridge_line(x, poles, h_sag):
        return peaks(x, poles, h_sag) if poles else 0.25

    def base_height(x, y):
        hr = ridge_line(x, ridge, 0.55)
        hf = ridge_line(x, front, 0.4)
        hb = ridge_line(x, back, 0.4)
        if y < 0:
            t = (y + D / 2) / (D / 2)
            return hf + (hr - hf) * t - 0.12 * math.sin(math.pi * t)
        t = y / (D / 2)
        return hr + (hb - hr) * t - 0.1 * math.sin(math.pi * t)

    pole_spots = [(px, 0.0, 0.16) for px, _h in ridge] + [(px, edge_y(px, front, -1), 0.1) for px, _h in front] + [(px, edge_y(px, back, 1), 0.1) for px, _h in back]

    def lift(x, y):
        """How much the poles push the cloth up here (a soft point over each pole)."""
        return max((a * math.exp(-((x - px) ** 2 + (y - py) ** 2) / 0.3) for px, py, a in pole_spots), default=0.0)

    def sag(x, y):
        """How far the cloth hangs below its poles here: 0 at a pole, more between them."""
        hr = ridge_line(x, ridge, 0.55)
        top = max(h for _x, h in ridge)
        return max(0.0, min(1.0, (top - hr) / 0.6 + 0.6 * (1 - math.exp(-min(abs(x - px) for px, _h in ridge) ** 2 / 0.5))))

    def fold(x, y):
        """Soft folds in the sagging cloth, running along the strips (along x), uneven in spacing."""
        ph = y * 2 * math.pi / 0.62 + 1.6 * n3(Vector((x * 0.5, y * 0.3, 0)), 1.0, 7.0)
        return -0.07 * sag(x, y) * (0.5 + 0.5 * math.sin(ph))

    def height(x, y):
        return base_height(x, y) + lift(x, y) + fold(x, y) + 0.02 * n3(Vector((x, y, 0)), 1.3, 3.0)

    zmax = max(h for _x, h in ridge) + 0.16
    strip_w = 0.62
    dark = linear("tent_cloth")
    light = linear("tent_cloth_light")

    def cloth_col(x, y, under=False, z=None, f=0.0):
        # woven strips run the length of the tent, sewn side by side, each a little different in tone
        # (goat hair of different animals); the cloth is darker in the troughs of its folds and where it
        # sags low between the poles
        k = int(math.floor((y + D / 2) / strip_w))
        tone = ((k * 0.618034 + 0.31) % 1.0)
        c = col_mix(dark, light, 0.05 + 0.75 * tone + 0.2 * (0.5 + 0.5 * n3(Vector((x * 0.7, y, 0)), 1.5, 4.0)))
        if z is not None:
            c = col_scale(c, 0.86 + 0.14 * max(0.0, min(1.0, z / zmax)))
        c = col_scale(c, 1.0 + 3.0 * f)
        return col_scale(c, 0.5) if under else c

    top, bot = {}, {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            x = -W / 2 + W * i / nx
            y = -D / 2 + D * j / ny
            z = height(x, y)
            top[(i, j)] = b.v((x, y, z), cloth_col(x, y, z=z, f=fold(x, y)))
            bot[(i, j)] = b.v((x, y, z - 0.05), cloth_col(x, y, True))
    for i in range(nx):
        for j in range(ny):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            b.face([top[k] for k in q], "cloth", None, True)
            b.face([bot[k] for k in reversed(q)], "cloth", None, True)
    # side cloths down to the ground, hanging in soft folds with a little flare at the foot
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
        along = Vector((-outward.y, outward.x, 0))
        for (i, j) in edge:
            p = b.verts[top[(i, j)]]
            s_ = p.dot(along)
            wave = 0.05 * math.sin(s_ * 2 * math.pi / 0.75 + 2.0 * n3(Vector((s_, 0, 0)), 0.8, 9.0))
            m = p + outward * (0.05 + 0.6 * wave)
            m.z = p.z * 0.5
            q = p + outward * (0.14 + wave)
            q.z = 0.02
            shade = 1.0 + 2.0 * wave
            mid.append(b.v(m, col_scale(cloth_col(p.x, p.y), 0.92 * shade)))
            low.append(b.v(q, col_scale(cloth_col(p.x, p.y), 0.82 * shade)))
        for k in range(len(edge) - 1):
            for upper, lower in ((([top[edge[k]], top[edge[k + 1]]]), (mid[k], mid[k + 1])), ((mid[k], mid[k + 1]), (low[k], low[k + 1]))):
                ids = [upper[0], upper[1], lower[1], lower[0]]
                b.face(ids, "cloth", None, True)
                b.face(list(reversed(ids)), "cloth", None, True, cols=[cloth_col(0, 0, True)] * 4)
    # the shaded floor inside: trodden earth, dark
    b.patch((0, 0, 0.0), lambda a: 1 / math.sqrt((math.cos(a) / (W / 2 - 0.2)) ** 2 + (math.sin(a) / (D / 2 - 0.2)) ** 2), 2, 16, lambda x, y, rel, a: 0.015, lambda c, rel: "earth_trodden", lambda p, rel: col_mix(linear("earth_deep"), linear("charcoal"), 0.4))
    # poles, each under a peak of the cloth
    rows = [(ridge, 0.0, 0)] + ([(front, -1, -1)] if front else []) + ([(back, 1, 1)] if back else [])
    k = 0
    for row, _y, side in rows:
        for px, h in row:
            y = edge_y(px, row, side) if side else 0.0
            # the top stays under the cloth as it is drawn: below the lowest of the grid points round the pole
            i0 = max(0, min(nx - 1, int((px + W / 2) / W * nx)))
            j0 = max(0, min(ny - 1, int((y + D / 2) / D * ny)))
            z_cloth = min(b.verts[top[(i0 + di, j0 + dj)]].z for di in (0, 1) for dj in (0, 1))
            b.sweep(path_line((px, y, -0.1), (px + rng.uniform(-0.02, 0.02), y, z_cloth - 0.07), 2), ring_profile(lambda i, s: 0.045, 6, k), "wood_hewn", linear("wood_weathered"), cap0=False, cap1=True)
            k += 1
    # guy ropes: from the cloth over each edge pole out to a peg, fanning away from the middle. Pegs
    # stay inside the distance at which the ridge hides them from the far side (the game's camera
    # looks down at 36 degrees at its closest), so no peg or rope end shows over the ridge.
    low_ridge = min(base_height(-W / 2 + W * i / 40, 0.0) for i in range(41))
    reach = max(0.8, min(1.6, low_ridge / math.tan(math.radians(36)) - D / 2 - 0.35))
    for row, _y, side in rows[1:]:
        for px, h in row:
            if abs(px) < 0.5:
                continue  # no rope straight out from a middle pole
            topp = Vector((px, side * D / 2, height(px, side * D / 2) - 0.03))  # tied at the cloth's edge over the pole
            d = Vector((px * 0.22, side * 1.0, 0)).normalized()
            peg = Vector((px, side * D / 2, 0.0)) + d * reach
            peg.z = 0.05
            b.sweep(path_line(topp, peg, 6, bend=lambda t: (0, 0, -0.05 * math.sin(math.pi * t))), ring_profile(lambda i, s: 0.011, 4, k), "cord", linear("cord"), cap0=False, cap1=False)
            # the peg leans away from the tent, its head just above the rope's end
            b.sweep(path_line(peg + Vector((0, 0, -0.15)) - d * 0.03, peg + d * 0.05 + Vector((0, 0, 0.09)), 1), ring_profile(lambda i, s: 0.024, 5, k), "wood_hewn", linear("wood"), cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
            k += 1
    return b


def tent_family():
    """The family tent: long and low, its front long side open."""
    return tent("tent_family", 8.0, 4.4, ridge=[(-3.0, 2.85), (-1.0, 3.05), (1.0, 3.0), (3.0, 2.8)], front=[(-3.8, 1.6), (-1.3, 1.78), (1.3, 1.72), (3.8, 1.55)], back=[(-3.8, 1.5), (-1.3, 1.66), (1.3, 1.62), (3.8, 1.45)])


def tent_small():
    """A smaller tent, its front half closed."""
    return tent("tent_small", 5.0, 3.4, ridge=[(-1.4, 2.5), (1.2, 2.6)], front=[(-2.3, 1.45), (0.0, 1.55), (2.3, 1.4)], back=[(-2.3, 1.35), (0.0, 1.45), (2.3, 1.3)], closed=("back", "left", "right", "front_part"), open_front=0.5)


def tent_shelter():
    """An open-sided shelter: the cloth on a ridge row and on short poles along both long edges."""
    return tent("tent_shelter", 5.2, 3.6, ridge=[(-1.6, 2.8), (1.6, 2.75)], front=[(-2.5, 1.7), (0.0, 1.8), (2.5, 1.7)], back=[(-2.5, 1.55), (0.0, 1.62), (2.5, 1.55)], closed=())


# ----- pen --------------------------------------------------------------------------------------------


# The pen's wall: its middle line through these corners (metres, x east, y north, the opening at the
# front between the last corner and the first), seven straight runs of uneven length. Step 26e: a
# ring of stones behind a head reads as a halo (CONTRIBUTING section 3), and the camera turns, so the
# pen is no ring from any side: an angular outline of straight runs, each with its own height.
# src/art/rounds.ts PEN_WALL holds the same corners (a unit test checks them against the built file).
PEN_HEIGHTS = [0.86, 0.78, 0.94, 0.82, 0.97, 0.74, 0.9]  # each run's top (m), each its own
PEN_CORNERS = [(1.5, -3.45), (4.4, -2.3), (5.15, 0.4), (3.2, 3.35), (-1.0, 3.7), (-4.6, 1.9), (-4.85, -1.6), (-1.4, -3.5)]


def pen_stone():
    """A low pen of rough stones with one opening toward the front: a dry wall of stones laid in
    rough courses on both faces round a core of rubble and earth, in seven straight runs of uneven
    length and height that meet at blunt corners (PEN_CORNERS).

    The wall is 0.6 m thick; the stones are laid within that thickness, never proud of it. Its
    footprint is the old ring's (src/art/rounds.ts PEN_RING: the herd's open middle and the ground
    round it, which the herder and the cattle keep to, stay where they were)."""
    from models_buildings import block, stone_run

    rng = rng_for("pen_stone")
    b = Builder()
    pts = [Vector((x, y, 0)) for x, y in PEN_CORNERS]
    n = len(pts)
    half, core = 0.3, 0.235
    for k in range(n - 1):
        first, last = k == 0, k == n - 2
        p0, p1 = pts[k], pts[k + 1]
        # each run reaches on into the next corner (its core overlaps the neighbour's); the two ends
        # at the opening stay square
        L = (p1 - p0).length + (0.0 if last else 0.25)
        ang = math.atan2(p1.y - p0.y, p1.x - p0.x)
        bb = Builder()
        h = PEN_HEIGHTS[k]
        rng.random()  # (the draw that once gave the height, kept so the stones' draws stay as they were)
        # the core: rubble and earth, dark between the stones; its top a rough cap of stones
        core_col = lambda p, nrm, s_=80.0 + k, h=h: (col_mix(linear("stone"), linear("stone_light"), 0.5 + 0.5 * n3(p, 3.0, s_)) if p.z > h - 0.1
                                                     else col_mix(linear("stone_dark"), linear("mortar_earth"), 0.5 + 0.3 * n3(p, 2.0, s_)))
        block(bb, (0.0 if first else -0.1, -core, -0.05), (L, core, h), core_col, mat="rock", radius=0.1, amp=0.03, seed=80.0 + k, cell=0.45)
        srng = rng_for(f"pen_stone{k}")
        for side in (-1, 1):
            y = side * core
            # where two runs meet at a corner, each course ends at its own place inside the
            # neighbour's wall, so the ends of the courses never line up into one joint; the two ends
            # at the opening stay square
            ragged = (0.0 if first else 0.1, 0.0 if last else 0.1)
            stone_run(bb, srng, Vector((0.02 if first else -0.08, y, 0)), Vector((L - 0.02 if last else L - 0.1, y, 0)), (0, side, 0), -0.04, h - 0.04, 3, 90.0 + k,
                      length=(0.32, 0.62), max_proud=half - core - 0.004, ragged_ends=ragged[::-1] if side > 0 else ragged)  # stone_run turns the run to face outward: the +y face runs the other way
        b.merge(bb, Matrix.Translation(p0) @ Matrix.Rotation(ang, 4, "Z"))
    return b


# ----- a small market (decision 66) -------------------------------------------------------------------
# A stall is a cloth awning tied at its four corners to the tops of four poles and sagging between
# them: no beam, no pole under the middle of anything, no crossing brace, no lattice. Goods stand on
# the ground and on a low board that rests on a stone at each end. Plain cloth tones from the palette.


def pole(b, base, height, seed):
    """A stout corner post of rough timber, a little thicker at the foot, slightly crooked."""
    pts = path_line(base + Vector((0, 0, -0.15)), base + Vector((0, 0, height)), 4, bend=lambda t: (0.015 * math.sin(3 * t + seed), 0.01 * math.sin(2 * t + seed), 0.0))
    b.sweep(pts, ring_profile(lambda i, s: 0.058 - 0.01 * i / 4, 7, seed, rough=0.1), "wood_hewn", col_mix(linear("wood_weathered"), linear("bark"), 0.3), cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))


def awning(b, w, d, h_front, h_back, tone, seed, cell=0.2, drop=0.36):
    """A cloth tied at its four corners to the post tops: it sags between them, most in the middle,
    with soft folds running from the corners where it is pulled; along the front and the two sides
    its edge hangs down a little as a loose drape, scalloped between the corners. One sheet, drawn
    from both sides (the underside darker); nothing under its middle."""
    nx, ny = max(4, int(w / cell)), max(3, int(d / cell))
    base = linear(tone)
    shade = linear("earth_deep")

    def surface(u, v):
        x, y = -w / 2 + w * u, -d / 2 + d * v
        z = h_front + (h_back - h_front) * v
        su, sv = 4 * u * (1 - u), 4 * v * (1 - v)
        z -= 0.2 * su * sv + 0.06 * (su + sv) * 0.5
        # folds from the tied corners: gentle ripples across the sag, strongest mid-way along each edge
        z -= 0.03 * (0.5 + 0.5 * math.sin(u * math.pi * 5 + 1.3 * n3(Vector((x, y, 0)), 1.2, seed))) * sv * (0.4 + 0.6 * su)
        z += 0.01 * n3(Vector((x, y, 0)), 2.0, seed)
        return Vector((x, y, z))

    def tint(p, f=1.0):
        c = col_mix(col_scale(base, 0.82), base, 0.5 + 0.5 * n3(Vector((p.x * 3, p.y * 3, 0)), 1.0, seed + 1))
        return col_scale(c, f)

    grid = {}
    for j in range(ny + 1):
        for i in range(nx + 1):
            grid[(i, j)] = surface(i / nx, j / ny)
    # the drape: rows hanging down from the front edge (j = 0) and the side edges (i = 0, i = nx),
    # deepest mid-way between two corners and nothing at a corner, where the cloth is tied
    def hang(p, t, outward):
        depth = drop * math.sin(math.pi * t) ** 0.8
        q1 = p + outward * 0.03 + Vector((0, 0, -0.55 * depth))
        q2 = p + outward * 0.05 + Vector((0, 0, -depth))
        return q1, q2

    def sheet(rows, cols_fn):
        """Faces between rows of points (each row a list), drawn on both sides; the points of a side
        are shared between its faces, so the cloth is shaded smoothly."""
        over = [[b.v(q, cols_fn(q, False)) for q in row] for row in rows]
        under = [[b.v(q, cols_fn(q, True)) for q in row] for row in rows]
        for r in range(len(rows) - 1):
            for k in range(len(rows[r]) - 1):
                quad = [(r, k), (r, k + 1), (r + 1, k + 1), (r + 1, k)]
                b.face([over[i][j] for i, j in quad], "cloth", None, True)
                b.face([under[i][j] for i, j in reversed(quad)], "cloth", None, True)

    def colour(q, under):
        return col_mix(tint(q, 0.55), shade, 0.2) if under else tint(q)

    rows = [[grid[(i, j)] for i in range(nx + 1)] for j in range(ny + 1)]
    sheet(rows, colour)
    front = [grid[(i, 0)] for i in range(nx + 1)]
    f1, f2 = zip(*(hang(p, i / nx, Vector((0, -1, 0))) for i, p in enumerate(front)))
    sheet([front, list(f1), list(f2)], lambda q, under: colour(q, under) if under else tint(q, 0.92))
    for i, outward in ((0, Vector((-1, 0, 0))), (nx, Vector((1, 0, 0)))):
        side = [grid[(i, j)] for j in range(ny + 1)]
        s1, s2 = zip(*(hang(p, j / ny, outward) for j, p in enumerate(side)))
        sheet([side, list(s1), list(s2)], lambda q, under: colour(q, under) if under else tint(q, 0.9))


def pot(b, c, kind, seed, turn=0.0):
    """A stall's goods. Baskets of plaited straw with corners (step 26e: the camera turns, and a round
    basket on a stall lies just behind a buyer's head from some side, which reads as a ring round it;
    CONTRIBUTING section 3): a square basket, wider at the top ("basket"), and a tall one ("tall").
    And plain round clay pots ("pot", decision 66: pots and baskets), which the stall keeps low on the
    ground under its awning at the back, near the seller's feet (`stall`), where no head has them
    just behind it.
    `turn` turns a basket about the upright (radians)."""
    c = Vector(c)
    if kind == "pot":
        prof = [(r * 0.85, z * 0.85) for r, z in [(0.0, 0.0), (0.09, 0.0), (0.15, 0.12), (0.16, 0.24), (0.1, 0.36), (0.06, 0.4), (0.07, 0.43), (0.0, 0.43)]]
        col = lambda j, k, p: col_mix(linear("clay_pot"), linear("clay_pot_dark"), 0.3 + 0.3 * n3(p, 3.0, seed))
        b.lathe(prof, 9, "pottery", col, center=c, wobble=0.04, seed=seed)
        return
    if kind == "tall":
        prof = [(0.0, 0.0), (0.14, 0.0), (0.17, 0.15), (0.2, 0.32), (0.17, 0.31), (0.0, 0.25)]
        col = lambda j, k, p: col_mix(linear("straw_dark"), linear("straw"), 0.45 + 0.4 * n3(p, 6.0, seed))
    else:  # a basket of plaited straw, a little wider at the top
        prof = [(0.0, 0.0), (0.16, 0.0), (0.2, 0.08), (0.23, 0.18), (0.2, 0.17), (0.0, 0.12)]
        col = lambda j, k, p: col_mix(linear("straw_dark"), linear("straw"), 0.5 + 0.4 * n3(p, 6.0, seed))
    one = Builder()
    inside = len(prof) - 2  # the rings of the inside, darker (the hollow in shade)
    one.lathe(prof, 4, "thatch", lambda j, k, p: col_scale(col(j, k, p), 0.55) if j >= inside else col(j, k, p), wobble=0.03, seed=seed, smooth=False)
    # the lathe's corners lie on the axes: a quarter of a quarter turn sets its sides square to them
    b.merge(one, Matrix.Translation(c) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 4, 4, "Z"))


def stall(name, w, d, tone, goods_board, goods_ground, pots):
    """A market stall (decision 66): an awning on four corner posts, a low board with baskets, baskets
    on the ground in front, and two clay pots on the ground under the awning's back edge, one at each
    side of where the seller stands (`pots`: (x, y), y towards the back; STALL_POTS)."""
    rng = rng_for(name)
    b = Builder()
    # high enough that a seller stands under it without touching the cloth
    hf, hb = rng.uniform(2.1, 2.2), rng.uniform(1.98, 2.05)
    for sx in (-1, 1):
        for sy in (-1, 1):
            # the post's top stays under the tied corner of the cloth
            pole(b, Vector((sx * w / 2, sy * d / 2, 0.0)), (hf if sy < 0 else hb) - 0.07, rng.random() * 5)
    awning(b, w + 0.12, d + 0.12, hf + 0.02, hb + 0.02, tone, rng.random() * 5)
    # the low board on a stone at each end
    bw, bd = w * 0.7, 0.36
    for sx in (-1, 1):
        b.blob((sx * bw * 0.42, 0.0, 0.12), (0.12, 0.16, 0.13), "rock", linear("stone"), subdiv=1, amp=0.15, seed=rng.random() * 5)
    b.rounded_box((0.0, 0.0, 0.27), (bw / 2, bd / 2, 0.025), 0.01, (4, 1, 1), "wood_hewn", linear("wood_weathered"))
    for k, kind in enumerate(goods_board):
        x = -bw / 2 + bw * (k + 0.5) / len(goods_board) + rng.uniform(-0.05, 0.05)
        pot(b, (x, rng.uniform(-0.06, 0.06), 0.295), kind, rng.random() * 5, rng.uniform(-0.15, 0.15))
    for kind, (x, y) in goods_ground:
        pot(b, (x, y, 0.0), kind, rng.random() * 5, rng.uniform(-0.2, 0.2))
    for x, y in pots:
        pot(b, (x, y, 0.0), "pot", rng.random() * 5)
    return b


# where each stall's two clay pots stand (metres; x across, y towards the back): on the ground under
# the back edge of the awning, behind the board, one at each side of the seller, who stands just behind
# the back posts (src/art/people.ts). Within about 0.6 m of the seller's feet, a pot shows below the
# seller's head from every side and tilt; from the steep tilts the cloth covers most of it. Further
# off (towards the board) it would lie round the seller's head seen from behind on a slope.
# src/art/rounds.ts STALL_POTS holds the same numbers (tests/unit/art/heads.test.ts reads the files).
STALL_POTS = {
    "market_stall_a": [(-0.42, 0.72), (0.44, 0.7)],
    "market_stall_b": [(-0.38, 0.72), (0.37, 0.73)],
    "market_stall_c": [(-0.44, 0.76), (0.42, 0.76)],
}


def market_stall_a():
    return stall("market_stall_a", 2.4, 1.6, "cloth_undyed", ["basket", "tall", "basket"], [("basket", (-0.8, -0.95)), ("tall", (0.75, -1.0))], STALL_POTS["market_stall_a"])


def market_stall_b():
    return stall("market_stall_b", 2.0, 1.5, "cloth_ochre", ["basket", "basket"], [("basket", (-0.7, -0.95)), ("tall", (0.55, -1.0))], STALL_POTS["market_stall_b"])


def market_stall_c():
    return stall("market_stall_c", 2.6, 1.7, "cloth_sage", ["tall", "basket", "basket"], [("basket", (-0.95, -1.0)), ("basket", (0.25, -1.05))], STALL_POTS["market_stall_c"])


MODELS = [
    ("tent_family", "Family tent: long and low, dark woven cloth peaking over a row of poles, front side open, side cloths to the ground, guy ropes fanning out", tent_family),
    ("tent_small", "Smaller long tent of dark woven cloth, front half closed", tent_small),
    ("tent_shelter", "Open-sided shelter: cloth over a ridge row and short edge poles, no side cloths", tent_shelter),
    ("pen_stone", "Low pen of rough stones with one opening", pen_stone),
    ("market_stall_a", "Market stall: an undyed cloth awning sagging between four corner poles, square baskets on a low board and on the ground, clay pots under the awning", market_stall_a),
    ("market_stall_b", "Market stall: an ochre cloth awning on four corner poles, square baskets on a low board and on the ground, clay pots under the awning", market_stall_b),
    ("market_stall_c", "Market stall: a sage cloth awning on four corner poles, square baskets on a low board and on the ground, clay pots under the awning", market_stall_c),
]

# smooth bodies: only edges sharper than this are hard
SHARP_ANGLE = 75.0

CATEGORY = {name: ("market" if name.startswith("market") else "camp") for name, _d, _f in MODELS}
