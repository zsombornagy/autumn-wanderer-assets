// The pose of the skeleton each frame, from the character's state: recorded strides (gait.ts) while walking and running, posed in code
// otherwise. The feet are planted on the ground, slopes and stairs, legs and arms are solved with two-bone IK, and the body leans with speed and wind
import {
  UP,
  add,
  clamp,
  cross,
  fromTo,
  len,
  lerp,
  mad,
  mix3,
  mul,
  norm,
  qchain,
  qmul,
  qrot,
  quat,
  slerp,
  sstep,
  sub,
  writeRigid,
  dot,
  vnoise,
} from '../math.js';
import { B, GRIP, HAT, REST, handAt } from './body.js';
import { LEFT, MOMENT, RIGHT, gait } from './gait.js';
import { GLIDE_TILT, LIFT, LIFT_RUN } from './motion.js';
import type { Character, Rest } from './character.js';
import type { Quat, Vec3 } from '../math.js';

/** A foot in the body frame: position, how it is turned (pitch: toes down), where the knee points, and how firmly it stands (1 planted, 0 swinging) */
interface Foot {
  p: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  knee: number;
  planted: number;
}

const TAU = 2 * Math.PI,
  X: Vec3 = [1, 0, 0],
  Z: Vec3 = [0, 0, 1];
const off = (a: number, b: number) => sub(REST[a], REST[b]),
  rx = (a: number) => quat(a, X),
  ry = (a: number) => quat(a, UP),
  rz = (a: number) => quat(a, Z);
const THIGH = len(off(5, 4)),
  SHIN = len(off(6, 5));

/** Returns joint and end position. Close to full reach the target is eased in, which avoids knee snapping */
function ik(a: Vec3, target: Vec3, l1: number, l2: number, pole: Vec3, ease = 0.955): [joint: Vec3, end: Vec3] {
  const v = sub(target, a),
    D = len(v),
    full = l1 + l2,
    soft = full * ease,
    rest = full * 0.998 - soft,
    L = D > soft ? soft + rest * (1 - Math.exp(-(D - soft) / rest)) : D,
    d = mul(v, 1 / Math.max(D, 1e-5));
  const ca = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L),
    sa = Math.sqrt(Math.max(0, 1 - ca * ca)),
    pn = norm(mad(pole, d, -dot(pole, d)));
  return [add(mad(a, d, l1 * ca), mul(pn, l1 * sa)), mad(a, d, L)];
}
const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** The grip on the brim: where along it from the right towards the front, and how much steeper than the straw the hand stands, radians;
 *  then how far the fingers bend at the knuckles and the next joint, and the thumb at its root */
const GRASP = { round: 0.3, steep: 0.44, knuckles: 0.33, tips: 0.33, thumb: 0.55 };
/** Half the width and the depth of the trunk at the waist, dressed and with room for a forearm in its sleeve; its middle, from the spine */
const TRUNK = { wide: 0.275, deep: 0.3, z: 0.01 };
/** how much further out the rolled cloak reaches where it passes under the left arm */
const ROLL = 0.055;
/** The left sleeve hangs in a bag inside the elbow, wider than the arm: points of it in the rest pose, which must stay outside of the roll */
const BAG: Vec3[] = [
    [0.19, 1.085, -0.02],
    [0.19, 1.085, 0.08],
    [0.21, 1.13, 0.08],
  ],
  /** how far out the roll reaches there, m, with a little air, and its height from the spine */
  UNDER_ARM = { wide: 0.225, y: -0.02, high: 0.085 };
/** The hand of a runner from the shoulder, as the chest is turned: sideways (outwards), up and ahead; and where the elbow points. The elbow stays bent at
 *  a little wider than a right angle and close to the side: behind, the hand passes the hip, in front it drives ahead, no higher than the chest, and not across it */
const PUMP = {
  back: [0.075, -0.4, -0.17],
  mid: [0.085, -0.43, 0.09],
  front: [0.01, -0.21, 0.33],
  elbow: [0.1, -0.5, -1],
};
/** How far a runner leans ahead, radians */
const LEAN = 0.24;
/** and walking, when the arms hang down and pass the narrower hips */
const HIPS = 0.235;
/** Swings an arm (its upper bone u, on side s) outwards until the forearm and the hand pass beside the trunk or before it instead of through
 *  it: whoever was recorded running wore no jacket and sash. roll: the rolled cloak, which comes round under the left arm, is in the way too. First the whole arm from the shoulder, then the rest from the elbow */
function clearOfTrunk(P: Vec3[], Q: Quat[], u: number, s: number, run: number, roll: boolean) {
  const back = conj(Q[1]),
    wide = lerp(HIPS, TRUNK.wide, Math.min(1, run * 2)),
    /** how far out a point of the forearm has to go, m */
    lacks = (p: Vec3) => {
      const l = qrot(back, sub(p, P[1])),
        z = (l[2] - TRUNK.z) / TRUNK.deep,
        d = wide * Math.max(0, 1 - z * z) + (roll && s > 0 ? ROLL * Math.exp(-(((l[1] - 0.02) / 0.11) ** 2)) : 0) - s * l[0];
      return z * z >= 1.15 ? 0 : 0.012 * Math.log(1 + Math.exp(d / 0.012)) * sstep(1.15, 0.9, z * z);
    },
    hand = () => mad(P[u + 2], qrot(Q[u + 2], off(u + 2, u + 1)), 0.3),
    swing = (from: number, share: number) => {
      const e = P[from],
        h = hand(),
        out = qrot(Q[1], [s, 0, 0]),
        // what a turn moves outwards, less the more the arm already points that way or the other
        gain = Math.max(len(cross(norm(sub(h, e)), out)), 0.4);
      let angle = 0;
      for (const t of from === u ? [0.1, 0.3, 0.6, 0.9] : [0.4, 0.6, 0.8, 1]) {
        const p = mix3(P[u + 1], h, t),
          d = sub(p, e);
        angle = Math.max(angle, lacks(p) / (Math.max(len(d), 0.1) * gain));
      }
      // about the axis that takes the arm straight outwards
      const axis = norm(cross(sub(h, e), out)),
        q = quat(Math.min(angle * share, 1.2), axis);
      for (let b = from; b <= u + 2; b++) {
        P[b] = add(e, qrot(q, sub(P[b], e)));
        Q[b] = qmul(q, Q[b]);
      }
    };
  /** the sleeve's bag out of the roll, by a turn of the arm about the shoulder */
  const unroll = () => {
    const out = qrot(Q[1], [s, 0, 0]);
    let angle = 0,
      axis = out;
    for (const rest of BAG) {
      const on = (b: number) => add(P[b], qrot(Q[b], sub(rest, REST[b]))),
        p = mix3(on(u), on(u + 1), 0.5),
        l = qrot(back, sub(p, P[1])),
        d =
          (UNDER_ARM.wide + 0.03 * run) * sstep(1.5, 0.8, Math.abs(l[1] - UNDER_ARM.y) / UNDER_ARM.high) * sstep(0.3, 0.2, Math.abs(l[2])) -
          l[0],
        arm = sub(p, P[u]),
        across = cross(arm, out),
        a = (0.008 * Math.log(1 + Math.exp(d / 0.008))) / Math.max(len(across), 0.15);
      if (a > angle) [angle, axis] = [a, norm(across)];
    }
    const q = quat(Math.min(angle, 0.6), axis);
    for (let b = u; b <= u + 2; b++) {
      P[b] = add(P[u], qrot(q, sub(P[b], P[u])));
      Q[b] = qmul(q, Q[b]);
    }
  };
  // mostly from the shoulder, so that the arm hangs straight and clear of the skirt; the elbow makes up only what is left
  swing(u, 0.85);
  for (let i = 0; i < 4; i++) swing(u + 1, 1);
  if (roll && s > 0) for (let i = 0; i < 2; i++) unroll();
}
/** The right hand on the brim of the hat, for a head at p turned by q: the fingers over the straw, the thumb under it, the edge in between.
 *  facing: how far the head is turned; the hand stays at the wanderer's right while the round hat turns in it */
function onBrim(p: Vec3, q: Quat, facing: number): { wrist: Vec3; hand: Quat } {
  const a = GRASP.round - facing,
    turn = qmul(q, HAT.tip),
    out: Vec3 = [-Math.cos(a), 0, Math.sin(a)],
    dirIn = (along: number, above: number) => qrot(turn, add(mul(out, -along), [0, above, 0])),
    pitch = HAT.slope + GRASP.steep,
    d = dirIn(Math.cos(pitch), Math.sin(pitch)),
    n = dirIn(Math.sin(pitch), -Math.cos(pitch)),
    first = fromTo(GRIP.dir, d),
    hand = qmul(fromTo(qrot(first, GRIP.normal), n), first),
    edge = add(p, add(qrot(q, sub(HAT.at, REST[3])), qrot(turn, mul(out, HAT.r))));
  return { wrist: mad(mad(edge, d, -0.073), n, -0.025), hand };
}
/** How far the fingers of a hand that hangs are bent already (tools/people.ts), at the knuckles and the next joint, and the thumb, radians */
const HANG = { knuckles: 0.3, tips: 0.62, thumb: 0.3 },
  HANDS = [handAt(1), GRIP].map(h => norm(cross(h.dir, h.normal)));
/** Bends the fingers and the thumb from how they hang by so many radians */
function bendFingers(P: Vec3[], Q: Quat[], s: number, knuckles: number, tips: number, thumb: number) {
  const L = s > 0,
    fold = HANDS[L ? 0 : 1],
    bend = (b: number, parent: number, angle: number) => {
      P[b] = add(P[parent], qrot(Q[parent], off(b, parent)));
      Q[b] = qmul(Q[parent], quat(angle, fold));
    },
    [hand, fingers, tip, th] = L ? [B.handL, B.fingersL, B.tipsL, B.thumbL] : [B.handR, B.fingersR, B.tipsR, B.thumbR];
  bend(fingers, hand, knuckles);
  bend(tip, fingers, tips);
  bend(th, hand, thumb);
}
/** This frame's moment of the stride, reused */
const now = new Float32Array(MOMENT);
/** The rotation in channels i to i + 2: an axis times an angle, k of it */
function recorded(i: number, k = 1): Quat {
  const v: Vec3 = [now[i], now[i + 1], now[i + 2]],
    a = len(v);
  return a < 1e-6 ? [0, 0, 0, 1] : quat(a * k, mul(v, 1 / a));
}
/** A foot in the body frame, from the recorded stride. While it stands it goes back exactly as fast as the body goes forward, so it never slides */
function foot(c: Character, s: number): Foot {
  const { fade } = c,
    o = s > 0 ? LEFT : RIGHT,
    // going up, each foot lands further ahead, on a higher tread, and is lifted off before it is left far below the hips; going down, behind
    ahead = 0.17 * clamp(c.climb, -1, 1);
  return {
    p: [
      lerp(s * 0.105, s * Math.max(s * now[o], lerp(0.035, 0.078, c.run)), fade),
      Math.max(now[o + 1], 0) * fade,
      (now[o + 2] * c.stepScale + ahead) * fade + (1 - fade) * (s > 0 ? 0.055 : -0.045),
    ],
    yaw: lerp(s * 0.19, now[o + 3], fade) + s * c.manner.toes,
    pitch: now[o + 4] * fade,
    roll: now[o + 5] * fade,
    knee: lerp(s * 0.2, now[o + 6], fade) + s * c.manner.toes * 0.8,
    planted: Math.max(now[o + 13], 1 - fade),
  };
}

/** Poses the skeleton for this frame into c.skin. v: the pace the legs show (on a slope more than the speed over the ground; the steps are shorter), brace: leaning into a headwind */
export function pose(c: Character, v: number, brace: number) {
  const { run, phase, time, turn, gaze, world: w, pos } = c,
    { sin, cos, max, min } = Math,
    qH = ry(c.heading),
    amp = c.fade,
    idle = 1 - amp;
  gait(now, v, run, phase, c.strides, 1);
  const breath = sin(time * 1.55) * lerp(1, 1.6, run),
    shift = sin(time * 0.42) * idle,
    fL = foot(c, 1),
    fR = foot(c, -1);
  const { air, crouch, leap, lead, manner } = c,
    ground = 1 - air;
  const gnd = (p: Vec3, dz = 0) => {
      const q = add(pos, qrot(qH, [p[0], 0, p[2] + dz]));
      return clamp(w.ground(q[0], q[2], pos[1], true) - pos[1], -0.4, 0.4) * ground;
    },
    gL = gnd(fL.p),
    gR = gnd(fR.p);
  fL.p[1] += gL;
  fR.p[1] += gR;
  // in the air: knees tuck at the top of the arc and the feet reach for the ground before landing. A running leap splits the legs
  const tuck = c.flying ? 1 - (c.vy / lerp(LIFT, LIFT_RUN, leap)) ** 2 : 0;
  if (air > 0.001)
    for (const [f, s] of [
      [fL, 1],
      [fR, -1],
    ] as const) {
      const front = s === lead,
        standing = { p: [s * 0.1, 0.06 + 0.3 * tuck, 0.06 + 0.06 * tuck] as Vec3, pitch: 0.45 - 0.5 * tuck },
        leaping = front
          ? { p: [s * 0.08, 0.16 + 0.12 * tuck, 0.58 - 0.12 * (1 - tuck)] as Vec3, pitch: -0.3 }
          : { p: [s * 0.08, 0.3 + 0.12 * tuck, -0.6] as Vec3, pitch: 1.1 };
      const t = mix3(standing.p, leaping.p, leap);
      f.p = mix3(f.p, t, air);
      f.pitch = lerp(f.pitch, lerp(standing.pitch, leaping.pitch, leap), air);
      f.planted *= ground;
    }
  // gliding: the body tips forward (tilt), legs together and trailing with the toes pointed, the feet a little out of reach so the knees straighten. Near the ground it flares upright and the feet come under it
  const { glide } = c,
    tilt = glide * sstep(0.12, 0.9, c.height),
    flare = glide > 0.001 ? 1 - tilt / glide : 0;
  if (glide > 0.001)
    for (const [f, s] of [
      [fL, 1],
      [fR, -1],
    ] as const) {
      f.p = mix3(f.p, [s * 0.1, lerp(-0.12, 0.08, flare), lerp(-0.2, 0.16, flare)], glide);
      f.pitch = lerp(f.pitch, lerp(0.9, 0, flare), glide);
    }
  [fL, fR].forEach((f, i) => {
    c.planted[i] = f.planted > 0.5 && amp > 0.4;
  });
  // the hips follow the ground under the feet: on uneven ground, the lower foot; up or down a steady slope or a stair, where one foot is
  // always higher than the other, their middle, which is where the body already is. Eased, so a foot crossing onto the next tread does not
  // jerk them a tread's height
  const steady = sstep(0.25, 0.6, Math.abs(c.climb)),
    hg = lerp(min(gL, gR) * 0.8 + (max(gL, gR) - min(gL, gR)) * 0.1, (gL + gR) * 0.5 * 0.6, steady);
  c.hipGround = c.fresh ? hg : c.hipGround + (hg - c.hipGround) * (1 - Math.exp(-c.dt * lerp(30, 3, steady)));
  const own = amp * ground * (1 - glide), // how much of the pose is the recorded stride
    /** a runner's hips swing and turn less than the recorded ones: the drive goes ahead */
    calm = lerp(1, 0.5, run),
    hipAt: Vec3 = [
      now[0] * own * manner.sway * calm + shift * 0.028,
      0.98 +
        (now[1] - 0.94) * own * (1 - 0.65 * steady) * lerp(1, 0.8, run) -
        0.025 * run * own -
        crouch * 0.24 -
        idle * 0.012 +
        c.hipGround +
        breath * 0.0015,
      now[2] * own - 0.01 * idle - 0.12 * manner.stoop,
    ];
  const lean =
      (0.015 +
        0.2 * run * (1 - own) +
        // who was recorded ran upright on a treadmill; across country the body leans into it
        LEAN * run * own * sstep(2.8, 6, c.speed) +
        clamp(c.accel * 0.03, -0.1, 0.16) * ground +
        brace +
        manner.stoop +
        crouch * lerp(0.3, 0.12, run) +
        air * lerp(0.12 * tuck, 0.08, leap)) *
      (1 - 0.7 * c.glide),
    roll = clamp(-turn * lerp(0.03, 0.06, run) * amp, -0.2, 0.2) - c.side;
  // now and then a walker glances aside
  const glance = vnoise(time * 0.19, 7.7, 2.3),
    look = Math.sign(glance) * sstep(0.35, 0.7, Math.abs(glance)) * 0.42 * amp * (1 - run),
    list = shift * 0.045,
    // the lean into speed, wind and turns comes on top of the recorded stride
    qP = qmul(qchain(rx(lean * 0.35), rz(roll * 0.4 + list)), recorded(3, own * manner.sway * calm)),
    qC = qmul(
      qchain(ry(gaze * 0.18), rx(lean * 1.05 - 0.02 + breath * 0.009), rz(roll - list * 0.7)),
      recorded(6, own * manner.sway * lerp(1, 0.75, run)),
    ),
    qS = slerp(qP, qC, 0.55),
    // the hips swing about the point between them
    hip = sub(add(hipAt, [0, -0.04, 0]), qrot(qP, [0, -0.04, 0]));
  // the head stays level, leads into turns and follows the camera
  const facing = gaze * 0.75 + clamp(turn * 0.1, -0.35, 0.35) + sin(time * 0.31) * 0.16 * idle + look + now[7] * 0.2 * own;
  const qN = qchain(
    ry(facing),
    rx(0.05 - tilt * GLIDE_TILT * 0.75 + lean * 0.3 + c.bow + sin(time * 0.5) * 0.02 + 0.03 * vnoise(time * 0.27, 1.3, 5.1) * amp),
    rz(roll * 0.35 + list * 0.45 + now[8] * 0.25 * own),
  );
  const ankle = (f: Foot): [Vec3, Quat] => {
      const slope = f.planted > 0.5 ? -Math.atan2(gnd(f.p, 0.1) - gnd(f.p, -0.08), 0.18) : 0,
        pivot: Vec3 = [0, -0.072, f.pitch > 0 ? 0.115 : -0.045],
        way = ry(f.yaw),
        q = qchain(way, rz(f.roll), rx(f.pitch));
      return [add(add(f.p, [0, 0.085, 0]), sub(qrot(way, pivot), qrot(q, pivot))), qmul(rx(slope * 0.8), q)];
    },
    aL = ankle(fL),
    aR = ankle(fR);
  // never ask a planted leg for more than its length. A foot coming down takes its share of the weight before it is planted, so the hips
  // sink into the step over the last few centimetres instead of dropping in one frame at heel strike
  // the hips drop as far as a leg needs at once, but rise again over a few frames: when the back foot leaves the ground while running they
  // would otherwise jump up 4 cm in one frame, and the head would bob twice in every step
  const free = hip[1];
  for (const [f, a, t, g] of [
    [fL, aL[0], 4, gL],
    [fR, aR[0], 7, gR],
  ] as const) {
    // a foot already rolling over its toes asks little: its heel rises instead (below)
    const load = (f.planted > 0.5 ? 1 : (1 - sstep(0.02, 0.16, f.p[1] - g)) * (1 - air)) * (1 - 0.85 * own * sstep(0.1, 0.5, f.pitch));
    if (load < 0.001) continue;
    const h = add(hip, qrot(qP, off(t, 0))),
      dx = a[0] - h[0],
      dz = a[2] - h[2],
      r = (THIGH + SHIN) * lerp(0.992, 0.982, own),
      top = a[1] + Math.sqrt(max(0.05, r * r - dx * dx - dz * dz));
    // eased in over the last centimetre or so, or the knee would snap straight
    const over = h[1] - top,
      soft = over > 0.08 ? over : 0.01 * Math.log(1 + Math.exp(over / 0.01));
    hip[1] -= soft * lerp(0.85, 0.95, own) * load;
  }
  const want = free - hip[1];
  c.sink = c.fresh
    ? want
    : want > c.sink
      ? c.sink + (want - c.sink) * (1 - Math.exp(-c.dt * lerp(30, 16, steady)))
      : // on a stair the hips stay as low as the last step needed them, knees bent, rather than spring up only to drop again with the next
        c.sink + (want - c.sink) * (1 - Math.exp(-c.dt * lerp(10, 0.5, steady)));
  hip[1] = free - c.sink;
  // pushing off, the heel comes up as far as the leg needs to stay a little bent, the foot turning about its ball
  if (own > 0.01)
    for (const [f, a, t] of [
      [fL, aL, 4],
      [fR, aR, 7],
    ] as const) {
      const rolling = own * (1 - 0.7 * run) * sstep(0.02, 0.2, f.pitch) * (1 - sstep(1.3, 1.8, f.pitch));
      if (rolling < 0.01) continue;
      const h = add(hip, qrot(qP, off(t, 0))),
        r = (THIGH + SHIN) * 0.98;
      for (let i = 0; i < 4; i++) {
        const over = len(sub(a[0], h)) - r;
        f.pitch += rolling * min(over > 0.05 ? over : 0.006 * Math.log(1 + Math.exp(over / 0.006)), 0.06) * 5;
        [a[0], a[1]] = ankle(f);
      }
    }
  const P: Vec3[] = [],
    Q: Quat[] = [],
    child = (b: number, parent: number, q: Quat) => add(P[parent], qrot(q, off(b, parent)));
  P[0] = hip;
  Q[0] = qP;
  P[1] = child(1, 0, qP);
  Q[1] = qS;
  P[2] = child(2, 1, qS);
  Q[2] = qC;
  P[3] = child(3, 2, qC);
  Q[3] = qN;
  const aim = (a: number, b: number, from: Vec3, to: Vec3) => fromTo(norm(off(b, a)), norm(sub(to, from)));
  for (const [t, a, f] of [
    [4, aL, fL],
    [7, aR, fR],
  ] as const) {
    P[t] = child(t, 0, qP);
    const [k, e] = ik(P[t], a[0], THIGH, SHIN, [sin(f.knee), 0.1, cos(f.knee)], 0.96);
    P[t + 1] = k;
    P[t + 2] = e;
    Q[t] = aim(t, t + 1, P[t], k);
    Q[t + 1] = aim(t + 1, t + 2, k, e);
    Q[t + 2] = a[1];
  }
  // arms: as recorded, on top of them the body's lean; standing, in the air, gliding and rolling, posed. Then a goal: the right hand holds the hat in a gale
  const leaning = qchain(rx(lean), rz(roll)),
    behind = manner.hands === 'back' && c.pray < 0.5,
    // before a shrine the hands come together too
    tucked = manner.hands === 'free' ? sstep(0.05, 0.4, c.bow) * +(c.pray > 0) : ground * (1 - glide);
  // standing about, the villagers shift from one way of standing to the next, each in their own time (c.time starts somewhere else for everyone)
  const { rests } = manner,
    beat = time / 9.7,
    since = beat - Math.floor(beat),
    stance = rests[(Math.floor(beat) * 7 + rests.length) % Math.max(rests.length, 1)] ?? 'free',
    resting = rests.length && c.pray < 0.5 ? sstep(0, 0.1, since) * sstep(1, 0.9, since) * sstep(0.6, 1, idle) * ground * (1 - glide) : 0,
    handed = Math.floor(beat) % 2 ? 1 : -1;
  /** Where the hand of side s goes, and which way the elbow, in each way of standing; null: that arm hangs */
  const goal = (way: Rest, s: number): [at: Vec3, elbow: Vec3] | null => {
    if (way === 'back')
      return [
        [s * 0.092, 1.015 + s * 0.02, -0.128 - (s > 0 ? 0.034 : 0)],
        [s * 0.95, -0.25, -0.5],
      ];
    if (way === 'front')
      return [
        [s * 0.088, 1.07 + s * 0.02, 0.212 + (s > 0 ? 0.046 : 0)],
        [s * 0.8, -0.8, -0.35],
      ];
    // one forearm over the other, a little below the chest, each hand at the other arm's elbow
    if (way === 'folded')
      return [
        [s * -0.005, 1.165 + s * handed * 0.022, 0.2 + s * handed * 0.02],
        [s * 0.85, -0.6, 0.1],
      ];
    if (s !== handed) return null;
    if (way === 'hip')
      return [
        [s * 0.185, 1.045, 0.075],
        [s * 0.9, -0.1, -0.55],
      ];
    if (way === 'scarf')
      return [
        [s * 0.045, 1.36, 0.185],
        [s * 0.7, -0.8, 0],
      ];
    return null;
  };
  /** The arm u, on side s, bent as in goal */
  const meet = (u: number, s: number, k: number, way: Rest) => {
    const aim = goal(way, s);
    if (!aim) return;
    const bob = 0.012 * sin(phase * TAU * 2 + 1) * own + 0.003 * breath * idle,
      at: Vec3 = [aim[0][0], aim[0][1] + bob, aim[0][2]],
      to = add(P[1], qrot(qS, sub(at, REST[1]))),
      [j, e] = ik(P[u], mix3(P[u + 2], to, k), len(off(u + 1, u)), len(off(u + 2, u + 1)), mix3(sub(P[u + 1], P[u]), qrot(qC, aim[1]), k)),
      turned = (a: number, b: number, way: Vec3) => qmul(fromTo(qrot(Q[a], norm(off(b, a))), way), Q[a]);
    Q[u] = turned(u, u + 1, norm(sub(j, P[u])));
    Q[u + 1] = turned(u + 1, u + 2, norm(sub(e, j)));
    Q[u + 2] = Q[u + 1];
    P[u + 1] = j;
    P[u + 2] = e;
  };
  for (const [u, s] of [
    [10, 1],
    [13, -1],
  ] as const) {
    const swingG = 0.04 + breath * 0.008 * idle - crouch * 0.9 * (1 - air);
    // in the air: both arms come up from a standing jump, a leap swings them against the legs
    const swingA = lerp(1.15 - 0.35 * tuck, s === lead ? -0.7 : 1.0, leap),
      swing = lerp(lerp(swingG, swingA, air), 0.25, glide),
      el = lerp(lerp(0.16, 1.2, run), lerp(0.5, 1.1, leap), air),
      spread = s * 1.2 * glide; // gliding: arms out to the sides, holding the cape open
    const quU = qchain(qC, rx(-swing), rz(s * -0.035 * (1 - glide) + spread)),
      quF = qchain(quU, rx(-max(0.08, lerp(el, 0.12, glide))), rz(-s * 0.03 * (1 - glide))),
      arm = own * (1 - 0.6 * crouch) * manner.swing[s > 0 ? 0 : 1],
      o = (s > 0 ? LEFT : RIGHT) + 7,
      qu = slerp(quU, qmul(leaning, recorded(o)), arm),
      qf = slerp(quF, qmul(leaning, recorded(o + 3)), arm);
    P[u] = child(u, 2, qC);
    P[u][1] += 0.004 * breath * idle;
    P[u + 1] = child(u + 1, u, qu);
    P[u + 2] = child(u + 2, u + 1, qf);
    Q[u] = qu;
    Q[u + 1] = qf;
    Q[u + 2] = qf;
    // the run that was recorded was on a treadmill, elbows out and hands at the belt: here the arms pump, against the leg of the same side
    const pump = own * run * Math.min(1, manner.swing[s > 0 ? 0 : 1]);
    if (pump > 0.001) {
      const t =
          Math.cos((phase + (s > 0 ? 0 : 0.5) - 0.37) * TAU) * lerp(0.72, 1, sstep(3.5, 6, c.speed)) +
          0.07 * vnoise(time * 1.3, s * 3.1, 2.2),
        at = [0, 1, 2].map(
          i => PUMP.mid[i] + (t * (PUMP.front[i] - PUMP.back[i])) / 2 + t * t * ((PUMP.front[i] + PUMP.back[i]) / 2 - PUMP.mid[i]),
        ),
        side = (v: number[]): Vec3 => qrot(qC, [s * v[0], v[1], v[2]]),
        [j, e] = ik(
          P[u],
          mix3(P[u + 2], add(P[u], side(at)), pump),
          len(off(u + 1, u)),
          len(off(u + 2, u + 1)),
          mix3(sub(P[u + 1], P[u]), side(PUMP.elbow), pump),
        ),
        turned = (a: number, b: number, way: Vec3) => qmul(fromTo(qrot(Q[a], norm(off(b, a))), way), Q[a]);
      Q[u] = turned(u, u + 1, norm(sub(j, P[u])));
      Q[u + 1] = turned(u + 1, u + 2, norm(sub(e, j)));
      Q[u + 2] = Q[u + 1];
      P[u + 1] = j;
      P[u + 2] = e;
    }
    clearOfTrunk(P, Q, u, s, run, !!c.cape && c.cape.open <= 0);
    if (tucked * (1 - resting) > 0.001) meet(u, s, tucked * (1 - resting), behind ? 'back' : 'front');
    if (resting > 0.001) meet(u, s, resting, stance);
    // running or walking, the hand stays where it is on the hat while the rest of the body bobs
    const k = s < 0 ? sstep(0, 1, c.hatHold) * (1 - glide) : 0;
    // the fingers are never quite still: they swing after the arm, and close loosely in a run
    const loose = 0.07 * Math.sin(phase * TAU + (s > 0 ? 2.6 : -0.5)) * own + 0.09 * vnoise(time * 0.35, s * 4.2, 6.6),
      fist = run * own + 0.4 * glide,
      free = 1 - k;
    const fingers = () =>
      bendFingers(
        P,
        Q,
        s,
        (loose + 0.3 * fist) * free + (GRASP.knuckles - HANG.knuckles) * k,
        (1.3 * loose + 0.55 * fist) * free + (GRASP.tips - HANG.tips) * k,
        (0.4 * loose + 0.15 * fist) * free + (GRASP.thumb - HANG.thumb) * k,
      );
    fingers();
    if (k < 0.001) continue;
    // up to the hat in a curve in front of the chest and out to the side: straight up, it would pass close by the shoulder, the arm folded double
    const hold = onBrim(P[3], qN, facing),
      round = add(P[u], qrot(qC, [-0.2, -0.04, 0.44])),
      way = mix3(mix3(P[u + 2], round, k), mix3(round, hold.wrist, k), k),
      [j, e] = ik(P[u], way, len(off(u + 1, u)), len(off(u + 2, u + 1)), mix3(sub(P[u + 1], P[u]), qrot(qC, [-0.85, -0.6, -0.1]), k)),
      up = norm(sub(j, P[u])),
      fore = norm(sub(e, j)),
      bend = norm(cross(up, fore)),
      // an arm swung overhead leaves open how far it is turned about its own length: the upper arm turns so that the elbow bends the way
      // elbows do, and the forearm follows the hand, so that the wrist is only bent and never wrung
      turned = (a: number, b: number, to: Vec3, q: Quat) => qmul(fromTo(qrot(q, norm(off(b, a))), to), q),
      hinged = (a: number, b: number, to: Vec3) => {
        const q = fromTo(norm(off(b, a)), to),
          x = qrot(q, [-1, 0, 0]);
        return qmul(fromTo(norm(mad(x, to, -dot(x, to))), norm(mad(bend, to, -dot(bend, to)))), q);
      },
      wrist = qmul(conj(Q[u + 1]), Q[u + 2]);
    Q[u] = slerp(turned(u, u + 1, up, Q[u]), hinged(u, u + 1, up), k);
    Q[u + 1] = slerp(
      turned(u + 1, u + 2, fore, Q[u + 1]),
      slerp(hinged(u + 1, u + 2, fore), turned(u + 1, u + 2, fore, hold.hand), 0.75),
      k,
    );
    Q[u + 2] = qmul(Q[u + 1], slerp(wrist, qmul(conj(Q[u + 1]), hold.hand), k));
    P[u + 1] = j;
    P[u + 2] = e;
    fingers();
  }
  // gliding tips the whole body forward about the chest, and banks it into turns
  const qT = qmul(rz(clamp(-turn * 0.3, -0.5, 0.5) * tilt), rx(tilt * GLIDE_TILT)),
    pivot: Vec3 = [0, 1.05, 0];
  const at = P.map(p => add(pivot, qrot(qT, sub(p, pivot))));
  for (let b = 0; b < P.length; b++) {
    writeRigid(c.skin, b * 16, qmul(qH, qmul(qT, Q[b])), add(pos, qrot(qH, at[b])), REST[b]);
    // taller or shorter: everything scaled about the feet
    if (manner.tall !== 1)
      for (let i = 0; i < 16; i++)
        if (i % 4 < 3) c.skin[b * 16 + i] = (c.skin[b * 16 + i] - (i > 11 ? pos[i - 12] : 0)) * manner.tall + (i > 11 ? pos[i - 12] : 0);
  }
}
