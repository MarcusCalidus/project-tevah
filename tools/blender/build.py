"""Build every model and export it as binary glTF into assets/models/.

Run (from the repository root):
    blender --background --factory-startup --python-exit-code 1 --python tools/blender/build.py
    blender ... --python tools/blender/build.py -- --only conifer_pine_a,log_pile

`npm run assets:build` runs this and then `tools/assets/manifest.ts`, which writes the checksums.

Budget (enforced here, the run fails when it is broken):
  - no model above 20,000 triangles;
  - a tree between 300 and 1,500 triangles; its low-detail version (`<name>_lod1`) at most 150;
  - all of assets/ under 25 MB;
  - a family figure at most 2,200 triangles, its low-detail version at most 300, all figure files
    together under 2.5 MB (tools/blender/figures_build.py).

The run also writes each model's entry into assets/manifest.json (path, kind, description, source,
author, licence, date); the checksum is left to the manifest script.
"""

import datetime
import json
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ in the repository
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402

import tevah_lib as T  # noqa: E402
import models_trees  # noqa: E402
import models_conifers  # noqa: E402
import models_buildings  # noqa: E402
import models_props  # noqa: E402
import models_nature  # noqa: E402
import models_camp  # noqa: E402
import models_plants  # noqa: E402
import textures  # noqa: E402
import figures_build  # noqa: E402
import animals_build  # noqa: E402
import ark_build  # noqa: E402
import models_ark_gear  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "assets", "models")
MANIFEST = os.path.join(ROOT, "assets", "manifest.json")
REPORT = os.path.join(ROOT, "tools", "out", "models", "build-report.json")

MAX_TRIS = 20000
TREE_TRIS = (300, 1500)
LOD_TRIS = 150
# The size limits are the asset check's own (one file, read by both): everything under assets/ outside assets/audio/, and audio apart.
with open(os.path.join(ROOT, "tools", "asset-check", "limits.json"), encoding="utf-8") as _fh:
    _LIMITS = json.load(_fh)
MAX_ASSETS_BYTES = _LIMITS["assetBytes"]
MAX_AUDIO_BYTES = _LIMITS["audioBytes"]
# buildings (the lead's budget, 2026-12-05): the home group, a settlement house, their low-detail versions
BUILDING_TRIS = {"home": 6000, "home_lod": 900, "house": 1800, "house_lod": 300}

# (module, AO ray length in metres); a module may set AO_STRENGTH, {model name: strength} (default 0.7)
SOURCES = [
    (models_conifers, 2.5),
    (models_trees, 2.5),
    (models_buildings, 2.0),
    (models_props, 0.8),
    (models_nature, 1.5),
    (models_camp, 1.0),
    (models_plants, 1.0),
    (models_ark_gear, 1.0),
]


def all_models():
    for mod, ao in SOURCES:
        for name, desc, fn in mod.MODELS:
            yield mod, ao, name, desc, fn


def args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    only = None
    if "--only" in argv:
        only = set(argv[argv.index("--only") + 1].split(","))
    return only


def cards_wanted():
    """`--cards` paints the plant cards (textures.py) in a build of only some models as well."""
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    return "--cards" in argv


def assets_size():
    """The bytes under assets/ outside assets/audio/ (what MAX_ASSETS_BYTES limits); audio has its own limit."""
    total = 0
    audio = os.path.join(ROOT, "assets", "audio")
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "assets")):
        if dirpath == audio or dirpath.startswith(audio + os.sep):
            continue
        for f in files:
            total += os.path.getsize(os.path.join(dirpath, f))
    return total


def update_manifest(entries, full):
    """Merge our entries into the manifest. After a full build, entries of models that no script
    makes any more are dropped, and their stale .glb files removed from assets/models/."""
    data = {"files": []}
    if os.path.exists(MANIFEST):
        with open(MANIFEST, encoding="utf-8") as fh:
            data = json.load(fh)
    by_path = {e["path"]: e for e in data.get("files", [])}
    if full:
        built = {e["path"] for e in entries}
        for path in list(by_path):
            if path.startswith("assets/models/") and by_path[path]["source"].startswith("tools/blender/") and path not in built:
                del by_path[path]
        for name in sorted(os.listdir(OUT)):
            rel = f"assets/models/{name}"
            if name.endswith(".glb") and rel not in built:
                os.remove(os.path.join(OUT, name))
                print("removed stale", rel)
    today = datetime.date.today().isoformat()
    for e in entries:
        old = by_path.get(e["path"], {})
        merged = dict(e)
        merged["date"] = old.get("date", today)
        merged["sha256"] = old.get("sha256", "")
        by_path[e["path"]] = merged
    # other parts of the manifest (the build inputs) are kept as they are
    rest = {k: v for k, v in data.items() if k != "files"}
    data = {"files": [by_path[p] for p in sorted(by_path)], **rest}
    with open(MANIFEST, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def main():
    only = args()
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    problems, report, entries = [], [], []
    # textures our own scripts paint (needle cards for the conifers) come first: no model needs
    # them to build, but the preview does.
    if not only:
        T.reset_scene()
        entries.extend(textures.build_all(ROOT))
    elif cards_wanted():
        T.reset_scene()
        entries.extend(textures.build_plants(ROOT))
    for mod, ao, name, desc, fn in all_models():
        if only and name not in only:
            continue
        T.reset_scene()
        b = fn()
        # Nothing floats: a model whose lowest point is above the ground is set down onto it. (Parts
        # meant to go into the ground, such as tree feet, stakes and bedded rocks, reach below 0.)
        low = min(v.z for v in b.verts)
        if low > 0.0:
            for v in b.verts:
                v.z -= low
        tris = b.triangles()
        cat = mod.CATEGORY[name]
        if tris > MAX_TRIS:
            problems.append(f"{name}: {tris} triangles, above {MAX_TRIS}")
        if cat == "tree" and not (TREE_TRIS[0] <= tris <= TREE_TRIS[1]):
            problems.append(f"{name}: {tris} triangles, a tree must have {TREE_TRIS[0]} to {TREE_TRIS[1]}")
        if cat == "tree_lod" and tris > LOD_TRIS:
            problems.append(f"{name}: {tris} triangles, a low-detail tree may have at most {LOD_TRIS}")
        obj = b.to_object(name, getattr(mod, "SHARP_ANGLE", 48.0))
        target = getattr(mod, "DECIMATE", {}).get(name)
        if target:
            dm = obj.modifiers.new("lod", "DECIMATE")
            dm.decimate_type = "COLLAPSE"
            dm.ratio = min(1.0, target / max(1, tris))
            dg = bpy.context.evaluated_depsgraph_get()
            me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
            obj.modifiers.remove(dm)
            obj.data = me
            # edge collapse keeps the faces' smooth flag but drops the hard edges: mark them again,
            # or the low-detail house is shaded as one soft blob and its walls do not take the sun
            T.mark_sharp(me, getattr(mod, "SHARP_ANGLE", 48.0))
            tris = sum(len(pl.vertices) - 2 for pl in me.polygons)
        if cat in BUILDING_TRIS and tris > BUILDING_TRIS[cat]:
            problems.append(f"{name}: {tris} triangles, a {cat} may have at most {BUILDING_TRIS[cat]}")
        T.bake_ao(obj, max_dist=ao, strength=getattr(mod, "AO_STRENGTH", {}).get(name, 0.7))
        # a module may finish the mesh in its own way (models_plants.py: the cards' normals)
        post = getattr(mod, "POST", None)
        if post:
            post(obj)
        path = os.path.join(OUT, name + ".glb")
        T.export_glb(obj, path)
        size = os.path.getsize(path)
        lo = [min(v.co[i] for v in obj.data.vertices) for i in range(3)]
        hi = [max(v.co[i] for v in obj.data.vertices) for i in range(3)]
        report.append({"name": name, "category": cat, "triangles": tris, "bytes": size, "min": [round(x, 2) for x in lo], "max": [round(x, 2) for x in hi]})
        print(f"built {name:24s} {cat:9s} {tris:6d} tris {size / 1024:7.1f} KiB  size {hi[0]-lo[0]:.1f} x {hi[1]-lo[1]:.1f} x {hi[2]-lo[2]:.1f} m")
        entries.append({
            "path": f"assets/models/{name}.glb",
            "kind": "model",
            "title": desc,
            "source": f"tools/blender/{mod.__name__}.py",
            "author": "Project Tevah (own Blender script)",
            "licence": "own",
        })
    # the family: skinned figures, their moves and props (tools/blender/figures_build.py)
    if not only or any(n.startswith("figure") for n in only):
        f_entries, f_report, f_problems = figures_build.build(OUT, only)
        entries.extend(f_entries)
        report.extend(f_report)
        problems.extend(f_problems)
    # the herd animals: the pack's cattle, our sheep and goats on its skeleton, still models and
    # skinned files with their moves (tools/blender/animals_build.py)
    if not only or any(n.startswith(("herd", "cattle", "sheep", "goat")) or n == "animals" for n in only):
        h_entries, h_report, h_problems = animals_build.build(OUT, only)
        entries.extend(h_entries)
        report.extend(h_report)
        problems.extend(h_problems)
    # the ark: a kit of bays with a node per build step, its low detail and far stand-ins, and the
    # timber texture (tools/blender/ark_build.py)
    a_entries, a_report, a_problems = ark_build.build(ROOT, OUT, only)
    entries.extend(a_entries)
    report.extend(a_report)
    problems.extend(a_problems)
    total = assets_size()
    print(f"assets/ total outside assets/audio/: {total / 1024 / 1024:.2f} MiB of {MAX_ASSETS_BYTES / 1024 / 1024:.0f}")
    if total > MAX_ASSETS_BYTES:
        problems.append(f"assets/ outside assets/audio/ is {total} bytes, above {MAX_ASSETS_BYTES}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump({"models": report, "assets_bytes": total}, fh, indent=2)
    update_manifest(entries, full=not only)
    for p in problems:
        print("BUDGET:", p)
    if problems:
        sys.exit(1)


main()
