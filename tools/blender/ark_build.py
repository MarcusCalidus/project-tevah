"""Writes the ark kit into assets/models/ (called by build.py) and paints its timber texture.

Files
  ark_bay_mid.glb        a middle bay (25 cubits of the length), every build step as its own node
  ark_bay_end.glb        an end bay: the same nodes, closed by the end wall at -X
  ark_bay_mid_lod1.glb   the same nodes in low detail (middle zoom and beyond), same names and origins
  ark_bay_end_lod1.glb
  ark_far.glb            far stand-ins for the whole commanded ark, one node per state
  assets/textures/wood_adzed/*   the timber texture (ark_textures.py)
The gear of the building ground (scaffolding, stacks, tar pots, chips, hewing trestles) is in
models_ark_gear.py and goes through build.py like every other single model.

How the renderer puts a design together (Blender's +Z is three.js's +Y; Blender's -Y, the side the
camera looks at, is three.js's +Z; all numbers in metres, `C` = 0.445):

  N  = hull_length / 25 bays (8, 10, 12 or 14). Bay b (0 = west) is centred at x = (b - (N-1)/2) * 11.125.
       Bay 0 is ark_bay_end as it is; bay N-1 is ark_bay_end mirrored (scale x = -1); the rest are
       ark_bay_mid. Bays 1 .. N/2 (rounded down: the entrance's bay, D) stand as they are, the middle
       bays east of D mirrored. So two bays of a kind always meet the same way round, and the plank
       joints of the walls are staggered across every border; the one border where a bay as it is
       meets a mirrored one (D's east side, the seam) is planned for in D's own walls (below).
  W' = hull_width * C, H' = hull_height * C, g' = window_gap * C, n = deck_count.
  HW = 12.905 (top of the walls as built), Z1 = 0.88 (top of the lowest deck), STOREY = 4.0083.
  s  = (H' - g') / HW  (the walls' height scale), r = s * (HW - Z1) / (n * STOREY).

  node                          shown when                           transform (within its bay)
  frame_1 .. frame_4            stage frame, step by step             scale (1, W'/W, s)
                                (frame_1: the blocks under the hull's edge, the sleepers and the
                                bottom; frame_2..4: the walls, and in the end bay the corner timbers,
                                each step to the top of its own courses)
  deck1_1, deck1_2              stage deck_1, bay by bay (below)      scale (1, W'/W, s)
  deck{k}_1, deck{k}_2, k=2..4  stage deck_k (only k <= n), the same  position z = s*Z1 + (k-1)*s*(HW-Z1)/n,
                                                                      scale (1, W'/W, r)
  rooms_a_1 .. rooms_a_3        stage compartments, layout            one storey: a copy per deck j = 1..n at
                                `compartments`                        z = s*Z1 + (j-1)*s*(HW-Z1)/n, scale (1, W'/W, r)
  rooms_b_1                     the same, layout `open_holds`         as rooms_a
  tar_out_1 .. tar_out_3        stage coating, if outside is coated   scale (1, W'/W, s)
  tar_in_1, tar_in_2            stage coating, if inside is coated    scale (1, W'/W, s)
                                (both coated: out_1, out_2, out_3, in_1, in_2 in this order)
  roof_1                        stage window, first step              position z = H' - g', scale (1, W'/W, g'/C)
  roof_2, roof_3                stage window, west half then east     position z = H', scale (1, W'/W, 1)
                                (the covering's lip reaches 0.12 m out over the gap on every side)
  roof_tar                      with roof_3 done, if outside coated   position z = H', scale (1, W'/W, 1)
  door_side (ark_bay_mid)       stage door, door_position = side      scale (1, W'/W, s), in the middle bay
                                (the heavy frame and its lining, the open leaf, the ramp of earth
                                with planks along its slope between two edge timbers)
  door_end (ark_bay_end)        stage door, door_position = end       scale (1, W'/W, s), in the west end bay
  door_top (ark_bay_mid)        stage door, door_position = top, once position z = H', scale (1, W'/W, 1)
                                roof_2_door stands in its bay

  The entrance is built with the walls (decision 91: it is set before the frame starts, and its stage
  follows the frame). In the entrance's bay a `_door` variant takes the place of these nodes, with the
  same transform, from the first frame step on:
    door_position = side  (the middle bay, from ark_bay_mid):  frame_2..4, tar_out_1..3, tar_in_1..2
    door_position = end   (the west end bay, ark_bay_end):     frame_2..4, tar_out_1..3, tar_in_1..2
    door_position = top   (the middle bay, from ark_bay_mid):  roof_2, roof_3, roof_tar
  and bay D, at the seam, has walls of its own: with an entrance in the side its `_door` variants
  (above); otherwise a `_seam` variant takes the place of frame_2..4 and tar_out_1..3 (ark_bay_mid
  and its low-detail file), the same walls with their joints set for the seam.
  A wall variant leaves the opening (4 m wide, from the top of the lowest course to the foot of course
  8): two door posts at its sides in place of the uprights that would stand in it, a head beam over
  it with its ends on the door posts (in frame_3), every course over it stopping at the door posts.
  A roof variant leaves the hatch (4 m along the ridge, two courses down each slope): two rafters at
  its sides in place of those that would cross it, a header under each long edge between them, the
  covering and the ridge board stopping at it. While no entrance is set, the walls are not drawn at
  all (no place is guessed). The low-detail files have the same variants; the far stand-ins leave the
  opening out: far_shell and far_coat are whole, and the entrance's own node (door_side or
  door_end, a low-detail bay node in the far view) stands over its place.

  Width is the only stretch across a bay; nothing in a bay is round, so W'/W (0.8 or 1.2) does not show.
  The positions in the files are the commanded design's (decks for n = 3, deck 4 for n = 4).
  Progress within a stage: a stage of S steps over N bays has S * N units. The frame, rooms and
  coating go step by step (every bay gets step 1, then every bay step 2, ...). The decks go bay by
  bay from the west (step 26d): both units of a bay before the next, unit 2b showing bay b's
  deck{k}_1 and unit 2b + 1 its deck{k}_2, so that behind the front every bay is whole and ahead of
  it every bay is bare. deck{k}_2 is two pieces of floor, a strip 0.93 m wide at the node's west end
  (its planks run on from the bay before) and the rest east of beam U[3] on its own two beams; no
  triangle crosses the node's middle, and the renderer cuts it there into two halves, so that a bay
  at the front shows the floor from the laid bays on (src/art/ark.ts `HALF_LO`, `HALF_HI`). The
  window stage shows roof_1 in every bay, then roof_2 and roof_3 bay by bay from the west, so the
  roof grows from one end. A stage's last step shows everything of that stage.

  ark_far.glb: the whole commanded ark (12 bays, 133.5 m), centred on the ground. Every far node
  is scaled x by N/12 and y by W'/W; a far node stands in for a bay node only once that node stands in
  every bay (until then the low-detail bay nodes show):
    far_shell     open box of fresh planking with its bottom,  for frame_1..4        scale z s
                  the blocks under it and the corner timbers
    far_floor     the top deck seen from above; origin its top for deck{n}_1/_2       position z = the top
                  (shown while the hull is open)                                     deck's height, scale z 1
    far_coat      the tarred outside of the walls             for tar_out_1..3       scale z s
    far_gap       the light gap: a dark band one cubit high   for roof_1             position z = H' - g',
                  on every side; origin the walls' top                               scale z g'/C
    far_roof      the roof, wood, with its lip; origin the     for roof_2 and roof_3  position z = H', scale z 1
                  roof's edge
    far_roof_tar  the roof's coat; origin the roof's edge     for roof_tar           position z = H', scale z 1
  No design value is built into the far file's places: no gap while none is set (and no roof), the
  floor at the design's top deck. The entrances, the inside coat, the decks below the top and the rooms
  have no far stand-in: they stay low-detail bay nodes (an entrance is a node of one bay).

Budgets (checked here; the run fails when one is broken): the commanded ark complete at full detail,
without gear, at most 70,000 triangles; in low detail at most 7,000; every ark file together under
4 MB. tools/out/models/ark-report.json has the counts per node.
"""

import json
import math
import os

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import ark_textures
import models_ark as A
import models_ark_lod as L
import tevah_lib as T

MAX_ARK_TRIS = 70000
MAX_ARK_LOD_TRIS = 7000
MAX_ARK_BYTES = 4 * 1024 * 1024

SOURCE = "tools/blender/models_ark.py"


def variant_of(n):
    """The variant suffix of a node (`_door`, `_seam`) or ""."""
    return next((v for v in (A.DOOR, A.SEAM) if n.endswith(v)), "")


def base_of(n):
    v = variant_of(n)
    return n[: -len(v)] if v else n


def compatible(n, name):
    """Whether node n is in place when node `name` is built (for the shade baked into `name`). A variant
    node (`_door`, `_seam`) stands in its base node's place: with the other nodes of its variant, never
    beside its base."""
    vn, vname = variant_of(n), variant_of(name)
    if vn and vn != vname:
        return False
    if vname and not vn and (n + vname) in VARIANTS:
        return False
    if n.startswith("deck4") and not name.startswith("deck4"):
        return False
    if name.startswith("deck4") and (n.startswith("deck2") or n.startswith("deck3")):
        return False
    if n == "rooms_b_1" and name != "rooms_b_1":
        return False
    if name == "rooms_b_1" and n.startswith("rooms_a"):
        return False
    if n.startswith("door") and n != name:
        return False
    return True


VARIANTS = set()
# The steps that carry the corner timbers up, each with the last step of its series (corner_timbers,
# corner_coat; lod_corners in low detail).
CORNER_SERIES = {"frame_2": "frame_4", "frame_3": "frame_4", "tar_out_1": "tar_out_3", "tar_out_2": "tar_out_3"}


def world_faces(kit, name):
    """The node's faces as lists of world (bay) points."""
    b = kit.nodes[name]
    off = kit.origins[name] if name in A.LOCAL_FRAME else Vector((0, 0, 0))
    return [[b.verts[i] + off for i in f[0]] for f in b.faces]


def bake(kit, max_dist=1.2, strength=0.6, rays=20):
    """Ambient occlusion per face corner for every node, against the nodes in place when it is built
    and the ground. Written into the faces' corner colours."""
    dirs = T._hemisphere(rays)
    order = node_order(kit)
    VARIANTS.clear()
    VARIANTS.update(n for n in order if variant_of(n))
    rank = {n: order.index(base_of(n)) + (0.5 if variant_of(n) else 0.0) for n in order}
    cache = {}

    def tree_for(name):
        ctx = tuple(n for n in order if rank[n] <= rank[name] and compatible(n, name))
        verts, polys = [], []
        for n in ctx:
            if n not in cache:
                cache[n] = world_faces(kit, n)
            for f in cache[n]:
                base = len(verts)
                verts.extend(f)
                polys.append(list(range(base, base + len(f))))
        return BVHTree.FromPolygons(verts, polys, all_triangles=False, epsilon=0.0)

    for name in order:
        tree = tree_for(name)
        # The corner timbers are one timber from foot to top, built up in the steps of a series: their
        # pieces are shaded against what stands when the series is done, so that the top of one piece
        # and the foot of the next see the same (the piece above included) and meet in one shade.
        last = CORNER_SERIES.get(base_of(name))
        last = last + variant_of(name) if kit.end and last else None
        tree_last = tree_for(last) if last in kit.nodes else None
        b = kit.nodes[name]
        wf = cache[name]
        new_faces = []
        for (idx, mat, uvs, smooth, cols), pts in zip(b.faces, wf):
            nrm = T._newell(pts)
            basis = nrm.to_track_quat("Z", "Y").to_matrix()
            # an upright face of a corner timber (or of its coat): outside the end wall, by the side walls
            upright = kit.end and abs(nrm.z) < 0.1 and all(q.x < A.X_IN + A.TAR + 1e-4 and abs(q.y) > A.Y_IN - A.TAR - 1e-4 and q.z > A.Z_SLEEPER - 1e-4 for q in pts)
            out_cols = []
            for k, p in enumerate(pts):
                # pull the sample point a little into the face, off its edges
                centre = sum(pts, Vector()) / len(pts)
                pull = centre - p
                if upright:
                    # across the timber only, never up or down it: a join is sampled at the join
                    pull.z = 0.0
                # A side wall's corner on a bay border (planks, coat, plate) meets the next bay's (as it
                # is or mirrored, of another kind, or the entrance's): it is pulled up or down its face
                # by a fixed amount but not along it, and a ray that would leave the bay over the border is turned back
                # into it (the neighbour taken as the bay's mirror), so the shade under the lip above
                # stays and both sides of the border see alike.
                border = abs(abs(p.x) - A.BAY / 2) < 1e-4 and abs(p.y) > A.Y_POST - 0.06 and not (kit.end and p.x < 0)
                # A deck's floor is pulled as any face (step 26f): pulled only 1 cm off the wall, its corners
                # on a border came out dark, a line across the floor at every bay border. Its rays over the
                # border are turned back all the same, so the corner sees the neighbour's floor and wall.
                if border and not name.startswith("deck"):
                    # a fixed pull (1 cm) toward the face's middle, whatever its size (the opening splits faces)
                    pull = Vector((0.0, pull.y, pull.z))
                    pull = pull.normalized() * 0.25 if pull.length > 1e-6 else pull
                origin = p + pull * 0.04 + nrm * 0.01
                if border and abs(nrm.x) < 0.9:
                    # a hair inside the bay, off the border's plane, where the ends of courses and of the
                    # plate lie: a ray turned back into the bay never grazes them, on either side
                    origin.x -= math.copysign(1e-3, p.x)
                hit = 0.0
                for d in dirs:
                    w = basis @ d
                    # (the end face of a course at the border faces over it, where the neighbour, when
                    # it shows, lacks the step: its rays go on, and both bays' end faces see only the ground)
                    if border and abs(nrm.x) < 0.9 and w.x * p.x > 0:
                        w = Vector((-w.x, w.y, w.z))
                    loc, _n, _i, dist = (tree_last if upright and tree_last is not None else tree).ray_cast(origin, w, max_dist)
                    if loc is not None:
                        hit += 1 - 0.5 * (dist / max_dist)
                    elif w.z < -1e-4 and origin.z > -0.01:
                        t = -origin.z / w.z
                        if t < max_dist:
                            hit += 1 - 0.5 * (t / max_dist)
                f = 1.0 - strength * hit / len(dirs)
                c = cols[k] if cols is not None else b.cols[idx[k]]
                out_cols.append((c[0] * f, c[1] * f, c[2] * f))
            new_faces.append((idx, mat, uvs, smooth, out_cols))
        b.faces = new_faces


def node_order(kit):
    return [n for n in A.ORDER if n in kit.nodes] + [n for n in kit.nodes if n not in A.ORDER]


def to_objects(kit, suffix=""):
    objs = []
    for name in node_order(kit):
        b = kit.nodes[name]
        origin = kit.origins[name]
        if name not in A.LOCAL_FRAME:
            for v in b.verts:
                v -= origin
        obj = b.to_object(name + suffix, 30.0)
        obj.name = name
        obj.data.name = name
        obj.location = origin
        objs.append(obj)
    return objs


def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_image_format="NONE",
        export_cameras=False, export_lights=False, export_extras=False, export_animations=False,
        export_morph=False, export_skins=False, export_copyright="Project Tevah", export_loglevel=-1,
    )


def tris_of(kit):
    return {n: kit.nodes[n].triangles() for n in kit.nodes}


COMPLETE = ["frame_1", "frame_2", "frame_3", "frame_4", "deck1_1", "deck1_2", "deck2_1", "deck2_2", "deck3_1", "deck3_2",
            "tar_out_1", "tar_out_2", "tar_out_3", "tar_in_1", "tar_in_2", "roof_1", "roof_2", "roof_3", "roof_tar"]
ROOMS = ["rooms_a_1", "rooms_a_2", "rooms_a_3"]


def complete_tris(t_mid, t_end, bays=12, decks=3):
    per_mid = sum(t_mid[n] for n in COMPLETE) + decks * sum(t_mid[n] for n in ROOMS)
    per_end = sum(t_end[n] for n in COMPLETE) + decks * sum(t_end[n] for n in ROOMS)
    return 2 * per_end + (bays - 2) * per_mid + t_mid["door_side"]


ENTRIES = {
    "ark_bay_mid": "The ark: a middle bay (25 cubits of its length), every build step a node (frame, decks, compartments, coat of tar, light gap and roof, entrances)",
    "ark_bay_end": "The ark: an end bay closing the box with its end wall, every build step a node",
    "ark_bay_mid_lod1": "The ark: a middle bay in low detail, the same nodes",
    "ark_bay_end_lod1": "The ark: an end bay in low detail, the same nodes",
    "ark_far": "The ark: far stand-ins for the whole box, one node per state (shell, floor, coat, roof)",
}


def wanted(only):
    names = set(ENTRIES) | {"wood_adzed", "ark"}
    return not only or bool(names & set(only))


def build(root, out_dir, only):
    """Build the kit. Returns (manifest entries, report rows, problems)."""
    entries, report, problems = [], [], []
    if not wanted(only):
        return entries, report, problems
    entries.extend(ark_textures.build(root))
    counts = {}
    for kind in ("mid", "end"):
        for lod in (False, True):
            T.reset_scene()
            kit = L.bay(kind) if lod else A.bay(kind)
            name = f"ark_bay_{kind}" + ("_lod1" if lod else "")
            bake(kit, max_dist=1.2 if not lod else 1.5, rays=20 if not lod else 12)
            counts[name] = tris_of(kit)
            objs = to_objects(kit)
            path = os.path.join(out_dir, name + ".glb")
            export(objs, path)
            report.append({"name": name, "category": "ark", "triangles": sum(counts[name].values()), "bytes": os.path.getsize(path), "nodes": counts[name]})
            print(f"built {name:24s} ark       {sum(counts[name].values()):6d} tris {os.path.getsize(path) / 1024:7.1f} KiB  {len(objs)} nodes")
            entries.append({"path": f"assets/models/{name}.glb", "kind": "model", "title": ENTRIES[name], "source": SOURCE if not lod else "tools/blender/models_ark_lod.py",
                            "author": "Project Tevah (own Blender script)", "licence": "own"})
    T.reset_scene()
    far = L.far()
    bake(far, max_dist=2.0, rays=12)
    objs = to_objects(far)
    path = os.path.join(out_dir, "ark_far.glb")
    export(objs, path)
    counts["ark_far"] = tris_of(far)
    report.append({"name": "ark_far", "category": "ark", "triangles": sum(counts["ark_far"].values()), "bytes": os.path.getsize(path), "nodes": counts["ark_far"]})
    entries.append({"path": "assets/models/ark_far.glb", "kind": "model", "title": ENTRIES["ark_far"], "source": "tools/blender/models_ark_lod.py",
                    "author": "Project Tevah (own Blender script)", "licence": "own"})
    full = complete_tris(counts["ark_bay_mid"], counts["ark_bay_end"])
    low = complete_tris(counts["ark_bay_mid_lod1"], counts["ark_bay_end_lod1"])
    size = sum(os.path.getsize(os.path.join(out_dir, n + ".glb")) for n in ENTRIES)
    size += sum(os.path.getsize(os.path.join(root, e["path"])) for e in entries if e["kind"] == "texture")
    print(f"the commanded ark complete: {full} triangles in full detail, {low} in low detail; ark files {size / 1024 / 1024:.2f} MB")
    if full > MAX_ARK_TRIS:
        problems.append(f"ark complete: {full} triangles, above {MAX_ARK_TRIS}")
    if low > MAX_ARK_LOD_TRIS:
        problems.append(f"ark complete, low detail: {low} triangles, above {MAX_ARK_LOD_TRIS}")
    if size > MAX_ARK_BYTES:
        problems.append(f"ark files: {size} bytes, above {MAX_ARK_BYTES}")
    rep = os.path.join(root, "tools", "out", "models", "ark-report.json")
    os.makedirs(os.path.dirname(rep), exist_ok=True)
    with open(rep, "w", encoding="utf-8") as fh:
        json.dump({"complete_triangles": full, "complete_triangles_lod": low, "bytes": size, "files": report}, fh, indent=2)
    return entries, report, problems


__all__ = ["build", "bake", "to_objects", "export", "complete_tris"]
