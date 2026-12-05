"""The free base body under the family figures (decision 61, 2026-12-05).

Source: "Human Basemeshes" by pistachio on OpenGameArt, https://opengameart.org/content/human-basemeshes
Licence: CC0 (public domain dedication), as the asset's own page states it (read 2026-12-05).
The download is the .zip on that page; it holds one .blend with a male and a female base mesh
(about 1,150 triangles each, unclothed, no face detail) and a rig of 59 bones for each.

What is kept in the repository is not that file but `base/human_basemeshes.json`, written by this
script from it: for each of the two bodies the vertex positions, the faces, the weights of every
vertex to the rig's bones, and each bone's head, tail and parent. Nothing else (no subdivision, no
material, no scene). The figures script (`models_figures.py`) reads only that JSON.

Run once, after downloading and unpacking the .zip to a folder outside the repository:
    blender --background --factory-startup --disable-autoexec --python tools/blender/figures_base.py -- --extract "/path/Human Basemeshes.blend"

The .blend is read with Blender's library loader as data only (its scripts are never run).
"""

import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
BASE_JSON = os.path.join(HERE, "base", "human_basemeshes.json")

SOURCE = {
    "title": "Human Basemeshes (male and female, rigged)",
    "source": "https://opengameart.org/content/human-basemeshes",
    "author": "pistachio (OpenGameArt)",
    "licence": "CC0-1.0",
    "licencePage": "https://opengameart.org/content/human-basemeshes",
    "date": "2026-12-05",
    "download": "https://opengameart.org/sites/default/files/Human%20Basemeshes.zip",
}


def r5(x):
    return round(float(x), 5)


def extract(blend_path):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(blend_path, link=False) as (src, dst):
        dst.objects = [n for n in src.objects]
    out = {"source": SOURCE, "bodies": {}}
    objs = {o.name: o for o in dst.objects if o is not None}
    for key, mesh_name in (("male", "basemesh_male"), ("female", "basemesh_female")):
        mo = objs[mesh_name]
        rig = mo.parent
        mw = mo.matrix_world
        me = mo.data
        names = [g.name for g in mo.vertex_groups]
        verts, weights = [], []
        for v in me.vertices:
            co = mw @ v.co
            verts.append([r5(co.x), r5(co.y), r5(co.z)])
            w = {}
            for g in v.groups:
                if g.weight > 1e-4:
                    w[names[g.group]] = r5(g.weight)
            weights.append(dict(sorted(w.items())))
        faces = [list(p.vertices) for p in me.polygons]
        bones = []
        aw = rig.matrix_world
        for b in rig.data.bones:
            if not b.use_deform:
                continue
            h, t = aw @ b.head_local, aw @ b.tail_local
            bones.append({"name": b.name, "parent": b.parent.name if b.parent else None, "head": [r5(c) for c in h], "tail": [r5(c) for c in t]})
        out["bodies"][key] = {"verts": verts, "faces": faces, "weights": weights, "bones": bones}
    os.makedirs(os.path.dirname(BASE_JSON), exist_ok=True)
    with open(BASE_JSON, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"), sort_keys=False)
        fh.write("\n")
    print("wrote", BASE_JSON)


def load():
    with open(BASE_JSON, encoding="utf-8") as fh:
        return json.load(fh)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if "--extract" in argv:
        extract(argv[argv.index("--extract") + 1])
