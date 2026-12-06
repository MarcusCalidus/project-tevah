"""The ark kit in low detail (`ark_bay_*_lod1`) and the far stand-ins (`ark_far`).

The low-detail bays have the same nodes with the same origins as the full ones (models_ark.py), at a
tenth of the triangles or less: the courses of planking are drawn in bands of a few courses (each band
leans in at its top like a course, so the bands still read), the plank joints are left out, the
uprights are flat strips on the inside, the posts under the deck beams are left out (they are inside
the hull), the light gap's posts are their outer faces. Nothing is drawn here that the full model
does not have, and no shape is added (no cross can come from leaving parts out).

The far stand-ins are the whole commanded ark as a few boxes with plank shading in their vertex colours.
"""

from mathutils import Vector

import models_ark as A
from models_ark import (BAY, COURSES, END, GAP, HW, LAP, MAT, PASSAGE, PLANK_T, POST_X, POST_Y, RISE, ROOF_T, TAR, TILT, U, WOOD_END, X_END,
                        X_IN, Y_IN, Y_POST, YE, YH, Z1, Z_BOTTOM, Z_SLEEPER, Kit, Wall, course_z, fresh_wood, poly, wood_col)
from palette import linear
from tevah_lib import col_mix, col_scale, rng_for


def dim(col, f):
    """A colour or a colour function, darkened."""
    return (lambda p: col_scale(col(p), f)) if callable(col) else col_scale(col, f)


def far_tar(k, lo_z=None, hi_z=None):
    """The coat seen from afar: a little lighter and warmer than up close (tar crust toward deep earth),
    each band lighter at its foot and darker under the band above, so the courses read without sun.
    Tar black stays the darkest tone."""
    base = col_mix(linear("tar_crust"), linear("earth_deep"), 0.18 + 0.12 * (k % 2))
    dark = col_mix(base, linear("tar"), 0.55)
    if lo_z is None:
        return base

    def f(p):
        v = max(0.0, min(1.0, (p.z - lo_z) / max(1e-6, hi_z - lo_z)))
        return col_mix(base, dark, v)

    return f


def band_wall(b, wall, lo, hi, c0, c1, per, col_fn, mat, off=0.0, inner=True, top=True, hole=None):
    """Courses c0..c1 of a wall drawn as bands of `per` courses, each band leaning in like a course;
    `hole` = (a0, a1, z0, z1): the entrance's opening, left out."""
    P = wall.P
    c = c0
    k = 0
    while c < c1:
        cb = min(c1, c + per)
        z0, z1 = course_z(c)[0], course_z(cb - 1)[1]
        col = col_fn(k, z0, z1)

        def d(z, z0=z0, z1=z1):
            return -off + TILT * (z - z0) / (z1 - z0)

        for a0, a1, q0, q1 in A.rect_minus((lo, hi, z0, z1), hole):
            poly(b, [P(a0, q0, d(q0)), P(a1, q0, d(q0)), P(a1, q1, d(q1)), P(a0, q1, d(q1))], mat, col, wall.out, wall.along)
            if abs(q0 - z0) < 1e-6:
                poly(b, [P(a0, q0, -off), P(a1, q0, -off), P(a1, q0, TILT - off), P(a0, q0, TILT - off)], mat, col, (0, 0, -1), wall.along)
        c = cb
        k += 1
    z0, z1 = course_z(c0)[0], course_z(c1 - 1)[1]
    if inner:
        col = dim(col_fn(0, z0, z1), 0.9)
        for a0, a1, q0, q1 in A.rect_minus((lo, hi, z0, z1), hole):
            poly(b, [P(a0, q0, PLANK_T), P(a1, q0, PLANK_T), P(a1, q1, PLANK_T), P(a0, q1, PLANK_T)], mat, col, -wall.out, wall.along)
    if top:
        poly(b, [P(lo, z1, TILT - off), P(hi, z1, TILT - off), P(hi, z1, PLANK_T), P(lo, z1, PLANK_T)], mat, col_fn(0, z0, z1), (0, 0, 1), wall.along)


def hole_of(wall, op):
    """The entrance's opening in a wall, if it is this wall."""
    return (-A.OPEN_HALF, A.OPEN_HALF, A.Z_OPEN0, A.Z_OPEN1) if op == wall.side else None


def walls(kit):
    return [Wall("south"), Wall("north")] + ([Wall("west")] if kit.end else [])


def wall_span(kit, wall):
    if wall.side == "west":
        return -Y_IN, Y_IN
    return (X_END if kit.end else -BAY / 2), BAY / 2


def bay(kind):
    kit = Kit(kind)
    rng = rng_for("ark_lod_" + kind)
    xlo = X_IN if kit.end else -BAY / 2
    wood = lambda k: wood_col(fresh_wood(rng), k)  # noqa: E731
    # frame_1: the bottom's top, its edges, the sleepers' ends at the end
    b = kit.node("frame_1")
    col = wood_col(fresh_wood(rng), 1)
    poly(b, [(xlo, -Y_IN, Z_BOTTOM), (BAY / 2, -Y_IN, Z_BOTTOM), (BAY / 2, Y_IN, Z_BOTTOM), (xlo, Y_IN, Z_BOTTOM)], MAT, col, (0, 0, 1), (0, 1, 0))
    for s in (-1, 1):
        poly(b, [(xlo, s * Y_IN, 0.0), (BAY / 2, s * Y_IN, 0.0), (BAY / 2, s * Y_IN, Z_BOTTOM), (xlo, s * Y_IN, Z_BOTTOM)], MAT, dim(col, 0.8), (0, s, 0), (1, 0, 0))
    if kit.end:
        poly(b, [(xlo, -Y_IN, 0.0), (xlo, Y_IN, 0.0), (xlo, Y_IN, Z_BOTTOM), (xlo, -Y_IN, Z_BOTTOM)], MAT, dim(col, 0.8), (-1, 0, 0), (0, 1, 0))
    # frame_2..4: the courses in bands; the plate with the last step. The uprights are left out: at
    # this distance they are not seen inside the walls. The entrance's bay (`_door`) leaves its opening.
    def frame_part(op, suffix):
        for name, c0, c1 in A.FRAME_STEPS:
            b = kit.node(name + suffix)
            if c1 == COURSES:
                for s in (-1, 1):
                    poly(b, [(xlo, s * Y_POST, HW), (BAY / 2, s * Y_POST, HW), (BAY / 2, s * Y_IN, HW), (xlo, s * Y_IN, HW)], MAT, wood(s), (0, 0, 1), (1, 0, 0))
            for wall in walls(kit):
                lo, hi = wall_span(kit, wall)
                band_wall(b, wall, lo, hi, c0, c1, 3, lambda k, *_z, c0=c0: wood_col(fresh_wood(rng), c0 + k), MAT, hole=hole_of(wall, op))

    frame_part(None, "")
    # decks: the floor in its two laid parts (A.REGION_1), the beams' tops with step 1; the ramp
    for k in (1, 2, 3, 4):
        z = Z1 if k == 1 else 0.0
        origin = (0.0, 0.0, 0.0) if k == 1 else (0.0, 0.0, A.deck_level(k, 4 if k == 4 else 3))
        b1, b2 = kit.node(f"deck{k}_1", origin), kit.node(f"deck{k}_2", origin)
        hole = A.ramp_hole(k) if (kit.end and k > 1) else None
        ra, rb = U[A.REGION_1[0]], U[A.REGION_1[1]]
        for bb, xa, xb_ in ((b1, ra, rb), (b2, rb, BAY / 2), (b2, xlo, ra)):
            col = wood_col(fresh_wood(rng), k * 3 + xa, ground=False)
            if hole and xa < hole[1] and xb_ > hole[0]:
                y_h0, y_h1 = hole[2], hole[3]
                parts = [(xa, hole[0], -Y_IN, Y_IN), (hole[1], xb_, -Y_IN, Y_IN), (hole[0], hole[1], -Y_IN, y_h0), (hole[0], hole[1], y_h1, Y_IN)]
            else:
                parts = [(xa, xb_, -Y_IN, Y_IN)]
            for x0, x1, y0, y1 in parts:
                if x1 - x0 < 0.01 or y1 - y0 < 0.01:
                    continue
                poly(bb, [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], MAT, col, (0, 0, 1), (1, 0, 0))
        for x in U:
            zt = z - A.DECK_T
            poly(b1, [(x - 0.15, -Y_POST, zt), (x + 0.15, -Y_POST, zt), (x + 0.15, Y_POST, zt), (x - 0.15, Y_POST, zt)], MAT, wood(x + k), (0, 0, 1), (0, 1, 0))
        if hole:
            sgn = A.ramp_side(k)
            xc = (hole[0] + hole[1]) / 2
            foot, head = sgn * (Y_POST - 0.2), sgn * (Y_POST - 9.6)
            poly(b1, [(xc - 0.68, foot, -A.STOREY + 0.3), (xc + 0.68, foot, -A.STOREY + 0.3), (xc + 0.68, head, 0.06), (xc - 0.68, head, 0.06)], MAT, wood(k), (0, -sgn, 1), (0, 1, 0))
    # compartments: each partition a slab, the fronts likewise
    sets = A.PARTITIONS["end" if kit.end else "mid"]
    for step, side, sgn in (("rooms_a_1", "south", -1), ("rooms_a_2", "north", 1)):
        b = kit.node(step, (0.0, 0.0, Z1))
        for i in sets[side]:
            x = U[i]
            ya, yb = sorted((sgn * Y_POST, sgn * PASSAGE))
            col = wood_col(fresh_wood(rng), i, ground=False)
            for o in (-1, 1):
                poly(b, [(x + o * 0.05, ya, 0), (x + o * 0.05, yb, 0), (x + o * 0.05, yb, A.PARTITION_H), (x + o * 0.05, ya, A.PARTITION_H)], MAT, col, (o, 0, 0), (0, 1, 0))
    b = kit.node("rooms_a_3", (0.0, 0.0, Z1))
    for side, sgn in (("south", -1), ("north", 1)):
        xs = [U[i] for i in sets[side]]
        nxt = U[A.PARTITIONS["mid"][side][0]] + BAY
        for xa, xb_ in zip(xs, xs[1:] + [nxt]):
            opening = min(1.6, (xb_ - xa) * 0.45)
            x0, x1 = xa + 0.14, min(xb_ - 0.14 - opening, BAY / 2 - 0.28)
            if x1 - x0 < 0.6:
                continue
            col = wood_col(fresh_wood(rng), xa, ground=False)
            for o in (-1, 1):
                y = sgn * PASSAGE + o * 0.05
                poly(b, [(x0, y, 0), (x1, y, 0), (x1, y, 1.15), (x0, y, 1.15)], MAT, col, (0, o, 0), (1, 0, 0))
    b = kit.node("rooms_b_1", (0.0, 0.0, Z1))
    hay = col_mix(linear("straw_dark"), linear("straw"), 0.4)
    for sgn in (-1, 1):
        y0, y1 = sorted((sgn * (Y_POST - 0.75), sgn * Y_POST))
        x0 = X_IN + POST_Y + 0.1 if kit.end else -BAY / 2
        poly(b, [(x0, y0, 0.34), (BAY / 2, y0, 0.34), (BAY / 2, y1, 0.34), (x0, y1, 0.34)], "thatch", hay, (0, 0, 1), (1, 0, 0))
        yb = sgn * (Y_POST - 0.75)
        poly(b, [(x0, yb, 0), (BAY / 2, yb, 0), (BAY / 2, yb, 0.55), (x0, yb, 0.55)], MAT, wood(sgn), (0, -sgn, 0), (1, 0, 0))
    # the coat of tar: bands (the entrance's bay leaves its opening)
    def tar_part(op, suffix):
        for name, c0, c1 in A.TAR_OUT_STEPS:
            b = kit.node(name + suffix)
            for wall in walls(kit):
                lo, hi = wall_span(kit, wall)
                if wall.side == "west":
                    lo, hi = -YH - TAR, YH + TAR
                elif kit.end:
                    lo = X_END - TAR
                band_wall(b, wall, lo, hi, c0, c1, 5, far_tar, "tar_coat", off=TAR, inner=False, hole=hole_of(wall, op))
        for name, c0, c1 in A.TAR_IN_STEPS:
            b = kit.node(name + suffix)
            za, zb = (Z_BOTTOM if c0 == 0 else course_z(c0)[0]), course_z(c1 - 1)[1]
            col = dim(far_tar(1), 0.85)
            hole = (-A.OPEN_HALF, A.OPEN_HALF, A.Z_OPEN0, A.Z_OPEN1)
            for s in (-1, 1):
                y = s * (Y_POST - A.TAR_IN)
                for a0, a1, q0, q1 in A.rect_minus((xlo, BAY / 2, za, zb), hole if (op == "south" and s < 0) else None):
                    poly(b, [(a0, y, q0), (a1, y, q0), (a1, y, q1), (a0, y, q1)], "tar_coat", col, (0, -s, 0), (1, 0, 0))
            if kit.end:
                x = X_IN + POST_Y + A.TAR_IN
                for a0, a1, q0, q1 in A.rect_minus((-Y_IN, Y_IN, za, zb), hole if op == "west" else None):
                    poly(b, [(x, a0, q0), (x, a1, q0), (x, a1, q1), (x, a0, q1)], "tar_coat", col, (1, 0, 0), (0, 1, 0))

    tar_part(None, "")
    op = "south" if kind == "mid" else "west"
    frame_part(op, A.DOOR)
    tar_part(op, A.DOOR)
    # the light gap: the posts' outer and inner faces
    b = kit.node("roof_1", (0.0, 0.0, HW))
    for s in (-1, 1):
        xs = list(U) + ([X_END + TILT + A.GAP_POST_X / 2] if kit.end else [])
        for x in xs:
            col = wood_col(fresh_wood(rng), x + s, ground=False)
            for y, o in ((s * YE, s), (s * (YE - 0.43), -s)):
                poly(b, [(x - A.GAP_POST_X / 2, y, HW), (x + A.GAP_POST_X / 2, y, HW), (x + A.GAP_POST_X / 2, y, HW + GAP), (x - A.GAP_POST_X / 2, y, HW + GAP)], MAT, col, (0, o, 0), (0, 0, 1))
    if kit.end:
        for y in A.END_POSTS[1:-1]:
            x = X_END + TILT
            col = wood_col(fresh_wood(rng), y, ground=False)
            poly(b, [(x, y - 0.25, HW), (x, y + 0.25, HW), (x, y + 0.25, HW + GAP), (x, y - 0.25, HW + GAP)], MAT, col, (-1, 0, 0), (0, 0, 1))
    # the roof: its two laid parts (as the decks), each slope in bands; the eave's face. With the hatch
    # (an entrance on top: roof_2_door, roof_3_door, roof_tar_door) the band at the ridge leaves it open.
    z0 = HW + GAP
    origin = (0.0, 0.0, z0)
    xl = X_END + TILT if kit.end else -BAY / 2
    hatch_t = A.YE * 2 / A.ROOF_COURSES

    def band(b, xa, xb_, s, k, mat, col, extra, hatch, riser_col):
        t_e, t_r = YE * (1 - k / 3) + (extra if k == 0 else 0.0), YE * (1 - (k + 1) / 3)
        hole = (-A.OPEN_HALF, A.OPEN_HALF, 0.0, hatch_t) if hatch else None

        def h(t):
            return ROOF_T + extra + LAP * (t - t_r) / (t_e - t_r)

        for a0, a1, t0, t1 in A.rect_minus((xa, xb_, t_r, t_e), hole):
            pts = [A.roof_point(a0, s * t1, h(t1)), A.roof_point(a1, s * t1, h(t1)), A.roof_point(a1, s * t0, h(t0)), A.roof_point(a0, s * t0, h(t0))]
            poly(b, [p + Vector((0, 0, z0)) for p in pts], mat, col, (0, 0, 1), (1, 0, 0))
            if abs(t1 - t_e) < 1e-6:
                h0 = -(A.EAVE_H + A.RAFTER) - (0.01 if extra else 0.0) if k == 0 else ROOF_T + extra
                riser = [A.roof_point(a0, s * t_e, h0), A.roof_point(a1, s * t_e, h0), A.roof_point(a1, s * t_e, h(t_e)), A.roof_point(a0, s * t_e, h(t_e))]
                poly(b, [p + Vector((0, 0, z0)) for p in riser], mat, riser_col, (0, s, 0), (1, 0, 0))

    def roof_part(hatch, suffix):
        beams = A.wall_posts("south", "south") if hatch else list(U)
        ra, rb = beams[A.REGION_1[0]], beams[A.REGION_1[1]]
        for name, xa, xb_ in (("roof_2", ra, rb), ("roof_3", rb, BAY / 2), ("roof_3", xl, ra)):
            b = kit.node(name + suffix, origin)
            for s in (-1, 1):
                for k in range(3):
                    col = wood_col(fresh_wood(rng), k + s + xa, ground=False)
                    band(b, xa, xb_, s, k, MAT, col, 0.0, hatch and k == 2 and name == "roof_2", dim(col, 0.9))
            if kit.end and name == "roof_2":
                # the gable
                top_e = z0 + A.EAVE_H + A.RAFTER + ROOF_T + LAP
                top_m = z0 + A.EAVE_H + A.RAFTER + RISE + ROOF_T
                for s in (-1, 1):
                    poly(b, [(xl, s * YE, z0), (xl, 0, z0), (xl, 0, top_m), (xl, s * YE, top_e)], MAT, wood(s), (-1, 0, 0), (0, 1, 0))
        b = kit.node("roof_tar" + suffix, origin)
        col = far_tar(0)
        xt = xl - TAR if kit.end else -BAY / 2
        for s in (-1, 1):
            for k in range(3):  # the same bands as the wood below it, so no wood shows through
                band(b, xt, BAY / 2, s, k, "tar_coat", col, TAR, hatch and k == 2, col)
        if kit.end:
            top_e = z0 + A.EAVE_H + A.RAFTER + ROOF_T + LAP + TAR
            top_m = z0 + A.EAVE_H + A.RAFTER + RISE + ROOF_T + TAR
            for s in (-1, 1):
                poly(b, [(xt, s * (YE + TAR), z0 - 0.01), (xt, 0, z0 - 0.01), (xt, 0, top_m), (xt, s * (YE + TAR), top_e)], "tar_coat", col, (-1, 0, 0), (0, 1, 0))

    roof_part(False, "")
    if kind == "mid":
        roof_part(True, A.DOOR)
    # entrances: the opening, the frame's faces, the leaf, the ramp
    if kind == "mid":
        b = kit.node("door_side")
        entrance(b, Vector((0.0, -YH - TAR, 0.0)), Vector((0, -1, 0)), Vector((1, 0, 0)), rng)
        b = kit.node("door_top", origin)
        ridge = z0 + A.EAVE_H + A.RAFTER + RISE + ROOF_T + 0.07 + TAR
        hx, hy = A.DOOR_W / 2, hatch_t - 0.25
        poly(b, [(-hx - 0.3, -hy - 0.3, ridge + 0.35), (hx + 0.3, -hy - 0.3, ridge + 0.35), (hx + 0.3, hy + 0.3, ridge + 0.35), (-hx - 0.3, hy + 0.3, ridge + 0.35)], MAT, wood(1), (0, 0, 1), (1, 0, 0))
        y1, y0 = -(hy + 0.3), -(hy + 0.3) - 2 * hy
        za = A.roof_point(0, y0, ROOF_T + LAP + TAR).z + z0 + 0.14
        zb = A.roof_point(0, y1, ROOF_T + TAR).z + z0 + 0.14
        poly(b, [(-hx, y0, za), (hx, y0, za), (hx, y1, zb), (-hx, y1, zb)], MAT, wood(2), (0, 0, 1), (1, 0, 0))
    else:
        b = kit.node("door_end")
        entrance(b, Vector((X_END - TAR, 0.0, 0.0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), rng)
    return kit


def entrance(b, at, out, along, rng):
    up = Vector((0, 0, 1))
    hw = A.DOOR_W / 2

    def P(a, z, d):
        return at + along * a + up * z + out * d

    col = wood_col(fresh_wood(rng), 5, ground=False)
    for s in (-1, 1):
        a0, a1 = sorted((s * hw, s * (hw + A.JAMB)))
        poly(b, [P(a0, Z1 - 0.15, 0.35), P(a1, Z1 - 0.15, 0.35), P(a1, Z1 + A.DOOR_H, 0.35), P(a0, Z1 + A.DOOR_H, 0.35)], MAT, col, out, up)
    poly(b, [P(-hw - A.JAMB, Z1 + A.DOOR_H, 0.36), P(hw + A.JAMB, Z1 + A.DOOR_H, 0.36), P(hw + A.JAMB, Z1 + A.DOOR_H + 0.32, 0.36), P(-hw - A.JAMB, Z1 + A.DOOR_H + 0.32, 0.36)], MAT, col, out, along)
    a0 = hw + A.JAMB + 0.05
    poly(b, [P(a0, Z1, 0.18), P(a0 + A.DOOR_W, Z1, 0.18), P(a0 + A.DOOR_W, Z1 + A.DOOR_H, 0.18), P(a0, Z1 + A.DOOR_H, 0.18)], MAT, wood_col(fresh_wood(rng), 6, ground=False), out, up)
    # the ramp: its planked top and the bank's two sides
    L = 4.6
    w = (A.DOOR_W + 0.2) / 2
    top = [P(-w, Z1, 0.3), P(w, Z1, 0.3), P(w, 0.0, 0.3 + L), P(-w, 0.0, 0.3 + L)]
    poly(b, top, MAT, wood_col(fresh_wood(rng), 7, ground=False), up + out * (Z1 / L), out)
    earth = col_mix(linear("earth"), linear("earth_light"), 0.4)
    for s in (-1, 1):
        poly(b, [P(s * w, Z1, 0.3), P(s * (w + 1.6), 0.0, 0.3), P(s * w, 0.0, 0.3 + L)], "soil", earth, along * s + up, None)


# ----- far stand-ins: the whole commanded ark ------------------------------------------------------


def far():
    """far_shell, far_floor, far_coat, far_gap, far_roof, far_roof_tar for the whole commanded ark
    (12 bays), centred on the ground. No design value is built into a node's place: far_floor's origin
    is its own top, far_gap's the walls' top, far_roof's and far_roof_tar's the roof's edge; the
    renderer puts each where the design has it (ark_build.py's docstring). Plank shading as bands of colour along the courses."""
    kit = Kit("far")
    rng = rng_for("ark_far")
    L = 12 * BAY / 2
    origin = (0.0, 0.0, 0.0)
    b = kit.node("far_shell", origin)

    def bands(bb, wall_pts, col_fn, mat, n=10):
        # wall_pts(t, z) -> point; t 0..1 along, z 0..1 up; n bands up the wall
        for k in range(n):
            z0, z1 = k / n, (k + 1) / n
            c = col_fn(k)
            poly(bb, [wall_pts(0, z0), wall_pts(1, z0), wall_pts(1, z1), wall_pts(0, z1)], mat, c, wall_pts.out, wall_pts.along)

    def wall(o, al, fn):
        fn.out, fn.along = o, al
        return fn

    def zz(z):
        return Z_SLEEPER + (HW - Z_SLEEPER) * z

    sides = [
        wall(Vector((0, -1, 0)), Vector((1, 0, 0)), lambda t, z: Vector((-L + 2 * L * t, -YH, zz(z)))),
        wall(Vector((0, 1, 0)), Vector((1, 0, 0)), lambda t, z: Vector((-L + 2 * L * t, YH, zz(z)))),
        wall(Vector((-1, 0, 0)), Vector((0, 1, 0)), lambda t, z: Vector((-L, -YH + 2 * YH * t, zz(z)))),
        wall(Vector((1, 0, 0)), Vector((0, 1, 0)), lambda t, z: Vector((L, -YH + 2 * YH * t, zz(z)))),
    ]
    tones = [wood_col(fresh_wood(rng), k)(Vector((0, 0, 3))) for k in range(10)]
    for w in sides:
        bands(b, w, lambda k: tones[k], MAT)
        inner = wall(-w.out, w.along, (lambda f, o: (lambda t, z: f(t, z) - o * PLANK_T))(w, w.out))
        bands(b, inner, lambda k: col_scale(tones[k], 0.85), MAT, n=1)
    poly(b, [(-L, -YH, HW), (L, -YH, HW), (L, -Y_IN, HW), (-L, -Y_IN, HW)], MAT, tones[2], (0, 0, 1), (1, 0, 0))
    poly(b, [(-L, Y_IN, HW), (L, Y_IN, HW), (L, YH, HW), (-L, YH, HW)], MAT, tones[3], (0, 0, 1), (1, 0, 0))
    poly(b, [(-L, -Y_IN, Z_BOTTOM), (L, -Y_IN, Z_BOTTOM), (L, Y_IN, Z_BOTTOM), (-L, Y_IN, Z_BOTTOM)], MAT, tones[6], (0, 0, 1), (1, 0, 0))
    z = A.deck_level(3, 3)
    b = kit.node("far_floor", (0.0, 0.0, z))  # its origin is its top: the renderer sets it at the design's top deck
    for k in range(8):
        y0, y1 = -Y_IN + 2 * Y_IN * k / 8, -Y_IN + 2 * Y_IN * (k + 1) / 8
        poly(b, [(-L + PLANK_T, y0, z), (L - PLANK_T, y0, z), (L - PLANK_T, y1, z), (-L + PLANK_T, y1, z)], MAT, wood_col(fresh_wood(rng), k, ground=False)(Vector((0, 0, 5))), (0, 0, 1), (1, 0, 0))
    b = kit.node("far_coat", origin)
    tcol = lambda p: far_tar(int(p.x) % 2)  # noqa: E731
    for w in sides:
        off = lambda f, o: (lambda t, z: f(t, z) + o * TAR)  # noqa: E731
        outer = wall(w.out, w.along, off(w, w.out))
        bands(b, outer, lambda k: far_tar(k, zz(k / 10), zz((k + 1) / 10)), "tar_coat")
    z0 = HW + GAP
    # the light gap: a dark band one cubit high on every side, its origin the walls' top; the renderer
    # scales it to the design's gap (and leaves it out while no gap is set)
    b = kit.node("far_gap", (0.0, 0.0, HW))
    dark = col_scale(linear("tar"), 0.6)
    for s in (-1, 1):
        poly(b, [(-L, s * YE, HW), (L, s * YE, HW), (L, s * YE, z0), (-L, s * YE, z0)], "void", dark, (0, s, 0), (1, 0, 0))
    for x in (-L, L):
        o = -1 if x < 0 else 1
        poly(b, [(x, -YE, HW), (x, YE, HW), (x, YE, z0), (x, -YE, z0)], "void", dark, (o, 0, 0), (0, 1, 0))
    # the roof, its origin the roof's edge (the walls' top plus the gap): set at the design's own
    b = kit.node("far_roof", (0.0, 0.0, z0))
    rtop = lambda y: z0 + A.EAVE_H + A.RAFTER + ROOF_T + RISE * (1 - abs(y) / YE)  # noqa: E731
    for s in (-1, 1):
        for k in range(5):
            ya, yb = s * YE * (1 - k / 5), s * YE * (1 - (k + 1) / 5)
            c = wood_col(fresh_wood(rng), k + s, ground=False)(Vector((0, 0, 5)))
            poly(b, [(-L, ya, rtop(ya)), (L, ya, rtop(ya)), (L, yb, rtop(yb)), (-L, yb, rtop(yb))], MAT, c, (0, 0, 1), (1, 0, 0))
        poly(b, [(-L, s * YE, z0), (L, s * YE, z0), (L, s * YE, rtop(YE)), (-L, s * YE, rtop(YE))], MAT, tones[4], (0, s, 0), (1, 0, 0))
    for x in (-L, L):
        o = -1 if x < 0 else 1
        poly(b, [(x, -YE, z0), (x, 0, z0), (x, 0, rtop(0)), (x, -YE, rtop(YE))], MAT, tones[5], (o, 0, 0), (0, 1, 0))
        poly(b, [(x, 0, z0), (x, YE, z0), (x, YE, rtop(YE)), (x, 0, rtop(0))], MAT, tones[5], (o, 0, 0), (0, 1, 0))
    b = kit.node("far_roof_tar", (0.0, 0.0, z0))
    for s in (-1, 1):
        for k in range(5):
            ya, yb = s * (YE + TAR) * (1 - k / 5), s * YE * (1 - (k + 1) / 5)
            c = tcol(Vector((k * 5.0 + s, 0, 20)))
            poly(b, [(-L - TAR, ya, rtop(ya) + TAR), (L + TAR, ya, rtop(ya) + TAR), (L + TAR, yb, rtop(yb) + TAR), (-L - TAR, yb, rtop(yb) + TAR)], "tar_coat", c, (0, 0, 1), (1, 0, 0))
        poly(b, [(-L - TAR, s * (YE + TAR), z0), (L + TAR, s * (YE + TAR), z0), (L + TAR, s * (YE + TAR), rtop(YE) + TAR), (-L - TAR, s * (YE + TAR), rtop(YE) + TAR)], "tar_coat", tcol(Vector((s, 0, 20))), (0, s, 0), (1, 0, 0))
    for x in (-L - TAR, L + TAR):
        o = -1 if x < 0 else 1
        for s in (-1, 1):
            poly(b, [(x, s * (YE + TAR), z0), (x, 0, z0), (x, 0, rtop(0) + TAR), (x, s * (YE + TAR), rtop(YE) + TAR)], "tar_coat", tcol(Vector((x, 0, 20))), (o, 0, 0), (0, 1, 0))
    return kit


__all__ = ["bay", "far", "END", "WOOD_END", "COURSES"]
