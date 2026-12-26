// Packs the scanned models (CC0, polyhaven.com): takes the objects out of a glTF, makes a detailed and a simple version of each, and writes
//   assets/models/<name>.bin   the shapes, as src/render/models.ts reads them
//   assets/materials/<name>.webp and -data.webp, or assets/foliage/ for plants: their texture (see scans.ts)
// Use: node tools/models.ts [name ...]
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { decode, withPage } from './images.ts';
import { pack, polyhavenModel, toLinear } from './scans.ts';

interface Model {
  id: string;
  /** triangles of the detailed and the simple version */
  tris: [number, number];
  /** average linear colour to bring it to, and how much of its own colour is kept */
  mean?: [number, number, number];
  colour?: number;
  /** a plant, drawn as leaves: its colour becomes variation around white, tinted by where it stands */
  plant?: true;
  /** rocks: brought to 1 m from the middle to the side on average, and lifted by this much, since they are placed sunk into the ground */
  unit?: number;
}
const MODELS: Record<string, Model> = {
  rocks: { id: 'rock_moss_set_01', tris: [5000, 420], unit: 0.25, mean: [0.16, 0.148, 0.122], colour: 0.55 },
  log: { id: 'dead_tree_trunk', tris: [2600, 260], mean: [0.11, 0.09, 0.066] },
  stump: { id: 'tree_stump_01', tris: [4200, 420] },
  fern: { id: 'fern_02', tris: [2400, 700], plant: true },
};
/** Things of the houses, four to a texture: assets/models/<name>.bin with all their parts, named as in the glTF, and one material */
const PROPS: Record<string, { id: string; /** triangles of each part */ tris: number[] }[]> = {
  props1: [
    { id: 'wooden_bucket_01', tris: [3400, 400] },
    { id: 'wooden_bucket_02', tris: [4200, 200, 200] },
    { id: 'wicker_basket_02', tris: [6500, 3800] },
    { id: 'wicker_basket_01', tris: [8000] },
  ],
  props2: [
    { id: 'wooden_axe_02', tris: [1800] },
    { id: 'wooden_stool_02', tris: [5000] },
    { id: 'ceramic_pot', tris: [3592] },
    { id: 'food_pears_asian_01', tris: [700, 700, 700, 700, 700] },
  ],
  props3: [
    { id: 'chinese_tea_table', tris: [2508] },
    { id: 'vintage_wooden_drawer_01', tris: [2064, 520, 520, 520, 520, 520, 520] },
    { id: 'wooden_crate_01', tris: [692, 5508, 376] },
    { id: 'brass_pot_02', tris: [3344] },
  ],
  props4: [
    { id: 'wooden_bowl_02', tris: [2400] },
    { id: 'ceramic_vase_01', tris: [3000] },
    { id: 'sweet_potato', tris: [1000] },
    { id: 'wooden_cutting_board', tris: [1800] },
  ],
};
interface Lod {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

/** The objects of a glTF whose nodes are not nested, as Poly Haven's are not */
function objects(path: string): { name: string; mesh: Lod }[] {
  const g = JSON.parse(readFileSync(path, 'utf8')),
    bin = readFileSync(join(dirname(path), g.buffers[0].uri)),
    read = (i: number): number[] => {
      const a = g.accessors[i],
        v = g.bufferViews[a.bufferView],
        n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type],
        [size, get] = (
          {
            5123: [2, (o: number) => bin.readUInt16LE(o)],
            5125: [4, (o: number) => bin.readUInt32LE(o)],
            5126: [4, (o: number) => bin.readFloatLE(o)],
          } as Record<number, [number, (o: number) => number]>
        )[a.componentType],
        at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0),
        step = v.byteStride ?? n * size;
      return Array.from({ length: a.count * n }, (_, k) => get(at + Math.floor(k / n) * step + (k % n) * size));
    };
  return g.nodes
    .filter((n: { mesh?: number }) => n.mesh !== undefined)
    .map((n: { mesh: number; name: string; scale?: number[]; rotation?: number[]; translation?: number[] }) => {
      const s = n.scale?.[0] ?? 1,
        [x, y, z, w] = n.rotation ?? [0, 0, 0, 1],
        off = n.translation ?? [0, 0, 0],
        turned = (a: number[], k: number, o: number[]) => {
          for (let i = 0; i < a.length; i += 3) {
            const [p, q, r] = [a[i] * k, a[i + 1] * k, a[i + 2] * k],
              t = [2 * (y * r - z * q), 2 * (z * p - x * r), 2 * (x * q - y * p)];
            a[i] = p + w * t[0] + y * t[2] - z * t[1] + o[0];
            a[i + 1] = q + w * t[1] + z * t[0] - x * t[2] + o[1];
            a[i + 2] = r + w * t[2] + x * t[1] - y * t[0] + o[2];
          }
          return a;
        },
        all = { position: [] as number[], normal: [] as number[], uv: [] as number[], index: [] as number[] };
      for (const p of g.meshes[n.mesh].primitives) {
        const from = all.position.length / 3;
        for (const v of turned(read(p.attributes.POSITION), s, off)) all.position.push(v);
        for (const v of turned(read(p.attributes.NORMAL), 1, [0, 0, 0])) all.normal.push(v);
        for (const v of read(p.attributes.TEXCOORD_0)) all.uv.push(v);
        for (const v of read(p.indices)) all.index.push(v + from);
      }
      return {
        name: n.name,
        mesh: {
          position: Float32Array.from(all.position),
          normal: Float32Array.from(all.normal),
          uv: Float32Array.from(all.uv),
          index: Uint32Array.from(all.index),
        },
      };
    });
}
/** The same shape with about so many triangles, keeping texture and shading in place */
function simpler(m: Lod, tris: number): Lod {
  const n = m.position.length / 3,
    extra = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) extra.set([...m.normal.subarray(i * 3, i * 3 + 3), ...m.uv.subarray(i * 2, i * 2 + 2)], i * 5);
  const index =
    m.index.length <= tris * 3
      ? m.index
      : MeshoptSimplifier.simplifyWithAttributes(m.index, m.position, 3, extra, 5, [0.3, 0.3, 0.3, 0.6, 0.6], null, tris * 3, 1)[0];
  const to = new Map<number, number>(),
    out = index.map(i => {
      if (!to.has(i)) to.set(i, to.size);
      return to.get(i)!;
    }),
    take = (a: Float32Array, k: number) => Float32Array.from([...to.keys()].flatMap(i => [...a.subarray(i * k, i * k + k)]));
  return { position: take(m.position, 3), normal: take(m.normal, 3), uv: take(m.uv, 2), index: Uint32Array.from(out) };
}

/** One object at one level of detail as the file has it: shares of the box lo, size */
function packed(m: Lod, lo: number[], size: number[]): [Buffer, Buffer] {
  const n = m.position.length / 3,
    v = Buffer.alloc(n * 14),
    ix = Buffer.alloc(m.index.length * 2);
  if (n > 65535) throw new Error(`${n} vertices`);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      v.writeUInt16LE(Math.round(((m.position[i * 3 + k] - lo[k]) / size[k]) * 65535), i * 14 + k * 2);
      v.writeInt8(Math.round(Math.min(Math.max(m.normal[i * 3 + k], -1), 1) * 127), i * 14 + 6 + k);
    }
    // the texture repeats, so whole turns can be left out
    for (let k = 0; k < 2; k++) v.writeInt16LE(Math.round(Math.min(Math.max(m.uv[i * 2 + k], -1.99), 1.99) * 16384), i * 14 + 10 + k * 2);
  }
  m.index.forEach((x, i) => ix.writeUInt16LE(x, i * 2));
  return [v, ix];
}
function boxOf(p: Float32Array) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  p.forEach((x, i) => {
    lo[i % 3] = Math.min(lo[i % 3], x);
    hi[i % 3] = Math.max(hi[i % 3], x);
  });
  return { lo, hi, size: hi.map((x, k) => x - lo[k]) };
}
function writeShapes(name: string, parts: unknown[], blocks: Buffer[]) {
  const head = Buffer.from(JSON.stringify(parts)),
    length = Buffer.alloc(4),
    to = join('assets/models', `${name}.bin`);
  length.writeUInt32LE(head.length);
  writeFileSync(to, Buffer.concat([length, head, ...blocks]));
  return to;
}
await MeshoptSimplifier.ready;
const names = process.argv.slice(2).length ? process.argv.slice(2) : [...Object.keys(MODELS), ...Object.keys(PROPS)];
for (const d of ['models', 'materials', 'foliage']) mkdirSync(join('assets', d), { recursive: true });
await withPage(async page => {
  for (const name of names) {
    if (PROPS[name]) {
      const S = 1024,
        T = S / 2,
        blocks: Buffer[] = [],
        parts: unknown[] = [],
        tiles = [];
      for (const [t, { id, tris }] of PROPS[name].entries()) {
        const { gltf, maps } = await polyhavenModel(id),
          at = [(t % 2) / 2, Math.floor(t / 2) / 2];
        for (const [k, { name: part, mesh }] of objects(gltf).entries()) {
          // the tile, with a pixel or two left out at its edge
          for (let i = 0; i < mesh.uv.length; i++) mesh.uv[i] = at[i % 2] + 0.5 * Math.min(Math.max(mesh.uv[i], 0.004), 0.996);
          const m = simpler(mesh, tris[k]),
            { lo, size } = boxOf(m.position);
          blocks.push(...packed(m, lo, size));
          parts.push({ name: part, lo, size, lods: [[m.position.length / 3, m.index.length]] });
          console.log(
            `  ${part}: ${m.index.length / 3} triangles, ${size.map(x => x.toFixed(2)).join(' x ')}, from ${lo.map(x => x.toFixed(2)).join(' ')}`,
          );
        }
        tiles.push(await Promise.all([maps.diff, maps.nor_gl, maps.arm].map(f => decode(page, f, T, T))));
      }
      const to = writeShapes(name, parts, blocks),
        of = (map: number, i: number, k: number) => {
          const x = i % S,
            y = Math.floor(i / S);
          return tiles[(y >= T ? 2 : 0) + (x >= T ? 1 : 0)][map][((y % T) * T + (x % T)) * 4 + k];
        },
        kB = await pack(page, join('assets/materials', name), S, (i, k) => toLinear[of(0, i, k)], [
          i => of(1, i, 0),
          i => 255 - of(1, i, 1),
          i => of(2, i, 1),
          i => of(2, i, 0),
          i => 255 * Math.sqrt((toLinear[of(0, i, 0)] + toLinear[of(0, i, 1)]) / 2),
        ]);
      console.log(name, ' kB', Math.round(statSync(to).size / 1024), ...kB);
      continue;
    }
    const { id, tris, plant, unit, mean: to3, colour = plant ? 0.25 : 1 } = MODELS[name],
      { gltf, maps } = await polyhavenModel(id),
      blocks: Buffer[] = [],
      parts = objects(gltf).map(({ name: part, mesh }) => {
        const p = mesh.position,
          lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity],
          measure = () => {
            lo.fill(Infinity);
            hi.fill(-Infinity);
            p.forEach((x, i) => {
              lo[i % 3] = Math.min(lo[i % 3], x);
              hi[i % 3] = Math.max(hi[i % 3], x);
            });
          };
        measure();
        if (unit !== undefined) {
          const s = 4 / (hi[0] - lo[0] + hi[2] - lo[2]),
            off = [-(lo[0] + hi[0]) / 2, unit / s, -(lo[2] + hi[2]) / 2];
          for (let i = 0; i < p.length; i++) p[i] = (p[i] + off[i % 3]) * s;
          measure();
        }
        const size = hi.map((x, k) => x - lo[k]);
        const lods = tris.map(t => {
          const m = simpler(mesh, t),
            n = m.position.length / 3;
          blocks.push(...packed(m, lo, size));
          return [n, m.index.length];
        });
        console.log(
          `  ${part}: triangles ${lods.map(l => l[1] / 3).join(', ')}; size ${size.map(x => x.toFixed(2)).join(' x ')}, top ${hi[1].toFixed(2)}`,
        );
        return { lo, size, lods };
      });
    const to = writeShapes(name, parts, blocks);
    const S = 1024,
      n = S * S,
      read = (f?: string) => (f ? decode(page, f, S, S) : Promise.resolve(null)),
      [col, nor, rough, arm, alpha] = await Promise.all([maps.diff, maps.nor_gl, maps.rough, maps.arm, maps.alpha].map(read));
    const mean = [0, 0, 0];
    let w = 0;
    for (let i = 0; i < n; i++)
      if (alpha ? alpha[i * 4] > 200 : col![i * 4] + col![i * 4 + 1] > 8) {
        w++;
        for (let k = 0; k < 3; k++) mean[k] += toLinear[col![i * 4 + k]];
      }
    for (let k = 0; k < 3; k++) mean[k] /= w;
    const kB = await pack(
      page,
      join('assets', plant ? 'foliage' : 'materials', name),
      S,
      (i, k) => {
        const own = (j: number) => toLinear[col![i * 4 + j]] / mean[j],
          grey = (own(0) + own(1) + own(2)) / 3;
        // trees.glsl brightens leaves by 1.2 before squaring
        return (grey + (own(k) - grey) * colour) * (plant ? 0.8 / 1.44 : (to3 ?? mean)[k]);
      },
      [
        i => nor![i * 4],
        i => 255 - nor![i * 4 + 1],
        i => (plant ? 255 : arm ? arm[i * 4 + 1] : rough![i * 4]),
        i => (arm ? arm[i * 4] : 255),
        i => (alpha ? alpha[i * 4] : 255 * Math.sqrt((toLinear[col![i * 4]] + toLinear[col![i * 4 + 1]]) / 2)),
      ],
    );
    console.log(name, id, 'average', mean.map(x => x.toFixed(3)).join(' '), ' kB', Math.round(statSync(to).size / 1024), ...kB);
  }
});
