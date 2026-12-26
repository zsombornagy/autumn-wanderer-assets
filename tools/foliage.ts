// Composes the leaf cards the trees are made of (assets/foliage/, two images each, see scans.ts) from photographed leaves (CC0, ambientcg.com):
// many leaves on a twig for the maples and shrubs, a few sprays on a branch for the cedars. The square is a card seen from its front, the
// branch entering at the bottom centre. The colours are only variation around white: each tree brings its own (nature.ts).
// Data squares: normal x and y, thickness (0 twig, 1 leaf), occlusion, coverage.
// Use: node tools/foliage.ts [name ...]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { decode, withPage } from './images.ts';
import { ambientcg, pack, toLinear } from './scans.ts';

const SIZE = 1024,
  SRC = 1024;
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** One leaf cut out of a set: where its stalk ends and where its tip is, in pixels of the set */
interface Leaf {
  set: number;
  stem: [number, number];
  tip: [number, number];
  box: [number, number, number, number];
}
interface Card {
  /** the sets, and the side of each leaf its stalk is on */
  sets: { id: string; stem: 'bottom' | 'right' }[];
  /** where the leaves go (slim: so much narrower than photographed): base of the stalk and direction (y up, the card from -1 to 1), length, brightness and depth 0..1, back to front */
  place: (r: () => number) => { at: [number, number]; angle: number; size: number; depth: number; light: number; slim?: number }[];
  twigs: (r: () => number) => { a: [number, number]; b: [number, number]; w: number; w1?: number }[];
  /** how much of the photographed hue is kept */
  colour: number;
}
/** A round cluster of leaves, all pointing out from the branch */
const cluster =
  (N: number, size: number): Card['place'] =>
  r =>
    Array.from({ length: N }, (_, i) => {
      const a = r() * 2 * Math.PI,
        d = Math.sqrt(r()) * 0.8 * (0.74 + 0.26 * Math.sin(a * 5)),
        at: [number, number] = [Math.cos(a) * d, Math.sin(a) * d],
        L = size * (0.7 + 0.5 * r()),
        angle = Math.atan2(at[0], at[1] + 0.9) + (r() - 0.5) * 1.9;
      return {
        at: [at[0] - Math.sin(angle) * L * 0.4, at[1] - Math.cos(angle) * L * 0.4],
        angle,
        size: L,
        depth: i / N,
        light: 0.8 + 0.4 * r(),
      };
    });
const fork: Card['twigs'] = r =>
  [-1, 0, 1].flatMap(b => {
    const a = b * 0.55 + 0.1,
      L = 0.8 + 0.2 * r();
    return [{ a: [0, -1] as [number, number], b: [Math.sin(a) * L, Math.cos(a) * L - 0.35] as [number, number], w: 0.012 }];
  });
/** The middle of the cedar's card, from its foot to its tip */
const branch = (t: number): [number, number] => [0.07 * Math.sin(t * 3.1) - 0.03 * t, -1 + 1.62 * t];
/** The cedar's boughs: curved side twigs of a branch that itself bends, from the back ones to the front ones. at(t): the point at t along it */
interface Bough {
  at: (t: number) => [number, number];
  depth: number;
  long: number;
}
function boughs(): Bough[] {
  const r = random(41),
    out: Bough[] = [];
  for (let k = 0; k < 13; k++) {
    const t = 0.08 + 0.07 * k + 0.025 * r(),
      [x0, y0] = branch(t),
      side = k % 2 ? 1 : -1,
      long = (1.02 - 0.62 * Math.max(0, t - 0.2)) * (0.55 + 0.5 * r()) * (t < 0.2 ? 0.7 : 1),
      a0 = 1.3 - 0.4 * t + 0.3 * (r() - 0.5), // leaves the branch at a wide angle and turns forwards
      turn = -0.45 - 0.4 * r();
    out.push({
      at: u => {
        // an arc: the direction turns evenly from a0 by `turn`
        const a = a0 + (turn * u) / 2;
        return [x0 + side * Math.sin(a) * long * u, y0 + Math.cos(a) * long * u];
      },
      depth: r(),
      long,
    });
  }
  out.sort((p, q) => p.depth - q.depth);
  out.push({ at: u => branch(0.45 + 0.55 * u), depth: 1, long: 0.9 });
  return out;
}
const CARDS: Record<string, Card> = {
  maple: {
    sets: [
      { id: 'LeafSet010', stem: 'bottom' },
      { id: 'LeafSet027', stem: 'bottom' },
    ],
    place: cluster(190, 0.2),
    twigs: fork,
    colour: 0.12,
  },
  cedar: {
    sets: [{ id: 'LeafSet019', stem: 'right' }],
    // foliage like cords: from every bough slender sprays, two or three end to end, that swing round to point outwards as it does
    place: r => {
      const out: ReturnType<Card['place']> = [];
      for (const { at, depth, long } of boughs()) {
        const n = Math.max(6, Math.round(long / 0.036));
        for (let k = 0; k <= n; k++) {
          const t = 0.1 + (0.9 * k) / n,
            p = at(t),
            q = at(Math.min(1, t + 0.05)),
            o = at(t - 0.05),
            way = Math.atan2(q[0] - o[0], q[1] - o[1]),
            side = k % 2 ? 1 : -1,
            end = k === n;
          let a = way + (end ? 0 : side * (0.75 + 0.45 * r())),
            [x, y] = p;
          const pieces = end ? 2 : 1 + Math.round(1.3 * r() * (1 - 0.4 * t)),
            light = 0.62 + 0.55 * r();
          for (let j = 0; j < pieces; j++) {
            const size = (0.17 - 0.03 * j) * (0.75 + 0.5 * r());
            out.push({
              at: [x, y],
              angle: a,
              size,
              depth: 0.7 * depth + 0.2 * t + 0.1 * r(),
              light: light * (1 + 0.12 * j),
              slim: 0.5 + 0.2 * r(),
            });
            x += Math.sin(a) * size * 0.8;
            y += Math.cos(a) * size * 0.8;
            a += (way - a) * 0.5 + 0.25 * (r() - 0.5);
          }
        }
      }
      return out.sort((p, q) => p.depth - q.depth);
    },
    twigs: () => {
      const all = boughs(),
        // a curve in short pieces, thinning evenly from w0 to w1
        line = (at: Bough['at'], n: number, w0: number, w1: number, end = 1) =>
          Array.from({ length: n }, (_, k) => ({
            a: at((end * k) / n),
            b: at((end * (k + 1)) / n),
            w: w0 + ((w1 - w0) * k) / n,
            w1: w0 + ((w1 - w0) * (k + 1)) / n,
          }));
      return [...all.slice(0, -1).flatMap(({ at }) => line(at, 7, 0.0065, 0.002)), ...line(branch, 14, 0.015, 0.004)];
    },
    colour: 0.35,
  },
  // sixteen single leaves, 4 x 4, for the ones that fall
  leaf: {
    sets: [
      { id: 'LeafSet010', stem: 'bottom' },
      { id: 'LeafSet027', stem: 'bottom' },
    ],
    place: r =>
      Array.from({ length: 16 }, (_, i) => ({
        at: [((i % 4) - 1.5) / 2, (Math.floor(i / 4) - 1.5) / 2 - 0.2] as [number, number],
        angle: 0,
        size: 0.4,
        depth: 1,
        light: 0.9 + 0.2 * r(),
      })),
    twigs: () => [],
    colour: 0.6,
  },
  shrub: {
    sets: [{ id: 'LeafSet001', stem: 'bottom' }],
    place: cluster(170, 0.2),
    twigs: fork,
    colour: 0.2,
  },
};

/** The separate leaves of a set: connected areas of its opacity */
function cut(opacity: Uint8Array, set: number, side: 'bottom' | 'right'): Leaf[] {
  const seen = new Uint8Array(SRC * SRC),
    leaves: Leaf[] = [];
  for (let s = 0; s < SRC * SRC; s++) {
    if (seen[s] || opacity[s * 4] < 128) continue;
    const stack = [s],
      px: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!,
        x = i % SRC;
      px.push(i);
      for (const j of [x > 0 ? i - 1 : -1, x < SRC - 1 ? i + 1 : -1, i - SRC, i + SRC])
        if (j >= 0 && j < SRC * SRC && !seen[j] && opacity[j * 4] >= 128) {
          seen[j] = 1;
          stack.push(j);
        }
    }
    if (px.length < SRC * SRC * 0.004) continue; // dust
    const X = px.map(i => i % SRC),
      Y = px.map(i => Math.floor(i / SRC)),
      most = (a: number[]) => a.reduce((b, v, i) => (v > a[b] ? i : b), 0),
      stem = side === 'bottom' ? most(Y) : most(X),
      tip = side === 'bottom' ? most(Y.map(y => -y)) : most(X.map(x => -x)),
      lo = (a: number[]) => a.reduce((p, q) => Math.min(p, q)),
      hi = (a: number[]) => a.reduce((p, q) => Math.max(p, q));
    leaves.push({ set, stem: [X[stem], Y[stem]], tip: [X[tip], Y[tip]], box: [lo(X), lo(Y), hi(X), hi(Y)] });
  }
  return leaves;
}
async function compose(page: Page, name: string, card: Card) {
  const r = random(7 + name.length * 13),
    S = SIZE,
    n = S * S,
    col = new Float32Array(n * 3).fill(0.6),
    nx = new Float32Array(n),
    ny = new Float32Array(n),
    thick = new Float32Array(n),
    ao = new Float32Array(n).fill(1),
    cover = new Uint8Array(n);
  const sets = await Promise.all(
      card.sets.map(({ id }) => Promise.all(ambientcg(id, ['Color', 'NormalGL', 'Opacity']).map(f => decode(page, f, SRC, SRC)))),
    ),
    leaves = sets.flatMap(([, , o], k) => cut(o, k, card.sets[k].stem));
  // each set relative to the average of its leaves
  const mean = sets.map(([c, , o]) => {
    const m = [0, 0, 0];
    let w = 0;
    for (let i = 0; i < SRC * SRC; i++)
      if (o[i * 4] > 200) {
        w++;
        for (let k = 0; k < 3; k++) m[k] += toLinear[c[i * 4 + k]];
      }
    return m.map(x => x / w);
  });
  for (const { a, b, w, w1 = w / 4 } of card.twigs(r))
    for (let i = 0; i < n; i++) {
      const x = ((i % S) + 0.5) / (S / 2) - 1,
        y = 1 - (Math.floor(i / S) + 0.5) / (S / 2),
        ab = [b[0] - a[0], b[1] - a[1]],
        t = Math.min(Math.max(((x - a[0]) * ab[0] + (y - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2), 0), 1);
      if (Math.hypot(x - a[0] - ab[0] * t, y - a[1] - ab[1] * t) < w + (w1 - w) * t) {
        cover[i] = 1;
        thick[i] = 0;
        col.set([0.25, 0.17, 0.13], i * 3);
      }
    }
  for (const { at, angle, size, depth, light, slim = 1 } of card.place(r)) {
    const leaf = leaves[Math.floor(r() * leaves.length)],
      [c, nor, o] = sets[leaf.set],
      m = mean[leaf.set],
      mirror = r() < 0.5 ? -1 : 1,
      d = [leaf.tip[0] - leaf.stem[0], leaf.tip[1] - leaf.stem[1]],
      L = Math.hypot(d[0], d[1]),
      u = [d[0] / L, d[1] / L], // along the leaf, in the set
      k = L / size,
      up = [Math.sin(angle), Math.cos(angle)],
      squash = (0.72 + 0.28 * r()) * slim, // turned a little about its midrib
      lean = (r() - 0.5) * 1.1,
      nod = (r() - 0.5) * 1.1,
      R = Math.ceil((size * 1.5 * S) / 2),
      cx = Math.round(((at[0] + 1) * S) / 2),
      cy = Math.round(((1 - at[1]) * S) / 2);
    for (let py = Math.max(cy - R, 0); py < Math.min(cy + R, S); py++)
      for (let px = Math.max(cx - R, 0); px < Math.min(cx + R, S); px++) {
        const x = (px + 0.5) / (S / 2) - 1 - at[0],
          y = 1 - (py + 0.5) / (S / 2) - at[1],
          along = (x * up[0] + y * up[1]) * k,
          across = ((x * up[1] - y * up[0]) * k * mirror) / squash,
          sx = leaf.stem[0] + u[0] * along - u[1] * across,
          sy = leaf.stem[1] + u[1] * along + u[0] * across;
        if (sx < leaf.box[0] || sx > leaf.box[2] || sy < leaf.box[1] || sy > leaf.box[3]) continue;
        const j = Math.round(sy) * SRC + Math.round(sx);
        if (o[j * 4] < 128) continue;
        const i = py * S + px,
          rel = [0, 1, 2].map(q => toLinear[c[j * 4 + q]] / m[q]),
          grey = (rel[0] + rel[1] + rel[2]) / 3;
        for (let q = 0; q < 3; q++) col[i * 3 + q] = (grey + (rel[q] - grey) * card.colour) * light * (0.55 + 0.45 * depth);
        // the photographed normal, turned as the leaf is
        const lx = nor[j * 4] / 127.5 - 1,
          ly = nor[j * 4 + 1] / 127.5 - 1,
          a = lx * u[0] - ly * u[1], // along
          b = (-lx * u[1] - ly * u[0]) * mirror; // across
        nx[i] = a * up[0] + b * up[1] + lean;
        ny[i] = a * up[1] - b * up[0] + nod;
        thick[i] = 1;
        ao[i] = 0.5 + 0.5 * depth;
        cover[i] = 1;
      }
  }
  // the edge of the card stays empty
  for (let i = 0; i < n; i++) if (Math.min(i % S, S - 1 - (i % S), Math.floor(i / S), S - 1 - Math.floor(i / S)) < S * 0.008) cover[i] = 0;
  // the average leaf lets the tree's own colour through unchanged: trees.glsl brightens by 1.2 before squaring. Empty pixels take the average
  let sum = 0,
    lit = 0;
  for (let i = 0; i < n; i++)
    if (cover[i] && thick[i]) {
      sum += (col[i * 3] + col[i * 3 + 1] + col[i * 3 + 2]) / 3;
      lit++;
    }
  const gain = (0.8 / 1.44) * (lit / sum),
    normal = (a: Float32Array, i: number, s: number) => 127.5 + (127.5 * s * a[i]) / Math.hypot(nx[i], ny[i], 1);
  const kB = await pack(page, join('assets/foliage', name), S, (i, k) => (cover[i] ? col[i * 3 + k] * gain : 0.5), [
    i => normal(nx, i, 1),
    i => normal(ny, i, 1),
    i => thick[i] * 255,
    i => ao[i] * 255,
    i => cover[i] * 255,
  ]);
  // by how much each smaller copy of the opacity has to be raised so that as much of it stays above the cut (0.42, trees.glsl) as in full
  // size: for MIPS in assets.ts, where a single number does not do
  const gains: number[] = [];
  let A = Float32Array.from(cover),
    want = 0;
  for (const x of A) want += x / n;
  for (let q = S / 2; gains.length < 7; q /= 2) {
    const B = new Float32Array(q * q).map((_, i) => {
      const x = (i % q) * 2,
        y = Math.floor(i / q) * 4 * q;
      return (A[y + x] + A[y + x + 1] + A[y + 2 * q + x] + A[y + 2 * q + x + 1]) / 4;
    });
    const cutAt = Math.max(B.slice().sort()[Math.floor(q * q * (1 - want))], 0.05),
      g = Math.min(Math.max(0.42 / cutAt, 0.6), 2);
    gains.push(+g.toFixed(3));
    A = B.map(x => Math.min(1, x * g));
  }
  console.log(name, 'mips', JSON.stringify(gains));
  console.log(name, leaves.length, 'different leaves,', Math.round((lit / n) * 100), '% covered,', ...kB, 'kB');
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CARDS);
mkdirSync('assets/foliage', { recursive: true });
await withPage(async page => {
  for (const name of names) await compose(page, name, CARDS[name]);
});
