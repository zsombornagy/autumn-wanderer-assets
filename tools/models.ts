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
interface Lod {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

/** The objects of a glTF whose nodes are not nested or turned, as Poly Haven's are not */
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
    .map((n: { mesh: number; name: string; scale?: number[]; rotation?: number[] }) => {
      if (n.rotation) throw new Error(`${n.name} is turned`);
      const p = g.meshes[n.mesh].primitives[0],
        s = n.scale?.[0] ?? 1;
      return {
        name: n.name,
        mesh: {
          position: Float32Array.from(read(p.attributes.POSITION), x => x * s),
          normal: Float32Array.from(read(p.attributes.NORMAL)),
          uv: Float32Array.from(read(p.attributes.TEXCOORD_0)),
          index: Uint32Array.from(read(p.indices)),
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

await MeshoptSimplifier.ready;
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(MODELS);
for (const d of ['models', 'materials', 'foliage']) mkdirSync(join('assets', d), { recursive: true });
await withPage(async page => {
  for (const name of names) {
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
            n = m.position.length / 3,
            v = Buffer.alloc(n * 14),
            ix = Buffer.alloc(m.index.length * 2);
          if (n > 65535) throw new Error(`${part}: ${n} vertices`);
          for (let i = 0; i < n; i++) {
            for (let k = 0; k < 3; k++) {
              v.writeUInt16LE(Math.round(((m.position[i * 3 + k] - lo[k]) / size[k]) * 65535), i * 14 + k * 2);
              v.writeInt8(Math.round(Math.min(Math.max(m.normal[i * 3 + k], -1), 1) * 127), i * 14 + 6 + k);
            }
            // the texture repeats, so whole turns can be left out
            for (let k = 0; k < 2; k++)
              v.writeInt16LE(Math.round(Math.min(Math.max(m.uv[i * 2 + k], -1.99), 1.99) * 16384), i * 14 + 10 + k * 2);
          }
          m.index.forEach((x, i) => ix.writeUInt16LE(x, i * 2));
          blocks.push(v, ix);
          return [n, m.index.length];
        });
        console.log(
          `  ${part}: triangles ${lods.map(l => l[1] / 3).join(', ')}; size ${size.map(x => x.toFixed(2)).join(' x ')}, top ${hi[1].toFixed(2)}`,
        );
        return { lo, size, lods };
      });
    const head = Buffer.from(JSON.stringify(parts)),
      length = Buffer.alloc(4),
      to = join('assets/models', `${name}.bin`);
    length.writeUInt32LE(head.length);
    writeFileSync(to, Buffer.concat([length, head, ...blocks]));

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
