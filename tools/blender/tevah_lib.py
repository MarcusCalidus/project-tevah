"""Shared building blocks for the model scripts.

Every model is collected in a `Builder` (vertices, faces, a palette colour per vertex, a material per
face, UVs per corner) and turned into one Blender mesh at the end. Nothing here draws a primitive
and leaves it as it is: tubes are swept along bent paths with uneven profiles, boxes are rounded and
displaced, blobs are noise-shaped. Randomness comes from `random.Random(seed)` and from
`mathutils.noise` (a fixed permutation table), so a run gives the same geometry every time.

Units: metres. Blender axes: +Z up, the front of a model faces -Y (toward the game's camera).
UVs: one UV unit is one metre of surface, so a texture set is tiled by its own real size.
"""

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from palette import linear, mix

# Materials: the name is the contract with the game. A name with a folder in assets/textures/ uses
# that texture set (colour detail, normal, roughness); the others are plain. Roughness and metal are
# the glTF factors written into the file.
MATERIALS = {
    "bark_conifer": {"roughness": 0.9, "metallic": 0.0},
    "needles": {"roughness": 0.85, "metallic": 0.0},
    "needle_card": {"roughness": 0.85, "metallic": 0.0, "card": True},
    "cypress_card": {"roughness": 0.85, "metallic": 0.0, "card": True},
    # the ground's dressing (models_plants.py): plant cards painted by textures.py
    "grass_card": {"roughness": 0.9, "metallic": 0.0, "card": True},
    "scrub_card": {"roughness": 0.85, "metallic": 0.0, "card": True},
    "fern_card": {"roughness": 0.85, "metallic": 0.0, "card": True},
    "reed_card": {"roughness": 0.85, "metallic": 0.0, "card": True},
    "wood_hewn": {"roughness": 0.8, "metallic": 0.0},
    "wood_end": {"roughness": 0.85, "metallic": 0.0},
    "mud_wall": {"roughness": 0.95, "metallic": 0.0},
    "rock": {"roughness": 0.9, "metallic": 0.0},
    "soil": {"roughness": 0.95, "metallic": 0.0},
    "grass": {"roughness": 0.95, "metallic": 0.0},
    "earth_trodden": {"roughness": 0.95, "metallic": 0.0},
    "thatch": {"roughness": 0.9, "metallic": 0.0},
    "shrub": {"roughness": 0.85, "metallic": 0.0},
    "tar": {"roughness": 0.18, "metallic": 0.0},
    "tar_raw": {"roughness": 0.45, "metallic": 0.0},
    "pottery": {"roughness": 0.8, "metallic": 0.0},
    "iron": {"roughness": 0.55, "metallic": 0.7},
    "cord": {"roughness": 0.9, "metallic": 0.0},
    "ash": {"roughness": 1.0, "metallic": 0.0},
    "cloth": {"roughness": 0.95, "metallic": 0.0},
    # the family's clothing: woven cloth seen from both sides (inside a sleeve, a neck opening, a shawl)
    "garment": {"roughness": 0.95, "metallic": 0.0, "double": True},
    "skin": {"roughness": 0.72, "metallic": 0.0},
    "hair": {"roughness": 0.82, "metallic": 0.0, "double": True},
    "wool": {"roughness": 1.0, "metallic": 0.0},
    "hide": {"roughness": 0.8, "metallic": 0.0},
    "horn": {"roughness": 0.6, "metallic": 0.0},
    "coals": {"roughness": 1.0, "metallic": 0.0, "emission": 1.5},
    # the ark (models_ark.py): fresh timber worked with an adze (texture set painted by
    # ark_textures.py), the coat of tar on its planks (a dull sheen), and the dark of an opening
    "wood_adzed": {"roughness": 0.75, "metallic": 0.0},
    "tar_coat": {"roughness": 0.38, "metallic": 0.0},
    "void": {"roughness": 1.0, "metallic": 0.0},
}


def rng_for(name):
    """A seeded generator per model name (stable across runs and Python versions)."""
    h = 2166136261
    for ch in name.encode("utf-8"):
        h = ((h ^ ch) * 16777619) & 0xFFFFFFFF
    return random.Random(h)


def n3(p, scale=1.0, seed=0.0):
    """Perlin noise in about -1..1 at point p."""
    q = Vector((p[0] * scale + seed * 17.13, p[1] * scale - seed * 9.71, p[2] * scale + seed * 3.37))
    return noise.noise(q, noise_basis="PERLIN_ORIGINAL")


def fbm(p, scale=1.0, seed=0.0, octaves=3):
    total, amp, s = 0.0, 1.0, scale
    norm = 0.0
    for o in range(octaves):
        total += amp * n3(p, s, seed + o * 1.7)
        norm += amp
        amp *= 0.5
        s *= 2.0
    return total / norm


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def col_mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def col_scale(c, f):
    return tuple(x * f for x in c)


def _newell(points):
    n = Vector((0.0, 0.0, 0.0))
    for i, p in enumerate(points):
        q = points[(i + 1) % len(points)]
        n.x += (p.y - q.y) * (p.z + q.z)
        n.y += (p.z - q.z) * (p.x + q.x)
        n.z += (p.x - q.x) * (p.y + q.y)
    return n.normalized() if n.length > 1e-12 else Vector((0, 0, 1))


def box_uv(points):
    """World-scale box projection by the face's dominant axis (one UV unit = one metre)."""
    n = _newell(points)
    ax = max(range(3), key=lambda i: abs(n[i]))
    if ax == 2:
        return [(p.x, p.y) for p in points]
    if ax == 1:
        return [(p.x, p.z) for p in points]
    return [(p.y, p.z) for p in points]


class Builder:
    """Collects one model's geometry."""

    def __init__(self):
        self.verts = []
        self.cols = []
        self.faces = []  # (indices, material, uvs or None, smooth, colours per corner or None)

    def v(self, co, col):
        self.verts.append(Vector(co))
        self.cols.append(tuple(col))
        return len(self.verts) - 1

    def face(self, idx, mat, uvs=None, smooth=True, cols=None):
        assert mat in MATERIALS, mat
        if uvs is None:
            uvs = box_uv([self.verts[i] for i in idx])
        self.faces.append((tuple(idx), mat, tuple(uvs), smooth, cols))

    # ----- primitives -------------------------------------------------------------------------

    def sweep(self, pts, profile, mat, col, cap0=True, cap1=True, cap_mat=None, cap_col=None, smooth=True, up=None):
        """Sweep a closed profile along a path.

        pts: list of Vector. profile(i, s) -> list of (a, b) offsets in the ring's frame, counter-
        clockwise; s is the arc length so far. col: a colour or col(i, k, point) -> colour.
        """
        pts = [Vector(p) for p in pts]
        n = len(pts)
        tangents = []
        for i in range(n):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == n - 1:
                t = pts[-1] - pts[-2]
            else:
                t = (pts[i + 1] - pts[i - 1])
            tangents.append(t.normalized())
        ref = Vector(up) if up is not None else (Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0)))
        nrm = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
        rings, arc = [], 0.0
        arcs = []
        for i in range(n):
            if i > 0:
                arc += (pts[i] - pts[i - 1]).length
                # parallel transport of the normal
                nrm = (nrm - tangents[i] * nrm.dot(tangents[i])).normalized()
            t = tangents[i]
            bn = t.cross(nrm)
            prof = profile(i, arc)
            ring = []
            for k, (a, b) in enumerate(prof):
                p = pts[i] + nrm * a + bn * b
                c = col(i, k, p) if callable(col) else col
                ring.append(self.v(p, c))
            rings.append((ring, prof))
            arcs.append(arc)
        m = len(rings[0][0])
        for i in range(n - 1):
            r0, p0 = rings[i]
            r1, p1 = rings[i + 1]
            per0 = _perimeter(p0)
            per1 = _perimeter(p1)
            acc0 = _accum(p0)
            acc1 = _accum(p1)
            for k in range(m):
                k1 = (k + 1) % m
                u00 = acc0[k]
                u01 = acc0[k + 1] if k + 1 <= m else per0
                u10 = acc1[k]
                u11 = acc1[k + 1] if k + 1 <= m else per1
                uvs = [(u00, arcs[i]), (u01, arcs[i]), (u11, arcs[i + 1]), (u10, arcs[i + 1])]
                self.face([r0[k], r0[k1], r1[k1], r1[k]], mat, uvs, smooth)
        cm = cap_mat or mat
        if cap1:
            ring, prof = rings[-1]
            self._cap(ring, prof, cm, cap_col, reverse=False)
        if cap0:
            ring, prof = rings[0]
            self._cap(ring, prof, cm, cap_col, reverse=True)
        return rings

    def _cap(self, ring, prof, mat, cap_col, reverse):
        idx = list(ring)
        uvs = [(a, b) for a, b in prof]
        if reverse:
            idx.reverse()
            uvs.reverse()
        cols = None
        if cap_col is not None:
            cols = [cap_col(self.verts[i]) if callable(cap_col) else cap_col for i in idx]
        self.face(idx, mat, uvs, smooth=False, cols=cols)

    def lathe(self, profile, sides, mat, col, center=(0, 0, 0), wobble=0.0, seed=0.0, smooth=True):
        """Surface of revolution. profile: list of (radius, z); radius 0 makes a pole."""
        c = Vector(center)
        rings = []
        for j, (r, z) in enumerate(profile):
            if r <= 1e-6:
                p = c + Vector((0, 0, z))
                rings.append([self.v(p, col(j, 0, p) if callable(col) else col)])
                continue
            ring = []
            for k in range(sides):
                a = 2 * math.pi * k / sides
                d = Vector((math.cos(a), math.sin(a), 0))
                rr = r * (1 + wobble * n3(d * 2 + Vector((0, 0, z)), 1.3, seed))
                p = c + d * rr + Vector((0, 0, z))
                ring.append(self.v(p, col(j, k, p) if callable(col) else col))
            rings.append(ring)
        vacc = 0.0
        for j in range(len(rings) - 1):
            a, b = rings[j], rings[j + 1]
            r0, z0 = profile[j]
            r1, z1 = profile[j + 1]
            seg = math.hypot(r1 - r0, z1 - z0)
            for k in range(sides):
                k1 = (k + 1) % sides
                ua = 2 * math.pi * max(r0, r1) * k / sides
                ub = 2 * math.pi * max(r0, r1) * (k + 1) / sides
                uvs_q = [(ua, vacc), (ub, vacc), (ub, vacc + seg), (ua, vacc + seg)]
                if len(a) == 1 and len(b) == 1:
                    continue
                if len(a) == 1:
                    self.face([a[0], b[k1], b[k]], mat, [uvs_q[0], uvs_q[2], uvs_q[3]], smooth)
                elif len(b) == 1:
                    self.face([a[k], a[k1], b[0]], mat, uvs_q[:3], smooth)
                else:
                    self.face([a[k], a[k1], b[k1], b[k]], mat, uvs_q, smooth)
            vacc += seg
        return rings

    def blob(self, center, radii, mat, col, subdiv=1, amp=0.25, freq=1.6, seed=0.0, rot=None, cuts=(), smooth=True, jitter=0.0, rng=None):
        """A noise-shaped icosphere. col(p_world, d_unit, r_rel) -> colour, or a colour."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
        bm.verts.ensure_lookup_table()
        rot = rot or Matrix.Identity(3)
        c = Vector(center)
        idx_map = {}
        for v in bm.verts:
            d = v.co.normalized()
            r = 1.0 + amp * fbm(d, freq, seed, 2)
            if jitter and rng is not None:
                r += jitter * (rng.random() - 0.5)
            p = d * r
            for nrm, off in cuts:
                nn = Vector(nrm).normalized()
                dist = p.dot(nn) - off
                if dist > 0:
                    p = p - nn * dist * 0.92
            local = Vector((p.x * radii[0], p.y * radii[1], p.z * radii[2]))
            w = c + rot @ local
            cc = col(w, d, r) if callable(col) else col
            idx_map[v.index] = self.v(w, cc)
        for f in bm.faces:
            self.face([idx_map[v.index] for v in f.verts], mat, None, smooth)
        bm.free()

    def rounded_box(self, center, half, radius, res, mat, col, deform=None, smooth=True, rot=None):
        """A box with rounded edges, built as a surface lattice (res = cells along x, y, z).

        deform(p_local) -> p_local runs before translation; col(p_world, normal_hint) -> colour.
        """
        nx, ny, nz = res
        hx, hy, hz = half
        r = min(radius, hx * 0.98, hy * 0.98, hz * 0.98)
        inner = Vector((hx - r, hy - r, hz - r))
        c = Vector(center)
        rot = rot or Matrix.Identity(3)
        keymap = {}

        def vert(ix, iy, iz):
            key = (ix, iy, iz)
            if key in keymap:
                return keymap[key]
            u = Vector((-1 + 2 * ix / nx, -1 + 2 * iy / ny, -1 + 2 * iz / nz))
            p = Vector((u.x * hx, u.y * hy, u.z * hz))
            q = Vector((max(-inner.x, min(inner.x, p.x)), max(-inner.y, min(inner.y, p.y)), max(-inner.z, min(inner.z, p.z))))
            d = p - q
            if d.length > 1e-9:
                p = q + d.normalized() * r
            hint = d.normalized() if d.length > 1e-9 else Vector((0, 0, 1))
            if deform:
                p = deform(p)
            w = c + rot @ p
            cc = col(w, rot @ hint) if callable(col) else col
            keymap[key] = self.v(w, cc)
            return keymap[key]

        def quad(a, b, cc_, d, outward):
            ids = [vert(*a), vert(*b), vert(*cc_), vert(*d)]
            pts = [self.verts[i] for i in ids]
            nn = _newell(pts)
            if nn.dot(rot @ outward) < 0:
                ids.reverse()
            self.face(ids, mat, None, smooth)

        for j in range(ny):
            for k in range(nz):
                quad((0, j, k), (0, j + 1, k), (0, j + 1, k + 1), (0, j, k + 1), Vector((-1, 0, 0)))
                quad((nx, j, k), (nx, j + 1, k), (nx, j + 1, k + 1), (nx, j, k + 1), Vector((1, 0, 0)))
        for i in range(nx):
            for k in range(nz):
                quad((i, 0, k), (i + 1, 0, k), (i + 1, 0, k + 1), (i, 0, k + 1), Vector((0, -1, 0)))
                quad((i, ny, k), (i + 1, ny, k), (i + 1, ny, k + 1), (i, ny, k + 1), Vector((0, 1, 0)))
        for i in range(nx):
            for j in range(ny):
                quad((i, j, 0), (i + 1, j, 0), (i + 1, j + 1, 0), (i, j + 1, 0), Vector((0, 0, -1)))
                quad((i, j, nz), (i + 1, j, nz), (i + 1, j + 1, nz), (i, j + 1, nz), Vector((0, 0, 1)))

    def patch(self, center, radius_fn, rings, sectors, height_fn, mat_fn, col_fn, smooth=True):
        """A polar ground patch. radius_fn(angle) -> outer radius; height_fn(x, y, rel, angle) -> z."""
        c = Vector(center)
        grid = []
        p0 = Vector((0, 0, height_fn(0.0, 0.0, 0.0, 0.0)))
        centre_idx = self.v(c + p0, col_fn(c + p0, 0.0))
        for j in range(1, rings + 1):
            rel = j / rings
            ring = []
            for k in range(sectors):
                a = 2 * math.pi * k / sectors
                rr = radius_fn(a) * rel
                x, y = math.cos(a) * rr, math.sin(a) * rr
                p = Vector((x, y, height_fn(x, y, rel, a)))
                ring.append(self.v(c + p, col_fn(c + p, rel)))
            grid.append(ring)
        for k in range(sectors):
            k1 = (k + 1) % sectors
            ids = [centre_idx, grid[0][k], grid[0][k1]]
            self.face(ids, mat_fn(self._centroid(ids), 0.5 / rings), None, smooth)
        for j in range(rings - 1):
            for k in range(sectors):
                k1 = (k + 1) % sectors
                ids = [grid[j][k], grid[j + 1][k], grid[j + 1][k1], grid[j][k1]]
                self.face(ids, mat_fn(self._centroid(ids), (j + 1.5) / rings), None, smooth)
        return grid

    def _centroid(self, ids):
        s = Vector((0, 0, 0))
        for i in ids:
            s += self.verts[i]
        return s / len(ids)

    def merge(self, other, transform=None):
        """Append another builder's geometry (optionally transformed by a 4x4 Matrix)."""
        base = len(self.verts)
        for p, c in zip(other.verts, other.cols):
            self.verts.append(transform @ p if transform is not None else p.copy())
            self.cols.append(c)
        for idx, mat, uvs, smooth, cols in other.faces:
            self.faces.append((tuple(i + base for i in idx), mat, uvs, smooth, cols))

    # ----- output ------------------------------------------------------------------------------

    def triangles(self):
        return sum(len(f[0]) - 2 for f in self.faces)

    def to_object(self, name, sharp_angle_deg=48.0):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(v) for v in self.verts], [], [list(f[0]) for f in self.faces])
        mats = []
        for f in self.faces:
            if f[1] not in mats:
                mats.append(f[1])
        for m in mats:
            mesh.materials.append(material(m))
        col_attr = mesh.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        uv = mesh.uv_layers.new(name="UVMap")
        loop_i = 0
        for poly, f in zip(mesh.polygons, self.faces):
            idx, mat, uvs, smooth, cols = f
            poly.material_index = mats.index(mat)
            poly.use_smooth = smooth
            for k, vi in enumerate(idx):
                c = cols[k] if cols is not None else self.cols[vi]
                col_attr.data[poly.loop_start + k].color = (c[0], c[1], c[2], 1.0)
                uv.data[poly.loop_start + k].uv = uvs[k]
            loop_i += len(idx)
        mesh.validate(clean_customdata=False)
        mesh.update()
        mark_sharp(mesh, sharp_angle_deg)
        mesh.color_attributes.active_color = mesh.color_attributes["Color"]
        mesh.color_attributes.render_color_index = 0
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def mark_sharp(mesh, sharp_angle_deg):
    """Hard edges where smooth faces meet at a sharp angle (also run again on a decimated low-detail
    mesh: edge collapse keeps the faces' smooth flag but not the hard edges, and a box whose edges
    are all soft is lit as a blob, its walls shaded from corner to corner instead of by the sun)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lim = math.radians(sharp_angle_deg)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f1, f2 = e.link_faces
            if f1.smooth and f2.smooth and f1.normal.angle(f2.normal, 0.0) > lim:
                e.smooth = False
    bm.to_mesh(mesh)
    bm.free()


def _perimeter(prof):
    s = 0.0
    for i in range(len(prof)):
        a = prof[i]
        b = prof[(i + 1) % len(prof)]
        s += math.hypot(b[0] - a[0], b[1] - a[1])
    return s


def _accum(prof):
    acc = [0.0]
    for i in range(len(prof)):
        a = prof[i]
        b = prof[(i + 1) % len(prof)]
        acc.append(acc[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    return acc


# ----- profiles ------------------------------------------------------------------------------------


def ring_profile(radius_fn, sides, seed=0.0, rough=0.0, ridge=0):
    """A round profile; radius_fn(i, s) gives the radius per ring. Bark ridges via `ridge`."""

    def prof(i, s):
        r = radius_fn(i, s)
        out = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            rr = r
            if rough:
                rr *= 1 + rough * n3(Vector((math.cos(a), math.sin(a), s * 0.7)), 1.5, seed)
            if ridge:
                rr *= 1 + 0.05 * math.cos(a * ridge + s * 0.8)
            out.append((math.cos(a) * rr, math.sin(a) * rr))
        return out

    return prof


def chamfer_profile(w, h, ch, jitter_fn=None):
    """A rectangle w x h (full sizes) with chamfered corners, counter-clockwise; jitter_fn(i, s, k)."""
    a, b = w / 2, h / 2
    base = [(a, -b + ch), (a, b - ch), (a - ch, b), (-a + ch, b), (-a, b - ch), (-a, -b + ch), (-a + ch, -b), (a - ch, -b)]

    def prof(i, s):
        if jitter_fn is None:
            return base
        return [(x + jitter_fn(i, s, k)[0], y + jitter_fn(i, s, k)[1]) for k, (x, y) in enumerate(base)]

    return prof


def path_line(p0, p1, segments, bend=None):
    """Points from p0 to p1; bend(t) -> Vector offset."""
    p0, p1 = Vector(p0), Vector(p1)
    pts = []
    for i in range(segments + 1):
        t = i / segments
        p = p0.lerp(p1, t)
        if bend:
            p = p + Vector(bend(t))
        pts.append(p)
    return pts


def rot_z(a):
    return Matrix.Rotation(a, 3, "Z")


def rot_xyz(x, y, z):
    return (Matrix.Rotation(z, 3, "Z") @ Matrix.Rotation(y, 3, "Y") @ Matrix.Rotation(x, 3, "X"))


# ----- materials, AO, export -----------------------------------------------------------------------


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    spec = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = spec["roughness"]
    bsdf.inputs["Metallic"].default_value = spec["metallic"]
    # glTF doubleSided follows back-face culling: only the foliage cards are seen from both sides
    m.use_backface_culling = not (spec.get("card", False) or spec.get("double", False))
    if spec.get("emission"):
        # a steady glow (glTF emissive), never animated here
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = spec["emission"]
    return m


def _hemisphere(count):
    """Fixed, cosine-weighted directions around +Z (Fibonacci spiral)."""
    dirs = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(count):
        u = (i + 0.5) / count
        r = math.sqrt(u)
        a = i * golden
        dirs.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - u)))))
    return dirs


def bake_ao(obj, max_dist=2.0, strength=0.7, rays=28, ground=True):
    """Ambient occlusion into the vertex colours (sun-independent: creases, contact, interiors).

    For each vertex, a fixed set of rays over the hemisphere of its normal is tested against the
    model itself and against the ground plane z = 0. The colour is scaled by 1 - strength * occlusion.
    """
    mesh = obj.data
    verts = [v.co.copy() for v in mesh.vertices]
    polys = [list(p.vertices) for p in mesh.polygons]
    tree = BVHTree.FromPolygons(verts, polys, all_triangles=False, epsilon=0.0)
    dirs = _hemisphere(rays)
    occl = []
    for v in mesh.vertices:
        nrm = v.normal.copy()
        if nrm.length < 1e-6:
            occl.append(0.0)
            continue
        basis = nrm.to_track_quat("Z", "Y").to_matrix()
        origin = v.co + nrm * 0.012
        hit = 0
        for d in dirs:
            w = basis @ d
            loc, _n, _i, dist = tree.ray_cast(origin, w, max_dist)
            if loc is not None:
                hit += 1 - 0.5 * (dist / max_dist)
                continue
            if ground and w.z < -1e-4 and origin.z > -0.01:
                t = -origin.z / w.z
                if t < max_dist:
                    hit += 1 - 0.5 * (t / max_dist)
        occl.append(hit / len(dirs))
    col = mesh.color_attributes["Color"]
    for poly in mesh.polygons:
        for k in range(poly.loop_total):
            li = poly.loop_start + k
            vi = mesh.loops[li].vertex_index
            f = 1.0 - strength * occl[vi]
            c = col.data[li].color
            col.data[li].color = (c[0] * f, c[1] * f, c[2] * f, 1.0)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_glb(obj, path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_image_format="NONE",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        export_morph=False,
        export_skins=False,
        export_copyright="Project Tevah",
        export_loglevel=-1,
    )


__all__ = [
    "Builder", "MATERIALS", "rng_for", "n3", "fbm", "lerp", "smoothstep", "col_mix", "col_scale", "linear", "mix",
    "ring_profile", "chamfer_profile", "path_line", "rot_z", "rot_xyz", "bake_ao", "mark_sharp", "reset_scene", "export_glb", "Vector", "Matrix",
]
