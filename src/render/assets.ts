// The world on the GPU. Generating it: the land is shaped by the worldgen kernels and its heights read back, the World (world/world.ts) is
// built on them, and its shapes and instances are uploaded; then the textures are painted: noise, waves, cloud noise, materials, foliage.
// The render parts draw from here, and ask the World (assets.world) what they need to know about places
import { simplify } from '../world/simplify.js';
import { MESH, type GPU, type Tex } from './gl.js';
import { norm, type Nums, type Vec3 } from '../math.js';
import { breathe } from '../breathe.js';
import { RES, layPath } from '../world/terrain.js';
import { Path } from '../world/path.js';
import { chooseSites, type Site } from '../world/village.js';
import { PAGODA, World, type Placed } from '../world/world.js';
import type { Kind } from '../world/nature.js';
import { addProp } from '../world/props.js';
import { MAT, type MeshData } from '../world/mesh.js';
import { loadShapes } from './models.js';
import type { Quality } from '../quality.js';

/** A mesh on the GPU. low and shadow are simplified versions, for distance and for shadows */
export interface Mesh {
  name: string;
  vao: WebGLVertexArrayObject;
  vb: WebGLBuffer;
  ib: WebGLBuffer;
  count: number;
  radius: number;
  low?: Mesh;
  shadow?: Mesh;
}
/** A tree species on the GPU: three levels of detail for wood and leaves, its size, and where it grows */
export interface Model {
  kind: Kind;
  w: number;
  h: number;
  wood: Mesh[];
  leaf: Mesh[];
  trees: Placed;
}
export interface WorldTextures {
  height: Tex;
  ctrl: Tex;
  treeMap: Tex;
  noise2D: Tex;
  waves: Tex;
  normal: Tex;
  sunHeight: Tex;
  noise3D: Tex;
  matColor: Tex;
  matNormal: Tex;
  fol0: Tex;
  fol1: Tex;
}
/** Material layers in matColor and matNormal (MAT in mesh.ts and worldgen.glsl) */
export const MATERIALS = 24;
/** The layers that are scans, packed by tools/materials.ts; the others are painted by the worldgen kernels */
const SCANS: Partial<Record<number, string>> = {
  [MAT.SOIL]: 'soil',
  [MAT.PATH]: 'path',
  [MAT.ROCK]: 'rock',
  [MAT.PEBBLE]: 'pebble',
  [MAT.BARK]: 'cedar',
  [MAT.WOOD]: 'wood',
  [MAT.TIMBER]: 'timber',
  [MAT.MASONRY]: 'masonry',
  [MAT.MOSS]: 'moss',
  [MAT.PLASTER]: 'plaster',
  [MAT.LITTER]: 'litter',
  [MAT.MAPLE]: 'maple',
  [MAT.THATCH]: 'thatch',
  [MAT.ROCKS]: 'rocks',
  [MAT.LOG]: 'log',
  [MAT.STUMP]: 'stump',
  [MAT.PROPS1]: 'props1',
  [MAT.PROPS2]: 'props2',
  [MAT.PROPS3]: 'props3',
  [MAT.PROPS4]: 'props4',
};
/** How much each smaller copy of a leaf card's opacity is raised, so that it neither thins out nor fills in with distance: 1.13 suits broad
 *  leaves; for the cedar's fine needles, measured per level by tools/foliage.ts */
const MIPS: Partial<Record<number, number[]>> = { 2: [0.84, 0.889, 1.091, 1.091, 1.108, 1.047, 1.049] };
/** The foliage layers composed of photographed leaves (tools/foliage.ts); the ginkgo's (1) are painted */
const LEAVES: Partial<Record<number, string>> = { 0: 'maple', 2: 'cedar', 3: 'shrub', 4: 'fern', 5: 'leaf' };
/** Layers of the foliage atlas (Kind in nature.ts) */
const FOLIAGE = 6;
/** A picture of assets/ (beside the page), its numbers as stored */
async function picture(name: string): Promise<ImageBitmap> {
  const r = await fetch(`assets/${name}`);
  if (!r.ok) throw new Error(`assets/${name}: ${r.status}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
const KERNELS = [
  'gen_height_base',
  'gen_height_erode',
  'gen_height_final',
  'gen_normals',
  'gen_noise2d',
  'gen_waves',
  'gen_cloud_noise',
  'gen_material_color',
  'gen_material_normal',
  'scan_color',
  'scan_normal',
  'gen_foliage',
  'foliage_mip',
  'gen_sun_height',
];

export class Assets {
  /** set by generate() */
  world!: World;
  tex!: WorldTextures;
  models: Model[] = [];
  rocks: { hi: Mesh; lo: Mesh; at: Placed }[] = [];
  props: { mesh: Mesh; at: Placed }[] = [];
  constructor(
    readonly gpu: GPU,
    readonly q: Quality,
  ) {
    for (const k of KERNELS) gpu.program(k, { fs: k });
  }

  /** Call after the shaders are compiled. sunDir: the terrain opens towards the evening sun */
  async generate(sunDir: Vec3, onProgress?: (text: string, part: number) => void): Promise<World> {
    const G = this.gpu,
      t: Partial<WorldTextures> = {},
      tick = async (text: string, p: number) => {
        onProgress?.(text, p);
        await breathe();
      };
    // the scans load while the land is made
    const load = (dir: string, of: Partial<Record<number, string>>) =>
      new Map(Object.entries(of).map(([l, name]) => [+l, Promise.all(['', '-data'].map(x => picture(`${dir}/${name}${x}.webp`)))]));
    const scans = load('materials', SCANS),
      leaves = load('foliage', LEAVES);
    const shapes = Promise.all([
      loadShapes('rocks', { mat: MAT.ROCKS }),
      loadShapes('fern', { mat: 4 | 0x10000, leaves: true }),
      loadShapes('log', { mat: MAT.LOG }),
      loadShapes('stump', { mat: MAT.STUMP }),
    ]);
    shapes.catch(() => {});
    const props = Promise.all([MAT.PROPS1, MAT.PROPS2, MAT.PROPS3, MAT.PROPS4].map(mat => loadShapes(SCANS[mat]!, { mat }, addProp)));
    props.catch(() => {});
    for (const m of [scans, leaves]) for (const s of m.values()) s.catch(() => {}); // reported where they are awaited
    await tick('Raising the valley', 0);
    await props; // the houses are built with them
    let sites: Site[] = [];
    const land = this.#shapeLand(sunDir, (h, path) => {
      const c = chooseSites(h, path, PAGODA);
      sites = c.sites;
      return c.pads;
    });
    t.height = land.height;
    t.normal = land.normal;
    t.ctrl = land.ctrl;
    await tick('Growing trees', 0.1);
    const world = (this.world = await World.build({ h: land.h, path: land.path, sites }, (text, p) => tick(text, 0.1 + p * 0.1)));
    const [rocks, ferns, log, stump] = await shapes;
    this.models = world.species.map(({ model: m, at }, k) => {
      if (m.scan !== undefined) {
        const leaf = ferns[m.scan].map((x, l) => this.#mesh(`fern${m.scan}.${l}`, x));
        return { kind: m.kind, w: m.size[0], h: m.size[1], wood: [], leaf: [leaf[0], leaf[1], leaf[1]], trees: at };
      }
      return {
        kind: m.kind,
        w: m.size[0],
        h: m.size[1],
        wood: m.wood.map((x, l) => this.#mesh(`wood${k}.${l}`, x.build())),
        leaf: m.leaf.map((x, l) => this.#mesh(`leaf${k}.${l}`, x.build())),
        trees: at,
      };
    });
    this.rocks = world.rocks.map((at, k) => ({ hi: this.#mesh(`rockHi${k}`, rocks[k][0]), lo: this.#mesh(`rockLo${k}`, rocks[k][1]), at }));
    this.props = world.props.map(({ shape, at }, k) => {
      if (typeof shape !== 'string') return { mesh: this.#mesh(`prop${k}`, shape.build(), true), at };
      const [mesh, low] = (shape === 'log' ? log : stump)[0].map((x, l) => this.#mesh(`${shape}.${l}`, x));
      return { mesh: Object.assign(mesh, { low, shadow: low }), at };
    });
    G.upload((t.treeMap = G.tex('RGBA8', 1024, 1024)), 'RGBA', 'UNSIGNED_BYTE', world.treeMap);
    await tick('Painting stone, bark and leaves', 0.25);

    const noise2D = (t.noise2D = G.tex('RGBA16F', 512, 512, { mips: 10 }));
    G.pass('gen_noise2d', noise2D);
    G.mipmaps(noise2D);
    const waves = (t.waves = G.tex('RGBA16F', 512, 512, { mips: 10 }));
    G.pass('gen_waves', waves);
    G.mipmaps(waves);
    t.sunHeight = G.tex('R32F', 1024, 1024);
    const noise3D = (t.noise3D = G.tex('RGBA8', 128, 128, { depth: 128 }));
    for (let z = 0; z < 128; z++) {
      G.pass('gen_cloud_noise', [noise3D, z]);
      if (z % 16 === 15) await tick('Painting stone, bark and leaves', 0.25 + (0.15 * z) / 128);
    }

    const ms = this.q.materialSize,
      mm = { layers: MATERIALS, mips: this.q.materialMips },
      matColor = (t.matColor = G.tex('RGBA8', ms, ms, mm)),
      matNormal = (t.matNormal = G.tex('RGBA8', ms, ms, mm));
    for (let l = 0; l < MATERIALS; l++) {
      const scan = await scans.get(l);
      if (scan) this.#scan(scan, [matColor, l], [matNormal, l]);
      else G.pass('gen_material_color', [matColor, l], {}, { layer: ['1ui', l] });
      await tick('Painting stone, bark and leaves', 0.4 + (0.25 * l) / MATERIALS);
    }
    for (let l = 0; l < MATERIALS; l++) {
      if (scans.has(l)) continue;
      G.pass('gen_material_normal', [matNormal, l], { c: matColor }, { layer: ['1ui', l] });
      await tick('Painting stone, bark and leaves', 0.65 + (0.25 * l) / MATERIALS);
    }
    G.mipmaps(matColor);
    G.mipmaps(matNormal);

    const fol0 = (t.fol0 = G.tex('RGBA8', 1024, 1024, { layers: FOLIAGE, mips: 8 })),
      fol1 = (t.fol1 = G.tex('RGBA8', 1024, 1024, { layers: FOLIAGE, mips: 8 }));
    for (let l = 0; l < FOLIAGE; l++) {
      const scan = await leaves.get(l);
      if (scan) this.#scan(scan, [fol0, l], [fol1, l]);
      else
        G.pass(
          'gen_foliage',
          [
            [fol0, l],
            [fol1, l],
          ],
          {},
          { layer: ['1ui', l] },
        );
      await tick('Painting stone, bark and leaves', 0.9 + 0.02 * l);
    }
    G.mipmaps(fol1);
    this.#foliageMips(fol0);
    this.tex = t as WorldTextures;
    await tick('Painting stone, bark and leaves', 1);
    return world;
  }
  /** The two pictures of a scan into a layer each of two textures: colour and height, normal, roughness and occlusion */
  #scan(pictures: ImageBitmap[], color: [Tex, number], normal: [Tex, number]) {
    const G = this.gpu,
      [col, dat] = pictures.map(b => {
        const x = G.image(b);
        b.close();
        return x;
      });
    G.pass('scan_color', color, { col, dat });
    G.pass('scan_normal', normal, { dat });
    G.free(col);
    G.free(dat);
  }
  /** The heights the sun sees over: for terrain shadows, renewed as the sun moves */
  updateSun(dir: Nums) {
    this.gpu.pass('gen_sun_height', this.tex.sunHeight, { h: this.tex.height }, { sun: ['4f', [dir[0], dir[1], dir[2], 0]] });
  }

  /** Raises the terrain: hills, the mountain ring (lower where the sun sets), the pagoda hill and the lake; gullies; then the path and the
   *  building pads. pads(heights so far, path): pads to level, x, z, flat radius, height, radius cleared of grass, after the pagoda's own */
  #shapeLand(sunDir: Vec3, pads: (h: Float32Array, path: Path) => number[]) {
    const G = this.gpu,
      a = G.tex('R32F', RES, RES),
      b = G.tex('R32F', RES, RES),
      az = norm([sunDir[0], sunDir[2], 0]);
    G.pass('gen_height_base', a, {}, { 'g.sunAz': ['4f', [az[0], az[1], 0, 0]] });
    G.pass('gen_height_erode', b, { src: a });
    const pre = this.#read(b),
      path = new Path(layPath(pre, PAGODA)),
      n = path.n,
      P = [PAGODA[0], PAGODA[2], 17, PAGODA[1], 17, ...pads(pre, path)],
      np = P.length / 5;
    const pathTex = G.tex('RGBA32F', n, 1),
      padTex = G.tex('RGBA32F', np * 2, 1),
      padData = new Float32Array(np * 8);
    for (let i = 0; i < np; i++) padData.set([P[i * 5], P[i * 5 + 1], P[i * 5 + 2], P[i * 5 + 3], P[i * 5 + 4], 0, 0, 0], i * 8);
    G.upload(pathTex, 'RGBA', 'FLOAT', path.points);
    G.upload(padTex, 'RGBA', 'FLOAT', padData);
    // ctrl: r path surface, g closeness to the path, a building pads (no grass)
    const height = G.tex('R32F', RES, RES),
      ctrl = G.tex('RGBA8', RES, RES),
      normal = G.tex('RG16F', RES, RES);
    G.pass('gen_height_final', [height, ctrl], { src: b, path: pathTex, pads: padTex }, { n: ['1ui', n], nPads: ['1ui', np] });
    G.pass('gen_normals', normal, { h: height });
    const h = this.#read(height);
    for (const x of [a, b, pathTex, padTex]) G.free(x);
    return { h, path, height, normal, ctrl };
  }
  /** Reads a single-channel float texture back. In strips, since the readable format has four channels */
  #read(x: Tex) {
    const G = this.gpu,
      g = G.g,
      out = new Float32Array(x.w * x.h),
      rows = 256,
      strip = new Float32Array(x.w * rows * 4);
    G.target([x]);
    for (let y = 0; y < x.h; y += rows) {
      g.readPixels(0, y, x.w, rows, g.RGBA, g.FLOAT, strip);
      for (let i = 0; i < x.w * rows; i++) out[y * x.w + i] = strip[i * 4];
    }
    return out;
  }
  /** A shape onto the GPU. low: also build simplified versions for distance and for shadows */
  #mesh(name: string, m: MeshData, low = false): Mesh {
    const g = this.gpu.g,
      vao = g.createVertexArray();
    g.bindVertexArray(vao);
    const vb = this.gpu.buffer('ARRAY_BUFFER', m.vertices);
    this.gpu.attributes(vb, 40, MESH);
    const ib = this.gpu.buffer('ELEMENT_ARRAY_BUFFER', m.indices),
      out: Mesh = { name, vao, vb, ib, count: m.indices.length, radius: m.radius };
    if (low)
      for (const [k, cell, strict] of [
        ['low', this.q.lowCells, true],
        ['shadow', this.q.shadowCells, false],
      ] as const) {
        // a house brings its whole yard, so its radius is large: cells any coarser than this would swallow poles and tools, shadows and all
        const ix = simplify(m.vertices, 10, m.indices, Math.min(m.radius / cell, this.q.coarsest), strict),
          vao = g.createVertexArray();
        g.bindVertexArray(vao);
        this.gpu.attributes(vb, 40, MESH);
        out[k] = { name: `${name}.${k}`, vao, vb, ib: this.gpu.buffer('ELEMENT_ARRAY_BUFFER', ix), count: ix.length, radius: m.radius };
      }
    g.bindVertexArray(null);
    return out;
  }
  /** Coverage-preserving mip chain: every level reads the one above it, so the readable range is narrowed meanwhile */
  #foliageMips(x: Tex) {
    const g = this.gpu.g,
      range = (a: number, b: number) => {
        this.gpu.unit0(x);
        g.texParameteri(x.target, g.TEXTURE_BASE_LEVEL, a);
        g.texParameteri(x.target, g.TEXTURE_MAX_LEVEL, b);
      };
    for (let m = 1; m < x.mips; m++) {
      range(m - 1, m - 1);
      for (let l = 0; l < FOLIAGE; l++)
        this.gpu.pass('foliage_mip', [x, l, m], { s0: x }, { k: ['4ui', [l, Math.round(1000 * (MIPS[l]?.[m - 1] ?? 1.13)), 0, 0]] });
    }
    range(0, x.mips - 1);
  }
}
