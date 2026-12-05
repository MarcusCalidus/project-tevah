"""Textures our own scripts paint: the needle cards of the conifers.

A needle twig (a stem with needles set along it at uneven angles) and a cypress sprig (a stem with
short forking sprays of scale leaves) are built as real geometry and rendered from straight above
with Blender's Workbench renderer onto a transparent background. The pictures are grey-scale
detail with an alpha mask: the hue comes from the model's vertex colour (the palette), as for the
photographed textures (README, "What a model file holds").

Output, 256 x 512 px, the stem running from the bottom centre to the top:
  assets/textures/needle_cards/needle_twig.png
  assets/textures/needle_cards/cypress_sprig.png
"""

import math
import os
import random

import bpy

from tevah_lib import Vector

SIZE = (256, 512)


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
            w = (0.03, 0.022, 0.016)[depth] * (1 - 0.5 * s / steps)
            side = Vector((-d.y, d.x, 0)) * w
            i = len(verts)
            verts.extend([tuple(prev - side), tuple(p - side * 0.85), tuple(p + side * 0.85), tuple(prev + side)])
            faces.append((i, i + 1, i + 2, i + 3))
            shades.append(rng.uniform(0.6, 0.95))
            prev = p
            if depth < 2 and s < steps:
                for sgn in (1, -1):
                    if depth == 1 and rng.random() < 0.35:
                        continue
                    turn = math.radians(rng.uniform(30, 50)) * sgn
                    nd = Vector((d.x * math.cos(turn) - d.y * math.sin(turn), d.x * math.sin(turn) + d.y * math.cos(turn), 0))
                    sub = length * (0.42 if depth == 0 else 0.5) * (1 - 0.6 * s / steps) * rng.uniform(0.8, 1.1)
                    spray(p, nd, sub, depth + 1)

    spray(Vector((0, -0.48, 0)), Vector((0, 1, 0)), 0.95, 0)
    return verts, faces, shades


def render(kind, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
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
    sc.render.resolution_x, sc.render.resolution_y = SIZE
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
    return entries
