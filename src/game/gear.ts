// What the wanderer wears and carries over the cape: a short mantle of straw in three tiers, a bedroll slung under it with a gourd and a spare
// pair of sandals tied to it, and threads hanging from the torn hem. All of it is laid out on the cloth in every frame, so it goes wherever
// the cape goes and never through it
import { RNG, sstep, type Nums, type Vec3 } from '../math.js';
import { MAT } from '../world/mesh.js';

const byte = (c: Nums) => ((255 << 24) | (Math.round(c[2] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[0] * 255)) >>> 0,
  add = (a: Nums, b: Nums, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  cross = (a: Nums, b: Nums): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = (a: Nums): Vec3 => {
    const l = 1 / Math.max(Math.hypot(a[0], a[1], a[2]), 1e-9);
    return [a[0] * l, a[1] * l, a[2] * l];
  };

/** The first row, the length in rows, how far it stands off the cloth (m), and the number of strands of each tier, the lowest first */
const TIERS: [row: number, long: number, off: number, count: number][] = [
    [12.5, 10, 0.004, 190],
    [9.3, 9, 0.011, 180],
    [6.2, 8, 0.018, 170],
  ],
  JOINTS = 4,
  THREADS = 90,
  /** the roll: half its length and its radius, m; the row of the cloth it lies on; where it is tied, as a share of half its length */
  LONG = 0.315,
  THICK = 0.052,
  LIES = 25,
  TIED = 0.52;

interface Strand {
  x: number;
  y: number;
  /** length down the cloth in rows, and how far it strays sideways on the way */
  long: number;
  drift: number;
  off: number;
  /** how far the tip stands out, m */
  lift: number;
  wide: number;
  /** a thread hangs on below the hem, this many metres */
  below: number;
}

export class Gear {
  readonly count: number;
  readonly #strands: Strand[] = [];
  /** colour, material and texture coordinates of every vertex: they do not change */
  readonly #look: { colour: number; mat: number; uv: [number, number] }[] = [];
  readonly #index: number[] = [];
  readonly #at: Float32Array;
  readonly #out: Float32Array;
  #n = 0;

  /** w, h: columns and rows of the refined cloth; trim: the flag that keeps the cape's pattern off a vertex */
  constructor(
    readonly w: number,
    readonly h: number,
    readonly trim: number,
  ) {
    const r = new RNG(77);
    for (const [row, long, off, count] of TIERS)
      for (let k = 0; k < count; k++) {
        const stray = r.f() < 0.12 ? 1 : 0;
        this.#strands.push({
          x: ((k + r.r(0.1, 0.9)) / count) * (w - 1),
          y: row + r.r(-0.5, 0.5),
          long: long * r.r(0.72, 1.12) + stray * r.r(0, 2),
          drift: r.r(-0.9, 0.9) * (1 + stray),
          off: off + r.r(0, 0.004),
          lift: 0.004 + 0.022 * r.f() ** 2 + stray * r.r(0.01, 0.035),
          wide: r.r(0.003, 0.0075),
          below: 0,
        });
        const dry = r.f(),
          v = r.r(0.38, 1.05);
        for (let j = 0; j < JOINTS; j++)
          for (const s of [0, 1])
            this.#look.push({
              colour: byte([v * (0.66 - 0.16 * dry), v * (0.55 - 0.17 * dry), v * (0.36 - 0.12 * dry)]),
              mat: MAT.STRAW,
              uv: [k * 0.37 + s * 0.12, j * 0.5 + k * 0.13],
            });
      }
    for (let k = 0; k < THREADS; k++) {
      this.#strands.push({
        x: r.r(0.02, 0.98) * (w - 1),
        y: h - 3.4,
        long: 2,
        drift: r.r(-0.6, 0.6),
        off: 0,
        lift: 0.002,
        wide: r.r(0.0009, 0.002),
        below: 0.045 * r.f() ** 2,
      });
      for (let j = 0; j < 2 * JOINTS; j++) this.#look.push({ colour: byte([0.16, 0.05, 0.035]), mat: MAT.CLOTH, uv: [k * 0.1, j * 0.05] });
    }
    for (let k = 0; k < this.#strands.length; k++)
      for (let j = 0; j < JOINTS - 1; j++) {
        const a = (k * JOINTS + j) * 2;
        this.#index.push(a, a + 2, a + 3, a, a + 3, a + 1);
      }
    // the solid things are laid out once on a flat cloth, only to learn how many vertices they have and how they are joined
    const flat = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) flat.set([x * 0.02, -y * 0.015, 0], (y * w + x) * 3);
    this.#at = new Float32Array(3e4);
    this.#out = new Float32Array(3e4);
    this.#n = this.#look.length;
    this.#solids(flat, true);
    this.count = this.#n;
  }
  /** Triangles, for vertices that start at `first` */
  indices(first: number) {
    return this.#index.map(i => i + first);
  }

  /** The cloth at column x, row y */
  #cloth(v: Float32Array, x: number, y: number): Vec3 {
    x = Math.min(Math.max(x, 0), this.w - 1.001);
    y = Math.min(Math.max(y, 0), this.h - 1.001);
    const i = Math.floor(x),
      j = Math.floor(y),
      s = x - i,
      t = y - j,
      o = (j * this.w + i) * 3,
      u = o + this.w * 3,
      at = (c: number) => (v[o + c] * (1 - s) + v[o + 3 + c] * s) * (1 - t) + (v[u + c] * (1 - s) + v[u + 3 + c] * s) * t;
    return [at(0), at(1), at(2)];
  }
  /** Across and down the cloth, and away from the wearer; reach: over how many rows and columns that is judged */
  #frame(v: Float32Array, x: number, y: number, reach: number): [across: Vec3, down: Vec3, out: Vec3] {
    const across = unit(add(this.#cloth(v, x + reach, y), this.#cloth(v, x - reach, y), -1)),
      down = unit(add(this.#cloth(v, x, y + reach), this.#cloth(v, x, y - reach), -1));
    return [across, down, unit(cross(across, down))];
  }
  #put(p: Nums, n: Nums) {
    this.#at.set(p, this.#n * 3);
    this.#out.set(n, this.#n * 3);
    this.#n++;
  }
  #straw(v: Float32Array) {
    for (const s of this.#strands) {
      const [across, down, out] = this.#frame(v, s.x, s.y + s.long / 2, 2);
      for (let j = 0; j < JOINTS; j++) {
        const t = j / (JOINTS - 1),
          p = add(
            add(this.#cloth(v, s.x + s.drift * t, s.y + s.long * t), out, s.off + 0.006 * Math.sin(t * 3) + s.lift * t * t),
            down,
            s.below * t,
          ),
          w = s.wide * (1 - 0.75 * t * t);
        this.#put(add(p, across, -w), unit(add(out, across, -0.6)));
        this.#put(add(p, across, w), unit(add(out, across, 0.6)));
      }
    }
  }
  /** The roll, its cords, the gourd and the sandals */
  #solids(v: Float32Array, first = false) {
    /** a tube through the points with the given half widths; flat: how thick it is, as a share of its width */
    const tube = (
      line: Vec3[],
      r: number[],
      side: Vec3,
      sides: number,
      look: { c: Nums; mat: number; per: [number, number] },
      flat = 1,
    ) => {
      const base = this.#n;
      line.forEach((p, k) => {
        const along = unit(add(line[Math.min(k + 1, line.length - 1)], line[Math.max(k - 1, 0)], -1)),
          up = unit(cross(along, side)),
          a = unit(cross(up, along)),
          // where it narrows, the surface turns towards its end
          turn = ((r[Math.max(k - 1, 0)] - r[Math.min(k + 1, r.length - 1)]) / 0.03) * 0.8;
        for (let s = 0; s < sides; s++) {
          const t = (s / sides) * 2 * Math.PI,
            x = Math.cos(t),
            y = Math.sin(t);
          this.#put(
            add(add(p, a, x * r[k]), up, y * r[k] * flat),
            unit(add(add([a[0] * x, a[1] * x, a[2] * x], up, y / flat), along, turn)),
          );
          if (first) this.#look.push({ colour: byte(look.c), mat: look.mat, uv: [(s / sides) * look.per[0], k * look.per[1]] });
        }
      });
      if (first)
        for (let k = 0; k + 1 < line.length; k++)
          for (let s = 0; s < sides; s++) {
            const a = base + k * sides + s,
              b = base + k * sides + ((s + 1) % sides);
            this.#index.push(a, a + sides, b + sides, a, b + sides, b);
          }
    };
    const mid = (this.w - 1) / 2,
      [, down, out] = this.#frame(v, mid, LIES, 5),
      lean = 2.2,
      dir = unit(add(this.#cloth(v, mid + 13, LIES + lean), this.#cloth(v, mid - 13, LIES - lean), -1)),
      centre = add(this.#cloth(v, mid, LIES), out, THICK + 0.024),
      on = (s: number) => add(centre, dir, s * LONG),
      cloth = { c: [0.075, 0.072, 0.062], mat: MAT.CLOTH, per: [1.4, 0.12] as [number, number] },
      hemp = { c: [0.4, 0.3, 0.17], mat: MAT.CLOTH, per: [0.2, 0.3] as [number, number] },
      red = { c: [0.36, 0.045, 0.03], mat: MAT.CLOTH, per: [0.2, 0.3] as [number, number] };
    // rolled up tight at the cords, looser at the ends, which are hollow in the middle
    const line: Vec3[] = [],
      r: number[] = [];
    for (let k = 0; k <= 24; k++) {
      const s = k / 12 - 1,
        tie = Math.exp(-(((Math.abs(s) - TIED) / 0.075) ** 2));
      line.push(add(on(s), down, 0.004 * Math.sin(s * 5)));
      r.push(THICK * (1 - 0.2 * tie + 0.06 * sstep(0.7, 1, Math.abs(s)) + 0.025 * Math.sin(s * 9)));
    }
    tube([on(-0.96), on(-1.0), ...line, on(1.0), on(0.96)], [0.004, THICK * 0.8, ...r, THICK * 0.8, 0.004], out, 14, cloth);
    for (const e of [-1, 1]) {
      const at = on(e * TIED);
      for (const o of [-0.007, 0.007]) {
        const loop: Vec3[] = [];
        for (let k = 0; k <= 12; k++) {
          const t = (k / 12) * 2 * Math.PI,
            q = THICK * 0.8 + 0.004;
          loop.push(add(add(add(at, dir, o), out, Math.cos(t) * q), down, Math.sin(t) * q));
        }
        tube(loop, new Array(13).fill(0.0045), dir, 5, hemp);
      }
      // slung from the rope at the shoulders, over the straw
      const x = mid + e * 9,
        sling: Vec3[] = [add(at, out, THICK * 0.8)];
      for (const y of [LIES - 7, LIES - 11, LIES - 15, 6.4])
        sling.push(add(this.#cloth(v, x + e * (LIES - y) * 0.12, y), out, y > 7 ? 0.034 : 0.012));
      tube(sling, [0.005, 0.005, 0.005, 0.005, 0.005], dir, 5, hemp);
    }
    // the gourd hangs from one end of the roll, and the sandals from the other: down the cloth when that flies, else straight down
    const fall = unit(add([0, -0.45, 0], down)),
      hang = (s: number, far: number) => add(add(on(s), out, THICK * 0.55 + 0.012 + far * 0.14), fall, far);
    const knot = hang(0.78, 0.085),
      gourd: [number, number][] = [
        [0, 0.004],
        [0.002, 0.0085],
        [0.016, 0.0085],
        [0.018, 0.0065],
        [0.03, 0.01],
        [0.044, 0.0225],
        [0.06, 0.0275],
        [0.075, 0.023],
        [0.087, 0.0165],
        [0.099, 0.022],
        [0.116, 0.037],
        [0.136, 0.0435],
        [0.156, 0.038],
        [0.17, 0.02],
        [0.175, 0.003],
      ],
      axis = unit(add(fall, dir, 0.16));
    tube([add(on(0.78), out, THICK * 0.9), hang(0.78, 0.05), add(knot, axis, 0.02)], [0.003, 0.003, 0.003], dir, 5, red);
    tube(
      gourd.map(g => add(knot, axis, g[0])),
      gourd.map(g => g[1]),
      dir,
      12,
      { c: [0.3, 0.145, 0.05], mat: MAT.PLASTER, per: [0.3, 0.05] },
    );
    const belt: Vec3[] = [];
    for (let k = 0; k <= 10; k++) {
      const t = (k / 10) * 2 * Math.PI;
      belt.push(add(add(add(knot, axis, 0.087), dir, Math.cos(t) * 0.0185), out, Math.sin(t) * 0.0185));
    }
    tube(belt, new Array(11).fill(0.0032), axis, 5, red);
    const end = add(add(knot, axis, 0.087), out, 0.021);
    tube([end, add(end, fall, 0.03), add(end, fall, 0.05), add(end, fall, 0.088)], [0.0028, 0.0028, 0.0062, 0.0085], dir, 6, red);
    for (const k of [0, 1]) {
      const top = add(add(hang(-0.8, 0.05 + 0.03 * k), out, 0.02 * k), dir, -0.03 * k),
        way = unit(add(fall, dir, k ? -0.2 : 0.12)),
        side = unit(cross(way, out)),
        sole: [number, number][] = [
          [0, 0.006],
          [0.006, 0.024],
          [0.03, 0.036],
          [0.07, 0.035],
          [0.12, 0.035],
          [0.17, 0.041],
          [0.205, 0.036],
          [0.222, 0.022],
          [0.227, 0.005],
        ];
      tube(
        sole.map(s => add(top, way, s[0])),
        sole.map(s => s[1]),
        side,
        10,
        { c: [0.4, 0.33, 0.22], mat: MAT.STRAW, per: [1.5, 0.4] },
        0.2,
      );
      tube([add(on(-0.8), out, THICK * 0.9), add(top, way, 0.012)], [0.003, 0.003], dir, 5, hemp);
      // the straps, lying on the sole
      for (const e of [-1, 1])
        tube(
          [
            add(add(top, way, 0.19), out, 0.008),
            add(add(add(top, way, 0.14), side, e * 0.02), out, 0.017),
            add(add(top, way, 0.09), side, e * 0.034),
          ],
          [0.004, 0.005, 0.004],
          dir,
          5,
          { ...hemp, c: [0.2, 0.13, 0.08] },
        );
    }
  }

  /** Writes the vertices from number `first` on, laid on the cloth as it is now; where they were in the last frame is remembered */
  write(cloth: Float32Array, f: Float32Array, u: Uint32Array, previous: Float32Array, first: number) {
    const at = this.#at;
    for (let k = 0; k < this.count; k++) for (let c = 0; c < 3; c++) previous[(first + k) * 4 + c] = at[k * 3 + c];
    this.#n = 0;
    this.#straw(cloth);
    this.#solids(cloth);
    // the first frame, or taken to another place: it did not fly there
    const jumped = Math.hypot(at[0] - previous[first * 4], at[1] - previous[first * 4 + 1], at[2] - previous[first * 4 + 2]) > 1;
    for (let k = 0; k < this.count; k++) {
      const o = (first + k) * 10,
        l = this.#look[k];
      for (let c = 0; c < 3; c++) {
        f[o + c] = at[k * 3 + c];
        f[o + 3 + c] = this.#out[k * 3 + c];
        if (jumped) previous[(first + k) * 4 + c] = at[k * 3 + c];
      }
      previous[(first + k) * 4 + 3] = 1;
      f[o + 6] = l.uv[0];
      f[o + 7] = l.uv[1];
      u[o + 8] = l.colour;
      u[o + 9] = l.mat | this.trim;
    }
  }
}
