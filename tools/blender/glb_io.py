"""A small reader for binary glTF files, used by the preview to pose the figures exactly as the
game will: skin = joint's world matrix x inverse bind matrix, joints posed from the moves file.
It reads only what our own files hold (float and unsigned accessors, no sparse, no extensions)."""

import json
import struct

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read(path):
    with open(path, "rb") as fh:
        data = fh.read()
    magic, _ver, _len = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, path
    off = 12
    doc, blob = None, b""
    while off < len(data):
        ln, kind = struct.unpack_from("<II", data, off)
        chunk = data[off + 8 : off + 8 + ln]
        if kind == 0x4E4F534A:
            doc = json.loads(chunk.decode("utf-8"))
        elif kind == 0x004E4942:
            blob = chunk
        off += 8 + ln
    return doc, blob


def accessor(doc, blob, i):
    acc = doc["accessors"][i]
    view = doc["bufferViews"][acc["bufferView"]]
    n = SIZE[acc["type"]]
    dt = np.dtype(COMP[acc["componentType"]])
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride", 0) or dt.itemsize * n
    out = np.empty((acc["count"], n), dtype=np.float64)
    raw = np.frombuffer(blob, dtype=np.uint8)
    for k in range(acc["count"]):
        b = start + k * stride
        out[k] = np.frombuffer(raw[b : b + dt.itemsize * n].tobytes(), dtype=dt)
    if acc.get("normalized") and dt != np.float32:
        out /= float(np.iinfo(dt).max)
    return out


def quat_mat(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def local_matrix(node, rot=None, trans=None):
    m = np.eye(4)
    t = trans if trans is not None else node.get("translation", [0, 0, 0])
    r = rot if rot is not None else node.get("rotation", [0, 0, 0, 1])
    s = node.get("scale", [1, 1, 1])
    m[:3, :3] = quat_mat(r) @ np.diag(s)
    m[:3, 3] = t
    return m


def world_matrices(doc, pose=None):
    """World matrix of every node; pose: {node name: (quaternion or None, translation or None)}."""
    nodes = doc["nodes"]
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    out = {}

    def get(i):
        if i in out:
            return out[i]
        n = nodes[i]
        q, t = (pose or {}).get(n.get("name"), (None, None))
        m = local_matrix(n, q, t)
        if i in parent:
            m = get(parent[i]) @ m
        out[i] = m
        return m

    for i in range(len(nodes)):
        get(i)
    return out


def sample_animation(doc, blob, name, t):
    """{node name: (quaternion, translation)} of an animation at time t (looping), linear/slerp."""
    anim = next(a for a in doc["animations"] if a["name"] == name)
    pose = {}
    for ch in anim["channels"]:
        smp = anim["samplers"][ch["sampler"]]
        times = accessor(doc, blob, smp["input"])[:, 0]
        vals = accessor(doc, blob, smp["output"])
        dur = times[-1]
        tt = t % dur if dur > 0 else 0.0
        k = int(np.searchsorted(times, tt, side="right") - 1)
        k = max(0, min(k, len(times) - 2))
        f = (tt - times[k]) / max(1e-9, times[k + 1] - times[k])
        a, b = vals[k], vals[k + 1]
        if ch["target"]["path"] == "rotation":
            if np.dot(a, b) < 0:
                b = -b
            v = a * (1 - f) + b * f
            v = v / np.linalg.norm(v)
        else:
            v = a * (1 - f) + b * f
        nm = doc["nodes"][ch["target"]["node"]]["name"]
        q, tr = pose.get(nm, (None, None))
        if ch["target"]["path"] == "rotation":
            q = list(v)
        else:
            tr = list(v)
        pose[nm] = (q, tr)
    return pose


def duration(doc, blob, name):
    anim = next(a for a in doc["animations"] if a["name"] == name)
    return max(accessor(doc, blob, s["input"])[-1, 0] for s in anim["samplers"])
