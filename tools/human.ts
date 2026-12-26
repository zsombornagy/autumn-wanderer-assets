// MakeHuman's body (CC0): reads its base mesh, shape targets, skeleton and weights, and the clothes, hair and eyes made to fit it.
// Used by tools/people.ts. The files are downloaded into .cache/makehuman by fetchHuman()
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type V3 = [number, number, number];
const DIR = '.cache/makehuman',
  DATA = `${DIR}/makehuman/data`,
  RAW = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data',
  PACKS = 'https://files.makehumancommunity.org/asset_packs';

async function download(url: string, to: string) {
  if (existsSync(to)) return;
  const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, Buffer.from(await r.arrayBuffer()));
}
/** A file of MakeHuman's own data */
export async function data(path: string) {
  await download(`${RAW}/${path}`, `${DATA}/${path}`);
  return `${DATA}/${path}`;
}
/** An asset pack, unpacked; returns its folder */
export async function pack(name: string, zip: string) {
  const dir = `${DIR}/${name}`;
  if (!existsSync(dir)) {
    await download(`${PACKS}/${name}/${zip}.zip`, `${DIR}/packs/${zip}.zip`);
    mkdirSync(dir, { recursive: true });
    execFileSync('bsdtar', ['-xf', `${DIR}/packs/${zip}.zip`, '-C', dir]);
  }
  return dir;
}

export interface Obj {
  v: V3[];
  vt: [number, number][];
  /** faces by group: vertex and texture index of each corner */
  groups: Map<string, [v: number, t: number][][]>;
}
export function readObj(file: string): Obj {
  const o: Obj = { v: [], vt: [], groups: new Map() };
  let g: [number, number][][] = [];
  o.groups.set('', g);
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') o.v.push([+w[1], +w[2], +w[3]]);
    else if (w[0] === 'vt') o.vt.push([+w[1], +w[2]]);
    else if (w[0] === 'g') {
      const name = w[1] ?? '';
      if (!o.groups.has(name)) o.groups.set(name, []);
      g = o.groups.get(name)!;
    } else if (w[0] === 'f')
      g.push(
        w.slice(1).map(c => {
          const [a, b] = c.split('/');
          return [+a - 1, b ? +b - 1 : -1] as [number, number];
        }),
      );
  }
  return o;
}
/** Adds a shape target to the vertices */
export function morph(v: V3[], file: string, k: number) {
  if (k === 0) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    v[i][0] += x * k;
    v[i][1] += y * k;
    v[i][2] += z * k;
  }
}
export interface Rig {
  /** where each bone starts */
  head: Map<string, V3>;
  tail: Map<string, V3>;
  /** [bone, weight] of each vertex of the base mesh */
  weights: [string, number][][];
}
export async function readRig(v: V3[]): Promise<Rig> {
  const sk = JSON.parse(readFileSync(await data('rigs/default.mhskel'), 'utf8')),
    wt = JSON.parse(readFileSync(await data('rigs/default_weights.mhw'), 'utf8')).weights as Record<string, [number, number][]>,
    at = (j: string): V3 => {
      const l = sk.joints[j] as number[];
      return [0, 1, 2].map(k => l.reduce((s, i) => s + v[i][k], 0) / l.length) as V3;
    },
    weights: [string, number][][] = v.map(() => []);
  for (const [b, l] of Object.entries(wt)) for (const [i, w] of l) weights[i]?.push([b, w]);
  const bones = Object.entries(sk.bones as Record<string, { head: string; tail: string }>);
  return { head: new Map(bones.map(([b, s]) => [b, at(s.head)])), tail: new Map(bones.map(([b, s]) => [b, at(s.tail)])), weights };
}
/** Something made to fit the body (.mhclo): its vertices on this body, and for each the three vertices of the body it hangs on */
export function fit(file: string, obj: Obj, v: V3[]) {
  const scale: V3 = [1, 1, 1],
    pos: V3[] = [],
    on: [number, number][][] = [];
  let mode = '';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const w = line.trim().split(/\s+/);
    if (/^[xyz]_scale$/.test(w[0])) {
      const a = 'xyz'.indexOf(w[0][0]);
      scale[a] = Math.abs(v[+w[1]][a] - v[+w[2]][a]) / +w[3];
    } else if (w[0] === 'verts') mode = 'verts';
    else if (w[0] === 'delete_verts' || w[0] === 'weights') mode = '';
    else if (mode === 'verts' && /^\d+$/.test(w[0])) {
      if (w.length === 1) {
        pos.push([...v[+w[0]]]);
        on.push([[+w[0], 1]]);
      } else {
        const [a, b, c, wa, wb, wc, x, y, z] = w.map(Number);
        pos.push([0, 1, 2].map(k => v[a][k] * wa + v[b][k] * wb + v[c][k] * wc + [x, y, z][k] * scale[k]) as V3);
        on.push([
          [a, wa],
          [b, wb],
          [c, wc],
        ]);
      }
    }
  }
  if (pos.length !== obj.v.length) throw new Error(`${file}: ${pos.length} fitted, ${obj.v.length} in the mesh`);
  return { pos, on };
}
