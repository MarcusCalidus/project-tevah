"""Conifers in two habits, pine-like and cypress-like, six individuals each, two young trees of each
habit, and a low-detail version of every one of them for distance (`<name>_lod1`).

The species of the resinous wood is not known (docs/history-notes.md, B2); the two habits are a
game assumption. They are judged from the game's camera: tilted 36 to 62 degrees, north up, never
turning (preview.py, `--stand`).

Pine-like: a sturdy trunk that the crown mostly hides from the game's angle, and one dense, dark,
irregular dome of needle clumps (3 to 5 m wide, 8 to 12 m high). The clumps sit in groups at the
ends of a few main limbs, one group over the middle (so the crown has no hole from above), and one
lower bough shows under the crown on one side. Each clump is a lumpy dome with a flatter, darker
underside, its upper surface covered by short needle cards (textures.py) lying on it and a few at
its rim that break the outline. No long single frond, no star or rosette from above.

Cypress-like: a dense, narrow column (2 to 3 m wide, 8 to 12 m high) that leans, with a shoulder on
one side, a gap on another, and a blunt top: rounded, bent over, or broken into two lobes. Its dark
core is one swept mass; needle tufts are scattered over it at random heights.

The tree rule (CONTRIBUTING section 3): never a stack of cones or discs, never a symmetric pointed
cone, never tiers. Cards are never set as pairs crossing at right angles.

Each tree is laid out once as a plan (trunk, limbs, groups of clumps); the full model and the
low-detail model are both built from that plan, so they share outline and tones.
"""

import math

from models_trees import add_bough, bark_col, end_fan, trunk_path
from tevah_lib import Builder, Vector, col_mix, col_scale, linear, n3, ring_profile, rng_for, rot_xyz, smoothstep

DEEP = linear("needle_deep")
MID = linear("needle")
LIGHT = linear("needle_light")

LOD_MAX_TRIS = 150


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

    b.sweep(pts, ring_profile(radius, sides, seed, rough=0.1), "bark_conifer", col, cap0=False, cap1=True)


def at_height(pts, z):
    for i in range(len(pts) - 1):
        if pts[i].z <= z <= pts[i + 1].z:
            t = (z - pts[i].z) / max(pts[i + 1].z - pts[i].z, 1e-6)
            return pts[i].lerp(pts[i + 1], t)
    return pts[-1].copy()


def needle_col(top_mix, seed):
    """Clump colour: darker underneath, a little lighter on top, along the needles' own ramp."""
    top = col_mix(DEEP, MID, top_mix)
    under = col_scale(DEEP, 0.72)

    def f(p, d, r):
        c = col_mix(under, top, smoothstep(-0.55, 0.85, d.z))
        return col_scale(c, 0.88 + 0.24 * (0.5 + 0.5 * n3(p, 1.7, seed)))

    return f


# The lower bough's limb rises from the trunk at this angle above level, at least (degrees). The game
# turns each tree at random and may stretch its crown up to 1.15 times across; a limb that rises more
# steeply than the camera's tilt never looks level on screen, whichever way it points, so 48 degrees
# keeps it rising on screen at every tilt up to about 44 degrees (26 at the closest zoom).
LOW_RISE = 48


def low_start(pts, target, rise):
    """Where on the trunk a limb to `target` leaves it so that it rises at `rise` degrees or more:
    as far below the target as its reach out from the trunk, times the slope (three passes, since the
    trunk leans and its point moves with the height)."""
    z = target.z - 0.35
    for _ in range(3):
        p = at_height(pts, z)
        reach = math.hypot(target.x - p.x, target.y - p.y)
        z = min(target.z - 0.35, target.z - reach * math.tan(math.radians(rise)))
    return at_height(pts, z)


# ----- pine-like ---------------------------------------------------------------------------------


def clump(b, rng, c, r, seed, cards=12):
    """One mass of needles: a small dark core hidden under short needle cards that leave it at
    uneven angles over its upper half and round its rim, overlapping each other. The core keeps the
    tree from showing through; the cards make the outline and the surface read as needles. Every
    card is shorter than the clump is wide: no long single frond."""
    c = Vector(c)
    rot = rot_xyz(rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(0, 2 * math.pi))
    b.blob(c, (r * 0.78, r * 0.72, r * 0.5), "needles", needle_col(rng.uniform(0.15, 0.3), seed), subdiv=1, amp=0.2, freq=1.9, seed=seed, rot=rot, cuts=[((0, 0, -1), 0.5)], smooth=True)
    a = rng.uniform(0, 2 * math.pi)
    for k in range(cards):
        a += 2 * math.pi / cards * rng.uniform(0.4, 1.6)
        e = rng.uniform(-0.25, 1.25) if k % 4 else rng.uniform(0.9, 1.45)  # some stand up over the top
        d = Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
        L = r * rng.uniform(0.85, 1.15)
        base = c + d * r * rng.uniform(0.05, 0.3) - Vector((0, 0, r * 0.1))
        roll = rng.uniform(-1.2, 1.2)
        side = d.cross(Vector((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        n = d.cross(side).normalized()  # the card's face, before its roll about its own length
        face = n * math.cos(roll) + side * math.sin(roll)
        if face.z < 0:
            face = -face
        card(b, base, d, face, L, L * 0.62, "needle_card", col_mix(DEEP, MID, 0.25), col_mix(MID, LIGHT, rng.uniform(0.1, 0.4) * (0.6 + 0.4 * max(0.0, d.z))))


def pine_plan(name, height, width, lean, young=False):
    """Trunk, limbs and the groups of needle clumps of one pine-like tree."""
    rng = rng_for(name)
    sd = rng.random() * 50
    lean_dir = rng.uniform(0, 2 * math.pi)
    heavy = lean_dir + rng.uniform(-0.6, 0.6)  # the crown is fuller on the side the tree leans to
    depth = height * (rng.uniform(0.55, 0.62) if not young else rng.uniform(0.62, 0.68))
    base_z = height - depth  # the crown's lowest clumps
    top_z = base_z + depth * 0.5  # the trunk reaches into the crown
    pts = trunk_path(rng, top_z, lean, lean_dir, 6, wobble=0.12 * height / 10, seed=sd)
    top = at_height(pts, top_z)
    centre = Vector((top.x, top.y, 0.0)) + unit_h(heavy) * width * 0.06
    # The crown's envelope: a dome, wider on the full side, a little flattened on top. The clumps sit
    # over its surface at scattered places (no rings, no tiers) and overlap each other; a dark
    # inner mass fills it.
    rx, ry, rz = width / 2, width / 2 * rng.uniform(0.86, 0.95), depth / 2
    ctr = centre + Vector((0, 0, height - rz * 0.92))
    r_cl = width * (0.2 if not young else 0.26)
    n_cl = 16 if not young else 9
    golden = math.pi * (3 - math.sqrt(5))
    a0 = rng.uniform(0, 2 * math.pi)
    clumps = []
    for i in range(n_cl):
        # a Fibonacci spread over the upper three quarters of the dome, broken up by jitter
        u = (i + rng.uniform(0.15, 0.85)) / n_cl
        zf = 1.0 - 1.45 * u  # from the top (1) to below the middle (-0.45)
        e = math.asin(max(-1.0, min(1.0, zf))) + rng.uniform(-0.15, 0.15)
        a = a0 + i * golden + rng.uniform(-0.35, 0.35)
        full = 1 + 0.15 * math.cos(a - heavy)
        k = rng.uniform(0.62, 0.78)
        p = ctr + Vector((math.cos(e) * math.cos(a) * rx * full * k, math.cos(e) * math.sin(a) * ry * full * k, math.sin(e) * rz * (0.62 if e > 0 else 0.9) * k))
        clumps.append((p, r_cl * rng.uniform(0.85, 1.15), a, e))
    # groups (for the limbs and the low-detail model): the top, and the rest by side
    n_side = 4 if not young else 3
    groups = [{"kind": "cap", "clumps": [(p, r) for p, r, a, e in clumps if e > 0.95]}]
    for s in range(n_side):
        mine = [(p, r) for p, r, a, e in clumps if e <= 0.95 and int(((a - a0) % (2 * math.pi)) / (2 * math.pi) * n_side) == s]
        if mine:
            groups.append({"kind": "side", "clumps": mine})
    groups = [g for g in groups if g["clumps"]]
    # one lower bough under the crown, on the full side
    a = heavy + rng.uniform(-0.7, 0.7)
    z = base_z + height * rng.uniform(0.0, 0.04)
    gc = Vector((top.x, top.y, 0.0)) + unit_h(a) * width * rng.uniform(0.3, 0.42) + Vector((0, 0, z))
    rl = r_cl * rng.uniform(0.7, 0.8)
    low = [(gc, rl)]
    if not young:
        low.append((gc + unit_h(a + rng.uniform(-0.5, 0.5)) * rl * 0.9 + Vector((0, 0, -rl * 0.15)), rl * 0.85))
    groups.append({"kind": "low", "clumps": low})
    # the lower bough's limb leaves the trunk well below it and rises to it at a clear slant (never a
    # level bar from the trunk: CONTRIBUTING section 3)
    low_c = sum((c for c, _r in low), Vector()) / len(low)
    foot = low_start(pts, low_c, LOW_RISE)
    low_foot = (foot, math.atan2(low_c.y - foot.y, low_c.x - foot.x))
    r0 = 0.3 * height / 10 if not young else 0.09 * height / 4
    inner = (ctr, (rx * 0.66, ry * 0.66, rz * 0.6))
    return {"rng": rng, "sd": sd, "pts": pts, "top": top, "top_z": top_z, "base_z": base_z, "r0": r0, "groups": groups, "height": height, "young": young, "inner": inner, "low_foot": low_foot}


def pine(name, height, width, lean, young=False):
    P = pine_plan(name, height, width, lean, young)
    rng, sd, pts, r0 = P["rng"], P["sd"], P["pts"], P["r0"]
    b = Builder()
    trunk(b, pts, r0, r0 * 0.4, sd, red=0.65, sides=7, flare=0.45)
    # a few dead stubs on the bare trunk, short and rising at a clear slant (44 to 56 degrees above
    # level; rising, as the bough does: a stub that drops on the other side runs on with the bough
    # into one bar through the trunk): a stub standing out level reads as a T across the trunk, two at one height on opposite
    # sides as a cross (CONTRIBUTING section 3). Their slant and any turn away from such a pair come
    # from a generator of their own, so the crown's draws stay as they were.
    srng = rng_for(name + "/stubs")
    low_foot, low_az = P["low_foot"]
    feet = [(low_foot.z, low_az)]
    for k in range(0 if young else 2):
        z = rng.uniform(1.8, P["base_z"] - 0.8)
        p = at_height(pts, z)
        az = rng.uniform(0, 2 * math.pi)
        L = rng.uniform(0.3, 0.55)
        for fz, faz in feet:
            if abs(fz - z) < 0.9 and _ang(az, faz) > 1.75:
                # too near another limb's foot and across the trunk from it: turn it to that side
                az = faz + (1 if _ang(az, faz + 1) < _ang(az, faz - 1) else -1) * srng.uniform(0.7, 1.3)
        feet.append((z, az))
        el = math.radians(srng.uniform(44, 56))
        d = unit_h(az) * math.cos(el) + Vector((0, 0, math.sin(el)))
        e = p + d * (r0 * 0.7 + L)
        rings = b.sweep([p, e], ring_profile(lambda i, s: 0.05 * (1 - 0.4 * i), 4, sd + k), "bark_conifer", linear("bark_dark"), cap0=False, cap1=False)
        end_fan(b, rings[-1][0], True, linear("wood_weathered"), linear("bark_dark"), e)
    # main limbs: from the trunk up and out into each group, ending inside its first clump
    limb_r = (0.11 if not young else 0.04) * height / 10 + 0.02
    for k, g in enumerate(P["groups"]):
        target = sum((c for c, _r in g["clumps"]), Vector()) / len(g["clumps"])
        if g["kind"] == "cap":
            start = P["top"]
        elif g["kind"] == "low":
            start = P["low_foot"][0]
        else:
            start = at_height(pts, min(P["top_z"] - 0.2, P["base_z"] + rng.uniform(0.0, 0.25) * (P["top_z"] - P["base_z"])))
        d = target - start
        add_bough(b, start, d, d.length * 0.92, limb_r * (0.8 if g["kind"] == "low" else 1.0), sd + k, rise=0.0, droop=0.0, sides=5, segs=2)
    # a dark inner mass fills the crown, so it is one dome and nothing shows through its middle
    inner = P["inner"]
    b.blob(inner[0], inner[1], "needles", needle_col(0.15, sd + 99), subdiv=2, amp=0.2, freq=1.4, seed=sd + 99, smooth=True)
    for k, g in enumerate(P["groups"]):
        for j, (c, r) in enumerate(g["clumps"]):
            clump(b, rng, c, r, sd + 7 * k + j, cards=12 if not P["young"] else 14)
    return b


def lod_mass(b, rng, clumps, seed, top_mix=0.2):
    """One 20-triangle mass that covers a group of clumps (the low-detail crown)."""
    cen = Vector((0, 0, 0))
    for c, r in clumps:
        cen += c
    cen /= len(clumps)
    ext = [max(abs(c[i] - cen[i]) + r * (1.08, 0.95, 0.7)[i] for c, r in clumps) for i in range(3)]
    ext[0] = ext[1] = max(ext[0], ext[1]) * 0.98
    rot = rot_xyz(0, 0, rng.uniform(0, 2 * math.pi))
    b.blob(cen, ext, "needles", needle_col(top_mix, seed), subdiv=1, amp=0.3, freq=2.2, seed=seed, rot=rot, cuts=[((0, 0, -1), 0.45)], smooth=False)


def pine_lod(name, height, width, lean, young=False):
    """One rugged 20-triangle mass per group of clumps (the top, the sides, the lower bough), the
    trunk and the lower bough's limb. Flat-shaded and dark, so that the crown reads as a broken
    mass of needles and not as one smooth ball."""
    P = pine_plan(name, height, width, lean, young)
    rng, sd, pts, r0 = P["rng"], P["sd"], P["pts"], P["r0"]
    b = Builder()
    trunk(b, [pts[0], at_height(pts, P["base_z"] * 0.5), P["top"]], r0, r0 * 0.45, sd, red=0.65, sides=5, flare=0.3)
    for k, g in enumerate(P["groups"]):
        lod_mass(b, rng, g["clumps"], sd + 7 * k)
        if g["kind"] == "low":
            target = g["clumps"][0][0]
            start = low_start(pts, target, LOW_RISE)
            add_bough(b, start, target - start, (target - start).length * 0.9, 0.09 * height / 10, sd, rise=0.0, sides=3, segs=1)
    return b


# ----- cypress-like ------------------------------------------------------------------------------


def cypress_plan(name, height, rmax, lean, top, young=False):
    rng = rng_for(name)
    sd = rng.random() * 50
    lean_dir = rng.uniform(0, 2 * math.pi)
    th = height * 0.93
    pts = trunk_path(rng, th, lean, lean_dir, 10, wobble=0.15 * height / 10, seed=sd)
    # the top bends a little (a lot when it is bent over), away from the straight line
    bend_dir = lean_dir + rng.uniform(-1.2, 1.2)
    bend = unit_h(bend_dir) * height * (0.07 if top == "bent" else 0.02)
    for i, p in enumerate(pts):
        t = i / (len(pts) - 1)
        if t > 0.65:
            p += bend * ((t - 0.65) / 0.35) ** 2
    widest = rng.uniform(0.25, 0.38)
    sh_t, sh_az, sh_k = rng.uniform(0.35, 0.6), rng.uniform(0, 2 * math.pi), rng.uniform(0.24, 0.34)
    gap_t = rng.uniform(0.55, 0.75) if sh_t < 0.48 else rng.uniform(0.25, 0.4)
    gap_az = sh_az + math.pi + rng.uniform(-0.8, 0.8)
    z0 = 0.4 if not young else 0.2
    lobe = None
    if top == "fork":
        # a second, shorter top beside the first: a crown broken into two lobes
        a = bend_dir + math.pi + rng.uniform(-0.6, 0.6)
        start_t = rng.uniform(0.6, 0.66)
        lobe = {"start_t": start_t, "dir": unit_h(a), "r": rmax * rng.uniform(0.55, 0.65), "top": height * rng.uniform(0.82, 0.88)}
    return {"rng": rng, "sd": sd, "pts": pts, "th": th, "rmax": rmax, "widest": widest, "sh": (sh_t, sh_az, sh_k), "gap": (gap_t, gap_az), "z0": z0, "lobe": lobe, "height": height, "young": young, "top": top}


def _ang(a, b):
    return abs(math.atan2(math.sin(a - b), math.cos(a - b)))


def cypress_radius(P, t, a):
    """Radius of the column at height share t (0 foot, 1 top) toward azimuth a."""
    w = P["widest"]
    if t < w:
        e = 0.6 + 0.4 * math.sin(0.5 * math.pi * t / w)
    else:
        u = (t - w) / (1 - w)
        e = 1 - 0.42 * u ** 1.3
    if t > 0.86:
        # a blunt, rounded top: the column closes like a dome, not a point
        e *= math.sqrt(max(0.0, 1 - ((t - 0.86) / 0.14) ** 2))
    r = P["rmax"] * e
    sh_t, sh_az, sh_k = P["sh"]
    r *= 1 + sh_k * max(0.0, math.cos(a - sh_az)) ** 1.5 * math.exp(-((t - sh_t) / 0.16) ** 2)  # a shoulder
    r *= 1 + 0.16 * n3(Vector((math.cos(a), math.sin(a), t * 6)), 1.4, P["sd"])
    # tufted masses of sprays standing out of the column and hollows between them: a broken edge,
    # not a smooth capsule
    r *= 1 + 0.24 * n3(Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, t * 15)), 1.0, P["sd"] + 11)
    gap_t, gap_az = P["gap"]
    if _ang(a, gap_az) < 0.8:
        r *= 1 - 0.45 * math.exp(-((t - gap_t) / 0.05) ** 2) * (1 - _ang(a, gap_az) / 0.8)  # a gap
    return r


def cypress_axis(P, t):
    z = P["z0"] + (P["th"] + P["height"] * 0.04 - P["z0"]) * t
    return at_height(P["pts"], min(z, P["th"])) + Vector((0, 0, max(0.0, z - P["th"])))


def cypress_core(b, P, ts, sides, colour, foot=0.3, shrink=1.0, smooth=True):
    pts = [cypress_axis(P, t) for t in ts]

    def prof(i, s):
        t = ts[i]
        out = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            r = max(cypress_radius(P, t, a) * shrink, 0.05) * (foot if i == 0 else 1.0)
            out.append((math.cos(a) * r, math.sin(a) * r))
        return out

    b.sweep(pts, prof, "needles", colour, cap0=True, cap1=True, up=(1, 0, 0), smooth=smooth)


def lobe_centre(P):
    L = P["lobe"]
    c = cypress_axis(P, L["start_t"]) + L["dir"] * P["rmax"] * 0.7
    c.z = (cypress_axis(P, L["start_t"]).z + L["top"]) / 2
    return c


def lobe_core(b, P, subdiv, colour, shrink=1.0):
    """The second top: a blunt, rounded mass beside the first, lower than it."""
    L = P["lobe"]
    c = lobe_centre(P)
    hz = (L["top"] - cypress_axis(P, L["start_t"]).z) / 2 * (0.5 + 0.5 * shrink)
    r = L["r"] * shrink
    b.blob(c, (r, r * 0.9, hz), "needles", lambda p, d, rr: colour(0, 0, p), subdiv=subdiv, amp=0.15, freq=1.5, seed=P["sd"] + 3, rot=rot_xyz(0, 0.15, 0), smooth=shrink >= 1.0)


def core_col(P):
    sd = P["sd"]
    return lambda i, k, p: col_scale(DEEP, 0.75 + 0.2 * (0.5 + 0.5 * n3(p, 1.5, sd)))


def deep_col(P):
    """The full model's core: the shade between the tufts, darker than the low-detail core."""
    sd = P["sd"]
    return lambda i, k, p: col_scale(DEEP, 0.45 + 0.2 * (0.5 + 0.5 * n3(p, 3.0, sd)))


def tuft(b, rng, P, axis, out, r, t, top_part, scale=1.0):
    """A needle tuft hugging the column: pointing up and a little out, or outward near the top so
    the top stays round."""
    R = P["rmax"]
    base = axis + out * r * rng.uniform(0.62, 0.92) - Vector((0, 0, R * 0.3))
    lift = rng.uniform(0.3, 0.7) if not top_part else rng.uniform(0.9, 1.5)
    up = (Vector((0, 0, 1)) + out * lift).normalized()
    roll = rng.uniform(-0.7, 0.7)
    face = out * math.cos(roll) + out.cross(Vector((0, 0, 1))) * math.sin(roll)
    L = R * rng.uniform(0.75, 1.12) * (0.75 + 0.4 * min(1.0, r / R)) * (0.7 if top_part else 1.0) * scale
    c_tip = col_mix(MID, LIGHT, rng.uniform(0.2, 0.7) * (0.6 + 0.4 * min(1.0, r / R)))
    card(b, base, up, face, L, L * 0.5, "cypress_card", col_mix(DEEP, MID, 0.3), c_tip)


def spray(b, rng, P, axis, out, r):
    """A spray standing out of the column's edge, up and outward."""
    R = P["rmax"]
    base = axis + out * r * rng.uniform(0.75, 0.95) - Vector((0, 0, R * 0.2))
    up = (Vector((0, 0, 1)) + out * rng.uniform(0.6, 1.1)).normalized()
    roll = rng.uniform(-0.6, 0.6)
    face = out * math.cos(roll) + out.cross(Vector((0, 0, 1))) * math.sin(roll)
    L = R * rng.uniform(0.6, 0.9)
    card(b, base, up, face, L, L * 0.55, "cypress_card", col_mix(DEEP, MID, 0.35), col_mix(MID, LIGHT, rng.uniform(0.3, 0.8)))


def cypress(name, height, rmax, lean, top, cards=420, young=False, sprays=60):
    P = cypress_plan(name, height, rmax, lean, top, young)
    rng, sd, pts = P["rng"], P["sd"], P["pts"]
    b = Builder()
    trunk(b, pts[:4], (0.2 if not young else 0.07) * height / 10 + 0.03, 0.12 * height / 10, sd, red=0.35, sides=6)
    # the core deep inside the outline and darker than the needles, flat-shaded in short rings: it
    # only shades the gaps between the tufts, which lie over it like shingles and make both the
    # column's face and its edge, so no smooth surface shows anywhere
    # it stops below the top: the top is made by tufts alone
    ts = [i / 11 * 0.8 for i in range(12)] + [0.86, 0.9]
    cypress_core(b, P, ts, 7, deep_col(P), shrink=0.55, smooth=False)
    if P["lobe"]:
        lobe_core(b, P, 1, deep_col(P), shrink=0.62)
    gap_t, gap_az = P["gap"]
    for k in range(cards):
        while True:
            t = rng.random()
            if rng.random() < cypress_radius(P, t, rng.uniform(0, 6.3)) / (P["rmax"] * 1.1):
                break
        # round the column by the golden angle (jittered): every side gets its share of tufts, with
        # no bare stretch where the core would show
        a = k * 2.39996 + rng.uniform(-0.35, 0.35)
        if abs(t - gap_t) < 0.06 and _ang(a, gap_az) < 0.7:
            continue
        r = cypress_radius(P, t, a)
        tuft(b, rng, P, cypress_axis(P, t), unit_h(a), r, t, t > 0.88)
    # sprays standing out of the outline in little groups, where the column bulges: its edge is
    # tufted and broken, never one smooth line
    for k in range(sprays):
        t = rng.uniform(0.08, 0.93)
        a = rng.uniform(0, 2 * math.pi)
        if abs(t - gap_t) < 0.08 and _ang(a, gap_az) < 0.8:
            continue
        r = cypress_radius(P, t, a)
        for j in range(rng.choice((2, 3))):
            aj = a + rng.uniform(-0.25, 0.25)
            spray(b, rng, P, cypress_axis(P, t + rng.uniform(-0.02, 0.02)), unit_h(aj), r)
    # the crown: tufts rising from inside the top, nearly upright, fanned round it
    R = P["rmax"]
    for k in range(10):
        a = k * 2.39996 + rng.uniform(-0.3, 0.3)
        out = unit_h(a)
        base = cypress_axis(P, rng.uniform(0.8, 0.88)) + out * R * rng.uniform(0.05, 0.25)
        up = (Vector((0, 0, 1)) + out * rng.uniform(0.15, 0.45)).normalized()
        L = R * rng.uniform(0.9, 1.2)
        card(b, base, up, out, L, L * 0.5, "cypress_card", col_mix(DEEP, MID, 0.35), col_mix(MID, LIGHT, rng.uniform(0.3, 0.7)))
    if P["lobe"]:
        c = lobe_centre(P)
        hz = (P["lobe"]["top"] - cypress_axis(P, P["lobe"]["start_t"]).z) / 2
        for k in range(cards // 8):
            t = rng.uniform(0.0, 1.0)
            axis = c + Vector((0, 0, hz * (2 * t - 1) * 0.8))
            tuft(b, rng, P, axis, unit_h(rng.uniform(0, 2 * math.pi)), P["lobe"]["r"] * 0.8 * math.sqrt(max(0.1, 1 - (2 * t - 1) ** 2)), t, t > 0.7)
    return b


def cypress_lod(name, height, rmax, lean, top, young=False):
    P = cypress_plan(name, height, rmax, lean, top, young)
    rng, sd, pts = P["rng"], P["sd"], P["pts"]
    b = Builder()
    trunk(b, [pts[0], pts[3]], (0.2 if not young else 0.07) * height / 10 + 0.03, 0.12 * height / 10, sd, red=0.35, sides=5)
    # flat-shaded in short rings, a little inside the outline and dark, so its lumps only shade the
    # gaps: large needle tufts over all of it make the face and the edge (no smooth surface shows)
    cypress_core(b, P, [0.0, 0.16, 0.34, 0.52, 0.7, 0.85, 1.0], 5, deep_col(P), foot=0.6, shrink=0.75, smooth=False)
    if P["lobe"]:
        lobe_core(b, P, 1, deep_col(P), shrink=0.75)
    gap_t, gap_az = P["gap"]
    n_cards = (LOD_MAX_TRIS - b.triangles()) // 2
    for k in range(max(0, n_cards)):
        # spread evenly over height and round the column (golden angle), bigger than the full model's
        t = 0.08 + 0.84 * (k + rng.random()) / n_cards
        a = k * 2.39996 + rng.uniform(-0.3, 0.3)
        if abs(t - gap_t) < 0.05 and _ang(a, gap_az) < 0.6:
            a += math.pi
        tuft(b, rng, P, cypress_axis(P, t), unit_h(a), cypress_radius(P, t, a), t, t > 0.88, scale=1.45)
    return b


# ----- the set -----------------------------------------------------------------------------------

# (suffix, height m, crown width m, lean)
PINES = [("a", 10.5, 4.0, 0.05), ("b", 12.0, 4.3, 0.08), ("c", 9.0, 3.4, 0.11), ("d", 11.2, 4.1, 0.04), ("e", 8.4, 3.2, 0.07), ("f", 11.8, 3.9, 0.06)]
# (suffix, height m, column half-width m, lean, top)
# (the leans gentler since 2026-12-06: a cypress grows nearly straight)
CYPRESSES = [("a", 11.5, 1.0, 0.025, "round"), ("b", 9.2, 0.9, 0.045, "bent"), ("c", 12.0, 1.08, 0.02, "fork"), ("d", 8.3, 0.85, 0.05, "round"), ("e", 10.4, 0.95, 0.03, "fork"), ("f", 10.9, 0.92, 0.035, "bent")]
YOUNG_PINES = [("a", 4.0, 2.0, 0.06), ("b", 5.5, 2.5, 0.1)]
YOUNG_CYPRESSES = [("a", 3.5, 0.42, 0.03, "round", 230), ("b", 5.0, 0.52, 0.04, "bent", 290)]

MODELS = []
for s, h, w, l in PINES:
    n = f"conifer_pine_{s}"
    MODELS.append((n, f"Pine-like conifer {s}: sturdy trunk, one dense irregular dome of needle clumps, a lower bough on one side", (lambda n=n, h=h, w=w, l=l: pine(n, h, w, l))))
for s, h, r, l, tp in CYPRESSES:
    n = f"conifer_cypress_{s}"
    MODELS.append((n, f"Cypress-like conifer {s}: a dense, narrow, leaning column with a shoulder, a gap and a blunt {tp} top", (lambda n=n, h=h, r=r, l=l, tp=tp: cypress(n, h, r, l, tp))))
for s, h, w, l in YOUNG_PINES:
    n = f"conifer_pine_young_{s}"
    MODELS.append((n, "Young pine-like conifer", (lambda n=n, h=h, w=w, l=l: pine(n, h, w, l, young=True))))
for s, h, r, l, tp, c in YOUNG_CYPRESSES:
    n = f"conifer_cypress_young_{s}"
    MODELS.append((n, "Young cypress-like conifer", (lambda n=n, h=h, r=r, l=l, tp=tp, c=c: cypress(n, h, r, l, tp, cards=c, young=True))))

# the low-detail version of every tree, built from the same plan
LODS = []
for s, h, w, l in PINES:
    LODS.append((f"conifer_pine_{s}", lambda n, h=h, w=w, l=l: pine_lod(n, h, w, l)))
for s, h, r, l, tp in CYPRESSES:
    LODS.append((f"conifer_cypress_{s}", lambda n, h=h, r=r, l=l, tp=tp: cypress_lod(n, h, r, l, tp)))
for s, h, w, l in YOUNG_PINES:
    LODS.append((f"conifer_pine_young_{s}", lambda n, h=h, w=w, l=l: pine_lod(n, h, w, l, young=True)))
for s, h, r, l, tp, _c in YOUNG_CYPRESSES:
    LODS.append((f"conifer_cypress_young_{s}", lambda n, h=h, r=r, l=l, tp=tp: cypress_lod(n, h, r, l, tp, young=True)))
for n, fn in LODS:
    MODELS.append((f"{n}_lod1", f"Low-detail version of {n} for distance (at most {LOD_MAX_TRIS} triangles), same outline and tones", (lambda n=n, fn=fn: fn(n))))

CATEGORY = {name: ("tree_lod" if name.endswith("_lod1") else "tree") for name, _d, _f in MODELS}
