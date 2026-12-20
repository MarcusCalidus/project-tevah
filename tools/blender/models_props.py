"""Tools as small props, and the tar: a seep's rim and skin, a heap of raw tar, a pot over a fire pit.

Tools are axes and adzes with plain metal heads and a mallet with a wooden head (CONTRIBUTING
section 4); no saw. Each is shown leaning or stuck at a slant, with head and handle in the plane of
the game's view (the y-z plane, the camera looking along +y), so that from the camera the head lies
along the handle and never makes a T or a cross. From the side (along x) a T would show; the game's
camera does not look from there.

Tools are built with the handle along +z from the origin and the head at the top, the blade toward
-y. Boiling tar is a game assumption (docs/history-notes.md, B2); the pot is too.
"""

import math

from tevah_lib import Builder, Matrix, Vector, col_mix, col_scale, fbm, linear, n3, path_line, ring_profile, rng_for

WOOD = linear("wood")
IRON = linear("iron")
EDGE = linear("iron_edge")


def handle(b, length, r0=0.018, r1=0.022, seed=0.0):
    pts = path_line((0, 0, 0), (0, 0, length), 5, bend=lambda t: (0, 0.012 * math.sin(math.pi * t), 0))

    def prof(i, s):
        r = r0 + (r1 - r0) * i / 5
        return [(math.cos(a) * r * 1.15, math.sin(a) * r) for a in [2 * math.pi * k / 7 for k in range(7)]]

    b.sweep(pts, prof, "wood_hewn", col_mix(WOOD, linear("wood_dark"), 0.3), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))


def axe_head_geom(b, at, blade_len=0.17, seed=0.0):
    """Axe head round the handle top: a short poll behind, the blade widening toward -y."""
    at = Vector(at)
    pts = path_line(at + Vector((0, 0.05, 0)), at + Vector((0, -blade_len, 0)), 4)

    def prof(i, s):
        t = i / 4
        th = 0.024 * (1 - t) + 0.004 * t
        hh = 0.03 + 0.05 * t ** 1.5
        return [(th, -hh), (th, hh), (-th, hh), (-th, -hh)]

    col = lambda i, k, p: EDGE if i == 4 else IRON
    b.sweep(pts, prof, "iron", col, cap0=True, cap1=True, smooth=False, up=(1, 0, 0))


def adze_head_geom(b, at, seed=0.0):
    """Adze head: a blade set across the handle line, curving down a little toward -y, edge along x."""
    at = Vector(at)
    pts = [at + Vector((0, 0.03, 0)), at + Vector((0, -0.05, -0.005)), at + Vector((0, -0.11, -0.025)), at + Vector((0, -0.15, -0.05))]

    def prof(i, s):
        t = i / 3
        wdt = 0.025 + 0.025 * t
        th = 0.02 * (1 - t) + 0.003 * t
        return [(-th, -wdt), (th, -wdt), (th, wdt), (-th, wdt)]

    col = lambda i, k, p: EDGE if i == 3 else IRON
    b.sweep(pts, prof, "iron", col, cap0=True, cap1=True, smooth=False, up=(0, 0, 1))


def axe(length=0.8):
    b = Builder()
    handle(b, length)
    axe_head_geom(b, (0, 0, length - 0.06))
    return b


def adze(length=0.65):
    b = Builder()
    handle(b, length)
    adze_head_geom(b, (0, 0, length - 0.03))
    return b


def axe_head():
    b = Builder()
    axe_head_geom(b, (0, 0, 0))
    return b


def adze_head():
    b = Builder()
    adze_head_geom(b, (0, 0, 0))
    return b


def mallet(length=0.55):
    """A wooden mallet: a short round head (along y, in the view plane) on a handle."""
    b = Builder()
    handle(b, length, 0.02, 0.024)
    top = Vector((0, 0, length))
    pts = path_line(top + Vector((0, 0.12, 0)), top + Vector((0, -0.12, 0)), 3)
    b.sweep(pts, ring_profile(lambda i, s: 0.065 + 0.004 * (i in (1, 2)), 9, 1.0, rough=0.04), "wood_hewn", col_mix(WOOD, linear("wood_light"), 0.4), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
    return b


def block_stump(b, centre, r, h, seed):
    from models_trees import bark_col, end_fan

    c = Vector(centre)
    pts = [c + Vector((0, 0, -0.05)), c + Vector((0.01, 0, h * 0.5)), c + Vector((0, 0.01, h))]
    rings = b.sweep(pts, ring_profile(lambda i, s: r * (1.05 - 0.05 * i), 10, seed, rough=0.08), "bark_conifer", bark_col(seed), cap0=False, cap1=False)
    end_fan(b, rings[-1][0], True, linear("wood_end"), col_mix(WOOD, linear("bark_red"), 0.3), pts[-1])


def place(tool, rot_x, anchor_local, anchor_world):
    m = Matrix.Rotation(rot_x, 4, "X")
    p = m @ Vector(anchor_local)
    return Matrix.Translation(Vector(anchor_world) - p) @ m


def tool_axe():
    """An axe driven into a chopping block, its handle rising toward the camera at a slant."""
    b = Builder()
    block_stump(b, (0, 0, 0), 0.28, 0.5, 3.0)
    L = 0.8
    m = place(axe(L), math.radians(62), (0, -0.17, L - 0.06), (0, 0.06, 0.45))
    b.merge(axe(L), m)
    return b


def leaning(tool_fn, length, rot_x, head_local, head_world, seed):
    """A tool leaning with its butt end on a log near the log's end. The log lies at a slant to the
    handle (not across it), so log and handle make a V near the log's end, not a T."""
    from models_trees import log

    b = Builder()
    m = place(tool_fn(length), rot_x, head_local, head_world)
    butt = m @ Vector((0, 0, 0))
    r = max(0.1, (butt.z - 0.02) / 2)
    d = Vector((math.cos(math.radians(32)), math.sin(math.radians(32)), 0))
    centre = Vector((butt.x, butt.y + 0.02, 0)) + d * 0.42
    a = centre - d * 0.6
    e = centre + d * 0.6
    log(b, (a.x, a.y, r - 0.02), (e.x, e.y, r - 0.02), r, r * 0.92, seed, sides=8, segs=2)
    b.merge(tool_fn(length), m)
    return b


def tool_adze():
    """An adze leaning on a log, blade on the ground, butt resting on the log near its end."""
    L = 0.65
    return leaning(adze, L, math.radians(122), (0, -0.1, L - 0.06), (0.05, -0.32, 0.03), 5.0)


def tool_mallet():
    """A mallet leaning on a log, its head on the ground, the handle up to the log near its end."""
    L = 0.55
    return leaning(mallet, L, math.radians(118), (0, 0, L), (-0.05, -0.27, 0.065), 7.0)


# ----- tar ------------------------------------------------------------------------------------------


def kidney(a, base, seed):
    """An irregular, not round, outline (no ring that could sit behind a head)."""
    return base * (1 + 0.28 * math.cos(2 * a + 0.6) + 0.12 * math.cos(3 * a + seed) + 0.08 * n3(Vector((math.cos(a), math.sin(a), 0)), 1.5, seed))


def tar_seep():
    """A tar seep: a crusted rim of dark earth round a sunken, glossy skin of tar with a few blisters."""
    rng = rng_for("tar_seep")
    b = Builder()
    R = 3.2
    seed = 2.0

    def height(x, y, rel, a):
        # the skin lies just above the ground (the terrain is not cut), the crusted rim higher
        rim = 0.14 * math.exp(-((rel - 0.6) / 0.17) ** 2)
        skin = 0.03 * max(0.0, 1 - rel / 0.5)
        edge = 1 - max(0.0, (rel - 0.85) / 0.15)
        return 0.015 + (rim + skin) * edge + 0.015 * fbm(Vector((x, y, 0)), 1.2, seed, 2) * edge

    def mat(c, rel):
        return "tar" if rel < 0.5 else "soil"

    def col(p, rel):
        if rel < 0.5:
            return col_mix(linear("tar"), linear("tar_sheen"), 0.3 + 0.3 * n3(p, 2.0, seed))
        crust = max(0.0, 1 - (rel - 0.5) / 0.35)
        c = col_mix(linear("earth"), linear("earth_light"), 0.5 + 0.5 * fbm(p, 1.0, seed + 1, 2))
        return col_mix(c, linear("tar_crust"), 0.85 * crust)

    b.patch((0, 0, 0), lambda a: kidney(a, R, seed), 8, 28, height, mat, col)
    for k in range(4):
        a = rng.uniform(0, 2 * math.pi)
        rr = rng.uniform(0.2, 0.9)
        p = Vector((math.cos(a) * rr * 1.2, math.sin(a) * rr * 0.8, 0.03))
        b.blob(p, (0.12, 0.1, 0.06), "tar", linear("tar_sheen"), subdiv=2, amp=0.1, seed=seed + k)
    return b


def tar_heap():
    """A heap of raw tar lumps, dull, dug from the seep."""
    rng = rng_for("tar_heap")
    b = Builder()
    b.blob((0, 0, 0.05), (1.0, 0.8, 0.5), "tar_raw", lambda p, d, r: col_mix(linear("tar"), linear("tar_crust"), 0.3 + 0.4 * (0.5 + 0.5 * n3(p, 2.5, 1.0))), subdiv=3, amp=0.22, freq=1.8, seed=1.0, cuts=[((0, 0, -1), 0.05)])
    for k in range(9):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0.7, 1.2)
        b.blob((math.cos(a) * r, math.sin(a) * r * 0.8, 0.05), (rng.uniform(0.12, 0.25),) * 2 + (rng.uniform(0.08, 0.16),), "tar_raw", col_mix(linear("tar"), linear("tar_crust"), rng.random() * 0.5), subdiv=1, amp=0.3, seed=k + 3, smooth=False, jitter=0.4, rng=rng)
    return b


def tar_pot_pit(pot_r=1.0):
    """A pot for boiling tar over a shallow pit: hearth stones in a horseshoe (open toward the camera
    for feeding the fire), three stones under the pot that it rests on, short pieces of firewood and
    embers under it, ash; tar in the pot.
    `pot_r` scales the pot's width (the building ground's pot is a little narrower: models_ark_gear.py)."""
    rng = rng_for("tar_pot_pit")
    b = Builder()
    # shallow pit with ash
    b.patch((0, 0, 0), lambda a: 1.1 + 0.1 * math.cos(2 * a), 4, 18, lambda x, y, rel, a: -0.12 * (1 - rel ** 2) + 0.03 * max(0.0, rel - 0.75) * 4 * (1 - rel), lambda c, rel: "ash" if rel < 0.8 else "soil",
            lambda p, rel: col_mix(linear("ash"), linear("charcoal"), 0.5 + 0.4 * n3(p, 3.0, 1)) if rel < 0.8 else linear("earth"))
    # hearth stones in a horseshoe, open toward -y
    for k in range(7):
        ang = math.radians(-10 + 220 * k / 6) + rng.uniform(-0.08, 0.08)
        x, y = math.cos(ang) * 0.8, math.sin(ang) * 0.8
        b.blob((x, y, 0.08), (rng.uniform(0.16, 0.24), rng.uniform(0.14, 0.2), rng.uniform(0.13, 0.2)), "rock", col_mix(linear("stone_dark"), linear("stone"), rng.random()), subdiv=2, amp=0.2, seed=k, cuts=[((0, 0, -1), 0.4)])
    # a low ring of five sooted stones under the pot's belly, so that it rests on them over the fire
    # (step 26f, round 3: it hung 0.3 m over the pit's floor on nothing), wide and low so that none
    # reads as a leg, with gaps between them for the firewood
    for k in range(5):
        ang = math.radians(90 + 72 * k + 8)
        x, y = math.cos(ang) * 0.38 * pot_r, math.sin(ang) * 0.38 * pot_r
        b.blob((x, y, 0.08), (0.17, 0.15, 0.19), "rock", col_mix(linear("stone_dark"), linear("charcoal"), 0.3 + 0.2 * rng.random()), subdiv=2, amp=0.18, seed=11 + k, rot=Matrix.Rotation(ang, 3, "Z"))
    # Short pieces of firewood burning down under the pot (step 26f, round 3): three stubs pushed in
    # through three of the gaps between the stones under the pot, each pointing at the middle, apart from one another (no
    # rack, no cross, none standing), lying on the ground as the map draws it (the map sets the gear
    # 0.04 m into it: render/ark.ts `buildGear`; the pit's hollow lies under it), and embers between, all well inside the
    # ring of hearth stones, so that no stick reaches past a stone or behind a boiler. Until then three
    # long sticks lay parallel under the pot and out past the stones.
    for k, ln in enumerate((0.3, 0.27, 0.25)):
        ang = math.radians(90 + 36 + 72 * (2 * k) + 8)
        c, s_ = math.cos(ang), math.sin(ang)
        r0, r1 = 0.16, 0.16 + ln
        rad = 0.032
        pts = [Vector((c * r, s_ * r, 0.04 + rad)) for r in (r0, (r0 + r1) / 2, r1)]
        b.sweep(pts, ring_profile(lambda i, s: rad, 5, k, rough=0.1), "bark_conifer", col_mix(linear("bark"), linear("charcoal"), 0.55 + 0.15 * k), cap0=True, cap1=True, cap_mat="wood_end", cap_col=col_mix(linear("charcoal"), linear("wood_end"), 0.3))
    for k in range(7):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(0.05, 0.4)
        x, y = math.cos(a) * r, math.sin(a) * r
        b.blob((x, y, 0.045), (0.05, 0.04, 0.025), "ash", col_mix(linear("charcoal"), linear("tar_crust"), rng.random() * 0.4), subdiv=1, amp=0.3, seed=20 + k, smooth=False)
    # the pot: round-bellied clay pot with a wide mouth and a thick lip, tar inside
    prof = [(0.0, 0.18), (0.22, 0.2), (0.42, 0.32), (0.5, 0.5), (0.48, 0.66), (0.4, 0.78), (0.42, 0.82), (0.45, 0.85), (0.4, 0.86), (0.36, 0.78), (0.34, 0.72)]
    prof = [(r * pot_r, z) for r, z in prof]
    b.lathe(prof, 16, "pottery", lambda j, k, p: col_mix(linear("clay_pot"), linear("charcoal"), max(0.0, 0.6 - (p.z - 0.2) * 1.2)), center=(0, 0, 0), wobble=0.025, seed=3.0)
    b.patch((0, 0, 0.72), lambda a: 0.345 * pot_r, 2, 16, lambda x, y, rel, a: 0.0, lambda c, rel: "tar", lambda p, rel: linear("tar_sheen"))
    return b


MODELS = [
    ("tool_axe", "Axe with a metal head driven into a chopping block at a slant", tool_axe),
    ("tool_adze", "Adze with a metal head leaning on a log", tool_adze),
    ("tool_mallet", "Wooden mallet leaning on a log", tool_mallet),
    ("tar_seep", "Tar seep: crusted rim and glossy skin of tar, irregular outline", tar_seep),
    ("tar_heap", "Heap of raw tar lumps", tar_heap),
    ("tar_pot_pit", "Clay pot for boiling tar on hearth stones over a shallow fire pit", tar_pot_pit),
]

CATEGORY = {name: "prop" for name, _d, _f in MODELS}
