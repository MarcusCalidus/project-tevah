"""Rocks, a rock outcrop for hill flanks, a field bank, a hedge segment and sheaves for a ripe field.

Rocks are icospheres broken by a few planes (facets like split stone) and roughened by noise. Sheaves
are bound with a twist of their own straw: the waist narrows, but no band of another colour goes
round them (a tie round a bundle would read as a cross, CONTRIBUTING section 3).
"""

import math

from tevah_lib import Builder, Vector, col_mix, fbm, linear, n3, path_line, ring_profile, rng_for, rot_xyz


def rock_col(seed, moss=0.0):
    def f(p, d, r):
        t = 0.5 + 0.5 * fbm(p, 1.4, seed, 3)
        c = col_mix(linear("stone_dark"), linear("stone_light"), t)
        c = col_mix(c, linear("earth_light"), 0.2 * (0.5 + 0.5 * n3(p, 0.6, seed + 2)))
        if moss and d.z > 0.4:
            c = col_mix(c, linear("needle_light"), moss * (d.z - 0.4) * (0.5 + 0.5 * n3(p, 2.0, seed + 5)))
        return c

    return f


def cuts_for(rng, n):
    out = []
    for _ in range(n):
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 0.6)))
        if v.length < 1e-3:
            continue
        out.append((tuple(v.normalized()), rng.uniform(0.55, 0.8)))
    out.append(((0, 0, -1), 0.35))  # sits in the ground with a flat underside
    return out


def bed(b, depth):
    """Sets a stone down so that its lowest point is `depth` below the ground: it beds in, it does
    not float."""
    low = min(v.z for v in b.verts)
    for v in b.verts:
        v.z -= low + depth
    return b


def rock(name, radii, cuts=5, amp=0.18, sink=0.25):
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 40
    b.blob((0, 0, radii[2] * (1 - sink)), radii, "rock", rock_col(sd, 0.4), subdiv=4, amp=amp, freq=1.3, seed=sd, rot=rot_xyz(0, 0, rng.uniform(0, math.pi)), cuts=cuts_for(rng, cuts), smooth=True)
    return bed(b, 0.12 * radii[2] + 0.04)


def rock_split():
    """A boulder split in two, the halves a little apart."""
    rng = rng_for("rock_split")
    b = Builder()
    for k, s in enumerate((-1, 1)):
        sd = 10 + k * 3
        half = Builder()
        half.blob((0.18 * s, 0, 0.5), (0.75, 0.8, 0.65), "rock", rock_col(sd, 0.3), subdiv=4, amp=0.12, seed=sd, rot=rot_xyz(0, 0.08 * s, 0.1 * s), cuts=[((-s, 0, 0), 0.05)] + cuts_for(rng, 3), smooth=True)
        b.merge(bed(half, 0.1))
    return b


def rock_cluster():
    """Three small stones together."""
    rng = rng_for("rock_cluster")
    b = Builder()
    for k, (x, y, r) in enumerate(((0, 0, 0.45), (0.65, 0.25, 0.3), (-0.4, 0.45, 0.25))):
        stone = Builder()
        stone.blob((x, y, r * 0.6), (r * 1.2, r, r * 0.8), "rock", rock_col(20 + k, 0.3), subdiv=3, amp=0.15, seed=20 + k, rot=rot_xyz(0, 0, rng.uniform(0, 3)), cuts=cuts_for(rng, 3), smooth=True)
        b.merge(bed(stone, 0.05 + 0.1 * r))
    return b


def outcrop():
    """A rock outcrop for a hill flank: tilted slabs of layered rock stepping out of the ground."""
    rng = rng_for("rock_outcrop")
    b = Builder()
    tilt = 0.28
    for k in range(7):
        x = rng.uniform(-3.0, 3.0)
        y = rng.uniform(-1.0, 1.5) + 0.25 * k - 0.8
        L = rng.uniform(1.6, 3.0)
        W = rng.uniform(0.9, 1.5)
        H = rng.uniform(0.5, 0.9)
        z = H * 0.35 + 0.15 * (k % 3)
        slab = Builder()
        slab.blob((x, y, z), (L, W, H), "rock", rock_col(30 + k, 0.6), subdiv=4, amp=0.1, freq=1.6, seed=30 + k,
               rot=rot_xyz(tilt + rng.uniform(-0.1, 0.1), rng.uniform(-0.1, 0.1), rng.uniform(-0.3, 0.3)), cuts=[((0, 0, 1), 0.55), ((0, -1, 0.3), 0.7), ((0, 0, -1), 0.3)] + cuts_for(rng, 2), smooth=True)
        b.merge(bed(slab, 0.18 + 0.1 * (k % 3)))  # each slab steps out of the ground, none floats
    return b


def bank():
    """A low field bank, 4 m, earth with grass on its top."""
    b = Builder()
    L, W, H = 4.0, 1.6, 0.55
    nx, ny = 14, 6
    ids = {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            x = -L / 2 + L * i / nx
            v = -1 + 2 * j / ny
            y = v * W / 2
            z = H * max(0.0, 1 - v * v) ** 0.8 * (1 + 0.12 * fbm(Vector((x, y, 0)), 0.9, 4.0, 2))
            end = min(1.0, (L / 2 - abs(x)) / 0.5)
            z *= 0.4 + 0.6 * end
            grass = max(0.0, min(1.0, (z / H - 0.35) * 2.5))
            c = col_mix(col_mix(linear("earth"), linear("earth_light"), 0.5 + 0.5 * n3(Vector((x, y, 0)), 2.0, 5.0)), col_mix(linear("grass"), linear("grass_dry"), 0.3), grass)
            ids[(i, j)] = b.v((x, y, z - 0.03), c)
    for i in range(nx):
        for j in range(ny):
            q = [ids[(i, j)], ids[(i + 1, j)], ids[(i + 1, j + 1)], ids[(i, j + 1)]]
            mid = sum((b.verts[k] for k in q), Vector()) / 4
            b.face(q, "grass" if mid.z > H * 0.45 else "soil", None, True)
    return b


def hedge():
    """A hedge segment, 4 m: overlapping bushy masses on a few stems, ragged on top."""
    rng = rng_for("hedge")
    b = Builder()
    for k in range(16):
        x = -1.9 + 3.8 * k / 15 + rng.uniform(-0.1, 0.1)
        y = rng.uniform(-0.25, 0.25)
        r = rng.uniform(0.45, 0.7)
        z = rng.uniform(0.45, 1.1)
        c = col_mix(linear("leaf_shrub"), linear("needle_light"), rng.random() * 0.6)
        b.blob((x, y, z), (r, r * 0.8, r * 0.75), "shrub", c, subdiv=1, amp=0.3, seed=40 + k, rot=rot_xyz(rng.uniform(0, 3), rng.uniform(0, 3), rng.uniform(0, 3)), smooth=False, jitter=0.4, rng=rng)
    for k in range(5):
        x = -1.6 + 0.8 * k
        b.sweep(path_line((x, 0, -0.05), (x + rng.uniform(-0.1, 0.1), rng.uniform(-0.1, 0.1), 0.5), 2), ring_profile(lambda i, s: 0.05, 5, k), "bark_conifer", linear("bark"), cap0=False, cap1=True)
    return b


def sheaves():
    """Sheaves lying in a loose row on the stubble after reaping, ears all one way: a bundle of
    straw with a narrower waist (bound with its own straw, no band) and a ragged head of ears."""
    rng = rng_for("sheaves")
    b = Builder()
    for k in range(5):
        ang = rng.uniform(-0.22, 0.22)  # nearly parallel: no two sheaves cross
        d = Vector((math.cos(ang + math.pi / 2), math.sin(ang + math.pi / 2), 0))
        base = Vector((-2.0 + 1.0 * k + rng.uniform(-0.08, 0.08), -0.55 + rng.uniform(-0.15, 0.15), 0.14))
        L = rng.uniform(0.95, 1.1)
        pts = [base + d * L * t + Vector((0, 0, 0.02 * math.sin(math.pi * t))) for t in (0, 0.2, 0.42, 0.55, 0.72, 0.88)]
        radii = [0.13, 0.125, 0.105, 0.11, 0.15, 0.19]
        col = lambda i, kk, p: col_mix(linear("straw_dark"), linear("straw"), min(1.0, 0.35 + i * 0.13))

        def prof(i, s, radii=radii, k=k):
            r = radii[i]
            out = []
            for j in range(9):
                a = 2 * math.pi * j / 9
                rr = r * (1 + 0.15 * n3(Vector((math.cos(a), math.sin(a), s * 3)), 1.5, k))
                out.append((math.cos(a) * rr * 0.8, math.sin(a) * rr))
            return out

        b.sweep(pts, prof, "thatch", col, cap0=True, cap1=False, cap_col=linear("straw_dark"))
        # the ears fan out beyond the stalks: a long, flat, ragged head
        b.blob(pts[-1] + d * 0.12, (0.13, 0.32, 0.11), "thatch", col_mix(linear("straw"), linear("earth_pale"), 0.3), subdiv=2, amp=0.3, seed=50 + k, rot=rot_xyz(0, 0, ang), smooth=False, jitter=0.35, rng=rng)
    # stubble: a low patch of cut stalks under them
    b.patch((0, 0, 0), lambda a: 2.4 + 0.3 * math.cos(2 * a), 2, 14, lambda x, y, rel, a: 0.03 * (1 - rel), lambda c, rel: "grass", lambda p, rel: col_mix(linear("grass_dry"), linear("straw_dark"), 0.4))
    return b


MODELS = [
    ("rock_boulder_a", "Boulder, rounded", lambda: rock("rock_boulder_a", (0.9, 0.8, 0.7))),
    ("rock_boulder_b", "Boulder, flat and wide", lambda: rock("rock_boulder_b", (1.3, 1.0, 0.45), cuts=6)),
    ("rock_boulder_c", "Boulder, tall and broken", lambda: rock("rock_boulder_c", (0.6, 0.55, 1.0), cuts=7, sink=0.2)),
    ("rock_split", "Boulder split in two", rock_split),
    ("rock_cluster", "Three small stones", rock_cluster),
    ("rock_outcrop", "Rock outcrop of tilted layered slabs for hill flanks", outcrop),
    ("field_bank", "Low field bank of earth with grass on top, 4 m", bank),
    ("field_hedge", "Hedge segment, 4 m", hedge),
    ("field_sheaves", "Sheaves lying on the stubble of a reaped field", sheaves),
]

CATEGORY = {name: "nature" for name, _d, _f in MODELS}
