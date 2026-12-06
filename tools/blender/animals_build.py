"""Builds the herd animals into assets/models/ (called by build.py; decision 102).

  cattle_standing.glb, cattle_grazing.glb, sheep_standing.glb, sheep_grazing.glb, goat_standing.glb,
  goat_grazing.glb     still models, as the game loads them today (kind `animal` in
                       src/render/models.ts): the cow, the ewe and the nanny goat in a frame of the
                       `idle` clip, and the cow, the ewe and the billy goat in the frame of `eating`
                       where the muzzle is lowest. Real size, facing +X, flat facets, ambient
                       occlusion baked into the colours.
  herd_<animal>.glb    cow, bull, ewe, lamb, nanny, billy: a skinned mesh (at most 900 triangles) in
                       the rest pose, on the shared skeleton; no animation inside
  herd_<animal>_lod1.glb  the same at most 300 triangles, same skeleton
  herd_moves.glb       the skeleton's nodes and four looping clips (walk, idle, idle_headlow,
                       eating), in the pack's units; extras: fps, each animal's size and walking speed

The names `herd_*` do not match any kind of src/render/models.ts, so the static model loader leaves
them alone until the renderer takes them up.

How the renderer would play them (as figures.ts does the people): load `herd_moves.glb` once and an
animal's file; clone its scene with SkeletonUtils.clone, create an AnimationMixer on the clone and
play a clip of the moves file on it (tracks bind to the joints by name). The skeleton:

  root            at the ground under the middle of the animal; never animated
    size          scale = the animal's size (extras.size), never animated; this is what lets one clip
                  in the pack's units move animals of every size
      body        the pack's root: translation and rotation animated
        back, torso_1..3, neck_1..3, head, tail_1..7, shoulder_l/r, front_upper_l/r, front_lower_l/r,
        front_foot_l/r (translation animated), front_hoof_l/r, haunch_l/r, thigh_l/r, back_upper_l/r,
        back_lower_l/r, back_foot_l/r, back_hoof_l/r

Every joint rests unrotated (rotations in the clips are absolute local rotations from that rest).
The animal faces +X of the file (the game's east); move it along its facing at extras.walkSpeed
[animal] metres per second while `walk` plays at timeScale 1 (a sheep or a goat may play it faster,
then move it faster by the same factor). The meshes are indexed with smooth normals and their colours
in COLOR_0; set `flatShading` on their material to get the pack's facets, as the still models have
them. A skinned animal should be culled by a sphere that holds it in every clip, say centre (0, 0.7 *
height, 0) and radius 0.8 * length.
"""

import json
import math
import os
import struct

import bpy
import numpy as np
from mathutils import Matrix, Vector

import animals_base
import models_animals as A
import tevah_lib as T
from palette import linear

HERD_TRIS = 900
LOD_TRIS = 300
CC0_DEED = "https://creativecommons.org/publicdomain/zero/1.0/"
SRC = animals_base.SOURCE
BUILT_ON = [{"name": "Ultimate Animated Animal Pack (skeleton, weights and clips; the cow's and the bull's meshes)", "author": "Quaternius", "page": SRC["source"], "licence": "CC0-1.0", "licencePage": CC0_DEED}]
NOTE = ("Licence as read on 2026-12-06: the pack's own page gives CC0 and links the CC0 deed; the License.txt in the pack's download folder (sha256 83d8959f9fc56353ed571fbe2dc52e4bcd64508e2399501cd45ac2ce3df0bf8c) says CC0 1.0 Universal. "
        "The author's site-wide licence text (quaternius.com/license.html, Quaternius Asset License v1.0, updated 28 Aug 2026) is stricter than the pack's own CC0 statement: it forbids passing the assets on as assets. "
        "The maintainer decided on 2026-12-06 that the pack's own statement counts (decision 105). "
        "Files of the pack used, through the build input tools/blender/base/quaternius_animals.json: glTF/Cow.gltf (sha256 b04af067688d9fadf1395b4456dbf3117c2f760fb49e704ee5c8b6391fc8adb5) and glTF/Bull.gltf (sha256 535da2992eb125d517725159a2eddeb520b72595bcb3021985fc43d2c84bff76), downloaded 2026-12-06.")
STILLS = [
    ("cattle_standing", "cow", "idle", "Cattle, standing: the cow of the pack, in a frame of its idle clip"),
    ("cattle_grazing", "cow", "eating", "Cattle, grazing: the cow of the pack, head down in its eating clip"),
    ("sheep_standing", "ewe", "idle", "Sheep, standing: our ewe on the pack's skeleton, in a frame of the idle clip"),
    ("sheep_grazing", "ewe", "eating", "Sheep, grazing: our ewe on the pack's skeleton, head down in the eating clip"),
    ("goat_standing", "nanny", "idle", "Goat, standing: our nanny goat on the pack's skeleton, in a frame of the idle clip"),
    ("goat_grazing", "billy", "eating", "Goat, grazing: our billy goat on the pack's skeleton, head down in the eating clip"),
]
CLIPS = ("walk", "idle", "idle_headlow", "eating")
JOINTS = ["root", "size"]


def entry(name, title, animal):
    own = animal in A.OWN
    conv = ("tools/blender/models_animals.py and animals_build.py: " + (
        "body, wool or hair, ears, horns, beard and tail built by our own script in the manner of the pack's animals and weighted to the pack's skeleton (the cow's joints)"
        if own else f"the pack's {animal} mesh (glTF/{animal.capitalize()}.gltf) reduced by edge collapse, recoloured to the palette (the eyes dark), weights kept")
        + f"; scaled {A.ANIMALS[animal]['size']} from the pack's units to metres; ambient occlusion baked into the colours")
    if name.endswith("_lod1"):
        conv += f"; reduced to at most {LOD_TRIS} triangles"
    if name in dict((s[0], s) for s in STILLS):
        conv += "; posed by the pack's clip and written as a still model"
    if own:
        # our own sheep and goats: our script made them, on the pack's skeleton and clips
        return {
            "path": f"assets/models/{name}.glb",
            "kind": "model",
            "title": title,
            "source": "tools/blender/models_animals.py",
            "author": "Project Tevah (own Blender script)",
            "licence": "own",
            "note": "Built on the skeleton and clips of Quaternius's Ultimate Animated Animal Pack (CC0). " + NOTE,
            "conversion": conv,
            "builtOn": BUILT_ON,
        }
    return {
        "path": f"assets/models/{name}.glb",
        "kind": "model",
        "title": title,
        "source": SRC["source"],
        "author": "Quaternius; colours, reduction and conversion: Project Tevah",
        "licence": "CC0-1.0",
        "licencePage": CC0_DEED,
        "note": NOTE,
        "conversion": conv,
        "builtOn": BUILT_ON,
    }


# ----- from a Body to a reduced Blender object and back ------------------------------------------


def to_object(body, name, k):
    """A Blender object in metres: flat facets, colours per corner (no AO yet), the weights as vertex
    groups, the pack's or our material per facet."""
    V, W = body.arrays()
    bld = T.Builder()
    for p, c in zip(V * k, body.cols):
        bld.v(Vector(p), c)
    for i, j, kk, m in body.tris:
        if body.colour:
            mat, _ = body.colour(m, V[i])
            cols = [body.colour(m, V[x])[1] for x in (i, j, kk)]
        else:
            mat, cols = m, [body.cols[x] for x in (i, j, kk)]
        bld.face([i, j, kk], mat, None, False, cols=cols)
    obj = bld.to_object(name, 0.0)
    groups = {}
    for jn, n in enumerate(body.skel.names):
        if np.any(W[:, jn] > 1e-4):
            groups[jn] = obj.vertex_groups.new(name=n)
    for vi in range(len(W)):
        for jn in np.nonzero(W[vi] > 1e-4)[0]:
            groups[int(jn)].add([vi], float(W[vi, jn]), "REPLACE")
    return obj


def reduce(obj, target):
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tris <= target:
        return obj
    dm = obj.modifiers.new("reduce", "DECIMATE")
    dm.decimate_type = "COLLAPSE"
    dm.use_collapse_triangulate = True
    dm.use_symmetry = True
    dm.symmetry_axis = "Y"
    ratio = target / tris
    for _ in range(8):
        dm.ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        n = sum(len(p.vertices) - 2 for p in me.polygons)
        if n <= target:
            break
        bpy.data.meshes.remove(me)
        ratio *= 0.97 * target / n
    obj.modifiers.remove(dm)
    obj.data = me
    for p in me.polygons:
        p.use_smooth = False
    return obj


def copy_object(obj, name):
    cp = obj.copy()
    cp.data = obj.data.copy()
    cp.name = name
    bpy.context.scene.collection.objects.link(cp)
    return cp


def read(obj, skel):
    """Triangles of an object: per corner its position (metres), colour, material; per vertex its
    weights (vertices x joints of the skeleton)."""
    me = obj.data
    gname = {g.index: g.name for g in obj.vertex_groups}
    W = np.zeros((len(me.vertices), len(skel.names)))
    for v in me.vertices:
        for g in v.groups:
            if g.weight > 1e-4:
                W[v.index, skel.index[gname[g.group]]] += g.weight
    # four joints at most; every vertex follows some joint
    for i in range(len(W)):
        order = np.argsort(-W[i])
        W[i, order[4:]] = 0.0
        s = W[i].sum()
        W[i] = W[i] / s if s > 0 else np.eye(len(skel.names))[skel.index["body"]]
    X = np.array([tuple(v.co) for v in me.vertices])
    col = me.color_attributes["Color"]
    tris = []
    for p in me.polygons:
        vs = list(p.vertices)
        cs = [tuple(col.data[li].color[:3]) for li in p.loop_indices]
        mat = me.materials[p.material_index].name
        for a in range(1, len(vs) - 1):
            tris.append(((vs[0], vs[a], vs[a + 1]), (cs[0], cs[a], cs[a + 1]), mat))
    return X, W, tris


# ----- writing a skinned file -----------------------------------------------------------------------


def gv(v):
    """Our axes (+Z up) to glTF's (+Y up), as Blender's exporter turns them."""
    return (float(v[0]), float(v[2]), float(-v[1]))


def gq(R):
    q = Matrix([list(r) for r in R]).to_quaternion()
    return (q.x, q.z, -q.y, q.w)


class Glb:
    def __init__(self):
        self.blob = bytearray()
        self.views, self.accessors = [], []

    def add(self, arr, dtype, typ, target=None, normalized=False, minmax=False):
        a = np.ascontiguousarray(np.asarray(arr, dtype=dtype))
        while len(self.blob) % 4:
            self.blob.append(0)
        off = len(self.blob)
        self.blob.extend(a.tobytes())
        view = {"buffer": 0, "byteOffset": off, "byteLength": a.nbytes}
        if target:
            view["target"] = target
        self.views.append(view)
        comp = {np.float32: 5126, np.uint8: 5121, np.uint16: 5123, np.int16: 5122}[np.dtype(dtype).type]
        acc = {"bufferView": len(self.views) - 1, "componentType": comp, "count": int(a.shape[0]), "type": typ}
        if normalized:
            acc["normalized"] = True
        if minmax:
            flat = a.reshape(a.shape[0], -1)
            acc["min"] = [float(x) for x in flat.min(axis=0)]
            acc["max"] = [float(x) for x in flat.max(axis=0)]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def write(self, path, doc):
        doc["accessors"] = self.accessors
        doc["bufferViews"] = self.views
        doc["buffers"] = [{"byteLength": len(self.blob)}]
        js = json.dumps(doc, separators=(",", ":"), sort_keys=True).encode("utf-8")
        while len(js) % 4:
            js += b" "
        while len(self.blob) % 4:
            self.blob.append(0)
        total = 12 + 8 + len(js) + 8 + len(self.blob)
        with open(path, "wb") as fh:
            fh.write(struct.pack("<III", 0x46546C67, 2, total))
            fh.write(struct.pack("<II", len(js), 0x4E4F534A))
            fh.write(js)
            fh.write(struct.pack("<II", len(self.blob), 0x004E4942))
            fh.write(bytes(self.blob))


def skeleton_nodes(skel, k):
    """Nodes of the shared skeleton: root, size (scale k), then the pack's joints; local translations
    in the pack's units, no rest rotation."""
    names = JOINTS + skel.names
    nodes = [{"name": n} for n in names]
    nodes[1]["scale"] = [k, k, k]
    nodes[0]["children"] = [1]
    kids = {i: [] for i in range(len(names))}
    for j, n in enumerate(skel.names):
        p = skel.parent[j]
        node = nodes[j + 2]
        off = skel.heads[j] - (skel.heads[p] if p >= 0 else 0.0)
        node["translation"] = [round(c, 6) for c in gv(off)]
        kids[(p + 2) if p >= 0 else 1].append(j + 2)
    for i, c in kids.items():
        if c:
            nodes[i]["children"] = c
    return nodes


def write_skinned(path, name, X, W, tris, skel, k):
    """One mesh node and the skeleton; vertices shared where position, colour and material agree;
    smooth normals (area-weighted over every facet at a position)."""
    g = Glb()
    nodes = skeleton_nodes(skel, k)
    # normals per position
    N = np.zeros_like(X)
    for (a, b, c), _cols, _m in tris:
        N[[a, b, c]] += np.cross(X[b] - X[a], X[c] - X[a])
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    prims = []
    mats = []
    for m in sorted({t[2] for t in tris}):
        mats.append(m)
        verts, index, idx = [], {}, []
        for vs, cols, mm in tris:
            if mm != m:
                continue
            for v, c in zip(vs, cols):
                key = (v, tuple(round(x, 4) for x in c))
                if key not in index:
                    index[key] = len(verts)
                    verts.append(key)
                idx.append(index[key])
        P = np.array([gv(X[v]) for v, _c in verts], dtype=np.float32)
        Nn = np.array([gv(N[v]) for v, _c in verts], dtype=np.float32)
        C = np.array([[min(255, max(0, round(x * 255))) for x in c] + [255] for _v, c in verts], dtype=np.uint8)
        Jt = np.zeros((len(verts), 4), dtype=np.uint8)
        Wt = np.zeros((len(verts), 4), dtype=np.uint8)
        for i, (v, _c) in enumerate(verts):
            order = [int(j) for j in np.argsort(-W[v])[:4]]
            ws = np.array([W[v][j] for j in order])
            q = np.floor(ws * 255 + 0.5).astype(int)
            q[0] += 255 - q.sum()
            Jt[i] = [j + 2 for j in order]
            Wt[i] = q
        attrs = {
            "POSITION": g.add(P, np.float32, "VEC3", 34962, minmax=True),
            "NORMAL": g.add(Nn, np.float32, "VEC3", 34962),
            "COLOR_0": g.add(C, np.uint8, "VEC4", 34962, normalized=True),
            "JOINTS_0": g.add(Jt, np.uint8, "VEC4", 34962),
            "WEIGHTS_0": g.add(Wt, np.uint8, "VEC4", 34962, normalized=True),
        }
        ind = g.add(np.array(idx, dtype=np.uint16), np.uint16, "SCALAR", 34963)
        prims.append({"attributes": attrs, "indices": ind, "material": len(mats) - 1})
    # inverse bind matrices: a joint's world at rest is size (scale k) x its head
    ibm = []
    for j, n in enumerate(JOINTS + skel.names):
        M = np.eye(4)
        if j >= 1:
            M = np.diag([k, k, k, 1.0])
        if j >= 2:
            M = M @ np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float64)
            h = gv(skel.heads[j - 2])
            M[:3, 3] = np.array(h) * k
        ibm.append(np.linalg.inv(M).T.ravel())
    ibm_acc = g.add(np.array(ibm, dtype=np.float32), np.float32, "MAT4")
    mesh_node = len(nodes)
    nodes.append({"name": name, "mesh": 0, "skin": 0})
    materials = []
    for m in mats:
        spec = T.MATERIALS[m]
        materials.append({"name": m, "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": spec["metallic"], "roughnessFactor": spec["roughness"]}})
    doc = {
        "asset": {"version": "2.0", "generator": "Project Tevah tools/blender/animals_build.py", "copyright": "Project Tevah; skeleton and clips from Quaternius's Ultimate Animated Animal Pack (CC0)"},
        "scene": 0,
        "scenes": [{"name": name, "nodes": [0, mesh_node]}],
        "nodes": nodes,
        "meshes": [{"name": name, "primitives": prims}],
        "skins": [{"name": name, "joints": list(range(len(JOINTS) + len(skel.names))), "inverseBindMatrices": ibm_acc, "skeleton": 0}],
        "materials": materials,
    }
    g.write(path, doc)


# ----- the moves file -------------------------------------------------------------------------------


def local_pose(skel, R, P):
    """Local rotation and translation of every joint (rest rotation none) from world turns and
    positions."""
    rots, trs = [], []
    for j in range(len(skel.names)):
        p = skel.parent[j]
        if p < 0:
            rots.append(R[j])
            trs.append(P[j])
        else:
            rots.append(R[p].T @ R[j])
            trs.append(R[p].T @ (P[j] - P[p]))
    return rots, trs


def walk_speed(skel):
    """Pack units per second: the stance hoof's speed backwards under the body, while it is on the
    ground (within 2 % of the leg's length of its lowest), averaged over the four hooves."""
    clips, _m = A.clips_of("cow")
    c = clips["walk"]
    n = len(c["frames"]) - 1
    dt = c["duration"] / n
    speeds = []
    for hoof in ("front_hoof_l", "front_hoof_r", "back_hoof_l", "back_hoof_r"):
        xs, zs = [], []
        for i in range(n + 1):
            R, P = A.pose(skel, "walk", frame=i)
            xs.append(P[skel.index[hoof]][0])
            zs.append(P[skel.index[hoof]][2])
        zmin = min(zs)
        v = [(xs[i + 1] - xs[i]) / dt for i in range(n) if zs[i] < zmin + 0.05 and zs[i + 1] < zmin + 0.05]
        speeds.append(-float(np.mean(v)))
    return float(np.mean(speeds))


def write_moves(path, skel):
    g = Glb()
    nodes = skeleton_nodes(skel, 1.0)
    _clips, moving = A.clips_of("cow")
    anims = []
    for clip in CLIPS:
        n = A.frame_count(clip)
        dur = _clips[clip]["duration"]
        fps = _clips[clip]["fps"]
        frames = [local_pose(skel, *A.pose(skel, clip, frame=i)) for i in range(n)]
        frames.append(frames[0])  # the loop closes on its first frame
        times = g.add([[min(dur, i / fps)] for i in range(n + 1)], np.float32, "SCALAR", minmax=True)
        channels, samplers = [], []
        for j, nm in enumerate(skel.names):
            qs, prev = [], None
            for rots, _trs in frames:
                q = list(gq(rots[j]))
                if prev is not None and sum(a * b for a, b in zip(q, prev)) < 0:
                    q = [-x for x in q]
                qs.append(q)
                prev = q
            if not all(abs(q[3]) > 0.999999 for q in qs):
                samplers.append({"input": times, "output": g.add(qs, np.float32, "VEC4"), "interpolation": "LINEAR"})
                channels.append({"sampler": len(samplers) - 1, "target": {"node": j + 2, "path": "rotation"}})
            if nm in moving:
                ts = [gv(trs[j]) for _r, trs in frames]
                samplers.append({"input": times, "output": g.add(ts, np.float32, "VEC3"), "interpolation": "LINEAR"})
                channels.append({"sampler": len(samplers) - 1, "target": {"node": j + 2, "path": "translation"}})
        anims.append({"name": clip, "channels": channels, "samplers": samplers})
    speed = walk_speed(skel)
    extras = {
        "fps": {c: _clips[c]["fps"] for c in CLIPS},
        "size": {a: A.ANIMALS[a]["size"] for a in A.ANIMALS},
        "walkSpeed": {a: round(speed * A.ANIMALS[a]["size"], 3) for a in A.ANIMALS},
        "clips": {"walk": "a walk, in place (move the animal along +X)", "idle": "standing, the head turning a little, ears and tail moving",
                  "idle_headlow": "standing with the head carried low", "eating": "grazing: the head down to the ground, chewing, coming up once"},
    }
    doc = {
        "asset": {"version": "2.0", "generator": "Project Tevah tools/blender/animals_build.py", "copyright": "Project Tevah; clips from Quaternius's Ultimate Animated Animal Pack (CC0)"},
        "scene": 0,
        "scenes": [{"name": "herd_moves", "nodes": [0]}],
        "nodes": nodes,
        "animations": anims,
        "extras": extras,
    }
    g.write(path, doc)
    return extras


# ----- stills ---------------------------------------------------------------------------------------


def still_frame(skel, clip):
    """The frame of a clip a still model shows: for `eating` the one where the muzzle is lowest, for
    `idle` its first."""
    if clip != "eating":
        return 0
    n = A.frame_count(clip)
    best, bi = 1e9, 0
    for i in range(n):
        R, P = A.pose(skel, clip, frame=i)
        h = skel.index["head"]
        tip = P[h] + R[h] @ np.array([1.2, 0.0, -0.9])
        if tip[2] < best - 1e-6:
            best, bi = tip[2], i
    return bi


def still_builder(X, W, tris, skel, k, clip):
    R, P = A.pose(skel, clip, frame=still_frame(skel, clip))
    Q = A.skin(X / k, W, skel, R, P) * k
    b = T.Builder()
    for p in Q:
        b.v(Vector(p), (1, 1, 1))
    for vs, cols, m in tris:
        b.face(list(vs), m, None, False, cols=list(cols))
    return b


# ----- the build ------------------------------------------------------------------------------------


def build(out_dir, only=None):
    """Returns (manifest entries, report rows, problems)."""
    entries, report, problems = [], [], []
    names = [a for a in A.ANIMALS]
    want = lambda n: not only or n in only or "animals" in only  # noqa: E731
    skel = A.Skeleton("cow")
    made = {}
    for a in names:
        need = want(f"herd_{a}") or any(want(s) and s_a == a for s, s_a, _c, _t in STILLS)
        if not need:
            continue
        T.reset_scene()
        k = A.ANIMALS[a]["size"]
        body = A.make(a)
        obj = reduce(to_object(body, f"herd_{a}", k), HERD_TRIS)
        X, W, plain = read(obj, skel)
        made[a] = (X, W, plain, k)
        ao = copy_object(obj, f"herd_{a}_ao")
        T.bake_ao(ao, max_dist=0.6 * k / 0.3, strength=0.55)
        _X, _W, shaded = read(ao, skel)
        lod = reduce(copy_object(ao, f"herd_{a}_lod1"), LOD_TRIS)
        Xl, Wl, lod_tris = read(lod, skel)
        if not want(f"herd_{a}"):
            continue
        for suffix, (XX, WW, TT), limit in (("", (X, W, shaded), HERD_TRIS), ("_lod1", (Xl, Wl, lod_tris), LOD_TRIS)):
            name = f"herd_{a}{suffix}"
            path = os.path.join(out_dir, name + ".glb")
            write_skinned(path, name, XX, WW, TT, skel, k)
            size = os.path.getsize(path)
            if len(TT) > limit:
                problems.append(f"{name}: {len(TT)} triangles, above {limit}")
            report.append({"name": name, "category": "herd_lod" if suffix else "herd", "triangles": len(TT), "bytes": size, "height": round(float(XX[:, 2].max()), 3), "length": round(float(XX[:, 0].max() - XX[:, 0].min()), 3)})
            print(f"built {name:24s} herd     {len(TT):6d} tris {size / 1024:7.1f} KiB  height {XX[:, 2].max():.2f} m, length {XX[:, 0].max() - XX[:, 0].min():.2f} m")
            title = f"{A.ANIMALS[a]['title']}: a herd animal, skinned on the shared skeleton of the herd, in the rest pose" + (" (low detail for distance)" if suffix else "")
            entries.append(entry(name, title, a))
    for sname, a, clip, title in STILLS:
        if not want(sname) or a not in made:
            continue
        X, W, plain, k = made[a]
        T.reset_scene()
        b = still_builder(X, W, plain, skel, k, clip)
        hooves = [skel.index[n] for n in skel.names if "hoof" in n]
        feet = W[:, hooves].sum(axis=1) > 0.5
        low = min(b.verts[i].z for i in np.nonzero(feet)[0])
        for v in b.verts:
            v.z -= low  # the hooves rest on the ground
        obj = b.to_object(sname, 0.0)
        T.bake_ao(obj, max_dist=0.6 * k / 0.3, strength=0.55)
        path = os.path.join(out_dir, sname + ".glb")
        T.export_glb(obj, path)
        size = os.path.getsize(path)
        tris = len(plain)
        lo = [min(v.co[i] for v in obj.data.vertices) for i in range(3)]
        hi = [max(v.co[i] for v in obj.data.vertices) for i in range(3)]
        report.append({"name": sname, "category": "animal", "triangles": tris, "bytes": size, "min": [round(x, 2) for x in lo], "max": [round(x, 2) for x in hi]})
        print(f"built {sname:24s} animal   {tris:6d} tris {size / 1024:7.1f} KiB  size {hi[0]-lo[0]:.1f} x {hi[1]-lo[1]:.1f} x {hi[2]-lo[2]:.1f} m")
        entries.append(entry(sname, title, a))
    if want("herd_moves"):
        path = os.path.join(out_dir, "herd_moves.glb")
        extras = write_moves(path, skel)
        size = os.path.getsize(path)
        report.append({"name": "herd_moves", "category": "herd_moves", "triangles": 0, "bytes": size, "extras": extras})
        print(f"built herd_moves  {size / 1024:7.1f} KiB  {extras['walkSpeed']}")
        e = entry("herd_moves", "The herd's moves: the shared skeleton of the herd animals (the pack's, with a joint for each animal's size) and four looping clips of the pack: walk, idle, idle_headlow, eating", "cow")
        e["author"] = "Quaternius (clips and skeleton); conversion: Project Tevah"
        e["conversion"] = "tools/blender/animals_build.py: the cow's clips of the pack as each joint's turn from rest (rest rotations removed), the joints the pack moves by translation with their positions, the foot controllers hung under the lower legs; resampled at 30 (walk) and 15 frames a second"
        entries.append(e)
    return entries, report, problems
