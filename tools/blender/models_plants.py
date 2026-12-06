"""The ground's dressing: grass tufts and low scrub on open land, ferns, mossy rocks and old broken
stumps on the forest floor, shore reeds and pebbles along the river.

The plants are alpha cards with the plant cards of textures.py (grey-scale detail with an alpha
mask; the hue is the vertex colour), set round a small root or a dark core the way the conifers'
needle cards are set. Rules they keep (CONTRIBUTING section 3), seen from every angle the camera
reaches and from above:

- the cards of one tuft or clump never cross at right angles and never all meet in one centre
  point: each card stands a little off the tuft's middle, on its own side, and leans away from it;
- grass, fern and reed cards face the game's camera (from the south, never turning) within about
  40 degrees, fanned, so the tuft reads from the map's view and no two of its cards are square to
  each other;
- reeds stand in clumps at a slant, never as a single upright stalk;
- pebbles and small stones are angular, faceted lumps, never tiny round shapes.

The game lights a card by a normal of our own: grass, fern and reed cards by a normal tilted up
(they are lit like the ground they grow from), the scrub's cards by a normal pointing out of the
bush's middle (a rounded mass in the light). Every card's front faces the camera's side, so the
renderer never lights it from behind (`finish`, called by build.py after the mesh is made).
"""

import math

from mathutils import Vector

from models_nature import bed, cuts_for, rock_col
from models_trees import bark_col
from tevah_lib import Builder, col_mix, col_scale, linear, n3, ring_profile, rng_for, rot_xyz

# The direction toward the game's camera (Blender axes: the front faces -Y), at about 45 degrees,
# between the closest zoom's 36 and the phone's 62.
TO_CAMERA = Vector((0.0, -0.7, 0.7)).normalized()
UP = Vector((0.0, 0.0, 1.0))

CARD_MATERIALS = ("grass_card", "scrub_card", "fern_card", "reed_card")


def quad(b, corners, uvs, mat, cols):
    """A card quad whose front (counter-clockwise winding) faces the camera's side."""
    p0, p1, p2, p3 = (Vector(c) for c in corners)
    n = (p1 - p0).cross(p3 - p0)
    if n.dot(TO_CAMERA) < 0:
        corners = [corners[1], corners[0], corners[3], corners[2]]
        uvs = [uvs[1], uvs[0], uvs[3], uvs[2]]
        cols = [cols[1], cols[0], cols[3], cols[2]]
    ids = [b.v(c, col) for c, col in zip(corners, cols)]
    b.face(ids, mat, uvs, smooth=False)


def strip(b, base, ups, width_axis, widths, mat, cols):
    """A card bent along its length: `ups` the points of its middle line from the base, UV v running
    0 to 1 over it, u across."""
    pts = [Vector(base)] + [Vector(p) for p in ups]
    vs = [0.0]
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
    acc = 0.0
    for i in range(len(pts) - 1):
        acc += (pts[i + 1] - pts[i]).length
        vs.append(acc / total)
    w = Vector(width_axis).normalized()
    for i in range(len(pts) - 1):
        a, c = pts[i], pts[i + 1]
        wa, wc = w * (widths[i] / 2), w * (widths[i + 1] / 2)
        quad(b, [a - wa, a + wa, c + wc, c - wc], [(0, vs[i]), (1, vs[i]), (1, vs[i + 1]), (0, vs[i + 1])], mat, [cols[i], cols[i], cols[i + 1], cols[i + 1]])


def facing_yaw(rng, spread=40.0):
    """A card's turn about the vertical, its face toward the camera within `spread` degrees."""
    return math.radians(rng.uniform(-spread, spread))


# ----- grass -------------------------------------------------------------------------------------


def tuft(b, rng, c, h, dry):
    """One grass tuft of three cards, fanned 30 to 45 degrees apart and facing the camera's side,
    each standing a little off the tuft's middle on its own side and leaning away from it."""
    base_col = col_scale(col_mix(linear("grass"), linear("grass_dry"), dry * 0.6), 0.5)
    yaw0 = math.radians(rng.uniform(-12, 12))
    for k, off in enumerate((-1, 0, 1)):
        yaw = yaw0 + off * math.radians(rng.uniform(30, 45))
        w = Vector((math.cos(yaw), math.sin(yaw), 0))  # across the card
        n = Vector((-math.sin(yaw), math.cos(yaw), 0))  # its face (north or south)
        # the outer cards stand to the sides, the middle one before or behind them: no common centre
        sgn = 1 if rng.random() < 0.5 else -1
        shift = w * off * rng.uniform(0.04, 0.08) + n * (sgn * rng.uniform(0.03, 0.06) if k == 1 else rng.uniform(-0.02, 0.02))
        base = Vector(c) + shift + Vector((0, 0, -0.07))  # the root, where the blades crowd, sits in the ground
        # each leans forward or back about its own width, and a little out to its side
        lean = math.radians(rng.uniform(4, 14))
        fwd = sgn if k == 1 else (1 if rng.random() < 0.5 else -1)
        up = (UP * math.cos(lean) + n * fwd * math.sin(lean) + w * off * 0.15).normalized()
        hh = h * rng.uniform(0.85, 1.1)
        width = hh * rng.uniform(0.5, 0.6)  # the card's picture is twice as high as it is wide
        tip = col_mix(col_mix(linear("grass"), linear("grass_dry"), min(1.0, dry + rng.uniform(0, 0.3))), linear("needle_young"), 0.15 * (1 - dry))
        strip(b, base, [base + up * hh], w, [width, width], "grass_card", [base_col, tip])


def grass_patch(name, n_tufts, radius, dry):
    """A patch of grass tufts, a few metres across, the tufts apart from each other."""
    rng = rng_for(name)
    b = Builder()
    spots = []
    tries = 0
    while len(spots) < n_tufts and tries < 400:
        tries += 1
        a = rng.uniform(0, 2 * math.pi)
        r = radius * math.sqrt(rng.random())
        p = Vector((math.cos(a) * r, math.sin(a) * r * 0.8, 0))
        if any((p - q).length < 0.3 for q in spots):
            continue
        spots.append(p)
    for p in spots:
        tuft(b, rng, p, rng.uniform(0.4, 0.75), min(1.0, dry + rng.uniform(-0.15, 0.25)))
    return b


# ----- scrub -------------------------------------------------------------------------------------


def scrub(name, width, height, cards):
    """Low scrub: a dark, lumpy core on the ground and leafy sprigs all over it pointing up and out
    at uneven angles, so the outline is broken and the mass reads as leaves."""
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 40
    rx, ry, rz = width / 2, width / 2 * rng.uniform(0.75, 0.9), height / 2
    c = Vector((rng.uniform(-0.05, 0.05), 0, rz * 0.8))
    deep = col_scale(linear("leaf_shrub"), 0.26)
    # the dark core sits on the ground (its stems are hidden in it), smaller than the sprigs' reach
    b.blob(c, (rx * 0.55, ry * 0.55, rz * 0.62), "shrub", lambda p, d, r: col_scale(deep, 0.85 + 0.3 * (0.5 + 0.5 * n3(p, 2.0, sd))), subdiv=2, amp=0.4, freq=2.2, seed=sd, rot=rot_xyz(0, 0, rng.uniform(0, 3)), cuts=[((0, 0, -1), 0.75)], smooth=False)
    a = rng.uniform(0, 2 * math.pi)
    for k in range(cards):
        a += 2 * math.pi / cards * rng.uniform(0.3, 1.7)
        e = math.asin(rng.uniform(-0.35, 1.0))
        d = Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
        base = c + Vector((d.x * rx, d.y * ry, d.z * rz)) * rng.uniform(0.35, 0.6)
        jit = Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 0))
        out = (d * 0.55 + Vector((0, 0, 0.85)) + jit).normalized()
        L = height * rng.uniform(0.55, 0.85)
        side = out.cross(UP)
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        roll = rng.uniform(-1.2, 1.2)
        across = side * math.cos(roll) + out.cross(side).normalized() * math.sin(roll)
        lit = rng.uniform(0.0, 0.55) * (0.5 + 0.5 * max(0.0, d.z))
        tip = col_mix(linear("leaf_shrub"), linear("needle_young"), lit)
        strip(b, base, [base + out * L], across, [L * 0.9, L * 0.95], "scrub_card", [col_mix(deep, linear("leaf_shrub"), 0.3), tip])
    # a skirt of sprigs round the foot, leaning out over the ground, so the core never shows as a pot
    for k in range(max(8, cards // 5)):
        a2 = 2 * math.pi * (k + rng.uniform(0.1, 0.9)) / max(8, cards // 5)
        d = Vector((math.cos(a2), math.sin(a2), 0))
        base = c + Vector((d.x * rx * 0.45, d.y * ry * 0.45, -rz * 0.6))
        out = (d + Vector((0, 0, rng.uniform(0.35, 0.7)))).normalized()
        L = height * rng.uniform(0.45, 0.6)
        across = d.cross(UP).normalized()
        strip(b, base, [base + out * L], across, [L * 0.9, L * 0.95], "scrub_card", [col_mix(deep, linear("leaf_shrub"), 0.3), col_mix(linear("leaf_shrub"), linear("needle_young"), rng.uniform(0, 0.3))])
    return b


# ----- the forest floor --------------------------------------------------------------------------


def fern(name, fronds, length):
    """A fern: fronds arching up and out from a small crown at uneven angles round it, longer on
    one side, each bent over in three steps toward its tip."""
    rng = rng_for(name)
    b = Builder()
    a = rng.uniform(0, 2 * math.pi)
    heavy = rng.uniform(0, 2 * math.pi)
    for k in range(fronds):
        a += 2 * math.pi / fronds * rng.uniform(0.6, 1.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        L = length * rng.uniform(0.7, 1.0) * (0.85 + 0.2 * math.cos(a - heavy))
        base = d * rng.uniform(0.04, 0.08)
        e0 = math.radians(rng.uniform(52, 70))
        pts = []
        p = base.copy()
        for s in range(3):
            e = e0 - math.radians(28) * s - math.radians(rng.uniform(0, 8))
            p = p + (d * math.cos(e) + UP * math.sin(e)) * (L / 3)
            pts.append(p.copy())
        across = Vector((-d.y, d.x, 0))
        roll = rng.uniform(-0.35, 0.35)
        across = (across * math.cos(roll) + UP * math.sin(roll)).normalized()
        W = L * 0.27
        lit = rng.uniform(0.2, 0.6)
        cols = [col_scale(linear("needle_light"), 0.6), linear("needle_light"), col_mix(linear("needle_light"), linear("needle_young"), lit), col_mix(linear("needle_light"), linear("needle_young"), lit + 0.2)]
        strip(b, base, pts, across, [W * 0.7, W, W * 0.95, W * 0.8], "fern_card", cols)
    return b


def rock_forest(name, radii):
    """A low rock on the forest floor, half sunk, mossy on top."""
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 40
    b.blob((0, 0, radii[2] * 0.6), radii, "rock", rock_col(sd, 0.85), subdiv=3, amp=0.16, freq=1.4, seed=sd, rot=rot_xyz(0, 0, rng.uniform(0, math.pi)), cuts=cuts_for(rng, 4), smooth=True)
    return bed(b, 0.15 * radii[2] + 0.05)


def stump_old(name):
    """An old stump of a tree that broke long ago: a short trunk with a jagged, weathered top (no
    cut), bark peeling, moss on it, a few roots going into the ground."""
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 50
    h = rng.uniform(0.6, 0.85)
    pts = [Vector((0, 0, -0.1)), Vector((0, 0, 0.2)), Vector((0.02, 0.01, h * 0.6)), Vector((0.03, 0.02, h))]
    r = [0.42, 0.33, 0.29, 0.27]
    weathered = linear("wood_weathered")

    def col(i, k, p):
        c = bark_col(sd)(i, k, p)
        c = col_mix(c, weathered, 0.25 + 0.2 * i / 3)
        return col_mix(c, linear("needle_light"), 0.35 * max(0.0, n3(p, 3.0, sd + 4)) * (1 - i / 3))

    rings = b.sweep(pts, ring_profile(lambda i, s: r[i], 9, sd, rough=0.12), "bark_conifer", col, cap0=False, cap1=False)
    # the broken top: splinters of uneven height round the rim, the middle rotted lower
    top = rings[-1][0]
    centre = sum((b.verts[vi] for vi in top), Vector((0, 0, 0))) / len(top)
    for k, vi in enumerate(top):
        b.verts[vi].z += rng.uniform(-0.12, 0.2) * (1 if k % 3 else 1.6)
    mid = b.v(centre - Vector((0, 0, 0.08)), col_scale(weathered, 0.6))
    for k in range(len(top)):
        b.face([top[k], top[(k + 1) % len(top)], mid], "wood_end", None, smooth=False, cols=[weathered, weathered, col_scale(weathered, 0.6)])
    for j in range(3):
        az = j * 2 * math.pi / 3 + rng.uniform(-0.5, 0.5)
        d = Vector((math.cos(az), math.sin(az), 0))
        L = rng.uniform(0.4, 0.7)
        rp = [d * 0.2 + Vector((0, 0, 0.1)), d * (0.2 + L * 0.5) + Vector((0, 0, 0.03)), d * (0.2 + L) + Vector((0, 0, -0.08))]
        b.sweep(rp, ring_profile(lambda i, s: [0.12, 0.07, 0.03][i], 5, sd + j, rough=0.1), "bark_conifer", bark_col(sd + j), cap0=False, cap1=True)
    return b


# ----- the river's banks -------------------------------------------------------------------------


def reeds(name, cards, height):
    """A clump of reeds: cards of reed stems from a patch of wet ground, all leaning the same way at
    a slant (some more, some less), fanned to face the camera's side; never one upright stalk."""
    rng = rng_for(name)
    b = Builder()
    lean_az = rng.uniform(0, 2 * math.pi)
    for k in range(cards):
        a = rng.uniform(0, 2 * math.pi)
        r = 0.3 * math.sqrt((k + rng.random()) / cards)
        base = Vector((math.cos(a) * r, math.sin(a) * r * 0.7, -0.08))
        yaw = facing_yaw(rng, 38)
        w = Vector((math.cos(yaw), math.sin(yaw), 0))
        lean = math.radians(rng.uniform(9, 22))
        la = lean_az + rng.uniform(-0.5, 0.5)
        tilt = Vector((math.cos(la), math.sin(la), 0))
        h = height * rng.uniform(0.7, 1.05)
        mid = base + (UP * math.cos(lean * 0.6) + tilt * math.sin(lean * 0.6)) * h * 0.5
        top = mid + (UP * math.cos(lean * 1.3) + tilt * math.sin(lean * 1.3)) * h * 0.5
        foot = col_mix(col_scale(linear("leaf_shrub"), 0.55), linear("earth"), 0.3)
        tip = col_mix(col_mix(linear("leaf_shrub"), linear("grass"), rng.uniform(0.2, 0.6)), linear("grass_dry"), rng.uniform(0.0, 0.3))
        width = h * 0.5
        strip(b, base, [mid, top], w, [width, width, width], "reed_card", [foot, col_mix(foot, tip, 0.6), tip])
    return b


def pebbles(name, count, spread, big=0):
    """Pebbles and a few cobbles on a bank: each an angular, faceted lump, flat-shaded, half
    bedded in the ground."""
    rng = rng_for(name)
    b = Builder()
    placed = []
    for k in range(count + big):
        s = rng.uniform(0.12, 0.2) if k < big else rng.uniform(0.04, 0.1)
        for _ in range(30):
            p = Vector((rng.uniform(-1, 1) * spread, rng.uniform(-1, 1) * spread * 0.7, 0))
            if all((p - q).length > s + t + 0.02 for q, t in placed):
                break
        placed.append((p, s))
        t = rng.random()
        col = col_mix(linear("stone_dark"), linear("stone_light"), t)
        col = col_mix(col, linear("earth_light"), rng.uniform(0, 0.3))
        # an icosahedron pulled about and cut flat underneath: a faceted lump, never a smooth ball
        radii = (s, s * rng.uniform(0.65, 0.95), s * rng.uniform(0.45, 0.7))
        b.blob(p + Vector((0, 0, radii[2] * 0.35)), radii, "rock", col, subdiv=1, amp=0.2, freq=1.3, seed=rng.random() * 50, rot=rot_xyz(rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(0, math.pi)), cuts=[((0, 0, -1), 0.4)], smooth=False, jitter=0.35, rng=rng)
    return b


# ----- normals for the game's light --------------------------------------------------------------


def finish(obj):
    """Normals of our own for the cards (the module docstring): tilted up for grass, ferns and reeds,
    out of the bush's middle for scrub. Everything else keeps its own."""
    me = obj.data
    mats = [m.name for m in me.materials]
    if not any(m in CARD_MATERIALS for m in mats):
        return
    verts = me.vertices
    shrub = [v.co for p in me.polygons if mats[p.material_index] == "shrub" for v in (verts[i] for i in p.vertices)]
    centre = sum(shrub, Vector()) / len(shrub) if shrub else None
    normals = [None] * len(me.loops)
    for p in me.polygons:
        name = mats[p.material_index]
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            if name == "scrub_card" and centre is not None:
                d = (verts[vi].co - centre)
                n = (d.normalized() if d.length > 1e-4 else UP) + UP * 0.4
            elif name in CARD_MATERIALS:
                n = UP * (1.0 if name != "reed_card" else 0.8) + p.normal * 0.35
            else:
                n = verts[vi].normal.copy() if p.use_smooth else p.normal.copy()
            normals[li] = tuple(n.normalized())
    me.normals_split_custom_set(normals)


MODELS = [
    ("grass_patch_a", "Patch of grass tufts on open meadow, about 3 m across", lambda: grass_patch("grass_patch_a", 14, 1.5, 0.15)),
    ("grass_patch_b", "Patch of grass tufts, sparser and a little drier", lambda: grass_patch("grass_patch_b", 10, 1.4, 0.4)),
    ("grass_patch_c", "Patch of dry grass tufts for hill flanks", lambda: grass_patch("grass_patch_c", 11, 1.3, 0.75)),
    ("scrub_a", "Low scrub, a rounded clump of leafy sprigs on woody stems", lambda: scrub("scrub_a", 1.5, 0.85, 56)),
    ("scrub_b", "Low scrub, small", lambda: scrub("scrub_b", 1.05, 0.6, 42)),
    ("scrub_c", "Low scrub, broad", lambda: scrub("scrub_c", 2.0, 1.1, 68)),
    ("fern_a", "Fern of the forest floor, fronds arching from a small crown", lambda: fern("fern_a", 7, 0.95)),
    ("fern_b", "Fern of the forest floor, smaller", lambda: fern("fern_b", 6, 0.7)),
    ("rock_forest_a", "Low mossy rock on the forest floor", lambda: rock_forest("rock_forest_a", (0.55, 0.45, 0.3))),
    ("rock_forest_b", "Small mossy rock on the forest floor", lambda: rock_forest("rock_forest_b", (0.35, 0.3, 0.25))),
    ("stump_old_a", "Old stump of a tree that broke long ago, weathered and mossy", lambda: stump_old("stump_old_a")),
    ("reeds_a", "Clump of shore reeds leaning at a slant", lambda: reeds("reeds_a", 9, 1.6)),
    ("reeds_b", "Clump of shore reeds, small", lambda: reeds("reeds_b", 6, 1.2)),
    ("pebbles_a", "Pebbles and a few cobbles on a river bank, angular", lambda: pebbles("pebbles_a", 12, 0.6, 2)),
    ("pebbles_b", "Pebbles on a river bank, angular", lambda: pebbles("pebbles_b", 9, 0.45, 1)),
]

CATEGORY = {name: "nature" for name, _d, _f in MODELS}

POST = finish
