"""Render contact sheets of every model with Blender's own renderer (EEVEE).

Run (from the repository root, after the build):
    blender --background --factory-startup --python tools/blender/preview.py
    blender ... --python tools/blender/preview.py -- --only trees,buildings

Writes into tools/out/models/ (git-ignored), per page of models:
  <page>_tilt.png   the game's tilted view at its closest zoom: from the south, 36 degrees above
                    the ground (orthographic, so that models side by side are seen alike);
  <page>_low.png    a low side view: from south-south-east, 8 degrees above the ground;
  <page>_top.png    straight from above;
  <page>_phone.png  the game's view where a hex (20 m) is 44 px wide on a phone held sideways:
                    62 degrees above the ground, at that size, enlarged 4x with hard pixels.

    blender ... --python tools/blender/preview.py -- --figures
writes the family's sheets into tools/out/models/figures/: a_row_36.png and a_row_front.png (the eight
in a row, standing), b_scale.png (by a house and a tree: close, middle zoom enlarged 3x, phone enlarged
8x), c_move_<move>.png (six frames across each loop for Shem and Shem's wife: front, 36 degrees and
from the side) and d_rest_files.png (every figure file and its low-detail file as Blender's glTF
importer reads them, with no animation: the rest pose). The figures are skinned on the CPU from the
files' own joints and inverse bind matrices, as the game will do it.

    blender ... --python tools/blender/preview.py -- --ark [a,b,c,d,e,f]
writes the ark's sheets into tools/out/models/ark/ (tools/blender/preview_ark.py says which).

    blender ... --python tools/blender/preview.py -- --animals
writes the herd animals' sheets into tools/out/models/animals/ (tools/blender/preview_animals.py says
which).

    blender ... --python tools/blender/preview.py -- --stand
writes the stand sheets, the picture that matters for the trees: forty trees of mixed habits on one
20 m hex, planted as the game plants a wood (a 2.6 m grid with 0.9 m jitter, a clearing in the
middle, heights 8.4 to 12 m), seen with the game's perspective camera at three distances side by
side: close (36 degrees, the hex fills 72 % of the view's height), middle (50 degrees) and phone
(62 degrees, a hex 44 px wide on an 844 x 390 view, the middle of it enlarged 4x).
  stand_full.png    the full-detail models;
  stand_lod.png     the low-detail models (`<name>_lod1`).

The sun comes from the upper left of the tilted view, as in the game. The sky texture lights the
scene. Materials get the texture set of the same name from assets/textures/ (if there is one),
multiplied as detail onto the palette colour that the model carries in its vertex colours: this is
how we suggest the game combines them.
"""

import math
import os
import random
import sys

sys.dont_write_bytecode = True  # no __pycache__ in the repository
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import models_buildings  # noqa: E402
import models_camp  # noqa: E402
import models_nature  # noqa: E402
import models_plants  # noqa: E402
import models_props  # noqa: E402
import models_trees  # noqa: E402
import models_conifers  # noqa: E402
import glb_io  # noqa: E402
import models_figures  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
MODELS = os.path.join(ROOT, "assets", "models")
TEX = os.path.join(ROOT, "assets", "textures")
OUT = os.path.join(ROOT, "tools", "out", "models")

# The game's camera (src/render/camera.ts on the renderer's branch, read 2026-12-05): perspective,
# 30 degrees vertical field of view, north up, never turning. Its tilt above the ground is 36 degrees
# at the closest zoom and rises with the distance: about 50 at a middle zoom, 62 where a hex is 44 px
# wide on a phone held sideways (844 x 390), and 90 in the flat planning view furthest out.
FOV = 30.0
PITCH_CLOSE = 36.0
PITCH_MIDDLE = 50.0
PITCH_PHONE = 62.0
HEX = 20.0  # metres across the flat sides

# Real size of one tile of each texture set, in metres (UVs are in metres).
TILE_METRES = {
    "bark_conifer": 1.2,
    "wood_hewn": 0.8,
    "wood_end": 0.5,
    "mud_wall": 2.0,
    "rock": 2.0,
    "soil": 2.0,
    "grass": 2.0,
    "earth_trodden": 2.0,
    "thatch": 1.5,
    "garment": 1.0,
    "wood_adzed": 25 * 0.445 / 11,  # the ark's timber (ark_textures.py): eleven tiles to a bay
}
# Foliage cards: grey-scale needle pictures with alpha, UVs 0..1 over the whole picture.
CARDS = {
    "needle_card": "needle_cards/needle_twig.png",
    "cypress_card": "needle_cards/cypress_sprig.png",
    "grass_card": "plant_cards/grass_tuft.png",
    "scrub_card": "plant_cards/scrub_sprig.png",
    "fern_card": "plant_cards/fern_frond.png",
    "reed_card": "plant_cards/reed_stems.png",
}
# Which texture set a material borrows when it has none of its own.
BORROW = {"wood_end": "wood_hewn"}

PAGES = [
    ("trees", [m[0] for m in models_conifers.MODELS]),
    ("wood", [m[0] for m in models_trees.MODELS]),
    ("houses", ["home_courtyard", "store_home", "dwelling_a", "dwelling_b", "dwelling_c", "dwelling_d"]),
    ("settlement", ["settlement_cluster_a", "settlement_cluster_b", "smithy", "smith_wares_weapons"]),
    ("camp", [m[0] for m in models_camp.MODELS if models_camp.CATEGORY[m[0]] == "camp"]),
    ("market", [m[0] for m in models_camp.MODELS if models_camp.CATEGORY[m[0]] == "market"]),
    ("walls", ["wall_straight", "wall_end", "wall_gap", "fence_straight", "fence_end", "fence_gap"]),
    ("ground", ["trestle", "beam_stack", "plank_stack", "pegs_line"]),
    ("props", [m[0] for m in models_props.MODELS]),
    ("nature", [m[0] for m in models_nature.MODELS]),
    ("plants", [m[0] for m in models_plants.MODELS]),
]


def page_filter():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if "--only" in argv:
        return set(argv[argv.index("--only") + 1].split(","))
    return None


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _FIG_MATS.clear()
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 48
    try:
        sc.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("sky")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    sky = os.path.join(TEX, "sky", "sky_day_1k.hdr")
    if os.path.exists(sky):
        env = nt.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(sky)
        nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.55
    # The sun: from the upper left of the tilted view (north-west, high).
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.6
    sun.angle = math.radians(2.0)
    so = bpy.data.objects.new("sun", sun)
    sc.collection.objects.link(so)
    so.rotation_euler = Vector((-1.0, 0.85, -1.6)).to_track_quat("-Z", "Y").to_euler()
    return sc


_mean_cache = {}


def tex_image(set_name, kind):
    path = os.path.join(TEX, set_name, f"{set_name}_{kind}.webp")
    if not os.path.exists(path):
        return None
    img = bpy.data.images.load(path, check_existing=True)
    if kind != "color":
        img.colorspace_settings.name = "Non-Color"
    return img


def mean_colour(img):
    if img.name in _mean_cache:
        return _mean_cache[img.name]
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :3]
    m = px.mean(axis=0)
    m = np.where(m > 1e-4, m, 1.0)
    _mean_cache[img.name] = m
    return m


def preview_material(mat, attr_name):
    base = mat.name.split(".")[0]
    roughness = 0.9
    metallic = 0.0
    if mat.use_nodes:
        old = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if old:
            roughness = old.inputs["Roughness"].default_value
            metallic = old.inputs["Metallic"].default_value
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], outn.inputs["Surface"])
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = attr_name
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if base in CARDS:
        card_material(nt, bsdf, vc, base)
        mat.use_backface_culling = False
        return
    set_name = BORROW.get(base, base)
    color = tex_image(set_name, "color")
    if color is None:
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        return
    tile = TILE_METRES.get(base, 1.5)
    uv = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1 / tile, 1 / tile, 1)
    nt.links.new(uv.outputs["UV"], mapping.inputs["Vector"])
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = color
    nt.links.new(mapping.outputs["Vector"], tc.inputs["Vector"])
    m = mean_colour(color)
    # detail = texture / mean(texture), as grey luminance so that the hue stays the palette's
    lum = float(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2])
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(tc.outputs["Color"], bw.inputs["Color"])
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = lum
    nt.links.new(bw.outputs["Val"], div.inputs[0])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(vc.outputs["Color"], mul.inputs[6])
    nt.links.new(div.outputs["Value"], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    nrm = tex_image(set_name, "normal")
    if nrm is not None:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = nrm
        nt.links.new(mapping.outputs["Vector"], tn.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.8
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    rough = tex_image(set_name, "rough")
    if rough is not None:
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = rough
        nt.links.new(mapping.outputs["Vector"], tr.inputs["Vector"])
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])


def card_material(nt, bsdf, vc, base):
    img = bpy.data.images.load(os.path.join(TEX, CARDS[base]), check_existing=True)
    if img.name not in _mean_cache:
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
        opaque = px[px[:, 3] > 0.5][:, :3]
        lum = float((opaque @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).mean()) if len(opaque) else 1.0
        _mean_cache[img.name] = lum
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = img
    tc.interpolation = "Linear"
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(tc.outputs["Color"], bw.inputs["Color"])
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = _mean_cache[img.name]
    nt.links.new(bw.outputs["Val"], div.inputs[0])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(vc.outputs["Color"], mul.inputs[6])
    nt.links.new(div.outputs["Value"], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(tc.outputs["Alpha"], bsdf.inputs["Alpha"])


def ground(size, centre):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(centre.x, centre.y, -0.002))
    g = bpy.context.active_object
    g.scale = (size, size, 1)
    bpy.ops.object.transform_apply(scale=True)
    me = g.data
    uvl = me.uv_layers.active
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        uvl.data[loop.index].uv = (co.x, co.y)
    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for d in ca.data:
        d.color = (0.16, 0.22, 0.06, 1)
    mat = bpy.data.materials.new("grass")
    me.materials.append(mat)
    preview_material(mat, "Color")


def import_model(name):
    path = os.path.join(MODELS, name + ".glb")
    if not os.path.exists(path):
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    obj = new[0]
    attr = obj.data.color_attributes[0].name if obj.data.color_attributes else "Color"
    for slot in obj.material_slots:
        if slot.material and not slot.material.get("_previewed"):
            preview_material(slot.material, attr)
            slot.material["_previewed"] = True
    return obj


def bounds(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def layout(objs):
    """Place the models in rows along x, front row nearest the camera."""
    gap = 2.5
    row_w_max = max(12.0, 2.2 * math.sqrt(sum((bounds(o)[1].x - bounds(o)[0].x + 2.5) * (bounds(o)[1].y - bounds(o)[0].y + 2.5) for o in objs)))
    x = 0.0
    y = 0.0
    row_depth = 0.0
    placed = []
    for o in objs:
        lo, hi = bounds(o)
        w, d = hi.x - lo.x, hi.y - lo.y
        if x > 0 and x + w > row_w_max:
            y += row_depth + gap * 2
            x = 0.0
            row_depth = 0.0
        o.location.x += x - lo.x
        o.location.y += y - lo.y
        x += w + gap
        row_depth = max(row_depth, d)
        placed.append(o)
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in placed:
        a, b = bounds(o)
        lo = Vector((min(lo.x, a.x), min(lo.y, a.y), min(lo.z, a.z)))
        hi = Vector((max(hi.x, b.x), max(hi.y, b.y), max(hi.z, b.z)))
    return lo, hi


def label(obj, text):
    lo, hi = bounds(obj)
    cu = bpy.data.curves.new(text, "FONT")
    cu.body = text
    cu.size = 0.45
    to = bpy.data.objects.new("label_" + text, cu)
    bpy.context.scene.collection.objects.link(to)
    to.location = ((lo.x + hi.x) / 2 - len(text) * 0.12, lo.y - 1.0, 0.01)
    mat = bpy.data.materials.new("label")
    mat.use_nodes = True
    next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
    cu.materials.append(mat)
    return to


def camera(sc, kind, lo, hi):
    centre = (lo + hi) / 2
    span = max(hi.x - lo.x, hi.y - lo.y) + 4
    cam = bpy.data.cameras.new(kind)
    co = bpy.data.objects.new(kind, cam)
    sc.collection.objects.link(co)
    sc.camera = co
    cam.clip_end = 1000
    if kind == "top":
        cam.type = "ORTHO"
        cam.ortho_scale = span
        co.location = (centre.x, centre.y, hi.z + 50)
        co.rotation_euler = (0, 0, 0)
        return co
    if kind == "low":
        el, az = math.radians(8), math.radians(20)
    elif kind == "side":
        el, az = math.radians(PITCH_CLOSE), math.radians(90)
    elif kind == "back":
        el, az = math.radians(PITCH_CLOSE), math.radians(180)
    elif kind == "far":
        el, az = math.radians(PITCH_PHONE), 0.0
    else:
        el, az = math.radians(PITCH_CLOSE), 0.0
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    target = Vector((centre.x, centre.y, (lo.z + hi.z) * (0.5 if kind == "low" else 0.3)))
    cam.type = "ORTHO"
    cam.ortho_scale = (hi.x - lo.x) + 4 if kind == "low" else span
    co.location = target + d * 120
    co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    return co


def render(sc, path, res):
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.filepath = path
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)


def enlarge(path, factor):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    big = px.repeat(factor, axis=0).repeat(factor, axis=1)
    out = bpy.data.images.new("big", w * factor, h * factor, alpha=True)
    out.pixels = big.ravel()
    out.filepath_raw = path
    out.file_format = "PNG"
    out.save()


def compose(paths, out):
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        imgs.append(np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4))
        bpy.data.images.remove(im)
        os.remove(p)
    h = max(i.shape[0] for i in imgs)
    row = np.concatenate([np.pad(i, ((h - i.shape[0], 0), (0, 4), (0, 0)), constant_values=1.0) for i in imgs], axis=1)
    img = bpy.data.images.new("each", row.shape[1], row.shape[0], alpha=True)
    img.pixels = row.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()


def render_each(names):
    """One picture per model: the game's closest and phone tilts, a low view, the closest tilt from
    the side and from behind, and the top view side by side, close up. A shape is checked from every
    side the camera can reach (CONTRIBUTING section 4), not from the front alone."""
    out_dir = os.path.join(OUT, "each")
    os.makedirs(out_dir, exist_ok=True)
    for name in names:
        sc = reset()
        o = import_model(name)
        if o is None:
            continue
        lo, hi = bounds(o)
        ground(max(hi.x - lo.x, hi.y - lo.y) * 4 + 30, (lo + hi) / 2)
        size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
        parts = []
        for kind in ("tilt", "far", "low", "side", "back", "top"):
            co = camera(sc, kind, lo, hi)
            co.data.ortho_scale = size * 1.35 + 0.4
            p = os.path.join(out_dir, f"_{name}_{kind}.png")
            render(sc, p, (640, 560))
            parts.append(p)
            bpy.data.objects.remove(co)
        compose(parts, os.path.join(out_dir, f"{name}.png"))
        print("each", name)


# ----- the stand: forty trees on one hex, seen as the game sees them ---------------------------


def stand_spots(seed=7):
    """Places as the game plants a wood (src/art/placement.ts): a grid of 2.6 m with up to 0.9 m of
    jitter, nothing within 0.4 m of the hex's edge, a clearing of 2.6 m in the middle. Forty of them."""
    rng = random.Random(seed)
    step, jit = 2.6, 0.9
    out = []
    gy, row = -9.6, 0
    while gy <= 9.6:
        gx = -10.0 + (step / 2 if row % 2 else 0.0)
        while gx <= 10.0:
            x, y = gx + rng.uniform(-jit, jit), gy + rng.uniform(-jit, jit)
            edge = HEX / 2 - max(abs(x), abs(x * 0.5 + y * 0.8660254), abs(-x * 0.5 + y * 0.8660254))
            if edge >= 0.4 and math.hypot(x, y) >= 2.6:
                out.append((x, y))
            gx += step
        gy += step * 0.87
        row += 1
    rng.shuffle(out)
    return out[:40]


def hex_outline():
    """The hex's border as a thin dark band on the ground, so that its size can be seen."""
    R = HEX / 2 / math.cos(math.radians(30))
    verts, faces = [], []
    for k in range(6):
        a = math.radians(30 + 60 * k)
        for rr in (R - 0.12, R + 0.12):
            verts.append((math.cos(a) * rr, math.sin(a) * rr, 0.02))
    for k in range(6):
        i, j = 2 * k, 2 * ((k + 1) % 6)
        faces.append((i, j, j + 1, i + 1))
    me = bpy.data.meshes.new("hex")
    me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new("hex", me)
    bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new("hex_line")
    mat.use_nodes = True
    next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.03, 0.025, 0.02, 1)
    me.materials.append(mat)


def stand_camera(sc, pitch_deg, dist):
    cam = bpy.data.cameras.new("stand")
    cam.type = "PERSP"
    cam.sensor_fit = "VERTICAL"
    cam.angle_y = math.radians(FOV)
    cam.clip_end = 2000
    co = bpy.data.objects.new("stand", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    p = math.radians(pitch_deg)
    # north is +y in Blender: the camera stands to the south and looks north and down
    d = Vector((0.0, -math.cos(p), math.sin(p)))
    co.location = d * dist
    co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    return co


def render_stand(lod):
    sc = reset()
    pines = [m[0] for m in models_conifers.MODELS if models_conifers.CATEGORY[m[0]] == "tree" and m[0].startswith("conifer_pine_") and "young" not in m[0]]
    cypresses = [m[0] for m in models_conifers.MODELS if models_conifers.CATEGORY[m[0]] == "tree" and m[0].startswith("conifer_cypress_") and "young" not in m[0]]
    young = [m[0] for m in models_conifers.MODELS if models_conifers.CATEGORY[m[0]] == "tree" and "young" in m[0]]
    suffix = "_lod1" if lod else ""
    protos = {}
    for n in pines + cypresses + young:
        o = import_model(n + suffix)
        if o is None:
            continue
        o.hide_render = True
        protos[n] = o
    ground(400, Vector((0, 0, 0)))
    hex_outline()
    rng = random.Random(11)
    for k, (x, y) in enumerate(stand_spots()):
        pine = rng.random() < 0.5
        is_young = rng.random() < 0.12
        pool = [n for n in young if ("pine" in n) == pine] if is_young else (pines if pine else cypresses)
        name = pool[rng.randrange(len(pool))]
        proto = protos[name]
        lo, hi = bounds(proto)
        h = hi.z - max(lo.z, 0.0)
        target = rng.uniform(8.4, 12.0)
        sy = rng.uniform(0.9, 1.15) if is_young else target / h
        lean = rng.uniform(0, 0.1) + (rng.uniform(0.08, 0.18) if rng.random() < 0.25 else 0.0)
        toward = rng.uniform(0, 2 * math.pi)
        o = proto.copy()
        sc.collection.objects.link(o)
        o.hide_render = False
        o.location = (x, y, -0.05)
        o.scale = (sy, sy, sy)
        o.rotation_mode = "ZXY"
        o.rotation_euler = (lean * 0.4 * math.cos(toward), lean * 0.4 * math.sin(toward), rng.uniform(0, 2 * math.pi))
    out = os.path.join(OUT, f"stand_{'lod' if lod else 'full'}.png")
    parts = []
    # close: the hex fills 72 % of a 720 px high view; middle: a middle zoom; phone: 44 px per hex
    tan = math.tan(math.radians(FOV / 2))
    views = [("close", PITCH_CLOSE, HEX / (2 * tan * 0.72), (1200, 720), 1, None), ("middle", PITCH_MIDDLE, 127.0, (1200, 720), 1, None), ("phone", PITCH_PHONE, HEX * 390 / (2 * tan * 44), (844, 390), 4, (240, 150))]
    for kind, pitch, dist, res, factor, crop in views:
        co = stand_camera(sc, pitch, dist)
        sc.eevee.taa_render_samples = 32
        p = os.path.join(OUT, f"_stand_{kind}.png")
        render(sc, p, res)
        if crop:
            img = bpy.data.images.load(p)
            w, hgt = img.size
            px = np.array(img.pixels[:], dtype=np.float32).reshape(hgt, w, 4)
            cy, cx = hgt // 2, w // 2
            # the hex centre is the middle of the view; keep the trees standing above it
            px = px[cy - crop[1] // 2 + 12 : cy + crop[1] // 2 + 12, cx - crop[0] // 2 : cx + crop[0] // 2]
            bpy.data.images.remove(img)
            px = px.repeat(factor, axis=0).repeat(factor, axis=1)
            im = bpy.data.images.new("crop", px.shape[1], px.shape[0], alpha=True)
            im.pixels = px.ravel()
            im.filepath_raw = p
            im.file_format = "PNG"
            im.save()
        parts.append(p)
        bpy.data.objects.remove(co)
    compose(parts, out)
    print("stand", out)


# ----- the family: figures posed from the files, as the game will pose them ---------------------------

C_YUP = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], dtype=np.float64)  # glTF -> Blender
_GLB = {}
_FIG_MATS = {}


def glb(name):
    if name not in _GLB:
        _GLB[name] = glb_io.read(os.path.join(MODELS, name + ".glb"))
    return _GLB[name]


def figure_objects(name, move=None, t=0.0, at=(0.0, 0.0), turn=0.0, with_props=True, moves_file=None):
    """Blender objects of a figure file, skinned on the CPU from its own joints and inverse bind
    matrices, posed by a clip of figure_moves.glb (or in the file's rest pose), plus the clip's props."""
    doc, blob = glb(name)
    pose = None
    if move and moves_file is None:
        names_ = [a["name"] for a in glb("figure_moves")[0]["animations"]]
        moves_file = "figure_moves" if move in names_ else "villager_moves"
    if move:
        mdoc, mblob = glb(moves_file)
        pose = glb_io.sample_animation(mdoc, mblob, move, t)
    world = glb_io.world_matrices(doc, pose)
    skin = doc["skins"][0]
    ibm = glb_io.accessor(doc, blob, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    jm = np.array([world[j] @ ibm[k] for k, j in enumerate(skin["joints"])])
    place = np.array(Matrix.Translation((at[0], at[1], 0.0)) @ Matrix.Rotation(turn, 4, "Z")) @ C_YUP
    objs = []
    mesh_node = next(i for i, n in enumerate(doc["nodes"]) if "mesh" in n)
    for pi, prim in enumerate(doc["meshes"][doc["nodes"][mesh_node]["mesh"]]["primitives"]):
        a = prim["attributes"]
        P = glb_io.accessor(doc, blob, a["POSITION"])
        Jn = glb_io.accessor(doc, blob, a["JOINTS_0"]).astype(int)
        Wt = glb_io.accessor(doc, blob, a["WEIGHTS_0"])
        col = glb_io.accessor(doc, blob, a["COLOR_0"]) if "COLOR_0" in a else np.ones((len(P), 4))
        uv = glb_io.accessor(doc, blob, a["TEXCOORD_0"]) if "TEXCOORD_0" in a else np.zeros((len(P), 2))
        idx = glb_io.accessor(doc, blob, prim["indices"]).astype(int).reshape(-1, 3)
        Ph = np.concatenate([P, np.ones((len(P), 1))], axis=1)
        M = np.einsum("nk,nkij->nij", Wt, jm[Jn])
        Q = np.einsum("nij,nj->ni", M, Ph)
        Q = (place @ Q.T).T[:, :3]
        mat_name = doc["materials"][prim["material"]]["name"]
        me = bpy.data.meshes.new(f"{name}_{pi}")
        me.from_pydata([tuple(q) for q in Q], [], [tuple(f) for f in idx])
        for poly in me.polygons:
            poly.use_smooth = True
        if "NORMAL" in a:
            # the file's own normals, skinned like the positions: the shading the game's renderer gives,
            # not one that Blender works out again from how the exporter happened to split the vertices
            Nf = glb_io.accessor(doc, blob, a["NORMAL"])
            Nw = np.einsum("nij,nj->ni", M[:, :3, :3], Nf)
            Nw = (place[:3, :3] @ Nw.T).T
            Nw /= np.maximum(1e-9, np.linalg.norm(Nw, axis=1))[:, None]
            me.normals_split_custom_set_from_vertices([tuple(n) for n in Nw])
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        uvl = me.uv_layers.new(name="UVMap")
        for loop in me.loops:
            c = col[loop.vertex_index]
            ca.data[loop.index].color = (c[0], c[1], c[2], 1.0)
            uvl.data[loop.index].uv = (uv[loop.vertex_index][0], 1.0 - uv[loop.vertex_index][1])
        mat = _FIG_MATS.get(mat_name)
        if mat is None:
            mat = bpy.data.materials.new(mat_name)
            preview_material(mat, "Color")
            mat.use_backface_culling = mat_name != "garment"
            _FIG_MATS[mat_name] = mat
        me.materials.append(mat)
        ob = bpy.data.objects.new(f"{name}_{pi}", me)
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    if move and with_props:
        mdoc, _mb = glb(moves_file)
        props = mdoc.get("extras", {}).get("props", {}).get(move, {})
        jindex = {doc["nodes"][j]["name"]: j for j in skin["joints"]}
        for joint, prop in props.items():
            objs.extend(prop_objects(prop, place @ world[jindex[joint]]))
    return objs


def prop_objects(prop, matrix):
    doc, blob = glb("figure_props")
    out = []
    node = next(n for n in doc["nodes"] if n.get("name") == prop)
    local = glb_io.local_matrix(node)
    for pi, prim in enumerate(doc["meshes"][node["mesh"]]["primitives"]):
        a = prim["attributes"]
        P = glb_io.accessor(doc, blob, a["POSITION"])
        col = glb_io.accessor(doc, blob, a["COLOR_0"])
        idx = glb_io.accessor(doc, blob, prim["indices"]).astype(int).reshape(-1, 3)
        Ph = np.concatenate([P, np.ones((len(P), 1))], axis=1)
        Q = ((matrix @ local) @ Ph.T).T[:, :3]
        me = bpy.data.meshes.new(f"{prop}_{pi}")
        me.from_pydata([tuple(q) for q in Q], [], [tuple(f) for f in idx])
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        for loop in me.loops:
            c = col[loop.vertex_index]
            ca.data[loop.index].color = (c[0], c[1], c[2], 1.0)
        mname = doc["materials"][prim["material"]]["name"]
        mat = bpy.data.materials.get("prop_" + mname)
        if mat is None:
            mat = bpy.data.materials.new("prop_" + mname)
            preview_material(mat, "Color")
        me.materials.append(mat)
        ob = bpy.data.objects.new(f"{prop}_{pi}", me)
        bpy.context.scene.collection.objects.link(ob)
        out.append(ob)
    return out


def ortho_view(sc, centre, el_deg, az_deg, scale):
    cam = bpy.data.cameras.new("fig")
    cam.type = "ORTHO"
    cam.ortho_scale = scale
    co = bpy.data.objects.new("fig", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    el, az = math.radians(el_deg), math.radians(az_deg)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    co.location = Vector(centre) + d * 60
    co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    return co


def stack(paths, out):
    """Stack pictures vertically (each row a picture), removing the parts."""
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        imgs.append(np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4))
        bpy.data.images.remove(im)
        os.remove(p)
    w = max(i.shape[1] for i in imgs)
    col = np.concatenate([np.pad(i, ((4, 0), (0, w - i.shape[1]), (0, 0)), constant_values=1.0) for i in reversed(imgs)], axis=0)
    img = bpy.data.images.new("stack", col.shape[1], col.shape[0], alpha=True)
    img.pixels = col.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()


def crop_enlarge(path, box, factor):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    x0, y0, x1, y1 = box  # in pixels from the top-left
    px = px[h - y1 : h - y0, x0:x1]
    bpy.data.images.remove(img)
    px = px.repeat(factor, axis=0).repeat(factor, axis=1)
    im = bpy.data.images.new("crop", px.shape[1], px.shape[0], alpha=True)
    im.pixels = px.ravel()
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()


def render_portraits(out_dir, names):
    """(e) The eight heads close: from the front, three-quarter, and from the game's tilt (36 degrees)."""
    sc = reset()
    ground(80, Vector((0, 0, 0)))
    for k, n in enumerate(names):
        figure_objects(n, "stand", 0.0, at=(-7.0 + k * 2.0, 0.0))
        figure_objects(n, "stand", 0.0, at=(-7.0 + k * 2.0, 20.0), turn=math.radians(35))
        figure_objects(n, "stand", 0.0, at=(-7.0 + k * 2.0, 40.0), turn=math.radians(15))
    parts = []
    for row, (y, el) in enumerate(((0.0, 8), (20.0, 8), (40.0, PITCH_CLOSE))):
        for k in range(8):
            co = ortho_view(sc, (-7.0 + k * 2.0, y, 1.55 if k % 2 == 0 else 1.45), el, 0, 0.6)
            p = os.path.join(out_dir, f"_e_{row}_{k}.png")
            render(sc, p, (300, 300))
            parts.append(p)
            bpy.data.objects.remove(co)
    row_paths = []
    for row in range(3):
        rp = os.path.join(out_dir, f"_e_row{row}.png")
        compose(parts[row * 8 : row * 8 + 8], rp)
        row_paths.append(rp)
    stack(row_paths, os.path.join(out_dir, "e_portraits.png"))


def render_home():
    """The home from four sides at the game's closest tilt (36 degrees) and from the far tilt (62),
    on the grass beside a pine, with two of the family standing in the yard for scale; then the
    settlement houses and the smithy, each from the front and the back at 36 degrees."""
    out_dir = os.path.join(OUT, "home")
    os.makedirs(out_dir, exist_ok=True)
    sc = reset()
    ground(200, Vector((0, 0, 0)))
    import_model("home_courtyard")
    tree = import_model("conifer_pine_c")
    if tree:
        tree.location = (7.0, 5.0, 0.0)
    figure_objects("figure_shem", "stand", 0.0, at=(-0.8, -2.2), turn=0.3)
    figure_objects("figure_shem_wife", "stand", 1.0, at=(1.4, -1.5), turn=-0.4)
    parts = []
    for az in (0, 90, 180, 270):
        co = ortho_view(sc, (0.5, -0.5, 1.0), PITCH_CLOSE, az, 15.0)
        p = os.path.join(out_dir, f"_home_{az}.png")
        render(sc, p, (1100, 900))
        parts.append(p)
        bpy.data.objects.remove(co)
    compose(parts[:2], os.path.join(out_dir, "_r0.png"))
    compose(parts[2:], os.path.join(out_dir, "_r1.png"))
    stack([os.path.join(out_dir, "_r0.png"), os.path.join(out_dir, "_r1.png")], os.path.join(out_dir, "home_four_sides.png"))
    co = ortho_view(sc, (0.5, -0.5, 1.0), PITCH_PHONE, 0, 24.0)
    p = os.path.join(out_dir, "home_far.png")
    render(sc, p, (120, 120))
    enlarge(p, 6)
    bpy.data.objects.remove(co)
    co = ortho_view(sc, (0.5, -0.5, 1.0), PITCH_CLOSE, 20, 15.0)
    render(sc, os.path.join(out_dir, "home_close.png"), (1800, 1400))
    bpy.data.objects.remove(co)
    # the settlement set
    names = ["dwelling_a", "dwelling_b", "dwelling_c", "dwelling_d", "store_home", "smithy"]
    for az, tag in ((0, "front"), (180, "back")):
        sc = reset()
        ground(300, Vector((0, 0, 0)))
        for k, n in enumerate(names):
            o = import_model(n)
            o.location = (-25 + k * 10.0, 0.0, 0.0)
        co = ortho_view(sc, (0.0, 0.0, 1.2), PITCH_CLOSE, az, 62.0)
        render(sc, os.path.join(out_dir, f"settlement_{tag}.png"), (2600, 700))
        bpy.data.objects.remove(co)
    print("home done", out_dir)


def move_sheets(out_dir, moves_file, cast):
    """Six frames across each loop of a moves file: front, 36 degrees and from the side, for the
    figures named per move in `cast` (move -> list of figure names)."""
    mdoc, mblob = glb(moves_file)
    for anim in mdoc["animations"]:
        move = anim["name"]
        dur = glb_io.duration(mdoc, mblob, move)
        who = cast.get(move, cast.get("*"))
        rows = []
        for turn, views in ((0.0, ((8, "front"), (PITCH_CLOSE, "36"))), (math.pi / 2, ((PITCH_CLOSE, "side"),))):
            sc = reset()
            ground(80, Vector((0, 0, 0)))
            for row, n in enumerate(who):
                for k in range(6):
                    figure_objects(n, move, dur * k / 6, at=(-5.0 + k * 2.0, row * 30.0), turn=turn, moves_file=moves_file)
            for row in range(len(who)):
                for el, tag in views:
                    co = ortho_view(sc, (0, row * 30.0, 0.95), el, 0, 13.5)
                    p = os.path.join(out_dir, f"_{move}_{row}_{tag}.png")
                    render(sc, p, (2000, 440))
                    rows.append(p)
                    bpy.data.objects.remove(co)
        stack(rows, os.path.join(out_dir, f"move_{move}.png"))
        print("move sheet", move)


def render_village():
    out_dir = os.path.join(OUT, "village")
    os.makedirs(out_dir, exist_ok=True)
    cast = models_figures.VILLAGE_ORDER
    # (a) the cast standing in a row, beside two of the family for comparison
    sc = reset()
    ground(80, Vector((0, 0, 0)))
    row_names = cast + ["figure_shem", "figure_shem_wife"]
    for k, n in enumerate(row_names):
        figure_objects(n, "stand", 0.3 * k, at=(-7.7 + k * 1.4, 0.0))
    co = ortho_view(sc, (0, 0, 0.85), PITCH_CLOSE, 0, 17.5)
    render(sc, os.path.join(out_dir, "a_cast_36.png"), (2600, 900))
    bpy.data.objects.remove(co)
    # (b) the smith at his anvil in the smithy
    sc = reset()
    ground(80, Vector((0, 0, 0)))
    import_model("smithy")
    figure_objects("villager_smith", "smith", 0.55, at=(0.2, -1.66), turn=0.0)
    for az, tag in ((0, "36"), (90, "side"), (270, "side_other")):
        co = ortho_view(sc, (0.2, -2.0, 1.0), PITCH_CLOSE, az, 4.5)
        render(sc, os.path.join(out_dir, f"b_smith_{tag}.png"), (1400, 1100))
        bpy.data.objects.remove(co)
    # (c) a market: two stalls, a seller, two browsing, two talking, one eating, one passing with a jar
    sc = reset()
    ground(120, Vector((0, 0, 0)))
    for n, x in (("market_stall_a", 0.0), ("market_stall_b", 4.2)):
        o = import_model(n)
        o.location = (x, 0.0, 0.0)
    figure_objects("villager_man_d", "sell", 0.4, at=(-0.2, 0.55), turn=0.0)
    figure_objects("villager_woman_a", "browse", 1.0, at=(-0.4, -1.15), turn=math.pi)
    figure_objects("villager_man_b", "browse", 2.5, at=(4.4, -1.1), turn=math.pi + 0.3)
    figure_objects("villager_man_a", "talk_a", 0.5, at=(1.7, -2.7), turn=-math.pi / 2 - 0.5)
    figure_objects("villager_woman_d", "talk_b", 1.5, at=(2.6, -2.4), turn=math.pi / 2 + 0.4)
    figure_objects("villager_man_c", "eat", 1.2, at=(-2.4, -1.6), turn=0.6)
    figure_objects("villager_woman_b", "carry_jar", 0.3, at=(5.8, -3.2), turn=-math.pi / 2)
    for az, tag in ((0, "36"), (180, "back")):
        co = ortho_view(sc, (1.8, -1.2, 1.0), PITCH_CLOSE, az, 12.0)
        render(sc, os.path.join(out_dir, f"c_market_{tag}.png"), (2000, 1400))
        bpy.data.objects.remove(co)
    # (d) a herder with the animals at the tents
    sc = reset()
    ground(160, Vector((0, 0, 0)))
    o = import_model("tent_family")
    o.location = (0.0, 5.0, 0.0)
    for n, clip, x, y, r in (("ewe", "eating", -2.0, 0.5, 0.3), ("ewe", "idle", -0.6, 1.0, 2.8), ("billy", "eating", 0.8, 0.2, 0.1), ("ewe", "eating", 1.9, 1.2, 3.4), ("nanny", "idle", -1.4, -0.6, 0.5)):
        # the herd's animals as the game poses them, with the pack's flat facets
        for o in figure_objects(f"herd_{n}", clip, 1.6 if clip == "idle" else 3.0, at=(x, y), turn=r, with_props=False, moves_file="herd_moves"):
            for poly in o.data.polygons:
                poly.use_smooth = False
    figure_objects("villager_herder", "herd", 0.4, at=(0.5, -2.2), turn=math.pi / 2 + 0.3)
    co = ortho_view(sc, (0.0, 1.0, 1.0), PITCH_CLOSE, 0, 14.0)
    render(sc, os.path.join(out_dir, "d_herder.png"), (1800, 1400))
    bpy.data.objects.remove(co)
    # (e) the Nephilim beside a village man and a house, at the three sizes
    sc = reset()
    ground(400, Vector((0, 0, 0)))
    hex_outline()
    h = import_model("dwelling_a")
    h.location = (-3.0, 4.0, 0.0)
    figure_objects("villager_man_a", "stand", 0.0, at=(-2.0, -1.0), turn=0.2)
    figure_objects("nephilim_a", "stand_heavy", 0.0, at=(3.0, -1.0), turn=-0.2, moves_file="villager_moves")
    figure_objects("nephilim_b", "walk_heavy", 0.3, at=(4.6, 0.6), turn=-math.pi / 2, moves_file="villager_moves")
    figure_objects("nephilim_c", "stand_heavy", 2.0, at=(6.0, -1.6), turn=0.4, moves_file="villager_moves")
    tan = math.tan(math.radians(FOV / 2))
    parts = []
    for kind, pitch, dist, res, crop, factor in (("close", PITCH_CLOSE, HEX / (2 * tan * 0.72), (1200, 720), None, 1), ("middle", PITCH_MIDDLE, 127.0, (1200, 720), (440, 270, 800, 450), 3), ("phone", PITCH_PHONE, HEX * 390 / (2 * tan * 44), (844, 390), (390, 165, 470, 215), 8)):
        co = stand_camera(sc, pitch, dist)
        co.location.x += 1.5
        p = os.path.join(out_dir, f"_e_{kind}.png")
        render(sc, p, res)
        if crop:
            crop_enlarge(p, crop, factor)
        parts.append(p)
        bpy.data.objects.remove(co)
    compose(parts, os.path.join(out_dir, "e_nephilim_scale.png"))
    # (f) six frames of each new move
    move_sheets(out_dir, "villager_moves", {"smith": ["villager_smith"], "eat": ["villager_man_c", "villager_woman_a"], "stand_heavy": ["nephilim_a", "villager_man_a"],
                                            "walk_heavy": ["nephilim_b"], "*": ["villager_man_a", "villager_woman_b"]})
    print("village done", out_dir)


def render_garments():
    """Four garments close, front and back, about 900 px a figure."""
    out_dir = os.path.join(OUT, "figures")
    os.makedirs(out_dir, exist_ok=True)
    names = ["figure_noah", "figure_shem_wife", "villager_smith", "villager_man_b"]
    parts = []
    for turn, tag in ((0.0, "front"), (math.pi, "back")):
        sc = reset()
        ground(40, Vector((0, 0, 0)))
        for k, n in enumerate(names):
            figure_objects(n, "stand", 0.0, at=(k * 3.0, 0.0), turn=turn)
        for k in range(len(names)):
            co = ortho_view(sc, (k * 3.0, 0.0, 0.95), 10, 0, 2.1)
            p = os.path.join(out_dir, f"_g_{tag}_{k}.png")
            render(sc, p, (700, 900))
            parts.append(p)
            bpy.data.objects.remove(co)
    compose(parts[:4], os.path.join(out_dir, "_g0.png"))
    compose(parts[4:], os.path.join(out_dir, "_g1.png"))
    stack([os.path.join(out_dir, "_g0.png"), os.path.join(out_dir, "_g1.png")], os.path.join(out_dir, "g_garments_close.png"))


def render_turns(move, name):
    """One movement of one figure from eight directions at two tilts (26 and 45 degrees), two frames
    each: to see that nothing round lies behind or round the head from any side."""
    out_dir = os.path.join(OUT, "figures")
    os.makedirs(out_dir, exist_ok=True)
    rows = []
    for el in (26, 45):
        for t in (0.0, 0.4):
            sc = reset()
            ground(80, Vector((0, 0, 0)))
            for k in range(8):
                figure_objects(name, move, t, at=(-7.0 + k * 2.0, 0.0), turn=k * math.pi / 4)
            co = ortho_view(sc, (0.0, 0.0, 1.0), el, 0, 16.5)
            p = os.path.join(out_dir, f"_turns_{el}_{t}.png")
            render(sc, p, (2400, 400))
            rows.append(p)
            bpy.data.objects.remove(co)
    stack(rows, os.path.join(out_dir, f"turns_{move}.png"))


def render_figures():
    _FIG_MATS.clear()
    out_dir = os.path.join(OUT, "figures")
    os.makedirs(out_dir, exist_ok=True)
    order = models_figures.ORDER
    names = ["figure_" + n for n in order]
    # (a) the eight in a row at the game's closest tilt, enlarged
    sc = reset()
    ground(80, Vector((0, 0, 0)))
    for k, n in enumerate(names):
        figure_objects(n, "stand", 0.0, at=(-4.9 + k * 1.4, 0.0))
    co = ortho_view(sc, (0, 0, 0.85), PITCH_CLOSE, 0, 12.0)
    render(sc, os.path.join(out_dir, "a_row_36.png"), (2400, 1000))
    bpy.data.objects.remove(co)
    co = ortho_view(sc, (0, 0, 0.85), 8, 0, 12.0)
    render(sc, os.path.join(out_dir, "a_row_front.png"), (2400, 700))
    # (b) scale: by a house and a tree, with the game's perspective camera, middle zoom and phone
    sc = reset()
    ground(400, Vector((0, 0, 0)))
    hex_outline()
    house = import_model("dwelling_a")
    house.location = (-2.0, 3.0, 0.0)
    tree = import_model("conifer_pine_b")
    if tree:
        tree.location = (5.5, 4.5, 0.0)
    spots = [(-3.2, -0.6), (-2.4, -0.9), (-1.2, -0.2), (-0.5, -1.0), (0.6, -0.4), (1.4, -1.1), (2.4, -0.5), (3.2, -1.3)]
    moves = ["stand", "stand", "walk", "carry", "stoop", "stand", "fell", "sit_a"]
    for k, n in enumerate(names):
        figure_objects(n, moves[k], 0.3 * k, at=spots[k], turn=[0, 0.5, -0.9, 1.6, 0.3, 3.1, -0.4, 2.2][k])
    tan = math.tan(math.radians(FOV / 2))
    co = stand_camera(sc, PITCH_MIDDLE, 127.0)
    p = os.path.join(out_dir, "_b_middle.png")
    render(sc, p, (1200, 720))
    crop_enlarge(p, (450, 250, 750, 430), 3)
    bpy.data.objects.remove(co)
    co = stand_camera(sc, PITCH_PHONE, HEX * 390 / (2 * tan * 44))
    q = os.path.join(out_dir, "_b_phone.png")
    sc.eevee.taa_render_samples = 16
    render(sc, q, (844, 390))
    crop_enlarge(q, (382, 165, 462, 215), 8)
    bpy.data.objects.remove(co)
    co = stand_camera(sc, PITCH_CLOSE, HEX / (2 * tan * 0.72))
    r = os.path.join(out_dir, "_b_close.png")
    sc.eevee.taa_render_samples = 48
    render(sc, r, (1200, 720))
    compose([r, p, q], os.path.join(out_dir, "b_scale.png"))
    # (c) each move: six frames across the loop, one man and one woman, front, 36 degrees and side
    mdoc, mblob = glb("figure_moves")
    for anim in mdoc["animations"]:
        move = anim["name"]
        dur = glb_io.duration(mdoc, mblob, move)
        sc = reset()
        ground(80, Vector((0, 0, 0)))
        for row, n in enumerate(("figure_shem", "figure_shem_wife")):
            for k in range(6):
                figure_objects(n, move, dur * k / 6, at=(-5.0 + k * 2.0, row * 30.0))
        rows = []
        for row in range(2):
            for el, tag in ((8, "front"), (PITCH_CLOSE, "36")):
                co = ortho_view(sc, (0, row * 30.0, 0.8), el, 0, 13.0)
                p = os.path.join(out_dir, f"_{move}_{row}_{tag}.png")
                render(sc, p, (2000, 420))
                rows.append(p)
                bpy.data.objects.remove(co)
        # the side view: the same figures turned a quarter round
        for ob in list(sc.objects):
            if ob.type == "MESH" and not ob.name.startswith("Plane"):
                bpy.data.objects.remove(ob)
        for row, n in enumerate(("figure_shem", "figure_shem_wife")):
            for k in range(6):
                figure_objects(n, move, dur * k / 6, at=(-5.0 + k * 2.0, row * 30.0), turn=math.pi / 2)
        for row in range(2):
            co = ortho_view(sc, (0, row * 30.0, 0.8), PITCH_CLOSE, 0, 13.0)
            p = os.path.join(out_dir, f"_{move}_{row}_side.png")
            render(sc, p, (2000, 420))
            rows.append(p)
            bpy.data.objects.remove(co)
        stack(rows, os.path.join(out_dir, f"c_move_{move}.png"))
        print("move sheet", move)
    render_portraits(out_dir, names)
    render_garments()
    # (f) the eight sitting together in a loose group beside a house, at the game's closest tilt
    sc = reset()
    ground(200, Vector((0, 0, 0)))
    house = import_model("home_courtyard")
    if house:
        house.location = (0.0, 6.5, 0.0)
    seats = [(-1.6, 0.6, -0.4), (-0.6, 1.3, 0.3), (0.7, 1.2, -2.6), (1.7, 0.3, -1.9), (1.3, -0.8, -1.2), (0.1, -1.2, 0.2), (-1.1, -0.9, 0.9), (-2.0, -0.1, 1.6)]
    for k, n in enumerate(names):
        x, y, turn = seats[k]
        # facing the middle of the group, more or less
        face = math.atan2(-x, y) + math.pi + 0.25 * ((k * 37) % 5 - 2)
        figure_objects(n, "sit_a" if k % 2 == 0 else "sit_b", 0.7 * k, at=(x, y), turn=face)
    co = ortho_view(sc, (0.0, 1.5, 0.6), PITCH_CLOSE, 0, 11.0)
    render(sc, os.path.join(out_dir, "f_sitting_group.png"), (2000, 1300))
    bpy.data.objects.remove(co)
    # (d) the files' rest pose with no animation, read by Blender's own glTF importer
    sc = reset()
    ground(80, Vector((0, 0, 0)))
    x = -11.0
    for n in names:
        for suffix in ("", "_lod1"):
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, n + suffix + ".glb"))
            new = [o for o in bpy.data.objects if o not in before]
            for o in new:
                if o.parent is None:
                    o.location.x += x
            for o in new:
                if o.type == "MESH":
                    for slot in o.material_slots:
                        if slot.material and not slot.material.get("_previewed"):
                            preview_material(slot.material, o.data.color_attributes[0].name)
                            slot.material["_previewed"] = True
            x += 1.35
    co = ortho_view(sc, (0, 0, 0.85), 8, 0, 23.0)
    render(sc, os.path.join(out_dir, "d_rest_files.png"), (2600, 520))
    print("figures done", out_dir)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if "--ark" in argv:
        import types

        import preview_ark

        i = argv.index("--ark")
        which = argv[i + 1].split(",") if i + 1 < len(argv) and not argv[i + 1].startswith("--") else None
        preview_ark.run(types.SimpleNamespace(**globals()), which)
        return
    if "--animals" in argv or "--animals-check" in argv:
        import types

        import preview_animals

        if "--animals-check" in argv:
            preview_animals.run_check(types.SimpleNamespace(**globals()))
        else:
            preview_animals.run(types.SimpleNamespace(**globals()))
        return
    if "--stand" in argv:
        os.makedirs(OUT, exist_ok=True)
        render_stand(False)
        render_stand(True)
        return
    if "--turns" in argv:
        i = argv.index("--turns")
        render_turns(argv[i + 1], argv[i + 2])
        return
    if "--village" in argv:
        render_village()
        return
    if "--home" in argv:
        render_home()
        return
    if "--garments" in argv:
        render_garments()
        return
    if "--portraits" in argv:
        out_dir = os.path.join(OUT, "figures")
        os.makedirs(out_dir, exist_ok=True)
        render_portraits(out_dir, ["figure_" + n for n in models_figures.ORDER])
        return
    if "--figures" in argv:
        render_figures()
        return
    if "--each" in argv:
        render_each(argv[argv.index("--each") + 1].split(","))
        return
    only = page_filter()
    os.makedirs(OUT, exist_ok=True)
    for page, names in PAGES:
        if only and page not in only:
            continue
        if not names:
            continue
        sc = reset()
        objs = [o for o in (import_model(n) for n in names) if o is not None]
        if not objs:
            continue
        lo, hi = layout(objs)
        labels = [label(o, n) for o, n in zip(objs, names)]
        ground(max(hi.x - lo.x, hi.y - lo.y) * 3 + 60, (lo + hi) / 2)
        span_x = hi.x - lo.x + 4
        span_y = hi.y - lo.y + 4
        for kind in ("tilt", "low", "top"):
            co = camera(sc, kind, lo, hi)
            if kind == "low":
                for t in labels:
                    t.hide_render = True
                ry = max(int(1800 * (hi.z - lo.z + 2) / span_x), 400)
                render(sc, os.path.join(OUT, f"{page}_{kind}.png"), (1800, min(ry, 1400)))
            else:
                for t in labels:
                    t.hide_render = False
                el = math.radians(PITCH_CLOSE)
                aspect = (span_y * (math.sin(el) if kind == "tilt" else 1.0) + (hi.z - lo.z) * (math.cos(el) if kind == "tilt" else 0)) / max(span_x, span_y)
                render(sc, os.path.join(OUT, f"{page}_{kind}.png"), (1800, max(int(1800 * aspect), 600)))
            bpy.data.objects.remove(co)
        # phone scale: 44 px per 20 m hex, i.e. 2.2 px per metre, tilted view, enlarged 4x
        for t in labels:
            t.hide_render = True
        co = camera(sc, "far", lo, hi)
        span = co.data.ortho_scale
        w = max(int(span * 2.2), 16)
        h = max(int(w * 0.6), 16)
        sc.eevee.taa_render_samples = 16
        p = os.path.join(OUT, f"{page}_phone.png")
        render(sc, p, (w, h))
        enlarge(p, 4)
        print("page", page, "done")


if __name__ == "__main__":
    main()
