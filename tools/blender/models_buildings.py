"""Mud houses, the store, walls, a wattle fence, the smithy and the building ground's furniture.

The houses follow what the reference pages say of houses in ancient Israel (docs/history-notes.md);
nothing describes houses before the Flood, so the look is a labelled game assumption:
- thick walls of sun-dried mud brick, plastered with clay, some whitewashed, some on a foot of two
  or three courses of rough stone, a little uneven, worn soft at the corners, darker near the ground;
- a flat roof of packed earth with a slight fall and a low lip of earth round it (not a parapet), a
  clay drain spout, the ends of the roof beams in a row under the roof line, a roller stone, a reed
  mat with produce drying and a jar on it; grass may grow on it;
- a doorway with a wooden lintel on two jambs and a threshold stone, a plank door standing open;
  small high windows with a lintel and a clay sill, without lattice;
- outside steps up to the roof (no ladders: their rungs would read as a row of crosses);
- the household's home: a small courtyard house of the poorer kind with an oven in the yard.
Nothing for worship anywhere: no altar, stand, booth, image or symbol.

Posts stand at the ends of beams only; no fence, frame or rack reads as a row of crosses or T shapes
from the game's view (CONTRIBUTING section 3).
"""

import math

from tevah_lib import Builder, Matrix, Vector, chamfer_profile, col_mix, col_scale, fbm, linear, n3, path_line, ring_profile, rng_for, rot_z

IRON_C = linear("iron")
EDGE_IRON = linear("iron_edge")
MUD = linear("mud")
MUD_LIGHT = linear("mud_light")
MUD_DARK = linear("mud_dark")
STAIN = linear("mud_stain")
WHITE = linear("whitewash")
WHITE_WORN = linear("whitewash_worn")


OCHRE = linear("plaster_ochre")
OCHRE_PALE = linear("plaster_ochre_pale")
LIME = linear("limewash_warm")
MORTAR = linear("mortar_earth")

# The finish of a house's walls (a game assumption, like the houses themselves): bare mud plaster, a
# pale ochre clay plaster, a warm limewash or a whitewash. Houses differ by their finish, so that a
# settlement is not one tone, and every finish is lighter than the trodden earth round it.
FINISHES = ("mud", "ochre", "lime", "white")


def wall_col(seed, white=False, finish=None):
    """Plaster colour, by hand: the house's finish, uneven in tone and lighter higher up the wall;
    large patches of fresh plaster where it was renewed; in one or two worn places the mud bricks show
    through (courses with staggered joints that stop inside their own course); a darker band at the
    foot where rain splashes and feet pass, deepest where the wall meets the ground."""
    finish = finish or ("white" if white else "mud")

    def f(p, nrm):
        n1 = 0.5 + 0.5 * fbm(p, 0.8, seed, 2)
        if finish in ("white", "lime"):
            hi, lo = (WHITE, WHITE_WORN) if finish == "white" else (LIME, OCHRE_PALE)
            wear = smooth01(0.5 + 0.9 * fbm(p, 0.9, seed, 2))
            c = col_mix(hi, lo, wear)
            if wear > 0.8:
                c = col_mix(c, MUD_LIGHT, (wear - 0.8) * 3.5)
        elif finish == "ochre":
            c = col_mix(OCHRE, OCHRE_PALE, n1)
        else:
            c = col_mix(MUD, MUD_LIGHT, 0.45 + 0.55 * n1)
        # renewed plaster: broad lighter patches with soft edges
        patch = n3(p, 0.45, seed + 31)
        if patch > 0.25:
            fresh = {"mud": OCHRE, "ochre": OCHRE_PALE, "lime": WHITE, "white": WHITE}[finish]
            c = col_mix(c, fresh, 0.6 * smooth01((patch - 0.25) * 4))
        elif patch < -0.4 and finish != "mud":
            # older plaster gone dull
            c = col_mix(c, MUD_LIGHT, 0.35 * smooth01((-0.4 - patch) * 4))
        # worn spots where the bricks show
        worn = n3(p, 0.7, seed + 47)
        if worn > 0.5 and 0.3 < p.z < 1.9:
            row = math.floor(p.z / 0.11)
            u = (p.x + p.y) / 0.34 + 0.5 * (row % 2)
            joint = min(p.z / 0.11 - row, 1.0 - (p.z / 0.11 - row)) < 0.12 or min(u % 1.0, 1.0 - u % 1.0) < 0.06
            brick = col_scale(MUD_DARK, 0.95) if joint else col_mix(MUD_DARK, MUD, 0.45)
            c = col_mix(c, brick, smooth01((worn - 0.5) * 6))
        # lighter higher up, where neither splash nor hands reach
        c = col_scale(c, 0.94 + 0.08 * smooth01((p.z - 0.6) / 1.6))
        # the foot: darker where rain splashes and feet pass, deepest at the ground (a soft band, never a line)
        g = smooth01(1 - p.z / 0.95)
        g = g * (0.85 + 0.3 * (0.5 + 0.5 * n3(p, 2.0, seed + 5)))
        return col_mix(c, STAIN, min(0.85, 0.9 * g))

    return f


def smooth01(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def roof_col(seed, lift=0.0):
    """Packed earth of a roof: uneven in tone, with patches of fresh clay where it was mended.
    `lift` (0 to 1) makes a roof of fresher, paler clay, so that roofs differ from house to house."""

    def f(p, nrm):
        c = col_mix(MUD_DARK, MUD, 0.5 + 0.5 * fbm(p, 0.6, seed, 2))
        if lift > 0.0:
            c = col_mix(c, OCHRE, 0.55 * lift)
        patch = n3(p, 0.9, seed + 21)
        if patch > 0.3:
            c = col_mix(c, MUD_LIGHT, min(1.0, (patch - 0.3) * 4) * 0.8)
        elif patch < -0.42:
            c = col_mix(c, linear("earth_deep"), min(1.0, (-0.42 - patch) * 4) * 0.5)
        return c

    return f


def stone_col(seed):
    """Rough stones in a foot course: a patchwork of greys and earth by a cellular-ish noise."""

    def f(p, nrm):
        q = Vector((math.floor(p.x / 0.35 + 0.5 * math.floor(p.z / 0.22)), math.floor(p.y / 0.35), math.floor(p.z / 0.22)))
        t = 0.5 + 0.5 * n3(q, 0.77, seed)
        c = col_mix(linear("stone_dark"), linear("stone_light"), t)
        c = col_mix(c, linear("earth_light"), 0.25 * (0.5 + 0.5 * n3(q, 1.31, seed + 4)))
        frac = (p.z / 0.22) % 1.0
        if frac < 0.12:
            c = col_scale(c, 0.7)  # mortar line of earth
        return c

    return f


def block(b, lo, hi, col, mat="mud_wall", radius=0.09, amp=0.025, seed=0.0, cell=0.5, deform=None, low_rows=1.0):
    """A worn mud block between two corners (rounded edges, uneven faces). `low_rows` above 1 draws
    the rows of the lattice closer together near the foot (same count of rows), so that a wall's
    darker foot and its contact with the ground have vertices to show on."""
    lo, hi = Vector(lo), Vector(hi)
    c = (lo + hi) / 2
    half = (hi - lo) / 2
    res = tuple(max(1, int(round(2 * half[i] / cell))) for i in range(3))

    def dfm(p):
        if low_rows != 1.0 and half.z > 1e-6:
            t = max(0.0, min(1.0, (p.z + half.z) / (2 * half.z)))
            p = Vector((p.x, p.y, -half.z + 2 * half.z * t ** low_rows))
        q = p + Vector((fbm(p + c, 1.3, seed, 2), fbm(p + c, 1.3, seed + 3, 2), fbm(p + c, 1.3, seed + 6, 2))) * amp
        return deform(q) if deform else q

    b.rounded_box(c, half, radius, res, mat, col, deform=dfm)


def stone_run(b, rng, p0, p1, outward, z0, z1, courses, seed, length=(0.42, 0.8), max_proud=None, ragged_ends=(0.0, 0.0)):
    """Rough stones laid in courses on the face of a foot between p0 and p1 (ground points on the
    face), proud of it toward `outward`. Each stone is one flat face, uneven in outline and tilted a
    little its own way, so that each catches the sun differently; a thin dark joint of earth shows
    round it (the face behind is mortar-dark). One flat face per stone, so no line runs across a
    stone, and joints are staggered from course to course and stop at the course's own edges: every
    joint keeps at least a third of the shortest stone away from each joint of the course below and
    above, so four stones never meet in one point (CONTRIBUTING section 3). `ragged_ends` lets each
    course start and end at its own place (up to that far beyond the run's start and end), for runs that meet another
    run at a slant, as the pen's segments do, so their ends do not line up either."""
    p0, p1 = Vector(p0), Vector(p1)
    p0.z = p1.z = 0.0
    out = Vector(outward).normalized()
    if (p1 - p0).cross(Vector((0, 0, 1))).dot(out) < 0:
        p0, p1 = p1, p0  # the stones' faces turn outward
    run = p1 - p0
    L = run.length
    if L < 0.25:
        return
    along = run / L
    up = Vector((0, 0, 1))
    ch = (z1 - z0) / courses
    gap = 0.024
    keep = length[0] / 3  # least distance between joints of neighbouring courses
    lo_u, hi_u = 0.0, L
    below = []  # joints (and ends) of the course below
    for r in range(courses):
        za, zb = z0 + ch * r + gap / 2, z0 + ch * (r + 1) - gap / 2
        start = -rng.uniform(0.0, ragged_ends[0]) if ragged_ends[0] else 0.0
        end = L + rng.uniform(0.0, ragged_ends[1]) if ragged_ends[1] else L
        u = start - (rng.uniform(0.25, 0.6) * length[0] if r % 2 else 0.0)
        cuts = [start]
        while u < end - 0.08:
            sl = rng.uniform(*length)
            # move the joint along until it is clear of every joint of the course below
            for _try in range(12):
                j = u + sl
                if j >= end - 0.08 or all(abs(j - q) >= keep for q in below):
                    break
                sl += keep * 0.5
            u += sl
            cuts.append(min(end, u))
        if cuts[-1] < end:
            cuts.append(end)
        # no sliver of a stone at either end of a course: a short end piece joins its neighbour
        if len(cuts) > 2 and cuts[-1] - cuts[-2] < 0.2:
            del cuts[-2]
        if len(cuts) > 2 and cuts[1] - max(cuts[0], start) < 0.2:
            del cuts[1]
        below = cuts[1:-1] + ([start] if start != 0.0 else []) + ([end] if end != L else [])
        for ua, ub in zip(cuts, cuts[1:]):
            ua, ub = max(ua, start) + gap / 2, min(ub, end) - gap / 2
            if ub - ua < 0.14:
                continue
            tone = rng.random()
            base = col_mix(linear("stone_dark"), linear("stone_light"), 0.1 + 0.9 * tone)
            base = col_mix(base, linear("earth_light"), 0.4 * rng.random())
            # the stone's face is a plane, a little proud of the foot and tilted its own way
            proud = rng.uniform(0.03, 0.06)
            tu, tv = rng.uniform(-0.12, 0.12), rng.uniform(-0.05, 0.18)
            uc, zc = (ua + ub) / 2, (za + zb) / 2
            h = (zb - za) / 2
            # an uneven outline: the corners pulled in by different amounts, the top a little lower at one end
            cs = ((ua + rng.uniform(0.0, 0.05), za + rng.uniform(0.0, 0.03)), (ub - rng.uniform(0.0, 0.05), za + rng.uniform(0.0, 0.03)),
                  (ub - rng.uniform(0.0, 0.06), zb - rng.uniform(0.0, 0.05)), (ua + rng.uniform(0.0, 0.06), zb - rng.uniform(0.0, 0.05)))
            ids = []
            for uu, zz in cs:
                depth = proud + tu * (uu - uc) + tv * (zc - zz) * 0.5
                if max_proud is not None:
                    depth = min(depth, max_proud)
                q = p0 + along * uu + up * zz + out * max(0.01, depth)
                # the colour changes only with height (lighter at the top, where the sun falls), so the
                # face's diagonal never shows
                ids.append(b.v(q, col_scale(base, 0.85 + 0.25 * (zz - za) / max(1e-6, 2 * h))))
            b.face(ids, "rock", None, smooth=False)


def lean_in(b, start, centre, height, amount):
    """Walls that lean in a little: pull every vertex added since `start` toward the centre with height."""
    for i in range(start, len(b.verts)):
        p = b.verts[i]
        f = 1 - amount * max(0.0, p.z) / height
        p.x = centre.x + (p.x - centre.x) * f
        p.y = centre.y + (p.y - centre.y) * f


def beam_end(b, p, direction, length, r, seed):
    d = Vector(direction).normalized()
    pts = [Vector(p) - d * 0.15, Vector(p) + d * length]
    rings = b.sweep(pts, ring_profile(lambda i, s: r, 5, seed, rough=0.12), "wood_hewn", linear("wood_weathered"), cap0=False, cap1=False)
    ring = rings[-1][0]
    centre = b.v(pts[-1], linear("wood_dark"))
    for k in range(len(ring)):
        b.face([centre, ring[k], ring[(k + 1) % len(ring)]], "wood_end", None, smooth=False, cols=[linear("wood_dark"), linear("wood_weathered"), linear("wood_weathered")])


def door_leaf(b, hinge, width, height, angle, seed):
    """A plain door of vertical boards standing ajar (no battens: they would make crosses)."""
    boards = 3
    bw = width / boards
    rot = rot_z(angle)
    for k in range(boards):
        x0 = k * bw + 0.006
        x1 = (k + 1) * bw - 0.006
        shade = 0.85 + 0.15 * ((k * 37 + int(seed * 10)) % 5) / 4
        col = col_scale(linear("wood_dark"), shade)
        corners = [Vector((x0, -0.025, 0.02)), Vector((x1, -0.025, 0.02)), Vector((x1, 0.025, height - 0.02 * k)), Vector((x0, 0.025, height - 0.02 * k))]
        lo = Vector((x0, -0.025, 0.02))
        hi = Vector((x1, 0.025, height - 0.03 * (k % 2)))
        bb = Builder()
        bb.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.01, (1, 1, 1), "wood_hewn", col)
        b.merge(bb, Matrix.Translation(Vector(hinge)) @ rot.to_4x4())


def window(b, centre, w, h, facing, lintel=True):
    """A small, high window: a dark opening with its reveal going into the wall, a short wooden lintel
    above it and a sill of clay below. No lattice, no bars."""
    d = Vector(facing).normalized()
    side = Vector((-d.y, d.x, 0))
    up = Vector((0, 0, 1))
    c = Vector(centre)
    dark = linear("charcoal")
    shade = col_scale(MUD_DARK, 0.55)
    # a shaded reveal round the opening, then the dark opening itself, both just proud of the plaster
    band = 0.045
    outer = [c + side * sx * (w / 2 + band) + up * sz * (h / 2 + band) + d * 0.035 for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    inner = [c + side * sx * w / 2 + up * sz * h / 2 + d * 0.04 for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    ids_o = [b.v(q, shade) for q in outer]
    ids_i = [b.v(q, col_mix(shade, dark, 0.6)) for q in inner]
    for k in range(4):
        k1 = (k + 1) % 4
        b.face([ids_o[k], ids_o[k1], ids_i[k1], ids_i[k]], "mud_wall", None, smooth=False)
    ids_d = [b.v(q + d * 0.002, dark) for q in inner]
    b.face(ids_d, "mud_wall", None, smooth=False)
    if lintel:
        p0 = c + up * (h / 2 + 0.06) - side * (w / 2 + 0.14) + d * 0.04
        p1 = c + up * (h / 2 + 0.06) + side * (w / 2 + 0.14) + d * 0.04
        beam(b, p0, p1, 0.1, 0.08, linear("wood_weathered"), c.x + c.y, segs=1)
        lo = c - up * (h / 2 + 0.05) - side * (w / 2 + 0.06) + d * 0.0
        hi = c - up * (h / 2 - 0.0) + side * (w / 2 + 0.06) + d * 0.07
        b.rounded_box((lo + hi) / 2, Vector((abs(hi.x - lo.x), abs(hi.y - lo.y), abs(hi.z - lo.z))) / 2, 0.015, (1, 1, 1), "mud_wall", MUD_LIGHT)


def door_frame(b, x_left, x_right, y_front, t, door_h, seed):
    """A doorway's wooden lintel and jambs set into the wall's thickness, and a threshold stone. The
    lintel rests on the two jambs at its ends."""
    wood = col_mix(linear("wood_weathered"), linear("wood_dark"), 0.3)
    for x in (x_left + 0.05, x_right - 0.05):
        lo = Vector((x - 0.05, y_front + 0.04, 0.05))
        hi = Vector((x + 0.05, y_front + t - 0.04, door_h))
        b.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.012, (1, 1, 2), "wood_hewn", wood)
    beam(b, Vector((x_left - 0.18, y_front - 0.03, door_h + 0.07)), Vector((x_right + 0.18, y_front - 0.03, door_h + 0.07)), 0.16, 0.14, wood, seed, segs=1)
    tc = Vector(((x_left + x_right) / 2, y_front + t * 0.4, 0.0))
    b.rounded_box(tc, Vector(((x_right - x_left) / 2 + 0.06, t * 0.55, 0.05)), 0.03, (1, 1, 1), "rock", lambda p, n: col_mix(linear("stone"), linear("stone_light"), 0.5 + 0.5 * n3(p, 4.0, seed)),
                  deform=lambda q: q + Vector((0, 0, 0.012 * n3(q, 3.0, seed + 1))))


def house(b, rng, x0, y0, w, d, h, seed, white=False, finish=None, stone_foot=False, door_x=None, door_w=0.9, door_h=1.8, beam_side="front", windows=1, grass=False, lean=0.025, roof_fall="back", roof_things=True, cell=0.95, foot_faces=("front", "left", "right", "back"), stone_len=(0.5, 0.92)):
    """One flat-roofed room by hand: uneven walls with a soft top edge and rounded corners, a framed
    doorway with a threshold and a plank door standing open, small high windows with lintels, stones
    of the footing showing in places, a flat roof of trodden earth with a low lip of earth round it
    (to hold the earth; not a parapet), beam ends under the roof line, a drain spout, and what people
    keep on a roof.

    (x0, y0) is the front-left corner on the ground; the front faces -y. Returns the roof height.
    """
    start = len(b.verts)
    t = 0.45  # wall thickness
    col = wall_col(seed, white, finish)
    x1, y1 = x0 + w, y0 + d
    foot = 0.0
    rows = 1.7  # wall rows drawn toward the foot (block's low_rows)

    def top_edge(q, seed=seed):
        # the top of a wall is soft and a little irregular
        if q.z > 0.1:
            q = q.copy()
            q.z += 0.05 * n3(Vector((q.x * 1.3 + q.y, 0, 0)), 1.0, seed + 70)
        return q

    if stone_foot:
        foot = 0.55
        # the core of the foot is mortar-dark: the stones laid on its faces (stone_run) show it in their joints
        sc = lambda p, n: col_mix(linear("stone_dark"), MORTAR, 0.55 + 0.25 * n3(p, 2.0, seed))
        sd = seed + 1
        block(b, (x0 - 0.04, y0 - 0.04, -0.05), (x0 + t + 0.04, y1 + 0.04, foot), sc, mat="rock", radius=0.06, amp=0.04, seed=sd, cell=1.2)
        block(b, (x1 - t - 0.04, y0 - 0.04, -0.05), (x1 + 0.04, y1 + 0.04, foot), sc, mat="rock", radius=0.06, amp=0.04, seed=sd + 1, cell=1.2)
        block(b, (x0 + t, y1 - t - 0.04, -0.05), (x1 - t, y1 + 0.04, foot), sc, mat="rock", radius=0.06, amp=0.04, seed=sd + 2, cell=1.2)
    # side and back walls
    block(b, (x0, y0, foot - 0.05), (x0 + t, y1, h), col, radius=0.07, amp=0.035, seed=seed + 2, cell=cell, deform=top_edge, low_rows=rows)
    block(b, (x1 - t, y0, foot - 0.05), (x1, y1, h), col, radius=0.07, amp=0.035, seed=seed + 3, cell=cell, deform=top_edge, low_rows=rows)
    block(b, (x0 + t - 0.05, y1 - t, foot - 0.05), (x1 - t + 0.05, y1, h), col, radius=0.07, amp=0.035, seed=seed + 4, cell=cell, deform=top_edge, low_rows=rows)
    # front wall with a framed doorway
    dx = door_x if door_x is not None else x0 + w * rng.uniform(0.3, 0.6)
    a, bb = dx - door_w / 2, dx + door_w / 2
    if stone_foot:
        block(b, (x0 + t, y0 - 0.04, -0.05), (a, y0 + t, foot), sc, mat="rock", radius=0.06, amp=0.02, seed=seed + 5, cell=1.2)
        block(b, (bb, y0 - 0.04, -0.05), (x1 - t, y0 + t, foot), sc, mat="rock", radius=0.06, amp=0.02, seed=seed + 6, cell=1.2)
        # two courses of rough stones on every face of the foot that stands free (step 26e: the camera
        # turns, so the back is seen too; a face against another room is left out); the doorway
        # leaves its gap
        srng = rng_for(f"stones{seed}")
        e = 0.045
        runs = [("front", (x0 - e, y0 - e), (a - 0.02, y0 - e), (0, -1, 0)), ("front", (bb + 0.02, y0 - e), (x1 + e, y0 - e), (0, -1, 0)),
                ("left", (x0 - e, y0 - e), (x0 - e, y1 + e), (-1, 0, 0)), ("right", (x1 + e, y0 - e), (x1 + e, y1 + e), (1, 0, 0)),
                ("back", (x0 - e, y1 + e), (x1 + e, y1 + e), (0, 1, 0))]
        for face_name, p0, p1, out in runs:
            if face_name not in foot_faces:
                continue
            stone_run(b, srng, Vector(p0).to_3d(), Vector(p1).to_3d(), out, -0.03, foot + 0.01, 2, seed, length=stone_len)
    else:
        # stones of the footing show here and there along the foot: short runs of one low course
        srng = rng_for(f"footing{seed}")
        e = 0.03
        for k in range(3):
            L = srng.uniform(0.7, 1.2)
            if k == 0:
                xs = srng.uniform(x0 + 0.2, x1 - 0.2 - L)
                if xs < dx + door_w / 2 + 0.1 and xs + L > dx - door_w / 2 - 0.1:
                    xs = x1 - 0.25 - L if dx < (x0 + x1) / 2 else x0 + 0.25
                p0, p1, out = (xs, y0 - e), (xs + L, y0 - e), (0, -1, 0)
            else:
                ys = srng.uniform(y0 + 0.2, y1 - 0.2 - L)
                xw = x0 - e if k == 1 else x1 + e
                p0, p1, out = (xw, ys), (xw, ys + L), (-1 if k == 1 else 1, 0, 0)
            stone_run(b, srng, Vector(p0).to_3d(), Vector(p1).to_3d(), out, -0.04, 0.2, 1, seed + k, length=(0.28, 0.5))
    block(b, (x0 + t - 0.05, y0, foot - 0.05), (a, y0 + t, h), col, radius=0.07, amp=0.035, seed=seed + 7, cell=cell, deform=top_edge, low_rows=rows)
    block(b, (bb, y0, foot - 0.05), (x1 - t + 0.05, y0 + t, h), col, radius=0.07, amp=0.035, seed=seed + 8, cell=cell, deform=top_edge, low_rows=rows)
    block(b, (a - 0.05, y0, door_h + 0.14), (bb + 0.05, y0 + t, h), col, radius=0.08, amp=0.02, seed=seed + 9, cell=cell, deform=top_edge)
    door_frame(b, a, bb, y0, t, door_h, seed + 90)
    # dark earth floor inside
    block(b, (x0 + t - 0.05, y0 + 0.1, -0.05), (x1 - t + 0.05, y1 - t + 0.05, 0.05), lambda p, n: col_mix(linear("earth_deep"), linear("charcoal"), 0.4), mat="earth_trodden", radius=0.03, amp=0.01, seed=seed + 10, cell=9.0)
    door_leaf(b, (bb - 0.12, y0 + t - 0.04, 0.06), door_w * 0.82, door_h - 0.12, math.radians(180 - 62), seed)
    # windows: small, high
    for k in range(windows):
        wx = x0 + w * (0.2 + 0.6 * ((k + 1) / (windows + 1)))
        if abs(wx - dx) < door_w:
            wx = x1 - t - 0.6 if dx < (x0 + x1) / 2 else x0 + t + 0.6
        window(b, (wx, y0, h * 0.74), 0.34, 0.26, (0, -1, 0))
    # roof: beams across the short span, their ends showing in a row under the roof line
    roof_lo = h - 0.02
    roof_t = 0.3
    fall = 0.06
    hx, hy = w / 2 + 0.1, d / 2 + 0.1

    def roof_deform(p):
        """A slight fall for the water, a sag in the middle, an uneven trodden surface."""
        q = p.copy()
        rel = (q.y + d / 2) / d if roof_fall == "back" else (q.x + w / 2) / w
        if q.z > 0:
            u, v = min(1.0, abs(q.x) / hx), min(1.0, abs(q.y) / hy)
            q.z -= fall * rel
            q.z -= 0.06 * (1 - u * u) * (1 - v * v)
            q.z += 0.025 * fbm(q, 1.4, seed + 11, 3)
        return q

    # roofs differ from house to house: some of fresh, paler clay, some older and darker
    lift = (seed * 0.618034) % 1.0
    block(b, (x0 - 0.1, y0 - 0.1, roof_lo), (x1 + 0.1, y1 + 0.1, roof_lo + roof_t), roof_col(seed, lift), mat="earth_trodden", radius=0.1, amp=0.02, seed=seed + 12, cell=1.3, deform=roof_deform)
    top = roof_lo + roof_t
    # a low lip of earth round the roof's edge holds the earth and the water (with a gap at the spout)
    lip_col = roof_col(seed + 13, lift)
    lip = 0.14 if cell < 1.2 else 0.0
    spout_x = x1 - 0.5 if roof_fall == "back" else x1 + 0.1
    for (p0, p1) in (((x0 - 0.08, y0 - 0.08), (x1 + 0.08, y0 + 0.1)), ((x0 - 0.08, y1 - 0.1), (spout_x - 0.15, y1 + 0.08)), ((spout_x + 0.15, y1 - 0.1), (x1 + 0.08, y1 + 0.08)),
                     ((x0 - 0.08, y0 + 0.1), (x0 + 0.1, y1 - 0.1)), ((x1 - 0.1, y0 + 0.1), (x1 + 0.08, y1 - 0.1))):
        if lip <= 0.0:
            break
        zf = top - fall * (0.5 if p0[1] > y0 + 0.5 else 0.0) - 0.04
        block(b, (p0[0], p0[1], zf - 0.06), (p1[0], p1[1], zf + lip), lip_col, mat="earth_trodden", radius=0.06, amp=0.015, seed=seed + 14 + p0[0], cell=2.0)
    # drain spout: a short clay channel out over the back wall
    sy = y1 + 0.05
    sz = top - fall - 0.02
    if lip > 0.0:
        b.sweep([Vector((spout_x, sy - 0.15, sz)), Vector((spout_x, sy + 0.38, sz - 0.08))], lambda i, s_: [(0.05, -0.06), (0.05, 0.06), (-0.03, 0.07), (-0.05, 0.0), (-0.03, -0.07)], "pottery", linear("clay_pot_dark"), cap0=False, cap1=True, up=(0, 0, 1))
    n_beams = max(3, int(w / 0.75)) if cell < 1.2 else 2
    for k in range(n_beams):
        bx = x0 + t + (w - 2 * t) * (k + 0.5) / n_beams + rng.uniform(-0.04, 0.04)
        yb = y0 if beam_side == "front" else y1
        dirv = (0, -1, 0) if beam_side == "front" else (0, 1, 0)
        beam_end(b, (bx, yb + (0.1 if beam_side == "front" else -0.1), roof_lo - 0.06), dirv, rng.uniform(0.14, 0.22), rng.uniform(0.07, 0.09), seed + k)
    if grass:
        for k in range(3):
            gp = Vector((rng.uniform(x0 + 0.5, x1 - 0.5), rng.uniform(y0 + 0.5, y1 - 0.5), top - 0.05))
            b.blob(gp, (rng.uniform(0.25, 0.45), rng.uniform(0.2, 0.35), 0.08), "grass", col_mix(linear("grass"), linear("grass_dry"), rng.random() * 0.6), subdiv=1, amp=0.3, seed=seed + k, smooth=False)
    if roof_things:
        roof_items(b, rng, x0 + 0.5, y0 + 0.5, x1 - 0.5, y1 - 0.5, top - 0.06, seed, fine=(roof_things == "fine"))
    lean_in(b, start, Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0)), h, lean)
    return top


PRODUCE = (("clay_pot", "straw_dark"), ("straw", "straw_dark"), ("grass_dry", "earth_light"), ("leaf_shrub", "grass_dry"))


def roof_items(b, rng, xa, ya, xb, yb, z, seed, fine=False):
    """What people keep on a flat roof, different from house to house: a roller stone for rolling the
    earth smooth, reed mats with produce drying on them in a few small irregular heaps, jars."""
    if rng.random() < 0.75:
        # the roller: a short stone cylinder lying along x, near the front edge
        rx, ry = xa + (xb - xa) * rng.uniform(0.1, 0.4), ya + 0.15
        pts = [Vector((rx - 0.28, ry, z + 0.13)), Vector((rx + 0.28, ry, z + 0.13))]
        b.sweep(pts, ring_profile(lambda i, s_: 0.13, 8, seed, rough=0.06), "rock", linear("stone"), cap0=True, cap1=True, up=(0, 0, 1))
    for m in range(rng.choice((1, 1, 2)) if fine else 1):
        mx, my = xa + (xb - xa) * rng.uniform(0.35, 0.8), ya + (yb - ya) * rng.uniform(0.3, 0.75) - 0.8 * m
        mw, md = rng.uniform(0.45, 0.65), rng.uniform(0.32, 0.45)
        lo, hi = Vector((mx - mw, my - md, z)), Vector((mx + mw, my + md, z + 0.03))
        b.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.01, (2, 1, 1), "thatch", lambda p, n: col_mix(linear("straw_dark"), linear("straw"), 0.5 + 0.4 * math.sin(p.x * 40.0)))
        ca, cb = PRODUCE[rng.randrange(len(PRODUCE))]
        for h in range(rng.randrange(2, 5) if fine else rng.randrange(2, 4)):
            hx, hy = mx + rng.uniform(-mw * 0.6, mw * 0.6), my + rng.uniform(-md * 0.55, md * 0.55)
            b.blob((hx, hy, z + 0.035), (rng.uniform(0.1, 0.18), rng.uniform(0.08, 0.14), rng.uniform(0.03, 0.06)), "pottery",
                   lambda w_, d_, r_, ca=ca, cb=cb: col_mix(linear(ca), linear(cb), 0.4 + 0.5 * n3(w_, 9.0, seed + h)), subdiv=1, amp=0.3, freq=3.0, seed=seed + 2 + h, cuts=[((0, 0, -1), 0.3)], jitter=0.2, rng=rng)
    for k in range(rng.choice((0, 1, 1, 2))):
        jx, jy = xb - 0.25 - 0.45 * k, yb - 0.2
        hh = rng.uniform(0.45, 0.6)
        prof = [(0.0, 0.0), (0.1, 0.0), (0.19, hh * 0.45), (0.1, hh * 0.9), (0.09, hh), (0.0, hh * 0.95)]
        b.lathe(prof, 7, "pottery", lambda j, kk, pp: col_mix(linear("clay_pot"), linear("clay_pot_dark"), 0.3 + 0.3 * n3(pp, 3.0, k)), center=(jx, jy, z), wobble=0.03, seed=seed + k)


def steps(b, rng, x, y0, length, top, along="y", seed=0.0, white=False, width=0.75, side=1, finish=None):
    """Solid outside steps of mud on stone along a wall, rising toward +y (or +x): treads worn hollow
    and rounded at the nose, and a low side wall along the open side (no rail, no ladder)."""
    n = max(4, int(top / 0.3))
    rise = top / n
    run = length / n
    col = wall_col(seed + 40, white, finish)
    for k in range(n):
        z = rise * (k + 1)
        if along == "y":
            lo = (x if side > 0 else x - width, y0 + run * k, -0.05)
            hi = (x + width if side > 0 else x, y0 + run * (k + 1) + 0.05, z)
        else:
            lo = (y0 + run * k, x if side > 0 else x - width, -0.05)
            hi = (y0 + run * (k + 1) + 0.05, x + width if side > 0 else x, z)
        mid_x = (lo[0] + hi[0]) / 2

        def worn(q, z=z, mid_x=mid_x):
            if q.z > 0.0:
                q = q.copy()
                q.z -= 0.025 * max(0.0, 1.0 - abs(q.x) / (width / 2)) ** 2  # hollow in the middle of the tread
            return q

        block(b, lo, hi, col, radius=0.08, amp=0.02, seed=seed + k, cell=1.6, deform=worn)
    # the low side wall along the open side, rising with the steps
    if along == "y":
        xo = x + width if side > 0 else x - width
        xs = (xo, xo + 0.16) if side > 0 else (xo - 0.16, xo)
        for k in range(0, n, 2):
            z = rise * min(n, k + 2) + 0.25
            block(b, (xs[0], y0 + run * k, -0.05), (xs[1], y0 + run * min(n, k + 2) + 0.03, z), col, radius=0.06, amp=0.015, seed=seed + 50 + k, cell=1.0)


def oven(b, centre, seed):
    """A small domed clay oven for bread in the yard, its mouth facing the camera."""
    c = Vector(centre)
    prof = [(0.0, 0.0), (0.5, 0.0), (0.52, 0.2), (0.47, 0.45), (0.33, 0.66), (0.14, 0.76), (0.0, 0.78)]
    b.lathe([(r, z) for r, z in prof], 12, "mud_wall", lambda j, k, p: col_mix(MUD_LIGHT, linear("ash"), 0.25 * (p.z - c.z)), center=c, wobble=0.06, seed=seed)
    window(b, c + Vector((0, -0.49, 0.25)), 0.26, 0.24, (0, -1, 0.1), lintel=False)


def yard_wall(b, rng, pts, h, seed, white=False, gap=None, finish=None):
    """A low yard wall along a polyline of corners; `gap` = (segment index, t0, t1) leaves an opening."""
    col = wall_col(seed, white, finish)
    t = 0.4
    for i in range(len(pts) - 1):
        p0, p1 = Vector(pts[i]), Vector(pts[i + 1])
        spans = [(0.0, 1.0)]
        if gap and gap[0] == i:
            spans = [(0.0, gap[1]), (gap[2], 1.0)]
        for s0, s1 in spans:
            a = p0.lerp(p1, s0)
            e = p0.lerp(p1, s1)
            L = (e - a).length
            if L < 0.2:
                continue
            ang = math.atan2(e.y - a.y, e.x - a.x)
            bb = Builder()
            hh = h * rng.uniform(0.92, 1.05)
            block(bb, (0, -t / 2, -0.05), (L + (t / 2 if s1 == 1.0 else 0), t / 2, hh), col, radius=0.12, amp=0.03, seed=seed + i, cell=0.6, low_rows=1.6, deform=lambda q, hh=hh: Vector((q.x, q.y, q.z + 0.06 * n3(Vector((q.x, 0, 0)), 0.8, seed + i) if q.z > 0 else q.z)))
            b.merge(bb, Matrix.Translation(a.to_3d()) @ rot_z(ang).to_4x4())


# ----- houses ---------------------------------------------------------------------------------------


def dwelling_a():
    """One room of plain mud, outside steps up the right side wall."""
    rng = rng_for("dwelling_a")
    b = Builder()
    w, d, h = 5.0, 4.2, 2.6
    top = house(b, rng, -w / 2, -d / 2, w, d, h, 1.0, finish="ochre", door_x=-0.6, windows=1)
    steps(b, rng, w / 2, -d / 2 + 0.3, d - 0.4, top - 0.05, seed=3.0, finish="ochre")
    return b


def dwelling_b():
    """Whitewashed on a stone foot, with a lower room attached on the left."""
    rng = rng_for("dwelling_b")
    b = Builder()
    w, d, h = 5.4, 4.6, 2.8
    house(b, rng, -w / 2 + 1.2, -d / 2, w, d, h, 5.0, white=True, stone_foot=True, door_x=1.6, windows=1, cell=1.05, foot_faces=("front", "right", "back"))
    house(b, rng, -w / 2 - 2.0, -d / 2 + 0.5, 3.3, 3.4, 2.1, 6.0, finish="lime", stone_foot=True, foot_faces=("front", "left", "back"), stone_len=(0.6, 1.05), door_x=-w / 2 - 0.4, door_h=1.75, windows=0, beam_side="back", grass=True, roof_things=False, cell=1.5)
    return b


def dwelling_c():
    """A better-off house: stone foot, an upper room on the roof, outside steps on the left."""
    rng = rng_for("dwelling_c")
    b = Builder()
    w, d, h = 6.0, 4.8, 2.8
    top = house(b, rng, -w / 2, -d / 2, w, d, h, 9.0, finish="lime", stone_foot=True, door_x=0.8, windows=1, cell=1.15, roof_things=False)
    # the upper room stands on the roof, its door opening onto the roof
    up = Builder()
    house(up, rng, 0.3, -d / 2 + 1.6, 2.6, 3.0, 2.2, 10.0, finish="ochre", door_x=1.2, door_h=1.75, windows=0, lean=0.02, beam_side="back", roof_things=False, cell=1.5)
    b.merge(up, Matrix.Translation(Vector((0, 0, top - 0.08))))
    steps(b, rng, -w / 2, -d / 2 + 0.3, d - 0.4, top - 0.05, seed=11.0, side=-1, finish="lime")
    return b


def dwelling_d():
    """A small poor house: plain mud, low, grass on the roof, no steps."""
    rng = rng_for("dwelling_d")
    b = Builder()
    house(b, rng, -2.0, -1.7, 4.0, 3.4, 2.3, 13.0, door_x=0.5, door_h=1.75, windows=0, grass=True, lean=0.035)
    return b


def jar(b, c, h, r, seed, col_a="clay_pot", col_b="clay_pot_dark"):
    prof = [(0.0, 0.0), (r * 0.5, 0.0), (r * 0.95, h * 0.3), (r, h * 0.55), (r * 0.62, h * 0.88), (r * 0.42, h * 0.95), (r * 0.48, h), (0.0, h * 0.95)]
    b.lathe(prof, 10, "pottery", lambda j, k, p: col_mix(linear(col_a), linear(col_b), 0.3 + 0.3 * n3(p, 3.0, seed)), center=c, wobble=0.03, seed=seed)


def firewood(b, rng, x0, y, z0, length, seed):
    """A small stack of split firewood lying along a wall (along x), its cut ends at the sides."""
    k = 0
    for row in range(3):
        for i in range(4 - row):
            yy = y + 0.15 * i + 0.075 * row + rng.uniform(-0.02, 0.02)
            z = z0 + 0.075 + 0.13 * row
            r = rng.uniform(0.055, 0.07)
            pts = [Vector((x0, yy, z)), Vector((x0 + length, yy, z + rng.uniform(-0.01, 0.01)))]
            b.sweep(pts, ring_profile(lambda ii, s_, r=r: r, 7, seed + k, rough=0.12), "bark_conifer", col_mix(linear("bark"), linear("wood_weathered"), 0.5), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
            k += 1


def reed_shade(b, rng, cx, cy, w, d, h, seed):
    """A reed shade on four corner poles: a flat mat of reeds tied at its corners to the pole tops,
    sagging a little between them. No pole under the middle, no crossing braces."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            base = Vector((cx + sx * w / 2, cy + sy * d / 2, 0.0))
            pts = path_line(base + Vector((0, 0, -0.1)), base + Vector((0, 0, h)), 3, bend=lambda t_, sx=sx: (0.01 * sx * math.sin(math.pi * t_), 0.0, 0.0))
            b.sweep(pts, ring_profile(lambda i, s_: 0.035, 6, seed + sx + sy, rough=0.08), "wood_hewn", col_mix(linear("wood_weathered"), linear("bark"), 0.3), cap0=False, cap1=True)
    nx, ny = 6, 4
    top, bot = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            x, y = cx - w / 2 - 0.05 + (w + 0.1) * u, cy - d / 2 - 0.05 + (d + 0.1) * v
            z = h + 0.01 - 0.1 * (4 * u * (1 - u)) * (4 * v * (1 - v)) - 0.03 * (4 * u * (1 - u))
            c = col_mix(linear("straw_dark"), linear("straw"), 0.45 + 0.35 * math.sin(x * 25.0 + 0.3 * n3(Vector((x, y, 0)), 2.0, seed)))
            top.append(b.v((x, y, z + 0.02), c))
            bot.append(b.v((x, y, z), col_scale(c, 0.6)))
    for j in range(ny):
        for i in range(nx):
            q = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]
            b.face([top[k] for k in q], "thatch", None, True)
            b.face([bot[k] for k in reversed(q)], "thatch", None, True)


def home_courtyard():
    """The household's home: a small courtyard house of the poorer kind. Two rooms along the back,
    a walled yard in front with one opening; in the yard an oven, a grinding stone, storage jars, a
    water jar on a stand, a mud-brick bench, a reed mat, a reed shade on four poles, firewood, and
    the household's tools leaning on the yard wall; steps from the yard to the roof."""
    rng = rng_for("home_courtyard")
    b = Builder()
    top = house(b, rng, -4.2, 0.6, 5.0, 4.2, 2.6, 21.0, finish="ochre", door_x=-1.4, windows=1, roof_things="fine", cell=0.8)
    house(b, rng, 0.8, 0.9, 3.4, 3.9, 2.2, 22.0, door_x=2.4, door_h=1.75, windows=0, beam_side="back", grass=True, roof_things=False, cell=1.5)
    steps(b, rng, 0.75, -2.6, 3.2, top - 0.05, seed=23.0, side=-1, width=0.7, finish="ochre")
    yard = [(-4.2, 0.7), (-4.2, -4.6), (4.2, -4.6), (4.2, 0.95)]
    yard_wall(b, rng, yard, 1.5, 24.0, gap=(1, 0.55, 0.72), finish="ochre")
    oven(b, (2.8, -3.4, 0.0), 25.0)
    # the yard's beaten earth
    b.patch((0, -1.9, 0.0), lambda a: 1 / math.sqrt((math.cos(a) / 3.9) ** 2 + (math.sin(a) / 2.55) ** 2), 3, 16, lambda x, y, rel, a: 0.015 - 0.02 * rel, lambda c, rel: "earth_trodden", lambda p, rel: col_mix(linear("earth"), linear("earth_deep"), 0.2 + 0.25 * n3(p, 0.8, 26.0)))
    # a bench of mud brick along the left yard wall
    block(b, (-3.98, -3.6, -0.05), (-3.55, -1.6, 0.45), wall_col(27.0), radius=0.08, amp=0.02, seed=27.0, cell=1.0)
    # the grinding stone: a saddle-shaped lower stone and the rubbing stone on it
    gx, gy = -2.4, -3.6
    b.blob((gx, gy, 0.08), (0.36, 0.22, 0.12), "rock", linear("stone"), subdiv=2, amp=0.08, seed=28, cuts=[((0, 0, 1), 0.6)])
    b.blob((gx + 0.05, gy, 0.2), (0.16, 0.07, 0.05), "rock", linear("stone_dark"), subdiv=1, amp=0.1, seed=29)
    # storage jars of different sizes against the back wall of the left room's front, and a water jar on a stand
    for k, (x, hh, r) in enumerate(((-3.7, 0.95, 0.26), (-3.2, 0.7, 0.2), (-2.8, 0.55, 0.16))):
        jar(b, (x, 0.2, 0.0), hh, r, 30 + k)
    b.lathe([(0.0, 0.0), (0.16, 0.0), (0.12, 0.08), (0.11, 0.3), (0.15, 0.34), (0.0, 0.34)], 9, "pottery", linear("clay_pot_dark"), center=(1.9, -0.6, 0.0), wobble=0.03, seed=34)
    jar(b, (1.9, -0.6, 0.33), 0.55, 0.19, 35)
    # a reed mat on the ground by the bench
    lo, hi = Vector((-3.4, -3.3, 0.0)), Vector((-2.3, -2.5, 0.025))
    b.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.008, (2, 2, 1), "thatch", lambda p, n: col_mix(linear("straw_dark"), linear("straw"), 0.5 + 0.4 * math.sin(p.x * 45.0)))
    # a reed shade on four corner poles over the bench corner
    reed_shade(b, rng, -2.9, -2.6, 1.8, 1.6, 2.05, 36.0)
    # firewood against the right yard wall, near the oven
    firewood(b, rng, 3.0, -2.6, 0.0, 0.9, 37.0)
    # the household's tools lean at a slant against the front wall of the left room
    lean_tool(b, "axe", (-0.6, 0.3, 0.0), 1, 0.8, 38)
    lean_tool(b, "adze", (0.25, 0.36, 0.0), 1, 0.62, 39)
    return b


def store_home():
    """The store at home: a low, thick-walled room with a flat roof and storage jars by the wall."""
    rng = rng_for("store_home")
    b = Builder()
    house(b, rng, -2.0, -1.5, 4.0, 3.0, 2.1, 31.0, door_x=-0.6, door_w=0.8, door_h=1.75, windows=0, grass=False, lean=0.03)
    for k, x in enumerate((0.55, 1.05, 1.5)):
        h = rng.uniform(0.75, 0.95)
        prof = [(0.0, 0.0), (0.14, 0.0), (0.27, h * 0.25), (0.3, h * 0.55), (0.2, h * 0.88), (0.12, h * 0.95), (0.14, h), (0.1, h), (0.08, h * 0.94)]
        b.lathe(prof, 10, "pottery", lambda j, kk, p: col_mix(linear("clay_pot"), linear("clay_pot_dark"), 0.3 + 0.3 * n3(p, 3.0, k)), center=(x, -1.85 + (k % 2) * 0.1, 0.0), wobble=0.03, seed=k)
    return b


def settlement_cluster(name, specs):
    """Several houses standing close (roof to roof), each rotated a little."""
    b = Builder()
    for fn, (x, y, ang) in specs:
        b.merge(fn(), Matrix.Translation(Vector((x, y, 0))) @ rot_z(ang).to_4x4())
    return b


# ----- walls, fence ----------------------------------------------------------------------------------


def wall_piece():
    """A low settlement wall of mud on a stone foot, a straight piece of 4 m. The renderer sets these
    end to end along the wall's line (render/objects.ts); there is no end or gap piece."""
    b = Builder()
    h = 1.3
    seed = 41.0
    a, e = -2.0, 2.0
    block(b, (a - 0.04, -0.3, -0.05), (e + 0.04, 0.3, 0.45), stone_col(seed), mat="rock", radius=0.05, amp=0.05, seed=seed, cell=0.3)
    block(b, (a, -0.24, 0.4), (e, 0.24, h), wall_col(seed), radius=0.06, amp=0.03, seed=seed + 1, cell=0.5,
          deform=lambda q: Vector((q.x, q.y, q.z + 0.05 * n3(Vector((q.x, 0, 0)), 1.1, seed) if q.z > 0 else q.z)))
    return b


FENCE_LEN = 4.0
FENCE_END_TOP = 0.94  # the weave's top at both ends of a piece, so that pieces laid end to end meet


def fence_piece():
    """A low wattle fence, a straight piece of 4 m (the renderer sets a run of these end to end along
    the fence's line; there is no end or gap piece).

    One closed band of rods woven between stakes (step 26e: the camera turns, so the fence must hold
    from every side). The stakes stand inside the weave and end under its top, each at its own height;
    they show only as the weave's rhythm: the rods bulge out on one face where they pass in front of a
    stake and on the other face at the next, row by row, and the top rises a little over each stake.
    No stake, post or rail stands proud of the weave, so nothing upright crosses a level band from any
    side (CONTRIBUTING section 3, "a vertical line over a horizontal band"). The band is one surface,
    so the rods make no lattice when it is seen at a slant. The plan line and the top line are a little
    wavy (rods bent by hand); both are back to the straight line and to FENCE_END_TOP at the ends, so
    that pieces meet. Rows are drawn by the band's relief (a groove between rods) and by their tones,
    each rod's tone changing at its own place, staggered from row to row, never in one upright line.
    """
    rng = rng_for("fence_straight")
    b = Builder()
    L = FENCE_LEN
    a = -L / 2
    # stakes at uneven spacing (0.42 to 0.6 m), the first and last at the ends
    stakes = [a]
    while stakes[-1] < a + L - 0.7:
        stakes.append(stakes[-1] + rng.uniform(0.42, 0.6))
    stakes.append(a + L)
    # how high each stake reaches under the top (uneven); the top rises over it by this much
    lift = [0.0] + [rng.uniform(0.008, 0.03) for _ in stakes[1:-1]] + [0.0]
    r_rod = 0.025
    half = 0.045  # the band's half thickness at a groove (hides the stakes, 0.025 m round)
    bulge = 0.012  # how far a rod stands out where it passes in front of a stake

    def u_of(x):
        return (x - a) / L

    def plan(x):
        """The plan line's offset across (y): back to 0 at the ends."""
        u = u_of(x)
        return 0.055 * math.sin(math.pi * u) - 0.028 * math.sin(2 * math.pi * u + 0.4) * math.sin(math.pi * u)

    def stake_phase(x):
        """Where x lies between stakes: (index of the stake before it, fraction to the next)."""
        for k in range(len(stakes) - 1):
            if x <= stakes[k + 1] + 1e-9:
                return k, (x - stakes[k]) / (stakes[k + 1] - stakes[k])
        return len(stakes) - 2, 1.0

    def top(x):
        """The weave's top: wavy, rising a little over each stake; FENCE_END_TOP at the ends."""
        u = u_of(x)
        k, f = stake_phase(x)
        over = lift[k] * (1 - f) ** 2 + lift[k + 1] * f ** 2
        wave = 0.035 * math.sin(math.pi * u) * (0.6 + 0.4 * n3(Vector((x * 0.7, 3.0, 0)), 1.0, 7.0)) - 0.02 * math.sin(2 * math.pi * u)
        return FENCE_END_TOP + wave + over

    # rows of rods: the vertical grid has two lines per rod (its groove below and its crest)
    z0 = -0.06
    rows = int((FENCE_END_TOP - z0) / (2 * r_rod))
    # along: each stake gap in two steps (over the stake, and between), so the weave's swell reads
    xs = []
    for k in range(len(stakes) - 1):
        for s in range(2):
            xs.append(stakes[k] + (stakes[k + 1] - stakes[k]) * s / 2)
    xs.append(stakes[-1])
    # each rod's tone, changing at its own places along the row (staggered from row to row)
    wood = col_mix(linear("wood"), linear("wood_weathered"), 0.55)
    dark = col_mix(linear("wood_weathered"), linear("wood_dark"), 0.45)
    breaks = []
    for r in range(rows + 1):
        cuts, x = [], a + rng.uniform(0.2, 1.4)
        while x < a + L:
            cuts.append(x)
            x += rng.uniform(1.1, 2.2)
        breaks.append((cuts, [rng.uniform(0.82, 1.0) for _ in range(len(cuts) + 1)]))

    def tone(r, x, groove):
        cuts, shades = breaks[min(r, rows)]
        seg = sum(1 for c in cuts if x > c)
        c = col_scale(wood, shades[seg] * (1.0 + 0.05 * n3(Vector((x * 2.0, r * 0.37, 0)), 1.0, 13.0)))
        return col_mix(c, dark, 0.55) if groove else c

    def level(r, x):
        """The height of row line r at x: the rows share out the band up to its top there."""
        t = r / rows
        return z0 + (top(x) - z0) * t

    def offset(r, x, side, groove):
        """How far a face stands out from the plan line on `side` (+1 the back, -1 the front)."""
        if groove:
            return half
        k, f = stake_phase(x)
        # a rod is in front of stake k on one face and behind it on the other, row by row and stake
        # by stake: on this face it swells over the stakes it passes in front of
        w = math.cos(math.pi * f) * (1 if (r + k) % 2 == 0 else -1) * side
        return half + r_rod * 0.4 + bulge * max(0.0, w)

    faces = {}
    for side in (-1, 1):
        grid = []
        for line in range(2 * rows + 1):
            r, groove = line // 2, line % 2 == 0
            row = []
            for x in xs:
                z = level(line / 2.0, x)
                y = plan(x) + side * offset(r, x, side, groove)
                row.append(b.v(Vector((x, y, z)), tone(r, x, groove)))
            grid.append(row)
        faces[side] = grid
        for j in range(len(grid) - 1):
            # the wood's grain runs along the rods (the texture's v), each rod's grain from its own
            # place (so the texture's knots do not line up from row to row)
            r = j // 2
            du, dv = (r * 0.37) % 0.8, (r * 0.53) % 0.8
            for i in range(len(xs) - 1):
                q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
                uv = [(b.verts[c].z + du, b.verts[c].x + dv) for c in q]
                # outward on each face (front faces -y)
                if side < 0:
                    b.face(q, "wood_hewn", uv)
                else:
                    b.face(list(reversed(q)), "wood_hewn", list(reversed(uv)))
    # the top: the last rod's round back, joining the two faces
    front, back = faces[-1][-1], faces[1][-1]
    crest = [b.v(Vector((x, plan(x), top(x) + r_rod * 0.6)), tone(rows, x, False)) for x in xs]
    for i in range(len(xs) - 1):
        for q in ([front[i], front[i + 1], crest[i + 1], crest[i]], [crest[i], crest[i + 1], back[i + 1], back[i]]):
            b.face(q, "wood_hewn", [(b.verts[c].y * 2.0, b.verts[c].x) for c in q])
    # the two ends: the rods' cut ends against the last stake, closing the band
    for i, sgn in ((0, -1), (len(xs) - 1, 1)):
        # (wound to face -x at the start and +x at the end)
        for j in range(len(faces[-1]) - 1):
            q = [faces[-1][j][i], faces[-1][j + 1][i], faces[1][j + 1][i], faces[1][j][i]]
            b.face(q if sgn < 0 else list(reversed(q)), "wood_hewn")
        tri = [faces[-1][-1][i], crest[i], faces[1][-1][i]]
        b.face(tri if sgn < 0 else list(reversed(tri)), "wood_hewn")
    # the stakes, driven in and woven round: inside the band, each ending 3 to 8 cm under its top
    for k, sx in enumerate(stakes):
        x = min(max(sx, a + 0.03), a + L - 0.03)
        zt = top(x) - rng.uniform(0.03, 0.08)
        b.sweep(path_line((x, plan(x), -0.3), (x, plan(x), zt), 1), ring_profile(lambda i, s: 0.022, 5, k), "wood_hewn", linear("wood_dark"), cap0=False, cap1=True, cap_col=linear("wood_dark"))
    return b


# ----- the building ground's furniture -------------------------------------------------------------


def beam(b, p0, p1, w, h, col, seed, sag=0.0, segs=4):
    """A hewn beam: chamfered square section, slightly uneven, optional sag; end grain at both ends."""
    jit = lambda i, s, k: (0.008 * n3(Vector((s, k, 0)), 2.0, seed), 0.008 * n3(Vector((k, s, 0)), 2.0, seed + 1))
    pts = path_line(p0, p1, segs, bend=lambda t: (0, 0, -sag * math.sin(math.pi * t)))
    # the profile's first axis is vertical for a level beam: (h, w)
    b.sweep(pts, chamfer_profile(h, w, min(w, h) * 0.12, jit), "wood_hewn", col, cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"), smooth=False)


def trestle():
    """A trestle: a beam with splayed legs at its very ends (legs splay outward along the beam too,
    so from above the ends read as V shapes, not T shapes)."""
    rng = rng_for("trestle")
    b = Builder()
    L, H = 1.6, 0.8
    beam(b, (-L / 2, 0, H), (L / 2, 0, H), 0.16, 0.14, linear("wood"), 1.0, segs=2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            top = Vector((sx * (L / 2 - 0.08), sy * 0.05, H - 0.05))
            foot = Vector((sx * (L / 2 + 0.12), sy * 0.38, 0.0))
            b.sweep([top, foot], chamfer_profile(0.07, 0.07, 0.012), "wood_hewn", col_scale(linear("wood"), 0.9), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"), smooth=False)
    return b


def beam_stack():
    """Hewn beams stacked 3-3-2 on two bearers that do not stick out from under the stack."""
    rng = rng_for("beam_stack")
    b = Builder()
    L, s = 6.0, 0.3
    for x in (-L / 2 + 0.6, L / 2 - 0.6):
        beam(b, (x, -0.42, 0.08), (x, 0.42, 0.08), 0.2, 0.16, linear("wood_weathered"), x, segs=1)
    z = 0.16 + s / 2
    for row, count in enumerate((3, 3, 2)):
        for j in range(count):
            y = -(count - 1) * s / 2 + j * s + rng.uniform(-0.01, 0.01)
            dx = rng.uniform(-0.15, 0.15)
            col = col_mix(linear("wood"), linear("wood_light"), rng.random())
            beam(b, (-L / 2 + dx, y, z), (L / 2 + dx, y + rng.uniform(-0.02, 0.02), z), s - 0.02, s - 0.02, col, row * 3 + j, sag=0.01)
        z += s
    return b


def plank_stack():
    """Planks stacked flat in two columns, each layer a little offset, on two bearers."""
    rng = rng_for("plank_stack")
    b = Builder()
    L, pw, pt = 4.0, 0.32, 0.06
    for x in (-L / 2 + 0.5, L / 2 - 0.5):
        beam(b, (x, -0.38, 0.07), (x, 0.38, 0.07), 0.16, 0.14, linear("wood_weathered"), x, segs=1)
    for col_i, y in enumerate((-0.17, 0.17)):
        z = 0.14 + pt / 2
        for k in range(10):
            dx = rng.uniform(-0.12, 0.12)
            dy = rng.uniform(-0.015, 0.015)
            c = col_mix(linear("wood"), linear("wood_light"), rng.random())
            beam(b, (-L / 2 + dx, y + dy, z), (L / 2 + dx, y + dy, z), pw - 0.01, pt - 0.004, c, col_i * 20 + k, segs=2)
            z += pt
    return b


def pegs_line():
    """Two pegs with a line stretched between their tops (the line ends at the pegs)."""
    rng = rng_for("pegs_line")
    b = Builder()
    L = 10.0
    tops = []
    for sx in (-1, 1):
        base = Vector((sx * L / 2, 0, -0.15))
        top = Vector((sx * L / 2 - sx * 0.05, 0, 0.55))
        b.sweep([base, top], chamfer_profile(0.06, 0.06, 0.012), "wood_hewn", linear("wood"), cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"), smooth=False)
        tops.append(top - Vector((0, 0, 0.05)))
    pts = path_line(tops[0], tops[1], 12, bend=lambda t: (0, 0, -0.06 * math.sin(math.pi * t)))
    b.sweep(pts, ring_profile(lambda i, s: 0.008, 3, 1), "cord", linear("cord"), cap0=False, cap1=False)
    return b


# ----- smithy -----------------------------------------------------------------------------------------


def lean_tool(b, kind, foot, lean_to_y, length, seed):
    """A finished tool leaning at a slant, its head and handle in the plane of the game's view
    (so no T or cross shows from the camera): an axe or an adze."""
    from models_props import axe, adze

    fn = axe if kind == "axe" else adze
    tool = fn(length)
    # a clear slant seen from every side: leaning 22 degrees back onto the wall and 40 degrees
    # along it, so the handle never stands upright with its head across the top
    side = math.radians(40)  # both the same way: two tools never cross
    m = Matrix.Translation(Vector(foot)) @ Matrix.Rotation(side, 4, "Y") @ Matrix.Rotation(-math.radians(22), 4, "X")
    b.merge(tool, m)


def smithy():
    """A smith's open-fronted mud shelter: hearth of stone and clay with steady coals near the open
    front, bellows of hide beside it, an anvil stone on a block and a heap of charcoal in front, a
    bench with tool heads inside on the left, finished heads lying on a low wall at the front right."""
    rng = rng_for("smithy")
    b = Builder()
    w, d, h = 5.0, 3.0, 2.4
    x0, y0 = -w / 2, -d / 2
    t = 0.45
    col = wall_col(51.0)
    block(b, (x0, y0, -0.05), (x0 + t, y0 + d, h), col, seed=51.0)
    block(b, (x0 + w - t, y0, -0.05), (x0 + w, y0 + d, h), col, seed=52.0)
    block(b, (x0 + t - 0.05, y0 + d - t, -0.05), (x0 + w - t + 0.05, y0 + d, h), col, seed=53.0)
    # front beam resting on the ends of the two side walls (no post under it)
    beam(b, (x0 - 0.1, y0 + 0.15, h - 0.12), (x0 + w + 0.1, y0 + 0.15, h - 0.12), 0.22, 0.2, linear("wood_weathered"), 54.0, segs=3)
    block(b, (x0 - 0.12, y0 - 0.05, h + 0.0), (x0 + w + 0.12, y0 + d + 0.12, h + 0.3), roof_col(55.0), mat="earth_trodden", radius=0.12, amp=0.02, seed=55.0, cell=0.7)
    # beaten earth in and before the shelter, darkened by soot near the hearth
    b.patch((0.3, y0 + 0.4, 0.0), lambda a: 3.0 + 0.4 * math.cos(2 * a + 0.5), 3, 18, lambda x, y, rel, a: 0.02 * (1 - rel), lambda c, rel: "earth_trodden",
            lambda p, rel: col_mix(linear("charcoal"), linear("earth"), min(1.0, 0.35 + rel)))
    # hearth near the open front
    hx, hy = 0.7, y0 + 0.95
    block(b, (hx - 0.6, hy - 0.42, 0.0), (hx + 0.6, hy + 0.42, 0.7), stone_col(57.0), mat="rock", radius=0.1, amp=0.04, seed=57.0, cell=0.3)
    block(b, (hx - 0.62, hy + 0.2, 0.6), (hx + 0.62, hy + 0.5, 0.95), wall_col(57.5), radius=0.1, amp=0.03, seed=57.5, cell=0.3)
    b.patch((hx, hy - 0.06, 0.71), lambda a: 0.36 + 0.05 * math.cos(2 * a), 2, 10, lambda x, y, rel, a: 0.03 * (1 - rel), lambda c, rel: "coals", lambda p, rel: col_mix(linear("coal_glow"), linear("charcoal"), 0.25 + 0.6 * rel))
    # bellows: two hide bags with boards, a clay nozzle into the hearth
    for k, sx in enumerate((-0.3, 0.3)):
        c = Vector((hx + 1.15 + sx * 0.6, hy + sx, 0.17))
        b.blob(c, (0.26, 0.38, 0.15), "hide", col_mix(linear("hide_brown"), linear("hide_dark"), 0.4), subdiv=2, amp=0.12, seed=58 + k)
        lo, hi = c + Vector((-0.22, -0.32, 0.11)), c + Vector((0.22, 0.28, 0.15))
        b.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.01, (1, 1, 1), "wood_hewn", linear("wood_dark"))
    b.sweep([Vector((hx + 0.95, hy, 0.2)), Vector((hx + 0.5, hy, 0.38))], ring_profile(lambda i, s: 0.06 - 0.02 * i, 6, 3), "pottery", linear("clay_pot_dark"), cap0=False, cap1=True)
    # anvil stone on a wooden block, in front of the shelter
    ax, ay = 0.2, y0 - 0.7
    b.lathe([(0.0, 0.0), (0.3, 0.0), (0.27, 0.5), (0.0, 0.5)], 9, "wood_hewn", linear("wood_weathered"), center=(ax, ay, 0.0), wobble=0.05, seed=59)
    b.blob((ax, ay, 0.62), (0.26, 0.18, 0.13), "rock", linear("stone_dark"), subdiv=2, amp=0.08, seed=60, cuts=[((0, 0, 1), 0.55)])
    # charcoal heap at the front left
    for k in range(12):
        p = Vector((x0 + 1.0 + rng.uniform(-0.4, 0.4), y0 - 0.6 + rng.uniform(-0.3, 0.3), 0.06))
        b.blob(p, (0.22, 0.18, rng.uniform(0.12, 0.28)), "ash", col_mix(linear("charcoal"), linear("tar_crust"), rng.random() * 0.4), subdiv=1, amp=0.3, seed=61 + k, smooth=False, jitter=0.4, rng=rng)
    # bench inside on the left: a thick plank on two stone blocks at its ends, tool heads on it
    bx = x0 + t + 0.3
    block(b, (bx - 0.2, y0 + 0.4, 0.0), (bx + 0.2, y0 + 0.7, 0.5), stone_col(62.0), mat="rock", radius=0.05, amp=0.02, seed=62.0, cell=0.3)
    block(b, (bx - 0.2, y0 + 1.8, 0.0), (bx + 0.2, y0 + 2.1, 0.5), stone_col(63.0), mat="rock", radius=0.05, amp=0.02, seed=63.0, cell=0.3)
    beam(b, (bx, y0 + 0.3, 0.55), (bx, y0 + 2.2, 0.55), 0.5, 0.08, linear("wood"), 64.0, segs=2)
    from models_props import adze_head, axe_head

    for k, (fn, yy) in enumerate(((axe_head, 0.55), (adze_head, 0.95), (axe_head, 1.35), (adze_head, 1.75))):
        hb = fn()
        b.merge(hb, Matrix.Translation(Vector((bx + rng.uniform(-0.06, 0.06), y0 + yy, 0.62))) @ Matrix.Rotation(rng.uniform(0.5, 0.9), 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Y"))
    # a low wall at the front right; finished heads lie on its top, along it, without their handles
    # (step 26f: a hafted tool leaning by itself shows its head across its handle from some side the
    # camera turns to, a T; CONTRIBUTING section 3)
    wy = y0 - 1.3
    block(b, (1.2, wy, -0.05), (2.7, wy + 0.4, 1.0), wall_col(67.0), radius=0.12, amp=0.03, seed=67.0, cell=0.5)
    for fn, x, ang in ((axe_head, 1.6, 0.12), (adze_head, 2.3, -0.1)):
        hb = fn()
        b.merge(hb, Matrix.Translation(Vector((x, wy + 0.2, 1.03))) @ Matrix.Rotation(math.pi / 2 + ang, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Y"))
    return b


def leaf_blade(b, base, length, width, seed, tang=0.0, socket=0.0):
    """A plain leaf-shaped blade with a midrib (diamond section), along +y from `base`. An optional
    socket (for a spearhead) or tang (for a blade) continues it backward. No guard, no ornament."""
    base = Vector(base)
    n = 6
    pts = [base + Vector((0, length * i / n, 0)) for i in range(n + 1)]

    def prof(i, s):
        u = i / n
        wd = width * (math.sin(math.pi * min(1.0, 0.15 + u * 0.95)) ** 0.8) + 0.002
        th = 0.006 * (1 - u) + 0.001
        return [(0, -wd), (th, 0), (0, wd), (-th, 0)]

    b.sweep(pts, prof, "iron", lambda i, k, p: EDGE_IRON if k in (0, 2) else IRON_C, cap0=True, cap1=True, smooth=False, up=(0, 0, 1))
    if socket:
        b.sweep([base - Vector((0, socket, 0)), base + Vector((0, 0.01, 0))], ring_profile(lambda i, s: 0.014 + 0.004 * (1 - i), 6, seed), "iron", IRON_C, cap0=True, cap1=False)
    if tang:
        b.sweep([base - Vector((0, tang, 0)), base + Vector((0, 0.01, 0))], chamfer_profile(0.01, 0.022, 0.003), "iron", IRON_C, cap0=True, cap1=False, smooth=False)


def spear(length=2.0):
    """A spear along +z: a plain shaft and a leaf-shaped head (no cross-piece)."""
    b = Builder()
    b.sweep(path_line((0, 0, 0), (0, 0, length - 0.05), 4), ring_profile(lambda i, s: 0.016, 6, 1.0), "wood_hewn", col_mix(linear("wood"), linear("wood_dark"), 0.3), cap0=True, cap1=False, cap_mat="wood_end", cap_col=linear("wood_end"))
    head = Builder()
    leaf_blade(head, (0, 0, 0), 0.24, 0.035, 2.0, socket=0.08)
    b.merge(head, Matrix.Translation(Vector((0, 0, length - 0.02))) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    return b


def smith_wares_weapons():
    """The smith's wares that the household does not choose: three spears lying along a long low
    bench, side by side and never crossing (a shaft lies along the bench's edges, never across a
    level line), and spearheads and blades without handles or guards lying along a small bench of
    their own, end to end. Placed beside the smithy; can be left out."""
    rng = rng_for("smith_wares_weapons")
    b = Builder()
    for x in (-0.95, 0.95):
        block(b, (x - 0.15, -0.25, 0.0), (x + 0.15, 0.25, 0.38), stone_col(71.0 + x), mat="rock", radius=0.05, amp=0.02, seed=71.0 + x, cell=0.3)
    beam(b, (-1.2, 0.0, 0.42), (1.2, 0.0, 0.42), 0.5, 0.07, linear("wood"), 71.5, segs=2)
    for k, (y, ang) in enumerate(((-0.14, 0.02), (0.0, -0.015), (0.14, 0.01))):
        L = 2.0 - 0.1 * k
        # a spear is built along +z; lay it down along x on the bench top, head toward +x, the head
        # inside the bench's end (step 26f: it reached 2 cm past it)
        m = Matrix.Translation(Vector((-L / 2 - 0.12 + 0.05 * k, y, 0.475))) @ Matrix.Rotation(ang, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Y")
        b.merge(spear(L), m)
    # their own small bench beside it; the blades lie along it, end to end with gaps, never across
    # (step 26f: a blade across the board, seen along the bench, made a bar across its edges)
    by, bxo = -0.1, 2.4
    for x in (-0.65, 0.65):
        block(b, (bxo + x - 0.15, by - 0.2, 0.0), (bxo + x + 0.15, by + 0.2, 0.45), stone_col(72.0 + x), mat="rock", radius=0.05, amp=0.02, seed=72.0 + x, cell=0.3)
    beam(b, (bxo - 0.85, by, 0.5), (bxo + 0.85, by, 0.5), 0.45, 0.07, linear("wood"), 73.0, segs=2)
    for k, (x, y) in enumerate(((bxo - 0.62, by - 0.09), (bxo - 0.2, by + 0.08), (bxo + 0.22, by - 0.07), (bxo + 0.62, by + 0.09))):
        blade = Builder()
        if k % 2 == 0:
            leaf_blade(blade, (0, -0.12, 0), 0.24, 0.035, k, socket=0.08)
        else:
            leaf_blade(blade, (0, -0.15, 0), 0.32, 0.03, k, tang=0.08)
        # built along +y; turned to lie along the bench (x), a few degrees off it either way
        b.merge(blade, Matrix.Translation(Vector((x, y, 0.545))) @ Matrix.Rotation(-math.pi / 2 + rng.uniform(0.04, 0.1) * (1 if k % 2 else -1), 4, "Z"))
    return b


MODELS = [
    ("home_courtyard", "The household's home: small courtyard house of mud, two rooms, walled yard, oven, outside steps", home_courtyard),
    ("store_home", "Store at home: low thick-walled mud room with a flat roof and storage jars", store_home),
    ("dwelling_a", "Dwelling: one-room flat-roofed mud house with outside steps", dwelling_a),
    ("dwelling_b", "Dwelling: whitewashed mud house on a stone foot with a lower room attached", dwelling_b),
    ("dwelling_c", "Dwelling: better-off house on a stone foot with an upper room and outside steps", dwelling_c),
    ("dwelling_d", "Dwelling: small poor mud house, grass on the roof", dwelling_d),
    ("settlement_cluster_a", "Houses standing close together, roof to roof (settlement)", lambda: settlement_cluster("settlement_cluster_a", [(dwelling_a, (0, 0, 0.0)), (dwelling_d, (-5.0, 0.4, 0.05)), (dwelling_b, (2.5, 5.6, -0.04))])),
    ("settlement_cluster_b", "Houses standing close together with an upper room (settlement)", lambda: settlement_cluster("settlement_cluster_b", [(dwelling_c, (0, 0, 0.0)), (dwelling_d, (6.3, 0.6, -0.06)), (dwelling_a, (-1.0, 6.0, 0.03))])),
    ("wall_straight", "Low settlement wall of mud on a stone foot, 4 m", wall_piece),
    ("fence_straight", "Low wattle fence, 4 m", fence_piece),
    ("smithy", "Smith's open-fronted mud shelter with hearth, bellows, anvil stone, charcoal, a bench and a low wall with tool heads", smithy),
    ("smith_wares_weapons", "Smith's wares: spears lying along a long bench, spearheads and blades without guards along a small one (optional, set beside the smithy)", smith_wares_weapons),
    ("trestle", "Building ground: a trestle with splayed legs at its ends", trestle),
    ("beam_stack", "Building ground: hewn beams stacked on bearers", beam_stack),
    ("plank_stack", "Building ground: planks stacked flat on bearers", plank_stack),
    ("pegs_line", "Building ground: two pegs with a line between them", pegs_line),
    ("home_courtyard_lod1", "Low-detail version of home_courtyard for distance (under 900 triangles)", home_courtyard),
    ("dwelling_a_lod1", "Low-detail version of dwelling_a (under 300 triangles)", dwelling_a),
    ("dwelling_b_lod1", "Low-detail version of dwelling_b (under 300 triangles)", dwelling_b),
    ("dwelling_c_lod1", "Low-detail version of dwelling_c (under 300 triangles)", dwelling_c),
    ("dwelling_d_lod1", "Low-detail version of dwelling_d (under 300 triangles)", dwelling_d),
]

# low-detail versions: the full model reduced by edge collapse to this many triangles (build.py)
DECIMATE = {"home_courtyard_lod1": 860, "dwelling_a_lod1": 290, "dwelling_b_lod1": 290, "dwelling_c_lod1": 290, "dwelling_d_lod1": 290}

CATEGORY = {name: "building" for name, _d, _f in MODELS}
for _n in ("trestle", "beam_stack", "plank_stack", "pegs_line"):
    CATEGORY[_n] = "ground"
for _n in ("wall_straight", "fence_straight"):
    CATEGORY[_n] = "wall"
CATEGORY["home_courtyard"] = "home"
CATEGORY["home_courtyard_lod1"] = "home_lod"
for _n in ("dwelling_a", "dwelling_b", "dwelling_c", "dwelling_d", "store_home"):
    CATEGORY[_n] = "house"
    CATEGORY[_n + "_lod1"] = "house_lod"

# The houses take a stronger ambient occlusion than the rest (build.py): darker at the wall's foot,
# in the yard's inner corners, under the lintels and the outside steps, so the mud houses stand off
# the trodden earth round them. It stays a soft falloff over most of a metre, never an outline round the house.
AO_STRENGTH = {n: 0.95 for n in ("home_courtyard", "store_home", "dwelling_a", "dwelling_b", "dwelling_c", "dwelling_d", "settlement_cluster_a", "settlement_cluster_b")}
for _n in list(AO_STRENGTH):
    if _n + "_lod1" in CATEGORY:
        AO_STRENGTH[_n + "_lod1"] = AO_STRENGTH[_n]
