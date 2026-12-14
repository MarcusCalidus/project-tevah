"""The ark as a kit of parts: bays and their build steps (geometry only; ark_build.py writes the files).

The ark is a long box with a flat bottom and square corners (CONTRIBUTING section 4; decision 17):
no keel, no bow or stern, no rudder, sail, mast or deck house. It is built of hewn timber (no saw,
decision 56) and covered with tar inside and outside (Genesis 6:14). The commanded design is 300 x 50 x
30 cubits; with a cubit of 0.445 m (decision 79) that is 133.5 x 22.25 x 13.35 m.

A bay is a slice of 25 cubits of the length. Two kinds are built: a middle bay, which repeats without a
seam, and an end bay, which closes the box (its end wall faces -X; the renderer mirrors it for the
other end). Every part is built for a width of 50 and a height of 30 cubits; the renderer stretches
width and height for the other designs (ark_build.py's docstring has the table of nodes and
transforms).

Blender axes: +X along the ark, -Y is the side the game's camera looks at (south), +Z up. A bay runs
from x = -BAY/2 to +BAY/2.

Section 3 of CONTRIBUTING, as it bears on the kit:
  - posts stand at the ends of beams (uprights under the ends of the deck beams and rafters), or a deep
    beam rests on a row of posts (the wall plate on the uprights, the deck beams on the passage posts,
    the eave beam on the posts of the light gap);
  - the uprights rise with the planking, never above it, and the wall plate comes last, so that no open
    grid of posts stands against a level horizon and no edge of the far wall shows across a post;
  - floors are laid in two parts, each with the beams under it, so no beam lies bare across the hull
    (a row of bare beams reads as a ladder from the ends); the roof's rafters are all set with its first
    part. Each laid part is planked tight and ends in one straight line on the middle of a beam or a
    rafter, so no plank lies loose across a beam or ends in mid-span;
  - plank joints sit over an upright or a beam (in the walls also midway between two uprights, over a
    butt block inside), stop at the edge of their own course, and are staggered from course to course:
    a wall's joints keep JOINT_SEP clear of the joints one to four courses below, so no column of
    joints runs up the wall;
  - nothing is laid across the planks of the hull or of a door; an entrance's leaf stands open at a
    slant from the wall (60 degrees), so its upright planks never lie over the hull's level courses,
    and the ramp's planks stop against a sill between the jambs, standing a little above them;
  - the rooms' cross walls end free in a post at the aisle, with no board along the aisle for them to
    meet; they stand at uneven spacing and staggered from side to side (ROOM_SLOTS);
  - every face the camera can reach from any side and from above is drawn, at every build step, with
    the ends of courses at a bay's border (the next bay may be a step behind); a face that points
    straight down is never seen (every ray of the camera goes down) and is left out where it casts
    no shade that matters; the light gap has no lattice.
"""

import math

from mathutils import Vector

from palette import linear
from tevah_lib import Builder, _newell, col_mix, col_scale, n3, rng_for, smoothstep

# ----- measures (metres) ---------------------------------------------------------------------------

CUBIT = 0.445
BAY = 25 * CUBIT  # 11.125
WIDTH = 50 * CUBIT  # 22.25
HEIGHT = 30 * CUBIT  # 13.35, to the edge of the roof
GAP = CUBIT  # the light gap under the roof (decision 65)
RISE = CUBIT  # the roof's middle line lies one cubit above its edges (the lead's reading)
HW = HEIGHT - GAP  # top of the walls (12.905)
YH = WIDTH / 2  # outer face of the planking at the foot of a side wall

Z_SLEEPER = 0.30  # ground sleepers, 0 .. 0.30
Z_BOTTOM = 0.50  # the bottom of the hull, 0.30 .. 0.50
JOIST = 0.30  # the floor joists of the lowest deck lie on the bottom
DECK_T = 0.08  # floor planks
Z1 = Z_BOTTOM + JOIST + DECK_T  # top of the lowest deck (0.88)
STOREY = (HW - Z1) / 3  # deck to deck in the commanded design (4.008)
BEAM_W, BEAM_D = 0.30, 0.45  # deck beams (along x, deep)
POST_X, POST_Y = 0.30, 0.35  # uprights of the walls
PLATE_H = 0.45  # wall plate, deep
PLANK_T = 0.12  # hull planks
TILT = 0.035  # each course leans in at the top: the course above stands proud of it
COURSES = 30
COURSE_H = (HW - Z_SLEEPER) / COURSES  # 0.42
JOINT_GAP = 0.012  # a hair of a gap at a butt joint, over the upright behind it
TAR = 0.035  # the coat of tar stands this far off the planks
TAR_IN = 0.02
TILT_TAR = 0.065  # the coat leans in more than the plank under it: a deeper step at every course
PASSAGE = 2.0  # half width of the passage between the stalls
DECK_POST = 0.25
PARTITION_H = STOREY - DECK_T - BEAM_D - 0.03
EAVE_H = 0.0  # the rafters sit straight on the posts of the light gap
RAFTER = 0.25
ROOF_T = 0.08
LAP = 0.05  # each roof course's lower edge stands this much above the course below
ROOF_COURSES = 13  # courses of the roof's covering down each slope (about two cubits each)
GAP_POST_X = 0.5
# The roof's lip: the covering reaches this far out over the light gap on every side, and a board
# along its edge (the fascia) hangs this far below the covering, so the roof's edge reads. The gap
# (Genesis 6:16, decision 87) must read as a light line as before: the fascia's lower edge stands
# 0.23 m over the gap's top, so a lip of 0.12 m hides no more of the gap than the eave alone did,
# up to the phone's 62 degree view (0.12 * tan 62 = 0.226).
LIP = 0.12
FASCIA = 0.02
FASCIA_T = 0.06
# The blocks the hull rests on: squat single timbers under its edge, on the ground, their tops at the
# foot of the planking (Z_SLEEPER). They stand out from the hull's face only a little (the staging's
# poles stand 0.2 m further out) and reach in under the bottom's edge, short of the outer sleeper.
BLOCK_L = 1.1  # along the wall
BLOCK_OUT = 0.18  # out from the hull's outer face
BLOCK_IN = 0.40  # in under the hull from its outer face
# The heavy corner timbers at the hull's four corners (the end bay's two; the renderer mirrors it): a
# square upright standing proud of both faces, from the corner block to the wall's top, rising with
# the planking like the uprights.
CORNER_OUT = 0.30

U = [-BAY / 2 + BAY / 12 + i * BAY / 6 for i in range(6)]  # uprights, deck beams, rafters
Y_IN = YH - PLANK_T  # inner face of the side planking
Y_POST = Y_IN - POST_Y  # inner face of the uprights
X_END = -BAY / 2  # outer face of the end wall (end bay)
X_IN = X_END + PLANK_T
# uprights of the end wall, corner to corner
END_POSTS = [-Y_IN + POST_Y / 2 + j * (2 * Y_IN - POST_Y) / 11 for j in range(12)]
YE = YH - TILT  # outer face of the wall at its top: the gap posts, eave beams and roof edge line up here

# Plank courses of the walls by build step (frame_1 has the sleepers and the bottom).
FRAME_STEPS = (("frame_2", 0, 8), ("frame_3", 8, 19), ("frame_4", 19, 30))
TAR_OUT_STEPS = (("tar_out_1", 0, 10), ("tar_out_2", 10, 20), ("tar_out_3", 20, 30))
TAR_IN_STEPS = (("tar_in_1", 0, 15), ("tar_in_2", 15, 30))

# Rooms (layout `compartments`): cross walls from the hull's side wall to the aisle down the middle,
# where each ends in a post, free: no board runs along the aisle, so no wall meets another in its
# middle (the hull's wall, which every cross wall meets, rises above them as a deep edge: they stand
# under it as a row under a beam). They stand at slots of BAY / 12 along the bay (k = 1 .. 11; an odd
# slot is an upright, where the wall meets it; an even one lies between two, where it meets the
# planking), per build step and side: rooms_a_1 the south side's first walls, rooms_a_2 the north
# side's, rooms_a_3 one more (a middle bay: on the south side; the end bay: on each side). The rooms
# are of uneven widths, and no four walls along a side ever stand evenly spaced (a ladder seen from
# the ends) as the ark puts its bays together: 8 to 14 bays, the bays east of the entrance's bay
# mirrored (their slots at 12 - k), a bay one step ahead of the next (ark-shapes.test.ts checks every
# such row). No two walls on one side stand in neighbouring slots, and no wall stands opposite another
# across the aisle. In a middle bay no wall stands within 2.2 m of the bay's middle: that is the side
# entrance's opening, where a wall seen receding from the doorway reads as a dark wedge standing in it.
ROOM_SLOTS = {
    "mid": {"rooms_a_1": {"south": (1, 10)}, "rooms_a_2": {"north": (2, 9)}, "rooms_a_3": {"south": (3,)}},
    "end": {"rooms_a_1": {"south": (3, 10)}, "rooms_a_2": {"north": (4, 9)}, "rooms_a_3": {"south": (6,), "north": (11,)}},
}
SLOT = BAY / 12


def slot_x(k):
    return -BAY / 2 + k * SLOT

MAT = "wood_adzed"
END = "wood_end"

# ----- colours (palette names only) ------------------------------------------------------------------

WOOD_END = linear("wood_end")


def fresh_wood(rng):
    """A fresh plank or beam: pale, varied from piece to piece."""
    t = rng.random()
    if rng.random() < 0.7:
        return col_mix(linear("wood_light"), linear("wood_end"), 0.1 + 0.5 * t)
    return col_mix(linear("wood"), linear("wood_light"), 0.45 + 0.5 * t)


def wood_col(base, seed, ground=True):
    """Per-vertex colour of a piece: a little variation along it and earth splashed at the foot."""

    def f(p):
        c = col_scale(base, 1.0 + 0.07 * n3(p, 0.3, seed))
        if ground:
            g = 1.0 - smoothstep(0.25, 1.3, p.z)
            c = col_mix(c, linear("earth"), 0.4 * g)
        return c

    return f


def tar_coat_col(tone, z0, z1, seed, ground=True):
    """The outside coat on one plank: each plank was brushed on its own (a tone of its own, `tone` 0..1);
    the proud lower lip of a course is worn lighter, the top under the next lip stays darkest; runs are
    slow vertical streaks of a lighter, thicker coat. Tar black is the darkest tone, not the average."""

    def f(p):
        v = max(0.0, min(1.0, (p.z - z0) / max(1e-6, z1 - z0)))
        c = col_mix(linear("tar_sheen"), linear("tar_crust"), 0.2 + 0.55 * tone)
        run = n3(Vector((p.x * 2.3 + p.y * 2.3, 0.0, p.z * 0.07)), 1.0, seed)
        # runs and the worn lip of each course: thinner, browner coat (toward deep earth)
        c = col_mix(c, col_mix(linear("tar_crust"), linear("earth_deep"), 0.35), 0.7 * max(0.0, run))
        c = col_mix(c, col_mix(linear("tar_crust"), linear("earth_deep"), 0.25), 0.45 * (1.0 - v) ** 2)
        c = col_mix(c, linear("tar"), 0.75 * v)
        if ground:
            g = 1.0 - smoothstep(0.2, 1.2, p.z)
            c = col_mix(c, linear("tar_crust"), 0.6 * g)
        return c

    return f


def border_fold(f, west, east):
    """A side wall piece's colour that runs on over a bay border (`west`: it reaches -BAY/2, `east`:
    +BAY/2): its pattern is laid out by the distance from that border, so the half in the next bay,
    as it is or mirrored, has the same colour where the two meet."""
    if not (west or east):
        return f

    def g(p):
        d = min(([p.x + BAY / 2] if west else []) + ([BAY / 2 - p.x] if east else []))
        return f(Vector((d, p.y, p.z)))

    return g


def border_rng(what, side, c):
    """The random tone of a side wall piece that runs over a bay border: from its wall and course only,
    so both halves of the plank (or of its coat) in two bays get the same."""
    return rng_for(f"ark_border_{what}_{side}_{c}")


def tar_col(seed, ground=True):
    """Tar: near black with a dull sheen; runs are slow vertical streaks of thicker, glossier tar."""

    def f(p):
        run = 0.5 + 0.5 * n3(Vector((p.x * 1.7 + p.y * 1.7, 0.0, p.z * 0.12)), 1.0, seed)
        # a thin coat over the planks shows a little brown where it wore thin; thick runs are darker
        c = col_mix(linear("tar_crust"), linear("tar_sheen"), 0.25 + 0.6 * run)
        c = col_mix(c, linear("tar"), 0.35 * run)
        if ground:
            g = 1.0 - smoothstep(0.2, 1.2, p.z)
            c = col_mix(c, linear("tar_crust"), 0.5 * g)
        return c

    return f


# ----- geometry helpers ---------------------------------------------------------------------------


def poly(b, pts, mat, col, outward, grain=None):
    """One face, wound to face `outward`; UVs in metres with V along the grain (end grain: any)."""
    pts = [Vector(p) for p in pts]
    n = _newell(pts)
    out = Vector(outward)
    if n.dot(out) < 0:
        pts.reverse()
        n = -n
    g = Vector(grain) if grain is not None else Vector((0.0, 0.0, 1.0))
    gp = g - n * g.dot(n)
    if gp.length < 1e-4:
        gp = Vector((0.0, 0.0, 1.0)) - n * n.z
        if gp.length < 1e-4:
            gp = Vector((1.0, 0.0, 0.0)) - n * n.x
    gp.normalize()
    side = gp.cross(n)
    uvs = [(p.dot(side), p.dot(gp)) for p in pts]
    idx = [b.v(p, col(p) if callable(col) else col) for p in pts]
    b.face(idx, mat, uvs, smooth=False)


def obox(b, p0, p1, w, h, col, up=(0.0, 0.0, 1.0), skip=(), mat=MAT, end_col=WOOD_END, end_mat=END, ends=True):
    """A hewn member from p0 to p1 (grain along it): w across (horizontal for a level member), h along
    `up`. `skip` lists outward directions whose faces are left out (hidden against something)."""
    p0, p1 = Vector(p0), Vector(p1)
    a = (p1 - p0).normalized()
    upv = Vector(up)
    if abs(a.dot(upv)) > 0.98:
        upv = Vector((0.0, 1.0, 0.0)) if abs(a.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    s = a.cross(upv).normalized()
    u = s.cross(a).normalized()

    def corners(p):
        return [p + s * (i * w / 2) + u * (j * h / 2) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

    A, B = corners(p0), corners(p1)
    faces = [
        ([A[3], A[2], B[2], B[3]], u),
        ([A[0], A[1], B[1], B[0]], -u),
        ([A[1], A[2], B[2], B[1]], s),
        ([A[0], A[3], B[3], B[0]], -s),
    ]
    skipv = [Vector(d).normalized() for d in skip]
    for pts, o in faces:
        if any(o.dot(d) > 0.9 for d in skipv):
            continue
        poly(b, pts, mat, col, o, a)
    if ends:
        for pts, o in ((A, -a), (B, a)):
            if any(o.dot(d) > 0.9 for d in skipv):
                continue
            poly(b, pts, end_mat, end_col, o, None)


def abox(b, lo, hi, grain_axis, col, skip=(), mat=MAT, end_col=WOOD_END, end_mat=END, ends=True):
    """An axis-aligned member from corner lo to corner hi, grain along axis 0, 1 or 2."""
    lo, hi = Vector(lo), Vector(hi)
    c = (lo + hi) / 2
    p0, p1 = c.copy(), c.copy()
    p0[grain_axis], p1[grain_axis] = lo[grain_axis], hi[grain_axis]
    size = hi - lo
    if grain_axis == 2:  # vertical: w along x, h along y
        obox(b, p0, p1, size.x, size.y, col, up=(0, 1, 0), skip=skip, mat=mat, end_col=end_col, end_mat=end_mat, ends=ends)
    elif grain_axis == 0:  # along x: w along y, h along z
        obox(b, p0, p1, size.y, size.z, col, skip=skip, mat=mat, end_col=end_col, end_mat=end_mat, ends=ends)
    else:  # along y: w along x, h along z
        obox(b, p0, p1, size.x, size.z, col, skip=skip, mat=mat, end_col=end_col, end_mat=end_mat, ends=ends)


def joint_pattern(rng, n, slots, cyclic, min_gap=2, max_gap=4, choose=2, lo_gap=None):
    """For each of n courses, `choose` joint slots out of range(slots). No slot is shared with the two
    courses below, so joints never line up from course to course (CONTRIBUTING section 4)."""
    out = []
    for _c in range(n):
        best = None
        for _attempt in range(400):
            js = sorted(rng.sample(range(slots), choose))
            gaps = [b_ - a_ for a_, b_ in zip(js, js[1:])]
            if cyclic:
                gaps.append(slots - (js[-1] - js[0]))
            elif lo_gap is not None:
                gaps += [js[0] + lo_gap, slots - 1 - js[-1] + lo_gap]
            if any(g < min_gap or g > max_gap for g in gaps):
                continue
            if any(j in prev or j - 1 in prev or j + 1 in prev for prev in out[-1:] for j in js):
                continue
            if any(j in prev for prev in out[-2:-1] for j in js):
                continue
            best = js
            break
        if best is None:  # relax: only avoid the course right below
            for _attempt in range(400):
                js = sorted(rng.sample(range(slots), choose))
                if not any(j in prev for prev in out[-1:] for j in js):
                    best = js
                    break
        out.append(best)
    return out


def course_pieces(joints, lo, hi, end_lo, cyclic=True):
    """The pieces of one course between its joints: (a0, a1, cut0, cut1). A piece that runs over the
    bay border is cut there without an end (the neighbouring bay goes on with it); `end_lo` makes the
    low end a true end (the end bay's end wall)."""
    js = sorted(joints)
    if not js:  # a course without a joint in this bay (beside the entrance's opening)
        return [(lo, hi, end_lo, not cyclic)]
    out = [(lo, js[0], end_lo, True)]
    for a_, b_ in zip(js, js[1:]):
        out.append((a_, b_, True, True))
    out.append((js[-1], hi, True, not cyclic))
    return [p for p in out if p[1] - p[0] > 0.05]


def shrink(a0, a1, cut0, cut1, gap=JOINT_GAP):
    """Leave a hair of a gap at a butt joint so it reads as a joint."""
    return a0 + (gap / 2 if cut0 else 0.0), a1 - (gap / 2 if cut1 else 0.0)


class Wall:
    """One wall's frame: P(a, z, d) is the point at a along the wall, height z, depth d in from the
    outer face at the foot. The south and north walls run along x; the end wall along y."""

    def __init__(self, side):
        self.side = side
        if side == "south":
            self.out, self.along = Vector((0, -1, 0)), Vector((1, 0, 0))
        elif side == "north":
            self.out, self.along = Vector((0, 1, 0)), Vector((1, 0, 0))
        else:
            self.out, self.along = Vector((-1, 0, 0)), Vector((0, 1, 0))

    def P(self, a, z, d):
        if self.side == "south":
            return Vector((a, -YH + d, z))
        if self.side == "north":
            return Vector((a, YH - d, z))
        return Vector((X_END + d, a, z))


def course_z(c):
    return Z_SLEEPER + c * COURSE_H, Z_SLEEPER + (c + 1) * COURSE_H


def lean(z):
    """How far the outer face has leaned in at height z within its course."""
    c = min(COURSES - 1, max(0, int((z - Z_SLEEPER) / COURSE_H)))
    z0, _z1 = course_z(c)
    return TILT * (z - z0) / COURSE_H


# ----- the parts ------------------------------------------------------------------------------------


class Kit:
    """The nodes of one kind of bay, each a Builder, with their origins (node position in the file)."""

    def __init__(self, kind):
        self.kind = kind
        self.end = kind == "end"
        self.nodes = {}
        self.origins = {}
        self.rng = rng_for("ark_bay_" + kind)

    def node(self, name, origin=(0.0, 0.0, 0.0)):
        if name not in self.nodes:
            self.nodes[name] = Builder()
            self.origins[name] = Vector(origin)
        return self.nodes[name]


def x_lo(kit):
    return X_END if kit.end else -BAY / 2


def block(b, lo, hi, grain_axis, rng, seed):
    """One block the hull rests on: a single squat hewn timber, its bottom on the ground (not drawn)."""
    col = wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.55), seed)
    abox(b, lo, hi, grain_axis, col, skip=[(0, 0, -1)])


def hull_blocks(kit, b):
    """The blocks under the hull's edge: two under each long side of a bay, under the uprights U[1] and
    U[4] (so 5.56 m apart all along, the mirrored bays too); in the end bay a block under each corner
    timber and two under the end wall. Each is one timber, grain along the wall; nothing is laid
    across them and nothing stands on their middle."""
    rng = rng_for(kit.kind + "_blocks")
    for sgn in (-1, 1):
        y0, y1 = sorted((sgn * (YH + BLOCK_OUT), sgn * (YH - BLOCK_IN)))
        for i in (1, 4):
            x = U[i] + rng.uniform(-0.08, 0.08)
            half = BLOCK_L / 2 + rng.uniform(-0.06, 0.06)
            block(b, (x - half, y0, 0.0), (x + half, y1, Z_SLEEPER), 0, rng, 200 + i + 10 * sgn)
        if kit.end:
            # under the corner timber: square, standing out on both faces as the timber does
            ya, yb = sorted((sgn * (YH + CORNER_OUT + 0.08), sgn * (YH - BLOCK_IN - 0.1)))
            block(b, (X_END - CORNER_OUT - 0.08, ya, 0.0), (X_END + BLOCK_IN + 0.25, yb, Z_SLEEPER), 0, rng, 230 + sgn)
            y = sgn * YH / 2 + rng.uniform(-0.08, 0.08)
            half = BLOCK_L / 2
            block(b, (X_END - BLOCK_OUT, y - half, 0.0), (X_END + BLOCK_IN, y + half, Z_SLEEPER), 1, rng, 240 + sgn)


def corner_box(sgn):
    """The corner timber's footprint at the -X end, side sgn: (x0, x1, y0, y1). It covers the end
    grain of the side wall's planks and the ends of the end wall's courses."""
    y0, y1 = sorted((sgn * Y_IN, sgn * (YH + CORNER_OUT)))
    return X_END - CORNER_OUT, X_IN, y0, y1


def corner_timbers(kit, suffix=""):
    """The heavy corner timbers of the end bay, rising with the planking: each frame step carries them
    to the top of its own courses, the last to the wall's top (never above it: the light gap's corner
    post stands on it, narrower, and the roof's lip reaches out over both). One tone from foot to
    top and no face between the steps, so no line runs across the timber."""
    if not kit.end:
        return
    rng = rng_for(kit.kind + "_corners")
    tones = {sgn: col_mix(fresh_wood(rng), linear("wood"), 0.35) for sgn in (-1, 1)}
    for name, c0, c1 in FRAME_STEPS:
        b = kit.node(name + suffix)
        za = Z_SLEEPER if c0 == 0 else course_z(c0)[0]
        zb = HW if c1 == COURSES else course_z(c1 - 1)[1]
        for sgn in (-1, 1):
            x0, x1, y0, y1 = corner_box(sgn)
            # its top is drawn at every step (inside the timber once the next step stands on it)
            abox(b, (x0, y0, za), (x1, y1, zb), 2, wood_col(tones[sgn], 300 + sgn), skip=[(0, 0, -1)])


def corner_coat(kit, suffix=""):
    """The outside coat on the corner timbers, with the outside coat's three steps."""
    if not kit.end:
        return
    for name, c0, c1 in TAR_OUT_STEPS:
        b = kit.node(name + suffix)
        za = Z_SLEEPER if c0 == 0 else course_z(c0)[0]
        zb = HW if c1 == COURSES else course_z(c1 - 1)[1]
        for sgn in (-1, 1):
            x0, x1, y0, y1 = corner_box(sgn)
            xo = x0 - TAR
            yo = sgn * (YH + CORNER_OUT + TAR)
            yi = sgn * (Y_IN - TAR)
            # one coat from foot to top (no band at the steps' joins, which would run across the timber)
            col = tar_coat_col(0.45, Z_SLEEPER, HW, 13.0 + sgn)
            # outer end face, outer side face, the face toward the bay (proud of the side wall),
            # the face toward the middle of the end wall (proud of the end wall)
            poly(b, [(xo, yi, za), (xo, yo, za), (xo, yo, zb), (xo, yi, zb)], "tar_coat", col, (-1, 0, 0), (0, 0, 1))
            poly(b, [(xo, yo, za), (x1 + TAR, yo, za), (x1 + TAR, yo, zb), (xo, yo, zb)], "tar_coat", col, (0, sgn, 0), (0, 0, 1))
            poly(b, [(x1 + TAR, sgn * YH, za), (x1 + TAR, yo, za), (x1 + TAR, yo, zb), (x1 + TAR, sgn * YH, zb)], "tar_coat", col, (1, 0, 0), (0, 0, 1))
            poly(b, [(xo, yi, za), (X_END, yi, za), (X_END, yi, zb), (xo, yi, zb)], "tar_coat", col, (0, -sgn, 0), (0, 0, 1))
            # the top, at every step (inside the coat once the next step stands on it)
            poly(b, [(xo, yi, zb), (x1 + TAR, yi, zb), (x1 + TAR, yo, zb), (xo, yo, zb)], "tar_coat", col, (0, 0, 1), (1, 0, 0))


def frame_bottom(kit):
    """frame_1: the blocks under the hull's edge, sleepers on the ground (along the ark) and the bottom
    of the hull, timbers laid across the width in courses with staggered joints over the sleepers."""
    b = kit.node("frame_1")
    hull_blocks(kit, b)
    rng = rng_for(kit.kind + "_bottom")
    ys = [-Y_IN + 0.5 + k * (2 * Y_IN - 1.0) / 6 for k in range(7)]
    x0 = X_END - 0.25 if kit.end else -BAY / 2
    for k, y in enumerate(ys):
        col = wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.35), k)
        # their ends at the bay borders too: a step goes on bay by bay, and the next bay may lack it
        abox(b, (x0, y - 0.175, 0.0), (BAY / 2, y + 0.175, Z_SLEEPER), 0, col, skip=[(0, 0, -1)])
    # bottom: courses across the width, BAY/20 wide; joints on the inner sleepers
    n = 20
    pattern = joint_pattern(rng, n, 5, cyclic=False, min_gap=2, max_gap=4, lo_gap=1)
    for c in range(n):
        xa = -BAY / 2 + c * BAY / n
        xb = xa + BAY / n
        if kit.end and c == 0:
            xa = X_IN
        joints = [ys[j + 1] for j in pattern[c]]
        for a0, a1, cut0, cut1 in course_pieces(joints, -Y_IN, Y_IN, True, cyclic=False):
            a0, a1 = shrink(a0, a1, cut0 and a0 > -Y_IN + 0.01, cut1 and a1 < Y_IN - 0.01, 0.02)
            col = wood_col(fresh_wood(rng), c * 7 + a0)
            poly(b, [(xa, a0, Z_BOTTOM), (xb, a0, Z_BOTTOM), (xb, a1, Z_BOTTOM), (xa, a1, Z_BOTTOM)], MAT, col, (0, 0, 1), (0, 1, 0))
            if a0 <= -Y_IN + 0.01:
                poly(b, [(xa, a0, Z_SLEEPER), (xb, a0, Z_SLEEPER), (xb, a0, Z_BOTTOM), (xa, a0, Z_BOTTOM)], END, WOOD_END, (0, -1, 0))
            if a1 >= Y_IN - 0.01:
                poly(b, [(xa, a1, Z_SLEEPER), (xb, a1, Z_SLEEPER), (xb, a1, Z_BOTTOM), (xa, a1, Z_BOTTOM)], END, WOOD_END, (0, 1, 0))
            if kit.end and c == 0:
                poly(b, [(xa, a0, Z_SLEEPER), (xa, a1, Z_SLEEPER), (xa, a1, Z_BOTTOM), (xa, a0, Z_BOTTOM)], MAT, col, (-1, 0, 0), (0, 1, 0))
            elif c == 0 or c == n - 1:
                # the end grain at a bay border, for while the next bay lacks the bottom
                xe = xa if c == 0 else xb
                poly(b, [(xe, a0, Z_SLEEPER), (xe, a1, Z_SLEEPER), (xe, a1, Z_BOTTOM), (xe, a0, Z_BOTTOM)], END, WOOD_END, (-1 if c == 0 else 1, 0, 0))


# ----- the entrance's opening ----------------------------------------------------------------------
#
# The entrance is set before the frame starts (decision 91), so the wall that has it goes up with its
# opening left out from the first course of planking. The opening is 4 m wide (about nine cubits),
# centred on the bay's middle (side) or on the end wall (end), and runs from the top of the lowest
# course to the foot of course 8. Two door posts stand at its sides from the bottom to the wall plate,
# in place of the two uprights that would stand in the doorway; a head beam lies across the top of the
# opening with its ends on the door posts. The courses of planking stop at the door posts. The door's
# own nodes (door_side, door_end) fit into this opening. An entrance on top leaves the walls whole and
# its opening in the roof instead (roof_2_door, roof_3_door, roof_tar_door).
OPEN_HALF = 2.0  # half the opening's width
DOOR_POST = OPEN_HALF + POST_X / 2  # where the door posts stand
OPEN_COURSES = (1, 8)  # courses left out over the opening
Z_OPEN0 = Z_SLEEPER + OPEN_COURSES[0] * COURSE_H  # the opening's foot (0.72)
Z_OPEN1 = Z_SLEEPER + OPEN_COURSES[1] * COURSE_H  # its head (3.66)
HATCH_Y = 1.6  # half the roof hatch's depth across the ridge (its x extent is OPEN_HALF)
DOOR = "_door"  # suffix of the nodes that differ in the entrance's bay
SEAM = "_seam"  # suffix of the wall nodes of the bay at the seam, without a side entrance (wall_pattern)


def wall_posts(side, op):
    """The posts of a wall along it: the uprights, with the door posts in place of the two that would
    stand in the opening when `op` (the side with the entrance, or None) is this wall."""
    posts = list(U) if side != "west" else list(END_POSTS)
    if op == side:
        posts = [p for p in posts if abs(p) > DOOR_POST + 0.2] + [-DOOR_POST, DOOR_POST]
        posts.sort()
    return posts


def open_course(op, side, c):
    return op == side and OPEN_COURSES[0] <= c < OPEN_COURSES[1]


def clip_opening(pieces, on):
    """Split course pieces (a0, a1, cut0, cut1) round the opening: (a0, a1, cut0, cut1, open0, open1),
    open = the piece ends at the opening (at a door post) rather than at a joint."""
    if not on:
        return [(a0, a1, c0, c1, False, False) for a0, a1, c0, c1 in pieces]
    out = []
    for a0, a1, c0, c1 in pieces:
        if a1 <= -OPEN_HALF or a0 >= OPEN_HALF:
            out.append((a0, a1, c0, c1, False, False))
            continue
        if a0 < -OPEN_HALF:
            out.append((a0, -OPEN_HALF, c0, True, False, True))
        if a1 > OPEN_HALF:
            out.append((OPEN_HALF, a1, True, c1, True, False))
    return out


def rect_minus(r, hole):
    """Rectangle r = (a0, a1, z0, z1) without the rectangle `hole`, as up to four rectangles."""
    a0, a1, z0, z1 = r
    if hole is None:
        return [r]
    h0, h1, hz0, hz1 = hole
    if h1 <= a0 or h0 >= a1 or hz1 <= z0 or hz0 >= z1:
        return [r]
    out = []
    if hz0 > z0:
        out.append((a0, a1, z0, hz0))
    if hz1 < z1:
        out.append((a0, a1, hz1, z1))
    zm0, zm1 = max(z0, hz0), min(z1, hz1)
    if h0 > a0:
        out.append((a0, h0, zm0, zm1))
    if h1 < a1:
        out.append((h1, a1, zm0, zm1))
    return [q for q in out if q[1] - q[0] > 1e-4 and q[3] - q[2] > 1e-4]


def frame_uprights(kit, op=None, suffix=""):
    """The uprights of both side walls at the beam positions (and, in the end bay, of the end wall,
    with corner posts) rise with the planking: each frame step carries them up to the top of its own
    courses, and the deep wall plate comes with the last step. So a wall never stands as an open grid of
    posts: from the side at eye level the far wall's edges would show through it as lines across the
    posts. With an opening (`op`), its wall has the door posts and the head beam (see above)."""
    rng = rng_for(kit.kind + "_uprights")
    z_top = HW - PLATE_H
    tones = {}
    for name, c0, c1 in FRAME_STEPS:
        b = kit.node(name + suffix)
        za = Z_BOTTOM if c0 == 0 else course_z(c0)[0]
        zb = z_top if c1 == COURSES else course_z(c1 - 1)[1]
        for side, sgn in (("south", -1), ("north", 1)):
            for i, x in enumerate(wall_posts(side, op)):
                y0, y1 = sorted((sgn * Y_IN, sgn * Y_POST))
                col = wood_col(tones.setdefault((sgn, i), fresh_wood(rng)), i + 10 * sgn)
                # the top is drawn where the post stops at its step's courses (under the plate it is hidden)
                abox(b, (x - POST_X / 2, y0, za), (x + POST_X / 2, y1, zb), 2, col, skip=[(0, sgn, 0), (0, 0, -1)] + ([(0, 0, 1)] if c1 == COURSES else []))
            if op == side and c0 <= OPEN_COURSES[1] < c1:
                y0, y1 = sorted((sgn * Y_IN, sgn * Y_POST))
                col = wood_col(fresh_wood(rng), 31)
                abox(b, (-OPEN_HALF, y0, Z_OPEN1), (OPEN_HALF, y1, Z_OPEN1 + COURSE_H), 0, col, skip=[(0, sgn, 0), (1, 0, 0), (-1, 0, 0)])
        if kit.end:
            for j, y in enumerate(wall_posts("west", op)):
                col = wood_col(tones.setdefault(("end", j), fresh_wood(rng)), 40 + j)
                abox(b, (X_IN, y - POST_Y / 2, za), (X_IN + POST_Y, y + POST_Y / 2, zb), 2, col, skip=[(-1, 0, 0), (0, 0, -1)] + ([(0, 0, 1)] if c1 == COURSES else []))
            if op == "west" and c0 <= OPEN_COURSES[1] < c1:
                col = wood_col(fresh_wood(rng), 32)
                abox(b, (X_IN, -OPEN_HALF, Z_OPEN1), (X_IN + POST_Y, OPEN_HALF, Z_OPEN1 + COURSE_H), 1, col, skip=[(-1, 0, 0), (0, 1, 0), (0, -1, 0)], ends=False)
    b = kit.node("frame_4" + suffix)
    for sgn in (-1, 1):
        y0, y1 = sorted((sgn * Y_IN, sgn * Y_POST))
        xa = X_IN if kit.end else -BAY / 2
        # the plate runs on into the next bay: its tone from its wall (see border_fold)
        col = border_fold(wood_col(fresh_wood(border_rng("plate", "south" if sgn < 0 else "north", 0)), 3 + sgn), not kit.end, True)
        abox(b, (xa, y0, z_top), (BAY / 2, y1, HW), 0, col, skip=[(0, sgn, 0), (0, 0, -1)])
    if kit.end:
        col = wood_col(fresh_wood(rng), 77)
        abox(b, (X_IN, -Y_POST, z_top), (X_IN + POST_Y, Y_POST, HW), 1, col, skip=[(-1, 0, 0)], ends=False)


def wall_plank(b, wall, a0, a1, z0, z1, cut0, cut1, top, col):
    P = wall.P
    o, al = wall.out, wall.along
    poly(b, [P(a0, z0, 0), P(a1, z0, 0), P(a1, z1, TILT), P(a0, z1, TILT)], MAT, col, o, al)
    # the underside of the course where it stands proud of the one below (shade under each course)
    poly(b, [P(a0, z0, 0), P(a1, z0, 0), P(a1, z0, TILT), P(a0, z0, TILT)], MAT, col, (0, 0, -1), al)
    if cut0:
        poly(b, [P(a0, z0, 0), P(a0, z1, TILT), P(a0, z1, PLANK_T), P(a0, z0, PLANK_T)], END, WOOD_END, -al)
    if cut1:
        poly(b, [P(a1, z0, 0), P(a1, z1, TILT), P(a1, z1, PLANK_T), P(a1, z0, PLANK_T)], END, WOOD_END, al)
    if top:
        poly(b, [P(a0, z1, TILT), P(a1, z1, TILT), P(a1, z1, PLANK_T), P(a0, z1, PLANK_T)], MAT, col, (0, 0, 1), al)


# How far a joint of a wall stays from the joints of the courses below it, metres: the course right
# below, two, three and four courses down. Joints stand on a grid of 0.93 m (the uprights and the
# midpoints between them); one and two courses down they keep two steps of it clear (1.85 m, about a
# quarter of a plank of some 7.5 m), three and four courses down one step, so no joint ever stands over
# another within four courses and no column of joints runs up the wall. (A third of a plank against all
# of courses 2 to 4 below cannot be had: each joint would shut out two thirds of a plank, and three
# courses' joints would shut out the whole wall. Wider steps one course down leave almost every course
# with a single joint, planks a whole bay long.)
JOINT_SEP = (1.8, 1.8, 0.9, 0.9)
PIECE_SHORT = 1.2  # the shortest piece beside the entrance's opening
EDGE_SEP = (1.6, 1.2, 0.9, 0.9)  # how far a joint stays from the opening's edges in the courses round it
PIECE_MIN = 2.7  # the shortest wall plank (away from the entrance's opening)
SEAM_PIECE_MAX = 13.0  # the longest plank across the seam's borders (elsewhere one bay; see wall_pattern)
SEAM_OP = "seam"  # `op` of the seam variant: the walls of the bay at the seam, with no opening


def stagger(rng, n, slots, lo, hi, piece_min, piece_max, sizes, fixed, west=None, east=None):
    """Joint positions (metres) for n courses of a side wall's bay, from `slots`: each course takes
    `sizes[k]` joints, its pieces between piece_min and piece_max long, and every joint keeps JOINT_SEP
    from the joints of the four courses below and above it, in this bay and in its neighbours. Fixed
    joints (`fixed[c]`) are the edges of the entrance's opening: they count as joints but are not
    returned, and the span between them is the opening, no piece.

    `west` and `east` say what stands beyond each bay border, as lists of the neighbours the ark can
    have there (any of them may be the one): "self" (this same bay, as it is), or a pattern (another
    kit's joints per course) with a flag for mirrored. None: the wall ends there (the ark's end, or
    a corner of the end wall), where the end piece starts or stops. A piece that runs over a border is
    checked as the whole plank it makes with every such neighbour, and joints keep clear of theirs.
    Depth-first with a seeded order, so the same seed gives the same wall."""
    import itertools

    period = hi - lo

    def beyond(side, js, c):
        """The neighbours' joints on one side of the bay, in this bay's coordinates: one list each."""
        out = []
        for nb in (west if side < 0 else east) or ():
            q = list(js) if nb == "self" else list(nb[0][c])
            mirrored = nb != "self" and nb[1]
            # a neighbour as it is shifts by a period; mirrored, it is turned round its middle first
            out.append(sorted(side * period + (-x if mirrored else x) for x in q))
        return out

    def pieces_ok(js, c):
        cuts = sorted(list(js) + list(fixed[c]))
        if not cuts:
            return False
        segs = list(zip(cuts, cuts[1:]))
        if west is None:
            segs.append((lo, cuts[0]))
        if east is None:
            segs.append((cuts[-1], hi))
        for q in beyond(-1, js, c):
            if q:
                segs.append((q[-1], cuts[0]))
        for q in beyond(1, js, c):
            if q:
                segs.append((cuts[-1], q[0]))
        for a, b in segs:
            ln = b - a
            at_edge = any(abs(a - f) < 1e-6 or abs(b - f) < 1e-6 for f in fixed[c])
            if fixed[c] and abs(a - min(fixed[c])) < 1e-6 and abs(b - max(fixed[c])) < 1e-6:
                continue  # the opening
            if ln < (PIECE_SHORT if at_edge else piece_min) - 1e-6 or ln > piece_max + 1e-6:
                return False
        return True

    cands = {c: [] for c in range(n)}
    for c in range(n):
        # beside the opening a course may run from its edge to the next bay without a joint
        for k in tuple(sizes) + ((0,) if fixed[c] else ()):
            for js in itertools.combinations(slots, k):
                if all(abs(j - f) > PIECE_SHORT - 1e-6 for j in js for f in fixed[c]) and not any(min(fixed[c]) < j < max(fixed[c]) for j in js if fixed[c]):
                    if pieces_ok(js, c):
                        cands[c].append(js)
    out = []

    def near(cc):
        """The joints of course cc to keep clear of: this bay's (once set) and its neighbours'."""
        own = list(out[cc]) if cc < len(out) else []
        res = list(own)
        for side in (-1, 1):
            for nb in (west if side < 0 else east) or ():
                if nb == "self":
                    if cc < len(out):
                        res += [side * period + x for x in own]
                else:
                    res += [side * period + (-x if nb[1] else x) for x in nb[0][cc]]
        return res

    def ok(js, c):
        for k, sep in enumerate(JOINT_SEP):
            for cc in (c - 1 - k, c + 1 + k):
                if cc < 0 or cc >= n:
                    continue
                q = near(cc)
                if any(abs(j - x) < sep - 1e-6 for j in js for x in q):
                    return False
                if any(abs(j - x) < EDGE_SEP[k] - 1e-6 for j in js for x in fixed[cc]):
                    return False
        return True

    budget = [200000]

    def dfs(c):
        if c == n:
            return True
        budget[0] -= 1
        if budget[0] < 0:
            return False
        order = cands[c][:]
        rng.shuffle(order)
        order.sort(key=lambda js: sizes.index(len(js)) if len(js) in sizes else len(sizes))
        for js in order:
            if ok(js, c):
                out.append(js)
                if dfs(c + 1):
                    return True
                out.pop()
        return False

    if not dfs(0):
        raise RuntimeError("no staggered joint pattern found")
    return [sorted(js) for js in out]


_PATTERNS = {}
SIDE_SLOTS = [-BAY / 2 + k * BAY / 12 for k in range(1, 12)]


def wall_pattern(wall, op=None, end=False):
    """The joints of a wall, course by course, as positions along it (metres). Joints sit over an
    upright or midway between two, where a short butt block inside joins the two ends (the inside face
    of a course is drawn as one piece, so neither shows).

    How the bays stand (art/ark.ts `mirrored`): the west end bay as it is, the middle bays up to the
    entrance's bay as they are, every bay east of it mirrored, the east end bay too. So two bays of a
    kind always meet the same way round: a middle bay's side wall repeats bay after bay, and the end
    bay's side walls meet a middle bay as it is. The one border where a bay as it is meets a mirrored
    one is on the east side of the entrance's bay (the seam): that bay's side walls have joints of
    their own, between a middle bay as it is on the west and a mirrored one on the east; the walls
    with the side entrance's opening (op = the side) keep them off its edges too, and without a side
    entrance the seam variant (op = SEAM_OP) has them on both walls. The end wall spans the width."""
    door = op == wall.side
    seam = op is not None and not end and wall.side != "west"
    key = (wall.side, door, seam, end and wall.side != "west")
    if key in _PATTERNS:
        return _PATTERNS[key]
    fixed = [(-OPEN_HALF, OPEN_HALF) if door and OPEN_COURSES[0] <= c < OPEN_COURSES[1] else () for c in range(COURSES)]
    if wall.side == "west":
        posts = END_POSTS
        slots = sorted(set(posts[1:-1]) | {(a + b) / 2 for a, b in zip(posts, posts[1:])})
        # the end wall runs from corner to corner: no neighbour on either side
        pat = stagger(rng_for("end_wall_joints" + ("_door" if door else "")), COURSES, slots, -Y_IN, Y_IN, 3.4, 12.0, (2, 3, 1), fixed)
    elif end:
        mid = wall_pattern(wall, None)
        pat = stagger(rng_for("end_side_joints_" + wall.side), COURSES, SIDE_SLOTS, X_END, BAY / 2, PIECE_MIN, BAY + 0.01, (2, 1), fixed, west=None, east=[(mid, False)])
    elif not seam:
        pat = stagger(rng_for("side_joints_" + wall.side), COURSES, SIDE_SLOTS, -BAY / 2, BAY / 2, PIECE_MIN, BAY + 0.01, (2, 1), fixed, west=["self"], east=["self"])
    else:
        # at the seam the planks may run a little longer (up to 13 m, about 29 cubits) to reach a
        # joint of either neighbour
        mid = wall_pattern(wall, None)
        name = "seam_joints_" + wall.side + ("_door" if door else "")
        pat = stagger(rng_for(name), COURSES, SIDE_SLOTS, -BAY / 2, BAY / 2, PIECE_MIN, SEAM_PIECE_MAX, (2, 1), fixed, west=[(mid, False)], east=[(mid, True)])
    _PATTERNS[key] = pat
    return pat


def planking(kit, op=None, suffix=""):
    """The planks of the walls in courses from the bottom up, joints staggered over the uprights. With
    an opening, the courses over it stop at the door posts (their ends there flush with the posts' faces)."""
    rng = rng_for(kit.kind + "_planks")
    walls = [Wall("south"), Wall("north")] + ([Wall("west")] if kit.end else [])
    for wall in walls:
        pattern = wall_pattern(wall, op, kit.end)
        P = wall.P
        for name, c0, c1 in FRAME_STEPS:
            b = kit.node(name + suffix)
            for c in range(c0, c1):
                z0, z1 = course_z(c)
                joints = list(pattern[c])
                if wall.side == "west":
                    pieces = course_pieces(joints, -Y_IN, Y_IN, False, cyclic=False)
                    pieces = [(a0, a1, cut0 and a0 > -Y_IN + 0.01, cut1 and a1 < Y_IN - 0.01) for a0, a1, cut0, cut1 in pieces]
                else:
                    pieces = course_pieces(joints, -BAY / 2, BAY / 2, kit.end)
                for a0, a1, cut0, cut1, o0, o1 in clip_opening(pieces, open_course(op, wall.side, c)):
                    s0, s1 = shrink(a0, a1, cut0 and not o0, cut1 and not o1)
                    if kit.end and wall.side != "west" and a0 <= -BAY / 2 + 1e-6:
                        s0 = X_END  # the true end at the corner shows its end grain
                    west = wall.side != "west" and not kit.end and a0 <= -BAY / 2 + 1e-6
                    east = wall.side != "west" and a1 >= BAY / 2 - 1e-6
                    if west or east:
                        col = border_fold(wood_col(fresh_wood(border_rng("plank", wall.side, c)), c * 3.1), west, east)
                    else:
                        col = wood_col(fresh_wood(rng), c * 3.1 + a0)
                    # a piece that runs on into the next bay shows its end there too, for while that
                    # bay lacks the step (inside the plank once it has it)
                    wall_plank(b, wall, s0, s1, z0, z1, cut0 or west, cut1 or east, c == c1 - 1, col)
                if op == wall.side and c == OPEN_COURSES[0] - 1:
                    # the top of the course under the opening: its sill
                    col = wood_col(fresh_wood(rng), 7)
                    poly(b, [P(-OPEN_HALF, z1, TILT), P(OPEN_HALF, z1, TILT), P(OPEN_HALF, z1, PLANK_T), P(-OPEN_HALF, z1, PLANK_T)], MAT, col, (0, 0, 1), wall.along)
                if op == wall.side and c == OPEN_COURSES[1]:
                    # the underside of the course over the opening
                    col = wood_col(fresh_wood(rng), 8)
                    poly(b, [P(-OPEN_HALF, z0, 0), P(OPEN_HALF, z0, 0), P(OPEN_HALF, z0, PLANK_T), P(-OPEN_HALF, z0, PLANK_T)], MAT, col, (0, 0, -1), wall.along)
                # the inner face of the course, one piece per bay (the opening left out)
                lo = -Y_IN if wall.side == "west" else (X_IN if kit.end else -BAY / 2)
                hi = Y_IN if wall.side == "west" else BAY / 2
                # (a side wall's inner face runs on into the next bay: its tone from wall and course)
                inner_rng = rng if wall.side == "west" else border_rng("inner", wall.side, c)
                col = col_scale(wood_col(fresh_wood(inner_rng), c)(Vector((0, 0, 5))), 0.92)
                spans = [(lo, -OPEN_HALF), (OPEN_HALF, hi)] if open_course(op, wall.side, c) else [(lo, hi)]
                for a, b_ in spans:
                    poly(b, [P(a, z0, PLANK_T), P(b_, z0, PLANK_T), P(b_, z1, PLANK_T), P(a, z1, PLANK_T)], MAT, col, -wall.out, wall.along)
            # the back of the inner faces, one sheet per step: what is seen through the hair of a gap at
            # a joint from outside (a butt block's face; else the camera would look through the wall)
            za, zb = course_z(c0)[0], course_z(c1 - 1)[1]
            lo = -Y_IN if wall.side == "west" else (X_IN if kit.end else -BAY / 2)
            hi = Y_IN if wall.side == "west" else BAY / 2
            hole = (-OPEN_HALF, OPEN_HALF, Z_OPEN0, Z_OPEN1) if op == wall.side else None
            # (its tone from the wall and the step only, so that it is the same on both sides of a border)
            back = col_scale(wood_col(fresh_wood(border_rng("back", wall.side, c0)), 5 + c0)(Vector((0, 0, 5))), 0.7)
            for a0, a1, q0, q1 in rect_minus((lo, hi, za, zb), hole):
                poly(b, [P(a0, q0, PLANK_T), P(a1, q0, PLANK_T), P(a1, q1, PLANK_T), P(a0, q1, PLANK_T)], MAT, back, wall.out, wall.along)


def tar_outside(kit, op=None, suffix=""):
    """tar_out_1..3: the coat of tar over the outside, course by course from the bottom up, as thin
    shells standing off the planks, one piece to a plank (split at the plank's joints, so that the
    staggered joints show as a change of tone). Each course leans in more than its planks, which
    deepens the step under every course; see tar_coat_col for the shading painted in. With an opening,
    the coat stops at its edges and turns in onto the planks' ends."""
    rng = rng_for(kit.kind + "_tar_out")
    walls = [Wall("south"), Wall("north")] + ([Wall("west")] if kit.end else [])
    for wall in walls:
        P = wall.P
        if wall.side == "west":
            lo, hi = -YH - TAR, YH + TAR
        else:
            lo = X_END - TAR if kit.end else -BAY / 2
            hi = BAY / 2
        pattern = wall_pattern(wall, op, kit.end)
        seed = {"south": 3.0, "north": 5.0, "west": 9.0}[wall.side]
        for name, c0, c1 in TAR_OUT_STEPS:
            b = kit.node(name + suffix)
            for c in range(c0, c1):
                z0, z1 = course_z(c)
                if c == 0:
                    z0 -= 0.06
                cuts = [lo] + sorted(pattern[c]) + [hi]
                pieces = [(a0, a1, False, False) for a0, a1 in zip(cuts, cuts[1:])]
                for a0, a1, _c0, _c1, o0, o1 in clip_opening(pieces, open_course(op, wall.side, c)):
                    west = wall.side != "west" and not kit.end and a0 <= -BAY / 2 + 1e-6
                    east = wall.side != "west" and a1 >= BAY / 2 - 1e-6
                    if west or east:
                        col = border_fold(tar_coat_col(border_rng("coat", wall.side, c).random(), z0, z1, seed), west, east)
                    else:
                        col = tar_coat_col(rng.random(), z0, z1, seed)
                    poly(b, [P(a0, z0, -TAR), P(a1, z0, -TAR), P(a1, z1, TILT_TAR - TAR), P(a0, z1, TILT_TAR - TAR)], "tar_coat", col, wall.out, wall.along)
                    # (the step's underside faces straight down and is never seen: every ray of the
                    # camera goes down; the plank's own underside behind it casts the step's shadow)
                    # the coat's edge at the opening (at a bay's border it is cut like anywhere the coat
                    # front stands: the renderer trims the coat course by course, and the plank shows
                    # under its edge)
                    for a, o, flag in ((a0, -wall.along, o0), (a1, wall.along, o1)):
                        if flag:
                            poly(b, [P(a, z0, -TAR), P(a, z1, TILT_TAR - TAR), P(a, z1, TILT), P(a, z0, 0)], "tar_coat", col, o)
                if op == wall.side and c == OPEN_COURSES[0] - 1:
                    col = tar_coat_col(0.5, z0, z1, seed)
                    poly(b, [P(-OPEN_HALF, z1, TILT_TAR - TAR), P(OPEN_HALF, z1, TILT_TAR - TAR), P(OPEN_HALF, z1, TILT), P(-OPEN_HALF, z1, TILT)], "tar_coat", col, (0, 0, 1), wall.along)
            # the top edge of the coat where the step ends
            z = course_z(c1 - 1)[1]
            col = tar_coat_col(0.5, z - 1, z, seed)
            if wall.side != "west":
                col = border_fold(col, not kit.end, True)
            poly(b, [P(lo, z, TILT_TAR - TAR), P(hi, z, TILT_TAR - TAR), P(hi, z, TILT), P(lo, z, TILT)], "tar_coat", col, (0, 0, 1), wall.along)


def tar_inside(kit, op=None, suffix=""):
    """tar_in_1..2: the coat on the inside, on the planking and on the uprights, lower half then upper;
    with an opening, round it."""
    hole = (-OPEN_HALF, OPEN_HALF, Z_OPEN0, Z_OPEN1)
    for name, c0, c1 in TAR_IN_STEPS:
        b = kit.node(name + suffix)
        za, zb = course_z(c0)[0], course_z(c1 - 1)[1]
        if c0 == 0:
            za = Z_BOTTOM
        col = tar_col(7.0, ground=False)
        zs = [za + (zb - za) * k / 3 for k in range(4)]
        for side, sgn in (("south", -1), ("north", 1)):
            y = sgn * (Y_IN - TAR_IN)
            xs = [X_IN if kit.end else -BAY / 2, -3.3, 0.6, 3.9, BAY / 2]
            for z0, z1 in zip(zs, zs[1:]):
                for x0, x1 in zip(xs, xs[1:]):
                    for a0, a1, q0, q1 in rect_minus((x0, x1, z0, z1), hole if op == side else None):
                        poly(b, [(a0, y, q0), (a1, y, q0), (a1, y, q1), (a0, y, q1)], "tar_coat", col, (0, -sgn, 0), (1, 0, 0))
            # the uprights' three inner faces
            for x in wall_posts(side, op):
                zt = min(zb, HW - PLATE_H)
                yi = sgn * (Y_POST - TAR_IN)
                yw = sgn * (Y_IN - TAR_IN)
                xa, xb_ = x - POST_X / 2 - TAR_IN, x + POST_X / 2 + TAR_IN
                poly(b, [(xa, yi, za), (xb_, yi, za), (xb_, yi, zt), (xa, yi, zt)], "tar_coat", col, (0, -sgn, 0))
                poly(b, [(xa, yw, za), (xa, yi, za), (xa, yi, zt), (xa, yw, zt)], "tar_coat", col, (-1, 0, 0))
                poly(b, [(xb_, yw, za), (xb_, yi, za), (xb_, yi, zt), (xb_, yw, zt)], "tar_coat", col, (1, 0, 0))
        if kit.end:
            x = X_IN + TAR_IN
            ys = [-Y_IN, -3.7, 2.9, Y_IN]
            for z0, z1 in zip(zs, zs[1:]):
                for y0, y1 in zip(ys, ys[1:]):
                    for a0, a1, q0, q1 in rect_minus((y0, y1, z0, z1), hole if op == "west" else None):
                        poly(b, [(x, a0, q0), (x, a1, q0), (x, a1, q1), (x, a0, q1)], "tar_coat", col, (1, 0, 0), (0, 1, 0))


# ----- decks ---------------------------------------------------------------------------------------


# A floor (and the roof's covering) is laid in two steps over the beams: step 1 covers the bay from
# beam U[0] to beam U[3], step 2 from U[3] on to the next bay's U[0]. Each laid part is planked tight
# (no gaps), and its open edge is one straight line on the middle of a beam; inside a part the joints
# sit on the beams between, staggered from course to course and never across a course.
REGION_1 = (0, 3)
JOINT_CYCLE = ((1,), (2,), ())  # course c of step 1 has its joint at U[1], U[2], or none (a long plank)


def region_joints(c, step, phase, beams=U):
    """Joint positions of course c in the laid part `step` (1 or 2), staggered by course."""
    k = (c + phase) % 3
    if step == 1:
        return [beams[i] for i in JOINT_CYCLE[k]]
    return [beams[i + 3] for i in JOINT_CYCLE[(k + 1) % 3]]


def laid_pieces(kit, c, phase, lo=X_IN, beams=U):
    """(x0, x1, step) of the pieces of course c in this bay, split at the bay border without a joint.
    `beams`: the six beams (or rafters) of the bay the pieces rest on."""
    out = []
    a, b_ = beams[REGION_1[0]], beams[REGION_1[1]]
    stops = [a] + region_joints(c, 1, phase, beams) + [b_]
    out += [(x0, x1, 1) for x0, x1 in zip(stops, stops[1:])]
    stops = [b_] + region_joints(c, 2, phase, beams) + [a + BAY]
    for x0, x1 in zip(stops, stops[1:]):
        if x1 <= BAY / 2 + 1e-6:
            out.append((x0, x1, 2))
        elif x0 >= BAY / 2 - 1e-6:
            out.append((x0 - BAY, x1 - BAY, 2))
        else:
            out.append((x0, BAY / 2, 2))
            out.append((-BAY / 2, x1 - BAY, 2))
    if kit.end:
        out = [(max(x0, lo), x1, st) for x0, x1, st in out if x1 > lo + 0.05]
    return out


def deck_planks(kit, b1, b2, z_top, rng, seed, hole=None):
    """Floor planks along the ark in courses across the whole width, laid tight in two parts (see
    REGION_1). `hole` = (x0, x1, y0, y1): an opening left in the floor between two beams."""
    width = 2 * Y_IN
    n = 28
    cw = width / n
    for c in range(n):
        ya, yb = -Y_IN + c * cw, -Y_IN + (c + 1) * cw
        for x0, x1, step in laid_pieces(kit, c, seed):
            b = b1 if step == 1 else b2
            spans = [(x0, x1)]
            if hole and ya < hole[3] - 1e-6 and yb > hole[2] + 1e-6:
                spans = [(a, min(b_, hole[0])) for a, b_ in spans if a < hole[0]] + [(max(a, hole[1]), b_) for a, b_ in spans if b_ > hole[1]]
            for a, b_ in spans:
                if b_ - a < 0.05:
                    continue
                col = wood_col(fresh_wood(rng), seed * 13 + c + a, ground=False)
                poly(b, [(a, ya, z_top), (b_, ya, z_top), (b_, yb, z_top), (a, yb, z_top)], MAT, col, (0, 0, 1), (1, 0, 0))
                if hole and ya < hole[3] - 1e-6 and yb > hole[2] + 1e-6:
                    for xe, o in ((b_, 1), (a, -1)):
                        if abs(xe - (hole[0] if o == 1 else hole[1])) < 1e-6:
                            poly(b, [(xe, ya, z_top - DECK_T), (xe, yb, z_top - DECK_T), (xe, yb, z_top), (xe, ya, z_top)], END, WOOD_END, (o, 0, 0))
    # the open edges of step 1: one end face across the width on each of its two beams (not over the
    # opening, where the planks of step 1 start at its far side)
    for x, o in ((U[REGION_1[0]], -1), (U[REGION_1[1]], 1)):
        spans = [(-Y_IN, Y_IN)]
        if hole and abs(x - hole[0]) < 1e-6:
            spans = [(a, b_) for a, b_ in ((-Y_IN, hole[2]), (hole[3], Y_IN)) if b_ - a > 0.01]
        for ya, yb in spans:
            poly(b1, [(x, ya, z_top - DECK_T), (x, yb, z_top - DECK_T), (x, yb, z_top), (x, ya, z_top)], END, WOOD_END, (o, 0, 0))


def beam_step(i):
    """The laid part (1 or 2) whose step sets beam U[i]: a part sets the beams under it, so no bare
    beam lies across the hull, evenly spaced between its walls (a ladder seen from the ends). Beams
    U[0] .. U[3] carry the first part, and the edge of each part lies on the middle of U[0] or U[3]."""
    return 1 if REGION_1[0] <= i <= REGION_1[1] else 2


def deck_one(kit):
    """deck1_1, deck1_2: the lowest deck. Each step lays the joists of its part, lying on the bottom
    from wall to wall, and the planks over them."""
    rng = rng_for(kit.kind + "_deck1")
    b1, b2 = kit.node("deck1_1"), kit.node("deck1_2")
    deck_planks(kit, b1, b2, Z1, rng, 1)
    for i, x in enumerate(U):
        col = wood_col(fresh_wood(rng), 50 + i, ground=False)
        abox(b1 if beam_step(i) == 1 else b2, (x - BEAM_W / 2, -Y_POST, Z_BOTTOM), (x + BEAM_W / 2, Y_POST, Z1 - DECK_T), 1, col, skip=[(0, 0, -1)], ends=False)


def ramp_side(k):
    """Decks 2 and 4 have their opening on the north side, deck 3 on the south, so that a ramp's foot
    never lands in the opening of the deck below."""
    return 1 if k % 2 == 0 else -1


def ramp_hole(k):
    sgn = ramp_side(k)
    x0, x1 = U[0], U[1]
    y_wall = sgn * Y_POST
    y_far = sgn * (Y_POST - 9.6)
    return (x0, x1, min(y_wall, y_far), max(y_wall, y_far))


def deck_upper(kit, k):
    """deck{k}_1, deck{k}_2 for k = 2..4: deep beams across the width with their ends on the uprights,
    resting also on two posts at the edges of the passage (a deep beam on a row of posts), and the
    floor planks, laid in two parts, each with the beams under it (beam_step). The node's origin is the deck's top; it reaches down a storey.
    In the end bay a ramp comes up through an opening between the first two beams."""
    rng = rng_for(f"{kit.kind}_deck{k}")
    b1, b2 = kit.node(f"deck{k}_1"), kit.node(f"deck{k}_2")
    hole = ramp_hole(k) if kit.end else None
    deck_planks(kit, b1, b2, 0.0, rng, k, hole)
    zb = -DECK_T - BEAM_D
    # each step sets the beams of its part (beam_step), wall to wall, each on its two posts
    for i, x in enumerate(U):
        b = b1 if beam_step(i) == 1 else b2
        col = wood_col(fresh_wood(rng), 60 + i + k, ground=False)
        abox(b, (x - BEAM_W / 2, -Y_POST, zb), (x + BEAM_W / 2, Y_POST, -DECK_T), 1, col, ends=False)
        for sgn in (-1, 1):
            y = sgn * PASSAGE
            col = wood_col(fresh_wood(rng), 70 + i + k + sgn, ground=False)
            abox(b, (x - DECK_POST / 2, y - DECK_POST / 2, -STOREY), (x + DECK_POST / 2, y + DECK_POST / 2, zb), 2, col, skip=[(0, 0, 1), (0, 0, -1)])
    if hole:
        ramp(b1, k, rng)


def ramp(b, k, rng):
    """A ramp of planks laid along its slope, on two stringers, from the deck below up to the far edge
    of the opening (no cleats across it)."""
    x0, x1, y0, y1 = ramp_hole(k)
    sgn = ramp_side(k)
    foot_y = sgn * (Y_POST - 0.2)
    head_y = sgn * (Y_POST - 9.6)
    foot = Vector((0, foot_y, -STOREY))
    head = Vector((0, head_y, 0.0))
    d = (head - foot).normalized()
    nrm = Vector((1, 0, 0)).cross(d)
    if nrm.z < 0:
        nrm = -nrm
    xc = (x0 + x1) / 2
    for sx in (-0.55, 0.55):
        col = wood_col(fresh_wood(rng), 90 + sx, ground=False)
        obox(b, Vector((xc + sx, foot.y, foot.z + 0.12)), Vector((xc + sx, head.y, head.z - 0.2)), 0.16, 0.22, col, up=nrm, skip=[])
    planks = 4
    w = 1.36 / planks
    for p in range(planks):
        xa = xc - 0.68 + p * w + 0.006
        xb_ = xa + w - 0.012
        col = wood_col(fresh_wood(rng), 95 + p, ground=False)
        t = nrm * 0.06
        pts = [Vector((xa, foot.y, foot.z)) + nrm * 0.25, Vector((xb_, foot.y, foot.z)) + nrm * 0.25, Vector((xb_, head.y, head.z)) + nrm * 0.0, Vector((xa, head.y, head.z)) + nrm * 0.0]
        pts = [q + t for q in pts]
        poly(b, pts, MAT, col, nrm, d)


# ----- compartments --------------------------------------------------------------------------------


ROOM_POST = DECK_POST + 0.03  # the post at a cross wall's end by the aisle


def room_wall(k, sgn):
    """A cross wall at slot k on side sgn: (x, y at the hull's wall, y at the aisle). It meets an
    upright (odd slot) or the planking between two (even slot)."""
    return slot_x(k), sgn * (Y_POST if k % 2 == 1 else Y_IN), sgn * PASSAGE


def partition(b, x, y_wall, y_pass, rng, seed):
    """A cross wall of planks from the hull's wall to the aisle, where it ends in a post a little
    taller than itself, standing free: nothing runs on from it along the aisle. Origin: the floor."""
    ya, yb = sorted((y_wall, y_pass))
    col = wood_col(fresh_wood(rng), seed, ground=False)
    for o in (-1, 1):
        xf = x + o * 0.05
        poly(b, [(xf, ya, 0.0), (xf, yb, 0.0), (xf, yb, PARTITION_H), (xf, ya, PARTITION_H)], MAT, col, (o, 0, 0), (0, 1, 0))
    col = wood_col(fresh_wood(rng), seed + 9, ground=False)
    poly(b, [(x - 0.05, ya, PARTITION_H), (x + 0.05, ya, PARTITION_H), (x + 0.05, yb, PARTITION_H), (x - 0.05, yb, PARTITION_H)], MAT, col, (0, 0, 1), (0, 1, 0))
    # the post at the aisle (a little stouter than a deck's post, which stands at an upright's slot
    # on the storeys below a deck)
    col = wood_col(fresh_wood(rng), seed + 11, ground=False)
    pw = ROOM_POST
    abox(b, (x - pw / 2, y_pass - pw / 2, 0.0), (x + pw / 2, y_pass + pw / 2, PARTITION_H + 0.02), 2, col, skip=[(0, 0, -1)])


def compartments(kit):
    """rooms_a_1..3 (layout `compartments`), one storey (the renderer repeats it on every deck): the
    cross walls of ROOM_SLOTS, step by step. The rooms open onto the aisle. Origin: the floor."""
    rng = rng_for(kit.kind + "_rooms")
    for step, sides in ROOM_SLOTS["end" if kit.end else "mid"].items():
        b = kit.node(step, (0.0, 0.0, Z1))
        for side, slots in sides.items():
            sgn = -1 if side == "south" else 1
            for k in slots:
                x, y_wall, y_pass = room_wall(k, sgn)
                partition(b, x, y_wall, y_pass, rng, k * 17 + sgn)


# Open holds: fodder troughs standing free, well out from the hull's walls (so no upright of the wall
# ever stands behind a trough's edge, at any tilt the camera reaches) and a few tethering posts by the
# middle, far from the troughs. Per side of a bay: (x0, x1) of each trough, x of each post.
HOLD_TROUGHS = {"mid": ((-4.9, -2.3), (0.9, 3.6)), "end": ((-3.9, -1.3), (1.4, 4.1))}
HOLD_POSTS = {"mid": (-3.0, 4.6), "end": (-0.2,)}
TROUGH_Y = Y_POST - 3.0  # 3 m in from the uprights' faces
TROUGH_W, TROUGH_H = 0.62, 0.55


def trough(b, x0, x1, y, rng, seed):
    """A fodder trough: a long low box of boards, full of hay, on the floor."""
    col = wood_col(fresh_wood(rng), seed, ground=False)
    abox(b, (x0, y - TROUGH_W / 2, 0.0), (x1, y + TROUGH_W / 2, TROUGH_H), 0, col, skip=[(0, 0, -1), (0, 0, 1)])
    hay = col_mix(linear("straw_dark"), linear("straw"), 0.4)
    # the hay heaped a little over the boards' top
    poly(b, [(x0, y - TROUGH_W / 2, TROUGH_H), (x1, y - TROUGH_W / 2, TROUGH_H), (x1, y + TROUGH_W / 2, TROUGH_H), (x0, y + TROUGH_W / 2, TROUGH_H)], "thatch", hay, (0, 0, 1), (1, 0, 0))


def open_holds(kit):
    """rooms_b_1 (layout `open_holds`): no partitions; fodder troughs and a few tethering posts, all
    standing free. Origin: the floor."""
    rng = rng_for(kit.kind + "_holds")
    b = kit.node("rooms_b_1", (0.0, 0.0, Z1))
    kind = "end" if kit.end else "mid"
    for sgn in (-1, 1):
        for x0, x1 in HOLD_TROUGHS[kind]:
            # the north side's troughs a little along, so the two sides do not mirror each other
            d = 0.0 if sgn < 0 else 0.6
            trough(b, x0 + d, x1 + d, sgn * TROUGH_Y, rng, 3 + sgn + x0)
        for x in HOLD_POSTS[kind]:
            col = wood_col(fresh_wood(rng), x, ground=False)
            yp = sgn * (PASSAGE + 1.6)
            x = x + (0.0 if sgn < 0 else -0.9)
            abox(b, (x - 0.1, yp - 0.1, 0.0), (x + 0.1, yp + 0.1, 1.3), 2, col, skip=[(0, 0, -1)])


# ----- the light gap and the roof -----------------------------------------------------------------


def gap_posts(kit):
    """roof_1: the posts of the light gap, one cubit high, standing on the wall top over each upright
    (wide, low posts: a row of openings, no lattice), their tops drawn for the time before the roof
    is on. Origin: the top of the walls; the renderer scales the node to the design's gap."""
    b = kit.node("roof_1", (0.0, 0.0, HW))
    rng = rng_for(kit.kind + "_gap")
    for sgn in (-1, 1):
        ya, yb = sorted((sgn * YE, sgn * (YE - POST_Y - (PLANK_T - TILT))))
        for i, x in enumerate(U):
            col = wood_col(fresh_wood(rng), i * 5 + sgn, ground=False)
            abox(b, (x - GAP_POST_X / 2, ya, HW), (x + GAP_POST_X / 2, yb, HW + GAP), 2, col, skip=[(0, 0, -1)])
        if kit.end:
            col = wood_col(fresh_wood(rng), 9 + sgn, ground=False)
            abox(b, (X_END + TILT, ya, HW), (X_END + TILT + GAP_POST_X, yb, HW + GAP), 2, col, skip=[(0, 0, -1)])
    if kit.end:
        for j, y in enumerate(END_POSTS[1:-1]):
            col = wood_col(fresh_wood(rng), 30 + j, ground=False)
            abox(b, (X_END + TILT, y - GAP_POST_X / 2, HW), (X_IN + POST_Y, y + GAP_POST_X / 2, HW + GAP), 2, col, skip=[(0, 0, -1)])


def roof_point(x, y, h):
    """A point on the roof: y across, h above the top of the rafters. Origin: the underside of the
    eave beams (the roof's edge level, HW + GAP)."""
    t = 1.0 - abs(y) / YE
    return Vector((x, y, EAVE_H + RAFTER + RISE * t + h))


def roof(kit, hatch=False, suffix=""):
    """roof_2, roof_3: the roof. Step 1 (roof_2) sets every rafter of the bay, each straight on the two
    posts of the light gap at its ends and bent once at the ridge, with short blocks between the rafter
    ends that close the eaves, and covers the part from rafter U[0] to U[3]; step 2 (roof_3) covers the
    rest. The covering is planks in courses along the ark that lap like shingles from the ridge down,
    and a ridge board; each laid part ends in a straight line on a rafter. The covering's lowest course
    reaches LIP out over the light gap, on the long sides and over the end, and ends in a fascia board
    hanging FASCIA below it, so the roof's edge reads and the gap lies in its shade (the lip comes with
    the covering it belongs to, step by step). The end bay closes the end with a rafter and a low gable
    of planks on the end wall's gap posts. Origin: HW + GAP.

    With `hatch` (an entrance on top, nodes roof_2_door and roof_3_door): the two rafters that would
    cross the hatch stand at its sides instead (like the door posts of a wall), two short headers lie
    between them under the hatch's long edges with their ends on the rafters, and the courses and the
    ridge board stop at the hatch, which lies in the first laid part."""
    rng = rng_for(kit.kind + "_roof")
    origin = (0.0, 0.0, HW + GAP)
    b1, b2 = kit.node("roof_2" + suffix, origin), kit.node("roof_3" + suffix, origin)
    beams = wall_posts("south", "south") if hatch else list(U)
    hy = YE * 2 / ROOF_COURSES  # the hatch reaches over the two courses at the ridge
    z0 = HW + GAP
    xlo = X_END + TILT if kit.end else -BAY / 2
    xlip = xlo - LIP if kit.end else xlo  # the covering's end, out over the end's gap
    nc = ROOF_COURSES
    k = 0
    hole_y = 0.0
    for sgn in (-1, 1):
        for c in range(nc):
            ye = sgn * (YE * (1 - c / nc) + (LIP if c == 0 else 0.0))
            yr = sgn * YE * (1 - (c + 1) / nc)
            lo_h = ROOF_T + LAP  # the course's lower edge (toward the eave) stands proud
            pieces = laid_pieces(kit, c + (0 if sgn < 0 else 1), 7, lo=xlip, beams=beams)
            if kit.end:
                # the end bay's courses reach out over the end's gap to the lip (the pieces stop at the
                # bay's border otherwise)
                pieces = [(xlip if abs(s0 + BAY / 2) < 1e-6 else s0, s1, st) for s0, s1, st in pieces]
            if hatch and abs(yr) < hy + 1e-6:
                hole_y = max(hole_y, abs(ye))
                if abs(ye) >= hy + 1e-6:
                    # the first course cut by the hatch: the edge of the course below it shows along the
                    # hatch's side (where this course would lie on it)
                    side = [roof_point(-OPEN_HALF, ye, 0.0), roof_point(OPEN_HALF, ye, 0.0), roof_point(OPEN_HALF, ye, ROOF_T), roof_point(-OPEN_HALF, ye, ROOF_T)]
                    poly(b1, [p + Vector((0, 0, z0)) for p in side], END, WOOD_END, (0, -sgn, 0))
                cut = []
                for s0, s1, step in pieces:
                    if s1 <= -OPEN_HALF or s0 >= OPEN_HALF:
                        cut.append((s0, s1, step))
                        continue
                    if s0 < -OPEN_HALF:
                        cut.append((s0, -OPEN_HALF, step))
                    if s1 > OPEN_HALF:
                        cut.append((OPEN_HALF, s1, step))
                    for xe, o in ((-OPEN_HALF, 1), (OPEN_HALF, -1)):
                        end = [roof_point(xe, ye, 0.0), roof_point(xe, yr, 0.0), roof_point(xe, yr, ROOF_T), roof_point(xe, ye, ROOF_T + LAP)]
                        poly(b1, [p + Vector((0, 0, z0)) for p in end], END, WOOD_END, (o, 0, 0))
                pieces = cut
            for s0, s1, step in pieces:
                b = b1 if step == 1 else b2
                col = wood_col(fresh_wood(rng), k * 1.3 + s0, ground=False)
                pts = [roof_point(s0, ye, lo_h), roof_point(s1, ye, lo_h), roof_point(s1, yr, ROOF_T), roof_point(s0, yr, ROOF_T)]
                poly(b, [p + Vector((0, 0, z0)) for p in pts], MAT, col, (0, 0, 1), (1, 0, 0))
                # the course's end where the laid part ends (on rafter U[0] or U[3], the first part's
                # edges) and at the bay's border (the next bay may not have its covering yet)
                for x, o, open_ in ((s0, -1, (step == 1 and abs(s0 - beams[REGION_1[0]]) < 1e-6) or (not kit.end and abs(s0 + BAY / 2) < 1e-6)), (s1, 1, (step == 1 and abs(s1 - beams[REGION_1[1]]) < 1e-6) or abs(s1 - BAY / 2) < 1e-6)):
                    if not open_:
                        continue
                    cap = [roof_point(x, ye, 0.0), roof_point(x, yr, 0.0), roof_point(x, yr, ROOF_T), roof_point(x, ye, lo_h)]
                    poly(b, [p + Vector((0, 0, z0)) for p in cap], END, WOOD_END, (o, 0, 0))
                    if c == 0:
                        yf = ye - sgn * FASCIA_T
                        cap = [roof_point(x, ye, -FASCIA), roof_point(x, yf, -FASCIA), roof_point(x, yf, 0.0), roof_point(x, ye, 0.0)]
                        poly(b, [p + Vector((0, 0, z0)) for p in cap], END, WOOD_END, (o, 0, 0))
                # the riser at the lower edge, facing down the slope; at the eave the fascia board
                h0 = -FASCIA if c == 0 else ROOF_T
                riser = [roof_point(s0, ye, h0), roof_point(s1, ye, h0), roof_point(s1, ye, lo_h), roof_point(s0, ye, lo_h)]
                fcol = col_scale(col(roof_point(s0, ye, 0.0) + Vector((0, 0, z0))), 0.92) if c == 0 else col
                poly(b, [p + Vector((0, 0, z0)) for p in riser], MAT, fcol, (0, sgn, 0), (1, 0, 0))
                if c == 0:
                    # the fascia's underside and inner face, and the lip's underside back to the eave
                    yf = ye - sgn * FASCIA_T
                    face = lambda pts: [p + Vector((0, 0, z0)) for p in pts]  # noqa: E731
                    poly(b, face([roof_point(s0, ye, h0), roof_point(s1, ye, h0), roof_point(s1, yf, h0), roof_point(s0, yf, h0)]), END, WOOD_END, (0, 0, -1))
                    poly(b, face([roof_point(s0, yf, h0), roof_point(s1, yf, h0), roof_point(s1, yf, 0.0), roof_point(s0, yf, 0.0)]), MAT, fcol, (0, -sgn, 0), (1, 0, 0))
                    poly(b, face([roof_point(s0, yf, 0.0), roof_point(s1, yf, 0.0), roof_point(s1, sgn * YE, 0.0), roof_point(s0, sgn * YE, 0.0)]), MAT, col_scale(fcol, 0.85), (0, 0, -1), (1, 0, 0))
                if kit.end and s0 <= xlip + 1e-6:
                    # the fascia across the end, the lip's underside back to the gable
                    face = lambda pts: [p + Vector((0, 0, z0)) for p in pts]  # noqa: E731
                    xf = s0 + FASCIA_T
                    yin = yr  # the course's upper edge
                    yout = ye
                    end = [roof_point(s0, yout, -FASCIA), roof_point(s0, yin, -FASCIA), roof_point(s0, yin, ROOF_T), roof_point(s0, yout, lo_h)]
                    poly(b, face(end), MAT, col_scale(col(roof_point(s0, yout, 0.0) + Vector((0, 0, z0))), 0.92), (-1, 0, 0), (0, 1, 0))
                    poly(b, face([roof_point(s0, yout, -FASCIA), roof_point(s0, yin, -FASCIA), roof_point(xf, yin, -FASCIA), roof_point(xf, yout, -FASCIA)]), END, WOOD_END, (0, 0, -1))
                    poly(b, face([roof_point(xf, yout, -FASCIA), roof_point(xf, yin, -FASCIA), roof_point(xf, yin, 0.0), roof_point(xf, yout, 0.0)]), MAT, col, (1, 0, 0), (0, 1, 0))
                    ysoff = sgn * YE if c == 0 else yout  # the long side's lip has its own underside
                    poly(b, face([roof_point(xf, ysoff, 0.0), roof_point(xf, yin, 0.0), roof_point(xlo, yin, 0.0), roof_point(xlo, ysoff, 0.0)]), MAT, col_scale(col(roof_point(s0, yout, 0.0) + Vector((0, 0, z0))), 0.85), (0, 0, -1), (1, 0, 0))
            k += 1
    # Under each laid part, one sheet on the rafters' tops facing down: never seen (every ray of the
    # camera goes down), it makes the covering cast its shadow (a face that faces the sun casts none),
    # so that under the roof lies in its shade and the ends of the courses at a bay's border, which
    # face along the ark, cast no stray line into the light gap.
    a, b_ = beams[REGION_1[0]], beams[REGION_1[1]]
    under = {1: [(a, b_)], 2: [(b_, BAY / 2), (xlip if kit.end else -BAY / 2, a)]}
    ucol = col_scale(wood_col(fresh_wood(rng), 3.0, ground=False)(Vector((0, 0, z0))), 0.7)
    for step, spans in under.items():
        b = b1 if step == 1 else b2
        for sgn in (-1, 1):
            for x0, x1 in spans:
                hole = (-OPEN_HALF, OPEN_HALF, 0.0, hole_y) if hatch and hole_y > 0 else None
                for a0, a1, q0, q1 in rect_minus((x0, x1, 0.0, YE), hole):
                    pts = [roof_point(a0, sgn * q0, 0.0), roof_point(a1, sgn * q0, 0.0), roof_point(a1, sgn * q1, 0.0), roof_point(a0, sgn * q1, 0.0)]
                    poly(b, [p + Vector((0, 0, z0)) for p in pts], MAT, ucol, (0, 0, -1), (1, 0, 0))
    # rafters, all in step 1, and the blocks between their ends at the eaves
    xs = list(beams)
    if kit.end:
        xs = [xlo + RAFTER / 2] + xs
    if hatch:
        # the headers under the hatch's long edges, between the two rafters at its sides
        for sgn in (-1, 1):
            y = sgn * (hy - 0.1)
            zt = roof_point(0, y, 0.0).z + z0
            abox(b1, (-DOOR_POST + RAFTER / 2, y - 0.1, zt - RAFTER), (DOOR_POST - RAFTER / 2, y + 0.1, zt), 0, wood_col(fresh_wood(rng), 70 + sgn, ground=False), skip=[(0, 0, -1), (1, 0, 0), (-1, 0, 0)])
    for i, x in enumerate(xs):
        col = wood_col(fresh_wood(rng), 80 + i, ground=False)
        for sgn in (-1, 1):
            pa = Vector((x, sgn * (YE - 0.02), z0 + RAFTER / 2))
            pb = Vector((x, 0.0, z0 + RAFTER / 2 + RISE))
            # its top too: bare while the second part is not laid
            obox(b1, pa, pb, RAFTER, RAFTER, col, skip=[(0, 0, -1)], ends=True)
    stops = xs + ([] if kit.end else [U[0] + BAY])
    for sgn in (-1, 1):
        ya, yb = sorted((sgn * YE, sgn * (YE - 0.2)))
        for xa, xb_ in zip(stops, stops[1:]):
            xa, xb_ = xa + RAFTER / 2, xb_ - RAFTER / 2
            parts = [(xa, xb_)] if xb_ <= BAY / 2 else [(xa, BAY / 2), (-BAY / 2, xb_ - BAY)]
            col = wood_col(fresh_wood(rng), 90 + xa + sgn, ground=False)
            for pa_, pb_ in parts:
                if pb_ - pa_ < 0.02:
                    continue
                # every face but the underside: bare while the part over them is not laid
                abox(b1, (pa_, ya, z0), (pb_, yb, z0 + RAFTER), 0, col, skip=[(0, 0, -1)])
    # ridge board, one piece to each laid part, its joints on the rafters at the parts' edges
    a, b_ = beams[REGION_1[0]], beams[REGION_1[1]]
    ridge_parts = [(a, b_, 1), (b_, BAY / 2, 2), (xlip, a, 2)]
    if hatch:
        ridge_parts = [(a, -OPEN_HALF, 1), (OPEN_HALF, b_, 1), (b_, BAY / 2, 2), (xlip, a, 2)]
    for xa, xb_, step in ridge_parts:
        b = b1 if step == 1 else b2
        col = wood_col(fresh_wood(rng), 99 + xa, ground=False)
        top = z0 + RAFTER + RISE + ROOF_T + 0.07
        for sgn in (-1, 1):
            y1 = sgn * 0.32
            z_edge = top - 0.03
            poly(b, [(xa, 0, top), (xb_, 0, top), (xb_, y1, z_edge), (xa, y1, z_edge)], MAT, col, (0, 0.1 * sgn, 1), (1, 0, 0))
            poly(b, [(xa, y1, z_edge - 0.06), (xb_, y1, z_edge - 0.06), (xb_, y1, z_edge), (xa, y1, z_edge)], END, WOOD_END, (0, sgn, 0))
        # its ends, where the next piece may not lie yet, and at the hatch
        for x, o in ((xa, -1), (xb_, 1)):
            poly(b, [(x, -0.32, top - 0.09), (x, 0.32, top - 0.09), (x, 0.32, top - 0.03), (x, 0, top), (x, -0.32, top - 0.03)], END, WOOD_END, (o, 0, 0))
    if kit.end:
        # the low gable of planks under the end rafter, standing on the end wall's gap posts
        for sgn in (-1, 1):
            gcol = wood_col(fresh_wood(rng), 121 + sgn, ground=False)
            ye = sgn * (YE - 0.02)
            tri = [Vector((xlo, ye, z0)), Vector((xlo, 0.0, z0)), Vector((xlo, 0.0, z0 + RISE)), Vector((xlo, ye, z0 + RISE * (1 - abs(ye) / YE)))]
            poly(b1, tri, MAT, gcol, (-1, 0, 0), (0, 1, 0))
            poly(b1, [q + Vector((RAFTER, 0, 0)) for q in tri], MAT, gcol, (1, 0, 0), (0, 1, 0))


def roof_tar(kit, hatch=False, suffix=""):
    """roof_tar: the coat of tar over the roof and the gable (shown once roof_3 is done, if the design
    coats the outside); with `hatch` (roof_tar_door) it leaves the hatch open. Origin: HW + GAP."""
    b = kit.node("roof_tar" + suffix, (0.0, 0.0, HW + GAP))
    hy = YE * 2 / ROOF_COURSES
    z0 = HW + GAP
    xlo = X_END + TILT - TAR if kit.end else -BAY / 2
    xlip = xlo - LIP if kit.end else xlo
    xs = [xlip, BAY / 2]
    nc = ROOF_COURSES
    col = tar_col(11.0, ground=False)
    face = lambda pts: [p + Vector((0, 0, z0)) for p in pts]  # noqa: E731
    for sgn in (-1, 1):
        # under the lip: the eave's face between the gap and the lip, the lip's underside, the
        # fascia's inner face and underside (all coated, so no fresh wood shows under a tarred roof)
        ys, yf, yo = sgn * (YE + TAR), sgn * (YE + LIP - FASCIA_T - TAR), sgn * (YE + LIP + TAR)
        hs = -0.012
        for xa, xb_ in zip(xs, xs[1:]):
            xa_e = xlo if kit.end else xa
            poly(b, face([roof_point(xa_e, ys, -(EAVE_H + RAFTER) - 0.01), roof_point(xb_, ys, -(EAVE_H + RAFTER) - 0.01), roof_point(xb_, ys, hs), roof_point(xa_e, ys, hs)]), "tar_coat", col, (0, sgn, 0), (1, 0, 0))
            poly(b, face([roof_point(xa, ys, hs), roof_point(xb_, ys, hs), roof_point(xb_, yf, hs), roof_point(xa, yf, hs)]), "tar_coat", col, (0, 0, -1), (1, 0, 0))
            poly(b, face([roof_point(xa, yf, hs), roof_point(xb_, yf, hs), roof_point(xb_, yf, -FASCIA - 0.01), roof_point(xa, yf, -FASCIA - 0.01)]), "tar_coat", col, (0, -sgn, 0), (1, 0, 0))
            poly(b, face([roof_point(xa, yf, -FASCIA - 0.01), roof_point(xb_, yf, -FASCIA - 0.01), roof_point(xb_, yo, -FASCIA - 0.01), roof_point(xa, yo, -FASCIA - 0.01)]), "tar_coat", col, (0, 0, -1), (1, 0, 0))
        for c in range(nc):
            ye = sgn * (YE * (1 - c / nc) + (LIP + TAR if c == 0 else 0.0))
            yr = sgn * YE * (1 - (c + 1) / nc)
            lo_h = ROOF_T + LAP + TAR
            spans = list(zip(xs, xs[1:]))
            if hatch and abs(yr) < hy + 1e-6:
                spans = [(xs[0], -OPEN_HALF), (OPEN_HALF, xs[-1])]
                if abs(ye) >= hy + 1e-6:
                    # along the hatch's side: the coat's edge where the first cut course would lie on it
                    side = [roof_point(-OPEN_HALF, ye, ROOF_T), roof_point(OPEN_HALF, ye, ROOF_T), roof_point(OPEN_HALF, ye, ROOF_T + TAR), roof_point(-OPEN_HALF, ye, ROOF_T + TAR)]
                    poly(b, [p + Vector((0, 0, z0)) for p in side], "tar_coat", col, (0, -sgn, 0))
            for xa, xb_ in spans:
                pts = [roof_point(xa, ye, lo_h), roof_point(xb_, ye, lo_h), roof_point(xb_, yr, ROOF_T + TAR), roof_point(xa, yr, ROOF_T + TAR)]
                # the coat's edge at the bay's border (the next bay may not be coated yet) and at the
                # hatch
                for x, o in ((xa, -1), (xb_, 1)):
                    at_hatch = hatch and abs(yr) < hy + 1e-6 and abs(abs(x) - OPEN_HALF) < 1e-6
                    if not at_hatch and (abs(abs(x) - BAY / 2) > 1e-6 or (kit.end and x < 0)):
                        continue
                    h_lo = -FASCIA - 0.01 if c == 0 else ROOF_T + TAR
                    yw = ye - sgn * TAR if c == 0 else ye
                    edge = [roof_point(x, ye, h_lo), roof_point(x, ye, lo_h), roof_point(x, yr, ROOF_T + TAR), roof_point(x, yr, ROOF_T), roof_point(x, yw, lo_h - TAR)]
                    if c == 0:
                        edge = [roof_point(x, ye, h_lo), roof_point(x, ye, lo_h), roof_point(x, yr, ROOF_T + TAR), roof_point(x, yr, ROOF_T), roof_point(x, yw, lo_h - TAR), roof_point(x, yw, h_lo)]
                    poly(b, [p + Vector((0, 0, z0)) for p in edge], "tar_coat", col, (o, 0, 0))
                lip = col_mix(col(pts[0] + Vector((0, 0, z0))), linear("tar_crust"), 0.45)
                top = col_mix(col(pts[2] + Vector((0, 0, z0))), linear("tar"), 0.5)
                poly(b, [p + Vector((0, 0, z0)) for p in pts], "tar_coat", lambda p, ye=ye, lip=lip, top=top: lip if abs(abs(p.y) - abs(ye)) < 1e-4 else top, (0, 0, 1), (1, 0, 0))
                h0 = -FASCIA - 0.01 if c == 0 else ROOF_T + TAR
                riser = [roof_point(xa, ye, h0), roof_point(xb_, ye, h0), roof_point(xb_, ye, lo_h), roof_point(xa, ye, lo_h)]
                poly(b, [p + Vector((0, 0, z0)) for p in riser], "tar_coat", col, (0, sgn, 0), (1, 0, 0))
        # the ridge board
        top = z0 + EAVE_H + RAFTER + RISE + ROOF_T + 0.07 + TAR
        y1 = sgn * (0.32 + TAR)
        for ra, rb in ([(xlip, -OPEN_HALF), (OPEN_HALF, BAY / 2)] if hatch else [(xlip, BAY / 2)]):
            poly(b, [(ra, 0, top), (rb, 0, top), (rb, y1, top - 0.03), (ra, y1, top - 0.03)], "tar_coat", col, (0, 0.1 * sgn, 1), (1, 0, 0))
            poly(b, [(ra, y1, top - 0.1), (rb, y1, top - 0.1), (rb, y1, top - 0.03), (ra, y1, top - 0.03)], "tar_coat", col, (0, sgn, 0), (1, 0, 0))
            for x, o in ((ra, -1), (rb, 1)):
                if abs(abs(x) - BAY / 2) > 1e-6 or (kit.end and x < 0):
                    continue
                poly(b, [(x, 0, top), (x, 0, top - TAR), (x, y1 - sgn * TAR, top - 0.03 - TAR), (x, y1 - sgn * TAR, top - 0.1), (x, y1, top - 0.1), (x, y1, top - 0.03)], "tar_coat", col, (o, 0, 0))
    if kit.end:
        x = xlo
        xf = xlip + FASCIA_T + TAR
        for sgn in (-1, 1):
            ye = sgn * (YE + TAR)
            yo = sgn * (YE + LIP + TAR)
            # the gable, from the gap's top to the lip's underside
            poly(b, [(x, ye, z0 - 0.01), (x, 0, z0 - 0.01), roof_point(x, 0, -0.012) + Vector((0, 0, z0)), roof_point(x, ye, -0.012) + Vector((0, 0, z0))], "tar_coat", col, (-1, 0, 0), (0, 1, 0))
            # the lip over the end: its underside, the fascia's inner face, underside and outer face
            poly(b, face([roof_point(xf, ye, -0.012), roof_point(xf, 0, -0.012), roof_point(x, 0, -0.012), roof_point(x, ye, -0.012)]), "tar_coat", col, (0, 0, -1), (1, 0, 0))
            poly(b, face([roof_point(xf, yo, -FASCIA - 0.01), roof_point(xf, 0, -FASCIA - 0.01), roof_point(xf, 0, -0.012), roof_point(xf, yo, -0.012)]), "tar_coat", col, (1, 0, 0), (0, 1, 0))
            poly(b, face([roof_point(xlip, yo, -FASCIA - 0.01), roof_point(xlip, 0, -FASCIA - 0.01), roof_point(xf, 0, -FASCIA - 0.01), roof_point(xf, yo, -FASCIA - 0.01)]), "tar_coat", col, (0, 0, -1), (1, 0, 0))
            # the fascia's outer face, course by course up to the coat's stepped top, and the ridge's end
            for c in range(nc):
                ye = sgn * (YE * (1 - c / nc) + (LIP + TAR if c == 0 else 0.0))
                yr = sgn * YE * (1 - (c + 1) / nc)
                poly(b, face([roof_point(xlip, ye, -FASCIA - 0.01), roof_point(xlip, yr, -FASCIA - 0.01), roof_point(xlip, yr, ROOF_T + TAR), roof_point(xlip, ye, ROOF_T + LAP + TAR)]), "tar_coat", col, (-1, 0, 0), (0, 1, 0))
            top = z0 + EAVE_H + RAFTER + RISE + ROOF_T + 0.07 + TAR
            y1 = sgn * (0.32 + TAR)
            poly(b, [(xlip, 0, roof_point(xlip, 0, ROOF_T + TAR).z + z0), (xlip, y1, roof_point(xlip, y1, ROOF_T + TAR).z + z0), (xlip, y1, top - 0.03), (xlip, 0, top)], "tar_coat", col, (-1, 0, 0), (0, 1, 0))


# ----- the entrances --------------------------------------------------------------------------------

DOOR_W = 2 * OPEN_HALF  # 4.0 m, the opening's width
DOOR_H = Z_OPEN1 - Z1  # 2.78 m, from the lowest deck to the head beam
JAMB = 0.45  # the jambs' width along the wall
JAMB_D = 0.40  # how far the jambs and the lintel stand out of the coat's face
LINTEL = 0.45  # the lintel's depth
RAMP_EDGE = 0.24  # the timbers along the ramp's two edges, square
SILL_UP = 0.08  # the sill's top over the lowest deck
SILL_DOWN = 0.40  # how far the sill reaches down into the ramp's bank
LEAF_OPEN = 120.0  # degrees the leaf is swung out from shut: it stands 60 degrees off the wall
LEAF_T = 0.12  # the leaf's thickness
LEAF_FOOT = 0.18  # the leaf's foot over the sill's top (clear of the edge timber under it)


def leaf(b, frame, rng, seed, height):
    """A door leaf of upright planks laid side by side, pegged edge to edge, with nothing across them.
    frame(a, h, d) -> world point: a across the leaf from the hinge, h up, d out of the face that is
    seen. The leaf stands open at a slant from the wall (LEAF_OPEN), so its upright planks never lie on
    the hull's level courses. It is hung bare in the step after the frame; its coat comes with the
    wall's (leaf_coat). How it is hung is not shown (nothing is drawn across it or at its corners)."""
    planks = 6
    w = DOOR_W / planks
    t = LEAF_T
    up = frame(0, 1, 0) - frame(0, 0, 0)
    across = frame(1, 0, 0) - frame(0, 0, 0)
    seen = frame(0, 0, 1) - frame(0, 0, 0)
    for p in range(planks):
        a0, a1 = p * w + 0.006, (p + 1) * w - 0.006
        col = wood_col(fresh_wood(rng), seed + p, ground=False)
        h0, h1 = 0.0, height
        poly(b, [frame(a0, h0, 0), frame(a1, h0, 0), frame(a1, h1, 0), frame(a0, h1, 0)], MAT, col, seen, up)
        back = col_scale(col(frame(a0, h0, -t)), 0.9)
        poly(b, [frame(a0, h0, -t), frame(a1, h0, -t), frame(a1, h1, -t), frame(a0, h1, -t)], MAT, back, -seen, up)
        for a, o in ((a0, -across), (a1, across)):
            poly(b, [frame(a, h0, 0), frame(a, h1, 0), frame(a, h1, -t), frame(a, h0, -t)], MAT, col, o, up)
        poly(b, [frame(a0, h1, 0), frame(a1, h1, 0), frame(a1, h1, -t), frame(a0, h1, -t)], END, WOOD_END, up)


def leaf_frame(at, out, along, sill_z):
    """Where the open leaf stands: hinged at the jamb on the +along side, at the opening's edge and
    just out of the jambs' faces; swung out by LEAF_OPEN from shut, toward +along. at: the opening's
    foot centre on the coat's face. Returns frame(a, h, d) for `leaf` (its seen face the inner one,
    toward the doorway and the ramp) and the leaf's height."""
    at, out, along = Vector(at), Vector(out), Vector(along)
    up = Vector((0, 0, 1))
    hinge = at + along * (DOOR_W / 2) + out * (0.02 + JAMB_D + LEAF_T / 2 + 0.02) + up * (sill_z + SILL_UP + LEAF_FOOT)
    th = math.radians(LEAF_OPEN)
    # shut, the leaf runs from the hinge toward -along; swung out it runs along u
    u = along * (-math.cos(th)) + out * math.sin(th)
    # the inner face: toward the doorway when shut (-out), turned with it
    n = (-out) * math.cos(th) + along * (-math.sin(th))
    n = -n if n.dot(along) > 0 else n
    height = Z_OPEN1 - (sill_z + SILL_UP + LEAF_FOOT)

    def frame(a, h, d):
        return hinge + u * a + up * h + n * (d + LEAF_T / 2)

    return frame, height


def entrance_leaf_frame(kind):
    """The open leaf of the entrance in a wall: in the side of a middle bay, in the end of an end bay."""
    if kind == "mid":
        return leaf_frame((0.0, -YH - TAR, 0.0), Vector((0, -1, 0)), Vector((1, 0, 0)), Z1)
    return leaf_frame((X_END - TAR, 0.0, 0.0), Vector((-1, 0, 0)), Vector((0, 1, 0)), Z1)


def coat_step(steps, z0, z1):
    """The coat step (of TAR_OUT_STEPS or TAR_IN_STEPS) whose courses hold the heights z0..z1."""
    found = [n for n, c0, c1 in steps if course_z(c0)[0] - 1e-6 <= z0 and z1 <= course_z(c1 - 1)[1] + 1e-6]
    assert len(found) == 1, (z0, z1)
    return found[0]


def leaf_coat(kit, suffix, planks=6, outside_col=None, inside_col=None, wood=(-LEAF_T, 0.0), margin=0.006):
    """The coat on the open leaf of the entrance in a wall (Genesis 6:14: inside and outside), laid as
    the wall's is: its outer face, the one that lies against the hull when the leaf is shut, takes the
    outside coat in the step that coats the wall's courses beside the opening (tar_out_k), its inner
    face the inside coat in the inside's step (tar_in_k). Each stands out of the wall, and the renderer
    (src/art/ark.ts, trimCoat) shows it as one piece, never cut into the wall's courses: the outside
    coat once the wall beside the leaf is coated at its height, the inside coat with its step's piece
    of the bay. Each is a shell standing off the wood as the wall's coat does,
    one piece to a plank and no band across (the planks stand upright: a band of tone across them
    would lie across the door). The leaf's edges (its free and hinge edges and its top) are read with
    its outer face: the outside coat turns in onto them, as the wall's coat does onto the planks' ends
    at the opening, all but the inside coat's own thin edge. `planks`: the pieces across the leaf (1 in
    low detail); `outside_col(k)` / `inside_col`: the coats' colours (the full model's by default);
    `wood`: where the leaf's outer and inner wood faces lie (low detail: one board in the middle);
    `margin`: how far in from the leaf's sides its wood begins."""
    frame, height = entrance_leaf_frame(kit.kind)
    t = LEAF_T
    up = frame(0, 1, 0) - frame(0, 0, 0)
    across = frame(1, 0, 0) - frame(0, 0, 0)
    seen = frame(0, 0, 1) - frame(0, 0, 0)
    z_foot = frame(0, 0, 0).z
    z_top = z_foot + height
    rng = rng_for(kit.kind + "_leaf_coat")
    if outside_col is None:
        def outside_col(k):
            return tar_coat_col(rng.random() if k >= 0 else 0.5, z_foot, z_top, 11.0)
    if inside_col is None:
        inside_col = tar_col(7.0, ground=False)
    e0, e1, ht = margin - TAR, DOOR_W - margin + TAR, height + TAR
    w = DOOR_W / planks
    d_out, d_wood = wood[0] - TAR, wood[1]
    # the outside: a piece to a plank over the outer face, and the edges
    b = kit.node(coat_step(TAR_OUT_STEPS, z_foot, z_top) + suffix)
    for p in range(planks):
        a0 = e0 if p == 0 else p * w
        a1 = e1 if p == planks - 1 else (p + 1) * w
        poly(b, [frame(a0, 0, d_out), frame(a1, 0, d_out), frame(a1, ht, d_out), frame(a0, ht, d_out)], "tar_coat", outside_col(p), -seen, up)
    col = outside_col(-1)
    for a, o in ((e0, -across), (e1, across)):
        poly(b, [frame(a, 0, d_out), frame(a, ht, d_out), frame(a, ht, d_wood), frame(a, 0, d_wood)], "tar_coat", col, o, up)
    poly(b, [frame(e0, ht, d_out), frame(e1, ht, d_out), frame(e1, ht, d_wood), frame(e0, ht, d_wood)], "tar_coat", col, up, across)
    # where it stands proud of the wood round the edges, its underside on the inner face's plane
    lips = [(e0, margin, 0, ht), (DOOR_W - margin, e1, 0, ht), (margin, DOOR_W - margin, height, ht)]
    for a0, a1, h0, h1 in lips:
        poly(b, [frame(a0, h0, d_wood), frame(a1, h0, d_wood), frame(a1, h1, d_wood), frame(a0, h1, d_wood)], "tar_coat", col, seen, up)
    # the inside: one sheet over the inner face, and its own thin edge
    b = kit.node(coat_step(TAR_IN_STEPS, z_foot, z_top) + suffix)
    d_in = d_wood + TAR_IN
    poly(b, [frame(e0, 0, d_in), frame(e1, 0, d_in), frame(e1, ht, d_in), frame(e0, ht, d_in)], "tar_coat", inside_col, seen, up)
    for a, o in ((e0, -across), (e1, across)):
        poly(b, [frame(a, 0, d_wood), frame(a, ht, d_wood), frame(a, ht, d_in), frame(a, 0, d_in)], "tar_coat", inside_col, o, up)
    poly(b, [frame(e0, ht, d_wood), frame(e1, ht, d_wood), frame(e1, ht, d_in), frame(e0, ht, d_in)], "tar_coat", inside_col, up, across)
    for a0, a1, h0, h1 in lips:
        poly(b, [frame(a0, h0, d_wood), frame(a1, h0, d_wood), frame(a1, h1, d_wood), frame(a0, h1, d_wood)], "tar_coat", inside_col, -seen, up)


def doorway(b, at, out, along, rng, seed, sill_z):
    """The frame of an entrance, fitted into the opening the wall was built with: two jambs and a lintel
    resting on their tops outside, boards lining the opening's sides and head, a threshold from the
    course under the opening up to the deck, and outside a sill between the jambs' feet, standing a
    little over the deck, against which the ramp's planks stop. at: the opening's foot centre on the
    coat's face; out: outward; along: along the wall. The leaf and the ramp are added by the caller."""
    at, out, along = Vector(at), Vector(out), Vector(along)
    up = Vector((0, 0, 1))
    hw = DOOR_W / 2

    def P(a, z, d):
        return at + along * a + up * z + out * d

    col = wood_col(fresh_wood(rng), seed, ground=False)
    deep = TAR + PLANK_T + POST_Y  # from the coat's face in to the posts' inner faces
    # the lining: a board on each side of the opening and one under the head beam, wall-deep
    lin = wood_col(fresh_wood(rng), seed + 5, ground=False)
    for s in (-1, 1):
        a = s * (hw - 0.02)
        obox(b, P(a, Z_OPEN0, -deep / 2 + 0.02), P(a, Z_OPEN1, -deep / 2 + 0.02), 0.04, deep + 0.04, lin, up=out)
    obox(b, P(-hw + 0.04, Z_OPEN1 - 0.02, -deep / 2 + 0.02), P(hw - 0.04, Z_OPEN1 - 0.02, -deep / 2 + 0.02), deep + 0.04, 0.04, lin, up=up, ends=False)
    # the threshold, from the course under the opening up to the lowest deck
    obox(b, P(-hw + 0.04, (Z_OPEN0 + sill_z) / 2, -deep / 2 + 0.12), P(hw - 0.04, (Z_OPEN0 + sill_z) / 2, -deep / 2 + 0.12), deep + 0.2, sill_z - Z_OPEN0, wood_col(fresh_wood(rng), seed + 3), up=up, ends=False)
    # the sill outside: one timber between the jambs (their faces at its ends), out to their front
    z0, z1 = sill_z - SILL_DOWN, sill_z + SILL_UP
    obox(b, P(-hw, (z0 + z1) / 2, 0.02 + JAMB_D / 2), P(hw, (z0 + z1) / 2, 0.02 + JAMB_D / 2), JAMB_D, z1 - z0, wood_col(fresh_wood(rng), seed + 4), up=up, skip=[-up, -out], ends=False)
    # the frame: two heavy jambs standing on the ground (their feet in the ramp's bank), the lintel
    # lying on their tops, its ends flush with their outer faces (never reaching past them)
    for s in (-1, 1):
        a0, a1 = sorted((s * hw, s * (hw + JAMB)))
        obox(b, P((a0 + a1) / 2, 0.0, 0.02 + JAMB_D / 2), P((a0 + a1) / 2, sill_z + DOOR_H, 0.02 + JAMB_D / 2), JAMB, JAMB_D, col, up=out, skip=[-out, -up])
    obox(b, P(-hw - JAMB, sill_z + DOOR_H + LINTEL / 2, 0.02 + JAMB_D / 2), P(hw + JAMB, sill_z + DOOR_H + LINTEL / 2, 0.02 + JAMB_D / 2), JAMB_D, LINTEL, col, up=up, skip=[-out, -up])
    return P


def earth_ramp(b, foot_centre, out, along, top_z, length, width, rng, seed, head=0.0):
    """A ramp to an entrance: a bank of earth with sloping sides, and planks laid along its slope from
    `head` (out from foot_centre: the sill's face, where they stop) to its foot, between two edge
    timbers that run up to the jambs' faces."""
    foot_centre, out, along = Vector(foot_centre), Vector(out), Vector(along)
    up = Vector((0, 0, 1))
    nx, ny = 10, 8
    side = 1.6  # the bank's sides spread this far beyond the planks

    def h(a, d):
        # a across, d out from the wall
        slope = top_z * max(0.0, 1 - d / length)
        edge = max(0.0, abs(a) - width / 2) / side
        hh = slope * max(0.0, 1 - edge) ** 1.3
        return hh

    def P(a, d):
        return foot_centre + along * a + out * d + up * (h(a, d) + 0.015 * n3(Vector((a, d, 0)), 1.1, seed) * (h(a, d) > 0.02))

    grid = []
    for i in range(nx + 1):
        a = -width / 2 - side + (width + 2 * side) * i / nx
        row = []
        for j in range(ny + 1):
            d = -0.25 + (length + 0.6) * j / ny
            row.append(P(a, d))
        grid.append(row)
    for i in range(nx):
        for j in range(ny):
            pts = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
            c = lambda p: col_mix(linear("earth"), linear("earth_light"), 0.4 + 0.3 * n3(p, 0.8, seed))
            poly(b, pts, "soil", c, up, None)
    planks = 6
    w = width / planks
    d_dir = (P(0, length) - P(0, 0)).normalized()
    nrm = along.cross(d_dir)
    if nrm.z < 0:
        nrm = -nrm
    for p in range(planks):
        a0 = -width / 2 + p * w + 0.01
        a1 = a0 + w - 0.02
        col = wood_col(fresh_wood(rng), seed + p, ground=False)
        top = [foot_centre + along * a + out * d + up * (top_z * max(0.0, 1 - d / length)) + nrm * 0.09 for a, d in ((a0, head), (a1, head), (a1, length), (a0, length))]
        poly(b, top, MAT, col, nrm, out)
        for a, o in ((a0, -along), (a1, along)):
            poly(b, [top[0 if a == a0 else 1] - nrm * 0.09, top[0 if a == a0 else 1], top[3 if a == a0 else 2], top[3 if a == a0 else 2] - nrm * 0.09], MAT, col, o, out)
        poly(b, [top[3] - nrm * 0.09, top[2] - nrm * 0.09, top[2], top[3]], END, WOOD_END, out)
    # a heavy timber along each edge of the planks, up the slope from the foot to the jamb's face,
    # bedded in the bank (the earth rises against its outer face); nothing lies across the ramp
    for sgn in (-1, 1):
        a = sgn * (width / 2 + RAMP_EDGE / 2)
        p0 = foot_centre + along * a + out * (length + 0.15) + up * (RAMP_EDGE / 2 - 0.12)
        p1 = foot_centre + along * a + out * head + up * (top_z * max(0.0, 1 - head / length) + RAMP_EDGE / 2 - 0.02)
        obox(b, p0, p1, RAMP_EDGE, RAMP_EDGE, wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.3), seed + 20 + sgn), up=nrm, skip=[-nrm])


RAMP_OUT = 0.2  # the ramp's foot centre stands this far out of the coat's face
RAMP_HEAD = 0.02 + JAMB_D - RAMP_OUT  # its planks start at the sill's face (the jambs' faces)


def entrance_side(kit):
    """door_side: the entrance in the side (the -Y side the camera sees), at the lowest deck, centred
    on the bay. The leaf stands open, swung out from the wall at a slant; a ramp leads up to the sill."""
    b = kit.node("door_side")
    rng = rng_for("door_side")
    y = -YH - TAR
    at, out, along = (0.0, y, 0.0), Vector((0, -1, 0)), Vector((1, 0, 0))
    doorway(b, at, out, along, rng, 1.0, Z1)
    frame, height = leaf_frame(at, out, along, Z1)
    leaf(b, frame, rng, 10, height)
    earth_ramp(b, (0.0, y - RAMP_OUT, 0.0), out, along, Z1 - 0.07, 4.6, DOOR_W, rng, 3.0, RAMP_HEAD)


def entrance_end(kit):
    """door_end: the entrance in the end wall, centred on it, at the lowest deck: the same doorway,
    leaf and ramp as in the side."""
    b = kit.node("door_end")
    rng = rng_for("door_end")
    x = X_END - TAR
    at, out, along = (x, 0.0, 0.0), Vector((-1, 0, 0)), Vector((0, 1, 0))
    doorway(b, at, out, along, rng, 2.0, Z1)
    frame, height = leaf_frame(at, out, along, Z1)
    leaf(b, frame, rng, 20, height)
    earth_ramp(b, (x - RAMP_OUT, 0.0, 0.0), out, along, Z1 - 0.07, 4.6, DOOR_W, rng, 4.0, RAMP_HEAD)


def entrance_top(kit):
    """door_top: the entrance in the roof, astride the ridge in the middle of the bay, over the hatch the
    roof's steps leave open (roof_2_door): a frame of four beams meeting at its corners round the
    opening, and the leaf of planks thrown back onto the roof on the south side. Origin: HW + GAP."""
    origin = (0.0, 0.0, HW + GAP)
    b = kit.node("door_top", origin)
    rng = rng_for("door_top")
    z0 = HW + GAP
    ridge = z0 + EAVE_H + RAFTER + RISE + ROOF_T + 0.07 + TAR
    hx, hy = DOOR_W / 2, YE * 2 / ROOF_COURSES - 0.25
    top = ridge + 0.35
    col = wood_col(fresh_wood(rng), 1.0, ground=False)
    # the coaming: long sides along x carry the short sides between them (corners meet, no crossing)
    for s in (-1, 1):
        yb = s * (hy + 0.15)
        zb = roof_point(0, yb, ROOF_T).z + z0 - 0.05
        obox(b, (-hx - 0.3, yb, (zb + top) / 2), (hx + 0.3, yb, (zb + top) / 2), 0.3, top - zb, col, skip=[(0, 0, -1)])
        xb_ = s * (hx + 0.15)
        obox(b, (xb_, -hy, (ridge - 0.1 + top) / 2), (xb_, hy, (ridge - 0.1 + top) / 2), 0.3, top - ridge + 0.1, col, skip=[(0, 0, -1)], ends=False)
    # the leaf, thrown back to lie on the south slope (its inner face up), planks along x
    planks = 6
    w = (2 * hy) / planks
    t = 0.12
    y_hinge = -(hy + 0.3)
    for p in range(planks):
        y1 = y_hinge - p * w - 0.006
        y0 = y1 - w + 0.012
        pc = wood_col(fresh_wood(rng), 30 + p, ground=False)
        za = roof_point(0, y0, ROOF_T + LAP + TAR).z + z0 + 0.02
        zb_ = roof_point(0, y1, ROOF_T + TAR).z + z0 + 0.02
        pts = [(-hx, y0, za + t), (hx, y0, za + t), (hx, y1, zb_ + t), (-hx, y1, zb_ + t)]
        poly(b, pts, MAT, pc, (0, 0, 1), (1, 0, 0))
        poly(b, [(-hx, y0, za), (hx, y0, za), (hx, y0, za + t), (-hx, y0, za + t)], MAT, pc, (0, -1, 0), (1, 0, 0))
        for x, o in ((-hx, -1), (hx, 1)):
            poly(b, [(x, y0, za), (x, y1, zb_), (x, y1, zb_ + t), (x, y0, za + t)], END, WOOD_END, (o, 0, 0))


# ----- assembly -------------------------------------------------------------------------------------

# The nodes that have a `_door` variant in the entrance's bay: the walls (side: ark_bay_mid; end:
# ark_bay_end) and, for an entrance on top, the roof (ark_bay_mid).
WALL_DOOR_NODES = ("frame_2", "frame_3", "frame_4", "tar_out_1", "tar_out_2", "tar_out_3", "tar_in_1", "tar_in_2")
ROOF_DOOR_NODES = ("roof_2", "roof_3", "roof_tar")
# The nodes that have a `_seam` variant (ark_bay_mid): the walls' planking and outside coat, whose
# joints there meet a middle bay as it is on the west and a mirrored one on the east (wall_pattern).
SEAM_NODES = ("frame_2", "frame_3", "frame_4", "tar_out_1", "tar_out_2", "tar_out_3")

ORDER = (
    ["frame_1", "frame_2", "frame_3", "frame_4", "deck1_1", "deck1_2", "deck2_1", "deck2_2", "deck3_1", "deck3_2", "deck4_1", "deck4_2"]
    + ["rooms_a_1", "rooms_a_2", "rooms_a_3", "rooms_b_1", "tar_out_1", "tar_out_2", "tar_out_3", "tar_in_1", "tar_in_2"]
    + ["roof_1", "roof_2", "roof_3", "roof_tar", "door_side", "door_end", "door_top"]
    + [n + DOOR for n in WALL_DOOR_NODES + ROOF_DOOR_NODES]
    + [n + SEAM for n in SEAM_NODES]
)


def deck_level(k, decks=3, s=1.0):
    """Height of the top of deck k (1 = the lowest) in a design with `decks` decks, walls scaled by s."""
    return s * (Z1 + (k - 1) * (HW - Z1) / decks)


def bay(kind):
    """All nodes of one kind of bay ("mid" or "end"), as a Kit. Node origins: see ark_build.py. The
    entrance's bay has `_door` variants of the nodes that differ there (DOOR_NODES), and a middle bay
    `_seam` variants of its walls for the seam when the entrance is not in the side (SEAM_NODES)."""
    kit = Kit(kind)
    frame_bottom(kit)
    frame_uprights(kit)
    planking(kit)
    corner_timbers(kit)
    op = "south" if kind == "mid" else "west"
    frame_uprights(kit, op, DOOR)
    planking(kit, op, DOOR)
    corner_timbers(kit, DOOR)
    tar_outside(kit, op, DOOR)
    corner_coat(kit, DOOR)
    tar_inside(kit, op, DOOR)
    leaf_coat(kit, DOOR)
    if kind == "mid":
        roof(kit, True, DOOR)
        roof_tar(kit, True, DOOR)
        # the bay at the seam without a side entrance: the walls whole, the joints its own
        frame_uprights(kit, SEAM_OP, SEAM)
        planking(kit, SEAM_OP, SEAM)
        tar_outside(kit, SEAM_OP, SEAM)
    deck_one(kit)
    for k in (2, 3, 4):
        kit.node(f"deck{k}_1", (0.0, 0.0, deck_level(k, 4 if k == 4 else 3)))
        kit.node(f"deck{k}_2", (0.0, 0.0, deck_level(k, 4 if k == 4 else 3)))
        deck_upper(kit, k)
    compartments(kit)
    open_holds(kit)
    tar_outside(kit)
    corner_coat(kit)
    tar_inside(kit)
    gap_posts(kit)
    roof(kit)
    roof_tar(kit)
    if kind == "mid":
        entrance_side(kit)
        entrance_top(kit)
    else:
        entrance_end(kit)
    return kit


# Geometry is built in bay coordinates; a node whose origin is not 0 holds its geometry relative to the
# origin. These nodes are built in their own frame already (deck tops at 0, rooms on the floor at 0).
LOCAL_FRAME = {"deck2_1", "deck2_2", "deck3_1", "deck3_2", "deck4_1", "deck4_2", "rooms_a_1", "rooms_a_2", "rooms_a_3", "rooms_b_1"}
