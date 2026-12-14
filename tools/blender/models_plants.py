"""The ground's dressing: grass tufts and low scrub on open land, ferns, mossy rocks and old broken
stumps on the forest floor, shore reeds and pebbles along the river.

The plants are alpha cards with the plant cards of textures.py (grey-scale detail with an alpha
mask; the hue is the vertex colour), set round a small root the way the conifers'
needle cards are set. Rules they keep (CONTRIBUTING section 3), seen from every angle the camera
reaches and from above:

- the cards of one tuft or clump never cross at right angles and are never set as an even star
  round one centre: a reed clump's cards stand a little off its middle, each on its own side, and
  lean away from it;
- a reed clump faces three ways round the half circle at uneven gaps of 52 to 64 degrees
  (`fan_facings`, step 26g), so it has a body from every side the camera turns to and no two of its
  cards are near a right angle from above;
- a grass tuft's three cards run through its root at uneven gaps of 44 to 68 degrees, one gap at
  least 10 degrees off 60 (`tuft_facings`), each slid along its own width by an uneven amount and
  leaning outward to its own side: the feet cross near the root and close round no triangle, and
  from above the tuft is three uneven strokes through its root, never an even star (step 26g);
- a fern's fronds radiate all round its crown at uneven angles, each starting a little off the
  crown's middle and arching over; the fern is turned freely on the map, as it looks alike from
  every side;
- reeds stand in clumps at a slant, never as a single upright stalk;
- pebbles and small stones are angular, faceted lumps, never tiny round shapes.

The game lights a card by a normal of our own: grass, fern and reed cards by a normal tilted up
(they are lit like the ground they grow from), the scrub's cards by a normal tilted up and a little
out of the bush's middle (a low mass in the light). Every card's front faces the camera's side, so the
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


# ----- grass -------------------------------------------------------------------------------------


def tuft(b, rng, c, h, dry):
    """One grass tuft of three cards fanned through its root (step 26g): their facings span the half
    circle at uneven gaps of 44 to 68 degrees (`tuft_facings`), so that from no direction is the tuft
    seen edge-on, no two cards are near a right angle from above, and the three never make an even
    star. Each card's foot runs through the root, or within 3 mm of it, and is slid along its
    own width by an uneven amount, so that the three feet cross near one point and close round no
    triangle; each card leans outward to its own side: from above the tuft is three uneven strokes
    through its root, a rosette of blades, never a plus, an x, a star or a closed outline. The blades'
    colour is even from foot to tip: the picture carries their light and shade, so the tuft keeps the
    ground's own tone and never shows a dark middle."""
    col = col_mix(linear("grass"), linear("grass_dry"), dry * 0.7)
    facings = tuft_facings(rng)
    for k, f in enumerate(facings):
        # the middle card's side is turned round, so the three sides go round the root
        n = Vector((math.cos(f), math.sin(f), 0)) * (-1 if k == 1 else 1)  # its face, outward from the root
        w = Vector((-n.y, n.x, 0))  # across the card
        hh = h * rng.uniform(0.86, 1.18)  # a little taller than the two-card tufts: fewer tufts, as much grass
        width = hh * rng.uniform(0.5, 0.6)  # the card's picture is twice as high as it is wide
        # the foot through the root (within 3 mm), slid along the card by an uneven amount to either side
        slide = rng.choice((-1, 1)) * rng.uniform(0.02, 0.07)
        base = Vector(c) + n * rng.uniform(-0.003, 0.003) + w * slide + Vector((0, 0, -0.04))
        lean = math.radians(rng.uniform(12, 20))
        up = (UP * math.cos(lean) + n * math.sin(lean)).normalized()
        tip = col_scale(col_mix(col, linear("grass_dry"), rng.uniform(0.1, 0.3)), rng.uniform(1.0, 1.1))
        strip(b, base, [base + up * hh], w, [width, width], "grass_card", [col, tip])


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
        if any((p - q).length < 0.45 for q in spots):
            continue
        spots.append(p)
    for p in spots:
        tuft(b, rng, p, rng.uniform(0.38, 0.62), min(1.0, dry + rng.uniform(-0.15, 0.25)))
    return b


# ----- scrub -------------------------------------------------------------------------------------


def scrub(name, width, height, cards):
    """Low scrub: a few uneven clumps side by side, wider than tall, with gaps between them where
    the ground shows. Each clump is leafy sprigs crowded round its foot, pointing up and out at
    uneven angles, so the outline is broken and the mass reads as leaves (no solid core: it showed
    as a stone)."""
    rng = rng_for(name)
    b = Builder()
    sd = rng.random() * 40
    deep = col_scale(linear("leaf_shrub"), 0.4)
    # the clumps along a slightly bent line across the bush, each its own size and height
    n_clumps = 3 if width < 1.6 else 4
    axis = rng.uniform(0, math.pi)
    along = Vector((math.cos(axis), math.sin(axis), 0))
    across0 = Vector((-along.y, along.x, 0))
    clumps = []
    for j in range(n_clumps):
        t = (j + rng.uniform(0.3, 0.7)) / n_clumps - 0.5
        p = along * t * width * 0.8 + across0 * rng.uniform(-0.18, 0.18) * width
        s = rng.uniform(0.6, 1.0) * (1 - 0.35 * abs(t) * 2)
        clumps.append((p, s))
    per = [max(6, int(cards * s / sum(c[1] for c in clumps))) for _p, s in clumps]
    for (p, s), n in zip(clumps, per):
        rx = width / n_clumps * 0.75 * s
        ry = rx * rng.uniform(0.8, 1.0)
        rz = height / 2 * s
        c = Vector((p.x, p.y, rz * 0.3))
        a = rng.uniform(0, 2 * math.pi)
        for k in range(n):
            a += 2 * math.pi / n * rng.uniform(0.3, 1.7)
            e = math.asin(rng.uniform(-0.2, 0.9))
            d = Vector((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
            base = c + Vector((d.x * rx, d.y * ry, d.z * rz)) * rng.uniform(0.0, 0.5)
            jit = Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), 0))
            # out more than up: the bush spreads over the ground
            out = (d * 0.9 + Vector((0, 0, 0.6)) + jit).normalized()
            L = height * s * rng.uniform(0.5, 0.8)
            side = out.cross(UP)
            side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
            roll = rng.uniform(-1.2, 1.2)
            across = side * math.cos(roll) + out.cross(side).normalized() * math.sin(roll)
            lit = rng.uniform(0.1, 0.6) * (0.5 + 0.5 * max(0.0, d.z))
            tip = col_mix(linear("leaf_shrub"), linear("needle_young"), lit)
            strip(b, base, [base + out * L], across, [L * 0.9, L * 0.95], "scrub_card", [col_mix(deep, linear("leaf_shrub"), 0.45), tip])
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
    b.blob((0, 0, radii[2] * 0.6), radii, "rock", rock_col(sd, 0.85), subdiv=2, amp=0.2, freq=1.4, seed=sd, rot=rot_xyz(0, 0, rng.uniform(0, math.pi)), cuts=cuts_for(rng, 4), smooth=True)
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
    # three roots on one side of the trunk, within about 80 degrees, a long one, a middle one and a
    # short one: no two run nearly opposite, and the two outer ones never stand out equally on both
    # sides, so from no side does the trunk rise from the middle of a level bar (CONTRIBUTING
    # section 3)
    az0 = rng.uniform(0, 2 * math.pi)
    for j, (turn, length) in enumerate(((0.0, (0.55, 0.7)), (0.7, (0.3, 0.42)), (1.4, (0.12, 0.2)))):
        az = az0 + turn + rng.uniform(-0.15, 0.15)
        d = Vector((math.cos(az), math.sin(az), 0))
        L = rng.uniform(*length)
        rp = [d * 0.2 + Vector((0, 0, 0.1)), d * (0.2 + L * 0.5) + Vector((0, 0, 0.03)), d * (0.2 + L) + Vector((0, 0, -0.08))]
        b.sweep(rp, ring_profile(lambda i, s: [0.12, 0.07, 0.03][i], 5, sd + j, rough=0.1), "bark_conifer", bark_col(sd + j), cap0=False, cap1=True)
    return b


# ----- the river's banks -------------------------------------------------------------------------


def tuft_facings(rng):
    """Three facings (radians) for the cards of one grass tuft, round the whole half circle: the gaps
    between them uneven, each 44 to 68 degrees (never two cards within 20 degrees of a right angle
    seen from above), and at least one of them 10 degrees or more off 60, so that the three cards,
    leaning to their own sides, never make an even three-armed star from above."""
    while True:
        g1, g2 = rng.uniform(44, 68), rng.uniform(44, 68)
        g3 = 180 - g1 - g2
        if 44 <= g3 <= 68 and max(abs(g - 60) for g in (g1, g2, g3)) >= 10:
            break
    f0 = rng.uniform(0, 180)
    return [math.radians(f) for f in (f0, f0 + g1, f0 + g1 + g2)]


def fan_facings(rng):
    """Three facings (radians) for the cards of one tuft or clump, round the whole half circle: the
    gaps between them uneven, each 52 to 64 degrees (never two cards within 20 degrees of a right
    angle seen from above, never an even 60-degree star), so that from no direction are all three
    seen edge-on."""
    while True:
        g1, g2 = rng.uniform(52, 64), rng.uniform(52, 64)
        g3 = 180 - g1 - g2
        if 52 <= g3 <= 64 and max(g1, g2, g3) - min(g1, g2, g3) >= 5:
            break
    f0 = rng.uniform(0, 180)
    return [math.radians(f) for f in (f0, f0 + g1, f0 + g1 + g2)]


def reeds(name, cards, height):
    """A clump of reeds: cards of reed stems from a patch of wet ground, all leaning the same way at
    a slant (some more, some less); never one upright stalk. The cards face three ways round the
    clump (`fan_facings`, a little jitter each), so it has a body from every side (step 26g)."""
    rng = rng_for(name)
    b = Builder()
    lean_az = rng.uniform(0, 2 * math.pi)
    facings = fan_facings(rng)
    for k in range(cards):
        a = rng.uniform(0, 2 * math.pi)
        r = 0.3 * math.sqrt((k + rng.random()) / cards)
        base = Vector((math.cos(a) * r, math.sin(a) * r * 0.7, -0.08))
        # the card's face along the facing: its width runs square to it
        yaw = facings[k % 3] + math.pi / 2 + math.radians(rng.uniform(-2, 2))
        w = Vector((math.cos(yaw), math.sin(yaw), 0))
        lean = math.radians(rng.uniform(9, 22))
        la = lean_az + rng.uniform(-0.5, 0.5)
        tilt = Vector((math.cos(la), math.sin(la), 0))
        h = height * rng.uniform(0.82, 1.05)
        mid = base + (UP * math.cos(lean * 0.6) + tilt * math.sin(lean * 0.6)) * h * 0.5
        top = mid + (UP * math.cos(lean * 1.3) + tilt * math.sin(lean * 1.3)) * h * 0.5
        foot = col_mix(col_scale(linear("leaf_shrub"), 0.8), linear("earth"), 0.25)
        tip = col_mix(col_mix(linear("leaf_shrub"), linear("grass"), rng.uniform(0.4, 0.8)), linear("grass_dry"), rng.uniform(0.2, 0.5))
        width = h * 0.42  # a little narrower than the picture: the blades stand more upright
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
    up and a little out of the bush's middle for scrub. Everything else keeps its own."""
    me = obj.data
    mats = [m.name for m in me.materials]
    if not any(m in CARD_MATERIALS for m in mats):
        return
    verts = me.vertices
    centre = Vector((0.0, 0.0, 0.0))
    normals = [None] * len(me.loops)
    for p in me.polygons:
        name = mats[p.material_index]
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            if name == "scrub_card":
                # up, and a little out of the bush's middle: a low mass lit from above
                d = verts[vi].co - centre
                d.z = 0.0
                n = UP + (d.normalized() * 0.45 if d.length > 1e-4 else Vector())
            elif name in ("grass_card", "reed_card"):
                # The face's lean as it was when every card faced the camera's side (step 13b): its sideways
                # part turned to the south, whichever way the card faces now (step 26g), so that the cards
                # facing all round keep the tone of before (their normals do not turn with the patch).
                f = p.normal
                side = math.hypot(f.x, f.y)
                n = UP * (1.0 if name != "reed_card" else 0.8) + Vector((0.0, -side, f.z)) * 0.35
            elif name in CARD_MATERIALS:
                n = UP * (1.0 if name != "reed_card" else 0.8) + p.normal * 0.35
            else:
                n = verts[vi].normal.copy() if p.use_smooth else p.normal.copy()
            normals[li] = tuple(n.normalized())
    me.normals_split_custom_set(normals)


MODELS = [
    ("grass_patch_a", "Patch of grass tufts on open meadow, about 3 m across", lambda: grass_patch("grass_patch_a", 6, 1.6, 0.2)),
    ("grass_patch_b", "Patch of grass tufts, sparser and a little drier", lambda: grass_patch("grass_patch_b", 6, 1.5, 0.4)),
    ("grass_patch_c", "Patch of dry grass tufts for hill flanks", lambda: grass_patch("grass_patch_c", 6, 1.4, 0.75)),
    ("scrub_a", "Low scrub, uneven clumps of leafy sprigs, wider than tall", lambda: scrub("scrub_a", 1.8, 0.75, 84)),
    ("scrub_b", "Low scrub, small", lambda: scrub("scrub_b", 1.3, 0.55, 60)),
    ("scrub_c", "Low scrub, broad", lambda: scrub("scrub_c", 2.4, 0.9, 104)),
    ("fern_a", "Fern of the forest floor, fronds arching from a small crown", lambda: fern("fern_a", 7, 0.95)),
    ("fern_b", "Fern of the forest floor, smaller", lambda: fern("fern_b", 6, 0.7)),
    ("rock_forest_a", "Low mossy rock on the forest floor", lambda: rock_forest("rock_forest_a", (0.55, 0.45, 0.3))),
    ("rock_forest_b", "Small mossy rock on the forest floor", lambda: rock_forest("rock_forest_b", (0.35, 0.3, 0.25))),
    ("stump_old_a", "Old stump of a tree that broke long ago, weathered and mossy", lambda: stump_old("stump_old_a")),
    ("reeds_a", "Clump of shore reeds leaning at a slant", lambda: reeds("reeds_a", 11, 2.5)),
    ("reeds_b", "Clump of shore reeds, small", lambda: reeds("reeds_b", 8, 1.9)),
    ("pebbles_a", "Pebbles and a few cobbles on a river bank, angular", lambda: pebbles("pebbles_a", 12, 0.6, 2)),
    ("pebbles_b", "Pebbles on a river bank, angular", lambda: pebbles("pebbles_b", 9, 0.45, 1)),
]

CATEGORY = {name: "nature" for name, _d, _f in MODELS}

POST = finish
