// The scanned things of a household (assets/models/props*.bin, packed by tools/models.ts): buckets, baskets, an axe, a bench, a pot, pears.
// They are loaded before the houses are built and become part of a house's mesh. Without them (in the tests) a house is built bare
import { qrot, type Quat, type Vec3 } from '../math.js';
import { ID, rgba, type Mesh, type MeshData } from './mesh.js';

const LOADED = new Map<string, MeshData>();
export const addProp = (name: string, shape: MeshData) => void LOADED.set(name, shape);

/** Puts one at c: turned by q, so many times its own size (a number, or one for each of its own axes), tinted */
export function prop(m: Mesh, name: string, c: Vec3, q: Quat = [...ID], s: number | Vec3 = 1, tint: Vec3 = [1, 1, 1]) {
  const d = LOADED.get(name);
  if (!d) return;
  const u = new Uint32Array(d.vertices.buffer),
    [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s,
    col = rgba(tint),
    base = m.count;
  for (let o = 0; o < d.vertices.length; o += 10) {
    const v = d.vertices,
      p = qrot(q, [v[o] * sx, v[o + 1] * sy, v[o + 2] * sz]),
      n = qrot(q, [v[o + 3] / sx, v[o + 4] / sy, v[o + 5] / sz]),
      l = Math.hypot(n[0], n[1], n[2]) || 1;
    m.add([c[0] + p[0], c[1] + p[1], c[2] + p[2]], [n[0] / l, n[1] / l, n[2] / l], [v[o + 6], v[o + 7]], col, u[o + 9]);
  }
  for (const i of d.indices) m.i.push(base + i);
}
