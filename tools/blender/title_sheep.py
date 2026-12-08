"""Sheep for the title picture, built here from simple forms (no model from elsewhere).

Not run on its own: tools/blender/title_scene.py imports it and places a few sheep in the near grass.
Its output is part of the title's backdrop, assets/textures/title/title_backdrop.webp (decision 186:
the sheep are kept as a game assumption). It reads nothing from assets/.

A ewe or a lamb: a fleece of metaballs over the body and down the neck, made lumpy with two
displacements and shaded as wool; a short-haired head of metaballs with a muzzle, ears held out
sideways and dark eyes; four slim legs with dark hooves standing on the ground. Hornless. Colours
from tools/blender/palette.py (wool, wool_shade, wool_lamb, hide_tan, hide_muzzle, muzzle_dark).

    make_sheep(kind, at, yaw, pose, seed) -> list of objects
      kind  "ewe" or "lamb"
      at    (x, y, z) of the ground under the middle of the body
      yaw   the way the animal faces, radians from +X
      pose  "graze" (head down in the grass) or "stand" (head up, turned a little by `look`)
"""

import math

import bpy
from mathutils import Matrix, Vector

from palette import linear

_MATS = {}


def _col(name, f=1.0):
    c = linear(name)
    return (c[0] * f, c[1] * f, c[2] * f, 1.0)


def _mix(nt, fac, a, b, blend="MIX"):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = blend
    for sock, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
        if isinstance(v, (int, float, tuple)):
            sock.default_value = v
        else:
            nt.links.new(v, sock)
    return n.outputs[2]


def wool_material(lamb=False):
    key = "wool_lamb" if lamb else "wool"
    if key in _MATS:
        return _MATS[key]
    mat = bpy.data.materials.new("sheep_" + key)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    tc = nt.nodes.new("ShaderNodeTexCoord")
    # locks of wool: cells a few centimetres across, their edges sunk
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "SMOOTH_F1"
    vor.inputs["Scale"].default_value = 40.0 if lamb else 30.0
    vor.inputs["Randomness"].default_value = 1.0
    if "Smoothness" in vor.inputs:
        vor.inputs["Smoothness"].default_value = 0.6
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    fib = nt.nodes.new("ShaderNodeTexNoise")
    fib.inputs["Scale"].default_value = 220.0
    fib.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], fib.inputs["Vector"])
    cr = nt.nodes.new("ShaderNodeMapRange")
    cr.inputs["From Min"].default_value = 0.55
    cr.inputs["From Max"].default_value = 0.0
    nt.links.new(vor.outputs["Distance"], cr.inputs["Value"])
    h = nt.nodes.new("ShaderNodeMath")
    h.operation = "ADD"
    nt.links.new(cr.outputs[0], h.inputs[0])
    hf = nt.nodes.new("ShaderNodeMath")
    hf.operation = "MULTIPLY"
    hf.inputs[1].default_value = 0.35
    nt.links.new(fib.outputs["Fac"], hf.inputs[0])
    nt.links.new(hf.outputs[0], h.inputs[1])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(h.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    # colour: cream wool, darker in the clefts between locks and toward the belly (dust)
    base = _col("wool_lamb" if lamb else "wool", 0.8 if lamb else 0.74)
    shade = _col("wool_shade", 0.6)
    c = _mix(nt, cr.outputs[0], shade, base)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    low = nt.nodes.new("ShaderNodeMapRange")
    low.inputs["From Min"].default_value = 0.62 if not lamb else 0.42
    low.inputs["From Max"].default_value = 0.38 if not lamb else 0.24
    nt.links.new(sep.outputs[2], low.inputs["Value"])
    dusty = _col("earth_light", 0.85)
    c = _mix(nt, low.outputs[0], c, _mix(nt, 0.55, c, dusty))
    nt.links.new(c, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    for name, v in (("Sheen Weight", 0.6), ("Sheen Roughness", 0.6), ("Subsurface Weight", 0.12)):
        if name in bsdf.inputs:
            bsdf.inputs[name].default_value = v
    if "Subsurface Radius" in bsdf.inputs:
        bsdf.inputs["Subsurface Radius"].default_value = (0.02, 0.016, 0.012)
    _MATS[key] = mat
    return mat


def hide_material():
    if "hide" in _MATS:
        return _MATS["hide"]
    mat = bpy.data.materials.new("sheep_face")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 90.0
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.88
    mr.inputs["To Max"].default_value = 1.08
    nt.links.new(n.outputs["Fac"], mr.inputs["Value"])
    c = _mix(nt, 1.0, vc.outputs["Color"], (1, 1, 1, 1), "MULTIPLY")
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    nt.links.new(vc.outputs["Color"], mul.inputs[6])
    nt.links.new(mr.outputs[0], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.75
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.3
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    _MATS["hide"] = mat
    return mat


def _metaball_mesh(name, elems, voxel):
    """One closed mesh, the union of ellipsoids [(centre, radius, (sx, sy, sz) or None, rotation)],
    merged by a voxel remesh and smoothed (the sizes are the ellipsoids' own half-axes:
    radius * size)."""
    import bmesh

    bm = bmesh.new()
    for co, r, size, rot in elems:
        sx, sy, sz = size or (1.0, 1.0, 1.0)
        m = Matrix.Translation(co)
        if rot is not None:
            m = m @ rot.to_matrix().to_4x4()
        m = m @ Matrix.Diagonal((r * sx, r * sy, r * sz, 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0, matrix=m)
    me = bpy.data.meshes.new(name + "_parts")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name + "_tmp", me)
    bpy.context.scene.collection.objects.link(ob)
    rm = ob.modifiers.new("remesh", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = voxel
    rm.use_smooth_shade = True
    sm = ob.modifiers.new("smooth", "SMOOTH")
    sm.factor = 0.8
    sm.iterations = 6
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    out.name = name
    for p in out.polygons:
        p.use_smooth = True
    return out


def _paint(me, fn):
    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            ca.data[li].color = fn(v)
    me.color_attributes.active_color = ca


def _tube(name, pts, radii, sides=10):
    """A closed tube through points with radii (legs)."""
    verts, faces = [], []
    n = len(pts)
    for i, (p, r) in enumerate(zip(pts, radii)):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a).normalized()
        for k in range(sides):
            t = 2 * math.pi * k / sides
            verts.append(p + (a * math.cos(t) + b * math.sin(t)) * r)
    for i in range(n - 1):
        for k in range(sides):
            a0, a1 = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a0, a1, a1 + sides, a0 + sides))
    verts.append(pts[0])
    verts.append(pts[-1])
    c0, c1 = len(verts) - 2, len(verts) - 1
    for k in range(sides):
        faces.append((c0, (k + 1) % sides, k))
        faces.append((c1, (n - 1) * sides + k, (n - 1) * sides + (k + 1) % sides))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for p in me.polygons:
        p.use_smooth = True
    return me


def _displace(ob, kind, size, strength, seed):
    tex = bpy.data.textures.new(f"{ob.name}_{kind}", kind)
    if kind == "VORONOI":
        tex.noise_scale = size
        tex.distance_metric = "DISTANCE"
        tex.color_mode = "INTENSITY"
    else:
        tex.noise_scale = size
        tex.noise_depth = 2
    m = ob.modifiers.new(kind, "DISPLACE")
    m.texture = tex
    m.strength = strength
    m.mid_level = 0.5
    m.texture_coords = "LOCAL"
    return m


def make_sheep(kind, at, yaw, pose="graze", seed=0, look=0.0):
    lamb = kind == "lamb"
    s = 0.6 if lamb else 1.0  # body size
    leg_s = 0.78 if lamb else 1.0  # legs are long on a lamb
    head_s = 0.84 if lamb else 1.12
    belly = 0.25 * leg_s
    objs = []
    world = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, "Z")

    # the body's frame: x forward, z up; the fleece's underside at `belly`
    zc = belly + 0.19 * s
    if pose == "graze":
        head_at = Vector((0.7 * s + 0.05, 0.0, 0.2 * head_s))
        head_pitch = math.radians(70)
        n0, n1 = Vector((0.4 * s, 0.0, zc + 0.05 * s)), head_at + Vector((-0.05, 0.0, 0.09)) * head_s
    else:
        head_at = Vector((0.62 * s + 0.03, 0.0, zc + 0.33 * s))
        head_pitch = math.radians(24)
        n0, n1 = Vector((0.4 * s, 0.0, zc + 0.08 * s)), head_at + Vector((-0.06, 0.0, -0.03)) * head_s
    elems = [
        ((0.0, 0.0, zc), 1.0, (0.5 * s, 0.24 * s, 0.2 * s), None),
        ((-0.3 * s, 0.0, zc + 0.02 * s), 1.0, (0.24 * s, 0.25 * s, 0.22 * s), None),
        ((0.27 * s, 0.0, zc + 0.02 * s), 1.0, (0.24 * s, 0.23 * s, 0.22 * s), None),
        ((0.0, 0.0, zc - 0.04 * s), 1.0, (0.42 * s, 0.22 * s, 0.17 * s), None),
        ((-0.5 * s, 0.0, zc - 0.04 * s), 1.0, (0.09 * s, 0.08 * s, 0.13 * s), None),  # the tail
    ]
    for k in range(5):
        t = k / 4
        q = n0.lerp(n1, t)
        r = (0.15 * s) * (1 - t) + (0.075 * head_s) * t
        elems.append((tuple(q), 1.0, (r, r * 0.92, r), None))
    me = _metaball_mesh(f"fleece_{seed}", elems, 0.016 * s)
    fleece = bpy.data.objects.new(f"sheep_fleece_{seed}", me)
    bpy.context.scene.collection.objects.link(fleece)
    me.materials.append(wool_material(lamb))
    _displace(fleece, "CLOUDS", 0.09 * s, 0.035 * s, seed)
    _displace(fleece, "VORONOI", 0.045 * s, 0.03 * s, seed + 1)
    fleece.matrix_world = world
    objs.append(fleece)

    # the head: a skull, a tapering muzzle, a woolly poll; short hair, tan, the muzzle darker
    hs = head_s
    helems = [
        ((0.0, 0.0, 0.0), 1.0, (0.085 * hs, 0.062 * hs, 0.07 * hs), None),
        ((0.09 * hs, 0.0, -0.025 * hs), 1.0, (0.08 * hs, 0.052 * hs, 0.056 * hs), None),
        ((0.145 * hs, 0.0, -0.04 * hs), 1.0, (0.042 * hs, 0.042 * hs, 0.042 * hs), None),
    ]
    hme = _metaball_mesh(f"head_{seed}", helems, 0.006 * hs)
    face = [a * 0.55 + b * 0.45 for a, b in zip(linear("wool_shade"), linear("hide_tan"))]
    muz = linear("hide_muzzle")
    dark = linear("muzzle_dark")

    def head_col(v):
        t = max(0.0, min(1.0, (v.x - 0.1 * hs) / (0.08 * hs)))
        c = [face[i] * (1 - t) + muz[i] * t for i in range(3)]
        if v.x > 0.178 * hs and v.z > -0.05 * hs:
            c = [dark[i] * 0.7 + muz[i] * 0.3 for i in range(3)]
        return (c[0], c[1], c[2], 1.0)

    _paint(hme, head_col)
    head = bpy.data.objects.new(f"sheep_head_{seed}", hme)
    bpy.context.scene.collection.objects.link(head)
    hme.materials.append(hide_material())
    # ears out to the sides, a little back and down; eyes; nostrils
    parts = []
    for side in (-1, 1):
        ear = _metaball_mesh(f"ear_{seed}_{side}", [((0.0, 0.0, 0.0), 1.0, (0.055 * hs, 0.026 * hs, 0.011 * hs), None)], 0.004 * hs)
        _paint(ear, lambda v: (face[0] * 0.9, face[1] * 0.9, face[2] * 0.9, 1.0))
        eo = bpy.data.objects.new(f"sheep_ear_{seed}", ear)
        bpy.context.scene.collection.objects.link(eo)
        ear.materials.append(hide_material())
        eo.matrix_parent_inverse = Matrix.Identity(4)
        # held out to the side and hanging a little: never upright, so they cannot read as horns
        local = Matrix.Translation((-0.035 * hs, side * 0.05 * hs, 0.012 * hs)) @ Matrix.Rotation(side * math.radians(95), 4, "Z") @ Matrix.Rotation(math.radians(32), 4, "Y") @ Matrix.Translation((0.055 * hs, 0, 0))
        parts.append((eo, local))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.011 * hs)
        eye = bpy.context.active_object
        eye.data.materials.append(_eye_material())
        for p in eye.data.polygons:
            p.use_smooth = True
        parts.append((eye, Matrix.Translation((0.045 * hs, side * 0.052 * hs, 0.022 * hs))))
    hm = Matrix.Translation(head_at) @ Matrix.Rotation(look, 4, "Z") @ Matrix.Rotation(head_pitch, 4, "Y")
    head.matrix_world = world @ hm
    objs.append(head)
    for o, local in parts:
        o.matrix_world = world @ hm @ local
        objs.append(o)

    # the legs: from inside the fleece to the hooves on the ground; hind legs with the hock behind
    leg_r = 0.018 * (0.85 if lamb else 1.0)
    for (lx, ly, hind) in ((0.3, 0.11, False), (0.3, -0.11, False), (-0.3, 0.12, True), (-0.3, -0.12, True)):
        x0 = lx * s
        y0 = ly * s
        top = Vector((x0, y0, belly + 0.1 * s))
        if hind:
            pts = [top, Vector((x0 - 0.05 * s, y0, belly * 0.62)), Vector((x0 - 0.08 * s, y0, belly * 0.4)), Vector((x0 - 0.04 * s, y0, 0.05)), Vector((x0 - 0.03 * s, y0, 0.0))]
            rad = [leg_r * 1.6, leg_r * 1.25, leg_r * 0.95, leg_r * 0.85, leg_r * 0.95]
        else:
            pts = [top, Vector((x0 + 0.01 * s, y0, belly * 0.6)), Vector((x0, y0, belly * 0.35)), Vector((x0 + 0.01 * s, y0, 0.05)), Vector((x0 + 0.015 * s, y0, 0.0))]
            rad = [leg_r * 1.5, leg_r * 1.1, leg_r * 0.95, leg_r * 0.85, leg_r * 0.95]
        lme = _tube(f"leg_{seed}", pts, rad)
        _paint(lme, lambda v: (dark[0], dark[1], dark[2], 1.0) if v.z < 0.05 else (face[0] * 0.72, face[1] * 0.7, face[2] * 0.7, 1.0))
        lo = bpy.data.objects.new(f"sheep_leg_{seed}", lme)
        bpy.context.scene.collection.objects.link(lo)
        lme.materials.append(hide_material())
        lo.matrix_world = world
        objs.append(lo)
    return objs


def _eye_material():
    if "eye" in _MATS:
        return _MATS["eye"]
    mat = bpy.data.materials.new("sheep_eye")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    d = linear("muzzle_dark")
    bsdf.inputs["Base Color"].default_value = (d[0] * 0.6, d[1] * 0.6, d[2] * 0.6, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.25
    _MATS["eye"] = mat
    return mat
