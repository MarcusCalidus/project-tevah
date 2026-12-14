"""The ark's sheets (`preview.py -- --ark`), written into tools/out/models/ark/.

The ark is put together from the kit files exactly as ark_build.py's docstring tells the renderer to:
bays side by side, the west end bay as it is and the east one mirrored, every node with the design's
transform, only the nodes of the steps that are done. So the sheets test the files and the contract.

  a_complete.png     the commanded ark complete, with a house, a pine and two of the family beside it:
                     the game's camera at 34 degrees (whole ark, and close), at 57 degrees, and from
                     the side at eye height
  b_build.png        the end of every step of every stage for the commanded design, game's view (34)
  b_build_57.png     the same from the 57 degree view
  c_designs.png      the final ark for three other designs: 8 bays 40 x 20; 14 bays 60 x 40 with four
                     decks and open holds; 12 bays with the entrance at the end and coated outside only
  d_close.png        one end of the ark under construction with scaffolding, a ramp and the gear
  e_silhouette.png   every picture of b again as a black silhouette against a level horizon, from the
                     side at eye height (1.6 m), to hunt for crosses
  f_lod.png          full detail and low detail side by side at the middle zoom, and the far stand-ins
  h_far.png          the far stand-ins (north row) beside the low-detail ark (south row) for four
                     designs, at the far zoom's size on screen, enlarged 3x
  i_entrance_<side|end>.png  the entrance's bay at the end of every frame step and of the door step:
                     the game's closest tilt, its middle tilt, straight above
  i_whole_half_planked.png   the whole ark with its walls half planked, entrance in the side / at the end
  g_<state>.png      a half-laid deck, the stalls, the half-laid roof and the frame with staging, at
                     the west end: from above, at 26 and 45 degrees, and at 26 from the four sides
  j_holds_<view>.png the open holds (troughs, tethering posts) of the commanded ark built so far, at
                     the west end, close: from the south (the game's yaw 0) and from the east (yaw 90)
                     at 26 degrees, and steep (80 degrees), each on its own
  k_leaf.png         the entrance's open leaf with its coat: the commanded ark complete from the
                     south, south-east and south-west at 26 degrees (top row); the entrance's bay with
                     only the entrance and the first coat steps outside and inside, so nothing hides
                     the leaf, from all six of those sides and from behind (north-east, north,
                     north-west)
"""

import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

import models_ark as A

CUBIT = A.CUBIT
W0 = A.WIDTH
OUT_DIR = "ark"

COMMANDED = {"bays": 12, "width": 50, "height": 30, "decks": 3, "layout": "compartments", "coating": "both", "gap": 1, "door": "side"}


# ----- the renderer's contract ---------------------------------------------------------------------


def stages(design):
    """The stages in build order with their steps (node lists per step), for a design."""
    out = [("frame", [["frame_1"], ["frame_2"], ["frame_3"], ["frame_4"]], "step")]
    # the entrance follows the frame (decision 91)
    if design.get("door"):
        out.append(("door", [["door_" + design["door"]]], "step"))
    for k in range(1, design["decks"] + 1):
        out.append((f"deck_{k}", [[f"deck{k}_1"], [f"deck{k}_2"]], "step"))
    if design["layout"] == "compartments":
        out.append(("compartments", [["rooms_a_1"], ["rooms_a_2"], ["rooms_a_3"]], "step"))
    else:
        out.append(("compartments", [["rooms_b_1"]], "step"))
    coat = []
    if design["coating"] in ("outside", "both"):
        coat += [["tar_out_1"], ["tar_out_2"], ["tar_out_3"]]
    if design["coating"] in ("inside", "both"):
        coat += [["tar_in_1"], ["tar_in_2"]]
    out.append(("coating", coat, "step"))
    if design.get("gap"):
        roof_last = ["roof_3"] + (["roof_tar"] if design["coating"] in ("outside", "both") else [])
        out.append(("window", [["roof_1"], ["roof_2"], roof_last], "bay"))
    return out


def build_states(design):
    """(label, {bay index: set of nodes}) at the end of every step, in build order."""
    n = design["bays"]
    shown = {b: set() for b in range(n)}
    door_bay = door_bay_of(design)
    states = []
    for stage, steps, _order in stages(design):
        for k, nodes in enumerate(steps):
            for b in range(n):
                for node in nodes:
                    if node.startswith("door_"):
                        if b == door_bay:
                            shown[b].add(node)
                    else:
                        shown[b].add(node)
            states.append((f"{stage} {k + 1}/{len(steps)}", {b: set(v) for b, v in shown.items()}))
    return states


def door_bay_of(design):
    """Where the entrance stands, as src/art/ark.ts has it: the side and top ones in the middle bay,
    the end one in the west end bay (the renderer's choice; the account does not say)."""
    if design.get("door") == "end":
        return 0
    return design["bays"] // 2


def file_node(design, b, node):
    """The node of the file for a step in bay b: the `_door` variant in the entrance's bay."""
    at = design.get("door")
    if b == door_bay_of(design) and at in ("side", "end") and node in A.WALL_DOOR_NODES:
        return node + A.DOOR
    if b == door_bay_of(design) and at == "top" and node in A.ROOF_DOOR_NODES:
        return node + A.DOOR
    return node


def node_matrices(design, b, node):
    """World matrices (a list: rooms repeat on every deck) of `node` in bay b."""
    n = design["bays"]
    xb = (b - (n - 1) / 2) * A.BAY
    bay_m = Matrix.Translation((xb, 0, 0))
    if b == n - 1:
        bay_m = bay_m @ Matrix.Diagonal((-1, 1, 1, 1))
    wy = design["width"] * CUBIT / W0
    H = design["height"] * CUBIT
    g = (design.get("gap") or 0) * CUBIT
    s = (H - g) / A.HW
    decks = design["decks"]
    r = s * (A.HW - A.Z1) / (decks * A.STOREY)

    def S(z):
        return Matrix.Diagonal((1, wy, z, 1))

    def level(k):
        return s * A.Z1 + (k - 1) * s * (A.HW - A.Z1) / decks

    if node.startswith("deck") and not node.startswith("deck1"):
        k = int(node[4])
        return [bay_m @ Matrix.Translation((0, 0, level(k))) @ S(r)]
    if node.startswith("rooms"):
        return [bay_m @ Matrix.Translation((0, 0, level(j))) @ S(r) for j in range(1, decks + 1)]
    if node == "roof_1":
        return [bay_m @ Matrix.Translation((0, 0, H - g)) @ S(g / CUBIT)]
    if node in ("roof_2", "roof_3", "roof_tar", "door_top"):
        return [bay_m @ Matrix.Translation((0, 0, H)) @ S(1.0)]
    return [bay_m @ S(s)]


# ----- loading and placing ----------------------------------------------------------------------------

_KITS = {}


def load_kit(pv, name):
    if name in _KITS:
        return _KITS[name]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(pv.MODELS, name + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    nodes = {}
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
        nodes[o.name.split(".")[0]] = o
    _KITS[name] = nodes
    return nodes


def place_ark(pv, design, shown, lod=False, x0=0.0, y0=0.0):
    """Instances of every shown node of every bay. Returns the objects."""
    suffix = "_lod1" if lod else ""
    mid = load_kit(pv, "ark_bay_mid" + suffix)
    end = load_kit(pv, "ark_bay_end" + suffix)
    objs = []
    base = Matrix.Translation((x0, y0, 0))
    n = design["bays"]
    for b in range(n):
        kit = end if b in (0, n - 1) else mid
        for step_node in sorted(shown.get(b, ())):
            node = file_node(design, b, step_node)
            if node not in kit:
                continue
            for m in node_matrices(design, b, step_node):
                o = bpy.data.objects.new(f"{node}_{b}", kit[node].data)
                bpy.context.scene.collection.objects.link(o)
                o.matrix_world = base @ m
                objs.append(o)
    return objs


def clear_instances(objs):
    for o in objs:
        bpy.data.objects.remove(o)


def complete_state(design):
    return build_states(design)[-1][1]


# ----- cameras and sheets ----------------------------------------------------------------------------


def game_camera(sc, target, pitch, dist, az=0.0, fov=None, ortho=None):
    cam = bpy.data.cameras.new("cam")
    if ortho:
        cam.type = "ORTHO"
        cam.ortho_scale = ortho
    else:
        cam.type = "PERSP"
        cam.sensor_fit = "VERTICAL"
        cam.angle_y = math.radians(fov or 30.0)
    cam.clip_start = 0.5
    cam.clip_end = 6000
    co = bpy.data.objects.new("cam", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    p, a = math.radians(pitch), math.radians(az)
    d = Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p)))
    co.location = Vector(target) + d * dist
    co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    return co


def grid(paths, cols, out, gap=6):
    """Contact sheet: pictures in rows of `cols`, the parts removed."""
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        imgs.append(np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4))
        bpy.data.images.remove(im)
        os.remove(p)
    h = max(i.shape[0] for i in imgs)
    w = max(i.shape[1] for i in imgs)
    rows = []
    for r in range(0, len(imgs), cols):
        row = imgs[r : r + cols]
        while len(row) < cols:
            row.append(np.ones((h, w, 4), dtype=np.float32))
        row = [np.pad(i, ((h - i.shape[0], gap), (0, gap + w - i.shape[1]), (0, 0)), constant_values=1.0) for i in row]
        rows.append(np.concatenate(row, axis=1))
    sheet = np.concatenate(list(reversed(rows)), axis=0)
    img = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0], alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def scene(pv, ground_size=900.0):
    _KITS.clear()
    sc = pv.reset()
    pv.ground(ground_size, Vector((0, 0, 0)))
    return sc


# ----- the sheets -----------------------------------------------------------------------------------


def sheet_a(pv, out_dir):
    sc = scene(pv)
    d = COMMANDED
    place_ark(pv, d, complete_state(d))
    house = pv.import_model("dwelling_a")
    if house:
        house.location = (-40.0, -22.0, 0.0)
        house.rotation_euler = (0, 0, 0.2)
    tree = pv.import_model("conifer_pine_c")
    if tree:
        tree.location = (-52.0, -19.0, 0.0)
    pv.figure_objects("figure_shem", "stand", 0.0, at=(-36.0, -17.5), turn=0.3)
    pv.figure_objects("figure_shem_wife", "stand", 1.0, at=(-34.6, -17.0), turn=-0.4)
    parts = []
    for tag, target, pitch, dist, az, res in (
        ("34_whole", (0, 0, 4), 34, 230, 0, (1600, 900)),
        ("57_whole", (0, 0, 4), 57, 230, 0, (1600, 900)),
        ("34_close", (-36, -8, 4), 34, 58, 0, (1600, 900)),
        ("side", (0, 0, 6), 3, 260, 8, (1600, 900)),
    ):
        co = game_camera(sc, target, pitch, dist, az)
        p = os.path.join(out_dir, f"_a_{tag}.png")
        pv.render(sc, p, res)
        parts.append(p)
        bpy.data.objects.remove(co)
    grid(parts, 2, os.path.join(out_dir, "a_complete.png"))


def sheet_b(pv, out_dir, pitch, name):
    sc = scene(pv)
    d = COMMANDED
    sc.eevee.taa_render_samples = 24
    parts = []
    for k, (label, shown) in enumerate(build_states(d)):
        objs = place_ark(pv, d, shown)
        co = game_camera(sc, (-20, 0, 3), pitch, 120, 0)
        p = os.path.join(out_dir, f"_b_{k:02d}.png")
        pv.render(sc, p, (800, 450))
        parts.append(p)
        bpy.data.objects.remove(co)
        clear_instances(objs)
        print("state", k, label)
    grid(parts, 5, os.path.join(out_dir, name))


def sheet_c(pv, out_dir):
    designs = [
        {"bays": 8, "width": 40, "height": 20, "decks": 3, "layout": "compartments", "coating": "both", "gap": 1, "door": "side"},
        {"bays": 14, "width": 60, "height": 40, "decks": 4, "layout": "open_holds", "coating": "both", "gap": 1, "door": "side"},
        {"bays": 12, "width": 50, "height": 30, "decks": 3, "layout": "compartments", "coating": "outside", "gap": 1, "door": "end"},
    ]
    parts = []
    for k, d in enumerate(designs):
        sc = scene(pv)
        place_ark(pv, d, complete_state(d))
        for tag, pitch, az in (("34", 34, 0), ("57", 57, 0), ("west", 30, -35)):
            co = game_camera(sc, (0, 0, 3), pitch, 250, az)
            p = os.path.join(out_dir, f"_c_{k}_{tag}.png")
            pv.render(sc, p, (1000, 560))
            parts.append(p)
            bpy.data.objects.remove(co)
        # the same design before the roof, to see the decks and the holds
        states = build_states(d)
        before_roof = [s for lbl, s in states if lbl.startswith("coating")][-1]
        _KITS.clear()
        sc = scene(pv)
        place_ark(pv, d, before_roof)
        co = game_camera(sc, (0, 0, 3), 57, 250, 0)
        p = os.path.join(out_dir, f"_c_{k}_open.png")
        pv.render(sc, p, (1000, 560))
        parts.append(p)
        bpy.data.objects.remove(co)
    grid(parts, 4, os.path.join(out_dir, "c_designs.png"))


def sheet_d(pv, out_dir):
    """One end under construction: the frame up to its third step, the first deck laid, scaffolding,
    a ramp up the scaffold and the gear, with the family at work."""
    sc = scene(pv, 400.0)
    d = COMMANDED
    states = build_states(d)
    shown = dict([s for s in states if s[0] == "frame 3/4"][0][1])
    shown = {b: v | {"deck1_1", "deck1_2"} for b, v in shown.items()}
    place_ark(pv, d, shown)
    west = -6 * A.BAY
    gear = [
        ("ark_scaffold_1", (west + 10.0, -A.YH - 2.2, 0), 0.0),
        ("ark_scaffold_2", (west + 20.0, -A.YH - 2.2, 0), 0.0),
        ("ark_scaffold_3", (west + 30.0, -A.YH - 2.2, 0), 0.0),
        ("ark_climb_pole", (west + 6.0, -A.YH - 1.6, 0), 0.0),
        ("ark_beam_stack", (west + 14.0, -A.YH - 12.0, 0), 0.0),
        ("ark_plank_stack", (west + 26.0, -A.YH - 12.5, 0), 0.0),
        ("ark_tar_pot", (west - 6.0, -A.YH - 9.0, 0), 0.0),
        ("ark_chips", (west + 3.0, -A.YH - 10.0, 0), 0.0),
        ("ark_hewing", (west + 4.0, -A.YH - 15.0, 0), 0.0),
    ]
    for name, at, rot in gear:
        o = pv.import_model(name)
        if o:
            o.location = at
            o.rotation_euler = (0, 0, rot)
    figs = [
        ("figure_noah", "hew", (west + 3.2, -A.YH - 14.2), 0.0),
        ("figure_shem", "carry", (west + 18.0, -A.YH - 6.0), 0.4),
        ("figure_ham", "stand", (west + 11.0, -A.YH - 3.2), 2.8),
        ("figure_japheth", "walk", (west + 24.0, -A.YH - 8.0), -1.3),
        ("figure_noah_wife", "stoop", (west + 1.5, -A.YH - 9.5), 0.6),
    ]
    for n, move, at, turn in figs:
        try:
            pv.figure_objects(n, move, 0.4, at=at, turn=turn)
        except Exception as exc:  # a move missing from this branch's files: stand instead
            print("figure", n, move, exc)
            pv.figure_objects(n, "stand", 0.0, at=at, turn=turn)
    parts = []
    for tag, target, pitch, dist, az in (
        ("34", (west + 14, -A.YH - 4, 3), 34, 62, 0),
        ("34_wide", (west + 20, -A.YH + 2, 4), 34, 110, 0),
        ("57", (west + 14, -A.YH - 4, 3), 57, 70, 0),
        ("side", (west + 14, -A.YH, 4), 6, 70, 12),
    ):
        co = game_camera(sc, target, pitch, dist, az)
        p = os.path.join(out_dir, f"_d_{tag}.png")
        pv.render(sc, p, (1600, 1000))
        parts.append(p)
        bpy.data.objects.remove(co)
    grid(parts, 2, os.path.join(out_dir, "d_close.png"))


def silhouette_scene(pv):
    _KITS.clear()
    sc = pv.reset()
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "FLAT"
    sh.color_type = "SINGLE"
    sh.single_color = (0.0, 0.0, 0.0)
    sh.background_type = "WORLD"
    sc.world.color = (1.0, 1.0, 1.0)
    sc.display.render_aa = "8"
    # the ground: a vast level plain in grey, as a separate object coloured by object colour
    bpy.ops.mesh.primitive_plane_add(size=20000, location=(0, 0, -0.01))
    g = bpy.context.active_object
    g.color = (0.62, 0.62, 0.62, 1.0)
    sh.color_type = "OBJECT"
    return sc


def sheet_e(pv, out_dir):
    sc = silhouette_scene(pv)
    d = COMMANDED
    parts = []
    for k, (label, shown) in enumerate(build_states(d)):
        objs = place_ark(pv, d, shown)
        for o in objs:
            o.color = (0.0, 0.0, 0.0, 1.0)
        co = game_camera(sc, (-38, 0, 1.6), 0.0, 170, 0, fov=11)
        co.location.z = 1.6
        p = os.path.join(out_dir, f"_e_{k:02d}.png")
        pv.render(sc, p, (1100, 420))
        parts.append(p)
        bpy.data.objects.remove(co)
        clear_instances(objs)
    # and from the end, and three-quarter, for the complete ark and the open frame
    for si, state_label in enumerate(("frame 2/4", "frame 4/4", "deck_3 2/2", "window 1/3", "door 1/1")):
        shown = [s for lbl, s in build_states(d) if lbl == state_label][0]
        objs = place_ark(pv, d, shown)
        for o in objs:
            o.color = (0.0, 0.0, 0.0, 1.0)
        for az in (90, 35):
            co = game_camera(sc, (0, 0, 1.6), 0.0, 260 if az == 90 else 220, az, fov=11 if az == 90 else 30)
            co.location.z = 1.6
            p = os.path.join(out_dir, f"_e_x{si}_{az}.png")
            pv.render(sc, p, (1100, 420))
            parts.append(p)
            bpy.data.objects.remove(co)
        clear_instances(objs)
    grid(parts, 3, os.path.join(out_dir, "e_silhouette.png"))


def sheet_f(pv, out_dir):
    """Full and low detail at the middle zoom (57 degrees, a hex about 60 px), and the far stand-ins."""
    parts = []
    d = COMMANDED
    for lod in (False, True):
        sc = scene(pv)
        place_ark(pv, d, complete_state(d), lod=lod)
        co = game_camera(sc, (0, 0, 3), 57, 330, 0)
        p = os.path.join(out_dir, f"_f_{int(lod)}.png")
        pv.render(sc, p, (1200, 700))
        parts.append(p)
        bpy.data.objects.remove(co)
        # an open state too
        _KITS.clear()
        sc = scene(pv)
        shown = [s for lbl, s in build_states(d) if lbl == "compartments 3/3"][0]
        place_ark(pv, d, shown, lod=lod)
        co = game_camera(sc, (0, 0, 3), 57, 330, 0)
        p = os.path.join(out_dir, f"_f_{int(lod)}_open.png")
        pv.render(sc, p, (1200, 700))
        parts.append(p)
        bpy.data.objects.remove(co)
    sc = scene(pv)
    far = load_kit(pv, "ark_far")
    for k, names in enumerate((("far_shell", "far_floor"), ("far_shell", "far_coat"), ("far_shell", "far_coat", "far_roof", "far_roof_tar"))):
        for n in names:
            o = bpy.data.objects.new(n, far[n].data)
            sc.collection.objects.link(o)
            o.location = (0, (k - 1) * 40.0, far[n].location.z)
    co = game_camera(sc, (0, 0, 3), 75, 420, 0)
    p = os.path.join(out_dir, "_f_far.png")
    pv.render(sc, p, (1200, 700))
    parts.append(p)
    bpy.data.objects.remove(co)
    grid(parts, 2, os.path.join(out_dir, "f_lod.png"))


def sheet_g(pv, out_dir):
    """The half-laid steps (a deck, the stalls, the roof, the staging) enlarged: straight from above, at
    the game's closest tilt (26 degrees) and its middle tilt (45), and at 26 degrees from the four
    sides; the west end of the commanded ark."""
    d = COMMANDED
    states = dict(build_states(d))
    west = -6 * A.BAY
    for label, tag in (("deck_2 1/2", "deck2_half"), ("deck_3 1/2", "deck3_half"), ("deck_3 2/2", "deck3_done"), ("compartments 3/3", "rooms"), ("window 2/3", "roof_half"), ("frame 3/4", "frame")):
        sc = scene(pv, 600.0)
        shown = states[label]
        place_ark(pv, d, shown)
        if tag == "frame":
            for k, name in enumerate(("ark_scaffold_1", "ark_scaffold_2", "ark_scaffold_3")):
                o = pv.import_model(name)
                if o:
                    o.location = (west + 10.0 + 10.0 * k, -A.YH - 2.2, 0)
        parts = []
        target = (west + 17, 0, 6)
        for vt, pitch, dist, az, ortho in (("top", 90, 120, 0, 36), ("26", 26, 55, 0, None), ("45", 45, 110, 0, None), ("26_e", 26, 55, 90, None), ("26_n", 26, 55, 180, None), ("26_w", 26, 55, 270, None)):
            co = game_camera(sc, target, pitch, dist, az, ortho=ortho)
            p = os.path.join(out_dir, f"_g_{tag}_{vt}.png")
            pv.render(sc, p, (1400, 900))
            parts.append(p)
            bpy.data.objects.remove(co)
        grid(parts, 2, os.path.join(out_dir, f"g_{tag}.png"))
        print("sheet g", tag)


def sheet_j(pv, out_dir):
    """The open holds, close: the commanded design with layout `open_holds`, built to the end of its
    compartments, at the west end; from the south and from the west at 26 degrees, and at 80."""
    d = dict(COMMANDED, layout="open_holds")
    shown = dict(build_states(d))["compartments 1/1"]
    west = -6 * A.BAY
    sc = scene(pv, 600.0)
    place_ark(pv, d, shown)
    target = (west + 1.5 * A.BAY, 0, A.deck_level(3, 3) + 0.5)  # the top storey, open to the sky
    for vt, pitch, dist, az in (("yaw0", 26, 32, 0), ("yaw90", 26, 32, 90), ("steep", 80, 40, 0)):
        co = game_camera(sc, target, pitch, dist, az)
        pv.render(sc, os.path.join(out_dir, f"j_holds_{vt}.png"), (1440, 900))
        bpy.data.objects.remove(co)
    print("sheet j")


def sheet_k(pv, out_dir):
    """The entrance's leaf with its coat, see the module's docstring."""
    d = COMMANDED
    b = door_bay_of(d)
    xb = (b - (d["bays"] - 1) / 2) * A.BAY
    target = (xb + 3.0, -A.YH - 1.0, 2.4)
    parts = []
    sc = scene(pv, 500.0)
    objs = place_ark(pv, d, complete_state(d))
    for az in (0, 45, 315):
        co = game_camera(sc, target, 26, 16, az)
        p = os.path.join(out_dir, f"_k_full_{az}.png")
        pv.render(sc, p, (800, 560))
        parts.append(p)
        bpy.data.objects.remove(co)
    clear_instances(objs)
    place_ark(pv, d, {b: {"door_side", "tar_out_1", "tar_in_1"}})
    for az in (0, 45, 315, 135, 180, 225):
        co = game_camera(sc, target, 26, 16, az)
        p = os.path.join(out_dir, f"_k_leaf_{az}.png")
        pv.render(sc, p, (800, 560))
        parts.append(p)
        bpy.data.objects.remove(co)
    grid(parts, 3, os.path.join(out_dir, "k_leaf.png"))
    print("sheet k")


def far_pieces(design):
    """The far stand-ins of a finished design, by the contract: (node, z, scale z)."""
    H = design["height"] * CUBIT
    g = (design.get("gap") or 0) * CUBIT
    s = (H - g) / A.HW
    out = [("far_shell", 0.0, s)]
    if design["coating"] in ("outside", "both"):
        out.append(("far_coat", 0.0, s))
    if g > 0:
        out += [("far_gap", H - g, g / CUBIT), ("far_roof", H, 1.0)]
        if design["coating"] in ("outside", "both"):
            out.append(("far_roof_tar", H, 1.0))
    else:
        n = design["decks"]
        top = s * A.Z1 + (n - 1) * s * (A.HW - A.Z1) / n
        out.append(("far_floor", top, 1.0))
    return out


def sheet_h(pv, out_dir):
    """The far stand-ins for four designs beside the low-detail ark of the same designs, finished, at
    the far zoom's size on screen (a hex about 30 px), enlarged 3x."""
    designs = [
        ("commanded", COMMANDED),
        ("one deck, no gap set", {"bays": 12, "width": 50, "height": 30, "decks": 1, "layout": "compartments", "coating": "both", "gap": None, "door": None}),
        ("four decks, gap 3", {"bays": 12, "width": 50, "height": 30, "decks": 4, "layout": "compartments", "coating": "both", "gap": 3, "door": "side"}),
        ("smallest", {"bays": 8, "width": 40, "height": 20, "decks": 3, "layout": "compartments", "coating": "both", "gap": 1, "door": "side"}),
    ]
    parts = []
    for k, (_label, d) in enumerate(designs):
        sc = scene(pv, 900.0)
        place_ark(pv, d, complete_state(d), lod=True, y0=-30.0)
        far = load_kit(pv, "ark_far")
        wy = d["width"] * CUBIT / W0
        for node, z, sz in far_pieces(d):
            o = bpy.data.objects.new(node, far[node].data)
            sc.collection.objects.link(o)
            o.matrix_world = Matrix.Translation((0, 30.0, z)) @ Matrix.Diagonal((d["bays"] / 12, wy, sz, 1))
        for tag, pitch, az in (("70", 70, 0), ("side", 12, 0)):
            co = game_camera(sc, (0, 0, 4), pitch, 520, az)
            p = os.path.join(out_dir, f"_h_{k}_{tag}.png")
            sc.eevee.taa_render_samples = 16
            pv.render(sc, p, (400, 300))
            pv.enlarge(p, 3)
            parts.append(p)
            bpy.data.objects.remove(co)
    grid(parts, 2, os.path.join(out_dir, "h_far.png"))


def sheet_i(pv, out_dir):
    """The entrance built with the walls (decision 91): the entrance's bay for an entrance in the side
    and at the end, at the end of every frame step and of the door step, from the game's closest tilt,
    its middle tilt and straight above; then the whole ark with its walls half planked, side and end."""
    for at in ("side", "end"):
        d = dict(COMMANDED, door=at)
        states = [(lbl, st) for lbl, st in build_states(d) if lbl.startswith("frame") or lbl.startswith("door")]
        b = door_bay_of(d)
        n = d["bays"]
        xb = (b - (n - 1) / 2) * A.BAY
        if at == "side":
            target, az = (xb, -A.YH, 2.5), 0
        else:
            target, az = (xb - A.BAY / 2, 0.0, 2.5), -60
        parts = []
        for label, shown in states:
            sc = scene(pv, 500.0)
            place_ark(pv, d, shown)
            for tag, pitch, dist, ortho in (("34", 34, 34, None), ("50", 50, 80, None), ("top", 90, 60, 26)):
                co = game_camera(sc, target, pitch, dist, az if tag != "top" else 0, ortho=ortho)
                p = os.path.join(out_dir, f"_i_{at}_{len(parts):02d}.png")
                pv.render(sc, p, (900, 620))
                parts.append(p)
                bpy.data.objects.remove(co)
            print("sheet i", at, label)
        grid(parts, 3, os.path.join(out_dir, f"i_entrance_{at}.png"))
    parts = []
    for at in ("side", "end"):
        d = dict(COMMANDED, door=at)
        shown = dict(build_states(d))["frame 3/4"]
        sc = scene(pv, 900.0)
        place_ark(pv, d, shown)
        for pitch, az in ((34, 0), (50, -30)):
            co = game_camera(sc, (-10, 0, 3), pitch, 190, az)
            p = os.path.join(out_dir, f"_i_whole_{at}_{pitch}.png")
            pv.render(sc, p, (1400, 760))
            parts.append(p)
            bpy.data.objects.remove(co)
    grid(parts, 2, os.path.join(out_dir, "i_whole_half_planked.png"))


def run(pv, which=None):
    out_dir = os.path.join(pv.OUT, OUT_DIR)
    os.makedirs(out_dir, exist_ok=True)
    which = which or ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"]
    if "a" in which:
        sheet_a(pv, out_dir)
    if "b" in which:
        sheet_b(pv, out_dir, 34, "b_build.png")
        sheet_b(pv, out_dir, 57, "b_build_57.png")
    if "c" in which:
        sheet_c(pv, out_dir)
    if "d" in which:
        sheet_d(pv, out_dir)
    if "e" in which:
        sheet_e(pv, out_dir)
    if "f" in which:
        sheet_f(pv, out_dir)
    if "g" in which:
        sheet_g(pv, out_dir)
    if "h" in which:
        sheet_h(pv, out_dir)
    if "i" in which:
        sheet_i(pv, out_dir)
    if "j" in which:
        sheet_j(pv, out_dir)
    if "k" in which:
        sheet_k(pv, out_dir)
    print("ark sheets in", out_dir)
