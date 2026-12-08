"""The title screen's backdrop: the ark under construction at evening, rendered with Cycles.

Its output is the title's backdrop, assets/textures/title/title_backdrop.webp (decisions 185 to 189
and 199: candidate B, the view along the hull, the sheep kept as a game assumption, the entrance at
the lowest deck). The sheep are built by tools/blender/title_sheep.py, the second script of this
picture.

The shipped picture was rendered on 2026-12-07 with the models as they were then. A run today uses
today's models, so it will not reproduce that file bit for bit; a new render replaces the picture
only with the maintainer's yes. The picture shows the family's figures as they were on 2026-12-07
(the women with head cloths), before the figures' look was changed on 2026-12-08; whether it is
rendered again with the new figures is the maintainer's to say. The script therefore never writes into assets/: its output is a PNG
under tools/out/ (git-ignored), and the step to the WebP is done by hand:

    blender --background --factory-startup --python-exit-code 1 \
        --python tools/blender/title_scene.py -- [--preview] [--out PATH]
        [--samples N] [--res WxH] [--no-scatter] [--border x0,y0,x1,y1] [--blend PATH]

    (the chosen render, "candidate B" of 2026-12-07, was made at the default 2560 x 1440 and scaled
     to a WebP of 1920 x 1080; the exact sample count and WebP settings of that run are not on record)

Default output: tools/out/title/final.png (and an .exr beside it). Options: --preview (960 x 540, 48
samples, fewer grass strands), --res WxH, --samples N, --border (render a crop of the frame, fractions
with y from the top, for checking details enlarged), --no-scatter (no grass, scrub or stones: fast
layout checks), --blend PATH (save the scene). The script prints where each person and the main
parts of the ark land in the frame.

What it reads from assets/: the models in assets/models/ (the ark's kit and the gear of the
building ground, the family's figures with their clips and props, the home, the conifers, plants
and rocks) and the texture sets in assets/textures/ (with the plant and needle cards), each on record
in assets/manifest.json. It reads no sky image: the sky is Blender's physical sky node. Everything in
the picture is the project's own model or a surface on record; the sheep are built from simple forms
by title_sheep.py. Every colour comes from tools/blender/palette.py (the game's one palette); light
and haze only move a colour along its ramp.

The picture (ark coordinates: +X east along the ark, +Y north, metres):
  the ark's south wall runs from the right edge, near and large, to the middle of the frame. The
  frame stands to its fourth step in the western bays and to its third in the eastern ones (the
  game's order: the last step goes from the west), so the near wall is still going up with the
  frame's posts above the planking; the entrance in the middle bay has its ramp of earth. Staging of
  the kit (levels 1 and 2, one climbing way) stands along the near wall, lower than the wall.
  At the ark: Noah on the staging with a wooden mallet, Shem hewing a beam with an adze, Ham with a
  hewn beam on one shoulder, Japheth dragging a log on a rope. At the home (left of the work ground):
  Noah's wife at the oven, Shem's wife carrying a water jar, Ham's wife sitting, Japheth's wife at the
  grinding stone. A few sheep graze in the near grass.
  The sun is low in the south-west, out of the picture on the left; every shadow falls to the
  north-east. Haze is laid over the land by distance (no light shafts); the sky is a physical sky
  without its sun disc.
"""

import math
import os
import random
import sys

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import glb_io  # noqa: E402
import models_ark as A  # noqa: E402
import models_props  # noqa: E402
import preview as pv  # noqa: E402
import preview_ark as pa  # noqa: E402
import tevah_lib as T  # noqa: E402
from models_buildings import beam as hewn_beam  # noqa: E402
from palette import linear  # noqa: E402

# ----- options -------------------------------------------------------------------------------------

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    if name in ARGS:
        i = ARGS.index(name)
        if i + 1 < len(ARGS) and not ARGS[i + 1].startswith("--"):
            return ARGS[i + 1]
        return True
    return default


PREVIEW = bool(opt("--preview", False))
OUT = opt("--out", os.path.join(REPO, "tools", "out", "title", "final.png"))
SAMPLES = int(opt("--samples", 48 if PREVIEW else 512))
RES = tuple(int(v) for v in opt("--res", "960x540" if PREVIEW else "2560x1440").split("x"))
SCATTER = not opt("--no-scatter", False)
BLEND = opt("--blend", None)
BORDER = opt("--border", None)  # x0,y0,x1,y1 as fractions of the frame, y from the top

# The render never lands in assets/: the picture there is the one the maintainer chose (see above).
if os.path.abspath(OUT).startswith(os.path.join(REPO, "assets") + os.sep):
    sys.exit("title_scene.py: --out must not point into assets/; render under tools/out/ and replace the picture only with the maintainer's yes")

# ----- the light ------------------------------------------------------------------------------------

SUN_AZ = math.radians(285.0)  # where the sun stands, as a math angle from +X (south, behind the camera on the left)
SUN_EL = math.radians(8.0)
SUN_DIR = Vector((math.cos(SUN_EL) * math.cos(SUN_AZ), math.cos(SUN_EL) * math.sin(SUN_AZ), math.sin(SUN_EL)))

# ----- the layout -----------------------------------------------------------------------------------
# Candidate B: the camera on a low hillside south-east of the ark's east end, looking west along the
# hull: the near end (end wall, corner timber, the open top of the bays still going up) at the right,
# the long south side running into the haze to the middle of the frame.

CAM_XY = (114.0, -44.0)
CAM_Z = 7.5
CAM_TARGET = (-60.0, 20.0, -16.0)
LENS = 30.0
KNOLL = 0.0


def scr(xs, d):
    """The ground point that stands at x = xs of the frame (0 left, 1 right) at distance d."""
    a0 = math.atan2(CAM_TARGET[1] - CAM_XY[1], CAM_TARGET[0] - CAM_XY[0])
    a = a0 - math.atan((xs - 0.5) * 2.0 * 18.0 / LENS)
    return CAM_XY[0] + d * math.cos(a), CAM_XY[1] + d * math.sin(a)


def facing(frm, to):
    return math.degrees(math.atan2(to[1] - frm[1], to[0] - frm[0]))


HOME_XY = scr(0.875, 36.0)
HOME_YAW = math.radians(facing(HOME_XY, CAM_XY) + 90.0 - 22.0)  # its yard opens toward the camera

NOAH_AT = (57.0, -11.95)  # Noah at the foot of the south wall near the corner, facing it
_shem = scr(0.575, 21.0)
SHEM_LOG = (_shem[0], _shem[1], facing(CAM_XY, _shem) + 90.0 + 12.0)
_ham = scr(0.475, 26.0)
HAM = (_ham[0], _ham[1], facing(CAM_XY, _ham) - 72.0)  # walking to the right, across the view
PILE1 = scr(0.45, 48.0)
_jap = scr(0.375, 42.0)
JAPHETH = (_jap[0], _jap[1], facing(_jap, PILE1))
SHEM_WIFE = scr(0.665, 28.0)
CHIP_SPOTS = [(SHEM_LOG[0], SHEM_LOG[1], 6.0), (SHEM_LOG[0] - 4.0, SHEM_LOG[1] + 3.0, 4.0), (70.0, -15.0, 6.0),
              (62.0, -14.0, 4.0), (scr(0.6, 34.0)[0], scr(0.6, 34.0)[1], 3.5), (40.0, -15.0, 4.0)]
SAW_FREE = True  # (no saw anywhere: beams are hewn)
FOREGROUND = [
    (0.95, 0.95, "scrub_a", 1.0),
    (0.99, 0.88, "scrub_c", 0.9),
    (0.86, 0.99, "pebbles_b", 1.2),
    (0.6, 0.98, "fern_a", 0.9),
]
FRAME_TREES = []
# (kind, x and y in the frame, facing in degrees, pose, seed, head turn)
SHEEP = [
    ("ewe", 0.3, 0.84, 200.0, "graze", 1, 0.0),
    ("lamb", 0.33, 0.87, 150.0, "stand", 2, 20.0),
    ("ewe", 0.36, 0.83, 240.0, "graze", 3, 0.0),
    ("ewe", 0.275, 0.9, 300.0, "stand", 4, -15.0),
    ("lamb", 0.38, 0.89, 20.0, "graze", 5, 0.0),
]


def gear_list():
    """The building ground's stores: log piles (each log showing one end), stacks of beams and of
    planks, at different distances, never in a row and never against the hull."""
    out = []
    for xs, d, name, turn in ((0.465, 44.0, "log_pile", 15.0), (0.53, 72.0, "log_pile", -20.0), (0.43, 104.0, "log_pile", 5.0),
                              (0.625, 36.0, "ark_beam_stack", 0.0), (0.5, 62.0, "beam_stack", 30.0), (0.555, 92.0, "ark_plank_stack", -8.0),
                              (0.47, 130.0, "ark_beam_stack", 12.0), (0.69, 52.0, "plank_stack", 75.0)):
        x, y = scr(xs, d)
        out.append((name, x, y, facing(CAM_XY, (x, y)) + 90.0 + turn))
    return out


GEAR = gear_list()


def home_pt(lx, ly):
    v = Matrix.Rotation(HOME_YAW, 4, "Z") @ Vector((lx, ly, 0))
    return HOME_XY[0] + v.x, HOME_XY[1] + v.y


# ----- noise in numpy --------------------------------------------------------------------------------


def _hash(ix, iy, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + int(seed) * 1013904223) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF).astype(np.float64) / float(0xFFFFFF)


def vnoise(x, y, seed=0):
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    ux, uy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    ix, iy = ix.astype(np.int64), iy.astype(np.int64)
    a = _hash(ix, iy, seed)
    b = _hash(ix + 1, iy, seed)
    c = _hash(ix, iy + 1, seed)
    d = _hash(ix + 1, iy + 1, seed)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def fbm(x, y, octaves=4, seed=0, lac=2.03, gain=0.5):
    v, amp, f, tot = 0.0, 1.0, 1.0, 0.0
    for k in range(octaves):
        v = v + amp * vnoise(x * f, y * f, seed + 17 * k)
        tot += amp
        f *= lac
        amp *= gain
    return v / tot


def ridged(x, y, octaves=5, seed=0):
    v, amp, f, tot = 0.0, 1.0, 1.0, 0.0
    for k in range(octaves):
        n = 1.0 - np.abs(2.0 * vnoise(x * f, y * f, seed + 31 * k) - 1.0)
        v = v + amp * n * n
        tot += amp
        f *= 2.1
        amp *= 0.5
    return v / tot


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ----- the land -------------------------------------------------------------------------------------


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0.0, 1.0)
    return np.hypot(px - (ax + t * dx), py - (ay + t * dy))


def flat_weight(x, y):
    """1 where the ground is levelled (the building ground, the home), 0 where it rolls freely."""
    # the building ground along the ark's south side and round the ark
    ex = np.maximum(np.maximum(-75.0 - x, x - 118.0), 0.0)
    ey = np.maximum(np.maximum(-60.0 - y, y - 16.0), 0.0)
    d_site = np.hypot(ex, ey)
    w = 1.0 - sstep(4.0, 30.0, d_site)
    # the home's ground
    d_home = np.hypot(x - HOME_XY[0], y - HOME_XY[1])
    w = np.maximum(w, 1.0 - sstep(10.0, 26.0, d_home))
    return w


def ground_z(x, y):
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    r = np.hypot(x, y)
    z = (fbm(x / 140.0, y / 140.0, 3, 1) - 0.5) * 5.0 + (fbm(x / 35.0, y / 35.0, 2, 2) - 0.5) * 1.2
    # the low rise the camera stands on, sloping down to the building ground
    # the land rises gently toward the camera (a slope of a few degrees: it casts no shadow)
    z = z + KNOLL * sstep(-40.0, 40.0, (x - CAM_XY[0]) * 0.8 - (y - CAM_XY[1]) * 0.6 + 30.0)
    # hills to the south-west and west, wooded
    hx, hy = x + 120.0, y + 60.0
    z = z + sstep(250.0, 700.0, np.hypot(hx, hy) * (hx < 0) + 0.0) * (8.0 + 30.0 * fbm(x / 260.0, y / 260.0, 4, 3))
    # rolling hills beyond the ark to the north and north-west
    z = z + sstep(130.0, 700.0, y + 0.4 * np.maximum(-x, 0.0)) * (10.0 + 70.0 * fbm(x / 420.0, y / 420.0, 4, 4))
    # a wooded spur running down from the south-west hills into the valley, a valley floor beyond it
    ds = seg_dist(x, y, -520.0, -520.0, -1050.0, 120.0)
    z = z + 34.0 * np.exp(-(ds / 170.0) ** 2) * sstep(150.0, 320.0, r)
    dv = seg_dist(x, y, -180.0, 40.0, -1100.0, -20.0)
    z = z - 14.0 * np.exp(-(dv / 120.0) ** 2) * sstep(160.0, 400.0, r)
    # the mountains far to the west and north-west
    far = sstep(2600.0, 5200.0, r) * (y > -1500.0)
    peaks = (0.2 + ridged(x / 2100.0, y / 2100.0, 5, 5)) * 700.0 * (0.5 + 0.7 * fbm(x / 5000.0, y / 5000.0, 2, 6))
    z = z + far * peaks
    w = flat_weight(x, y)
    return z * (1.0 - w)


def forest_field(x, y):
    """Where the woods grow: a few dense masses on the hills and the spur, open meadow between
    (0 to 1, with a sharp edge, so that trees stand together and not one by one)."""
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    n = fbm(x / 320.0, y / 320.0, 4, 12) + 0.16 * np.exp(-(seg_dist(x, y, -520.0, -520.0, -1050.0, 120.0) / 170.0) ** 2)
    f = sstep(0.57, 0.61, n) * sstep(380.0, 520.0, np.hypot(x - CAM_XY[0], y - CAM_XY[1]))
    r = np.hypot(x, y)
    return f * (1.0 - sstep(1800.0, 2600.0, r))


def gz(x, y):
    return float(ground_z(np.array([x]), np.array([y]))[0])


def terrain(cam_ground):
    """A fan of the land in front of the camera: rings at growing distances, so that its detail
    follows the size on screen."""
    cx, cy = cam_ground
    tx, ty = CAM_TARGET[0] - cx, CAM_TARGET[1] - cy
    a0 = math.atan2(ty, tx)
    NR, NA = (300, 380) if PREVIEW else (640, 900)
    r = 0.6 * (12000.0 / 0.6) ** (np.arange(NR) / (NR - 1))
    a = a0 + np.radians(np.linspace(-82.0, 82.0, NA))
    R, Aa = np.meshgrid(r, a, indexing="ij")
    X = cx + R * np.cos(Aa)
    Y = cy + R * np.sin(Aa)
    Z = ground_z(X, Y)
    verts = np.stack([X, Y, Z], axis=-1).reshape(-1, 3)
    # macro masks: slope (rock), dryness, wood on the hills
    e = 2.0 + R * 0.01
    zx = (ground_z(X + e, Y) - Z) / e
    zy = (ground_z(X, Y + e) - Z) / e
    slope = np.hypot(zx, zy)
    rock = sstep(0.35, 0.75, slope) * sstep(80.0, 400.0, R)
    dry = fbm(X / 60.0, Y / 60.0, 3, 11)
    wood = forest_field(X, Y) * sstep(120.0, 250.0, R)
    alt = sstep(400.0, 1100.0, Z)
    me = bpy.data.meshes.new("land")
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.astype(np.float32).ravel())
    ii, jj = np.meshgrid(np.arange(NR - 1), np.arange(NA - 1), indexing="ij")
    v0 = (ii * NA + jj).ravel()
    quads = np.stack([v0, v0 + NA, v0 + NA + 1, v0 + 1], axis=-1)
    me.loops.add(quads.size)
    me.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", (np.arange(len(quads)) * 4).astype(np.int32))
    me.update(calc_edges=True)
    me.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))
    attr = me.attributes.new("macro", "FLOAT_COLOR", "POINT")
    cols = np.stack([rock, dry, wood, alt], axis=-1).reshape(-1, 4).astype(np.float32)
    attr.data.foreach_set("color", cols.ravel())
    me.validate()
    ob = bpy.data.objects.new("land", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ----- the marks of work on the ground (painted into a mask image) --------------------------------

MASK_X = (-80.0, 125.0)
MASK_Y = (-90.0, 25.0)
MASK_RES = 0.1  # metres a pixel

# worn paths: each a polyline; branches start on another path (they fork, they never cross)
def _paths():
    pile = PILE1
    woods = scr(0.16, 95.0)
    bend = scr(0.3, 62.0)
    near_end = (69.5, -15.0)
    mid = (0.55 * pile[0] + 0.45 * near_end[0], 0.55 * pile[1] + 0.45 * near_end[1])
    opening = home_pt(1.1, -6.0)
    return [
        # the drag way out of the woods to the log pile (logs dragged along it: grooves, below)
        [woods, bend, pile],
        # from the log pile to the near end of the ark
        [pile, mid, near_end],
        # a fork from that way to the home's yard
        [mid, ((mid[0] + opening[0]) / 2 + 2.0, (mid[1] + opening[1]) / 2 - 3.0), opening],
        # from the log pile along the south side to the entrance's ramp
        [pile, (40.0, -21.0), (14.0, -19.5), (6.0, -16.8)],
    ]


PATHS = _paths()


def mask_fields(X, Y):
    """(trodden, chips, path core) at world points: the marks of years of work on the ground."""
    n1 = fbm(X / 6.0, Y / 6.0, 4, 21)
    n2 = fbm(X / 1.3, Y / 1.3, 3, 22)
    trod = np.zeros_like(X)
    # along the south side and round the near end of the hull
    for (x0, x1, y0, y1) in ((-60.0, 70.0, -25.0, -11.5), (66.0, 80.0, -20.0, 13.0)):
        ex = np.maximum(np.maximum(x0 - X, X - x1), 0.0)
        ey = np.maximum(np.maximum(y0 - Y, Y - y1), 0.0)
        trod = np.maximum(trod, 1.0 - sstep(-2.0 + 6.0 * n1, 6.0 + 8.0 * n1, np.hypot(ex, ey)))
    # the hewing place, the log pile and the stacks near the camera
    for (cx, cy, rr) in ((SHEM_LOG[0], SHEM_LOG[1], 6.0), (PILE1[0], PILE1[1], 5.5)):
        trod = np.maximum(trod, 1.0 - sstep(rr * 0.5 + 3.0 * n1, rr + 3.0 * n1, np.hypot(X - cx, Y - cy)))
    # the home's surround
    dh = np.hypot(X - HOME_XY[0], Y - HOME_XY[1])
    trod = np.maximum(trod, 1.0 - sstep(6.0 + 3.0 * n1, 10.0 + 3.0 * n1, dh))
    # paths, and the grooves of dragged logs along the drag way
    core = np.zeros_like(X)
    for k, pts in enumerate(PATHS):
        dmin = np.full_like(X, 1e9)
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dmin = np.minimum(dmin, seg_dist(X, Y, ax, ay, bx, by))
        w = 0.5 + 0.25 * n1
        core = np.maximum(core, 1.0 - sstep(w, w + 0.45 + 0.4 * n2, dmin))
        if k == 0:
            groove = np.exp(-((dmin - 0.32) / 0.07) ** 2) * 0.9
            trod = np.maximum(trod, 1.0 - sstep(0.7, 1.3, dmin))
            core = np.maximum(core, groove)
    trod = np.maximum(trod, core * 0.95)
    # the foot of the walls, where the earth is bare and dark
    foot = (1.0 - sstep(0.0, 2.5, np.abs(Y + 11.6))) * (np.abs(X) < 67.0)
    foot = np.maximum(foot, (1.0 - sstep(0.0, 2.5, np.abs(X - 67.3))) * (np.abs(Y) < 11.5))
    # chips: thick round the hewing place, scattered widely over the building ground
    chips = np.zeros_like(X)
    for (cx, cy, rr) in CHIP_SPOTS:
        dd = np.hypot(X - cx, (Y - cy) * 1.3)
        chips = np.maximum(chips, 1.0 - sstep(rr * 0.25, rr, dd + 2.0 * (n2 - 0.5)))
    chips = np.maximum(chips, 0.45 * trod * sstep(0.55, 0.7, fbm(X / 3.0, Y / 3.0, 3, 24)))
    chips = chips * sstep(0.3, 0.55, n2 * 0.6 + 0.4 * vnoise(X * 3.0, Y * 3.0, 23))
    return np.clip(trod, 0, 1), np.clip(chips, 0, 1), np.clip(np.maximum(core, foot * 0.6), 0, 1)


def paint_mask():
    nx = int((MASK_X[1] - MASK_X[0]) / MASK_RES)
    ny = int((MASK_Y[1] - MASK_Y[0]) / MASK_RES)
    xs = MASK_X[0] + (np.arange(nx) + 0.5) * MASK_RES
    ys = MASK_Y[0] + (np.arange(ny) + 0.5) * MASK_RES
    X, Y = np.meshgrid(xs, ys)
    trod, chips, core = mask_fields(X, Y)
    img = np.zeros((ny, nx, 4), dtype=np.float32)
    img[..., 0] = trod
    img[..., 1] = chips
    img[..., 2] = core
    img[..., 3] = 1.0
    im = bpy.data.images.new("work_mask", nx, ny, alpha=True, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(img.ravel())
    im.update()
    return im


# ----- the meadow's grass: hair strands of our own, coloured from the palette -------------------------

# places where no grass grows (footprints): (x, y, radius)
NO_GRASS = []
SHEEP_AT = []


def grass_material():
    mat = bpy.data.materials.new("grass_blades")
    nt = mat.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial")
    bsdf = node(nt, "ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Specular IOR Level"].default_value = 0.15
    hi = node(nt, "ShaderNodeHairInfo")
    # each blade a tone of the palette's grasses, darker at its root
    r = hi.outputs["Random"]
    c = mix_col(nt, math_node(nt, "GREATER_THAN", r, 0.62), rgba("grass", 1.0), rgba("grass_dry", 1.0))
    c = mix_col(nt, math_node(nt, "GREATER_THAN", r, 0.9), c, rgba("straw", 0.9))
    c = mix_col(nt, math_node(nt, "LESS_THAN", r, 0.22), c, rgba("leaf_shrub", 0.9))
    # the tone of the patch it grows in (the same noise as the ground under it)
    geo = node(nt, "ShaderNodeNewGeometry")
    patch = noise_val(nt, geo.outputs["Position"], 0.045, 4.0, 0.6, 0.35, 0.68)
    c = mix_col(nt, math_node(nt, "MULTIPLY", patch, 0.55), c, rgba("grass_dry", 1.0))
    root = math_node(nt, "POWER", hi.outputs["Intercept"], 0.6)
    c = mix_col(nt, root, mix_col(nt, 1.0, c, (0.35, 0.33, 0.25, 1.0), "MULTIPLY"), c)
    # a little darker and greyer: dense blades in full sun otherwise turn candy-bright
    hsv = node(nt, "ShaderNodeHueSaturation")
    hsv.inputs["Saturation"].default_value = 0.68
    hsv.inputs["Value"].default_value = 0.8
    link(nt, c, hsv.inputs["Color"])
    c = hsv.outputs[0]
    # a few low flowers: the tips of one blade in sixty, pale or rust, in the palette's tones
    tip = math_node(nt, "GREATER_THAN", hi.outputs["Intercept"], 0.82)
    fl = math_node(nt, "MULTIPLY", tip, math_node(nt, "GREATER_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY", r, 37.0)), 0.983))
    flc = mix_col(nt, math_node(nt, "GREATER_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY", r, 91.0)), 0.5), rgba("limewash_warm", 1.0), rgba("straw", 1.0))
    c = mix_col(nt, fl, c, flc)
    link(nt, c, bsdf.inputs["Base Color"])
    tr = node(nt, "ShaderNodeBsdfTranslucent")
    link(nt, c, tr.inputs["Color"])
    mx = node(nt, "ShaderNodeMixShader")
    mx.inputs[0].default_value = 0.25
    link(nt, bsdf.outputs[0], mx.inputs[1])
    link(nt, tr.outputs[0], mx.inputs[2])
    link(nt, mx.outputs[0], out.inputs["Surface"])
    return mat


def meadow(cam_ground, parents, children):
    """A thin skin over the near land that carries the grass as hair (it is not rendered itself)."""
    cx, cy = cam_ground
    a0 = math.atan2(CAM_TARGET[1] - cy, CAM_TARGET[0] - cx)
    NR, NA = 140, 260
    r = 3.0 + (230.0 - 3.0) * (np.arange(NR) / (NR - 1)) ** 1.6
    a = a0 + np.radians(np.linspace(-40.0, 40.0, NA))
    R, Aa = np.meshgrid(r, a, indexing="ij")
    X = cx + R * np.cos(Aa)
    Y = cy + R * np.sin(Aa)
    Z = ground_z(X, Y)
    trod, chips, core = mask_fields(X, Y)
    w = (1.0 - sstep(0.15, 0.55, trod)) * (1.0 - chips)
    # thinner with distance (far blades are smaller than a pixel), patchy
    w = w * (0.06 + 0.94 * (1.0 - sstep(25.0, 110.0, R))) * (1.0 - sstep(180.0, 228.0, R))
    w = w * (0.55 + 0.45 * sstep(0.3, 0.6, fbm(X / 4.0, Y / 4.0, 3, 31)))
    edge = fbm(X / 2.5, Y / 2.5, 3, 33)
    for (fx, fy, fr) in NO_GRASS:
        w = w * sstep(fr * (0.6 + 0.5 * edge), fr * (0.95 + 0.5 * edge), np.hypot(X - fx, Y - fy))
    # nothing on the ark's footprint
    w = w * (1.0 - ((np.abs(X) < 68.0) & (np.abs(Y) < 12.5)))
    verts = np.stack([X, Y, Z + 0.01], axis=-1).reshape(-1, 3)
    me = bpy.data.meshes.new("meadow")
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.astype(np.float32).ravel())
    ii, jj = np.meshgrid(np.arange(NR - 1), np.arange(NA - 1), indexing="ij")
    v0 = (ii * NA + jj).ravel()
    quads = np.stack([v0, v0 + NA, v0 + NA + 1, v0 + 1], axis=-1)
    me.loops.add(quads.size)
    me.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", (np.arange(len(quads)) * 4).astype(np.int32))
    me.update(calc_edges=True)
    me.validate()
    ob = bpy.data.objects.new("meadow", me)
    bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name="grass")
    wf = w.ravel()
    for i in np.nonzero(wf > 0.01)[0]:
        vg.add([int(i)], float(wf[i]), "REPLACE")
    ob.data.materials.append(bpy.data.materials.new("meadow_skin"))
    ob.data.materials.append(grass_material())
    mod = ob.modifiers.new("grass", "PARTICLE_SYSTEM")
    psys = ob.particle_systems[0]
    ps = psys.settings
    for k, v in [
        ("type", "HAIR"),
        ("use_advanced_hair", False),
        ("count", parents),
        ("hair_length", 0.42),
        ("emit_from", "FACE"),
        ("distribution", "RAND"),
        ("use_even_distribution", True),
        ("material", 2),
        ("render_type", "PATH"),
        ("render_step", 3),
        ("display_step", 2),
        ("child_type", "INTERPOLATED"),
        ("child_percent", 1),
        ("rendered_child_count", children),
        ("child_radius", 0.18),
        ("child_roundness", 0.6),
        ("child_length", 1.0),
        ("child_length_threshold", 0.45),
        ("clump_factor", 0.25),
        ("clump_shape", -0.2),
        ("roughness_1", 0.03),
        ("roughness_1_size", 1.0),
        ("roughness_endpoint", 0.12),
        ("roughness_end_shape", 1.0),
        ("roughness_2", 0.04),
        ("length_random", 0.6),
        ("root_radius", 1.0),
        ("tip_radius", 0.05),
        ("radius_scale", 0.0035),
        ("use_close_tip", True),
    ]:
        try:
            setattr(ps, k, v)
        except (AttributeError, TypeError) as exc:
            print("particle setting", k, exc)
    ps.hair_length = 0.3
    ob.show_instancer_for_render = False
    psys.vertex_group_density = "grass"
    psys.seed = 7
    return ob


# ----- materials -----------------------------------------------------------------------------------


def node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        if hasattr(n, k):
            setattr(n, k, v)
        else:
            n.inputs[k].default_value = v
    return n


def link(nt, a, b):
    nt.links.new(a, b)


def math_node(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def mix_col(nt, fac, a, b, blend="MIX"):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = blend
    for sock, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
        if isinstance(v, (int, float)):
            sock.default_value = v
        elif isinstance(v, tuple):
            sock.default_value = v
        else:
            nt.links.new(v, sock)
    return n.outputs[2]


def rgba(name, f=1.0):
    c = linear(name)
    return (c[0] * f, c[1] * f, c[2] * f, 1.0)


def tex_detail(nt, coord, set_name, tile, kind="color"):
    """(detail factor, image colour output) of a texture set tiled every `tile` metres."""
    img = pv.tex_image(set_name, kind)
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.0 / tile, 1.0 / tile, 1.0)
    link(nt, coord, mp.inputs["Vector"])
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = img
    link(nt, mp.outputs[0], tc.inputs["Vector"])
    if kind != "color":
        return tc.outputs["Color"], tc
    m = pv.mean_colour(img)
    lum = float(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2])
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    link(nt, tc.outputs["Color"], bw.inputs["Color"])
    return math_node(nt, "DIVIDE", bw.outputs[0], lum), tc


def noise_val(nt, coord, scale, detail=3.0, rough=0.55, lo=0.3, hi=0.7):
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = rough
    link(nt, coord, n.inputs["Vector"])
    mr = node(nt, "ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = lo
    mr.inputs["From Max"].default_value = hi
    link(nt, n.outputs["Fac"], mr.inputs["Value"])
    return mr.outputs[0]


def land_material(mask_img):
    mat = bpy.data.materials.new("land")
    nt = mat.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial")
    bsdf = node(nt, "ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.95
    link(nt, bsdf.outputs[0], out.inputs["Surface"])
    geo = node(nt, "ShaderNodeNewGeometry")
    pos = geo.outputs["Position"]
    macro = node(nt, "ShaderNodeAttribute")
    macro.attribute_name = "macro"
    sep_m = node(nt, "ShaderNodeSeparateColor")
    link(nt, macro.outputs["Color"], sep_m.inputs[0])
    rock_m, dry_m, wood_m = sep_m.outputs[0], sep_m.outputs[1], sep_m.outputs[2]
    alt_m = macro.outputs["Alpha"]

    # the work mask, mapped from the world's x, y
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Location"].default_value = (-MASK_X[0] / (MASK_X[1] - MASK_X[0]), -MASK_Y[0] / (MASK_Y[1] - MASK_Y[0]), 0.0)
    mp.inputs["Scale"].default_value = (1.0 / (MASK_X[1] - MASK_X[0]), 1.0 / (MASK_Y[1] - MASK_Y[0]), 1.0)
    link(nt, pos, mp.inputs["Vector"])
    mtex = nt.nodes.new("ShaderNodeTexImage")
    mtex.image = mask_img
    mtex.extension = "CLIP"
    mtex.interpolation = "Cubic"
    link(nt, mp.outputs[0], mtex.inputs["Vector"])
    sep_w = node(nt, "ShaderNodeSeparateColor")
    link(nt, mtex.outputs["Color"], sep_w.inputs[0])
    trod, chips, core = sep_w.outputs[0], sep_w.outputs[1], sep_w.outputs[2]

    d_grass, _ = tex_detail(nt, pos, "grass", 2.4)
    d_dry, _ = tex_detail(nt, pos, "grass_dry", 2.0)
    d_earth, _ = tex_detail(nt, pos, "earth_trodden", 2.2)
    d_soil, _ = tex_detail(nt, pos, "soil", 1.6)
    d_rock, _ = tex_detail(nt, pos, "rock", 9.0)
    d_far, _ = tex_detail(nt, pos, "grass_dry", 41.0)

    # grass of several tones: green, dry and dark patches at two scales
    patch = noise_val(nt, pos, 0.045, 4.0, 0.6, 0.35, 0.68)
    patch2 = noise_val(nt, pos, 0.33, 3.0, 0.6, 0.4, 0.62)
    dryness = math_node(nt, "ADD", math_node(nt, "MULTIPLY", patch, 0.65), math_node(nt, "MULTIPLY", patch2, 0.3))
    dryness = math_node(nt, "ADD", dryness, math_node(nt, "MULTIPLY", dry_m, 0.25), clamp=True)
    green = mix_col(nt, 1.0, rgba("grass", 0.92), d_grass, "MULTIPLY")
    dry = mix_col(nt, 1.0, rgba("grass_dry", 0.9), d_dry, "MULTIPLY")
    dark = mix_col(nt, 1.0, rgba("leaf_shrub", 1.0), d_grass, "MULTIPLY")
    g = mix_col(nt, dryness, green, dry)
    darkp = noise_val(nt, pos, 0.11, 3.0, 0.6, 0.55, 0.75)
    g = mix_col(nt, math_node(nt, "MULTIPLY", darkp, 0.6), g, dark)
    # the earth of the building ground
    earth = mix_col(nt, 1.0, rgba("earth_pale", 0.9), d_earth, "MULTIPLY")
    earth_dark = mix_col(nt, 1.0, rgba("earth_light", 0.9), d_soil, "MULTIPLY")
    ev = noise_val(nt, pos, 0.5, 3.0, 0.6, 0.35, 0.7)
    earth = mix_col(nt, ev, earth, earth_dark)
    earth = mix_col(nt, math_node(nt, "MULTIPLY", core, 0.5), earth, mix_col(nt, 1.0, rgba("earth", 0.85), d_earth, "MULTIPLY"))
    chip_c = mix_col(nt, 1.0, rgba("wood_end", 0.95), d_soil, "MULTIPLY")
    # the edge of the trodden ground breaks up with the grass's own noise
    tn = noise_val(nt, pos, 1.7, 4.0, 0.7, 0.2, 0.8)
    trod_e = math_node(nt, "SUBTRACT", math_node(nt, "MULTIPLY", trod, 1.5), math_node(nt, "MULTIPLY", tn, 0.5), clamp=True)
    c = mix_col(nt, trod_e, g, earth)
    c = mix_col(nt, math_node(nt, "MULTIPLY", chips, 0.85), c, chip_c)
    # the hills: wood (dark needles) and rock on the slopes; the far land
    wood_c = mix_col(nt, 1.0, rgba("needle_deep", 1.0), d_far, "MULTIPLY")
    wn = noise_val(nt, pos, 0.08, 4.0, 0.7, 0.3, 0.7)
    wood_c = mix_col(nt, math_node(nt, "MULTIPLY", wn, 0.6), wood_c, rgba("needle", 1.0))
    c = mix_col(nt, wood_m, c, wood_c)
    rock_c = mix_col(nt, 1.0, rgba("stone", 0.9), d_rock, "MULTIPLY")
    c = mix_col(nt, rock_m, c, rock_c)
    high_c = mix_col(nt, 1.0, rgba("stone_light", 0.85), d_rock, "MULTIPLY")
    c = mix_col(nt, math_node(nt, "MULTIPLY", alt_m, 0.7), c, high_c)
    link(nt, c, bsdf.inputs["Base Color"])
    # relief of the surface: the luminance of the textures as a bump
    h = math_node(nt, "ADD", math_node(nt, "MULTIPLY", d_grass, 0.5), math_node(nt, "MULTIPLY", d_earth, 0.5))
    bump = node(nt, "ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.02
    link(nt, h, bump.inputs["Height"])
    link(nt, bump.outputs[0], bsdf.inputs["Normal"])
    return mat


# ----- the sky ------------------------------------------------------------------------------------


SKY_STRENGTH = 0.155


def sky_node(nt):
    s = nt.nodes.new("ShaderNodeTexSky")
    s.sky_type = "MULTIPLE_SCATTERING"
    s.sun_disc = False
    s.sun_elevation = SUN_EL
    s.sun_rotation = math.radians(90.0) - SUN_AZ
    s.air_density = 1.0
    s.aerosol_density = 0.7
    s.ozone_density = 1.0
    s.altitude = 200.0
    return s


def sky():
    world = bpy.data.worlds.new("evening")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputWorld")
    bg = node(nt, "ShaderNodeBackground")
    link(nt, bg.outputs[0], out.inputs["Surface"])
    s = sky_node(nt)
    # a high, thin cloud layer seen in perspective: the ray's direction projected on a plane above
    tc = node(nt, "ShaderNodeTexCoord")
    sep = node(nt, "ShaderNodeSeparateXYZ")
    link(nt, tc.outputs["Generated"], sep.inputs[0])
    zc = math_node(nt, "MAXIMUM", sep.outputs[2], 0.025)
    px = math_node(nt, "DIVIDE", sep.outputs[0], zc)
    py = math_node(nt, "DIVIDE", sep.outputs[1], zc)
    comb = node(nt, "ShaderNodeCombineXYZ")
    link(nt, math_node(nt, "MULTIPLY", px, 1.5), comb.inputs[0])
    link(nt, math_node(nt, "MULTIPLY", py, 0.75), comb.inputs[1])
    cn = node(nt, "ShaderNodeTexNoise")
    cn.inputs["Scale"].default_value = 1.3
    cn.inputs["Detail"].default_value = 10.0
    cn.inputs["Roughness"].default_value = 0.66
    link(nt, comb.outputs[0], cn.inputs["Vector"])
    cm = node(nt, "ShaderNodeMapRange")
    cm.inputs["From Min"].default_value = 0.47
    cm.inputs["From Max"].default_value = 0.68
    link(nt, cn.outputs["Fac"], cm.inputs["Value"])
    fade = node(nt, "ShaderNodeMapRange")
    fade.inputs["From Min"].default_value = 0.015
    fade.inputs["From Max"].default_value = 0.09
    link(nt, sep.outputs[2], fade.inputs["Value"])
    cloud = math_node(nt, "MULTIPLY", cm.outputs[0], fade.outputs[0])
    cloud = math_node(nt, "MULTIPLY", cloud, 0.92)
    # the clouds catch the low sun: warm and a little brighter than the sky behind them
    lum = node(nt, "ShaderNodeRGBToBW")
    link(nt, s.outputs[0], lum.inputs[0])
    lumc = node(nt, "ShaderNodeCombineColor")
    for i in range(3):
        link(nt, lum.outputs[0], lumc.inputs[i])
    lit = mix_col(nt, 1.0, lumc.outputs[0], (1.85, 1.38, 1.12, 1.0), "MULTIPLY")
    # the cloud's thicker cores a little darker and cooler, as lit from the side
    core_c = mix_col(nt, 1.0, lumc.outputs[0], (1.05, 0.92, 0.95, 1.0), "MULTIPLY")
    thick = node(nt, "ShaderNodeMapRange")
    thick.inputs["From Min"].default_value = 0.6
    thick.inputs["From Max"].default_value = 0.8
    link(nt, cn.outputs["Fac"], thick.inputs["Value"])
    lit = mix_col(nt, math_node(nt, "MULTIPLY", thick.outputs[0], 0.6), lit, core_c)
    c = mix_col(nt, cloud, s.outputs[0], lit)
    link(nt, c, bg.inputs["Color"])
    bg.inputs["Strength"].default_value = SKY_STRENGTH
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 9.0
    sun.color = (1.0, 0.58, 0.32)
    sun.angle = math.radians(1.2)
    so = bpy.data.objects.new("sun", sun)
    bpy.context.scene.collection.objects.link(so)
    so.rotation_euler = SUN_DIR.to_track_quat("Z", "Y").to_euler()


# ----- the haze over the land ------------------------------------------------------------------------


HAZE_GAIN = 0.95


def haze_group():
    ng = bpy.data.node_groups.new("haze", "ShaderNodeTree")
    ng.interface.new_socket("Shader", in_out="INPUT", socket_type="NodeSocketShader")
    ng.interface.new_socket("Shader", in_out="OUTPUT", socket_type="NodeSocketShader")
    gi = ng.nodes.new("NodeGroupInput")
    go = ng.nodes.new("NodeGroupOutput")
    nt = ng
    cam = node(nt, "ShaderNodeCameraData")
    geo = node(nt, "ShaderNodeNewGeometry")
    lp = node(nt, "ShaderNodeLightPath")
    sep = node(nt, "ShaderNodeSeparateXYZ")
    link(nt, geo.outputs["Position"], sep.inputs[0])
    # optical depth: distance past the first 25 m, thinner with height
    d = math_node(nt, "MAXIMUM", math_node(nt, "SUBTRACT", cam.outputs["View Distance"], 40.0), 0.0)
    hfac = math_node(nt, "EXPONENT", math_node(nt, "DIVIDE", math_node(nt, "MAXIMUM", sep.outputs[2], 0.0), -1800.0))
    od = math_node(nt, "MULTIPLY", math_node(nt, "POWER", math_node(nt, "DIVIDE", d, 1750.0), 1.2), hfac)
    t = math_node(nt, "EXPONENT", math_node(nt, "MULTIPLY", od, -1.0))
    fac = math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", 1.0, t), 0.9)
    fac = math_node(nt, "MULTIPLY", fac, lp.outputs["Is Camera Ray"])
    # haze colour: the sky's own colour just above the horizon in the direction of view, so that the
    # land fades into the sky behind it
    vd = node(nt, "ShaderNodeVectorMath")
    vd.operation = "SCALE"
    link(nt, geo.outputs["Incoming"], vd.inputs[0])
    vd.inputs["Scale"].default_value = -1.0
    sv = node(nt, "ShaderNodeSeparateXYZ")
    link(nt, vd.outputs[0], sv.inputs[0])
    cv = node(nt, "ShaderNodeCombineXYZ")
    link(nt, sv.outputs[0], cv.inputs[0])
    link(nt, sv.outputs[1], cv.inputs[1])
    cv.inputs[2].default_value = 0.09
    nv = node(nt, "ShaderNodeVectorMath")
    nv.operation = "NORMALIZE"
    link(nt, cv.outputs[0], nv.inputs[0])
    sk = sky_node(nt)
    link(nt, nv.outputs[0], sk.inputs["Vector"])
    em = node(nt, "ShaderNodeEmission")
    em.inputs["Strength"].default_value = SKY_STRENGTH * HAZE_GAIN
    link(nt, sk.outputs[0], em.inputs["Color"])
    mx = node(nt, "ShaderNodeMixShader")
    link(nt, fac, mx.inputs[0])
    link(nt, gi.outputs[0], mx.inputs[1])
    link(nt, em.outputs[0], mx.inputs[2])
    link(nt, mx.outputs[0], go.inputs[0])
    return ng


def weather_timber():
    """The ark's timber in the picture: earth splashed up its foot and broad, soft differences of tone
    between the patches of planking (the hue stays the palette's: only darker and lighter)."""
    for mat in bpy.data.materials:
        if not mat.name.startswith("wood_adzed") or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None or not bsdf.inputs["Base Color"].links:
            continue
        src = bsdf.inputs["Base Color"].links[0].from_socket
        geo = node(nt, "ShaderNodeNewGeometry")
        sep = node(nt, "ShaderNodeSeparateXYZ")
        link(nt, geo.outputs["Position"], sep.inputs[0])
        foot = node(nt, "ShaderNodeMapRange")
        foot.inputs["From Min"].default_value = 1.6
        foot.inputs["From Max"].default_value = 0.0
        foot.inputs["To Min"].default_value = 1.0
        foot.inputs["To Max"].default_value = 0.62
        link(nt, sep.outputs[2], foot.inputs["Value"])
        tone = noise_val(nt, geo.outputs["Position"], 0.12, 3.0, 0.5, 0.3, 0.7)
        tmr = node(nt, "ShaderNodeMapRange")
        tmr.inputs["To Min"].default_value = 0.86
        tmr.inputs["To Max"].default_value = 1.06
        link(nt, tone, tmr.inputs["Value"])
        f = math_node(nt, "MULTIPLY", foot.outputs[0], tmr.outputs[0])
        c = mix_col(nt, 1.0, src, (1, 1, 1, 1), "MULTIPLY")
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        link(nt, src, mul.inputs[6])
        comb = node(nt, "ShaderNodeCombineColor")
        for i in range(3):
            link(nt, f, comb.inputs[i])
        link(nt, comb.outputs[0], mul.inputs[7])
        link(nt, mul.outputs[2], bsdf.inputs["Base Color"])


def apply_haze():
    ng = haze_group()
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        nt = mat.node_tree
        outn = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if outn is None or not outn.inputs["Surface"].links:
            continue
        # on a foliage card the haze goes on the leaf only, not on its transparent part (else every
        # layer of cards adds haze, and whole woods turn white)
        target = nt.nodes["card_alpha"].inputs[2] if "card_alpha" in nt.nodes else outn.inputs["Surface"]
        if not target.links:
            continue
        src = target.links[0].from_socket
        g = nt.nodes.new("ShaderNodeGroup")
        g.node_tree = ng
        nt.links.new(src, g.inputs[0])
        nt.links.new(g.outputs[0], target)


# ----- placing models --------------------------------------------------------------------------------

_PROTO = {}


def proto(name):
    if name in _PROTO:
        return _PROTO[name]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(pv.MODELS, name + ".glb"))
    meshes = []
    for o in [o for o in bpy.data.objects if o not in before]:
        if o.type != "MESH":
            continue
        attr = o.data.color_attributes[0].name if o.data.color_attributes else "Color"
        for slot in o.material_slots:
            if slot.material and not slot.material.get("_previewed"):
                base = slot.material.name.split(".")[0]
                if base in pv.CARDS:
                    card_material(slot.material, attr, base)
                else:
                    pv.preview_material(slot.material, attr)
                slot.material["_previewed"] = True
        o.hide_render = True
        o.hide_viewport = True
        meshes.append(o)
    _PROTO[name] = meshes
    return meshes


def card_material(mat, attr, base):
    """A foliage card: the picture gives only the shape (alpha, cut crisp) and a little shading; the
    colour is the palette's, from the vertex colours. (The pictures' pale fringes made distant trees
    look frosted.)"""
    nt = mat.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial")
    bsdf = node(nt, "ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 1.0
    # no sheen of the bright sky on the needles: it made whole woods look frosted
    bsdf.inputs["Specular IOR Level"].default_value = 0.05
    vc = node(nt, "ShaderNodeVertexColor")
    vc.layer_name = attr
    img = bpy.data.images.load(os.path.join(pv.TEX, pv.CARDS[base]), check_existing=True)
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = img
    tc.interpolation = "Linear"
    bw = node(nt, "ShaderNodeRGBToBW")
    link(nt, tc.outputs["Color"], bw.inputs["Color"])
    shade = node(nt, "ShaderNodeMapRange")
    shade.inputs["From Min"].default_value = 0.0
    shade.inputs["From Max"].default_value = 1.0
    shade.inputs["To Min"].default_value = 0.7
    shade.inputs["To Max"].default_value = 1.0
    link(nt, bw.outputs[0], shade.inputs["Value"])
    col = mix_col(nt, 1.0, vc.outputs["Color"], (0.62, 0.68, 0.62, 1.0), "MULTIPLY")
    col = mix_col(nt, 1.0, col, shade.outputs[0], "MULTIPLY")
    link(nt, col, bsdf.inputs["Base Color"])
    al = node(nt, "ShaderNodeMapRange")
    al.inputs["From Min"].default_value = 0.3
    al.inputs["From Max"].default_value = 0.55
    link(nt, tc.outputs["Alpha"], al.inputs["Value"])
    tr = node(nt, "ShaderNodeBsdfTranslucent")
    link(nt, col, tr.inputs["Color"])
    mx = node(nt, "ShaderNodeMixShader")
    mx.inputs[0].default_value = 0.12
    link(nt, bsdf.outputs[0], mx.inputs[1])
    link(nt, tr.outputs[0], mx.inputs[2])
    tp = node(nt, "ShaderNodeBsdfTransparent")
    mx2 = node(nt, "ShaderNodeMixShader")
    mx2.name = "card_alpha"
    link(nt, al.outputs[0], mx2.inputs[0])
    link(nt, tp.outputs[0], mx2.inputs[1])
    link(nt, mx.outputs[0], mx2.inputs[2])
    link(nt, mx2.outputs[0], out.inputs["Surface"])
    mat.use_backface_culling = False


def place(name, x, y, yaw=0.0, scale=1.0, z=None, dz=0.0):
    zz = (gz(x, y) if z is None else z) + dz
    m = Matrix.Translation((x, y, zz)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Diagonal((scale, scale, scale, 1.0))
    out = []
    for src in proto(name):
        o = bpy.data.objects.new(name, src.data)
        bpy.context.scene.collection.objects.link(o)
        o.matrix_world = m @ src.matrix_world
        out.append(o)
    return out


def builder_object(b, name):
    o = b.to_object(name)
    for slot in o.material_slots:
        if slot.material and not slot.material.get("_previewed"):
            pv.preview_material(slot.material, "Color")
            slot.material["_previewed"] = True
    return o


# ----- figures --------------------------------------------------------------------------------------


def joint_matrix(name, move, t, at, turn, joint, moves_file=None):
    """The world matrix (numpy, Blender axes) of a joint of a posed figure, as figure_objects places it."""
    doc, _blob = pv.glb(name)
    if moves_file is None:
        names_ = [a["name"] for a in pv.glb("figure_moves")[0]["animations"]]
        moves_file = "figure_moves" if move in names_ else "villager_moves"
    mdoc, mblob = pv.glb(moves_file)
    pose = glb_io.sample_animation(mdoc, mblob, move, t)
    world = glb_io.world_matrices(doc, pose)
    skin = doc["skins"][0]
    jindex = {doc["nodes"][j]["name"]: j for j in skin["joints"]}
    placem = np.array(Matrix.Translation((at[0], at[1], at[2])) @ Matrix.Rotation(turn, 4, "Z")) @ pv.C_YUP
    return placem @ world[jindex[joint]]


def figure(name, move, t, x, y, turn, z=None, props=True, smooth=True):
    zz = gz(x, y) if z is None else z
    objs = pv.figure_objects(name, move=move, t=t, at=(x, y), turn=turn, with_props=props)
    for o in objs:
        o.location.z += zz
        if smooth and o.type == "MESH" and len(o.data.polygons) > 200:
            m = o.modifiers.new("smooth", "SUBSURF")
            m.levels = 1
            m.render_levels = 1
    return objs, zz


def turn_for(deg):
    """The turn that makes a figure face the way `deg` (degrees from +X)."""
    return math.radians(deg) + math.pi / 2


def forward(turn):
    """The way a figure faces: its front is -Y of the rest, turned by `turn` about Z."""
    return Vector((math.sin(turn), -math.cos(turn), 0.0))


def mallet_in_hand(name, move, t, x, y, turn, z):
    """A wooden mallet in the right hand, held as the clip holds its axe (handle forward through the
    fist, its head where the axe's head would be)."""
    m = joint_matrix(name, move, t, (x, y, z), turn, "grip_r")
    b = T.Builder()
    rx = Matrix.Rotation(math.radians(90), 4, "X")
    b.merge(models_props.mallet(0.52), Matrix.Translation((0.0, 0.16, 0.0)) @ rx)
    o = builder_object(b, "mallet")
    o.matrix_world = Matrix([list(r) for r in m])
    return o


def beam_on_shoulder(name, move, t, x, y, turn, z, length=4.6):
    """A hewn beam with its front end on the right shoulder and its back end trailing on the ground,
    along the way the figure walks (one shoulder: a beam across both would make a cross with the
    body; and since the beam ends at the shoulder, it never stands out on both sides of the body)."""
    m = joint_matrix(name, move, t, (x, y, z), turn, "load")
    p = Vector((m[0][3], m[1][3], m[2][3])) + Vector((0, 0, 0.11))
    f = forward(turn)
    side = Vector((f.y, -f.x, 0.0))
    h = p.z - z
    run = math.sqrt(max(length * length - h * h, 1.0))
    rear = p - f * run + side * 0.25
    rear.z = gz(rear.x, rear.y) + 0.1
    d = (p - rear).normalized()
    p1 = p + d * 0.18
    b = T.Builder()
    rng = random.Random(7)
    hewn_beam(b, rear, p1, 0.2, 0.18, A.fresh_wood(rng), 3.0, segs=2)
    return builder_object(b, "beam_carried")


def log_on_rope(name, move, t, x, y, turn, z):
    """A log dragged on a rope: the rope from the right hand back to the log's front end."""
    m = joint_matrix(name, move, t, (x, y, z), turn, "grip_r")
    hand = Vector((m[0][3], m[1][3], m[2][3]))
    f = forward(turn)
    side = Vector((f.y, -f.x, 0.0))  # the figure's right
    front = Vector((x, y, 0)) - f * 2.0 + side * 0.35
    back = front - f * 4.2 + side * 0.25
    front.z = gz(front.x, front.y) + 0.2
    back.z = gz(back.x, back.y) + 0.22
    b = T.Builder()
    pts = T.path_line(back, front, 6, bend=lambda s: (0, 0, 0.03 * math.sin(math.pi * s)))
    b.sweep(pts, T.ring_profile(lambda i, s: 0.2 - 0.025 * s / 4.2, 11, 3.0, rough=0.06), "bark_conifer", linear("bark"), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
    # the rope: tied round the log's front end, rising to the hand with a little sag
    tie = front + (hand - front).normalized() * 0.18
    tie.z = front.z + 0.12
    rope = []
    for k in range(9):
        s = k / 8
        q = tie.lerp(hand, s)
        q.z -= 0.08 * math.sin(math.pi * s)
        rope.append(q)
    b.sweep(rope, T.ring_profile(lambda i, s: 0.014, 6, 1.0), "cord", linear("cord"), cap0=True, cap1=True)
    return builder_object(b, "log_dragged")


def log_on_stones(cx, cy, yaw, length=5.0):
    """A log on two flat stones, its top hewn flat along most of its length (bark on its sides)."""
    b = T.Builder()
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    z0 = gz(cx, cy)
    for s in (-0.36, 0.36):
        p = Vector((cx, cy, z0)) + d * (s * length)
        b.blob((p.x, p.y, z0 + 0.02), (0.3, 0.26, 0.09), "rock", linear("stone"), subdiv=2, amp=0.12, seed=3 + s)
    zc = z0 + 0.06 + 0.24
    p0 = Vector((cx, cy, zc)) - d * (length / 2)
    p1 = Vector((cx, cy, zc)) + d * (length / 2)
    b.sweep(T.path_line(p0, p1, 5), T.ring_profile(lambda i, s: 0.27, 12, 5.0, rough=0.05), "bark_conifer", linear("bark"), cap0=True, cap1=True, cap_mat="wood_end", cap_col=linear("wood_end"))
    # the flat face, fresh wood, a little below the log's top along most of the length
    q0 = Vector((cx, cy, zc + 0.2)) - d * (length / 2 - 0.5)
    q1 = Vector((cx, cy, zc + 0.2)) + d * (length / 2 - 0.05)
    hewn_beam(b, q0, q1, 0.36, 0.12, linear("wood_light"), 9.0, segs=2)
    return builder_object(b, "hewing_log")


SMOKE = False  # tried in v04/v05: in front of the lit wall it read as a dark smear
SMOKE_DENSITY = 5.0


def smoke(at):
    """A thin, wispy smoke rising from the oven and leaning away with a light breeze: a small
    volume whose density is noise, thinning with height. No glow, no shaft of light."""
    x, y = at
    z0 = gz(x, y) + 0.7
    h = 9.0
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, y, z0 + h / 2))
    dom = bpy.context.active_object
    dom.name = "smoke"
    dom.scale = (7.0, 7.0, h)
    mat = bpy.data.materials.new("smoke")
    nt = mat.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial")
    vol = node(nt, "ShaderNodeVolumePrincipled")
    c = linear("ash")
    vol.inputs["Color"].default_value = (c[0], c[1], c[2], 1.0)
    link(nt, vol.outputs[0], out.inputs["Volume"])
    tc = node(nt, "ShaderNodeTexCoord")
    sep = node(nt, "ShaderNodeSeparateXYZ")
    link(nt, tc.outputs["Object"], sep.inputs[0])
    # the plume's axis leans with the breeze: x offset grows with height
    zt = math_node(nt, "ADD", sep.outputs[2], 0.5)  # 0 at the bottom, 1 at the top
    lean = math_node(nt, "MULTIPLY", math_node(nt, "POWER", zt, 1.6), 0.34)
    dx = math_node(nt, "SUBTRACT", sep.outputs[0], math_node(nt, "MULTIPLY", lean, -1.0))
    rr = math_node(nt, "ADD", math_node(nt, "MULTIPLY", dx, dx), math_node(nt, "MULTIPLY", sep.outputs[1], sep.outputs[1]))
    width = math_node(nt, "ADD", 0.02, math_node(nt, "MULTIPLY", zt, 0.09))
    core = math_node(nt, "EXPONENT", math_node(nt, "DIVIDE", math_node(nt, "MULTIPLY", rr, -1.0), math_node(nt, "MULTIPLY", width, width)))
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 5.0
    n.inputs["Detail"].default_value = 6.0
    n.inputs["Roughness"].default_value = 0.6
    link(nt, tc.outputs["Object"], n.inputs["Vector"])
    nm = node(nt, "ShaderNodeMapRange")
    nm.inputs["From Min"].default_value = 0.45
    nm.inputs["From Max"].default_value = 0.75
    link(nt, n.outputs["Fac"], nm.inputs["Value"])
    fade = math_node(nt, "SUBTRACT", 1.0, math_node(nt, "POWER", zt, 0.7))
    dens = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", core, nm.outputs[0]), fade)
    dens = math_node(nt, "MULTIPLY", dens, SMOKE_DENSITY)
    link(nt, dens, vol.inputs["Density"])
    dom.data.materials.append(mat)
    dom.visible_shadow = False
    return dom


def cloud_shadows(cam_ground):
    """Large soft cloud shadows on the far land (from 300 m on): a sheet that only casts shadows,
    lying where the sun's rays from the far land pass 160 m above it. The building ground stays in
    full sun. Nothing of it is seen; no beam or ray of light."""
    cx, cy = cam_ground
    a0 = math.atan2(CAM_TARGET[1] - cy, CAM_TARGET[0] - cx)
    NR, NA = 80, 120
    r = 300.0 * (9000.0 / 300.0) ** (np.arange(NR) / (NR - 1))
    a = a0 + np.radians(np.linspace(-50.0, 50.0, NA))
    R, Aa = np.meshgrid(r, a, indexing="ij")
    X = cx + R * np.cos(Aa)
    Y = cy + R * np.sin(Aa)
    Z = ground_z(X, Y)
    H = 160.0
    off = np.array(SUN_DIR) * (H / math.sin(SUN_EL))
    verts = np.stack([X + off[0], Y + off[1], Z + off[2]], axis=-1).reshape(-1, 3)
    uv = np.stack([X, Y], axis=-1).reshape(-1, 2)
    me = bpy.data.meshes.new("cloud_shadow")
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.astype(np.float32).ravel())
    ii, jj = np.meshgrid(np.arange(NR - 1), np.arange(NA - 1), indexing="ij")
    v0 = (ii * NA + jj).ravel()
    quads = np.stack([v0, v0 + NA, v0 + NA + 1, v0 + 1], axis=-1)
    me.loops.add(quads.size)
    me.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", (np.arange(len(quads)) * 4).astype(np.int32))
    me.update(calc_edges=True)
    attr = me.attributes.new("ground_xy", "FLOAT_VECTOR", "POINT")
    attr.data.foreach_set("vector", np.concatenate([uv, np.zeros((len(uv), 1))], axis=1).astype(np.float32).ravel())
    me.validate()
    ob = bpy.data.objects.new("cloud_shadow", me)
    bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new("cloud_shadow")
    nt = mat.node_tree
    nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial")
    at = node(nt, "ShaderNodeAttribute")
    at.attribute_name = "ground_xy"
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 0.0019
    n.inputs["Detail"].default_value = 3.0
    n.inputs["Roughness"].default_value = 0.5
    link(nt, at.outputs["Vector"], n.inputs["Vector"])
    mr = node(nt, "ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.5
    mr.inputs["From Max"].default_value = 0.62
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 0.72
    link(nt, n.outputs["Fac"], mr.inputs["Value"])
    tp = node(nt, "ShaderNodeBsdfTransparent")
    dark = node(nt, "ShaderNodeBsdfDiffuse")
    mx = node(nt, "ShaderNodeMixShader")
    link(nt, mr.outputs[0], mx.inputs[0])
    link(nt, tp.outputs[0], mx.inputs[1])
    link(nt, dark.outputs[0], mx.inputs[2])
    link(nt, mx.outputs[0], out.inputs["Surface"])
    me.materials.append(mat)
    ob.visible_camera = False
    ob.visible_diffuse = False
    ob.visible_glossy = False
    ob.visible_transmission = False
    ob.visible_volume_scatter = False
    ob.visible_shadow = True
    return ob


# ----- the scene ----------------------------------------------------------------------------------


def setup_render(sc):
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        sc.cycles.device = "GPU"
    except Exception as exc:  # no GPU: the CPU renders
        print("GPU not available:", exc)
    sc.cycles.samples = SAMPLES
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02 if PREVIEW else 0.008
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
    except TypeError:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 3
    sc.cycles.glossy_bounces = 2
    sc.cycles.transparent_max_bounces = 12
    sc.cycles.volume_bounces = 0
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_indirect = 6.0
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - High Contrast"
    except TypeError:
        pass
    sc.view_settings.exposure = 0.2
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    if BORDER:
        x0, y0, x1, y1 = (float(v) for v in BORDER.split(","))
        sc.render.use_border = True
        sc.render.use_crop_to_border = True
        sc.render.border_min_x, sc.render.border_max_x = x0, x1
        sc.render.border_min_y, sc.render.border_max_y = 1.0 - y1, 1.0 - y0


def ark_states():
    """The frame's fourth step is under way from the west: bays 0..7 have it, the near bays 8..11 only
    the third (their walls lower, the inside of the far wall with its frame open to view above them).
    (The second step in the near bays was tried in B06: the hull then reads as a low fence.) The
    entrance stands in bay 6 with its ramp."""
    d = dict(pa.COMMANDED)
    shown = {}
    for b in range(d["bays"]):
        nodes = {"frame_1", "frame_2", "frame_3"}
        if b <= 7:
            nodes.add("frame_4")
        shown[b] = nodes
    shown[pa.door_bay_of(d)].add("door_side")
    return d, shown


def finish(sc, exr, out):
    """A soft vignette in linear light (the corners a third of a stop darker, the left edge a little
    more, under the title's plaque), then the film look of the scene into an 8-bit PNG."""
    img = bpy.data.images.load(exr)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx / (w - 1) - 0.5) * 2.0
    v = (yy / (h - 1) - 0.5) * 2.0
    r2 = (u * 0.85) ** 2 + v ** 2
    vig = 1.0 - 0.24 * np.clip(r2 - 0.25, 0.0, None) ** 1.2
    vig *= 1.0 - 0.06 * np.clip(-u - 0.2, 0.0, None)
    px[..., :3] *= vig[..., None]
    out_img = bpy.data.images.new("final", w, h, alpha=False, float_buffer=True)
    out_img.pixels.foreach_set(px.ravel())
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "8"
    out_img.save_render(out, scene=sc)


LAYOUT_PTS = {}


def mark(name, x, y, z):
    LAYOUT_PTS[name] = (x, y, z)


def ground_at_screen(sc, co, sx, sy):
    """The ground point seen at (sx, sy) of the frame (fractions, y from the top)."""
    cam = co.data
    w, h = sc.render.resolution_x, sc.render.resolution_y
    half_w = cam.sensor_width / 2 / cam.lens
    half_h = half_w * h / w
    d = co.matrix_world.to_3x3() @ Vector(((sx - 0.5) * 2 * half_w, (0.5 - sy) * 2 * half_h, -1.0))
    o = co.matrix_world.translation
    t = 1.0
    for _ in range(40):
        p = o + d * t
        t += (p.z - gz(p.x, p.y)) / max(-d.z, 1e-3) * 0.7
    p = o + d * t
    return p.x, p.y


def report_layout(sc, co):
    from bpy_extras.object_utils import world_to_camera_view

    bpy.context.view_layer.update()
    for k, p in LAYOUT_PTS.items():
        v = world_to_camera_view(sc, co, Vector(p))
        print(f"LAYOUT {k:14s} x={v.x:5.2f} y={1 - v.y:5.2f} d={v.z:6.1f}")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    setup_render(sc)
    sky()

    # the camera ----------------------------------------------------------------------------------
    cz = max(CAM_Z, gz(*CAM_XY) + 1.6)
    cam = bpy.data.cameras.new("cam")
    cam.lens = LENS
    cam.sensor_width = 36.0
    cam.clip_start = 0.2
    cam.clip_end = 20000.0
    cam.dof.use_dof = True
    cam.dof.focus_distance = 28.0
    cam.dof.aperture_fstop = 2.8
    co = bpy.data.objects.new("cam", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    co.location = Vector((CAM_XY[0], CAM_XY[1], cz))
    co.rotation_euler = (Vector(CAM_TARGET) - co.location).to_track_quat("-Z", "Y").to_euler()

    cam_ground = (CAM_XY[0], CAM_XY[1])
    land = terrain(cam_ground)
    land.data.materials.append(land_material(paint_mask()))

    if SCATTER:
        NO_GRASS.extend([(HOME_XY[0], HOME_XY[1], 7.5)])
        meadow(cam_ground, 25000 if PREVIEW else 90000, 8 if PREVIEW else 14)
        bpy.context.scene.cycles_curves.shape = "RIBBONS"

    # the ark
    d, shown = ark_states()
    pa.place_ark(pv, d, shown, lod=False)

    # No staging (candidate A found that, seen along the wall, a platform's far poles stand under the
    # middle of its near edge: a T; and its ramp would be a second ramp beside the entrance's).
    mark("door", 5.5, -A.YH, 2.0)
    mark("ark_far_end", -66.75, -A.YH, 12.9)
    mark("near_corner", 66.75, -A.YH, 8.3)
    mark("ne_corner", 66.75, A.YH, 8.3)

    # the building ground's stores
    for name, x, y, yaw in GEAR:
        place(name, x, y, math.radians(yaw), z=0.0)
        mark(name, x, y, 1.0)

    # the home
    hx, hy = HOME_XY
    place("home_courtyard", hx, hy, HOME_YAW, z=0.0)
    mark("home", hx, hy, 2.0)

    # the family at work ------------------------------------------------------------------------
    # Noah at the foot of the east end wall, a wooden mallet driving a peg into its lowest courses
    nx, ny = NOAH_AT
    turn_wall = turn_for(90.0)
    figure("figure_noah", "fell", 0.15, nx, ny, turn_wall, z=0.0, props=False)
    mallet_in_hand("figure_noah", "fell", 0.15, nx, ny, turn_wall, 0.0)
    mark("noah", nx, ny, 1.7)
    # Shem hewing a log with an adze, near the camera, side-on
    lx, ly, lyaw = SHEM_LOG
    log_on_stones(lx, ly, math.radians(lyaw))
    f = Vector((math.cos(math.radians(lyaw)), math.sin(math.radians(lyaw)), 0))
    side = Vector((f.y, -f.x, 0))
    to_cam = Vector((CAM_XY[0] - lx, CAM_XY[1] - ly, 0)).normalized()
    if side.dot(to_cam) < 0:  # he stands on the far side of the log, facing the camera's side
        side = -side
    sp = Vector((lx, ly, 0)) + f * 0.8 - side * 0.72
    figure("figure_shem", "hew", 0.35, sp.x, sp.y, turn_for(math.degrees(math.atan2(side.y, side.x))), z=0.0)
    mark("shem", sp.x, sp.y, 1.7)
    # Ham bringing a hewn beam to the near end, its back end trailing on the ground
    hmx, hmy, hdeg = HAM
    ht = turn_for(hdeg)
    figure("figure_ham", "carry", 0.3, hmx, hmy, ht, z=0.0, props=False)
    beam_on_shoulder("figure_ham", "carry", 0.3, hmx, hmy, ht, 0.0)
    mark("ham", hmx, hmy, 1.7)
    # Japheth dragging a log out of the woods to the log pile
    jx, jy, jdeg = JAPHETH
    jt = turn_for(jdeg)
    figure("figure_japheth", "walk", 0.1, jx, jy, jt, z=None)
    log_on_rope("figure_japheth", "walk", 0.1, jx, jy, jt, gz(jx, jy))
    mark("japheth", jx, jy, 1.7)

    # at the home (positions in the home's own frame; its yard opens toward local -y)
    home_m = Matrix.Translation((hx, hy, 0.0)) @ Matrix.Rotation(HOME_YAW, 4, "Z")
    ob = T.Builder()
    from models_buildings import oven

    oven(ob, (-2.2, -6.55, 0.0), 61.0)
    # a reed mat with grain spread on it to dry, in front of the yard wall
    lo, hi = Vector((1.6, -7.6, 0.0)), Vector((3.4, -6.4, 0.025))
    ob.rounded_box((lo + hi) / 2, (hi - lo) / 2, 0.008, (2, 2, 1), "thatch", lambda p_, n_: T.col_mix(linear("straw_dark"), linear("straw"), 0.5 + 0.4 * math.sin(p_.x * 45.0)))
    for k, (gx_, gy_) in enumerate(((2.1, -7.1), (2.75, -6.8), (2.9, -7.3))):
        ob.blob((gx_, gy_, 0.02), (0.28, 0.22, 0.07), "soil", linear("straw"), subdiv=2, amp=0.15, seed=70 + k, cuts=[((0, 0, -1), 0.0)])
    # jars and baskets by the yard wall, not in a row
    from models_buildings import jar

    for k, (jx_, jy_, hh, rr) in enumerate(((-4.6, -4.0, 0.62, 0.2), (-4.75, -3.3, 0.45, 0.16), (4.55, -2.2, 0.55, 0.18))):
        jar(ob, (jx_, jy_, 0.0), hh, rr, 80 + k)
    for k, (bx_, by_, br) in enumerate(((-4.1, -5.3, 0.26), (3.7, -8.1, 0.22), (-0.6, -5.4, 0.2))):
        ob.lathe([(0.0, 0.0), (br * 0.8, 0.0), (br, br * 0.5), (br * 1.05, br * 0.9), (br * 0.95, br * 0.92), (0.0, br * 0.55)], 12, "thatch",
                 lambda j, kk, p_: T.col_mix(linear("straw_dark"), linear("straw"), 0.45 + 0.35 * math.sin(p_.z * 60.0)), center=(bx_, by_, 0.0), wobble=0.04, seed=90 + k)
    o = builder_object(ob, "home_outside")
    o.matrix_world = home_m
    # seen side-on, so that each bent figure reads: Noah's wife at the oven's mouth side, Japheth's
    # wife at the drying grain; Ham's wife sitting by the grain
    ox, oy = home_pt(-3.25, -6.55)
    figure("figure_noah_wife", "stoop", 1.0, ox, oy, HOME_YAW + math.pi / 2, z=0.0)
    gx, gy = home_pt(3.95, -7.1)
    figure("figure_japheth_wife", "stoop", 0.4, gx, gy, HOME_YAW - math.pi / 2, z=0.0)
    wx, wy = home_pt(1.1, -5.6)
    figure("figure_ham_wife", "sit_b", 2.0, wx, wy, HOME_YAW - math.pi / 2, z=0.0)
    jx2, jy2 = SHEM_WIFE
    ox_, oy_ = home_pt(1.1, -5.0)
    figure("figure_shem_wife", "carry_jar", 0.62, jx2, jy2, turn_for(math.degrees(math.atan2(oy_ - jy2, ox_ - jx2))), z=None)
    mark("shem_wife", jx2, jy2, 1.6)
    mark("noah_wife", ox, oy, 1.2)

    # sheep grazing in the near grass, placed by where they stand in the picture
    import title_sheep

    for kind, sx, sy, deg, pose, seed, look in SHEEP:
        gx_, gy_ = ground_at_screen(sc, co, sx, sy)
        title_sheep.make_sheep(kind, (gx_, gy_, gz(gx_, gy_) - 0.02), math.radians(deg), pose, seed, math.radians(look))
        SHEEP_AT.append((gx_, gy_))
        mark(f"sheep{seed}", gx_, gy_, 0.6)

    # trees: a few dense woods on the hills and the spur, open meadow between ---------------------
    rng = random.Random(41)
    cyp = [f"conifer_cypress_{c}" for c in "abcdef"]
    pines = [f"conifer_pine_{c}" for c in "abcdef"]
    a0 = math.atan2(CAM_TARGET[1] - CAM_XY[1], CAM_TARGET[0] - CAM_XY[0])
    n_try = 60000 if SCATTER else 6000
    planted = 0
    for _ in range(n_try):
        a = a0 + math.radians(rng.uniform(-40.0, 36.0))
        dist = 150.0 * (2600.0 / 150.0) ** (rng.random() ** 0.85)
        tx, ty = CAM_XY[0] + math.cos(a) * dist, CAM_XY[1] + math.sin(a) * dist
        X1, Y1 = np.array([tx]), np.array([ty])
        if flat_weight(X1, Y1)[0] > 0.02:
            continue
        # nothing that would throw its shadow on the ark (the sun is low in the south-west)
        if -180.0 < tx < 75.0 and -140.0 < ty < 14.0:
            continue
        if forest_field(X1, Y1)[0] < 0.5 or rng.random() > 0.75:
            continue
        far = dist > 180.0
        r = rng.random()
        # inside the woods the umbrella pines' crowns close into a canopy; cypresses at the edges
        edge = forest_field(X1 + 25.0, Y1)[0] < 0.5 or forest_field(X1 - 25.0, Y1)[0] < 0.5 or forest_field(X1, Y1 + 25.0)[0] < 0.5 or forest_field(X1, Y1 - 25.0)[0] < 0.5
        m = rng.choice(cyp) if (edge or r < 0.55) else rng.choice(pines)
        sc_ = rng.uniform(0.9, 1.4) * (1.0 + dist / 1800.0)
        place(m + ("_lod1" if far else ""), tx, ty, rng.uniform(0, math.tau), sc_, dz=-0.3)
        planted += 1
    print("trees planted", planted)
    # cloud shadows on the far land
    if SCATTER:
        cloud_shadows((CAM_XY[0], CAM_XY[1]))
    # a few tall cypresses at the left edge frame the picture (and give the title's plaque a calm,
    # dark ground behind it)
    for (tx, ty, sc_, m) in FRAME_TREES:
        for o in place(m, tx, ty, rng.uniform(0, math.tau), sc_, dz=-0.2):
            o.visible_shadow = False  # their long shadows would fall on the ark's wall

    # scrub and stones in the meadow
    if SCATTER:
        for _ in range(300):
            a = a0 + math.radians(rng.uniform(-30.0, 28.0))
            dist = 16.0 + 110.0 * rng.random() ** 0.7
            tx, ty = CAM_XY[0] + math.cos(a) * dist, CAM_XY[1] + math.sin(a) * dist
            trod, chips, core = mask_fields(np.array([tx]), np.array([ty]))
            if trod[0] > 0.2 or (abs(tx) < 70.0 and abs(ty) < 14.0):
                continue
            if math.hypot(tx - HOME_XY[0], ty - HOME_XY[1]) < 16.0 or any(math.hypot(tx - p[0], ty - p[1]) < 4.0 for p in SHEEP_AT):
                continue
            r = rng.random()
            if r < 0.6:
                place(rng.choice(["scrub_a", "scrub_b", "scrub_c"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.5, 1.05), dz=-0.04)
            elif r < 0.75:
                place(rng.choice(["fern_a", "fern_b"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.8, 1.2), dz=-0.03)
            elif r < 0.78:
                place(rng.choice(["pebbles_a", "pebbles_b", "rock_cluster"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.7, 1.3), dz=-0.08)
            elif r < 0.8 and dist > 30.0:
                place(rng.choice(["rock_boulder_a", "rock_boulder_b", "rock_split"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.4, 0.8), dz=-0.15)
        # chips, offcuts and stones on the building ground
        for _ in range(900):
            tx, ty = rng.uniform(20.0, 100.0), rng.uniform(-40.0, 13.0)
            if abs(tx) < 67.5 and abs(ty) < 12.0:
                continue
            trod, chips, core = mask_fields(np.array([tx]), np.array([ty]))
            if trod[0] < 0.5 or core[0] > 0.3 or math.hypot(tx - HOME_XY[0], ty - HOME_XY[1]) < 8.0:
                continue
            r = rng.random()
            if r < 0.08 and chips[0] > 0.3:
                place("ark_chips", tx, ty, rng.uniform(0, math.tau), rng.uniform(0.3, 0.55), dz=-0.08)
            elif r < 0.16:
                place(rng.choice(["pebbles_a", "pebbles_b"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.6, 1.0), dz=-0.04)
            elif r < 0.8:
                place(rng.choice(["grass_patch_a", "grass_patch_b", "grass_patch_c"]), tx, ty, rng.uniform(0, math.tau), rng.uniform(0.5, 0.9), dz=-0.04)

    # a few low bushes and stones in the near grass at the bottom right, to give the foreground depth
    if SCATTER:
        for sx_, sy_, m, scl in FOREGROUND:
            gx_, gy_ = ground_at_screen(sc, co, sx_, sy_)
            place(m, gx_, gy_, rng.uniform(0, math.tau), scl, dz=-0.05)

    # a thin smoke from the oven, drifting away
    if SMOKE:
        smoke(home_pt(-2.2, -6.55))

    weather_timber()
    apply_haze()
    report_layout(sc, co)

    if BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "8"
    sc.render.filepath = OUT
    exr = os.path.splitext(OUT)[0] + ".exr"
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    sc.render.filepath = exr
    bpy.ops.render.render(write_still=True)
    finish(sc, exr, OUT)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
