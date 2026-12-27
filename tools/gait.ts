// Makes src/game/gait-data.ts, how real people walk and run, from motion capture: walking from markers on the body, recorded in two
// gait laboratories, and running from the skeletons of two performers on a real floor (on a treadmill people hold back).
// Every bone's movement is fitted from its markers against the person standing still, the recording is cut into strides, and the strides are
// put on our skeleton's proportions. Kept: the average stride at each speed, left and right alike, and how a row of real strides differs from it.
// The recordings (CREDITS.md; about 300 MB, .cache/walk) are fetched by hand:
//   P006/P006_*.c3d from https://doi.org/10.15125/BATH-01341, gait50/2014052_*.c3d and 2014024_*.c3d from https://doi.org/10.6084/m9.figshare.7734767,
//   accad/Male1_*.bvh and Male2_*.bvh (A1_Stand and the runs) from https://accad.osu.edu/research/motion-lab/system-data
// Run: npx esbuild tools/gait.ts --bundle --platform=node --format=esm --outfile=.cache/gait.mjs && node .cache/gait.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { add, clamp, cross, dot, len, lerp, mad, mul, norm, qmul, qrot, quat, sstep, sub, type Quat, type Vec3 } from '../src/math.js';
import { REST } from '../src/game/body.js';
import { readBVH, type Take } from './bvh.js';
import { CHANNELS as C, PHASES, WANDER, WANDER_CHANNELS, WANDER_PHASES } from '../src/game/gait.js';

type Track = (Vec3 | null)[];
type Markers = Record<string, Track>;

// ---- files: C3D, the format of motion capture. Only the marker positions, turned to x left, y up, z ahead, in metres
function readC3D(path: string, every = 1): { m: Markers; rate: number; frames: number } {
  const d = readFileSync(path),
    n = d.readUInt16LE(2),
    analog = d.readUInt16LE(4),
    scale = d.readFloatLE(12),
    start = (d.readUInt16LE(16) - 1) * 512,
    rate = d.readFloatLE(20),
    size = scale < 0 ? 4 : 2,
    step = (n * 4 + analog) * size,
    frames = Math.floor((d.length - start) / step);
  // the parameters: groups have negative numbers, and their names come in any order
  const groups = new Map<number, string>(),
    names: { group: number; name: string; text: string[] }[] = [];
  for (let q = (d[0] - 1) * 512 + 4; ;) {
    const l = Math.abs(d.readInt8(q)),
      group = d.readInt8(q + 1);
    if (!l) break;
    const name = d.toString('latin1', q + 2, q + 2 + l),
      o = q + 2 + l,
      next = d.readInt16LE(o);
    if (group < 0) groups.set(-group, name);
    else if (d.readInt8(o + 2) === -1 && d[o + 3] === 2) {
      const [w, k] = [d[o + 4], d[o + 5]];
      names.push({
        group,
        name,
        text: Array.from({ length: k }, (_, i) => d.toString('latin1', o + 6 + i * w, o + 6 + (i + 1) * w).trim()),
      });
    }
    if (!next) break;
    q = o + next;
  }
  const labels = names.filter(p => groups.get(p.group) === 'POINT' && /^LABELS\d*$/.test(p.name)).flatMap(p => p.text),
    read = (o: number) => (size === 4 ? d.readFloatLE(o) : d.readInt16LE(o) * scale),
    m: Markers = {};
  let kept = 0;
  for (let f = 0; f + every <= frames; f += every, kept++)
    for (let i = 0; i < Math.min(n, labels.length); i++) {
      const o = start + f * step + i * 4 * size,
        p = [read(o), read(o + size), read(o + 2 * size)];
      (m[labels[i]] ??= []).push(read(o + 3 * size) < 0 || (!p[0] && !p[1] && !p[2]) ? null : [p[1] / 1000, p[2] / 1000, p[0] / 1000]);
    }
  return { m, rate: rate / every, frames: kept };
}

// ---- the two laboratories name their markers differently. For each part of the body: what it is fitted from, and the joints and directions
// taken along from the standing pose
interface Lab {
  pelvis: [asisL: string, asisR: string, psisL: string, psisR: string];
  trunk: string[];
  thigh: string[];
  shank: string[];
  foot: string[];
  knee: [string, string];
  ankle: [string, string];
  heel: string;
  toes: string[];
  shoulder: string;
  elbow: string;
  radius: string;
  ulna: string;
}
const BATH: Lab = {
  pelvis: ['LASIS', 'RASIS', 'LPSIS', 'RPSIS'],
  trunk: ['SJN', 'CV7', 'LSAJ', 'RSAJ'],
  thigh: ['*TH1', '*TH2', '*TH3', '*TH4', '*FLE'],
  shank: ['*SK1', '*SK2', '*SK3', '*SK4', '*FAL'],
  foot: ['*CAL', '*PT', '*B5MTP', '*5MTP', '*FT3', '*FT4', '*FT5'],
  knee: ['*FLE', '*FME'],
  ankle: ['*FAL', '*TAM'],
  heel: '*CAL',
  toes: ['*5MTP', '*1MTP'],
  shoulder: '*SAJ',
  elbow: '*HLE',
  radius: '*RSP',
  ulna: '*USP',
};
const GENEVA: Lab = {
  pelvis: ['L_IAS', 'R_IAS', 'L_IPS', 'R_IPS'],
  trunk: ['SJN', 'CV7', 'SXS', 'TV10', 'L_SAE', 'R_SAE'],
  thigh: ['*_FTC', '*_FLE', '*_FME'],
  shank: ['*_FAX', '*_TTC', '*_FAL', '*_TAM'],
  foot: ['*_FCC', '*_FM1', '*_FM5', '*_FM2'],
  knee: ['*_FLE', '*_FME'],
  ankle: ['*_FAL', '*_TAM'],
  heel: '*_FCC',
  toes: ['*_FM2'],
  shoulder: '*_SAE',
  elbow: '*_HLE',
  radius: '*_RSP',
  ulna: '*_UHE',
};

/** The rotation and move that best bring points a onto b (Horn's method: the largest eigenvector of a 4x4 matrix, by repeated squaring) */
function fit(a: Vec3[], b: Vec3[]): { q: Quat; from: Vec3; to: Vec3 } {
  const mid = (p: Vec3[]) =>
      mul(
        p.reduce<Vec3>((s, v) => add(s, v), [0, 0, 0]),
        1 / p.length,
      ),
    from = mid(a),
    to = mid(b),
    S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < a.length; k++) {
    const u = sub(a[k], from),
      v = sub(b[k], to);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i * 3 + j] += u[i] * v[j];
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S,
    t = 2 * Math.hypot(...S) + 1e-9;
  let N = [
    [xx - yy - zz + t, xy + yx, zx + xz, yz - zy],
    [xy + yx, -xx + yy - zz + t, yz + zy, zx - xz],
    [zx + xz, yz + zy, -xx - yy + zz + t, xy - yx],
    [yz - zy, zx - xz, xy - yx, xx + yy + zz + t],
  ];
  for (let i = 0; i < 12; i++) {
    const M = N.map(r => N[0].map((_, j) => r.reduce((s, v, k) => s + v * N[k][j], 0))),
      big = Math.max(...M.flat().map(Math.abs));
    N = M.map(r => r.map(v => v / big));
  }
  const c = N[0].map((_, j) => N.reduce((s, r) => s + r[j] * r[j], 0)),
    j = c.indexOf(Math.max(...c)),
    v = N.map(r => r[j]),
    l = Math.hypot(...v) * (v[3] < 0 ? -1 : 1);
  return { q: [v[0] / l, v[1] / l, v[2] / l, v[3] / l], from, to };
}
const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** Rotation as an axis times an angle: three numbers that can be averaged */
function turnOf(q: Quat): Vec3 {
  const k = q[3] < 0 ? -1 : 1,
    s = Math.hypot(q[0], q[1], q[2]);
  return s < 1e-9 ? [0, 0, 0] : mul([q[0], q[1], q[2]], (k * 2 * Math.atan2(s, k * q[3])) / s);
}
/** The rotation that takes direction a to a2 and, as far as it can, b to b2 */
function frame(a: Vec3, b: Vec3, a2: Vec3, b2: Vec3): Quat {
  const base = (x: Vec3, y: Vec3): Vec3[] => {
    const u = norm(x),
      w = norm(cross(u, y));
    return [u, cross(w, u), w];
  };
  return fit([...base(a, b), [0, 0, 0]], [...base(a2, b2), [0, 0, 0]]).q;
}

/** What is measured in each frame, in the walker's own frame, for our skeleton: the channels of gait.ts, and both sides */
interface Pose {
  /** pelvis, trunk and the point between the hips */
  mid: number[];
  /** left, right */
  side: [number[], number[]];
  /** where the point between the hips is along the way, m of the walker */
  z: number;
  x: number;
}
const LEG = len(sub(REST[5], REST[4])) + len(sub(REST[6], REST[5])),
  HIP = REST[4][1],
  ANKLE = REST[6][1];

function person(lab: Lab, still: Markers) {
  const S = (n: string): Vec3 => {
    const p = still[n]?.filter(v => v !== null);
    if (!p?.length) throw new Error(`no ${n} in the standing pose`);
    return mul(
      p.reduce<Vec3>((s, v) => add(s, v), [0, 0, 0]),
      1 / p.length,
    );
  };
  const [aL, aR] = lab.pelvis.map(S),
    left = sub(aL, aR),
    face = quat(-Math.atan2(-left[2], left[0]), [0, 1, 0]), // turns the standing person to face ahead
    T = (n: string) => qrot(face, S(n)),
    on = (s: number, n: string) => n.replace('*', s > 0 ? 'L' : 'R'),
    mean = (...p: Vec3[]) =>
      mul(
        p.reduce<Vec3>((s, v) => add(s, v), [0, 0, 0]),
        1 / p.length,
      );
  // the hip joint is inside: where it is as a share of the pelvis' width (Bell and others 1990)
  const w = len(left),
    front = mean(T(lab.pelvis[0]), T(lab.pelvis[1])),
    hip = (s: number): Vec3 => add(front, [s * 0.36 * w, -0.3 * w, -0.19 * w]);
  const joints = [1, -1].map(s => {
      const knee = mean(...lab.knee.map(n => T(on(s, n)))),
        ankle = mean(...lab.ankle.map(n => T(on(s, n)))),
        toe = sub(mean(...lab.toes.map(n => T(on(s, n)))), T(on(s, lab.heel)));
      return { s, hip: hip(s), knee, ankle, yaw: Math.atan2(toe[0], toe[2]) };
    }),
    leg = mean(...joints.map(j => [len(sub(j.hip, j.knee)) + len(sub(j.knee, j.ankle)), 0, 0] as Vec3))[0],
    k = LEG / leg,
    // the lean of the back, from the pelvis to the neck: the chest's own markers miss how the spine bends
    lean = (at: (n: string) => Vec3) => {
      const d = sub(mean(at('CV7'), at('SJN')), mean(...lab.pelvis.map(at)));
      return Math.atan2(d[2], d[1]);
    },
    upright = lean(T);
  const seg = (names: string[], m: Markers, f: number) => {
    const a: Vec3[] = [],
      b: Vec3[] = [];
    for (const n of names) {
      const p = m[n]?.[f];
      if (p && still[n]) {
        a.push(T(n));
        b.push(p);
      }
    }
    if (a.length < 3) return null;
    const r = fit(a, b);
    return { q: r.q, at: (p: Vec3) => add(r.to, qrot(r.q, sub(p, r.from))) };
  };
  return {
    leg,
    /** head: the way they walk */
    pose(m: Markers, f: number, head: Quat): Pose | null {
      const inWay = (p: Vec3) => qrot(head, p),
        turned = (q: Quat) => qmul(head, q),
        P = seg(lab.pelvis, m, f),
        Tr = seg(lab.trunk, m, f);
      if (!P || !Tr) return null;
      const hips = inWay(P.at(mean(joints[0].hip, joints[1].hip))),
        qT = turned(Tr.q),
        neck = [m.CV7[f], m.SJN[f], ...lab.pelvis.map(n => m[n][f])];
      if (neck.some(p => !p)) return null;
      const back = lean(n => inWay(m[n][f]!)) - upright,
        sides = joints.map(j => {
          const at = (n: string) => m[on(j.s, n)]?.[f],
            th = seg(
              lab.thigh.map(n => on(j.s, n)),
              m,
              f,
            ),
            sh = seg(
              lab.shank.map(n => on(j.s, n)),
              m,
              f,
            ),
            ft = seg(
              lab.foot.map(n => on(j.s, n)),
              m,
              f,
            ),
            [sho, elb, rad, uln] = [at(lab.shoulder), at(lab.elbow), at(lab.radius), at(lab.ulna)];
          if (!sh || !ft || !sho || !elb || !rad || !uln) return null;
          const a = inWay(sh.at(j.ankle)),
            ahead = qrot(turned((th ?? sh).q), [0, 0, 1]), // thigh markers came off for part of one run
            // the foot: yaw, pitch (toes down), roll; standing, it points straight ahead on our skeleton
            qF = qmul(turned(ft.q), quat(j.yaw, [0, 1, 0])),
            // (in this order the pitch may pass 90 degrees, as a runner's heel folds up)
            x = qrot(qF, [1, 0, 0]),
            yaw = Math.atan2(-x[2], x[0]),
            roll = Math.asin(clamp(x[1], -1, 1)),
            z = qrot(conj(foot(yaw, 0, roll)), qrot(qF, [0, 0, 1])),
            pitch = Math.atan2(-z[1], z[2]);
          // the arm: the joints lie inside of the markers on the skin
          const out = qrot(qT, [j.s, 0, 0]),
            shoulder = add(inWay(sho), qrot(qT, [0, -0.045, 0])),
            wrist = inWay(mean(rad, uln)),
            e0 = inWay(elb),
            u0 = norm(sub(e0, shoulder)),
            elbow = mad(e0, norm(mad(out, u0, -dot(out, u0))), -0.035),
            u = norm(sub(elbow, shoulder)),
            fo = norm(sub(wrist, elbow)),
            bend = cross(u, fo),
            sure = sstep(0.17, 0.42, len(bend)),
            hinge = norm(add(mul(norm(bend), sure), mul(qrot(qT, [-1, 0, 0]), 1 - sure))),
            thumb = norm(inWay(sub(rad, uln)));
          const [r1, r2, r3] = j.s > 0 ? [10, 11, 12] : [13, 14, 15],
            qU = frame(sub(REST[r2], REST[r1]), [-1, 0, 0], u, hinge),
            // the forearm turns with the wrist, thumb ahead at rest; not all of it, or the sleeve would wring
            hung = frame(sub(REST[r3], REST[r2]), [-1, 0, 0], fo, hinge),
            wrung = turnOf(qmul(frame(sub(REST[r3], REST[r2]), [0, 0, 1], fo, thumb), conj(hung))),
            qA = qmul(quat(0.6 * dot(wrung, fo), fo), hung);
          const ankle: Vec3 = [(a[0] - hips[0]) * k, ANKLE + (a[1] - j.ankle[1]) * k, (a[2] - hips[2]) * k],
            pivot: Vec3 = [0, -0.072, pitch > 0 ? 0.115 : -0.045],
            q = foot(yaw, pitch, roll),
            sole = sub(sub(ankle, [0, ANKLE, 0]), sub(qrot(quat(yaw, [0, 1, 0]), pivot), qrot(q, pivot)));
          return [...sole, yaw, pitch, roll, Math.atan2(ahead[0], ahead[2]), ...turnOf(qU), ...turnOf(qA)];
        });
      if (!sides[0] || !sides[1]) return null;
      return {
        mid: [0, HIP + (hips[1] - mean(joints[0].hip, joints[1].hip)[1]) * k, 0, ...turnOf(turned(P.q)), back, ...turnOf(qT).slice(1)],
        side: [sides[0], sides[1]],
        z: hips[2] * k,
        x: hips[0] * k,
      };
    },
  };
}
/** The same from a recorded skeleton (BVH): two performers who ran over real ground. stand: how they stand, facing any way */
function performer(stand: Take) {
  const joint = { hips: 'Hips', chest: 'Spine1', neck: 'Neck' },
    limb = (s: number, n: string) => (s > 0 ? 'Left' : 'Right') + n,
    across = sub(stand.at(0, 'LeftUpLeg'), stand.at(0, 'RightUpLeg')),
    face = quat(-Math.atan2(-across[2], across[0]), [0, 1, 0]),
    /** how a joint is turned against standing and facing ahead */
    since = (t: Take, f: number, head: Quat, j: string) => qmul(qmul(head, t.turn(f, j)), conj(qmul(face, stand.turn(0, j)))),
    mid = (t: Take, f: number, a: string, b: string) => mul(add(t.at(f, a), t.at(f, b)), 0.5),
    leg = len(sub(stand.at(0, 'LeftLeg'), stand.at(0, 'LeftUpLeg'))) + len(sub(stand.at(0, 'LeftFoot'), stand.at(0, 'LeftLeg'))),
    k = LEG / leg,
    hip0 = mid(stand, 0, 'LeftUpLeg', 'RightUpLeg')[1],
    lean = (neck: Vec3, hips: Vec3) => Math.atan2(neck[2] - hips[2], neck[1] - hips[1]),
    upright = lean(qrot(face, stand.at(0, joint.neck)), qrot(face, mid(stand, 0, 'LeftUpLeg', 'RightUpLeg'))),
    // standing, the toes point a little outwards
    toes = [1, -1].map(s => {
      const d = qrot(face, sub(stand.at(0, limb(s, 'ToeBase')), stand.at(0, limb(s, 'Foot'))));
      return Math.atan2(d[0], d[2]);
    });
  return {
    leg,
    pose(t: Take, f: number, head: Quat): Pose {
      const at = (j: string) => qrot(head, t.at(f, j)),
        hips = mul(add(at('LeftUpLeg'), at('RightUpLeg')), 0.5),
        qT = since(t, f, head, joint.chest),
        side = (s: number) => {
          const a = at(limb(s, 'Foot')),
            qF = qmul(since(t, f, head, limb(s, 'Foot')), quat(toes[s > 0 ? 0 : 1], [0, 1, 0])),
            x = qrot(qF, [1, 0, 0]),
            yaw = Math.atan2(-x[2], x[0]),
            roll = Math.asin(clamp(x[1], -1, 1)),
            z = qrot(conj(foot(yaw, 0, roll)), qrot(qF, [0, 0, 1])),
            pitch = Math.atan2(-z[1], z[2]),
            ahead = qrot(since(t, f, head, limb(s, 'UpLeg')), [0, 0, 1]),
            [shoulder, elbow, wrist] = ['Arm', 'ForeArm', 'Hand'].map(n => at(limb(s, n))),
            u = norm(sub(elbow, shoulder)),
            fo = norm(sub(wrist, elbow)),
            hinge = norm(cross(u, fo)),
            [r1, r2, r3] = s > 0 ? [10, 11, 12] : [13, 14, 15],
            qU = frame(sub(REST[r2], REST[r1]), [-1, 0, 0], u, hinge),
            qA = frame(sub(REST[r3], REST[r2]), [-1, 0, 0], fo, hinge),
            ankle: Vec3 = [(a[0] - hips[0]) * k, ANKLE + (a[1] - stand.at(0, limb(s, 'Foot'))[1]) * k, (a[2] - hips[2]) * k],
            pivot: Vec3 = [0, -0.072, pitch > 0 ? 0.115 : -0.045],
            sole = sub(sub(ankle, [0, ANKLE, 0]), sub(qrot(quat(yaw, [0, 1, 0]), pivot), qrot(foot(yaw, pitch, roll), pivot)));
          return [...sole, yaw, pitch, roll, Math.atan2(ahead[0], ahead[2]), ...turnOf(qU), ...turnOf(qA)];
        };
      return {
        mid: [
          0,
          HIP + (hips[1] - hip0) * k,
          0,
          ...turnOf(since(t, f, head, joint.hips)),
          lean(at(joint.neck), hips) - upright,
          ...turnOf(qT).slice(1),
        ],
        side: [side(1), side(-1)],
        z: hips[2] * k,
        x: hips[0] * k,
      };
    },
  };
}
/** Four times as many frames, on smooth curves through those recorded: 30 a second are few for a runner's foot */
function finer(p: Pose[]): Pose[] {
  const flat = p.map(q => [...q.mid, ...q.side[0], ...q.side[1], q.z, q.x]),
    n = p[0].mid.length,
    m = p[0].side[0].length;
  return Array.from({ length: (p.length - 1) * 4 + 1 }, (_, i) => {
    const j = Math.min(Math.floor(i / 4), p.length - 2),
      t = i / 4 - j,
      [a, b, c, d] = [-1, 0, 1, 2].map(o => flat[clamp(j + o, 0, p.length - 1)]),
      v = b.map((x, k) => x + 0.5 * t * (c[k] - a[k] + t * (2 * a[k] - 5 * x + 4 * c[k] - d[k] + t * (3 * (x - c[k]) + d[k] - a[k]))));
    return { mid: v.slice(0, n), side: [v.slice(n, n + m), v.slice(n + m, n + 2 * m)], z: v[n + 2 * m], x: v[n + 2 * m + 1] };
  });
}
const foot = (yaw: number, pitch: number, roll: number) => qmul(quat(yaw, [0, 1, 0]), qmul(quat(roll, [0, 0, 1]), quat(pitch, [1, 0, 0])));

// ---- strides
/** Left and right swapped: sideways, and turns about the up and forward axes, change sign */
const flipMid = (m: number[]) => [-m[0], m[1], m[2], m[3], -m[4], -m[5], m[6], -m[7], -m[8]];
const flipSide = (m: number[]) => [-m[0], m[1], m[2], -m[3], m[4], -m[5], -m[6], m[7], -m[8], -m[9], m[10], -m[11], -m[12]];
/** One stride, from one foot furthest ahead to the next time, PHASES samples: hips and trunk, the leading side, the other. Mirrored if the right foot led */
interface Stride {
  /** and one more: the moment the next stride begins */
  rows: number[][];
  time: number;
  length: number;
}
function strides(poses: (Pose | null)[], rate: number, belt: number): Stride[] {
  const out: Stride[] = [];
  for (const side of [0, 1] as const) {
    const ahead = poses.map(p => (p ? p.side[side][2] : -9)),
      near = Math.round(rate * 0.25),
      tops: number[] = [];
    for (let i = 2; i < poses.length - 2; i++)
      if (ahead[i] > 0.1 && ahead.slice(Math.max(0, i - near), i + near + 1).every((v, k) => v <= ahead[i] || k === near)) {
        const [a, b, c] = [ahead[i - 1], ahead[i], ahead[i + 1]];
        if (a > -9 && c > -9 && (!tops.length || i - tops[tops.length - 1] > near))
          tops.push(i + clamp((a - c) / (2 * (a - 2 * b + c) || 1), -0.5, 0.5));
      }
    for (let t = 0; t + 1 < tops.length; t++) {
      const [i0, i1] = [tops[t], tops[t + 1]],
        time = (i1 - i0) / rate;
      if (time > 1.7 || poses.slice(Math.floor(i0), Math.ceil(i1) + 2).some(p => !p)) continue;
      const at = (i: number) => {
        const a = poses[Math.floor(i)]!,
          b = poses[Math.min(Math.floor(i) + 1, poses.length - 1)]!,
          f = i - Math.floor(i),
          mix = (u: number[], v: number[]) => u.map((x, k) => lerp(x, v[k], f));
        return {
          mid: mix(a.mid, b.mid),
          side: [mix(a.side[0], b.side[0]), mix(a.side[1], b.side[1])],
          z: lerp(a.z, b.z, f),
          x: lerp(a.x, b.x, f),
        };
      };
      const p0 = at(i0),
        p1 = at(i1),
        rows: number[][] = [];
      for (let h = 0; h <= PHASES; h++) {
        const u = h / PHASES,
          p = at(lerp(i0, i1, u)),
          mid = [...p.mid],
          dx = p.x - lerp(p0.x, p1.x, u),
          dz = p.z - lerp(p0.z, p1.z, u);
        mid[0] = dx;
        mid[2] = dz;
        const s = p.side.map(v => [v[0] + dx, v[1], v[2] + dz, ...v.slice(3)]);
        rows.push(side ? [...flipMid(mid), ...flipSide(s[1]), ...flipSide(s[0])] : [...mid, ...s[0], ...s[1]]);
      }
      out.push({ rows, time, length: p1.z - p0.z + belt * time });
    }
  }
  // sideways: about the middle between the feet and over the stride
  for (const s of out) {
    const mean = (k: number) => s.rows.reduce((a, r) => a + r[k], 0) / s.rows.length,
      off = mean(0),
      mid = (mean(9) + mean(22)) / 2;
    for (const r of s.rows) {
      r[0] -= off;
      r[9] -= mid;
      r[22] -= mid;
    }
  }
  return out;
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
/** Without the odd ones: strides much longer or shorter than the rest */
const usual = (s: Stride[]) => {
  const t = median(s.map(x => x.time));
  return s.filter(x => Math.abs(x.time / t - 1) < 0.08);
};
const SIDE = C - 10; // the last channel is whether the foot stands
/** The average stride: hips, trunk and the left side only, as the right is its mirror image half a stride later */
function average(s: Stride[]): number[][] {
  // a single stride does not end quite as it began: the difference is spread over all of it, so that the average goes round without a jerk
  const mean = Array.from({ length: PHASES }, (_, h) =>
      s[0].rows[0].map(
        (_, k) => s.reduce((a, x) => a + x.rows[h][k] + (x.rows[0][k] - x.rows[PHASES][k]) * (h / PHASES - 0.5), 0) / s.length,
      ),
    ),
    half = PHASES / 2;
  return mean.map((r, h) => {
    const o = mean[(h + half) % PHASES],
      m2 = flipMid(o.slice(0, 9)),
      s2 = flipSide(o.slice(9 + SIDE, 9 + 2 * SIDE));
    return [...r.slice(0, 9).map((v, k) => (v + m2[k]) / 2), ...r.slice(9, 9 + SIDE).map((v, k) => (v + s2[k]) / 2)];
  });
}

/** A foot that stands stands: while it is on the ground it goes back exactly as fast as the body goes forward. Returns the share of the stride
 *  it stands, having turned the stride so that it begins when the foot lands */
function plant(rows: number[][], length: number, name: string): { rows: number[][]; duty: number } {
  const n = rows.length,
    at = (h: number) => rows[((h % n) + n) % n],
    low = Math.min(...rows.map(r => r[10])),
    // standing: low, and moving with the ground
    stands = rows.map((r, h) => {
      const v = ((at(h + 1)[11] - at(h - 1)[11]) * n) / 2;
      return r[10] - low < 0.022 && Math.abs(v + length) < 0.45 * length;
    });
  let first = -1,
    count = 0;
  for (let h = 0; h < n; h++) {
    let k = 0;
    while (k < n && stands[(h + k) % n]) k++;
    if (k > count) [first, count] = [h, k];
  }
  const on = Array.from({ length: count }, (_, k) => at(first + k)),
    middle = on.slice(Math.floor(count * 0.2), Math.ceil(count * 0.8)),
    from = middle.reduce((s, r, k) => s + r[11] + ((Math.floor(count * 0.2) + k) * length) / n, 0) / middle.length,
    err = on.map((r, k) => r[11] - (from - (k * length) / n));
  console.log(
    `${name}: stands ${((100 * count) / n).toFixed(0)} % of the stride, slid ${(100 * Math.max(...err.map(Math.abs))).toFixed(1)} cm at most, height ${(100 * low).toFixed(1)} to ${(100 * Math.max(...on.map(r => r[10]))).toFixed(1)} cm`,
  );
  const out = Array.from({ length: n }, (_, h) => {
    const r = [...at(first + h)],
      // eased back to what was measured within a few samples of landing and leaving
      far = h < count ? 0 : Math.min(h - count + 1, n - h),
      k = 1 - sstep(0, 5, far),
      line = from - ((h > (count + n) / 2 ? h - n : h) * length) / n;
    r[11] = h < count ? line : lerp(r[11], r[11] + (far === h - count + 1 ? err[count - 1] : err[0]) * -1, k);
    r[10] = h < count ? 0 : Math.max(0, r[10] - low * k);
    return [...r, h < count ? 1 : 0];
  });
  return { rows: out, duty: count / n };
}

// ---- the recordings
const dir = '.cache/walk/',
  runner = person(BATH, readC3D(`${dir}P006/P006_Static_1.c3d`, 25).m),
  walkers = ['2014052', '2014024'].map(id => ({ id, ...person(GENEVA, readC3D(`${dir}gait50/${id}_ST.c3d`).m) })),
  straight: Quat = [0, 0, 0, 1];
console.log(`legs ${[runner, ...walkers].map(p => p.leg.toFixed(3)).join(', ')} m, ours ${LEG.toFixed(3)}`);
function treadmill(file: string, kmh: number): Stride[] {
  const { m, rate, frames } = readC3D(`${dir}P006/P006_${file}_1.c3d`, 2);
  return usual(
    strides(
      Array.from({ length: Math.min(frames, rate * 60) }, (_, f) => runner.pose(m, f, straight)),
      rate,
      (kmh / 3.6) * (LEG / runner.leg),
    ),
  );
}
/** Two people, so that no one's habits show */
function overground(which: string): Stride[] {
  return walkers.flatMap(w => {
    const all = readdirSync(`${dir}gait50`).filter(f => f.startsWith(`${w.id}_${which}_`));
    return usual(
      all.flatMap(f => {
        const { m, rate, frames } = readC3D(`${dir}gait50/${f}`),
          seen = m.CV7.flatMap(p => (p ? [p] : [])),
          go = sub(seen[seen.length - 1], seen[0]),
          head = quat(-Math.atan2(go[0], go[2]), [0, 1, 0]);
        return strides(
          Array.from({ length: frames }, (_, i) => w.pose(m, i, head)),
          rate,
          0,
        );
      }),
    );
  });
}
/** Running over real ground, by one performer: every stride of these takes that is at least so fast, m/s on our legs */
function ran(who: string, takes: string[], from: number): Stride[] {
  const p = performer(readBVH(`${dir}accad/${who}_A1_Stand.bvh`)),
    all = takes.flatMap(name => {
      const t = readBVH(`${dir}accad/${who}_${name}.bvh`),
        go = sub(t.at(t.frames - 1, 'Hips'), t.at(0, 'Hips')),
        head = quat(-Math.atan2(go[0], go[2]), [0, 1, 0]),
        s = strides(finer(Array.from({ length: t.frames }, (_, f) => p.pose(t, f, head))), t.rate * 4, 0);
      for (const x of s)
        console.log(`${who} ${name}: ${(x.length / x.time).toFixed(2)} m/s, ${x.length.toFixed(2)} m in ${x.time.toFixed(2)} s`);
      return s;
    });
  const kept = usual(all.filter(x => x.length / x.time >= from)),
    // the floor was not at quite the same height as when they stood: it is where their feet stand
    floor = median(kept.map(x => Math.min(...x.rows.map(r => Math.min(r[10], r[23])))));
  for (const x of kept) for (const r of x.rows) for (const k of [1, 10, 23]) r[k] -= floor;
  return kept;
}
const takes: [name: string, run: boolean, strides: Stride[]][] = [
  ['walk 3 km/h', false, treadmill('walk_slow', 3)],
  ['walk 5 km/h', false, treadmill('walk_fast', 5)],
  ['brisk walk', false, overground('C5')],
  ['run', true, ran('Male2', ['C3_Run', 'C5_WalkToRun'], 3.55)],
  ['fast run', true, ran('Male1', ['C03_Run', 'C05_WalkToRun'], 4.1)],
];
const clips = takes.map(([name, run, s]) => {
  const time = s.reduce((a, x) => a + x.time, 0) / s.length,
    length = s.reduce((a, x) => a + x.length, 0) / s.length;
  console.log(
    `\n${name}: ${s.length} strides, ${time.toFixed(3)} s and ${length.toFixed(3)} m each on our legs, ${(length / time).toFixed(2)} m/s`,
  );
  const p = plant(average(s), length, name);
  return { run, speed: length / time, length, ...p };
});

// ---- how a row of real strides differs from the average, slowly enough to be carried by WANDER_PHASES samples a stride
const wander = [takes[1], ['long run', true, treadmill('flatrun_fast', 15.3 * 1.1)] as (typeof takes)[0]].map(([name, , s]) => {
  const row = s.slice(20, 20 + WANDER),
    mean = s[0].rows.map((_, h) => s[0].rows[0].map((_, k) => s.reduce((a, x) => a + x.rows[h][k], 0) / s.length)),
    pick = [0, 1, 2, 3, 4, 5, 6, 7, 8, ...[16, 17, 18, 19, 20, 21], ...[29, 30, 31, 32, 33, 34]],
    raw = row.flatMap(x =>
      Array.from({ length: WANDER_PHASES }, (_, h) => {
        const n = PHASES / WANDER_PHASES,
          at = h * n;
        return pick.map(k => {
          let v = 0;
          for (let i = 0; i < n; i++) v += (x.rows[at + i][k] - mean[at + i][k]) / n;
          return v;
        });
      }),
    ),
    n = raw.length,
    // the row goes round: its last two strides lead over to the first
    gap = raw[0].map((v, k) => v - (2 * raw[n - 1][k] - raw[n - 2][k])),
    led = raw.map((r, i) => r.map((v, k) => v + gap[k] * sstep(n - 2 * WANDER_PHASES, n, i))),
    ease = led.map((r, i) => r.map((v, k) => 0.5 * v + 0.25 * (led[(i + 1) % n][k] + led[(i + n - 1) % n][k])));
  if (pick.length !== WANDER_CHANNELS) throw new Error('channels');
  const rms = (k: number) => Math.sqrt(ease.reduce((a, r) => a + r[k] ** 2, 0) / n);
  console.log(
    `${name} varies: trunk ${[6, 7, 8].map(k => ((rms(k) * 180) / Math.PI).toFixed(1))} degrees, upper arm ${[9, 10, 11].map(k => ((rms(k) * 180) / Math.PI).toFixed(1))}`,
  );
  return ease;
});

// the landing of one foot is phase 0 of its stride, but the hips and trunk were turned with the left foot: all of a clip shares one beginning
const pack = (rows: number[][]) => {
  const a = Int16Array.from(rows.flat(), v => {
    if (Math.abs(v) > 3.99) throw new Error(`out of range: ${v}`);
    return Math.round(v * 8192);
  });
  return Buffer.from(a.buffer).toString('base64');
};
writeFileSync(
  'src/game/gait-data.ts',
  `// Made by tools/gait.ts from motion capture (CREDITS.md): do not edit. Numbers are 16 bits, 8192 to a metre or radian
export const CLIPS = [
${clips.map(c => `  { run: ${c.run}, speed: ${c.speed.toFixed(3)}, length: ${c.length.toFixed(4)}, duty: ${c.duty.toFixed(3)}, data: '${pack(c.rows)}' },`).join('\n')}
];
export const WANDERING = [
${wander.map(w => `  '${pack(w)}',`).join('\n')}
];
`,
);
// for looking at: the knee and so on over a stride
for (const [i, c] of clips.entries()) {
  const deg = (k: number) =>
      c.rows
        .filter((_, h) => h % 4 === 0)
        .map(r => ((r[k] * 180) / Math.PI).toFixed(0))
        .join(' '),
    cm = (k: number, less = 0) =>
      c.rows
        .filter((_, h) => h % 4 === 0)
        .map(r => (100 * (r[k] - less)).toFixed(0))
        .join(' ');
  console.log(
    `\n${takes[i][0]}\n hips up cm ${cm(1, HIP)}\n hips side ${cm(0)}\n pelvis lean ${deg(3)} | turn ${deg(4)} | list ${deg(5)}\n trunk lean ${deg(6)} | turn ${deg(7)} | list ${deg(8)}\n foot ahead ${cm(11)}\n foot up ${cm(10)}\n foot side ${cm(9)}\n foot pitch ${deg(13)} | yaw ${deg(12)}\n upper arm x ${deg(16)} | y ${deg(17)} | z ${deg(18)}\n forearm x ${deg(19)} | y ${deg(20)} | z ${deg(21)}`,
  );
}
