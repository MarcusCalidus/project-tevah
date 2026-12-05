"""Conifers, a stump, a felled trunk and a pile of logs.

A conifer here grows irregularly: the trunk leans or forks, boughs have uneven lengths and end in
ragged masses of needles, and gaps show the trunk. It is never a stack of cones or discs and never a
symmetric tiered cone (CONTRIBUTING section 3). The species of the resinous wood is not known; the
three habits (broad pine-like, tall narrow cypress-like, young) are a game assumption.
"""

import math

from tevah_lib import Builder, Vector, col_mix, col_scale, fbm, linear, n3, ring_profile, rng_for, rot_xyz

BARK = linear("bark")
BARK_DARK = linear("bark_dark")
BARK_RED = linear("bark_red")


def bark_col(seed):
    def f(i, k, p):
        t = 0.5 + 0.5 * n3(p, 2.2, seed)
        c = col_mix(BARK_DARK, BARK, t)
        return col_mix(c, BARK_RED, 0.25 * (0.5 + 0.5 * n3(p, 0.7, seed + 3)))

    return f


def end_fan(b, ring, at_end, rim_col, heart_col, centre, mat="wood_end"):
    """Cut end of a log: a fan with lighter sapwood at the rim and darker heartwood in the middle."""
    c = b.v(centre, heart_col)
    m = len(ring)
    for k in range(m):
        a, bb = ring[k], ring[(k + 1) % m]
        ids = [c, a, bb] if at_end else [c, bb, a]
        cols = [heart_col, rim_col, rim_col]
        pa, pb = b.verts[ids[1]], b.verts[ids[2]]
        uvs = [(0.0, 0.0), ((pa - b.verts[c]).length, 0.0), (0.0, (pb - b.verts[c]).length)]
        b.face(ids, mat, uvs, smooth=False, cols=cols)


def needle_col(rng, seed):
    base = col_mix(linear("needle_deep"), linear("needle"), 0.35 + 0.5 * rng.random())
    tip = col_mix(linear("needle"), linear("needle_light"), 0.4 + 0.6 * rng.random())

    def f(p, d, r):
        t = max(0.0, min(1.0, (r - 0.8) / 0.5))
        t = 0.6 * t + 0.4 * (0.5 + 0.5 * n3(p, 1.9, seed))
        return col_mix(base, tip, t)

    return f


def trunk_path(rng, height, lean, lean_dir, segs, wobble=0.25, seed=0.0, base=(0.0, 0.0)):
    pts = []
    dx, dy = math.cos(lean_dir), math.sin(lean_dir)
    for i in range(segs + 1):
        t = i / segs
        z = -0.15 + (height + 0.15) * t
        off = lean * height * t ** 1.5
        wx = wobble * n3(Vector((t * 2.3, 0.0, 0.0)), 1.0, seed)
        wy = wobble * n3(Vector((0.0, t * 2.3, 0.0)), 1.0, seed + 5)
        pts.append(Vector((base[0] + dx * off + wx * t, base[1] + dy * off + wy * t, z)))
    return pts


def add_trunk(b, pts, r0, r_top, sides, seed, flare=0.5):
    n = len(pts) - 1

    def radius(i, s):
        t = i / n
        z = pts[i].z
        r = r0 + (r_top - r0) * t ** 0.9
        r += r0 * flare * max(0.0, 1 - max(z, 0.0) / 0.9) ** 2
        return r

    b.sweep(pts, ring_profile(radius, sides, seed, rough=0.1), "bark_conifer", bark_col(seed), cap0=False, cap1=False)


def add_bough(b, start, direction, length, r0, seed, droop=0.0, rise=0.25, sides=4, segs=3):
    d = Vector(direction).normalized()
    pts = []
    for i in range(segs + 1):
        t = i / segs
        p = Vector(start) + d * length * t + Vector((0, 0, length * (rise * t * t - droop * t)))
        pts.append(p)
    rr = lambda i, s: r0 * (1 - 0.65 * i / segs)
    b.sweep(pts, ring_profile(rr, sides, seed, rough=0.08), "bark_conifer", bark_col(seed), cap0=False, cap1=True)
    return pts[-1], pts[len(pts) // 2]


def unit(rng):
    while True:
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
        if v.length > 1e-6:
            return v.normalized()


def needle_mass(b, rng, centre, radii, lumps, lump_r, seed, elong=1.0, up_bias=0.0):
    """A ragged mass of needles: small faceted tufts scattered through an ellipsoid, denser at its
    shell, each tuft its own shade between deep and light needle green (tips lighter)."""
    deep = col_mix(linear("needle_deep"), linear("needle"), 0.2 + 0.4 * rng.random())
    tip = col_mix(linear("needle"), linear("needle_light"), 0.3 + 0.7 * rng.random())
    c = Vector(centre)
    for j in range(lumps):
        d = unit(rng)
        if up_bias:
            d.z = abs(d.z) * up_bias + d.z * (1 - up_bias)
        s = rng.uniform(0.35, 1.0) ** 0.5
        p = c + Vector((d.x * radii[0] * s, d.y * radii[1] * s, d.z * radii[2] * s))
        r = lump_r * rng.uniform(0.7, 1.2)
        t = max(0.0, min(1.0, 0.25 + 0.75 * s + 0.2 * (rng.random() - 0.5)))
        col = col_mix(deep, tip, t)
        # tufts are flat sprays, tilted a little and drooping at the outer edge
        rot = rot_xyz(rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(0, math.pi))
        b.blob(p, (r * 1.15, r * rng.uniform(0.85, 1.05), r * elong * rng.uniform(0.45, 0.6)), "needles", col, subdiv=1, amp=0.3, freq=2.2, seed=seed + j, rot=rot, smooth=False, jitter=0.5, rng=rng)


def add_pad(b, rng, centre, size, flat, seed, lumps=4):
    needle_mass(b, rng, centre, (size, size * rng.uniform(0.8, 1.1), size * flat), lumps, size * 0.55, seed)


# ----- habits ------------------------------------------------------------------------------------


def pine(name, height, fork, lean, pads_target):
    """Broad, pine-like: a bare lower trunk, boughs in the upper part, an uneven flat-topped crown."""
    rng = rng_for(name)
    b = Builder()
    lean_dir = rng.uniform(0, 2 * math.pi)
    sd = rng.random() * 50
    trunk = trunk_path(rng, height * 0.92, lean, lean_dir, 7, seed=sd)
    add_trunk(b, trunk, 0.26 * height / 11, 0.05, 7, sd)
    leaders = [trunk]
    if fork:
        i0 = 4
        base = trunk[i0]
        az = lean_dir + math.pi * rng.uniform(0.6, 1.2)
        top = base + Vector((math.cos(az) * height * 0.22, math.sin(az) * height * 0.22, height * 0.38))
        pts = [base.lerp(top, t) + Vector((0, 0, -0.4 * math.sin(t * math.pi) * 0.5)) for t in (0, 0.33, 0.66, 1.0)]
        add_trunk(b, pts, 0.11 * height / 11, 0.04, 6, sd + 9, flare=0.0)
        leaders.append(pts)
    # Boughs: uneven lengths, irregular azimuths, only in the upper ~45%, none in a gap on one side.
    gap_az = rng.uniform(0, 2 * math.pi)
    pads = 0
    az = rng.uniform(0, 2 * math.pi)
    nb = pads_target
    for j in range(nb):
        leader = leaders[j % len(leaders)] if fork else trunk
        t = rng.uniform(0.5, 0.95) if leader is trunk else rng.uniform(0.3, 0.9)
        idx = t * (len(leader) - 1)
        i0 = int(idx)
        i1 = min(i0 + 1, len(leader) - 1)
        start = leader[i0].lerp(leader[i1], idx - i0)
        az += rng.uniform(1.4, 3.0)
        if abs(math.atan2(math.sin(az - gap_az), math.cos(az - gap_az))) < 0.5:
            az += 1.0
        length = height * rng.uniform(0.12, 0.32)
        d = Vector((math.cos(az), math.sin(az), rng.uniform(0.15, 0.6)))
        tip, mid = add_bough(b, start, d, length, 0.07 * height / 11, sd + j, droop=rng.uniform(0.0, 0.15), rise=rng.uniform(0.1, 0.35))
        add_pad(b, rng, tip + Vector((0, 0, 0.25)), height * rng.uniform(0.09, 0.14), rng.uniform(0.38, 0.55), sd + j * 3.1)
        pads += 1
        if rng.random() < 0.3:
            add_pad(b, rng, mid + Vector((0, 0, 0.35)), height * rng.uniform(0.06, 0.09), 0.5, sd + j * 5.3)
            pads += 1
    for leader in leaders:
        top = leader[-1]
        add_pad(b, rng, top + Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 0.2)), height * rng.uniform(0.11, 0.15), 0.45, sd + 77)
    return b


def axis_at(trunk, z, height):
    idx = (z + 0.15) / (height + 0.15) * (len(trunk) - 1)
    idx = max(0.0, min(len(trunk) - 1.001, idx))
    i0 = int(idx)
    return trunk[i0].lerp(trunk[i0 + 1], idx - i0)


def cypress(name, height, lean, gap_at, lumps):
    """Tall and narrow, cypress-like: a ragged column of tufts around a crooked stem, with a gap
    that shows the trunk and a blunt, leaning top. No tiers: tufts are scattered, not layered."""
    rng = rng_for(name)
    b = Builder()
    lean_dir = rng.uniform(0, 2 * math.pi)
    sd = rng.random() * 50
    th = height * 0.88  # the stem ends inside the top masses
    trunk = trunk_path(rng, th, lean, lean_dir, 8, wobble=0.35, seed=sd)
    add_trunk(b, trunk, 0.2 * height / 13, 0.04, 6, sd, flare=0.6)
    width = height * 0.13
    z0 = 1.0
    bulge = rng.uniform(0.25, 0.45)
    for j in range(lumps):
        z = z0 + (height - z0) * (rng.random() ** 0.85)
        t = (z - z0) / (height - z0)
        if abs(t - gap_at) < 0.035:
            z += (0.07 if t > gap_at else -0.07) * (height - z0)
            t = (z - z0) / (height - z0)
        axis = axis_at(trunk, min(z, th), th)
        env = (min(1.0, t / bulge) ** 0.5) * (1 - max(0.0, (t - bulge) / (1 - bulge)) ** 1.6)
        R = width * (0.35 + 0.75 * env) * (1 + 0.25 * n3(Vector((0, 0, z)), 0.5, sd))
        az = rng.uniform(0, 2 * math.pi)
        off = R * rng.uniform(0.35, 1.0) ** 0.6
        c = axis + Vector((math.cos(az) * off, math.sin(az) * off, 0))
        r = width * rng.uniform(0.28, 0.42)
        shade = 0.3 + 0.7 * (off / max(R, 1e-3))
        col = col_mix(col_mix(linear("needle_deep"), linear("needle"), 0.5), col_mix(linear("needle"), linear("needle_light"), 0.6), max(0.0, min(1.0, shade + 0.2 * (rng.random() - 0.5))))
        rot = rot_xyz(rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, math.pi))
        b.blob(c, (r * 1.1, r, r * rng.uniform(0.8, 1.1)), "needles", col, subdiv=1, amp=0.3, freq=2.2, seed=sd + j, rot=rot, smooth=False, jitter=0.5, rng=rng)
    # short boughs in the gap
    zg = z0 + (height - z0) * gap_at
    for j in range(3):
        az = rng.uniform(0, 2 * math.pi)
        st = axis_at(trunk, zg + rng.uniform(-0.4, 0.4), th)
        add_bough(b, st, Vector((math.cos(az), math.sin(az), 0.6)), width * 0.9, 0.035, sd + j + 0.5, rise=0.2)
    return b


def young(name, height, lopsided):
    """A young conifer: a thin crooked stem, the lower third bare, and three uneven, roundish masses
    set to alternate sides at irregular heights (not getting smaller upwards: no cone, no tiers)."""
    rng = rng_for(name)
    b = Builder()
    lean_dir = rng.uniform(0, 2 * math.pi)
    sd = rng.random() * 50
    trunk = trunk_path(rng, height * 0.92, 0.1, lean_dir, 5, wobble=0.3, seed=sd)
    add_trunk(b, trunk, 0.07, 0.02, 5, sd, flare=0.3)
    side = rng.uniform(0, 2 * math.pi)
    plan = [(0.4, 1.0, 0.0), (0.62 + 0.06 * lopsided, 0.75 + 0.3 * rng.random(), math.pi * 0.9), (0.88, 0.7 + 0.25 * rng.random(), 0.4)]
    for j, (t, scale, turn) in enumerate(plan):
        z = height * (t + rng.uniform(-0.04, 0.04))
        axis = axis_at(trunk, min(z, height * 0.92), height * 0.92)
        az = side + turn + rng.uniform(-0.4, 0.4)
        size = height * 0.17 * scale
        reach = size * (0.9 if j < 2 else 0.4)
        if j < 2:
            add_bough(b, axis, Vector((math.cos(az), math.sin(az), 0.5)), reach, 0.025, sd + j, rise=0.25, sides=4, segs=2)
        c = axis + Vector((math.cos(az) * reach * 0.7, math.sin(az) * reach * 0.7, size * 0.2))
        needle_mass(b, rng, c, (size * 1.15, size * 0.95, size * 0.9), 9, size * 0.5, sd + j * 3.3, elong=1.5)
    return b


# ----- wood on the ground -------------------------------------------------------------------------


def log(b, p0, p1, r0, r1, seed, sides=8, segs=5, cut_both=True):
    """A lying log with bark and visible cut ends (end grain lighter, heart darker)."""
    p0, p1 = Vector(p0), Vector(p1)
    pts = []
    for i in range(segs + 1):
        t = i / segs
        p = p0.lerp(p1, t)
        p += Vector((0, 0.03 * n3(Vector((t * 3, 0, 0)), 1.0, seed), 0.03 * n3(Vector((0, t * 3, 0)), 1.0, seed + 2)))
        pts.append(p)
    rr = lambda i, s: r0 + (r1 - r0) * i / segs
    rings = b.sweep(pts, ring_profile(rr, sides, seed, rough=0.07), "bark_conifer", bark_col(seed), cap0=False, cap1=False)
    rim, heart = linear("wood_end"), col_mix(linear("wood"), linear("bark_red"), 0.35)
    end_fan(b, rings[-1][0], True, rim, heart, pts[-1])
    if cut_both:
        end_fan(b, rings[0][0], False, rim, heart, pts[0])
    return rings


def stump(name):
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 50
    h = 0.55
    pts = [Vector((0, 0, -0.1)), Vector((0, 0, 0.15)), Vector((0.01, 0, 0.35)), Vector((0.02, 0.01, h))]
    rr = lambda i, s: [0.52, 0.42, 0.36, 0.34][i]
    rings = b.sweep(pts, ring_profile(rr, 10, sd, rough=0.1), "bark_conifer", bark_col(sd), cap0=False, cap1=False)
    # A slanted cut with a hinge: the top ring is lifted unevenly.
    top = rings[-1][0]
    for k, vi in enumerate(top):
        p = b.verts[vi]
        p.z += 0.06 * p.x / 0.34 + 0.02 * n3(p, 6.0, sd)
    centre = sum((b.verts[vi] for vi in top), Vector((0, 0, 0))) / len(top)
    end_fan(b, top, True, linear("wood_end"), col_mix(linear("wood"), linear("bark_red"), 0.4), centre - Vector((0, 0, 0.015)))
    # Roots spread over the ground and dip into it.
    for j in range(5):
        az = j * 2 * math.pi / 5 + rng.uniform(-0.4, 0.4)
        d = Vector((math.cos(az), math.sin(az), 0))
        L = rng.uniform(0.6, 1.0)
        rp = [d * 0.25 + Vector((0, 0, 0.12)), d * (0.25 + L * 0.5) + Vector((0, 0, 0.05)), d * (0.25 + L) + Vector((0, 0, -0.06))]
        b.sweep(rp, ring_profile(lambda i, s: [0.14, 0.08, 0.03][i], 5, sd + j, rough=0.1), "bark_conifer", bark_col(sd + j), cap0=False, cap1=True)
    return b


def felled_trunk(name):
    """A felled trunk lying along x: the cut base at -x, the crown end trimmed, a few cut boughs."""
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 50
    L = 9.0
    r0, r1 = 0.3, 0.12
    p0 = Vector((-L / 2, 0, r0 - 0.03))
    p1 = Vector((L / 2, 0.15, r1 - 0.02))
    log(b, p0, p1, r0, r1, sd, sides=9, segs=8, cut_both=True)
    for j in range(5):
        t = 0.35 + 0.6 * j / 4 + rng.uniform(-0.04, 0.04)
        c = p0.lerp(p1, t)
        r = r0 + (r1 - r0) * t
        az = rng.uniform(-1.2, 1.2) + (math.pi if j % 2 else 0)
        d = Vector((0.35, math.cos(az), max(0.1, math.sin(az)))).normalized()
        s = c + d * r * 0.8
        e = s + d * rng.uniform(0.18, 0.35)
        bb = b.sweep([s, e], ring_profile(lambda i, s_: 0.05 * (1 - 0.2 * i), 5, sd + j), "bark_conifer", bark_col(sd + j), cap0=False, cap1=False)
        end_fan(b, bb[-1][0], True, linear("wood_end"), linear("wood_light"), e)
    return b


def log_pile(name):
    """Logs stacked 4-3-2 along x, ends visible. No stakes and no ties (CONTRIBUTING section 3)."""
    rng = rng_for(name)
    b = Builder()
    L = 4.0
    rows = [4, 3, 2]
    r = 0.2
    z = r - 0.03
    for row, count in enumerate(rows):
        width = count * 2 * r
        for j in range(count):
            y = -width / 2 + r + j * 2 * r + rng.uniform(-0.02, 0.02)
            rr = r * rng.uniform(0.85, 1.05)
            dx = rng.uniform(-0.25, 0.25)
            log(b, (-L / 2 + dx, y, z - (r - rr)), (L / 2 + dx + rng.uniform(-0.1, 0.1), y + rng.uniform(-0.04, 0.04), z - (r - rr) + rng.uniform(-0.02, 0.02)), rr, rr * 0.9, rng.random() * 50, sides=8, segs=3)
        z += r * 1.72
    return b


MODELS = [
    ("conifer_pine_a", "Broad pine-like conifer, leaning, uneven flat-topped crown", lambda: pine("conifer_pine_a", 11.0, False, 0.05, 8)),
    ("conifer_pine_b", "Broad pine-like conifer with a forked trunk", lambda: pine("conifer_pine_b", 12.5, True, 0.03, 8)),
    ("conifer_pine_c", "Broad pine-like conifer, lower and more lopsided", lambda: pine("conifer_pine_c", 9.0, False, 0.09, 7)),
    ("conifer_cypress_a", "Tall narrow cypress-like conifer with a gap that shows the trunk", lambda: cypress("conifer_cypress_a", 14.0, 0.03, 0.42, 52)),
    ("conifer_cypress_b", "Tall narrow cypress-like conifer, leaning, ragged", lambda: cypress("conifer_cypress_b", 12.0, 0.06, 0.6, 46)),
    ("conifer_young_a", "Young conifer, crooked thin stem, few tufts", lambda: young("conifer_young_a", 4.0, 0.7)),
    ("conifer_young_b", "Young conifer, taller sapling, lopsided", lambda: young("conifer_young_b", 5.2, 0.3)),
    ("tree_stump", "Stump of a felled conifer with a slanted cut and roots", lambda: stump("tree_stump")),
    ("tree_felled", "Felled conifer trunk lying on the ground, boughs cut", lambda: felled_trunk("tree_felled")),
    ("log_pile", "Pile of logs lying 4-3-2, cut ends visible", lambda: log_pile("log_pile")),
]

CATEGORY = {name: ("tree" if name.startswith("conifer") else "wood") for name, _d, _f in MODELS}
