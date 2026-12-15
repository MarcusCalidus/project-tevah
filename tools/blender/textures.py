"""Textures our own scripts paint: the needle cards of the conifers and the plant cards of the
ground's dressing.

A needle twig (a stem with needles set along it at uneven angles) and a cypress sprig (a stem with
short forking sprays of scale leaves) are built as real geometry and rendered from straight above
with Blender's Workbench renderer onto a transparent background. The pictures are grey-scale
detail with an alpha mask: the hue comes from the model's vertex colour (the palette), as for the
photographed textures (README, "What a model file holds").

Output, 256 x 512 px, the stem running from the bottom centre to the top:
  assets/textures/needle_cards/needle_twig.png
  assets/textures/needle_cards/cypress_sprig.png

The plant cards (models_plants.py) are made the same way, each with its base at the bottom centre:
  assets/textures/plant_cards/grass_tuft.png    128 x 256  a tuft of grass blades fanning up and
                                                           out from one root, none crossing another
  assets/textures/plant_cards/scrub_sprig.png   256 x 256  a woody sprig of low scrub, forking, with
                                                           small oval leaves
  assets/textures/plant_cards/fern_frond.png    128 x 512  a fern frond: a stem with leaflets set
                                                           alternately along it at a forward slant
  assets/textures/plant_cards/reed_stems.png    256 x 512  a clump of reeds: stems of unequal height,
                                                           three with a slim nodding plume, and long
                                                           blades rising from the foot that arch out
                                                           near their tips (no leaves in tiers)
No two parts of a card meet at a right angle: blades, leaves and leaflets leave their stems at
sharp angles and fan without crossing (CONTRIBUTING section 3).
"""

import math
import os
import random

import bpy

from tevah_lib import Vector

SIZE = (256, 512)
# picture size of each plant card (px), and its orthographic frame (width, height) in card units
PLANT_SIZES = {"grass": (128, 256), "scrub": (256, 256), "fern": (128, 512), "reed": (256, 512)}


def _mesh(name, verts, faces, shades):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    col = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for poly, s in zip(me.polygons, shades):
        for k in range(poly.loop_total):
            col.data[poly.loop_start + k].color = (s, s, s, 1.0)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _needle(verts, faces, shades, base, direction, length, width, shade_base, shade_tip):
    """A needle as a thin tapering quad pair (two triangles), base to tip."""
    d = direction.normalized()
    side = Vector((-d.y, d.x, 0)) * width
    tip = base + d * length
    mid = base + d * length * 0.35
    i = len(verts)
    verts += [tuple(base - side * 0.5), tuple(mid - side), tuple(tip), tuple(mid + side), tuple(base + side * 0.5)]
    faces += [(i, i + 1, i + 3, i + 4), (i + 1, i + 2, i + 3)]
    shades += [shade_base, shade_tip]


def twig(rng):
    """Pine-like twig: a slightly curved stem, needles in tufts pointing forward, longer in the middle."""
    verts, faces, shades = [], [], []
    stem = [Vector((0.02 * math.sin(t * 2.5), -0.48 + 0.95 * t, 0)) for t in [i / 20 for i in range(21)]]
    for k in range(20):
        a, b = stem[k], stem[k + 1]
        w = 0.012 * (1 - k / 22)
        side = Vector((-(b - a).y, (b - a).x, 0)).normalized() * w
        i = len(verts)
        verts += [tuple(a - side), tuple(b - side * 0.9), tuple(b + side * 0.9), tuple(a + side)]
        faces.append((i, i + 1, i + 2, i + 3))
        shades.append(0.35)
    for k in range(230):
        t = rng.random() ** 0.85
        p = stem[0].lerp(stem[-1], t)
        p.x += 0.02 * math.sin(t * 2.5)
        side = 1 if rng.random() < 0.5 else -1
        ang = math.radians(rng.uniform(25, 62)) * side
        d = Vector((math.sin(ang), math.cos(ang), 0))
        L = (0.16 + 0.12 * math.sin(math.pi * min(1.0, t * 1.1))) * rng.uniform(0.75, 1.1)
        _needle(verts, faces, shades, p, d, L, 0.0055, rng.uniform(0.35, 0.55), rng.uniform(0.75, 1.0))
    return verts, faces, shades


def sprig(rng):
    """Cypress-like sprig: a stem with short, forking, upward sprays of scale leaves."""
    verts, faces, shades = [], [], []

    def spray(base, d, length, depth):
        steps = 8 if depth == 0 else 5
        prev = base
        for s in range(1, steps + 1):
            p = base + d * length * s / steps
            # broad sprays, so a card covers most of its picture and the column reads dense
            w = (0.042, 0.034, 0.027)[depth] * (1 - 0.4 * s / steps)
            side = Vector((-d.y, d.x, 0)) * w
            i = len(verts)
            verts.extend([tuple(prev - side), tuple(p - side * 0.85), tuple(p + side * 0.85), tuple(prev + side)])
            faces.append((i, i + 1, i + 2, i + 3))
            shades.append(rng.uniform(0.6, 0.95))
            prev = p
            if depth < 2 and s < steps:
                for sgn in (1, -1):
                    if depth == 1 and rng.random() < 0.12:
                        continue
                    turn = math.radians(rng.uniform(30, 50)) * sgn
                    nd = Vector((d.x * math.cos(turn) - d.y * math.sin(turn), d.x * math.sin(turn) + d.y * math.cos(turn), 0))
                    sub = length * (0.42 if depth == 0 else 0.5) * (1 - 0.6 * s / steps) * rng.uniform(0.8, 1.1)
                    spray(p, nd, sub, depth + 1)

    spray(Vector((0, -0.48, 0)), Vector((0, 1, 0)), 0.95, 0)
    return verts, faces, shades


# ----- plant cards (models_plants.py) ------------------------------------------------------------


def _rot2(d, a):
    return Vector((d.x * math.cos(a) - d.y * math.sin(a), d.x * math.sin(a) + d.y * math.cos(a), 0))


def _ribbon(verts, faces, shades, pts, widths, shade0, shade1, z):
    """A tapering strip along a polyline (a blade, a stem, a leaf), lying at height z."""
    n = len(pts)
    left, right = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        side = Vector((-d.y, d.x, 0)) * (widths[i] / 2)
        left.append(len(verts))
        verts.append((p.x - side.x, p.y - side.y, z))
        right.append(len(verts))
        verts.append((p.x + side.x, p.y + side.y, z))
    for i in range(n - 1):
        faces.append((left[i], right[i], right[i + 1], left[i + 1]))
        shades.append(shade0 + (shade1 - shade0) * (i + 0.5) / (n - 1))


def _curve(base, d, length, bend, steps):
    """Points from `base` along direction `d`, turning by `bend` radians over the length."""
    pts = [Vector(base)]
    for k in range(1, steps + 1):
        d = _rot2(d, bend / steps)
        pts.append(pts[-1] + d * (length / steps))
    return pts


def grass(rng):
    """A loose tuft of thin grass blades, upright in the middle and arching out at the sides, the
    lengths uneven, a few dry ones lighter. The roots are spread along the card's foot (no dense,
    dark middle), and bases and angles are in order across the tuft, so no blade crosses another."""
    verts, faces, shades = [], [], []
    n = 17
    for i in range(n):
        u = (i + rng.uniform(0.25, 0.75)) / n
        a = math.radians((u - 0.5) * 2 * 30)
        base = Vector((-0.15 + 0.3 * u, -0.49, 0))
        d = Vector((math.sin(a), math.cos(a), 0))
        outer = abs(u - 0.5) * 2
        L = (0.95 - 0.4 * outer ** 1.3) * rng.uniform(0.55, 1.0) ** 0.7
        bend = -math.copysign(1, u - 0.5) * (0.05 + 0.6 * outer ** 1.4) * rng.uniform(0.6, 1.3) * (0.5 + 0.6 * L)
        pts = _curve(base, d, L, bend, 8)
        w = rng.uniform(0.016, 0.024)
        widths = [w * min(1.0, (1 - k / 8) * 1.6) ** 0.9 for k in range(9)]
        dry = rng.random() < 0.3
        _ribbon(verts, faces, shades, pts, widths, rng.uniform(0.72, 0.8), (rng.uniform(0.95, 1.0) if dry else rng.uniform(0.85, 0.95)), rng.uniform(0, 1))
    return verts, faces, shades


def _leaf(verts, faces, shades, base, d, length, width, shade, z, sides=10):
    """A small oval leaf from its stalk end along d."""
    side = Vector((-d.y, d.x, 0))
    ring = []
    for k in range(sides):
        a = 2 * math.pi * k / sides
        x = (1 - math.cos(a)) / 2  # 0 at the stalk, 1 at the tip
        y = math.sin(a) * (0.5 * width) * (1 - 0.25 * x)
        p = base + d * (x * length) + side * y
        ring.append(len(verts))
        verts.append((p.x, p.y, z))
    faces.append(tuple(ring))
    shades.append(shade)


def scrub(rng):
    """A woody sprig of low scrub: a stem forking into twigs at sharp angles, every twig set with
    small oval leaves leaning forward along it, densest at the ends."""
    verts, faces, shades = [], [], []
    twigs = []

    def branch(base, d, length, depth, side):
        pts = _curve(base, d, length, rng.uniform(-0.25, 0.25), 6)
        w0 = (0.022, 0.014, 0.009)[depth]
        _ribbon(verts, faces, shades, pts, [w0 * (1 - 0.6 * k / 6) for k in range(7)], 0.25, 0.32, 0.01 * depth)
        twigs.append((pts, depth))
        if depth < 2:
            for k, t in enumerate((0.3, 0.5, 0.68)[: 3 - depth]):
                i = int(t * 6)
                sgn = side if k % 2 == 0 else -side
                nd = _rot2((pts[i + 1] - pts[i]).normalized(), sgn * math.radians(rng.uniform(26, 40)))
                branch(pts[i], nd, length * rng.uniform(0.5, 0.65), depth + 1, sgn)

    branch(Vector((0, -0.49, 0)), Vector((0.05, 1, 0)).normalized(), 0.8, 0, 1 if rng.random() < 0.5 else -1)
    for pts, depth in twigs:
        for i in range(1, len(pts) - 1):
            for _ in range((2, 3, 4)[depth]):
                d = (pts[i + 1] - pts[i]).normalized()
                t = rng.uniform(0, 1)
                p = pts[i].lerp(pts[i + 1], t)
                sgn = 1 if rng.random() < 0.5 else -1
                ld = _rot2(d, sgn * math.radians(rng.uniform(28, 52)))
                L = rng.uniform(0.055, 0.08)
                _leaf(verts, faces, shades, p, ld, L, L * rng.uniform(0.42, 0.55), rng.uniform(0.45, 0.9), 0.05 + rng.uniform(0, 0.5))
        # a bunch of leaves at the twig's end
        end, d = pts[-1], (pts[-1] - pts[-2]).normalized()
        for k in range(4):
            ld = _rot2(d, math.radians(rng.uniform(-38, 38)))
            L = rng.uniform(0.06, 0.085)
            _leaf(verts, faces, shades, end, ld, L, L * 0.5, rng.uniform(0.55, 0.95), 0.6 + rng.uniform(0, 0.3))
    return verts, faces, shades


def fern(rng):
    """A fern frond: a short bare stalk, then long narrow leaflets set alternately on both sides of
    the stem, slanting forward (never square to it), longest below the middle and tapering to the tip."""
    verts, faces, shades = [], [], []
    stem = _curve(Vector((0, -0.49, 0)), Vector((0.02, 1, 0)).normalized(), 0.93, -0.06, 24)
    _ribbon(verts, faces, shades, stem, [0.011 * (1 - 0.75 * k / 24) for k in range(25)], 0.3, 0.45, 0.5)
    pairs = 20
    for k in range(pairs * 2):
        t = 0.1 + 0.9 * (k + 0.5 * (k % 2)) / (pairs * 2)
        i = min(23, int(t * 24))
        p = stem[i].lerp(stem[i + 1], min(1.0, t * 24 - i))
        d = (stem[i + 1] - stem[i]).normalized()
        sgn = 1 if k % 2 == 0 else -1
        L = 0.118 * math.sin(math.pi * min(1.0, 0.1 + 0.88 * t)) ** 0.7 * rng.uniform(0.92, 1.05)
        if L < 0.014:
            continue
        ld = _rot2(d, sgn * math.radians(rng.uniform(58, 66)))
        # a long, narrow leaflet, widest a third of the way out, its tip bowed toward the frond's tip
        pts = _curve(p, ld, L, -sgn * 0.35, 6)
        widths = [0.022 * math.sin(math.pi * min(1.0, 0.2 + 0.8 * j / 6)) ** 0.6 * (1 - j / 6) ** 0.4 for j in range(7)]
        _ribbon(verts, faces, shades, pts, widths, rng.uniform(0.55, 0.7), rng.uniform(0.8, 1.0), 0.3 + 0.001 * k)
    return verts, faces, shades


def _arch(base, d, length, bend, steps):
    """Points from `base` along `d`, nearly straight low down and turning by `bend` radians in all,
    most of it near the tip (a blade that rises and arches over at its end)."""
    pts = [Vector(base)]
    weights = [(k / steps) ** 2 for k in range(1, steps + 1)]
    total = sum(weights)
    for w in weights:
        d = _rot2(d, bend * w / total)
        pts.append(pts[-1] + d * (length / steps))
    return pts


def reed(rng):
    """A clump of reeds as it grows (step 26g): stems and long narrow blades all rising from the foot.
    The stems fan a little and are of unequal height; three of them end in a slim, uneven, nodding
    plume (never a cone or a ball). The blades leave the clump low, rise beside the stems and arch out
    only near their tips, so no leaves stand in tiers down a stem and the clump is widest high up,
    never a triangle on its base (CONTRIBUTING section 3: a conifer is never drawn; step 13b's card
    set short leaves at five even heights up every stem and read as a small conifer)."""
    verts, faces, shades = [], [], []
    n = 7
    # unequal heights in a shuffled order: no row of tops at one height, no steps from the middle out
    heights = [0.97, 0.9, 0.82, 0.93, 0.74, 0.86, 0.79]
    rng.shuffle(heights)
    plumes = set(rng.sample(range(n), 3))
    for i in range(n):
        u = (i + rng.uniform(0.3, 0.7)) / n
        a = math.radians((u - 0.5) * 2 * 9 + rng.uniform(-1.5, 1.5))
        base = Vector((-0.035 + 0.07 * u, -0.49, 0))
        d = Vector((math.sin(a), math.cos(a), 0))
        H = heights[i] * rng.uniform(0.97, 1.0)
        side = -1 if u < 0.5 else 1
        stem = _arch(base, d, H, -side * rng.uniform(0.04, 0.14), 12)
        _ribbon(verts, faces, shades, stem, [0.010 * (1 - 0.55 * k / 12) for k in range(13)], 0.4, 0.75, 0.2 + 0.01 * i)
        if i in plumes:
            # the seed head: a slim, uneven plume a little longer than a hand, nodding to one side
            tip = stem[-1]
            td = (stem[-1] - stem[-2]).normalized()
            nod = side * rng.uniform(0.25, 0.45)
            L = rng.uniform(0.09, 0.12)
            pts = _arch(tip - td * 0.01, td, L, -nod, 6)
            w = [0.012, 0.022, 0.026, 0.023, 0.019, 0.012, 0.004]
            _ribbon(verts, faces, shades, pts, [x * rng.uniform(0.75, 1.15) for x in w], 0.55, 0.7, 0.9)
            # a few wisps along it, at sharp angles and uneven places: a ragged edge, not a smooth spindle
            for k in range(4):
                j = rng.randint(1, 4)
                sgn = 1 if k % 2 else -1
                wd = _rot2((pts[j + 1] - pts[j]).normalized(), sgn * math.radians(rng.uniform(12, 24)))
                wl = rng.uniform(0.025, 0.045)
                _ribbon(verts, faces, shades, _curve(pts[j], wd, wl, -sgn * 0.2, 3), [0.006, 0.005, 0.003, 0.001], 0.6, 0.75, 0.91)
    # the blades: long and narrow, all from the foot (the lowest seventh of the card), on both sides,
    # their bases and lengths uneven, nearly upright low down and arching outward near the tip
    blades = 12
    for k in range(blades):
        u = (k + rng.uniform(0.2, 0.8)) / blades
        side = -1 if u < 0.5 else 1
        out = abs(u - 0.5) * 2
        base = Vector((-0.05 + 0.1 * u, -0.49 + rng.uniform(0.0, 0.13), 0))
        a = math.radians(side * (3 + 11 * out) + rng.uniform(-2, 2))
        d = Vector((math.sin(a), math.cos(a), 0))
        L = rng.uniform(0.5, 0.82)
        bend = -side * math.radians(rng.uniform(16, 32)) * (0.6 + 0.5 * out)
        pts = _arch(base, d, L, bend, 10)
        wmax = rng.uniform(0.016, 0.021)
        widths = [wmax * min(1.0, 0.75 + s / 8) * (1 - s / 10) ** 0.6 for s in range(11)]
        _ribbon(verts, faces, shades, pts, widths, 0.45, rng.uniform(0.75, 1.0), 0.4 + rng.uniform(0, 0.4))
    return verts, faces, shades


PLANTS = {"grass": grass, "scrub": scrub, "fern": fern, "reed": reed}
PLANT_SEEDS = {"grass": 2101, "scrub": 2202, "fern": 2303, "reed": 2404}


def render(kind, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    if kind in PLANTS:
        rng = random.Random(PLANT_SEEDS[kind])
        verts, faces, shades = PLANTS[kind](rng)
    else:
        rng = random.Random(1234 if kind == "twig" else 4321)
        verts, faces, shades = (twig if kind == "twig" else sprig)(rng)
    _mesh(kind, verts, faces, shades)
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.ortho_scale = 1.0
    co = bpy.data.objects.new("cam", cam)
    co.location = (0, 0, 5)
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "FLAT"
    sh.color_type = "VERTEX"
    sc.display.render_aa = "16"
    sc.render.film_transparent = True
    size = PLANT_SIZES.get(kind, SIZE)
    sc.render.resolution_x, sc.render.resolution_y = size
    if size[0] == size[1]:
        cam.ortho_scale = 1.0
    sc.render.resolution_percentage = 100
    try:
        sc.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.compression = 100
    # no date, time or render time in the file's metadata: the same run gives the same bytes
    for prop in dir(sc.render):
        if prop.startswith("use_stamp"):
            setattr(sc.render, prop, False)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def build_all(root):
    out = os.path.join(root, "assets", "textures", "needle_cards")
    os.makedirs(out, exist_ok=True)
    entries = []
    for kind, name, title in (("twig", "needle_twig", "Needle card: a pine-like twig, grey-scale with alpha, painted by our own script"), ("sprig", "cypress_sprig", "Needle card: a cypress-like sprig of scale leaves, grey-scale with alpha, painted by our own script")):
        path = os.path.join(out, name + ".png")
        render(kind, path)
        entries.append({"path": f"assets/textures/needle_cards/{name}.png", "kind": "texture", "title": title, "source": "tools/blender/textures.py", "author": "Project Tevah (own Blender script)", "licence": "own"})
    entries.extend(build_plants(root))
    return entries


PLANT_TITLES = {
    "grass_tuft": ("grass", "Plant card: a tuft of grass blades fanning from one root, grey-scale with alpha, painted by our own script"),
    "scrub_sprig": ("scrub", "Plant card: a woody sprig of low scrub with small oval leaves, grey-scale with alpha, painted by our own script"),
    "fern_frond": ("fern", "Plant card: a fern frond with leaflets slanting forward along its stem, grey-scale with alpha, painted by our own script"),
    "reed_stems": ("reed", "Plant card: reed stems fanning at a slant with long leaves, grey-scale with alpha, painted by our own script"),
}


def build_plants(root):
    """The plant cards of the ground's dressing (models_plants.py)."""
    out = os.path.join(root, "assets", "textures", "plant_cards")
    os.makedirs(out, exist_ok=True)
    entries = []
    for name, (kind, title) in PLANT_TITLES.items():
        render(kind, os.path.join(out, name + ".png"))
        entries.append({"path": f"assets/textures/plant_cards/{name}.png", "kind": "texture", "title": title, "source": "tools/blender/textures.py", "author": "Project Tevah (own Blender script)", "licence": "own"})
    return entries
