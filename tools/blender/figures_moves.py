"""The family's moves: one set of looping animations for the shared skeleton of `models_figures.py`.

Every joint of that skeleton rests with the identity rotation, so a move is a list of local rotations
in the rest's own axes, the same for every body. Only `root` is also moved (its rest is the origin):
it lowers the body when the knees bend or the figure sits, so no body size is carried in the file.
The renderer plays a clip from `figure_moves.glb` on any of the eight figures with a three.js
AnimationMixer on the figure's scene; the tracks bind to the joints by name.

Axes while authoring (Blender): +X is the figure's left, -Y its front, +Z up. A rotation about X tips
whatever points up forward (and swings a hanging limb back); about Y it leans to the figure's left;
about Z it turns to the figure's left.

Moves (frames at 24 per second; each loops: its last frame equals its first):
  stand  4.0 s   a relaxed stance, breathing, a small shift of weight
  walk   1.1 s   a modest stride, arms swinging a little; legs never cross
  carry  1.25 s  walking with a sack on the right shoulder, the right hand on it
  fell   1.6 s   an axe swung at a slant from the right shoulder into a trunk in front, at waist height
  hew    1.3 s   an adze worked in the right hand down onto a beam at knee height in front, the left hand
                 on the left thigh
  stoop  2.6 s   bent over field work: the right hand reaches to the ground, gathers and comes up
  sit_a  6.0 s   sitting on the ground, legs folded to the right, leaning on the right hand, the left
                 hand in the lap, the head turning a little as in talk
  sit_b  7.0 s   sitting on the ground, the left knee drawn up, the right leg lying out, leaning back on
                 the right hand, the left forearm on the left knee, the head turned a little the other way
                 (two sittings, so that the family together never looks arranged; never hands on both
                 knees, never palms up)

Props for the moves (`figure_props.glb`, built here too): `prop_axe` and `prop_adze` hang on `grip_r`
(and the left hand closes on the axe's handle), `prop_sack` on `load`. Each prop is modelled in the
joint's rest frame with its origin at the joint, so the renderer adds it as a child of that joint.
Which move uses which prop is in `MOVE_PROPS`.

Rules kept in every frame (CONTRIBUTING section 3): no arm out to the side and never both arms
raised (the hands stay below the chin, the backswing ends beside the right shoulder); the legs of
a walk never cross (the thighs are held a little apart); a tool is only ever in a hand, at a slant,
its head off-centre on the handle, never upright before the body. No saw, no mallet swung alone, no
kneeling, no raised hands.
"""

import json
import math
import struct

import numpy as np
from mathutils import Euler, Matrix, Vector

import models_figures as F

FPS = 24
MOVES = [("stand", 4.0), ("walk", 1.1), ("carry", 1.25), ("fell", 1.6), ("hew", 1.4), ("stoop", 2.6), ("sit_a", 6.0), ("sit_b", 7.0)]
MOVE_PROPS = {"fell": {"grip_r": "prop_axe"}, "hew": {"grip_r": "prop_adze"}, "carry": {"load": "prop_sack"}}

_SKEL = {}


def skeleton():
    """The canonical joints the moves are solved on: a man of the family's middle size."""
    if "j" not in _SKEL:
        body = F.fit_body("male", 1.72)
        _SKEL["j"] = body["joints"]
        _SKEL["body"] = body
    return _SKEL["j"]


def E(x=0.0, y=0.0, z=0.0):
    return Euler((math.radians(x), math.radians(y), math.radians(z)), "XYZ").to_matrix()


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def keyed(keys, u):
    """Cyclic interpolation of keys [(u, value)], value a float or a tuple; smooth between keys."""
    keys = sorted(keys, key=lambda k: k[0])
    ext = keys + [(keys[0][0] + 1.0, keys[0][1])]
    u = u % 1.0
    if u < keys[0][0]:
        u += 1.0
    for (u0, v0), (u1, v1) in zip(ext, ext[1:]):
        if u0 <= u <= u1:
            t = smooth((u - u0) / max(1e-9, u1 - u0))
            if isinstance(v0, tuple):
                return tuple(a + (b - a) * t for a, b in zip(v0, v1))
            return v0 + (v1 - v0) * t
    return keys[0][1]


def fk(local, root=(0.0, 0.0, 0.0)):
    return F.skin_matrices(skeleton(), local, root)


def pos(S, bone, offset=(0.0, 0.0, 0.0)):
    J = skeleton()
    return S[bone] @ (Vector(J[bone]) + Vector(offset))


# ----- long hair down the back (step 26j, decision 218) ----------------------------------------------
# The hair's joints (models_figures.HAIR_JOINTS): `hair` hangs from the head where the hair leaves it,
# `hair_low` rides on the chest where the hair comes down onto the back. In every frame of every move
# `hair` is turned so that the line from it to `hair_low` lies where the chest has taken `hair_low`: the
# hair falls from the head onto the back, whatever the neck and the head do (they once levered it off
# the back as a fin, seen from the side, in the stoop and the hew). And `hair_low` is turned so that the
# line from it down the back to the small of the back (`F.HAIR_WAIST` below the chest's joint, a point
# the spine carries, as it carries the cloth there) lies as the chest and the spine have bent the back:
# the hair lies along the back where it bends, instead of going on straight from the shoulder blades and
# standing off it. Only the figures with long hair down the back carry the joints; the renderer leaves
# their tracks out for the others.


def hair_points():
    """The hair's joints and the point at the small of the back, on the canonical body at rest."""
    if "hair" not in _SKEL:
        J = skeleton()
        body = _SKEL["body"]
        C = F.back_point(body["V"], body["F"], J["chest"].z - F.HAIR_WAIST)
        _SKEL["hair"] = (Vector(J[F.HAIR_JOINT]), Vector(J[F.HAIR_LOW]), C)
    return _SKEL["hair"]


def hang_hair(L, root=(0.0, 0.0, 0.0)):
    """Sets the hair joints' turns in the local rotations L of one frame."""
    P, B, C = hair_points()
    for b in F.HAIR_JOINTS:
        L.pop(b, None)
    S, Rw = fk(L, root)
    Rc = Rw["chest"]
    b_now = S["chest"] @ B
    fall = F.rot_between(Rc @ (B - P), b_now - S[F.HAIR_JOINT] @ P) @ Rc
    lie = F.rot_between(Rc @ (C - B), S["spine"] @ C - b_now) @ Rc
    L[F.HAIR_JOINT] = Rw["head"].inverted() @ fall
    L[F.HAIR_LOW] = Rc.inverted() @ lie
    return L


# ----- legs and the ground -------------------------------------------------------------------------


def leg(local, side, fwd, flex, out=0.0, toe=0.0):
    """Thigh swung forward by `fwd` degrees and out by `out`, knee bent by `flex`, the foot kept level
    with the ground plus `toe` (toes down)."""
    s = 1.0 if side == "_l" else -1.0
    local["thigh" + side] = E(-fwd, -out * s, 0)
    local["shin" + side] = E(flex, 0, 0)
    local["foot" + side] = E(fwd - flex + toe, 0, 0)


def contact_points():
    J = skeleton()
    pts = []
    for side in ("_l", "_r"):
        pts.append(("foot" + side, Vector((0.0, 0.05, -J["foot" + side].z + 0.0))))  # heel under the ankle
        pts.append(("toe" + side, Vector((0.0, -0.05, 0.0))))
    return pts


def plant(local, extra=0.0):
    """Root height that sets the lowest point of the feet on the ground (as at rest)."""
    J = skeleton()
    S, _ = fk(local)
    low = 1e9
    for bone, off in contact_points():
        rest = (Vector(J[bone]) + off).z
        low = min(low, (S[bone] @ (Vector(J[bone]) + off)).z - rest)
    return (0.0, 0.0, -low + extra)


# ----- arms ----------------------------------------------------------------------------------------


def arm_ik(local, side, target, pole):
    """Two-bone IK: aims upper arm and forearm so the wrist reaches `target` (world), the elbow toward
    `pole` (a world direction)."""
    J = skeleton()
    S, Rw = fk(local)
    sh = S["upper_arm" + side] @ Vector(J["upper_arm" + side])
    L1 = (Vector(J["forearm" + side]) - Vector(J["upper_arm" + side])).length
    L2 = (Vector(J["hand" + side]) - Vector(J["forearm" + side])).length
    t = Vector(target)
    d = t - sh
    dist = min(d.length, (L1 + L2) * 0.999)
    dn = d.normalized()
    a = (L1 * L1 + dist * dist - L2 * L2) / (2 * dist)
    h = math.sqrt(max(0.0, L1 * L1 - a * a))
    pv = Vector(pole)
    pv = (pv - dn * pv.dot(dn)).normalized()
    elbow = sh + dn * a + pv * h
    wrist = sh + dn * dist
    d1 = (Vector(J["forearm" + side]) - Vector(J["upper_arm" + side])).normalized()
    d2 = (Vector(J["hand" + side]) - Vector(J["forearm" + side])).normalized()
    parent = Rw["shoulder" + side]
    Rw_up = F.rot_between(parent @ d1, elbow - sh) @ parent
    local["upper_arm" + side] = parent.inverted() @ Rw_up
    Rw_fo = F.rot_between(Rw_up @ d2, wrist - elbow) @ Rw_up
    local["forearm" + side] = Rw_up.inverted() @ Rw_fo
    return Rw_fo


def hand_to(local, side, Rw_fore, R_hand):
    local["hand" + side] = Rw_fore.inverted() @ R_hand


def tool_frame(D, B):
    """World rotation of a hand holding a tool whose handle points along D (grip to head) and whose
    blade points along B: in the rest frame the handle points forward (-Y) and the blade down (-Z)."""
    d = Vector(D).normalized()
    b = Vector(B)
    b = (b - d * b.dot(d)).normalized()
    a1, a2 = Vector((0, -1, 0)), Vector((0, 0, -1))
    Am = Matrix((a1, a2, a1.cross(a2))).transposed()
    Bm = Matrix((d, b, d.cross(b))).transposed()
    return Bm @ Am.transposed()


def wrist_for(side, G, R):
    """Where the wrist must be so that the palm's grip lands on G with the hand turned by R."""
    J = skeleton()
    return Vector(G) + R @ (Vector(J["hand" + side]) - Vector(J["grip" + side]))


def relaxed_hand(local, side, fwd=6.0):
    local["forearm" + side] = local.get("forearm" + side, E()) @ E(-fwd, 0, 0)


# ----- the moves -----------------------------------------------------------------------------------


def stand(u):
    w = 2 * math.pi * u
    L = {}
    L["hips"] = E(0, 1.2 * math.sin(w), 0)
    L["spine"] = E(1.0 + 0.6 * math.sin(w), -0.8 * math.sin(w), 0)
    L["chest"] = E(-0.6 * math.sin(2 * w), 0, 0)
    L["neck"] = E(1.5, 0, 0.8 * math.sin(w + 1.0))
    L["head"] = E(1.0 + 1.0 * math.sin(w + 0.5), 0, 0)
    for side, s in (("_l", 1), ("_r", -1)):
        L["upper_arm" + side] = E(-2 - 1.0 * math.sin(2 * w + s), 0, 0)
        L["forearm" + side] = E(-8, 0, 0)
    leg(L, "_l", 0.0, 2.0 + 2.0 * max(0.0, -math.sin(w)), 1.0)
    leg(L, "_r", 0.0, 2.0 + 2.0 * max(0.0, math.sin(w)), 1.0)
    return L, plant(L)


def walk_legs(L, u, A, lift=1.0):
    w = 2 * math.pi * u
    for side, ph in (("_l", 0.0), ("_r", 0.5)):
        v = (u + ph) % 1.0
        a = A * math.cos(2 * math.pi * v)
        swing = max(0.0, -math.sin(2 * math.pi * (v - 0.04)))
        stance = max(0.0, math.sin(2 * math.pi * v))
        flex = 5.0 + 48.0 * lift * swing ** 1.4 + 9.0 * stance ** 2
        # the foot rolls: heel down at the strike, flat in the stance, heel up and toes down as it
        # pushes off, level again as it swings through
        roll = keyed([(0.0, -6.0), (0.08, 0.0), (0.4, 0.0), (0.55, 14.0), (0.66, 8.0), (0.8, 0.0), (0.95, -6.0)], v)
        leg(L, side, a, flex, 2.5, roll)
    L["hips"] = E(0, 0, -4.0 * math.cos(w))
    L["spine"] = E(3.0, 0, 2.0 * math.cos(w))
    L["chest"] = E(0, 0, 2.5 * math.cos(w))
    L["neck"] = E(-2, 0, 0)
    return w


def walk(u, A=17.0):
    L = {}
    w = walk_legs(L, u, A)
    for side, ph in (("_l", 0.5), ("_r", 0.0)):
        a = 0.75 * A * math.cos(2 * math.pi * ((u + ph) % 1.0))
        L["upper_arm" + side] = E(-a, (2.0 if side == "_r" else -2.0), 0)
        L["forearm" + side] = E(-10 - 8 * max(0.0, a) / A, 0, 0)
    bob = 0.012 * (1 - math.cos(2 * w)) / 2
    root = plant(L)
    return L, (root[0], root[1], root[2] + bob * 0.0)


def carry(u):
    """A sack on the right shoulder and upper back; the right hand steadies it from the front and
    below (the forearm stays beside the face, never across it); the body leans a little forward."""
    L = {}
    walk_legs(L, u, 12.0, 0.85)
    L["spine"] = L["spine"] @ E(6.0, 4.0, 0)
    L["chest"] = L["chest"] @ E(2.0, 0, 0)
    L["neck"] = E(-4.0, -4.0, 0)
    a = 0.6 * 12.0 * math.cos(2 * math.pi * ((u + 0.5) % 1.0))
    L["upper_arm_l"] = E(-a, -3.0, 0)
    L["forearm_l"] = E(-12, 0, 0)
    S, _ = fk(L)
    J = skeleton()
    load = S["load"] @ Vector(J["load"])
    target = load + Vector((-0.05, -0.1, -0.1))
    Rf = arm_ik(L, "_r", target, (-0.55, -0.25, -0.8))
    S, Rw = fk(L)
    hand_to(L, "_r", Rf, Rw["chest"] @ E(-150, 0, -25))
    return L, plant(L)


def stance_apart(L, flex=10.0, lead=8.0, out=7.0):
    leg(L, "_l", lead, flex, out)
    leg(L, "_r", -lead * 0.6, flex + 4.0, out)


def two_hand(L, G, D, B, left_back=0.2):
    """Both hands on one handle: the right at G, the left nearer the handle's end."""
    R = tool_frame(D, B)
    Rf = arm_ik(L, "_r", wrist_for("_r", G, R), (-0.6, 0.1, -0.8))
    hand_to(L, "_r", Rf, R)
    S, Rw = fk(L)
    gl = Vector(G) - Vector(D).normalized() * left_back
    Rl = arm_ik(L, "_l", wrist_for("_l", gl, R), (0.6, 0.1, -0.8))
    hand_to(L, "_l", Rl, R)


def fell(u):
    # keys: (u, hands (grip of the right hand), handle direction, blade direction, chest turn, bend, knees)
    strike = ((-0.02, -0.4, 0.74), (0.35, -0.65, -0.68), (0.6, -0.4, 0.3), 14.0, 26.0, 20.0)
    after = ((-0.05, -0.36, 0.8), (0.32, -0.66, -0.6), (0.6, -0.4, 0.3), 12.0, 22.0, 18.0)
    # the handle never stands upright: at the top of the backswing it lies at a slant behind the
    # right shoulder, the head below the top of the head
    mid = ((-0.22, -0.25, 1.02), (-0.55, -0.45, 0.62), (0.3, -0.75, -0.4), -12.0, 7.0, 11.0)
    top = ((-0.28, -0.1, 1.14), (-0.75, 0.45, 0.45), (0.45, -0.75, 0.3), -32.0, 2.0, 9.0)
    # the axe comes back up quickly through the level (a moment between two frames), never resting there
    low = ((-0.08, -0.34, 0.86), (-0.45, -0.75, -0.42), (0.5, -0.5, 0.3), 6.0, 18.0, 16.0)
    high = ((-0.14, -0.3, 0.94), (-0.5, -0.6, 0.5), (0.45, -0.6, -0.1), 0.0, 13.0, 14.0)
    keys = [(0.0, after), (0.1, low), (0.135, high), (0.25, mid), (0.5, top), (0.62, strike), (0.74, strike)]

    def field(i):
        return keyed([(k, v[i]) for k, v in keys], u)

    G, D, B = field(0), field(1), field(2)
    turn, bend, knees = field(3), field(4), field(5)
    L = {}
    stance_apart(L, knees, 9.0, 8.0)
    L["spine"] = E(bend * 0.6, 0, turn * 0.5)
    L["chest"] = E(bend * 0.4, 0, turn * 0.5)
    L["neck"] = E(-bend * 0.5, 0, -turn * 0.6)
    L["head"] = E(-bend * 0.3, 0, -turn * 0.3)
    root = plant(L)
    # the hands are placed in the body's frame before the root drops
    two_hand(L, G, D, B, 0.22)
    return L, root


def hew(u):
    # the adze's edge meets the beam's top at knee height in front of the feet
    def frame(angle):
        # handle direction in the side plane: 0 = straight forward, positive = up
        a = math.radians(angle)
        D = Vector((0.08, -math.cos(a), math.sin(a)))
        B = Vector((0.0, -math.sin(a) * 0.3 + 0.0, -1.0))
        return D, B

    impact = Vector((-0.08, -0.62, 0.46))
    keys = [(0.0, (-42.0, 0.0)), (0.18, (-30.0, 0.35)), (0.55, (34.0, 1.0)), (0.7, (-42.0, 0.0))]
    ang, lift = keyed(keys, u)
    D, B = frame(ang)
    B = (B - D * B.dot(D)).normalized()
    L = {}
    stance_apart(L, 28.0, 14.0, 9.0)
    L["spine"] = E(38.0 - 6 * lift, 0, -4.0)
    L["chest"] = E(8.0 - 6 * lift, 0, -3.0)
    L["neck"] = E(-22.0, 0, 3.0)
    L["head"] = E(-8.0, 0, 0)
    root = plant(L)
    head_at = impact - B * 0.11
    G = head_at - D * 0.36 + Vector((0, 0.06, 0.26)) * lift
    R = tool_frame(D, B)
    Rf = arm_ik(L, "_r", wrist_for("_r", G - Vector(root), R), (-0.7, 0.3, -0.6))
    hand_to(L, "_r", Rf, R)
    # the left hand rests on the left thigh above the knee
    S, Rw = fk(L)
    J = skeleton()
    knee = S["shin_l"] @ Vector(J["shin_l"])
    hip = S["thigh_l"] @ Vector(J["thigh_l"])
    t = hip.lerp(knee, 0.72) + Vector((0.02, -0.07, 0.05))
    Rl = arm_ik(L, "_l", t, (0.7, 0.3, -0.4))
    hand_to(L, "_l", Rl, Rw["thigh_l"] @ E(-70, 0, 0))
    return L, root


def stoop(u):
    L = {}
    leg(L, "_l", 46.0, 82.0, 9.0)
    leg(L, "_r", 30.0, 64.0, 9.0)
    L["spine"] = E(70.0, 0, -6.0)
    L["chest"] = E(20.0, 0, -5.0)
    L["neck"] = E(-34.0, 0, 4.0)
    L["head"] = E(-16.0, 0, 0)
    root = plant(L)
    keys = [(0.0, (-0.16, -0.5, 0.09)), (0.25, (-0.08, -0.56, 0.08)), (0.45, (-0.2, -0.53, 0.09)), (0.7, (-0.2, -0.34, 0.4)), (0.85, (-0.18, -0.42, 0.25))]
    tx, ty, tz = keyed(keys, u)
    target = Vector((tx, ty, tz)) - Vector(root)
    Rf = arm_ik(L, "_r", target, (-0.6, 0.4, 0.3))
    S, Rw = fk(L)
    hand_to(L, "_r", Rf, Rf @ E(-20, 0, 0))
    J = skeleton()
    knee = S["shin_l"] @ Vector(J["shin_l"])
    hip = S["thigh_l"] @ Vector(J["thigh_l"])
    Rl = arm_ik(L, "_l", hip.lerp(knee, 0.8) + Vector((0.02, -0.08, 0.06)), (0.7, 0.3, 0.0))
    hand_to(L, "_l", Rl, Rw["thigh_l"] @ E(-70, 0, 0))
    return L, root


def seat_root():
    J = skeleton()
    return (0.0, 0.0, -(J["hips"].z - 0.13))


def ground_hand(L, side, at, root, pole):
    """A hand resting flat on the ground at `at` (world, after the root has dropped)."""
    Rf = arm_ik(L, side, Vector(at) - Vector(root) + Vector((0, 0, 0.075)), pole)
    # flat on the ground, the fingers pointing out to the side and back
    hand_to(L, side, Rf, E(0, 70.0 if side == "_r" else -70.0, 0) @ E(30.0, 0, 0))
    return Rf


def sit_a(u):
    """Sitting on the ground with both legs folded to the right, leaning on the right hand, the left
    hand in the lap, the head turned a little to the left as in talk."""
    w = 2 * math.pi * u
    root = seat_root()
    L = {}
    for side, fwd, flex in (("_l", 62.0, 128.0), ("_r", 50.0, 140.0)):
        leg(L, side, fwd, flex, 0.0)
        L["thigh" + side] = E(0, 0, 42.0) @ L["thigh" + side]
        L["foot" + side] = E(30.0, 0, 0)
    L["hips"] = E(0, -8.0, 10.0)
    L["spine"] = E(6.0 + 0.6 * math.sin(2 * w), -6.0, -4.0)
    L["chest"] = E(3.0 - 0.5 * math.sin(2 * w), 0, -4.0)
    turn = keyed([(0.0, 14.0), (0.3, 14.0), (0.45, 4.0), (0.7, 4.0), (0.85, 18.0)], u)
    L["neck"] = E(-4.0, 3.0, turn * 0.5)
    L["head"] = E(-2.0 + 1.0 * math.sin(w), 0, turn * 0.5)
    ground_hand(L, "_r", (-0.3, 0.12, 0.0), root, (-0.3, 0.6, 0.2))
    S, Rw = fk(L)
    lap = S["hips"] @ (skeleton()["hips"] + Vector((0.06, -0.2, 0.08)))
    Rf = arm_ik(L, "_l", lap + Vector((0.0, 0.0, 0.07)), (0.6, 0.2, -0.4))
    hand_to(L, "_l", Rf, Rf @ E(-40, 0, 20))
    return L, root


def sit_b(u):
    """Sitting on the ground, the left knee drawn up loosely, the right leg lying out in front, leaning
    back a little on the right hand; the left forearm rests on the left knee, the hand hanging down in
    front of it; the head turned a little to the right."""
    w = 2 * math.pi * u
    root = seat_root()
    L = {}
    leg(L, "_l", 72.0, 118.0, 8.0)
    leg(L, "_r", 80.0, 28.0, 0.0)
    L["thigh_r"] = E(0, 0, -16.0) @ L["thigh_r"]
    L["foot_r"] = E(-20.0, 0, 0)
    L["spine"] = E(-4.0 + 0.6 * math.sin(2 * w), 3.0, 3.0)
    L["chest"] = E(4.0 - 0.5 * math.sin(2 * w), 0, 3.0)
    turn = keyed([(0.0, -12.0), (0.35, -12.0), (0.5, -2.0), (0.75, -2.0), (0.9, -16.0)], u)
    L["neck"] = E(-3.0, -2.0, turn * 0.5)
    L["head"] = E(-1.0 + 1.0 * math.sin(w), 0, turn * 0.5)
    ground_hand(L, "_r", (-0.28, 0.2, 0.0), root, (-0.4, 0.6, 0.0))
    S, Rw = fk(L)
    J = skeleton()
    knee = S["shin_l"] @ Vector(J["shin_l"])
    Rf = arm_ik(L, "_l", knee + Vector((0.0, -0.07, -0.03)), (0.5, 0.3, -0.5))
    hand_to(L, "_l", Rf, Rf @ E(-15, 0, 0))
    return L, root




# ----- daily life in the settlements (decision 77), and the Nephilim (decisions 75, 76) -------------
# Nobody here turns to anyone, points, waves or raises both arms; every movement is about the work in
# hand. They are written into `villager_moves.glb` with the same skeleton.

VILLAGE_MOVES = [("smith", 1.0), ("talk_a", 4.0), ("talk_b", 5.0), ("eat", 4.0), ("sell", 4.0), ("browse", 5.0), ("carry_jar", 1.25), ("herd", 1.5),
                 ("stand_heavy", 5.0), ("walk_heavy", 1.5)]
VILLAGE_PROPS = {"smith": {"grip_r": "prop_hammer", "grip_l": "prop_tongs"}, "eat": {"grip_l": "prop_bowl"}, "sell": {"grip_r": "prop_pot"},
                 "carry_jar": {"grip_r": "prop_jar"}, "herd": {"grip_r": "prop_staff"}}
BOWL_HAND = E(-70.0, 0.0, 0.0)  # the left hand's turn while it holds the bowl (the prop is made for it)


def arms_down(L, a=4.0):
    for side in ("_l", "_r"):
        L["upper_arm" + side] = E(-a, 0, 0)
        L["forearm" + side] = E(-10, 0, 0)


def smith(u):
    """At the anvil (its top 0.75 m high, 0.55 m in front): the left hand holds the piece with tongs at
    a slant; the right hand strikes with the hammer, brought up beside the shoulder at a slant (never
    straight up) and down onto the piece."""
    L = {}
    stance_apart(L, 14.0, 6.0, 7.0)
    lift = keyed([(0.0, 0.0), (0.12, 0.0), (0.55, 1.0), (0.78, 0.0)], u)
    L["spine"] = E(16.0 - 4 * lift, 0, -6.0)
    L["chest"] = E(6.0, 0, -4.0 + 6 * lift)
    L["neck"] = E(-12.0, 0, 6.0)
    L["head"] = E(-8.0, 0, 0)
    root = plant(L)
    work = Vector((0.06, -0.52, 0.8)) - Vector(root)
    # tongs: held by the left hand, reaching down to the piece at a slant
    Gl = Vector((0.26, -0.26, 0.9)) - Vector(root)
    Rl_ = tool_frame(work - Gl, Vector((0, 0, 1)))
    Rf = arm_ik(L, "_l", wrist_for("_l", Gl, Rl_), (0.7, 0.3, -0.6))
    hand_to(L, "_l", Rf, Rl_)
    # hammer: from the strike on the piece to beside the right shoulder
    D_hit = Vector((0.25, -0.55, -0.8)).normalized()
    G_hit = work + Vector((0.0, 0.0, 0.04)) - D_hit * 0.3
    D_top = Vector((0.2, -0.55, 0.55)).normalized()
    G_top = Vector((-0.24, -0.22, 1.24)) - Vector(root)
    D = D_hit.lerp(D_top, lift).normalized()
    G = G_hit.lerp(G_top, lift)
    R = tool_frame(D, Vector((0, 0, -1)) if lift < 0.5 else Vector((0, -1, 0)))
    Rf = arm_ik(L, "_r", wrist_for("_r", G, R), (-0.7, 0.2, -0.6))
    hand_to(L, "_r", Rf, R)
    return L, root


def talk_a(u):
    """Standing and talking: a small turn of the head, the right hand moving a little at waist height."""
    w = 2 * math.pi * u
    L, root = stand(u)
    L["upper_arm_r"] = E(-16.0 - 4 * math.sin(2 * w), 4.0, 0)
    L["forearm_r"] = E(-40.0 - 8 * math.sin(3 * w + 0.5), 0, -8.0)
    L["hand_r"] = E(0, 0, 12.0 * math.sin(2 * w))
    L["neck"] = E(-2.0, 0, 6.0 * math.sin(w))
    L["head"] = E(2.0 + 3.0 * math.sin(2 * w + 1.0), 0, 4.0 * math.sin(w))
    return L, root


def talk_b(u):
    """Standing and talking, the weight on one leg, the left hand resting at the sash, a slow nod."""
    w = 2 * math.pi * u
    L = {}
    leg(L, "_l", 2.0, 10.0, 3.0)
    leg(L, "_r", -2.0, 2.0, 1.0)
    L["hips"] = E(0, 4.0, -3.0)
    L["spine"] = E(2.0, -4.0, 2.0)
    L["chest"] = E(0.5 * math.sin(w), 0, 2.0)
    L["neck"] = E(-2.0 + 3.0 * max(0.0, math.sin(2 * w)), 0, -5.0 + 4.0 * math.sin(w))
    L["head"] = E(2.0, 0, -3.0)
    L["upper_arm_r"] = E(-4.0, 0, 0)
    L["forearm_r"] = E(-12.0 - 6 * math.sin(w), 0, 0)
    root = plant(L)
    S, Rw = fk(L)
    J = skeleton()
    sash = S["spine"] @ (Vector(J["spine"]) + Vector((0.1, -0.15, -0.02)))
    Rf = arm_ik(L, "_l", sash + Vector((0.0, 0.0, 0.06)), (0.8, 0.4, -0.3))
    hand_to(L, "_l", Rf, Rf @ E(-20, 0, 25))
    return L, root


def eat(u):
    """Sitting on the ground with a bowl in the left hand, the right hand from the bowl to the mouth."""
    w = 2 * math.pi * u
    root = seat_root()
    L = {}
    leg(L, "_l", 72.0, 118.0, 8.0)
    leg(L, "_r", 80.0, 28.0, 0.0)
    L["thigh_r"] = E(0, 0, -16.0) @ L["thigh_r"]
    L["foot_r"] = E(-20.0, 0, 0)
    L["spine"] = E(10.0 + 0.6 * math.sin(2 * w), 0, 0)
    L["chest"] = E(4.0, 0, 0)
    L["neck"] = E(-4.0, 0, 0)
    L["head"] = E(4.0 * keyed([(0.0, 0.0), (0.3, 1.0), (0.45, 1.0), (0.6, 0.0)], u), 0, 0)
    S, Rw = fk(L, root)
    J = skeleton()
    bowl = S["spine"] @ (Vector(J["spine"]) + Vector((0.13, -0.3, 0.02))) - Vector(root)
    Rf = arm_ik(L, "_l", bowl + BOWL_HAND @ (Vector(J["hand_l"]) - Vector(J["grip_l"])), (0.8, 0.2, -0.5))
    hand_to(L, "_l", Rf, BOWL_HAND)
    S, Rw = fk(L, root)
    mouth = S["head"] @ (Vector(J["head"]) + Vector((0.0, -0.1, 0.0))) - Vector(root)
    # the right hand rests on the right knee, dips into the bowl from its near side, goes to the mouth
    rest = S["shin_r"] @ (Vector(J["shin_r"])) - Vector(root) + Vector((0.0, -0.02, 0.08))
    dip = bowl + Vector((-0.07, 0.0, 0.1))
    to_bowl = keyed([(0.0, 0.0), (0.1, 0.0), (0.22, 1.0), (0.7, 1.0), (0.85, 0.0)], u)
    reach = keyed([(0.0, 0.0), (0.24, 0.0), (0.38, 1.0), (0.46, 1.0), (0.62, 0.0)], u)
    target = rest.lerp(dip, to_bowl).lerp(mouth + Vector((-0.02, -0.04, -0.05)), reach)
    Rf = arm_ik(L, "_r", target, (-0.8, 0.2, -0.5))
    hand_to(L, "_r", Rf, Rf @ E(-40.0 * reach, 0, 0))
    return L, root


def sell(u):
    """Behind a stall: the right hand sets a pot down on the board and lifts it again; the left hand
    weighs something in the palm at waist height."""
    L = {}
    leg(L, "_l", 4.0, 8.0, 4.0)
    leg(L, "_r", -2.0, 6.0, 4.0)
    down = keyed([(0.0, 0.0), (0.25, 1.0), (0.45, 1.0), (0.7, 0.0)], u)
    L["spine"] = E(8.0 + 18.0 * down, 0, -3.0)
    L["chest"] = E(3.0, 0, 0)
    L["neck"] = E(-6.0 - 6 * down, 0, 0)
    L["head"] = E(-4.0, 0, 0)
    root = plant(L)
    G = Vector((-0.16, -0.38, 1.0)).lerp(Vector((-0.12, -0.5, 0.52)), down) - Vector(root)
    R = Matrix.Identity(3)
    Rf = arm_ik(L, "_r", wrist_for("_r", G, R), (-0.7, 0.4, -0.4))
    hand_to(L, "_r", Rf, R)
    S, Rw = fk(L)
    J = skeleton()
    bob = 0.03 * math.sin(2 * math.pi * u * 3)
    palm = S["spine"] @ (Vector(J["spine"]) + Vector((0.2, -0.28, 0.05 + bob)))
    Rf = arm_ik(L, "_l", palm, (0.8, 0.3, -0.4))
    hand_to(L, "_l", Rf, Rf @ E(-60, 0, 0))
    return L, root


def browse(u):
    """Bent a little over goods on the ground or a low board; the right hand turns something over."""
    w = 2 * math.pi * u
    L = {}
    leg(L, "_l", 10.0, 16.0, 5.0)
    leg(L, "_r", 2.0, 8.0, 5.0)
    L["spine"] = E(28.0 + 2 * math.sin(w), 0, 4.0 * math.sin(w))
    L["chest"] = E(8.0, 0, 0)
    L["neck"] = E(-16.0, 0, 6.0 * math.sin(w))
    L["head"] = E(-6.0, 0, 0)
    root = plant(L)
    target = Vector((-0.12 + 0.04 * math.sin(w), -0.55, 0.5 + 0.03 * math.sin(2 * w))) - Vector(root)
    Rf = arm_ik(L, "_r", target, (-0.7, 0.4, -0.3))
    hand_to(L, "_r", Rf, Rf @ E(-20, 0, 15 * math.sin(2 * w)))
    S, Rw = fk(L)
    J = skeleton()
    knee = S["shin_l"] @ Vector(J["shin_l"])
    hip = S["thigh_l"] @ Vector(J["thigh_l"])
    Rl = arm_ik(L, "_l", hip.lerp(knee, 0.6) + Vector((0.03, -0.08, 0.05)), (0.7, 0.3, -0.3))
    hand_to(L, "_l", Rl, Rw["thigh_l"] @ E(-70, 0, 0))
    return L, root


# The water jar is carried in front of the body in both arms, below the chest (never on the shoulder
# beside or behind the head, where a round jar would read as a ring round it): its centre in the body's
# frame, and the right hand's turn while it holds it (figure_props' prop_jar is made for this turn).
JAR_CENTRE = Vector((0.0, -0.25, 0.93))
JAR_HAND = E(-50.0, 0.0, 0.0)
JAR_GRIP_R = JAR_CENTRE + Vector((-0.16, 0.0, 0.03))
JAR_GRIP_L = JAR_CENTRE + Vector((0.16, 0.0, 0.03))


def carry_jar(u):
    """Walking with a water jar held in front of the body in both arms, below the chest; the elbows
    down at the sides (no arm raised, none out to the side)."""
    L = {}
    walk_legs(L, u, 12.0, 0.85)
    L["spine"] = L["spine"] @ E(-3.0, 0, 0)  # leaning back a little against the weight
    L["neck"] = E(2.0, 0, 0)
    root = plant(L)
    bob = Vector((0.0, 0.0, 0.01 * math.sin(4 * math.pi * u)))
    Rf = arm_ik(L, "_r", wrist_for("_r", JAR_GRIP_R + bob, JAR_HAND), (-0.4, 0.5, -0.75))
    hand_to(L, "_r", Rf, JAR_HAND)
    Rl = arm_ik(L, "_l", wrist_for("_l", JAR_GRIP_L + bob, JAR_HAND), (0.4, 0.5, -0.75))
    hand_to(L, "_l", Rl, JAR_HAND)
    return L, root


def herd(u):
    """A slow walk behind the animals, the staff in the right hand held low at a slant, its tip
    toward the ground ahead (never upright before the body, never across it)."""
    L = {}
    walk_legs(L, u, 12.0, 0.8)
    a = 0.5 * 12.0 * math.cos(2 * math.pi * ((u + 0.5) % 1.0))
    L["upper_arm_l"] = E(-a, -2.0, 0)
    L["forearm_l"] = E(-12, 0, 0)
    swing = math.cos(2 * math.pi * u)
    G = Vector((-0.26, -0.2 - 0.04 * swing, 0.86))
    D = Vector((-0.12, -0.72, -0.68 - 0.06 * swing)).normalized()
    R = tool_frame(D, Vector((0, 0, -1)))
    Rf = arm_ik(L, "_r", wrist_for("_r", G, R), (-0.6, 0.4, -0.5))
    hand_to(L, "_r", Rf, R)
    return L, plant(L)


def stand_heavy(u):
    """One of the Nephilim standing: the weight on the right leg, the right hand resting on the belt,
    the left arm hanging, breathing; the head turns slowly. No crossed arms, never both hands on the hips."""
    w = 2 * math.pi * u
    L = {}
    leg(L, "_r", 0.0, 2.0, 3.0)
    leg(L, "_l", 6.0, 14.0, 6.0)
    L["hips"] = E(0, -4.0, 4.0)
    L["spine"] = E(1.0 + 0.8 * math.sin(w), 3.0, -2.0)
    L["chest"] = E(-1.0 * math.sin(w), 0, -2.0)
    L["neck"] = E(-1.0, 0, 5.0 * math.sin(w))
    L["head"] = E(1.0, 0, 3.0 * math.sin(w))
    L["upper_arm_l"] = E(-3.0, -3.0, 0)
    L["forearm_l"] = E(-8.0, 0, 0)
    root = plant(L)
    S, Rw = fk(L)
    J = skeleton()
    belt = S["hips"] @ (Vector(J["hips"]) + Vector((-0.17, -0.16, 0.12)))
    Rf = arm_ik(L, "_r", belt + Vector((0.0, 0.0, 0.07)), (-0.6, 0.6, -0.4))
    hand_to(L, "_r", Rf, Rw["hips"] @ E(-20, 0, -10))
    return L, root


def walk_heavy(u):
    """One of the Nephilim walking: a slow, heavy stride, the body swaying from side to side."""
    L = {}
    w = walk_legs(L, u, 19.0, 0.9)
    L["hips"] = E(0, 3.0 * math.sin(w), -7.0 * math.cos(w))
    L["spine"] = E(5.0, -3.0 * math.sin(w), 4.0 * math.cos(w))
    L["chest"] = E(0, 0, 3.0 * math.cos(w))
    for side, ph in (("_l", 0.5), ("_r", 0.0)):
        a = 0.45 * 19.0 * math.cos(2 * math.pi * ((u + ph) % 1.0))
        L["upper_arm" + side] = E(-a, (4.0 if side == "_r" else -4.0), 0)
        L["forearm" + side] = E(-14, 0, 0)
    return L, plant(L)


VILLAGE_FUNCS = {"smith": smith, "talk_a": talk_a, "talk_b": talk_b, "eat": eat, "sell": sell, "browse": browse, "carry_jar": carry_jar, "herd": herd,
                 "stand_heavy": stand_heavy, "walk_heavy": walk_heavy}

FUNCS = {"stand": stand, "walk": walk, "carry": carry, "fell": fell, "hew": hew, "stoop": stoop, "sit_a": sit_a, "sit_b": sit_b}
FUNCS.update(VILLAGE_FUNCS)
DURATION = dict(MOVES)
DURATION.update(dict(VILLAGE_MOVES))


def sample(move):
    """Frames of a move: list of ({bone: Matrix3}, root offset)."""
    dur = DURATION[move]
    n = round(dur * FPS)
    out = []
    for i in range(n + 1):
        u = (i % n) / n
        L, root = FUNCS[move](u)
        out.append((hang_hair(L, root), root))
    return out, n


def walk_speed(moves=("walk", "carry")):
    """Metres per second at which the renderer should move a walking figure (the stance foot's speed
    backwards under the body, averaged over the stance)."""
    res = {}
    J = skeleton()
    for move in moves:
        frames, n = sample(move)
        xs = []
        for L, root in frames[: n // 2]:
            S, _ = fk(L, root)
            xs.append((S["foot_r"] @ Vector(J["foot_r"])).y)
        dur = DURATION[move]
        # the right foot is planted during the first half of the loop
        res[move] = round(abs(max(xs) - min(xs)) / (dur / 2) * 0.8, 2)
    return res


# ----- writing figure_moves.glb ----------------------------------------------------------------------


def to_gltf_vec(v):
    return (v[0], v[2], -v[1])


def to_gltf_quat(m):
    q = m.to_quaternion()
    return (q.x, q.z, -q.y, q.w)


def write_moves(path, moves=None, props=None, speeds=("walk", "carry")):
    """A glTF file with the skeleton's nodes (no mesh) and one animation per move."""
    J = skeleton()
    nodes = [{"name": "figure_rig", "children": [1]}]
    index = {}
    for b, _p in F.BONES:
        index[b] = len(nodes)
        nodes.append({"name": b})
    for b, p in F.BONES:
        node = nodes[index[b]]
        h = Vector(J[b]) - (Vector(J[p]) if p else Vector())
        node["translation"] = [round(c, 6) for c in to_gltf_vec(h)]
        kids = [index[c] for c, pp in F.BONES if pp == b]
        if kids:
            node["children"] = kids
    blob = bytearray()
    accessors, views, anims = [], [], []

    def add(arr, typ, minmax=False):
        a = np.asarray(arr, dtype="<f4")
        off = len(blob)
        blob.extend(a.tobytes())
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": off, "byteLength": a.nbytes})
        acc = {"bufferView": len(views) - 1, "componentType": 5126, "count": int(a.shape[0]), "type": typ}
        if minmax:
            acc["min"] = [float(a.min())]
            acc["max"] = [float(a.max())]
        accessors.append(acc)
        return len(accessors) - 1

    for move, dur in (moves or MOVES):
        frames, n = sample(move)
        times = add([[i / FPS] for i in range(n + 1)], "SCALAR", True)
        channels, samplers = [], []
        for b, _p in F.BONES:
            qs = []
            prev = None
            for L, _root in frames:
                q = list(to_gltf_quat(L.get(b, Matrix.Identity(3))))
                if prev is not None and sum(x * y for x, y in zip(q, prev)) < 0:
                    q = [-x for x in q]
                qs.append(q)
                prev = q
            if all(abs(q[3]) > 0.999999 for q in qs):
                continue
            samplers.append({"input": times, "output": add(qs, "VEC4"), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": index[b], "path": "rotation"}})
        tr = [to_gltf_vec(root) for _L, root in frames]
        if any(abs(c) > 1e-6 for t in tr for c in t):
            samplers.append({"input": times, "output": add(tr, "VEC3"), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": index["root"], "path": "translation"}})
        anims.append({"name": move, "channels": channels, "samplers": samplers})
    doc = {
        "asset": {"version": "2.0", "generator": "Project Tevah tools/blender/figures_moves.py", "copyright": "Project Tevah"},
        "scene": 0,
        "scenes": [{"name": "figure_moves", "nodes": [0]}],
        "nodes": nodes,
        "animations": anims,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
        "extras": {"fps": FPS, "props": props if props is not None else MOVE_PROPS, "walkSpeed": walk_speed(speeds)},
    }
    js = json.dumps(doc, separators=(",", ":"), sort_keys=True).encode("utf-8")
    while len(js) % 4:
        js += b" "
    total = 12 + 8 + len(js) + 8 + len(blob)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, total))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A))
        fh.write(js)
        fh.write(struct.pack("<II", len(blob), 0x004E4942))
        fh.write(bytes(blob))
    return doc["extras"]
