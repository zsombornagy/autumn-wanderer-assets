// What a face can do: MakeHuman's face poses (CC0, a rotation of each of the skull's sixty bones), mixed into the few shapes the game blends
import { readFileSync } from 'node:fs';
import { data, type Rig, type V3 } from './human.ts';

type Q = [number, number, number, number];
/** The shapes, in the order of src/game/face.ts: of which poses, and how much of each */
const both = (name: string, k: number): [string, number][] => [
  [`Left${name}`, k],
  [`Right${name}`, k],
];
export const MOODS: Record<string, [pose: string, amount: number][]> = {
  blink: [...both('UpperLidClosed', 0.64), ...both('LowerLidUp', 0.2)],
  // to their own left; the other way with a minus
  aside: both('EyeturnLeft', 1),
  // the upper lids go with the eyes
  down: [...both('EyeDown', 1), ...both('UpperLidClosed', 0.06)],
  brows: [...both('InnerBrowUp', 0.8), ...both('OuterBrowUp', 0.7), ...both('UpperLidOpen', 0.25)],
  frown: [...both('BrowDown', 1), ['NoseWrinkler', 0.2]],
  smile: [
    ['MouthLeftPullUp', 0.6],
    ['MouthRightPullUp', 0.6],
    ['MouthLeftPullSide', 0.35],
    ['MouthRightPullSide', 0.35],
    ...both('CheekUp', 0.5),
    ...both('LowerLidUp', 0.35),
  ],
  open: [['JawDrop', 0.6]],
  round: [
    ['LipsKiss', 0.7],
    ['JawDrop', 0.15],
  ],
};
const times = (a: Q, b: Q): Q => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ],
  about = (axis: number, deg: number): Q => {
    const q: Q = [0, 0, 0, Math.cos((deg * Math.PI) / 360)];
    q[axis] = Math.sin((deg * Math.PI) / 360);
    return q;
  },
  turn = (q: Q, v: V3): V3 => {
    const [x, y, z] = q,
      t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + q[3] * t[0] + y * t[2] - z * t[1], v[1] + q[3] * t[1] + z * t[0] - x * t[2], v[2] + q[3] * t[2] + x * t[1] - y * t[0]];
  },
  part = (q: Q, k: number): Q => {
    const a = Math.acos(Math.min(1, Math.abs(q[3]))),
      s = Math.sin(a);
    if (s < 1e-6) return [0, 0, 0, 1];
    const f = (Math.sin(a * k) / s) * Math.sign(q[3] || 1);
    return [q[0] * f, q[1] * f, q[2] * f, Math.cos(a * k)];
  };
/** The body's vertices with each of MOODS in the face */
export async function moods(v: V3[], rig: Rig): Promise<V3[][]> {
  const names = JSON.parse(readFileSync(await data('poseunits/face-poseunits.json'), 'utf8')).framemapping as string[],
    lines = readFileSync(await data('poseunits/face-poseunits.bvh'), 'utf8')
      .split('\n')
      .map(l => l.trim().split(/\s+/)),
    bones: { name: string; parent: number; from: number; axes: number[] }[] = [],
    open: number[] = [];
  let channels = 0,
    last = -1,
    at = 0;
  for (; lines[at][0] !== 'MOTION'; at++) {
    const w = lines[at];
    if (w[0] === 'ROOT' || w[0] === 'JOINT') last = bones.push({ name: w[1], parent: open.at(-1) ?? -1, from: 0, axes: [] }) - 1;
    else if (w[0] === 'End') last = -1;
    else if (w[0] === '{') open.push(last);
    else if (w[0] === '}') open.pop();
    else if (w[0] === 'CHANNELS') {
      const turns = w.slice(2).filter(c => c.endsWith('rotation'));
      bones[last].from = channels + (+w[1] - turns.length);
      bones[last].axes = turns.map(c => 'XYZ'.indexOf(c[0]));
      channels += +w[1];
    }
  }
  const frames = lines.slice(at + 3).filter(l => l.length > 3),
    /** a bone's turn in a pose; the file has z up and y to the back */
    turned = (pose: string, b: (typeof bones)[number]): Q => {
      const f = frames[names.indexOf(pose)];
      if (!f) throw new Error(`no face pose ${pose}`);
      const q = b.axes.reduce<Q>((q, a, i) => times(q, about(a, +f[b.from + i])), [0, 0, 0, 1]);
      return [q[0], q[2], -q[1], q[3]];
    },
    index = new Map(bones.map((b, i) => [b.name, i]));
  return Object.values(MOODS).map(mix => {
    const Q: Q[] = [],
      T: V3[] = []; // where each bone's start goes
    bones.forEach((b, i) => {
      const own = mix.reduce<Q>((q, [pose, k]) => times(q, part(turned(pose, b), k)), [0, 0, 0, 1]),
        here = rig.head.get(b.name)!,
        up = b.parent;
      if (up < 0) {
        Q[i] = own;
        T[i] = here;
        return;
      }
      const o = rig.head.get(bones[up].name)!,
        d = turn(Q[up], [here[0] - o[0], here[1] - o[1], here[2] - o[2]]);
      Q[i] = times(Q[up], own);
      T[i] = [T[up][0] + d[0], T[up][1] + d[1], T[up][2] + d[2]];
    });
    return v.map((p, i) => {
      const l = rig.weights[i],
        sum = l.reduce((s, [, w]) => s + w, 0);
      if (!sum) return p;
      const out: V3 = [0, 0, 0];
      for (const [name, w] of l) {
        const b = index.get(name);
        const o = rig.head.get(name)!,
          d = b === undefined ? [p[0] - o[0], p[1] - o[1], p[2] - o[2]] : turn(Q[b], [p[0] - o[0], p[1] - o[1], p[2] - o[2]]),
          t = b === undefined ? o : T[b];
        for (let k = 0; k < 3; k++) out[k] += ((t[k] + d[k]) * w) / sum;
      }
      return out;
    });
  });
}
