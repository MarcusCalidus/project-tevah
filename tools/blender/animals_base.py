"""The free animal pack under the herd animals (decision 102, 2026-12-06).

Source: "Ultimate Animated Animal Pack" by Quaternius, https://quaternius.com/packs/ultimateanimatedanimals.html
Licence: CC0 1.0, as the pack's own page states it in its licence field, linking the CC0 deed, and as
the License.txt in the pack's download folder states it (both read 2026-12-06). The download is the
author's own Google Drive folder linked from that page; its glTF folder holds one .gltf per animal
(buffers embedded) with a skinned, flat-shaded low-poly mesh, a rig of 42 joints and 13 clips.

What is kept in the repository is not those files but `base/quaternius_animals.json`, written by this
script from the cow, the bull and the donkey: for each the joints that carry weight (renamed, with
the foot controllers hung under the lower legs), each joint's rest position, the mesh's vertex
positions (shared corners merged), triangles, the pack's material of each triangle and the weights;
and the clips we use (walk, idle, idle_headlow, eating) as each joint's turn away from its rest pose,
in the world frame, plus the positions of the few joints the pack moves by translation (the body,
the back, the shoulders, a haunch, the front feet), sampled at fixed rates. The bull moves by the
cow's clips, so its own are not kept. Nothing else.

Axes: the pack is glTF (+Y up, the animal faces +Z). The JSON is in Blender's frame as our scripts
build (+Z up) with the animal facing +X, so that the camera of the game sees its side: a point
(x, y, z) of the pack becomes (z, x, y). Units are the pack's; the build scales them.

Run once, after downloading the three .gltf files to a folder outside the repository:
    blender --background --factory-startup --python tools/blender/animals_base.py -- --extract /path/to/glTF
"""

import base64
import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
BASE_JSON = os.path.join(HERE, "base", "quaternius_animals.json")

SOURCE = {
    "title": "Ultimate Animated Animal Pack",
    "source": "https://quaternius.com/packs/ultimateanimatedanimals.html",
    "author": "Quaternius",
    "licence": "CC0-1.0",
    "licencePage": "https://creativecommons.org/publicdomain/zero/1.0/",
    "date": "2026-12-06",
    "download": "https://drive.google.com/drive/folders/1uJ3N5HfB7jKTseJUNQr3N4YaN0UuEtHk (the author's folder linked from the pack's page), glTF/Cow.gltf, glTF/Bull.gltf, glTF/Donkey.gltf",
}

ANIMALS = ("Cow", "Bull", "Donkey")
# clip in the pack -> (our name, samples per second)
CLIPS = {"Walk": ("walk", 30), "Idle": ("idle", 15), "Idle_Headlow": ("idle_headlow", 15), "Eating": ("eating", 15)}

RENAME = {
    "Body": "body", "Back": "back", "Torso": "torso_1", "Torso2": "torso_2", "Torso3": "torso_3",
    "Neck1": "neck_1", "Neck2": "neck_2", "Neck3": "neck_3", "Head": "head",
}
for _s in ("L", "R"):
    _l = _s.lower()
    RENAME.update({
        f"FrontShoulder.{_s}": f"shoulder_{_l}", f"FrontUpperLeg.{_s}": f"front_upper_{_l}", f"FrontLowerLeg.{_s}": f"front_lower_{_l}",
        f"IKFrontLeg.{_s}": f"front_foot_{_l}", f"FF.{_s}": f"front_hoof_{_l}",
        f"BackShoulder.{_s}": f"haunch_{_l}", f"BackLeg.{_s}": f"thigh_{_l}", f"BackUpperLeg.{_s}": f"back_upper_{_l}", f"BackLowerLeg.{_s}": f"back_lower_{_l}",
        f"IKBackLeg.{_s}": f"back_foot_{_l}", f"FFB.{_s}": f"back_hoof_{_l}",
    })
    for _k in range(1, 5):
        RENAME[f"Ear{_k}.{_s}"] = f"ear_{_k}_{_l}"
for _k in range(1, 8):
    RENAME[f"Tail{_k}"] = f"tail_{_k}"
# the pack's foot controllers hang from the armature; ours hang from the lower legs, so that a leg and
# its hoof stay one chain when the skeleton is scaled
REPARENT = {f"IKFrontLeg.{s}": f"FrontLowerLeg.{s}" for s in ("L", "R")}
REPARENT.update({f"IKBackLeg.{s}": f"BackLowerLeg.{s}" for s in ("L", "R")})


def r(x, n=5):
    return round(float(x), n)


def extract(folder):
    import numpy as np

    sys.path.insert(0, HERE)
    import glb_io

    # pack (glTF) -> ours: (x, y, z) -> (z, x, y)
    C = np.array([[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]])

    def quat(m):
        # rotation matrix -> (w, x, y, z)
        t = np.trace(m)
        if t > 0:
            s = np.sqrt(t + 1.0) * 2
            q = (0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s)
        elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
            s = np.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
            q = ((m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s)
        elif m[1, 1] > m[2, 2]:
            s = np.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
            q = ((m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s)
        else:
            s = np.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
            q = ((m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s)
        q = np.array(q)
        return q / np.linalg.norm(q)

    out = {"source": SOURCE, "axes": "Blender frame (+Z up), the animal facing +X; the pack's units", "animals": {}}
    for animal in ANIMALS:
        path = os.path.join(folder, animal + ".gltf")
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
        blob = base64.b64decode(doc["buffers"][0]["uri"].split(",", 1)[1])
        nodes = doc["nodes"]
        skin = doc["skins"][0]
        joints = skin["joints"]
        jname = [nodes[j]["name"] for j in joints]
        ibm = glb_io.accessor(doc, blob, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        bind = [np.linalg.inv(m) for m in ibm]
        parent = {}
        for i, n in enumerate(nodes):
            for c in n.get("children", []):
                parent[nodes[c]["name"]] = n["name"]
        mesh_node = next(i for i, n in enumerate(nodes) if "mesh" in n)
        world = glb_io.world_matrices(doc)
        mw = world[mesh_node]
        # the mesh: merge corners that share a position (the pack splits them for flat shading)
        pos, tris, mats, wts = [], [], [], []
        index = {}
        for prim in doc["meshes"][0]["primitives"]:
            P = glb_io.accessor(doc, blob, prim["attributes"]["POSITION"])
            J = glb_io.accessor(doc, blob, prim["attributes"]["JOINTS_0"]).astype(int)
            Wt = glb_io.accessor(doc, blob, prim["attributes"]["WEIGHTS_0"])
            I = glb_io.accessor(doc, blob, prim["indices"]).astype(int)[:, 0]
            mat = doc["materials"][prim["material"]]["name"]
            local = []
            for k in range(len(P)):
                p = C @ ((mw[:3, :3] @ P[k]) + mw[:3, 3])
                key = tuple(np.round(p, 5))
                if key not in index:
                    index[key] = len(pos)
                    pos.append([r(x) for x in p])
                    w = {}
                    for a, b in zip(J[k], Wt[k]):
                        if b > 1e-4:
                            nm = RENAME[jname[a]]
                            w[nm] = w.get(nm, 0.0) + float(b)
                    s = sum(w.values())
                    wts.append({k2: r(v / s, 4) for k2, v in sorted(w.items())})
                local.append(index[key])
            for t in range(0, len(I), 3):
                tri = [local[I[t]], local[I[t + 1]], local[I[t + 2]]]
                if len(set(tri)) == 3:
                    tris.append(tri)
                    mats.append(mat)
        # joints: those that carry weight and their ancestors (the pole targets carry none)
        used = set()
        for w in wts:
            used.update(w)
        inv = {v: k for k, v in RENAME.items()}
        keep = set()
        for nm in used:
            pk = inv[nm]
            while pk is not None and pk in RENAME:
                keep.add(pk)
                pk = REPARENT.get(pk, parent.get(pk))
        order = [j for j in jname if j in keep]
        # parents before children
        ordered, placed = [], set()
        while len(ordered) < len(order):
            for j in order:
                pj = REPARENT.get(j, parent.get(j))
                if j not in placed and (pj not in keep):
                    ordered.append(j)
                    placed.add(j)
                elif j not in placed and pj in placed:
                    ordered.append(j)
                    placed.add(j)
        head = {j: C @ bind[jname.index(j)][:3, 3] for j in ordered}
        out_joints = []
        for j in ordered:
            pj = REPARENT.get(j, parent.get(j))
            out_joints.append({"name": RENAME[j], "parent": RENAME[pj] if pj in keep else None, "head": [r(x) for x in head[j]]})
        # clips: each joint's turn from rest in the world frame (skin matrix rotation), the body's position
        cache = {}

        def arr(i):
            if i not in cache:
                cache[i] = glb_io.accessor(doc, blob, i)
            return cache[i]

        def pose_at(anim, t):
            pose = {}
            for ch in anim["channels"]:
                smp = anim["samplers"][ch["sampler"]]
                times = arr(smp["input"])[:, 0]
                vals = arr(smp["output"])
                k = int(np.searchsorted(times, t, side="right") - 1)
                k = max(0, min(k, len(times) - 2))
                f = min(1.0, max(0.0, (t - times[k]) / max(1e-9, times[k + 1] - times[k])))
                a, b = vals[k], vals[k + 1]
                if ch["target"]["path"] == "rotation":
                    if np.dot(a, b) < 0:
                        b = -b
                    v = a * (1 - f) + b * f
                    v = v / np.linalg.norm(v)
                else:
                    v = a * (1 - f) + b * f
                nm = nodes[ch["target"]["node"]]["name"]
                q, tr = pose.get(nm, (None, None))
                if ch["target"]["path"] == "rotation":
                    q = list(v)
                elif ch["target"]["path"] == "translation":
                    tr = list(v)
                pose[nm] = (q, tr)
            return pose

        # first pass: every joint's turn from rest (world frame) and position, per frame
        raw = {}
        for anim in doc["animations"]:
            if anim["name"] not in CLIPS:
                continue
            ours, fps = CLIPS[anim["name"]]
            dur = max(arr(s["input"])[-1, 0] for s in anim["samplers"])
            n = int(round(dur * fps))
            frames = []
            for i in range(n + 1):
                t = min(dur, i / fps)
                wm = glb_io.world_matrices(doc, pose_at(anim, t))
                rot, at = {}, {}
                for j in ordered:
                    k = jname.index(j)
                    S = wm[joints[k]] @ ibm[k]
                    rot[j] = C @ S[:3, :3] @ C.T
                    at[j] = C @ (S[:3, :3] @ bind[k][:3, 3] + S[:3, 3])
                frames.append((rot, at))
            raw[ours] = (fps, dur, frames)
        # joints whose offset from their parent changes in some clip (the pack moves them, or its
        # leg controllers do not sit exactly at the end of the chain): their positions are kept too
        moving = [ordered[0]]
        for j in ordered[1:]:
            pj = REPARENT.get(j, parent.get(j))
            dev = 0.0
            for _fps, _dur, frames in raw.values():
                for rot, at in frames:
                    local = rot[pj].T @ (at[j] - at[pj])
                    dev = max(dev, float(np.linalg.norm(local - (head[j] - head[pj]))))
            if dev > 0.004:
                moving.append(j)
        clips = {}
        for ours, (fps, dur, frames) in raw.items():
            fr = []
            for rot, at in frames:
                fr.append({"rot": [[r(x, 4) for x in quat(rot[j])] for j in ordered], "at": [[r(x, 4) for x in at[j]] for j in moving]})
            clips[ours] = {"fps": fps, "duration": r(dur), "frames": fr}
        moving_names = [RENAME[j] for j in moving]
        # the bull has the cow's skeleton and nearly the same clips (its eating differs a little at
        # the head): all cattle move by the cow's clips, so the bull's are not kept
        shared = "cow" if animal == "Bull" else None
        out["animals"][animal.lower()] = {
            "file": f"glTF/{animal}.gltf",
            "materials": {m["name"]: [r(x, 4) for x in m["pbrMetallicRoughness"]["baseColorFactor"][:3]] for m in doc["materials"]},
            "joints": out_joints,
            "verts": pos,
            "tris": tris,
            "mats": mats,
            "weights": wts,
            "moving": moving_names,
            "clips": {"sameAs": shared} if shared else clips,
        }
        print(f"{animal}: {len(pos)} vertices, {len(tris)} triangles, {len(out_joints)} joints, clips {sorted(clips)}{' (moves by the ' + shared + chr(39) + 's)' if shared else ''}, joints with kept positions {moving_names}")
    os.makedirs(os.path.dirname(BASE_JSON), exist_ok=True)
    with open(BASE_JSON, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"))
        fh.write("\n")
    print("wrote", BASE_JSON, os.path.getsize(BASE_JSON), "bytes")


_DATA = {}


def load():
    if not _DATA:
        with open(BASE_JSON, encoding="utf-8") as fh:
            _DATA.update(json.load(fh))
    return _DATA


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if "--extract" in argv:
        extract(argv[argv.index("--extract") + 1])
