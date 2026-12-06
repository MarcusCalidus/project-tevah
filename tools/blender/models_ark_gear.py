"""The gear of the building ground beside the ark, single models the renderer places by the hull.

  ark_scaffold_1..4  a section of staging: a platform on four poles at its corners (2.8 m a level),
                     and a ramp of planks up to it from the platform one level lower (section 1: from
                     the ground). Sections set 10 m apart along the hull, in order, make one climbing
                     way: section k's ramp starts at section k-1's platform. The ramp runs toward +X.
                     Place them so that no pole stands higher than the wall beside it.
  ark_climb_pole     a notched pole leaning at a slant, a quick way up to a low platform
  ark_beam_stack     long hewn beams stacked on two bearers, their ends showing
  ark_plank_stack    long planks stacked flat
  ark_tar_pot        a pot of tar on hearth stones over a fire pit, a stirring pole leaning in it
  ark_chips          a heap of chips from hewing
  ark_hewing         a log on two trestles, hewn square along half its length, chips beneath

Section 3 of CONTRIBUTING: poles stand only at the ends of the bearers they carry, bearers are no
longer than the deck or ramp is wide (nothing sticks out to make a cross from above), the one brace of
a tall section runs the same way on the front and the back (they never cross, from any side), no
ladder (the ramps and the notched pole take its place), no rope hangs from a beam (there is no lifting
gear: people carry), no band round a stack, and the planks of a ramp run along its slope.
"""

import math

from mathutils import Matrix, Vector

import models_ark as A
import models_props
from models_buildings import beam
from palette import linear
from tevah_lib import Builder, chamfer_profile, col_mix, n3, path_line, ring_profile, rng_for

LEVEL = 2.8
PLAT_X, PLAT_Y = 3.6, 1.6
RUN = 6.4
POLE_R = 0.09


def pole(b, p0, p1, rng, r=POLE_R):
    """A round pole of a young trunk, its bark stripped, slightly crooked."""
    seed = rng.random() * 10
    pts = path_line(p0, p1, 5, bend=lambda t: (0.03 * math.sin(t * 3 + seed), 0.03 * math.cos(t * 2 + seed), 0))
    col = col_mix(linear("wood_weathered"), linear("wood"), 0.2 + 0.5 * rng.random())
    b.sweep(pts, ring_profile(lambda i, s: r * (1 - 0.12 * i / 5), 6, seed, rough=0.08), "bark_conifer", col, cap0=False, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))


def fresh(rng):
    return A.fresh_wood(rng)


def planks_along(b, p0, p1, width, n, rng, thick=0.06):
    """n planks side by side from p0 to p1 (their centre line), across `width`, laid along p0 -> p1."""
    p0, p1 = Vector(p0), Vector(p1)
    d = (p1 - p0).normalized()
    side = d.cross(Vector((0, 0, 1))).normalized()
    w = width / n
    for k in range(n):
        off = side * (-width / 2 + (k + 0.5) * w)
        A.obox(b, p0 + off, p1 + off, w - 0.02, thick, A.wood_col(fresh(rng), k, ground=False))


def scaffold(k):
    def make():
        rng = rng_for(f"ark_scaffold_{k}")
        b = Builder()
        h = LEVEL * k
        hx, hy = PLAT_X / 2, PLAT_Y / 2
        top_pole = h - 0.06 - 0.18
        for sx in (-1, 1):
            for sy in (-1, 1):
                pole(b, (sx * (hx - 0.08), sy * (hy - 0.08), -0.3), (sx * (hx - 0.08), sy * (hy - 0.08), top_pole), rng)
            # a bearer across on each pair of poles, as long as the platform is deep
            A.obox(b, (sx * (hx - 0.08), -hy, top_pole + 0.09), (sx * (hx - 0.08), hy, top_pole + 0.09), 0.16, 0.18, A.wood_col(fresh(rng), sx, ground=False))
        planks_along(b, (-hx, 0, h - 0.03), (hx, 0, h - 0.03), PLAT_Y, 4, rng)
        if k >= 2:
            # one brace on the front and one on the back, rising the way the ramps rise: no two
            # diagonals of the staging ever cross, not even in their shadows
            for sy in (-1, 1):
                y = sy * (hy - 0.08) + sy * 0.09
                pole(b, (-(hx - 0.08), y, 0.25), ((hx - 0.08), y, top_pole - 0.2), rng, r=0.055)
        # the ramp from one level lower, toward +X, as wide as the platform (it joins it in a straight
        # band, not a T), ending on this platform's west bearer
        x0, z0 = -hx - RUN, h - LEVEL
        x1, z1 = -hx, h
        planks_along(b, (x0, 0, z0 + 0.03), (x1, 0, z1 - 0.03), PLAT_Y, 4, rng)
        for sy in (-1, 1):
            A.obox(b, (x0, sy * (PLAT_Y / 2 - 0.15), z0 - 0.06), (x1, sy * (PLAT_Y / 2 - 0.15), z1 - 0.13), 0.12, 0.16, A.wood_col(fresh(rng), 5 + sy, ground=False))
        # its support at mid-run: a pair of poles under a bearer as wide as the ramp
        xm = (x0 + x1) / 2
        zm = (z0 + z1) / 2 - 0.25
        for sy in (-1, 1):
            pole(b, (xm, sy * (PLAT_Y / 2 - 0.08), -0.3), (xm, sy * (PLAT_Y / 2 - 0.08), zm - 0.09), rng, r=0.065)
        A.obox(b, (xm, -PLAT_Y / 2, zm), (xm, PLAT_Y / 2, zm), 0.16, 0.18, A.wood_col(fresh(rng), 9, ground=False))
        return b

    return make


def climb_pole():
    """A heavy pole leaning at a slant with steps cut into its top face (no rungs, nothing across)."""
    rng = rng_for("ark_climb_pole")
    b = Builder()
    foot = Vector((-1.2, 0, 0))
    head = Vector((0.0, 0, LEVEL + 0.2))
    A.obox(b, foot, head, 0.24, 0.22, A.wood_col(fresh(rng), 1), up=(-1, 0, 1))
    d = (head - foot).normalized()
    up = Vector((-1, 0, 1)).normalized()
    up = (up - d * up.dot(d)).normalized()
    n = 8
    for i in range(1, n):
        p = foot + (head - foot) * (i / n) + up * 0.12
        # a step: a small level shelf cut into the pole, as wide as the pole
        A.abox(b, (p.x - 0.09, -0.12, p.z - 0.02), (p.x + 0.09, 0.12, p.z + 0.03), 1, col_mix(linear("wood_end"), linear("wood_light"), 0.5), ends=False)
    return b


def beam_stack():
    rng = rng_for("ark_beam_stack")
    b = Builder()
    L, s = 9.0, 0.34
    for x in (-L / 2 + 1.0, L / 2 - 1.0):
        beam(b, (x, -0.68, 0.09), (x, 0.68, 0.09), 0.2, 0.18, linear("wood_weathered"), x, segs=1)
    z = 0.18 + s / 2
    for row, count in enumerate((4, 3, 2)):
        for j in range(count):
            y = -(count - 1) * s / 2 + j * s
            dx = rng.uniform(-0.25, 0.25)
            beam(b, (-L / 2 + dx, y, z), (L / 2 + dx, y + rng.uniform(-0.02, 0.02), z), s - 0.02, s - 0.02, A.fresh_wood(rng), row * 4 + j, sag=0.015)
        z += s
    return b


def plank_stack():
    rng = rng_for("ark_plank_stack")
    b = Builder()
    L, pw, pt = 6.0, 0.45, 0.1
    for x in (-L / 2 + 0.8, L / 2 - 0.8):
        beam(b, (x, -0.47, 0.08), (x, 0.47, 0.08), 0.18, 0.16, linear("wood_weathered"), x, segs=1)
    for ci, y in enumerate((-0.235, 0.235)):
        z = 0.16 + pt / 2
        for k in range(9 - ci * 2):
            dx = rng.uniform(-0.2, 0.2)
            beam(b, (-L / 2 + dx, y, z), (L / 2 + dx, y, z), pw - 0.02, pt - 0.005, A.fresh_wood(rng), ci * 20 + k, segs=2)
            z += pt
    return b


def tar_pot():
    b = models_props.tar_pot_pit()
    rng = rng_for("ark_tar_pot")
    # the stirring pole leans in the pot, at a slant, in the plane of the camera's view
    A.obox(b, (0.05, 0.05, 0.4), (-0.25, -1.2, 2.1), 0.06, 0.06, A.wood_col(A.fresh_wood(rng), 2, ground=False), up=(0, 1, 1))
    return b


def chips():
    rng = rng_for("ark_chips")
    b = Builder()
    pale = lambda p, d, r: col_mix(linear("wood_end"), linear("wood"), 0.35 + 0.3 * n3(p, 3.0, 1.0))  # noqa: E731
    b.blob((0, 0, 0.0), (1.4, 1.0, 0.28), "wood_adzed", pale, subdiv=3, amp=0.25, freq=1.6, seed=2.0, cuts=[((0, 0, -1), 0.0)])
    for k in range(70):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0, 1.0) ** 0.6
        x, y = math.cos(a) * r * 1.6, math.sin(a) * r * 1.2
        z = 0.28 * max(0.0, 1 - (x / 1.4) ** 2 - (y / 1.0) ** 2) ** 0.5 + 0.01
        s = rng.uniform(0.05, 0.11)
        rot = Matrix.Rotation(rng.uniform(0, math.pi), 3, "Z")
        c = Vector((x, y, z))
        col = col_mix(linear("wood_end"), linear("wood_light"), rng.random())
        pts = [c + rot @ Vector(q) for q in ((-s, -s * 0.6, 0), (s, -s * 0.6, 0), (s, s * 0.6, 0.012), (-s, s * 0.6, 0.012))]
        A.poly(b, pts, "wood_adzed", col, (0, 0, 1), rot @ Vector((1, 0, 0)))
    return b


def hewing():
    """A log on two trestles: its west half still round in its bark, its east half hewn square."""
    rng = rng_for("ark_hewing")
    b = Builder()
    from models_buildings import trestle

    for x in (-2.2, 2.2):
        t = trestle()
        b.merge(t, Matrix.Translation((x, 0, 0)))
    z = 0.8 + 0.07 + 0.3
    # round half
    pts = path_line((-3.6, 0, z), (0.0, 0, z), 6)
    b.sweep(pts, ring_profile(lambda i, s: 0.32, 9, 1.0, rough=0.06), "bark_conifer", linear("bark"), cap0=True, cap1=False, cap_mat="wood_end", cap_col=linear("wood_end"))
    # hewn half: square, its end showing the grain
    A.abox(b, (0.0, -0.27, z - 0.27), (3.6, 0.27, z + 0.27), 0, A.wood_col(A.fresh_wood(rng), 3, ground=False))
    c = chips()
    b.merge(c, Matrix.Translation((1.2, -0.8, 0)) @ Matrix.Diagonal((0.8, 0.8, 0.7, 1)))
    return b


MODELS = [
    ("ark_scaffold_1", "Staging beside the ark: a platform on four corner poles 2.8 m up, a ramp of planks to it from the ground", scaffold(1)),
    ("ark_scaffold_2", "Staging beside the ark: a platform 5.6 m up, a ramp to it from the level below, one brace a side", scaffold(2)),
    ("ark_scaffold_3", "Staging beside the ark: a platform 8.4 m up, a ramp to it from the level below, one brace a side", scaffold(3)),
    ("ark_scaffold_4", "Staging beside the ark: a platform 11.2 m up, a ramp to it from the level below, one brace a side", scaffold(4)),
    ("ark_climb_pole", "A notched climbing pole leaning at a slant", climb_pole),
    ("ark_beam_stack", "Long hewn beams stacked on two bearers, ends showing", beam_stack),
    ("ark_plank_stack", "Long planks stacked flat on two bearers", plank_stack),
    ("ark_tar_pot", "A pot of tar over a fire pit with a stirring pole leaning in it", tar_pot),
    ("ark_chips", "A heap of chips from hewing", chips),
    ("ark_hewing", "A log on two trestles, half hewn square, chips beneath", hewing),
]

CATEGORY = {name: "ark_gear" for name, _d, _f in MODELS}

__all__ = ["MODELS", "CATEGORY", "chamfer_profile"]
