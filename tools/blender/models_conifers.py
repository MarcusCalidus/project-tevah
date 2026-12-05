"""Conifers in two habits, pine-like and cypress-like, six individuals each, and young trees of both.

The species of the resinous wood is not known (docs/history-notes.md, B2); the two habits are a
game assumption. What makes them read as conifers: a dark, blue-leaning green; foliage in pads and
tufts that follow the boughs (never a ball); a visible trunk line; a ragged outline with needle
texture at the edge, from cards that carry a needle twig painted by our own script
(textures.py). Cards fan along each bough at uneven angles and are never set as pairs crossing at
right angles (which would read as plus signs from above).

The tree rule (CONTRIBUTING section 3): never a stack of cones or discs, never a symmetric pointed
cone. The pine's crown is a few flattened pads at uneven heights, broader on one side. The cypress is
one irregular spindle, like a flame, with no steps: its dark core is a single swept mass whose
radius changes smoothly, and its tufts are scattered over it at random heights.
"""

import math

from models_trees import add_bough, bark_col, end_fan, trunk_path
from tevah_lib import Builder, Vector, col_mix, col_scale, linear, n3, ring_profile, rng_for, rot_xyz

DEEP = linear("needle_deep")
MID = linear("needle")
LIGHT = linear("needle_light")


def unit_h(a):
    return Vector((math.cos(a), math.sin(a), 0.0))


def card(b, base, up, face, length, width, mat, col_base, col_tip):
    """One foliage card: a quad from `base` along `up`, its face turned toward `face`.
    UVs 0..1 map the whole needle texture (stem at v = 0)."""
    up = Vector(up).normalized()
    side = Vector(face).cross(up)
    if side.length < 1e-6:
        side = Vector((1, 0, 0)).cross(up)
    side = side.normalized() * (width / 2)
    p0 = Vector(base) - side
    p1 = Vector(base) + side
    p2 = p1 + up * length
    p3 = p0 + up * length
    ids = [b.v(p0, col_base), b.v(p1, col_base), b.v(p2, col_tip), b.v(p3, col_tip)]
    b.face(ids, mat, [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=False)


def trunk(b, pts, r0, r_top, seed, red=0.6, sides=7, flare=0.4):
    n = len(pts) - 1

    def radius(i, s):
        t = i / n
        r = r0 + (r_top - r0) * t ** 0.85
        return r + r0 * flare * max(0.0, 1 - max(pts[i].z, 0.0) / 0.8) ** 2

    def col(i, k, p):
        base = bark_col(seed)(i, k, p)
        # reddish bark higher up the trunk, grey-brown and darker near the ground
        return col_mix(base, linear("bark_red"), red * min(1.0, 0.3 + i / n))

    b.sweep(pts, ring_profile(radius, sides, seed, rough=0.1), "bark_conifer", col, cap0=False, cap1=False)


def at_height(pts, z):
    for i in range(len(pts) - 1):
        if pts[i].z <= z <= pts[i + 1].z:
            t = (z - pts[i].z) / max(pts[i + 1].z - pts[i].z, 1e-6)
            return pts[i].lerp(pts[i + 1], t)
    return pts[-1].copy()


# ----- pine-like ---------------------------------------------------------------------------------


def pine_pad(b, rng, centre, R, seed, cards=15):
    """A flattened pad of needles, wider than tall: a small dark core, cards fanning out at its rim
    and lying over its top, so that the pad's outline is all needle edge."""
    core = col_scale(DEEP, 0.8)
    b.blob(centre, (R * 0.62, R * rng.uniform(0.5, 0.6), R * rng.uniform(0.2, 0.26)), "needles", lambda p, d, r: col_scale(core, 0.85 + 0.2 * (0.5 + 0.5 * n3(p, 2.0, seed))),
           subdiv=2, amp=0.22, freq=1.8, seed=seed, rot=rot_xyz(rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(0, math.pi)))
    a = rng.uniform(0, 2 * math.pi)
    for k in range(cards):
        a += 2 * math.pi / cards * rng.uniform(0.55, 1.45)
        out = unit_h(a)
        rim = R * rng.uniform(0.15, 0.45)
        base = Vector(centre) + out * rim + Vector((0, 0, R * rng.uniform(-0.08, 0.15)))
        rise = rng.uniform(-0.3, 0.3)
        up = (out + Vector((0, 0, rise))).normalized()
        roll = rng.uniform(-0.6, 0.6)
        face = Vector((0, 0, 1)) * math.cos(roll) + out.cross(Vector((0, 0, 1))) * math.sin(roll)
        L = R * rng.uniform(0.85, 1.25)
        c_tip = col_mix(MID, LIGHT, rng.uniform(0.15, 0.55))
        card(b, base, up, face, L, L * 0.6, "needle_card", col_mix(DEEP, MID, 0.25), c_tip)
    # cards lying over the pad's top at uneven angles, so the top is needles, not a smooth lid
    a = rng.uniform(0, 2 * math.pi)
    for k in range(6):
        a += rng.uniform(0.7, 1.6)
        out = unit_h(a)
        base = Vector(centre) - out * R * rng.uniform(0.1, 0.4) + Vector((0, 0, R * rng.uniform(0.12, 0.22)))
        up = (out + Vector((0, 0, rng.uniform(0.05, 0.3)))).normalized()
        roll = rng.uniform(-0.4, 0.4)
        face = Vector((0, 0, 1)) * math.cos(roll) + out.cross(Vector((0, 0, 1))) * math.sin(roll)
        L = R * rng.uniform(0.8, 1.1)
        card(b, base, up, face, L, L * 0.6, "needle_card", col_mix(DEEP, MID, 0.3), col_mix(MID, LIGHT, rng.uniform(0.1, 0.45)))


def pine(name, height, lean=0.06, boughs=5, young=False):
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 50
    lean_dir = rng.uniform(0, 2 * math.pi)
    heavy = lean_dir + rng.uniform(-0.6, 0.6)  # the crown is broader on the side the tree leans to
    th = height * 0.9
    pts = trunk_path(rng, th, lean, lean_dir, 8, wobble=0.25 * height / 12, seed=sd)
    r0 = (0.28 if not young else 0.09) * height / 12 if not young else 0.08
    trunk(b, pts, r0, r0 * 0.25, sd, red=0.7)
    clear = height * (rng.uniform(0.55, 0.65) if not young else rng.uniform(0.28, 0.36))  # bare trunk below
    # dead stubs on the bare trunk
    for k in range(0 if young else rng.randint(3, 5)):
        z = rng.uniform(1.6, clear - 0.5)
        p = at_height(pts, z)
        out = unit_h(rng.uniform(0, 2 * math.pi))
        L = rng.uniform(0.25, 0.6)
        e = p + out * L + Vector((0, 0, -0.05 * L))
        rings = b.sweep([p, e], ring_profile(lambda i, s: 0.045 * (1 - 0.4 * i), 4, sd + k), "bark_conifer", linear("bark_dark"), cap0=False, cap1=False)
        end_fan(b, rings[-1][0], True, linear("wood_weathered"), linear("bark_dark"), e)
    # boughs from the upper trunk, more of them toward the heavy side
    pads = []
    az = heavy + rng.uniform(-0.5, 0.5)
    for k in range(boughs):
        z = clear + (th - clear) * (k + rng.uniform(0.1, 0.8)) / boughs * 0.9
        start = at_height(pts, z)
        side = heavy + rng.uniform(-1.2, 1.2) if k % 3 != 2 else heavy + math.pi + rng.uniform(-0.8, 0.8)
        d = unit_h(side) + Vector((0, 0, rng.uniform(0.2, 0.5)))
        reach = height * rng.uniform(0.2, 0.36) * (1.15 if abs(math.sin((side - heavy) / 2)) < 0.5 else 0.75) * (0.6 if young else 1.0)
        tip, mid = add_bough(b, start, d, reach, (0.06 if not young else 0.025) * height / 12 + 0.02, sd + k, rise=rng.uniform(0.0, 0.2), sides=4, segs=4)
        R = height * (rng.uniform(0.11, 0.15) if not young else rng.uniform(0.17, 0.21))
        pads.append((tip + Vector((0, 0, R * 0.2)), R))
        if not young and rng.random() < 0.25 and len(pads) < 6:
            pads.append((mid + Vector((0, 0, R * 0.25)), R * 0.65))
    # the leader's own pad, offset a little toward the heavy side
    top = pts[-1] + unit_h(heavy) * height * 0.04
    pads.append((top + Vector((0, 0, height * 0.03)), height * rng.uniform(0.12, 0.15)))
    for k, (c, R) in enumerate(pads):
        pine_pad(b, rng, c, R, sd + 10 * k, cards=14)
    return b


# ----- cypress-like ------------------------------------------------------------------------------


def cypress(name, height, lean=0.03, cards=400, young=False):
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 50
    lean_dir = rng.uniform(0, 2 * math.pi)
    th = height * 0.95
    pts = trunk_path(rng, th, lean, lean_dir, 10, wobble=0.2 * height / 12, seed=sd)
    # a slightly bent tip
    bend = unit_h(lean_dir + rng.uniform(-1.0, 1.0)) * height * 0.035
    for i, p in enumerate(pts):
        t = i / (len(pts) - 1)
        if t > 0.7:
            p += bend * ((t - 0.7) / 0.3) ** 2
    trunk(b, pts[:4], (0.2 if not young else 0.07) * height / 12 + 0.03, 0.12 * height / 12, sd, red=0.35, sides=6)
    Rmax = height * rng.uniform(0.11, 0.135)
    widest = rng.uniform(0.28, 0.4)
    bulge_az = rng.uniform(0, 2 * math.pi)
    z0 = 0.35 if not young else 0.2
    gap_t = rng.uniform(0.45, 0.65)
    gap_az = rng.uniform(0, 2 * math.pi)

    def env(t):
        """The spindle: full from near the ground, widest below the middle, a blunt top."""
        if t < widest:
            return 0.62 + 0.38 * math.sin(0.5 * math.pi * t / widest)
        u = (t - widest) / (1 - widest)
        return max(0.12, 1 - u ** 1.35 * 0.9)

    def radius_at(t, a):
        r = Rmax * env(t)
        r *= 1 + 0.18 * math.cos(a - bulge_az) * math.sin(math.pi * t)  # a bulge on one side
        r *= 1 + 0.2 * n3(Vector((math.cos(a), math.sin(a), t * 6)), 1.4, sd)
        if abs(t - gap_t) < 0.05 and abs(math.atan2(math.sin(a - gap_az), math.cos(a - gap_az))) < 0.7:
            r *= 0.55  # a gap: the core dips in toward the trunk here
        return r

    # dark core: one mass swept along the stem from just above the ground to the tip
    core_pts = []
    rings = 14
    for i in range(rings + 1):
        t = i / rings
        z = z0 + (th + height * 0.04 - z0) * t
        core_pts.append(at_height(pts, min(z, th)) + Vector((0, 0, max(0.0, z - th))))
    sides = 10

    def prof(i, s):
        t = i / rings
        out = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            r = radius_at(t, a) * (0.25 if i == 0 else 1.0) * (0.3 if i == rings else 1.0)
            out.append((math.cos(a) * r, math.sin(a) * r))
        return out

    b.sweep(core_pts, prof, "needles", lambda i, k, p: col_scale(DEEP, 0.75 + 0.2 * (0.5 + 0.5 * n3(p, 1.5, sd))), cap0=True, cap1=True, up=(1, 0, 0), smooth=True)
    # tufts: cards hugging the core, pointing upward and a little out, at random heights
    for k in range(cards):
        # more tufts where the column is wider (cards per area stay even)
        while True:
            t = rng.random()
            if rng.random() < env(t):
                break
        a = rng.uniform(0, 2 * math.pi)
        if abs(t - gap_t) < 0.05 and abs(math.atan2(math.sin(a - gap_az), math.cos(a - gap_az))) < 0.7:
            continue
        z = z0 + (th + height * 0.03 - z0) * t
        axis = at_height(pts, min(z, th)) + Vector((0, 0, max(0.0, z - th)))
        out = unit_h(a)
        r = radius_at(t, a)
        base = axis + out * r * rng.uniform(0.45, 0.8) - Vector((0, 0, Rmax * 0.3))
        up = (Vector((0, 0, 1)) + out * rng.uniform(0.25, 0.6)).normalized()
        roll = rng.uniform(-0.7, 0.7)
        face = out * math.cos(roll) + out.cross(Vector((0, 0, 1))) * math.sin(roll)
        L = Rmax * rng.uniform(0.8, 1.2) * (0.75 + 0.4 * env(t))
        c_tip = col_mix(MID, LIGHT, rng.uniform(0.2, 0.7) * (0.6 + 0.4 * r / Rmax))
        card(b, base, up, face, L, L * 0.5, "cypress_card", col_mix(DEEP, MID, 0.3), c_tip)
    return b


PINES = [("a", 11.5, 0.05, 5), ("b", 13.0, 0.09, 6), ("c", 10.0, 0.12, 5), ("d", 12.0, 0.04, 6), ("e", 9.5, 0.07, 4), ("f", 14.0, 0.06, 6)]
CYPRESSES = [("a", 13.0, 0.02), ("b", 11.0, 0.05), ("c", 15.0, 0.03), ("d", 9.5, 0.06), ("e", 12.0, 0.04), ("f", 14.0, 0.02)]

MODELS = (
    [(f"conifer_pine_{s}", f"Pine-like conifer {s}: bare reddish trunk, flattened pads of needles on long boughs, crown broader on one side", (lambda s=s, h=h, l=l, n=n: pine(f"conifer_pine_{s}", h, l, n))) for s, h, l, n in PINES]
    + [(f"conifer_cypress_{s}", f"Cypress-like conifer {s}: a tall, dense, irregular spindle with a blunt bent tip", (lambda s=s, h=h, l=l: cypress(f"conifer_cypress_{s}", h, l))) for s, h, l in CYPRESSES]
    + [
        ("conifer_pine_young_a", "Young pine-like conifer", lambda: pine("conifer_pine_young_a", 4.0, 0.06, 3, young=True)),
        ("conifer_pine_young_b", "Young pine-like conifer, taller", lambda: pine("conifer_pine_young_b", 5.5, 0.1, 3, young=True)),
        ("conifer_cypress_young_a", "Young cypress-like conifer", lambda: cypress("conifer_cypress_young_a", 3.5, 0.04, cards=160, young=True)),
        ("conifer_cypress_young_b", "Young cypress-like conifer, taller", lambda: cypress("conifer_cypress_young_b", 5.0, 0.05, cards=200, young=True)),
    ]
)

CATEGORY = {name: "tree" for name, _d, _f in MODELS}
