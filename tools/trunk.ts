// How deep hands and forearms are inside the trunk, for armsim.ts and the tests
import { B } from '../src/game/body.js';
import { Bundle } from '../src/game/bundle.js';
import type { Character } from '../src/game/character.js';
import type { Person } from '../src/render/person.js';
import { transform, type Vec3 } from '../src/math.js';

const TURNS = 36,
  STEP = 0.025,
  JACKET = 12,
  SASH = 3,
  LIMBS: Record<string, number[]> = {
    'left hand': [B.handL, B.fingersL, B.tipsL, B.thumbL],
    'right hand': [B.handR, B.fingersR, B.tipsR, B.thumbR],
    'left forearm': [B.foreL],
    'right forearm': [B.foreR],
  };
interface Points {
  at: Vec3;
  bones: [bone: number, weight: number][];
}
const sorted = new WeakMap<Person, { trunk: Points[]; limbs: Record<string, Points[]> }>();
function sort(who: Person) {
  const known = sorted.get(who);
  if (known) return known;
  const v = who.vertices,
    u = new Uint32Array(v.buffer, v.byteOffset, v.length),
    trunk: Points[] = [],
    limbs: Record<string, Points[]> = Object.fromEntries(Object.keys(LIMBS).map(k => [k, []])),
    used = new Set(who.pieces.filter(p => p.kind !== 'hat' && p.kind !== 'kit').flatMap(p => [...p.indices]));
  for (const i of used) {
    const o = i * 12,
      part = u[o + 9] >>> 16,
      bones = [0, 8, 16, 24]
        .map((s): [number, number] => [(u[o + 10] >>> s) & 255, ((u[o + 11] >>> s) & 255) / 255])
        .filter(([, w]) => w > 0),
      on = (l: number[]) => bones.reduce((s, [b, w]) => s + (l.includes(b) ? w : 0), 0),
      p: Points = { at: [v[o], v[o + 1], v[o + 2]], bones };
    if ((part === JACKET || part === SASH) && on([B.pelvis, B.spine, B.chest]) > 0.95) trunk.push(p);
    // of the forearm the half towards the hand: the elbow may rest against the side
    else for (const [k, l] of Object.entries(LIMBS)) if (on(l) > 0.6 && (k.endsWith('hand') || p.at[1] < 1.02)) limbs[k].push(p);
  }
  const s = { trunk, limbs };
  sorted.set(who, s);
  return s;
}
/** The deepest point of each hand and forearm, m: the trunk as a stack of outlines, 2.5 cm high, each a radius for every ten degrees */
export function through(who: Person, c: Character): Record<string, number> {
  const { trunk, limbs } = sort(who),
    now = ({ at, bones }: Points): Vec3 => {
      const q: Vec3 = [0, 0, 0];
      for (const [b, w] of bones) transform(c.skin, b * 16, at).forEach((x, k) => (q[k] += x * w));
      return q;
    },
    rows = new Map<number, { x: number; z: number; n: number; p: Vec3[]; r: Float32Array }>();
  for (const t of trunk) {
    const p = now(t),
      y = Math.floor(p[1] / STEP),
      row = rows.get(y) ?? { x: 0, z: 0, n: 0, p: [], r: new Float32Array(TURNS) };
    rows.set(y, row);
    row.x += p[0];
    row.z += p[2];
    row.n++;
    row.p.push(p);
  }
  const turn = (x: number, z: number) => Math.floor((Math.atan2(z, x) / Math.PI / 2 + 1) * TURNS) % TURNS;
  for (const row of rows.values()) {
    row.x /= row.n;
    row.z /= row.n;
    for (const p of row.p) {
      const k = turn(p[0] - row.x, p[2] - row.z);
      row.r[k] = Math.max(row.r[k], Math.hypot(p[0] - row.x, p[2] - row.z));
    }
  }
  const out: Record<string, number> = {};
  for (const [name, l] of Object.entries(limbs)) {
    let deep = -1;
    for (const t of l) {
      const p = now(t),
        row = rows.get(Math.floor(p[1] / STEP));
      if (row) deep = Math.max(deep, row.r[turn(p[0] - row.x, p[2] - row.z)] - Math.hypot(p[0] - row.x, p[2] - row.z));
    }
    out[name] = deep;
  }
  return out;
}

const roll = new Bundle(0),
  sleeves = new WeakMap<Person, Points[]>();
/** The left arm in the rolled cloak: its deepest point, m, where that is in the rest pose, and the share of the arm's points that are inside */
export function inRoll(who: Person, c: Character): { depth: number; share: number; at: Vec3 } {
  const v = who.vertices,
    u = new Uint32Array(v.buffer, v.byteOffset, v.length),
    n = roll.count,
    f = new Float32Array(n * 10),
    arm = [B.uarmL, B.foreL, B.handL];
  roll.write(c.skin, f, new Uint32Array(f.buffer), new Float32Array(n * 4), 0, 1, 1);
  // the shoulder and the armpit are sewn to the trunk: only what hangs on the arm counts
  let sleeve = sleeves.get(who);
  if (!sleeve) {
    sleeve = [];
    for (const i of new Set(who.pieces.filter(p => p.kind !== 'hat' && p.kind !== 'kit').flatMap(p => [...p.indices]))) {
      const o = i * 12,
        bones = [0, 8, 16, 24]
          .map((s): [number, number] => [(u[o + 10] >>> s) & 255, ((u[o + 11] >>> s) & 255) / 255])
          .filter(([, w]) => w > 0);
      if (bones.reduce((s, [b, w]) => s + (arm.includes(b) ? w : 0), 0) >= 0.9) sleeve.push({ at: [v[o], v[o + 1], v[o + 2]], bones });
    }
    sleeves.set(who, sleeve);
  }
  let depth = -1,
    at: Vec3 = [0, 0, 0],
    inside = 0;
  for (const { at: rest, bones } of sleeve) {
    const p: Vec3 = [0, 0, 0];
    for (const [b, w] of bones) transform(c.skin, b * 16, rest).forEach((x, k) => (p[k] += x * w));
    let near = 0.0064,
      d = -1;
    for (let o = 0; o < f.length; o += 10) {
      const x = p[0] - f[o];
      if (x * x > near) continue;
      const y = p[1] - f[o + 1],
        z = p[2] - f[o + 2],
        q = x * x + y * y + z * z;
      if (q < near) [near, d] = [q, -(x * f[o + 3] + y * f[o + 4] + z * f[o + 5])];
    }
    if (d > 0.002) inside++;
    if (d > depth) [depth, at] = [d, rest];
  }
  return { depth, share: inside / sleeve.length, at };
}
