// Reads BVH, a format of motion capture: a skeleton of joints and, frame by frame, how each is turned. Gives where every joint is and how it is
// turned, y up, in metres. The file is only ever read as numbers and names
import { readFileSync } from 'node:fs';
import { add, qmul, qrot, quat, type Quat, type Vec3 } from '../src/math.js';

const AXES: Record<string, Vec3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
export interface Take {
  rate: number;
  frames: number;
  names: string[];
  /** where joint j is in frame f, and how it is turned from the pose of the skeleton, in which every bone is unturned */
  at: (f: number, j: string) => Vec3;
  turn: (f: number, j: string) => Quat;
  /** the same for the unturned skeleton, its root at 0 */
  rest: (j: string) => Vec3;
}
export function readBVH(path: string, scale = 0.01): Take {
  const lines = readFileSync(path, 'latin1').split(/\r?\n/),
    names: string[] = [],
    parent: number[] = [],
    offset: Vec3[] = [],
    channels: string[][] = [],
    open: number[] = [];
  let l = 0;
  for (; !lines[l].startsWith('MOTION'); l++) {
    const t = lines[l].trim().split(/\s+/);
    if (t[0] === 'ROOT' || t[0] === 'JOINT' || t[0] === 'End') {
      const up = open.at(-1) ?? -1;
      parent.push(up);
      names.push(t[0] === 'End' ? names[up] + 'End' : t[1]);
      channels.push([]);
      open.push(names.length - 1);
    } else if (t[0] === 'OFFSET') offset[open.at(-1)!] = [+t[1] * scale, +t[2] * scale, +t[3] * scale];
    else if (t[0] === 'CHANNELS') channels[open.at(-1)!] = t.slice(2);
    else if (t[0] === '}') open.pop();
  }
  const frames = +lines[l + 1].split(':')[1],
    rate = Math.round(1 / +lines[l + 2].split(':')[1]),
    P: Vec3[][] = [],
    Q: Quat[][] = [];
  for (let f = 0; f < frames; f++) {
    const v = lines[l + 3 + f].trim().split(/\s+/).map(Number),
      p: Vec3[] = [],
      q: Quat[] = [];
    let k = 0;
    names.forEach((_, j) => {
      const at: Vec3 = [...offset[j]];
      let own: Quat = [0, 0, 0, 1];
      for (const c of channels[j]) {
        const x = v[k++];
        if (c.endsWith('position')) at['XYZ'.indexOf(c[0])] = x * scale;
        else own = qmul(own, quat((x * Math.PI) / 180, AXES[c[0]]));
      }
      const up = parent[j];
      p.push(up < 0 ? at : add(p[up], qrot(q[up], at)));
      q.push(up < 0 ? own : qmul(q[up], own));
    });
    P.push(p);
    Q.push(q);
  }
  const rest: Vec3[] = [];
  names.forEach((_, j) => rest.push(parent[j] < 0 ? [0, 0, 0] : add(rest[parent[j]], offset[j])));
  const ix = (n: string) => {
    const j = names.indexOf(n);
    if (j < 0) throw new Error(`no joint ${n} in ${path}`);
    return j;
  };
  return { rate, frames, names, at: (f, j) => P[f][ix(j)], turn: (f, j) => Q[f][ix(j)], rest: j => rest[ix(j)] };
}
