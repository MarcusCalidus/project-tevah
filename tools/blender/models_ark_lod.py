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
    # the blocks under the hull's edge: the full model's blocks (the same places), drawn with the faces
    # the camera reaches from the south (out and top; the end wall's also their south ends)
    lod_blocks(kit, b)
    # frame_2..4: the courses in bands; the plate with the last step. The uprights are left out: at
    # this distance they are not seen inside the walls. The entrance's bay (`_door`) leaves its opening.
    def frame_part(op, suffix):
        for name, c0, c1 in A.FRAME_STEPS:
            b = kit.node(name + suffix)
            if c1 == COURSES:
                for s in (-1, 1):
                    plate = A.border_fold(wood_col(fresh_wood(A.border_rng("plate", "south" if s < 0 else "north", 0)), s), not kit.end, True)
                    poly(b, [(xlo, s * Y_POST, HW), (BAY / 2, s * Y_POST, HW), (BAY / 2, s * Y_IN, HW), (xlo, s * Y_IN, HW)], MAT, plate, (0, 0, 1), (1, 0, 0))
            for wall in walls(kit):
                lo, hi = wall_span(kit, wall)
                if wall.side == "west":
                    band_wall(b, wall, lo, hi, c0, c1, 3, lambda k, *_z, c0=c0: wood_col(fresh_wood(rng), c0 + k), MAT, hole=hole_of(wall, op))
                else:
                    # a side wall's bands run on into the next bay: tone from wall and band, pattern
                    # from the distance to the bay border (A.border_fold), so neighbours meet alike
                    band_wall(b, wall, lo, hi, c0, c1, 3, lambda k, *_z, c0=c0, side=wall.side: A.border_fold(wood_col(fresh_wood(A.border_rng("band", side, c0 + k)), c0 + k), not kit.end, True), MAT, hole=hole_of(wall, op))

    frame_part(None, "")
    lod_corners(kit, "", False)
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
    lod_corners(kit, "", True)
    op = "south" if kind == "mid" else "west"
    frame_part(op, A.DOOR)
    lod_corners(kit, A.DOOR, False)
    tar_part(op, A.DOOR)
    lod_corners(kit, A.DOOR, True)
    if kind == "mid":
        # the seam's walls: in low detail the same bands as any middle bay (they draw no joints)
        frame_part(A.SEAM_OP, A.SEAM)
        tar_part(A.SEAM_OP, A.SEAM)
        for name, _c0, _c1 in A.TAR_IN_STEPS:  # the inside coat has no seam variant (no joints)
            kit.nodes.pop(name + A.SEAM, None)
            kit.origins.pop(name + A.SEAM, None)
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

    lip = A.LIP

    def band(b, xa, xb_, s, k, mat, col, extra, hatch, riser_col, end_x=None):
        t_e, t_r = YE * (1 - k / 3) + (lip + extra if k == 0 else 0.0), YE * (1 - (k + 1) / 3)
        hole = (-A.OPEN_HALF, A.OPEN_HALF, 0.0, hatch_t) if hatch else None
        face = lambda pts: [p + Vector((0, 0, z0)) for p in pts]  # noqa: E731
        hs = -0.012 if extra else 0.0  # the lip's underside (the coat's a hair below the wood's)

        def h(t):
            return ROOF_T + extra + LAP * (t - t_r) / (t_e - t_r)

        for a0, a1, t0, t1 in A.rect_minus((xa, xb_, t_r, t_e), hole):
            pts = [A.roof_point(a0, s * t1, h(t1)), A.roof_point(a1, s * t1, h(t1)), A.roof_point(a1, s * t0, h(t0)), A.roof_point(a0, s * t0, h(t0))]
            poly(b, face(pts), mat, col, (0, 0, 1), (1, 0, 0))
            if abs(t1 - t_e) < 1e-6:
                h0 = -A.FASCIA - (0.01 if extra else 0.0) if k == 0 else ROOF_T + extra
                riser = [A.roof_point(a0, s * t_e, h0), A.roof_point(a1, s * t_e, h0), A.roof_point(a1, s * t_e, h(t_e)), A.roof_point(a0, s * t_e, h(t_e))]
                poly(b, face(riser), mat, riser_col, (0, s, 0), (1, 0, 0))
                if k == 0 and s < 0:
                    # the eave's face under the lip (the lip's underside faces down, away from the
                    # middle zoom's camera, and the north eave faces away from it: neither is drawn)
                    ye = YE + extra
                    ea = max(a0, end_x) if end_x is not None else a0
                    poly(b, face([A.roof_point(ea, s * ye, -(A.EAVE_H + A.RAFTER) - 0.01), A.roof_point(a1, s * ye, -(A.EAVE_H + A.RAFTER) - 0.01), A.roof_point(a1, s * ye, hs), A.roof_point(ea, s * ye, hs)]), mat, dim(riser_col, 0.8), (0, s, 0), (1, 0, 0))
            if end_x is not None and abs(a0 - xa) < 1e-6:
                # the end's fascia and the lip's underside back to the gable at end_x
                poly(b, face([A.roof_point(a0, s * t1, -A.FASCIA), A.roof_point(a0, s * t0, -A.FASCIA), A.roof_point(a0, s * t0, h(t0)), A.roof_point(a0, s * t1, h(t1))]), mat, riser_col, (-1, 0, 0), (0, 1, 0))

    def roof_part(hatch, suffix):
        beams = A.wall_posts("south", "south") if hatch else list(U)
        ra, rb = beams[A.REGION_1[0]], beams[A.REGION_1[1]]
        xlip = xl - A.LIP if kit.end else xl
        for name, xa, xb_ in (("roof_2", ra, rb), ("roof_3", rb, BAY / 2), ("roof_3", xlip, ra)):
            b = kit.node(name + suffix, origin)
            for s in (-1, 1):
                for k in range(3):
                    col = wood_col(fresh_wood(rng), k + s + xa, ground=False)
                    band(b, xa, xb_, s, k, MAT, col, 0.0, hatch and k == 2 and name == "roof_2", dim(col, 0.9), xl if (kit.end and xa == xlip) else None)
            if kit.end and name == "roof_2":
                # the gable
                top_e = z0 + A.EAVE_H + A.RAFTER + ROOF_T + LAP
                top_m = z0 + A.EAVE_H + A.RAFTER + RISE + ROOF_T
                for s in (-1, 1):
                    poly(b, [(xl, s * YE, z0), (xl, 0, z0), (xl, 0, top_m), (xl, s * YE, top_e)], MAT, wood(s), (-1, 0, 0), (0, 1, 0))
        b = kit.node("roof_tar" + suffix, origin)
        col = far_tar(0)
        xt = xl - TAR if kit.end else -BAY / 2
        xtl = xt - A.LIP if kit.end else xt
        for s in (-1, 1):
            for k in range(3):  # the same bands as the wood below it, so no wood shows through
                band(b, xtl, BAY / 2, s, k, "tar_coat", col, TAR, hatch and k == 2, col, xt if kit.end else None)
        if kit.end:
            for s in (-1, 1):
                # the gable, from the gap's top to the lip's underside
                top_e = A.roof_point(xt, s * (YE + TAR), -0.012).z + z0
                top_m = A.roof_point(xt, 0, -0.012).z + z0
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


def lod_blocks(kit, b):
    """The blocks of A.hull_blocks on the south side and at the end, as their out and top faces."""
    rng = rng_for(kit.kind + "_blocks")
    for sgn in (-1, 1):
        # draw the same random numbers as the full model, so the blocks stand at the same places
        for i in (1, 4):
            x = U[i] + rng.uniform(-0.08, 0.08)
            half = A.BLOCK_L / 2 + rng.uniform(-0.06, 0.06)
            col = wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.55), 200 + i + 10 * sgn)
            if sgn < 0:
                yo = -(YH + A.BLOCK_OUT)
                poly(b, [(x - half, yo, 0), (x + half, yo, 0), (x + half, yo, Z_SLEEPER), (x - half, yo, Z_SLEEPER)], MAT, col, (0, -1, 0), (1, 0, 0))
                poly(b, [(x - half, yo, Z_SLEEPER), (x + half, yo, Z_SLEEPER), (x + half, -YH, Z_SLEEPER), (x - half, -YH, Z_SLEEPER)], MAT, col, (0, 0, 1), (1, 0, 0))
        if kit.end:
            col = wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.55), 230 + sgn)
            x0 = X_END - A.CORNER_OUT - 0.08
            yo = sgn * (YH + A.CORNER_OUT + 0.08)
            poly(b, [(x0, sgn * (YH - 0.5), 0), (x0, yo, 0), (x0, yo, Z_SLEEPER), (x0, sgn * (YH - 0.5), Z_SLEEPER)], MAT, col, (-1, 0, 0), (0, 1, 0))
            if sgn < 0:
                poly(b, [(x0, yo, 0), (X_END + 0.9, yo, 0), (X_END + 0.9, yo, Z_SLEEPER), (x0, yo, Z_SLEEPER)], MAT, col, (0, -1, 0), (1, 0, 0))
            y = sgn * YH / 2 + rng.uniform(-0.08, 0.08)
            col = wood_col(col_mix(fresh_wood(rng), linear("wood_weathered"), 0.55), 240 + sgn)
            half = A.BLOCK_L / 2
            xo = X_END - A.BLOCK_OUT
            poly(b, [(xo, y - half, 0), (xo, y + half, 0), (xo, y + half, Z_SLEEPER), (xo, y - half, Z_SLEEPER)], MAT, col, (-1, 0, 0), (0, 1, 0))
            poly(b, [(xo, y - half, 0), (X_END, y - half, 0), (X_END, y - half, Z_SLEEPER), (xo, y - half, Z_SLEEPER)], MAT, col, (0, -1, 0), (1, 0, 0))
            poly(b, [(xo, y - half, Z_SLEEPER), (X_END, y - half, Z_SLEEPER), (X_END, y + half, Z_SLEEPER), (xo, y + half, Z_SLEEPER)], MAT, col, (0, 0, 1), (1, 0, 0))


def lod_corners(kit, suffix, coat):
    """The corner timbers (coat False, in frame_2..4) or their coat (coat True, in tar_out_1..3) in
    low detail: per step, the faces the camera reaches from the south (the end face of both; the
    south face of the south one; the face of the north one toward the middle of the end wall)."""
    if not kit.end:
        return
    rng = rng_for(kit.kind + "_corners_lod")
    steps = A.TAR_OUT_STEPS if coat else A.FRAME_STEPS
    tone = col_mix(fresh_wood(rng), linear("wood"), 0.35)
    for name, c0, c1 in steps:
        b = kit.node(name + suffix)
        za = Z_SLEEPER if c0 == 0 else course_z(c0)[0]
        zb = HW if c1 == COURSES else course_z(c1 - 1)[1]
        off = TAR if coat else 0.0
        mat = "tar_coat" if coat else MAT
        for sgn in (-1, 1):
            x0, x1, y0, y1 = A.corner_box(sgn)
            xo, xi = x0 - off, x1 + off
            yo, yi = sgn * (YH + A.CORNER_OUT + off), sgn * (Y_IN - off)
            col = far_tar(1, Z_SLEEPER, HW) if coat else wood_col(tone, 300 + sgn)
            poly(b, [(xo, yi, za), (xo, yo, za), (xo, yo, zb), (xo, yi, zb)], mat, col, (-1, 0, 0), (0, 0, 1))
            if sgn < 0:
                poly(b, [(xo, yo, za), (xi, yo, za), (xi, yo, zb), (xo, yo, zb)], mat, col, (0, -1, 0), (0, 0, 1))
                poly(b, [(xi, -YH, za), (xi, yo, za), (xi, yo, zb), (xi, -YH, zb)], mat, dim(col, 0.9), (1, 0, 0), (0, 0, 1))
            else:
                poly(b, [(xo, yi, za), (X_END, yi, za), (X_END, yi, zb), (xo, yi, zb)], mat, dim(col, 0.9), (0, -1, 0), (0, 0, 1))
            if c1 == COURSES:
                poly(b, [(xo, yi, zb), (xi, yi, zb), (xi, yo, zb), (xo, yo, zb)], mat, col, (0, 0, 1), (1, 0, 0))


def entrance(b, at, out, along, rng):
    up = Vector((0, 0, 1))
    hw = A.DOOR_W / 2

    def P(a, z, d):
        return at + along * a + up * z + out * d

    col = wood_col(fresh_wood(rng), 5, ground=False)
    d = 0.02 + A.JAMB_D
    for s in (-1, 1):
        a0, a1 = sorted((s * hw, s * (hw + A.JAMB)))
        poly(b, [P(a0, 0.0, d), P(a1, 0.0, d), P(a1, Z1 + A.DOOR_H, d), P(a0, Z1 + A.DOOR_H, d)], MAT, col, out, up)
        ao = s * (hw + A.JAMB)
        poly(b, [P(ao, 0.0, 0.02), P(ao, 0.0, d), P(ao, Z1 + A.DOOR_H + A.LINTEL, d), P(ao, Z1 + A.DOOR_H + A.LINTEL, 0.02)], MAT, dim(col, 0.85), along * s, up)
    poly(b, [P(-hw - A.JAMB, Z1 + A.DOOR_H, d + 0.01), P(hw + A.JAMB, Z1 + A.DOOR_H, d + 0.01), P(hw + A.JAMB, Z1 + A.DOOR_H + A.LINTEL, d + 0.01), P(-hw - A.JAMB, Z1 + A.DOOR_H + A.LINTEL, d + 0.01)], MAT, col, out, along)
    poly(b, [P(-hw - A.JAMB, Z1 + A.DOOR_H + A.LINTEL, 0.02), P(hw + A.JAMB, Z1 + A.DOOR_H + A.LINTEL, 0.02), P(hw + A.JAMB, Z1 + A.DOOR_H + A.LINTEL, d + 0.01), P(-hw - A.JAMB, Z1 + A.DOOR_H + A.LINTEL, d + 0.01)], MAT, dim(col, 1.05), up, along)
    a0 = hw + A.JAMB + 0.05
    poly(b, [P(a0, Z1, 0.18), P(a0 + A.DOOR_W, Z1, 0.18), P(a0 + A.DOOR_W, Z1 + A.DOOR_H, 0.18), P(a0, Z1 + A.DOOR_H, 0.18)], MAT, wood_col(fresh_wood(rng), 6, ground=False), out, up)
    # the ramp: its planked top and the bank's two sides
    L = 4.6
    w = (A.DOOR_W + 0.2) / 2
    top = [P(-w, Z1, 0.3), P(w, Z1, 0.3), P(w, 0.0, 0.3 + L), P(-w, 0.0, 0.3 + L)]
    poly(b, top, MAT, wood_col(fresh_wood(rng), 7, ground=False), up + out * (Z1 / L), out)
    # the timbers along its edges: their tops
    e = A.RAMP_EDGE
    for s in (-1, 1):
        a0, a1 = sorted((s * w, s * (w + e)))
        poly(b, [P(a0, Z1 + 0.12, 0.3), P(a1, Z1 + 0.12, 0.3), P(a1, 0.08, 0.45 + L), P(a0, 0.08, 0.45 + L)], MAT, wood_col(fresh_wood(rng), 8 + s, ground=False), up + out * (Z1 / L), out)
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
    # the blocks under the hull's edge (their outer faces and tops, at the full model's places) and
    # the heavy corner timbers (their outer faces), as in the bays
    block = col_mix(tones[1], linear("wood_weathered"), 0.55)
    bx = [(-L + bb * BAY + BAY / 2 + U[i]) for bb in range(12) for i in (1, 4)]
    for sgn in (-1, 1):
        yo, yi = sgn * (YH + A.BLOCK_OUT), sgn * YH
        for x in bx:
            x0, x1 = x - A.BLOCK_L / 2, x + A.BLOCK_L / 2
            poly(b, [(x0, yo, 0), (x1, yo, 0), (x1, yo, Z_SLEEPER), (x0, yo, Z_SLEEPER)], MAT, block, (0, sgn, 0), (1, 0, 0))
            poly(b, [(x0, yo, Z_SLEEPER), (x1, yo, Z_SLEEPER), (x1, yi, Z_SLEEPER), (x0, yi, Z_SLEEPER)], MAT, block, (0, 0, 1), (1, 0, 0))
    for xe, o in ((-L, -1), (L, 1)):
        xo = xe + o * A.BLOCK_OUT
        for y in (-YH / 2, YH / 2):
            y0, y1 = y - A.BLOCK_L / 2, y + A.BLOCK_L / 2
            poly(b, [(xo, y0, 0), (xo, y1, 0), (xo, y1, Z_SLEEPER), (xo, y0, Z_SLEEPER)], MAT, block, (o, 0, 0), (0, 1, 0))
            poly(b, [(xo, y0, Z_SLEEPER), (xo, y1, Z_SLEEPER), (xe, y1, Z_SLEEPER), (xe, y0, Z_SLEEPER)], MAT, block, (0, 0, 1), (0, 1, 0))
        for sgn in (-1, 1):
            far_corner(b, xe, o, sgn, 0.0, MAT, tones[7], block)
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
    for xe, o in ((-L, -1), (L, 1)):
        for sgn in (-1, 1):
            far_corner(b, xe, o, sgn, TAR, "tar_coat", far_tar(3), None)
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
    far_roof(b, L, z0, 0.0, MAT, lambda k, s: wood_col(fresh_wood(rng), k + s, ground=False)(Vector((0, 0, 5))), tones[4], tones[5])
    b = kit.node("far_roof_tar", (0.0, 0.0, z0))
    far_roof(b, L, z0, TAR, "tar_coat", lambda k, s: tcol(Vector((k * 5.0 + s, 0, 20))), tcol(Vector((1, 0, 20))), tcol(Vector((L, 0, 20))))
    return kit


def far_corner(b, xe, o, sgn, off, mat, col, block_col):
    """A corner timber of the far shell (or its coat, `off` = TAR): the faces the camera can reach, and,
    with `block_col`, the block under it."""
    xo = xe + o * (A.CORNER_OUT + off)
    xi = xe - o * (PLANK_T + off)
    yo = sgn * (YH + A.CORNER_OUT + off)
    yi = sgn * (Y_IN - off)
    z0, z1 = Z_SLEEPER, HW
    poly(b, [(xo, yi, z0), (xo, yo, z0), (xo, yo, z1), (xo, yi, z1)], mat, col, (o, 0, 0), (0, 0, 1))
    poly(b, [(xo, yo, z0), (xi, yo, z0), (xi, yo, z1), (xo, yo, z1)], mat, col, (0, sgn, 0), (0, 0, 1))
    poly(b, [(xi, sgn * YH, z0), (xi, yo, z0), (xi, yo, z1), (xi, sgn * YH, z1)], mat, dim(col, 0.9), (-o, 0, 0), (0, 0, 1))
    poly(b, [(xo, yi, z0), (xe, yi, z0), (xe, yi, z1), (xo, yi, z1)], mat, dim(col, 0.9), (0, -sgn, 0), (0, 0, 1))
    poly(b, [(xo, yi, z1), (xi, yi, z1), (xi, yo, z1), (xo, yo, z1)], mat, col, (0, 0, 1), (1, 0, 0))
    if block_col is not None:
        bo, by = xo + o * 0.08, yo + sgn * 0.08
        poly(b, [(bo, sgn * YH, 0), (bo, by, 0), (bo, by, Z_SLEEPER), (bo, sgn * YH, Z_SLEEPER)], mat, block_col, (o, 0, 0), (0, 1, 0))
        poly(b, [(bo, by, 0), (xi - o * 0.6, by, 0), (xi - o * 0.6, by, Z_SLEEPER), (bo, by, Z_SLEEPER)], mat, block_col, (0, sgn, 0), (1, 0, 0))


def far_roof(b, L, z0, off, mat, course_col, edge_col, end_col):
    """The far roof (off 0) or its coat (off TAR): five bands down each slope, reaching out LIP over
    the light gap on every side, with the fascia, the lip's underside and the eave's face under it."""
    lip = A.LIP + off
    rtop = lambda y: z0 + A.EAVE_H + A.RAFTER + ROOF_T + off + RISE * (1 - abs(y) / YE)  # noqa: E731
    zf = z0 + A.EAVE_H + A.RAFTER - A.FASCIA - off  # the fascia's foot
    zs = z0 + A.EAVE_H + A.RAFTER - (0.012 if off else 0.0)  # the lip's underside
    xe = L + lip
    for s in (-1, 1):
        for k in range(5):
            ya = s * ((YE + lip) if k == 0 else YE * (1 - k / 5))
            yb = s * YE * (1 - (k + 1) / 5)
            poly(b, [(-xe, ya, rtop(ya)), (xe, ya, rtop(ya)), (xe, yb, rtop(yb)), (-xe, yb, rtop(yb))], mat, course_col(k, s), (0, 0, 1), (1, 0, 0))
        yl = s * (YE + lip)
        poly(b, [(-xe, yl, zf), (xe, yl, zf), (xe, yl, rtop(yl)), (-xe, yl, rtop(yl))], mat, edge_col, (0, s, 0), (1, 0, 0))
        poly(b, [(-xe, s * (YE + off), zs), (xe, s * (YE + off), zs), (xe, yl, zs), (-xe, yl, zs)], mat, dim(edge_col, 0.85), (0, 0, -1), (1, 0, 0))
        poly(b, [(-L - off, s * (YE + off), z0 - 0.01), (L + off, s * (YE + off), z0 - 0.01), (L + off, s * (YE + off), zs), (-L - off, s * (YE + off), zs)], mat, dim(edge_col, 0.8), (0, s, 0), (1, 0, 0))
    for x in (-xe, xe):
        o = -1 if x < 0 else 1
        xg = o * (L + off)
        for s in (-1, 1):
            yl = s * (YE + lip)
            poly(b, [(x, yl, zf), (x, 0, zf), (x, 0, rtop(0)), (x, yl, rtop(yl))], mat, end_col, (o, 0, 0), (0, 1, 0))
            poly(b, [(x, yl, zs), (x, 0, zs), (xg, 0, zs), (xg, yl, zs)], mat, dim(end_col, 0.85), (0, 0, -1), (0, 1, 0))
            poly(b, [(xg, s * (YE + off), z0 - 0.01), (xg, 0, z0 - 0.01), (xg, 0, zs), (xg, s * (YE + off), zs)], mat, dim(end_col, 0.8), (o, 0, 0), (0, 1, 0))


__all__ = ["bay", "far", "END", "WOOD_END", "COURSES"]
