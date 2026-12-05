"""Builds the family's files into assets/models/ (called by build.py).

  figure_<name>.glb        one per member of the household: a skinned mesh (at most 1,600 triangles)
                           and the shared skeleton, in the rest pose (the relaxed stance, arms down);
                           no animation inside
  figure_<name>_lod1.glb   the same at most 300 triangles, same skeleton, for distance
  figure_moves.glb         the skeleton's nodes and the seven moves as animations; no mesh
  figure_props.glb         the props the moves use (axe, adze, sack), one node each, modelled in the
                           frame of the joint they hang on

How the renderer uses them (also in tools/blender/README.md): load each figure file and the moves
file once; for a figure, clone its scene with SkeletonUtils.clone, create an AnimationMixer on the
clone and play a clip of the moves file on it (tracks bind to the joints by name; only `root` is
translated). For `fell` and `hew` add a clone of `prop_axe` or `prop_adze` as a child of the joint
`grip_r`; for `carry`, `prop_sack` under `load` (the table is in the moves file's `extras.props`).
A walking figure is moved over the ground at `extras.walkSpeed` metres per second.
"""

import math
import os

import bpy
from mathutils import Matrix, Vector

import figures_base
import figures_moves
import models_figures as F
import models_props
import tevah_lib as T
from palette import linear

FIGURE_TRIS = 1600
LOD_TRIS = 300
FIGURE_BYTES = int(2.5 * 1024 * 1024)

SRC = figures_base.SOURCE
CONVERSION = (
    "tools/blender/models_figures.py: base body re-posed to a relaxed stance with the arms down, scaled to the "
    "figure's height and build; the parts a garment covers deleted; hands and feet simplified, the head smoothed "
    "once; the rig reduced to 25 joints with identity rest rotations; garments, sash, head covering, hair, beard "
    "and sandals built by our own script and weighted to that skeleton; ambient occlusion baked into the colours"
)


def entry(name, title, own=False):
    path = f"assets/models/{name}.glb"
    if own:
        return {"path": path, "kind": "model", "title": title, "source": "tools/blender/figures_moves.py", "author": "Project Tevah (own Blender script)", "licence": "own"}
    return {
        "path": path,
        "kind": "model",
        "title": title,
        "source": SRC["source"],
        "author": SRC["author"] + "; clothing, hair and conversion: Project Tevah",
        "licence": SRC["licence"],
        "licencePage": SRC["licencePage"],
        "conversion": CONVERSION + (", then reduced by edge collapse to at most 300 triangles" if name.endswith("_lod1") else ""),
    }


def export_static(objs, path):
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


def props():
    """Axe and adze as held in the right hand at rest (handle forward through the fist, the blade
    down), the sack lying front to back on the right shoulder."""
    out = []
    rx = Matrix.Rotation(math.radians(90), 4, "X")
    for name, b, grip in (("prop_axe", models_props.axe(0.72), 0.2), ("prop_adze", models_props.adze(0.46), 0.1)):
        nb = T.Builder()
        nb.merge(b, Matrix.Translation(Vector((0.0, grip, 0.0))) @ rx)
        out.append((name, nb))
    sack = T.Builder()
    rng = T.rng_for("prop_sack")
    base = linear("cloth_earth")
    sack.blob((-0.02, 0.0, -0.01), (0.11, 0.21, 0.085), "cloth", lambda w, d, r: T.col_mix(T.col_scale(base, 0.75), base, 0.5 + 0.5 * T.n3(w * 8.0, 1.0, 2.0)), subdiv=2, amp=0.12, freq=1.8, seed=rng.random() * 5,
              cuts=(((0, 0, -1), 0.55),))
    # it sags over the shoulder: the ends hang lower than the middle
    for i, v in enumerate(sack.verts):
        v.z -= 0.9 * (v.y ** 2)
    out.append(("prop_sack", sack))
    return out


def check_file(path, name):
    """What the exported file must hold: exactly our joints (no helper joint for unweighted vertices),
    every joint at rest without rotation, and the rest pose with the arms down (the wrists well below
    the shoulders and close to the body: no T, no A)."""
    import glb_io

    out = []
    doc, _blob = glb_io.read(path)
    skin = doc["skins"][0]
    names = [doc["nodes"][j]["name"] for j in skin["joints"]]
    if sorted(names) != sorted(F.BONE_NAMES):
        out.append(f"{name}: joints {sorted(set(names) ^ set(F.BONE_NAMES))} differ from the skeleton")
    for j in skin["joints"]:
        r = doc["nodes"][j].get("rotation", [0, 0, 0, 1])
        if abs(r[3]) < 0.99999:
            out.append(f"{name}: joint {doc['nodes'][j]['name']} rests rotated")
    world = glb_io.world_matrices(doc)
    by = {doc["nodes"][j]["name"]: world[j][:3, 3] for j in skin["joints"]}
    for side in ("_l", "_r"):
        sh, wr = by["upper_arm" + side], by["hand" + side]
        if not (sh[1] - wr[1] > 0.4 and abs(wr[0]) - abs(sh[0]) < 0.1):
            out.append(f"{name}: rest pose arm{side} is not down (shoulder {sh.round(2)}, wrist {wr.round(2)})")
    return out


def build(out_dir, only=None):
    """Returns (manifest entries, report rows, problems)."""
    entries, report, problems = [], [], []
    names = [n for n in F.ORDER if not only or f"figure_{n}" in only or "figures" in only]
    total = 0
    for n in names:
        T.reset_scene()
        p, body, cfg = F.build_parts(n)
        rig = F.make_armature(body["joints"])
        obj = F.to_skinned_object(p, f"figure_{n}", rig)
        T.bake_ao(obj, max_dist=0.3, strength=0.45)
        lod = F.lod_object(obj, rig, LOD_TRIS - 6)
        for o, suffix, limit in ((obj, "", FIGURE_TRIS), (lod, "_lod1", LOD_TRIS)):
            name = f"figure_{n}{suffix}"
            path = os.path.join(out_dir, name + ".glb")
            F.export_skinned([o], rig, path)
            problems.extend(check_file(path, name))
            tris = F.triangles(o)
            size = os.path.getsize(path)
            total += size
            if tris > limit:
                problems.append(f"{name}: {tris} triangles, above {limit}")
            top = max(v.co.z for v in o.data.vertices)
            report.append({"name": name, "category": "figure_lod" if suffix else "figure", "triangles": tris, "bytes": size, "height": round(top, 3)})
            print(f"built {name:24s} figure   {tris:6d} tris {size / 1024:7.1f} KiB  height {top:.2f} m")
            title = f"{F.TITLES[n]}: a member of Noah's household, skinned, in the relaxed stance" + (" (low detail for distance)" if suffix else "")
            entries.append(entry(name, title))
    if not only or "figures" in only or "figure_moves" in only:
        path = os.path.join(out_dir, "figure_moves.glb")
        extras = figures_moves.write_moves(path)
        size = os.path.getsize(path)
        total += size
        report.append({"name": "figure_moves", "category": "figure_moves", "triangles": 0, "bytes": size, "extras": extras})
        print(f"built figure_moves  {size / 1024:7.1f} KiB  {extras}")
        entries.append(entry("figure_moves", "The family's moves: the shared skeleton (joint positions from the base body of the figures) with seven looping animations: stand, walk, carry, fell, hew, stoop, sit", own=True))
        T.reset_scene()
        objs = []
        for name, b in props():
            objs.append(b.to_object(name, 50.0))
            T.bake_ao(objs[-1], max_dist=0.15, strength=0.4, ground=False)
        path = os.path.join(out_dir, "figure_props.glb")
        export_static(objs, path)
        size = os.path.getsize(path)
        total += size
        report.append({"name": "figure_props", "category": "figure_props", "triangles": sum(F.triangles(o) for o in objs), "bytes": size})
        print(f"built figure_props  {size / 1024:7.1f} KiB")
        e = entry("figure_props", "Props the family's moves hold: an axe and an adze (metal heads on wooden handles) for the right hand, a sack for the right shoulder", own=True)
        e["source"] = "tools/blender/figures_build.py"
        entries.append(e)
    if not only and total > FIGURE_BYTES:
        problems.append(f"figure files together {total} bytes, above {FIGURE_BYTES}")
    return entries, report, problems
