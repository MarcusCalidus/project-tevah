"""Render a cinematic 3D sunset title backdrop using Project Tevah's real Blender assets.

Reads models and textures read-only from assets/ and writes title-3d-sunset.png beside this script.
"""
import math
import os
import random
import sys

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "blender"))

import bpy
import numpy as np
from mathutils import Matrix, Vector

import preview as pv
import preview_ark as pa

OUT_DIR = HERE
os.makedirs(OUT_DIR, exist_ok=True)
OUT_IMG = os.path.join(OUT_DIR, "title-3d-sunset.png")


# ----- Smooth valley, overlook hill & distant mountain range height function --------------------------

def hash2(ix, iy):
    n = (ix * 374761393 + iy * 668265263) ^ (ix * iy * 1274126177)
    n = (n ^ (n >> 13)) * 1274126177
    return ((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967296.0


def vnoise(x, y):
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = hash2(ix, iy)
    b = hash2(ix + 1, iy)
    c = hash2(ix, iy + 1)
    d = hash2(ix + 1, iy + 1)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def fbm(x, y, octaves=4):
    val = 0.0
    amp = 0.5
    freq = 1.0
    for _ in range(octaves):
        val += amp * vnoise(x * freq, y * freq)
        freq *= 2.05
        amp *= 0.48
    return val


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


# Ark sits centered right-of-center in the valley terrace, angled gently for a sweeping 3/4 view
ARK_CENTER = Vector((58.0, 22.0, 0.0))
ARK_YAW = math.radians(19.0)


def ground_z(x, y):
    # Flat leveled building terrace around the Ark & Noah's home
    rx = (x - ARK_CENTER.x) * math.cos(-ARK_YAW) - (y - ARK_CENTER.y) * math.sin(-ARK_YAW)
    ry = (x - ARK_CENTER.x) * math.sin(-ARK_YAW) + (y - ARK_CENTER.y) * math.cos(-ARK_YAW)
    d_ark = math.hypot(rx / 100.0, ry / 54.0)
    flat_mask = smoothstep(0.76, 1.32, d_ark)

    # Gentle valley floor undulations
    z = (fbm(x * 0.008 + 2.4, y * 0.008 - 1.3, 3) - 0.50) * 6.5

    # Foreground grassy overlook slope: forms a gentle sunlit brow extending out to the right-foreground
    # (so grazing sheep sit cleanly in the lower-right 25% of the frame without blocking the Ark or workers!)
    fg_slope = smoothstep(-56.0, -112.0, y) * 19.5
    # Sunlit grazing ledge in front-right of the camera (cam at -46, -96; ledge around -28..-10, -82..-68)
    sheep_ledge = math.exp(-(((x + 22.0) / 24.0) ** 2 + ((y + 78.0) / 14.0) ** 2)) * 9.6
    fg_knoll = math.exp(-(((x + 42.0) / 72.0) ** 2 + ((y + 106.0) / 34.0) ** 2)) * 4.5
    z += fg_slope + fg_knoll + sheep_ledge

    # Framing hills on far left & far right edges
    side_l = smoothstep(-105.0, -320.0, x) * 28.0 * (0.6 + 0.5 * fbm(x * 0.009, y * 0.009, 3))
    side_r = smoothstep(170.0, 360.0, x) * 30.0 * (0.6 + 0.5 * fbm(x * 0.009 + 4.0, y * 0.009, 3))
    z += side_l + side_r

    z *= flat_mask

    # Mid-distant soft foothills behind the valley (y = 165..400)
    if y > 155.0:
        f_ramp = smoothstep(165.0, 410.0, y)
        hills = (0.35 + 0.70 * fbm(x * 0.0048 + 6.1, y * 0.0048 + 1.9, 4)) * 28.0
        z += f_ramp * hills

    # Distant majestic horizon mountain range (y = 440..1350 m) — dramatic silhouette leaving ~42% vivid sunset sky!
    if y > 430.0:
        m_ramp = smoothstep(450.0, 980.0, y)
        r1 = 1.0 - abs(2.0 * fbm(x * 0.0022 + 9.4, y * 0.0019 - 2.3, 5) - 1.0)
        r2 = 1.0 - abs(2.0 * fbm(x * 0.0048 - 3.5, y * 0.0045 + 4.1, 4) - 1.0)
        peaks = (r1 ** 1.6) * 112.0 + (r2 ** 1.45) * 34.0
        # Slight dramatic range rise in the center-right behind the Ark, softer on far left
        profile = 0.72 + 0.36 * math.exp(-(((x - 140.0) / 360.0) ** 2)) + 0.22 * math.exp(-(((x + 190.0) / 260.0) ** 2))
        z += m_ramp * peaks * profile

    return z


# ----- Terrain mesh with PBR detail + built-in sunset aerial haze (keeps sky 100% pure!) --------------

def build_terrain(sc):
    xs_l = np.linspace(-820.0, -145.0, 34)
    xs_mid = np.linspace(-140.0, 230.0, 125)
    xs_r = np.linspace(236.0, 940.0, 34)
    xs = np.concatenate([xs_l, xs_mid, xs_r])

    ys_near = np.linspace(-135.0, 160.0, 120)
    ys_mid = np.linspace(168.0, 480.0, 36)
    ys_far = np.linspace(498.0, 1380.0, 46)
    ys = np.concatenate([ys_near, ys_mid, ys_far])

    nx, ny = len(xs), len(ys)
    verts = []
    uvs = []
    cols = []

    c_meadow = np.array([0.130, 0.220, 0.045])   # palette meadow
    c_hill   = np.array([0.280, 0.250, 0.075])   # palette dry hill
    c_clay   = np.array([0.540, 0.365, 0.160])   # palette packed clay yard
    c_rock   = np.array([0.310, 0.265, 0.215])   # palette warm limestone
    c_mtn    = np.array([0.165, 0.140, 0.145])   # warm dusk-violet stone peaks

    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            z = ground_z(x, y)
            verts.append((float(x), float(y), float(z)))
            uvs.append((float(x) * 0.18, float(y) * 0.18))

            rx = (x - ARK_CENTER.x) * math.cos(-ARK_YAW) - (y - ARK_CENTER.y) * math.sin(-ARK_YAW)
            ry = (x - ARK_CENTER.x) * math.sin(-ARK_YAW) + (y - ARK_CENTER.y) * math.cos(-ARK_YAW)
            d_pad = math.hypot(rx / 88.0, ry / 33.0)
            pad_w = 1.0 - smoothstep(0.64, 1.15, d_pad)

            zx = ground_z(x + 3.0, y) - z
            zy = ground_z(x, y + 3.0) - z
            slope = math.hypot(zx, zy) / 3.0
            # Keep foreground meadow grassy & lush; expose limestone rock strictly on distant foothills/mountains!
            rock_w = smoothstep(0.20, 0.48, slope) * smoothstep(110.0, 220.0, y)

            dry_w = smoothstep(0.30, 0.72, fbm(x * 0.025 + 1.4, y * 0.025 - 3.6, 3))
            c = c_meadow * (1.0 - dry_w * 0.74) + c_hill * (dry_w * 0.74)

            far_w = smoothstep(230.0, 660.0, y)
            c = c * (1.0 - far_w * 0.72) + c_mtn * (far_w * 0.72)
            c = c * (1.0 - rock_w * 0.78) + c_rock * (rock_w * 0.78)
            c = c * (1.0 - pad_w * 0.85) + c_clay * (pad_w * 0.85)
            cols.append((float(c[0]), float(c[1]), float(c[2]), 1.0))

    faces = []
    for j in range(ny - 1):
        row = j * nx
        nxt = (j + 1) * nx
        for i in range(nx - 1):
            faces.append((row + i, row + i + 1, nxt + i + 1, nxt + i))

    me = bpy.data.meshes.new("valley_terrain")
    me.from_pydata(verts, [], faces)
    for p in me.polygons:
        p.use_smooth = True

    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    uvl = me.uv_layers.new(name="UVMap")
    for lp in me.loops:
        ca.data[lp.index].color = cols[lp.vertex_index]
        uvl.data[lp.index].uv = uvs[lp.vertex_index]

    mat = bpy.data.materials.new("valley_ground")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.94

    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"

    grass_col = pv.tex_image("grass_dry", "color")
    grass_nrm = pv.tex_image("grass_dry", "normal")
    if grass_col is not None:
        uvn = nt.nodes.new("ShaderNodeTexCoord")
        tc = nt.nodes.new("ShaderNodeTexImage")
        tc.image = grass_col
        nt.links.new(uvn.outputs["UV"], tc.inputs["Vector"])
        bw = nt.nodes.new("ShaderNodeRGBToBW")
        nt.links.new(tc.outputs["Color"], bw.inputs["Color"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value = 0.0
        mr.inputs["From Max"].default_value = 1.0
        mr.inputs["To Min"].default_value = 0.76
        mr.inputs["To Max"].default_value = 1.22
        nt.links.new(bw.outputs["Val"], mr.inputs["Value"])
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        nt.links.new(vc.outputs["Color"], mul.inputs[6])
        nt.links.new(mr.outputs["Result"], mul.inputs[7])
        nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
        if grass_nrm is not None:
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = grass_nrm
            nt.links.new(uvn.outputs["UV"], tn.inputs["Vector"])
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.45
            nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    else:
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

    # Distance-based sunset aerial perspective strictly on distant terrain/mountains!
    cam_data = nt.nodes.new("ShaderNodeCameraData")
    haze_mr = nt.nodes.new("ShaderNodeMapRange")
    haze_mr.clamp = True
    haze_mr.interpolation_type = "SMOOTHSTEP"
    haze_mr.inputs["From Min"].default_value = 240.0
    haze_mr.inputs["From Max"].default_value = 1350.0
    haze_mr.inputs["To Min"].default_value = 0.0
    haze_mr.inputs["To Max"].default_value = 0.62
    nt.links.new(cam_data.outputs["View Z Depth"], haze_mr.inputs["Value"])

    haze_emit = nt.nodes.new("ShaderNodeEmission")
    haze_emit.inputs["Color"].default_value = (0.78, 0.42, 0.28, 1.0)  # warm sunset rose-amber aerial mist
    haze_emit.inputs["Strength"].default_value = 0.85

    mix_sh = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(haze_mr.outputs["Result"], mix_sh.inputs["Fac"])
    nt.links.new(bsdf.outputs["BSDF"], mix_sh.inputs[1])
    nt.links.new(haze_emit.outputs["Emission"], mix_sh.inputs[2])
    nt.links.new(mix_sh.outputs["Shader"], outn.inputs["Surface"])

    me.materials.append(mat)
    obj = bpy.data.objects.new("valley_terrain", me)
    sc.collection.objects.link(obj)
    return obj


# ----- Asset placement helpers ------------------------------------------------------------------------

_PROTO = {}


def load_proto(name):
    if name in _PROTO:
        return _PROTO[name]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(pv.MODELS, name + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = []
    for o in new:
        if o.type != "MESH":
            continue
        attr = o.data.color_attributes[0].name if o.data.color_attributes else "Color"
        for slot in o.material_slots:
            if slot.material and not slot.material.get("_previewed"):
                pv.preview_material(slot.material, attr)
                slot.material["_previewed"] = True
        o.hide_render = True
        o.hide_viewport = True
        meshes.append(o)
    _PROTO[name] = meshes
    return meshes


def place_model(sc, name, x, y, yaw=0.0, scale=1.0, z_off=0.0):
    z = ground_z(x, y) + z_off
    m_root = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Diagonal((scale, scale, scale, 1.0))
    out = []
    for src in load_proto(name):
        o = bpy.data.objects.new(f"{name}_inst", src.data)
        sc.collection.objects.link(o)
        o.matrix_world = m_root @ src.matrix_world
        out.append(o)
    return out


def place_figure(sc, name, move, t, x, y, yaw=0.0, with_props=True, moves_file=None, z_off=0.0):
    z = ground_z(x, y) + z_off
    objs = pv.figure_objects(name, move=move, t=t, at=(x, y), turn=yaw, with_props=with_props, moves_file=moves_file)
    for o in objs:
        o.location.z += z
    return objs


# ----- Pure Vivid Golden Sunset Sky & Raking Lighting (NO sun orb, NO rays, NO halo) ------------------

def setup_sunset_world(sc):
    world = bpy.data.worlds.new("sunset_sky")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.35
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])

    # Generated.Z is ray elevation sin(theta): 0.0 = horizon, 0.34 = top of a 35mm camera frame!
    z_norm = nt.nodes.new("ShaderNodeMapRange")
    z_norm.clamp = True
    z_norm.inputs["From Min"].default_value = 0.0
    z_norm.inputs["From Max"].default_value = 0.34
    z_norm.inputs["To Min"].default_value = 0.0
    z_norm.inputs["To Max"].default_value = 1.0
    nt.links.new(sep.outputs["Z"], z_norm.inputs["Value"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "B_SPLINE"
    e0 = cr.elements[0]
    e0.position = 0.0
    e0.color = (1.00, 0.48, 0.16, 1.0)    # luminous golden-amber horizon
    e1 = cr.elements[1]
    e1.position = 0.24
    e1.color = (0.94, 0.44, 0.24, 1.0)    # rich warm apricot-coral sunset glow
    e2 = cr.elements.new(0.48)
    e2.color = (0.52, 0.36, 0.46, 1.0)    # warm rose-lavender twilight band
    e3 = cr.elements.new(0.76)
    e3.color = (0.16, 0.26, 0.44, 1.0)    # deep serene evening blue
    e4 = cr.elements.new(1.0)
    e4.color = (0.07, 0.13, 0.26, 1.0)    # rich dusk indigo-blue zenith
    nt.links.new(z_norm.outputs["Result"], ramp.inputs["Fac"])

    # Soft stretched evening cloud strata lit warm golden-apricot from below
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.6, 2.0, 15.0)
    nt.links.new(tc.outputs["Generated"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.56
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    c_mask = nt.nodes.new("ShaderNodeMapRange")
    c_mask.clamp = True
    c_mask.inputs["From Min"].default_value = 0.51
    c_mask.inputs["From Max"].default_value = 0.72
    c_mask.inputs["To Min"].default_value = 0.0
    c_mask.inputs["To Max"].default_value = 0.65
    nt.links.new(noise.outputs["Fac"], c_mask.inputs["Value"])

    c_low = nt.nodes.new("ShaderNodeMapRange")
    c_low.clamp = True
    c_low.inputs["From Min"].default_value = 0.14
    c_low.inputs["From Max"].default_value = 0.38
    nt.links.new(z_norm.outputs["Result"], c_low.inputs["Value"])

    cloud_fac = nt.nodes.new("ShaderNodeMath")
    cloud_fac.operation = "MULTIPLY"
    nt.links.new(c_mask.outputs["Result"], cloud_fac.inputs[0])
    nt.links.new(c_low.outputs["Result"], cloud_fac.inputs[1])

    mix_sky = nt.nodes.new("ShaderNodeMix")
    mix_sky.data_type = "RGBA"
    mix_sky.inputs[7].default_value = (1.00, 0.64, 0.34, 1.0)  # golden sunset-lit cloud edges
    nt.links.new(cloud_fac.outputs["Value"], mix_sky.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix_sky.inputs[6])
    nt.links.new(mix_sky.outputs[2], bg.inputs["Color"])

    # Low warm sunset key sun from WSW (off-camera left, ~11° elevation)
    sun = bpy.data.lights.new("sunset_sun", "SUN")
    sun.energy = 5.4
    sun.color = (1.0, 0.62, 0.32)
    sun.angle = math.radians(2.2)
    so = bpy.data.objects.new("sunset_sun", sun)
    sc.collection.objects.link(so)
    so.rotation_euler = Vector((0.88, 0.42, -0.21)).to_track_quat("-Z", "Y").to_euler()

    # Cool twilight sky bounce from northeast so shadow faces have rich dusk blue-violet contrast
    fill = bpy.data.lights.new("sky_fill", "SUN")
    fill.energy = 0.52
    fill.color = (0.44, 0.60, 0.96)
    fill.angle = math.radians(32.0)
    fo = bpy.data.objects.new("sky_fill", fill)
    sc.collection.objects.link(fo)
    fo.rotation_euler = Vector((-0.55, -0.50, -0.65)).to_track_quat("-Z", "Y").to_euler()


# ----- Build the complete 3D sunset scene -------------------------------------------------------------

def main():
    sc = pv.reset()
    for o in list(sc.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 64
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    sc.view_settings.exposure = 0.10

    setup_sunset_world(sc)

    # 1. Rolling valley terrain + sloping foreground overlook + horizon mountains
    build_terrain(sc)

    # 2. Half-built monumental Ark (12 bays = 134 m at true 1:1 scale)
    design = dict(pa.COMMANDED)
    shown = {}
    door_bay = pa.door_bay_of(design)
    for b in range(design["bays"]):
        if b < 6:
            nodes = {"frame_1", "frame_2", "frame_3", "frame_4", "deck1_1", "deck1_2", "deck2_1"}
            if b == door_bay:
                nodes.add("door_side")
        elif b == 6:
            nodes = {"frame_1", "frame_2", "frame_3", "frame_4", "door_side", "deck1_1", "deck1_2"}
        elif b < 9:
            nodes = {"frame_1", "frame_2", "frame_3", "deck1_1"}
        else:
            nodes = {"frame_1", "frame_2"}
        shown[b] = nodes

    ark_objs = pa.place_ark(pv, design, shown, lod=False, x0=0.0, y0=0.0)
    ark_m = Matrix.Translation(ARK_CENTER) @ Matrix.Rotation(ARK_YAW, 4, "Z")
    for o in ark_objs:
        o.matrix_world = ark_m @ o.matrix_world

    def ark_pt(lx, ly):
        v = ark_m @ Vector((lx, ly, 0.0))
        return v.x, v.y

    # 3. Scaffolding, hewing yard, timber stacks & Noah's courtyard home
    for lx, ly, scaf in [
        (-42.0, -14.2, "ark_scaffold_2"),
        (-16.0, -14.2, "ark_scaffold_3"),
        (18.0,  -14.2, "ark_scaffold_2"),
        (42.0,  -14.0, "ark_scaffold_1"),
    ]:
        wx, wy = ark_pt(lx, ly)
        place_model(sc, scaf, wx, wy, yaw=ARK_YAW)

    for lx, ly, name, dyaw in [
        (-28.0, -21.5, "ark_hewing", 0.14),
        (14.0,  -21.0, "ark_hewing", -0.20),
        (-46.0, -24.0, "ark_beam_stack", 0.08),
        (-34.0, -27.0, "ark_plank_stack", -0.10),
        (28.0,  -23.0, "ark_beam_stack", 0.16),
        (38.0,  -20.5, "ark_chips", 0.0),
        (-26.0, -23.5, "ark_chips", 0.4),
        (6.0,   -26.0, "ark_tar_pot", 0.0),
        (-54.0, -21.5, "log_pile", 0.35),
        (46.0,  -21.5, "plank_stack", -0.15),
    ]:
        wx, wy = ark_pt(lx, ly)
        place_model(sc, name, wx, wy, yaw=ARK_YAW + dyaw)

    hx, hy = ark_pt(-78.0, -12.0)
    place_model(sc, "home_courtyard", hx, hy, yaw=ARK_YAW - 0.12)
    sx, sy = ark_pt(-68.0, -25.0)
    place_model(sc, "store_home", sx, sy, yaw=ARK_YAW + 0.10)

    # 4. Family members clearly visible working in the golden sunlight around the Ark & yard!
    workers = [
        ("figure_noah",         "stand", 0.25,  -4.0, -21.5, ARK_YAW + 2.6),
        ("figure_shem",         "hew",   0.06, -27.5, -20.2, ARK_YAW + 1.5),
        ("figure_ham",          "carry", 0.25, -13.5, -25.0, ARK_YAW + 0.4),
        ("figure_japheth",      "hew",   0.06,  14.5, -19.8, ARK_YAW - 1.4),
        ("figure_shem_wife",    "walk",  0.25, -38.0, -20.0, ARK_YAW + 0.8),
        ("figure_japheth_wife", "carry", 0.25,  25.0, -21.0, ARK_YAW - 0.9),
        ("figure_ham_wife",     "walk",  0.25, -50.0, -18.5, ARK_YAW + 0.25),
        ("figure_noah_wife",    "stand", 0.25, -63.0, -16.5, ARK_YAW - 0.4),
    ]
    for fname, move, tval, lx, ly, yaw in workers:
        wx, wy = ark_pt(lx, ly)
        place_figure(sc, fname, move, tval, wx, wy, yaw=yaw, with_props=True)

    # 5. Scenic overlook camera perched on the ridge brow looking out over the valley:
    #    Left 34%: calm sky, foothills & cypresses (behind Title Plaque)
    #    Center-right 62%: full 134 m half-built Ark, open entrance/ramp, scaffolding, working family
    #    Lower-right foreground: grazing sheep on the sunlit grassy ledge close by!
    cam_x, cam_y = -46.0, -96.0
    cam_pos = Vector((cam_x, cam_y, ground_z(cam_x, cam_y) + 2.55))
    cam_tgt = Vector((12.0, 24.0, 11.5))

    cam_data = bpy.data.cameras.new("title_cam")
    cam_data.type = "PERSP"
    cam_data.lens = 32.0
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.3
    cam_data.clip_end = 3500.0
    cam_obj = bpy.data.objects.new("title_cam", cam_data)
    sc.collection.objects.link(cam_obj)
    sc.camera = cam_obj
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_tgt - cam_pos).to_track_quat("-Z", "Y").to_euler()

    fwd = (cam_tgt - cam_pos).normalized()
    right = fwd.cross(Vector((0.0, 0.0, 1.0))).normalized()

    def cam_pt(dist, offset_r):
        p = cam_pos + fwd * dist + right * offset_r
        return p.x, p.y

    # 6. Grazing sheep close by on the sunlit lower-right grassy foreground slope
    #    (clustered close to camera so foreground/midground depth separation is unmistakable!)
    sheep_plan = [
        ("herd_ewe",  "eating", 2.8, 13.8,  4.8,  1.25),
        ("herd_lamb", "eating", 1.5, 14.9,  6.2,  0.80),
        ("herd_ewe",  "idle",   1.2, 16.4,  3.2, -1.05),
        ("herd_ewe",  "eating", 3.4, 16.6,  7.9,  2.15),
        ("herd_lamb", "idle",   0.8, 18.2,  6.6,  1.65),
        ("herd_ewe",  "eating", 2.1, 19.6,  9.4, -1.30),
    ]
    for sname, clip, tval, dist, off_r, yaw in sheep_plan:
        sx, sy = cam_pt(dist, off_r)
        place_figure(sc, sname, clip, tval, sx, sy, yaw=yaw, with_props=False, moves_file="herd_moves")

    # 7. Grounded foreground meadow tufts, scrub, ferns & warm boulders around the sheep & lower ridge
    rng = random.Random(20261209)
    grass_models = ["grass_patch_a", "grass_patch_b", "grass_patch_c"]
    scrub_models = ["scrub_a", "scrub_b", "scrub_c"]
    fern_models = ["fern_a", "fern_b"]

    for _ in range(190):
        dist = rng.uniform(9.5, 34.0)
        off_r = rng.uniform(-4.0, 22.0)
        gx, gy = cam_pt(dist, off_r)
        r = rng.random()
        if r < 0.64:
            place_model(sc, rng.choice(grass_models), gx, gy, yaw=rng.uniform(0, 6.28), scale=rng.uniform(0.45, 0.85), z_off=-0.04)
        elif r < 0.88:
            place_model(sc, rng.choice(scrub_models), gx, gy, yaw=rng.uniform(0, 6.28), scale=rng.uniform(0.65, 1.15), z_off=-0.05)
        else:
            place_model(sc, rng.choice(fern_models), gx, gy, yaw=rng.uniform(0, 6.28), scale=rng.uniform(0.65, 1.05), z_off=-0.04)

    for dist, off_r, rname, sc_r in [
        (12.2,  7.4, "rock_boulder_a", 0.72),
        (13.8,  9.0, "pebbles_a",      1.15),
        (16.5,  1.4, "pebbles_b",      1.10),
        (20.5, 11.8, "rock_boulder_b", 1.00),
        (24.5, 13.8, "rock_cluster",   1.05),
    ]:
        rx, ry = cam_pt(dist, off_r)
        place_model(sc, rname, rx, ry, yaw=rng.uniform(0, 6.28), scale=sc_r, z_off=-0.12)

    # Organic clustered valley conifer groves (varying depths & heights — no picket-fence line!)
    cypresses = ["conifer_cypress_a", "conifer_cypress_b", "conifer_cypress_c", "conifer_cypress_d", "conifer_cypress_e", "conifer_cypress_f"]
    pines = ["conifer_pine_a", "conifer_pine_b", "conifer_pine_c", "conifer_pine_d", "conifer_pine_e", "conifer_pine_f"]

    groves = [
        # Right valley ridge & flank
        (122.0, -32.0, 38.0, 26),
        (162.0,  46.0, 48.0, 34),
        # Organic clusters across distant valley & foothills (staggered depths)
        (28.0,  112.0, 34.0, 22),
        (92.0,  138.0, 44.0, 30),
        (165.0, 155.0, 48.0, 28),
        (-28.0, 102.0, 36.0, 24),
        (-95.0, 145.0, 50.0, 30),
        # Left valley hills (framing behind Title Plaque)
        (-68.0,  22.0, 42.0, 28),
        (-98.0, -32.0, 36.0, 20),
    ]
    for cx, cy, rad, count in groves:
        for _ in range(count):
            ang = rng.uniform(0, math.tau)
            r = rad * (rng.random() ** 0.65)
            tx = cx + math.cos(ang) * r
            ty = cy + math.sin(ang) * r
            rx = (tx - ARK_CENTER.x) * math.cos(-ARK_YAW) - (ty - ARK_CENTER.y) * math.sin(-ARK_YAW)
            ry = (tx - ARK_CENTER.x) * math.sin(-ARK_YAW) + (ty - ARK_CENTER.y) * math.cos(-ARK_YAW)
            if math.hypot(rx / 98.0, ry / 38.0) < 1.05:
                continue
            model = rng.choice(cypresses) if rng.random() < 0.58 else rng.choice(pines)
            place_model(sc, model, tx, ty, yaw=rng.uniform(0, math.tau), scale=rng.uniform(0.72, 1.38), z_off=-0.15)

    sc.render.resolution_x = 1920
    sc.render.resolution_y = 1080
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = OUT_IMG
    bpy.ops.render.render(write_still=True)
    print("Rendered 3D sunset title backdrop ->", OUT_IMG)


if __name__ == "__main__":
    main()
