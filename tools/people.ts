// Makes the people from MakeHuman's body (CC0) and packs them into assets/people/: a body shaped by its targets and moved into our rest
// pose, with its photographed skin, eyes, brows, lashes and hair; and a jacket of cloth that was left to settle on it (drape.ts):
//   node tools/people.ts [name ...]
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { drape } from './drape.ts';
import { data, fit, morph, pack, readObj, readRig, type Obj, type Rig, type V3 } from './human.ts';
import { MOODS, moods } from './moods.ts';
import { decode, webp, withPage } from './images.ts';

/** The rest pose, from the game's own code; a file per run, as several may run at once */
const BODY_JS = `.cache/body-${process.pid}.mjs`;
await build({
  entryPoints: ['src/game/body.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: BODY_JS,
  logLevel: 'error',
});
const { B, REST, handAt } = (await import(`${process.cwd()}/${BODY_JS}`)) as typeof import('../src/game/body.ts');
rmSync(BODY_JS);
/** Height without hat or hair, m */
const TALL = 1.745;

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k],
  dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len = (a: V3) => Math.hypot(...a),
  norm = (a: V3): V3 => mul(a, 1 / Math.max(len(a), 1e-12));

/** Shape targets and how much of each */
type Shape = [target: string, amount: number][];
interface Person {
  fem?: boolean;
  /** 0 young, 1 old */
  age: number;
  /** more or less muscle than the average, 0..1 */
  strong?: number;
  /** what makes the face its own */
  face: Shape;
  skin: string;
  hair: string;
  brows: string;
  /** seen close all the time: the body smoothed once more, the cloth finer */
  fine?: boolean;
}
const PEOPLE: Record<string, Person> = {
  wanderer: { age: 0.2, strong: 0.45, face: [], skin: 'middleage_asian_male', hair: 'short04', brows: 'eyebrow012', fine: true },
  man1: {
    age: 0,
    face: [
      ['head/head-oval', 0.5],
      ['nose/nose-scale-horiz-decr', 0.4],
      ['chin/chin-width-decr', 0.4],
      ['mouth/mouth-scale-horiz-decr', 0.3],
    ],
    skin: 'young_asian_male',
    hair: 'short04',
    brows: 'eyebrow001',
  },
  man2: {
    age: 0.5,
    strong: 0.3,
    face: [
      ['head/head-square', 0.6],
      ['nose/nose-volume-incr', 0.5],
      ['chin/chin-width-incr', 0.5],
      ['head/head-fat-incr', 0.35],
    ],
    skin: 'middleage_asian_male',
    hair: 'short04',
    brows: 'eyebrow009',
  },
  man3: {
    age: 0.95,
    face: [
      ['head/head-rectangular', 0.5],
      ['nose/nose-hump-incr', 0.4],
      ['chin/chin-prominent-incr', 0.3],
      ['head/head-fat-decr', 0.5],
    ],
    skin: 'old_asian_male',
    hair: 'short04',
    brows: 'eyebrow012',
  },
  woman1: {
    fem: true,
    age: 0,
    face: [
      ['head/head-oval', 0.6],
      ['nose/nose-scale-horiz-decr', 0.3],
    ],
    skin: 'young_asian_female',
    hair: 'ponytail01',
    brows: 'eyebrow004',
  },
  woman2: {
    fem: true,
    age: 0.45,
    face: [
      ['head/head-round', 0.6],
      ['head/head-fat-incr', 0.3],
      ['mouth/mouth-scale-horiz-incr', 0.3],
    ],
    skin: 'middleage_asian_female',
    hair: 'ponytail01',
    brows: 'eyebrow001',
  },
  woman3: {
    fem: true,
    age: 0.95,
    face: [
      ['head/head-diamond', 0.4],
      ['nose/nose-volume-incr', 0.3],
      ['chin/chin-height-decr', 0.3],
    ],
    skin: 'old_asian_female',
    hair: 'ponytail01',
    brows: 'eyebrow006',
  },
};
/** A calm, friendly look: the shapes on their own come out stern, the brows low and the corners of the mouth down */
const CALM: Shape = [
  ...['left', 'right'].map(s => [`expression/units/asian/eyebrows-${s}-inner-up`, 0.4] as Shape[number]),
  ['expression/units/asian/mouth-corner-puller', 0.3],
  ['mouth/mouth-angles-up', 0.35],
  ['head/head-scale-horiz-decr', 0.45],
];
function shapeOf({ fem, age, strong = 0, face, fine }: Person): Shape {
  const x = fem ? 'female' : 'male',
    u = (a: string, m: string) => `macrodetails/universal-${x}-${a}-${m}muscle-averageweight`;
  return [
    [`macrodetails/asian-${x}-young`, 1 - age],
    [`macrodetails/asian-${x}-old`, age],
    [u('young', 'average'), (1 - age) * (1 - strong)],
    [u('young', 'max'), (1 - age) * strong],
    [u('old', 'average'), age],
    ...face,
    ...(fine ? [] : CALM),
  ];
}

// ---------------------------------------------------------------- the body
interface Skin {
  p: V3[];
  /** bone and weight, ours */
  w: Map<number, number>[];
}
/** Our bone for one of MakeHuman's; null for the ones between two of ours, which follow the rest of the arm or trunk */
function bone(b: string): number {
  const L = b.endsWith('.L'),
    side = (l: number, r: number) => (L ? l : r);
  if (/^finger1/.test(b)) return side(B.thumbL, B.thumbR);
  if (/^finger[2-5]-1/.test(b)) return side(B.fingersL, B.fingersR);
  if (/^finger/.test(b)) return side(B.tipsL, B.tipsR);
  if (/^(wrist|metacarpal)/.test(b)) return side(B.handL, B.handR);
  if (/^lowerarm/.test(b)) return side(B.foreL, B.foreR);
  if (/^upperarm/.test(b)) return side(B.uarmL, B.uarmR);
  if (/^(foot|toe)/.test(b)) return side(B.footL, B.footR);
  if (/^lowerleg/.test(b)) return side(B.shinL, B.shinR);
  if (/^upperleg/.test(b)) return side(B.thighL, B.thighR);
  if (/^(clavicle|shoulder|spine0[12]|breast|neck01)/.test(b)) return B.chest;
  if (/^spine0[34]/.test(b)) return B.spine;
  if (/^(root|pelvis|spine05)/.test(b)) return B.pelvis;
  return B.head;
}

/** Bends the fingers, which the base mesh holds straight and spread, as those of a hand that hangs: more towards the little finger, closer
 *  together, the thumb along the index. pose.ts bends them further from there (HANG is what it has to undo for the grip) */
function relax(v: V3[], rig: Rig) {
  const DEG = Math.PI / 180,
    CURL: Record<number, V3> = { 2: [11, 18, 10], 3: [15, 23, 12], 4: [19, 26, 13], 5: [22, 27, 13] },
    spin = (p: V3, c: V3, axis: V3, a: number): V3 => {
      const d = sub(p, c),
        k = norm(axis);
      return add(c, add(add(mul(d, Math.cos(a)), mul(cross(k, d), Math.sin(a))), mul(k, dot(k, d) * (1 - Math.cos(a)))));
    };
  for (const S of ['L', 'R']) {
    const at = (f: number, j: number) => rig.head.get(`finger${f}-${j}.${S}`)!,
      across = norm(sub(at(2, 1), at(5, 1))),
      middle = norm(sub(at(3, 2), at(3, 1)));
    let palm = norm(cross(middle, across));
    if (dot(palm, [S === 'L' ? -1 : 1, -1, 0]) < 0) palm = mul(palm, -1);
    // each joint's turn: about where, about what axis, how far. The ones nearer the palm carry the ones further out
    const turns = new Map<number, [V3, V3, number][]>();
    for (const f of [2, 3, 4, 5]) {
      const dir = norm(sub(at(f, 2), at(f, 1))),
        out = Math.asin(dot(dir, across)) - Math.asin(dot(middle, across)),
        toMiddle = cross(dir, across);
      turns.set(f, [
        [at(f, 1), cross(dir, palm), CURL[f][0] * DEG],
        [at(f, 2), cross(norm(sub(at(f, 3), at(f, 2))), palm), CURL[f][1] * DEG],
        [at(f, 3), cross(norm(sub(at(f, 3), at(f, 2))), palm), CURL[f][2] * DEG],
        [at(f, 1), toMiddle, -out * 0.7],
      ]);
    }
    const thumb = norm(sub(at(1, 3), at(1, 1))),
      // towards the index finger and a little into the palm
      to = norm(add(sub(add(at(2, 1), mul(middle, 0.03)), at(1, 3)), mul(palm, 0.02)));
    turns.set(1, [
      [at(1, 1), cross(thumb, to), 16 * DEG],
      [at(1, 2), cross(thumb, to), 12 * DEG],
      [at(1, 3), cross(thumb, to), 14 * DEG],
    ]);
    const apply = (p: V3, f: number, j: number): V3 => {
      const t = turns.get(f)!;
      for (let i = j; i >= 1; i--) p = spin(p, ...t[i - 1]);
      return t[3] ? spin(p, ...t[3]) : p;
    };
    for (let i = 0; i < v.length; i++) {
      const l = rig.weights[i];
      if (!l.some(([b]) => b.startsWith('finger') && b.endsWith(S))) continue;
      let q: V3 = [0, 0, 0],
        s = 0;
      for (const [b, x] of l) {
        const m = /^finger(\d)-(\d)\.(.)$/.exec(b);
        q = add(q, mul(m && m[3] === S ? apply(v[i], +m[1], +m[2]) : v[i], x));
        s += x;
      }
      v[i] = mul(q, 1 / s);
    }
  }
}
/** Shapes the body and moves it into our rest pose. attach() does the same for things made to fit it */
async function shapeBody(shape: Shape) {
  const o = readObj(await data('3dobjs/base.obj'));
  for (const [t, k] of shape) morph(o.v, await data(`targets/${t}.target`), k);
  let lo = 1e9,
    hi = -1e9;
  for (let i = 0; i < BODY; i++) ((lo = Math.min(lo, o.v[i][1])), (hi = Math.max(hi, o.v[i][1])));
  const k = TALL / (hi - lo);
  o.v = o.v.map(p => [p[0] * k, (p[1] - lo) * k, p[2] * k]);
  const rig = await readRig(o.v),
    at = (b: string) => rig.head.get(b)!;
  relax(o.v, rig);
  // the trunk and the head: heights from joint to joint, straight over; the head brought over the shoulders
  const steps: [number, number][] = [
    [0, 0],
    [at('upperleg01.L')[1], REST[B.thighL][1]],
    [at('upperarm01.L')[1], REST[B.uarmL][1] - 0.012],
    [at('neck01')[1], REST[B.head][1]],
    [TALL, TALL],
  ];
  const trunk = (p: V3): V3 => {
    let i = 1;
    while (i < steps.length - 1 && p[1] > steps[i][0]) i++;
    const [a, x] = steps[i - 1],
      [b, y] = steps[i],
      h = x + ((p[1] - a) / (b - a)) * (y - x),
      up = Math.min(Math.max((h - 1.42) / 0.16, 0), 1);
    return [p[0], h, p[2] + 0.012 - 0.042 * up * up * (3 - 2 * up)];
  };
  // limbs: each bone laid along ours, stretched to its length, and turned about itself so that the palms look inwards
  type Map3 = (p: V3) => V3;
  const maps = new Map<number, Map3>();
  const frame = (dir: V3, fwd: V3): [V3, V3, V3] => {
    const y = norm(dir),
      x = norm(cross(y, fwd)),
      z = cross(x, y);
    return [x, y, z];
  };
  const lay = (from: V3, to: V3, fwd: V3, ours: V3, oursTo: V3, oursFwd: V3): Map3 => {
    const a = frame(sub(to, from), fwd),
      b = frame(sub(oursTo, ours), oursFwd),
      s = len(sub(oursTo, ours)) / len(sub(to, from));
    return p => {
      const d = sub(p, from),
        q = [dot(d, a[0]), dot(d, a[1]) * s, dot(d, a[2])];
      return add(ours, add(add(mul(b[0], q[0]), mul(b[1], q[1])), mul(b[2], q[2])));
    };
  };
  for (const S of ['L', 'R'] as const) {
    const L = S === 'L',
      n = (b: string) => at(`${b}.${S}`),
      [u, f, h, th, sh, ft] = L
        ? [B.uarmL, B.foreL, B.handL, B.thighL, B.shinL, B.footL]
        : [B.uarmR, B.foreR, B.handR, B.thighR, B.shinR, B.footR],
      Z: V3 = [0, 0, 1],
      // across the palm, from the little finger to the index: forwards, in our rest pose
      across = norm(sub(n('finger2-1'), n('finger5-1'))),
      hand = handAt(L ? 1 : -1),
      mid = mul(add(n('finger3-1'), n('finger4-1')), 0.5),
      handTo = add(REST[h], mul(hand.dir, len(sub(mid, n('wrist'))))),
      // the forearm is half way in its turn from the elbow's to the hand's
      elbow = norm(cross(cross(sub(n('wrist'), n('lowerarm01')), [0, 0, 1]), sub(n('wrist'), n('lowerarm01'))));
    maps.set(u, lay(n('upperarm01'), n('lowerarm01'), Z, REST[u], REST[f], Z));
    maps.set(f, lay(n('lowerarm01'), n('wrist'), norm(add(across, elbow)), REST[f], REST[h], Z));
    const m = lay(n('wrist'), mid, across, REST[h], handTo, Z);
    for (const b of L ? [h, B.fingersL, B.tipsL, B.thumbL] : [h, B.fingersR, B.tipsR, B.thumbR]) maps.set(b, m);
    maps.set(th, lay(n('upperleg01'), n('lowerleg01'), Z, REST[th], REST[sh], Z));
    maps.set(sh, lay(n('lowerleg01'), n('foot'), Z, REST[sh], REST[ft], Z));
    const df = sub(REST[ft], n('foot'));
    maps.set(ft, p => add(p, df));
  }
  const w = rig.weights.map(l => {
      const m = new Map<number, number>();
      for (const [b, x] of l) m.set(bone(b), (m.get(bone(b)) ?? 0) + x);
      if (!m.size) m.set(B.head, 1);
      return m;
    }),
    /** A vertex in our rest pose. The hands' joints lie wherever the hand map puts them */
    move = (p: V3, w: Map<number, number>): V3 => {
      let q: V3 = [0, 0, 0],
        s = 0;
      for (const [b, x] of w) ((q = add(q, mul((maps.get(b) ?? trunk)(p), x))), (s += x));
      return mul(q, 1 / s);
    },
    moved: Skin = { p: o.v.map((p, i) => move(p, w[i])), w },
    /** the body again with each expression in its face, and the same in our pose */
    faces = await moods(o.v, rig),
    movedFaces = faces.map(f => f.map((p, i) => (p === o.v[i] ? moved.p[i] : move(p, w[i]))));
  /** Something that fits the body, moved with it. all: held by one bone */
  const attach = (clo: string, obj: Obj, all?: number, face = o.v): Skin => {
    const { pos, on } = fit(clo, obj, face),
      ws = on.map(l => {
        if (all !== undefined) return new Map([[all, 1]]);
        const m = new Map<number, number>();
        for (const [i, x] of l) for (const [b, y] of w[i]) m.set(b, (m.get(b) ?? 0) + Math.max(x, 0) * y);
        return m;
      });
    return { p: pos.map((p, i) => move(p, ws[i])), w: ws };
  };
  return { o, moved, faces, movedFaces, attach };
}
/** The first vertices of the base mesh are the body; the rest are helpers */
const BODY = 13380;

// ---------------------------------------------------------------- meshes
export interface Mesh {
  p: V3[];
  n: V3[];
  uv: [number, number][];
  w: Map<number, number>[];
  part: number;
  i: number[];
  /** which point of the surface it was made of each vertex is, and that surface with each expression (moods.ts): positions, normals */
  from?: number[];
  moods?: { p: V3[]; n: V3[] }[];
  still?: { p: V3[]; n: V3[] };
}
type Quad = [number, number][];
/** Catmull-Clark: every face into quads, smoother */
function subdivide(p: V3[], w: Map<number, number>[], vt: [number, number][], faces: Quad[]) {
  const P: V3[] = p.map(() => [0, 0, 0]),
    W = [...w],
    T = [...vt],
    n = p.length,
    fsum: V3[] = p.map(() => [0, 0, 0]),
    esum: V3[] = p.map(() => [0, 0, 0]),
    fn = new Int32Array(n),
    en = new Int32Array(n),
    bsum: V3[] = p.map(() => [0, 0, 0]),
    bn = new Int32Array(n);
  const edges = new Map<number, { a: number; b: number; f: number[] }>(),
    mixW = (l: number[]) => {
      const m = new Map<number, number>();
      for (const i of l) for (const [b, x] of W[i]) m.set(b, (m.get(b) ?? 0) + x / l.length);
      return m;
    },
    key = (a: number, b: number) => Math.min(a, b) * 1e6 + Math.max(a, b);
  const centre = faces.map(f => {
    const c = mul(
      f.reduce<V3>((s, [v]) => add(s, p[v]), [0, 0, 0]),
      1 / f.length,
    );
    for (const [v] of f) ((fsum[v] = add(fsum[v], c)), fn[v]++);
    P.push(c);
    W.push(mixW(f.map(x => x[0])));
    return P.length - 1;
  });
  faces.forEach((f, k) =>
    f.forEach(([a], i) => {
      const b = f[(i + 1) % f.length][0],
        e = edges.get(key(a, b));
      if (e) e.f.push(k);
      else edges.set(key(a, b), { a, b, f: [k] });
    }),
  );
  const mid = new Map<number, number>();
  for (const [k, e] of edges) {
    const m = mul(add(p[e.a], p[e.b]), 0.5);
    for (const v of [e.a, e.b]) {
      ((esum[v] = add(esum[v], m)), en[v]++);
      if (e.f.length === 1) ((bsum[v] = add(bsum[v], m)), bn[v]++);
    }
    P.push(e.f.length === 2 ? mul(add(mul(m, 2), add(P[centre[e.f[0]]], P[centre[e.f[1]]])), 0.25) : m);
    W.push(mixW([e.a, e.b]));
    mid.set(k, P.length - 1);
  }
  for (let v = 0; v < n; v++) {
    if (!fn[v]) P[v] = p[v];
    else if (bn[v]) P[v] = mul(add(mul(bsum[v], 1 / bn[v]), p[v]), 0.5);
    else {
      const N = fn[v];
      P[v] = mul(add(add(mul(fsum[v], 1 / N), mul(esum[v], 2 / en[v])), mul(p[v], N - 3)), 1 / N);
    }
  }
  const out: Quad[] = [];
  faces.forEach((f, k) => {
    const m = f.length,
      avg = (l: number[]): [number, number] => [
        l.reduce((s, i) => s + vt[i][0], 0) / l.length,
        l.reduce((s, i) => s + vt[i][1], 0) / l.length,
      ];
    T.push(avg(f.map(x => x[1])));
    const tc = T.length - 1,
      te = f.map(([, t], i) => {
        T.push(avg([t, f[(i + 1) % m][1]]));
        return T.length - 1;
      });
    for (let i = 0; i < m; i++) {
      const [v, t] = f[i],
        next = mid.get(key(v, f[(i + 1) % m][0]))!,
        prev = mid.get(key(f[(i + m - 1) % m][0], v))!;
      out.push([
        [v, t],
        [next, te[i]],
        [centre[k], tc],
        [prev, te[(i + m - 1) % m]],
      ]);
    }
  });
  return { p: P, w: W, vt: T, faces: out };
}
function normals(p: V3[], faces: Quad[]) {
  const n: V3[] = p.map(() => [0, 0, 0]);
  for (const f of faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0][0], f[i][0], f[i + 1][0]],
        x = cross(sub(p[b], p[a]), sub(p[c], p[a]));
      for (const v of [a, b, c]) n[v] = add(n[v], x);
    }
  return n.map(norm);
}
/** Faces as an indexed mesh, a vertex for every pair of position and texture coordinate */
function mesh(
  p: V3[],
  w: Map<number, number>[],
  vt: [number, number][],
  faces: Quad[],
  part: number,
  uv = (t: [number, number]) => t,
  moods: V3[][] = [],
): Mesh {
  const n = normals(p, faces),
    m: Mesh = {
      p: [],
      n: [],
      uv: [],
      w: [],
      part,
      i: [],
      from: [],
      moods: moods.map(q => ({ p: q, n: normals(q, faces) })),
      still: { p, n },
    },
    seen = new Map<number, number>(),
    corner = ([v, t]: [number, number]) => {
      const k = v * 1e6 + t;
      if (!seen.has(k)) {
        seen.set(k, m.p.length);
        m.p.push(p[v]);
        m.n.push(n[v]);
        m.w.push(w[v]);
        m.from!.push(v);
        m.uv.push(uv([vt[t][0], 1 - vt[t][1]]));
      }
      return seen.get(k)!;
    };
  for (const f of faces) for (let i = 1; i + 1 < f.length; i++) m.i.push(corner(f[0]), corner(f[i]), corner(f[i + 1]));
  return m;
}
/** The faces of m that keep() wants, by the position of their corners */
function only(m: Mesh, keep: (p: V3) => boolean): Mesh {
  const to = new Map<number, number>(),
    out: Mesh = { p: [], n: [], uv: [], w: [], part: m.part, i: [], from: m.from && [], moods: m.moods, still: m.still };
  for (let i = 0; i < m.i.length; i += 3) {
    const t = m.i.slice(i, i + 3);
    if (!t.some(v => keep(m.p[v]))) continue;
    for (const v of t) {
      if (!to.has(v)) {
        to.set(v, out.p.length);
        out.p.push(m.p[v]);
        out.n.push(m.n[v]);
        out.uv.push(m.uv[v]);
        out.w.push(m.w[v]);
        if (m.from) out.from!.push(m.from[v]);
      }
      out.i.push(to.get(v)!);
    }
  }
  return out;
}
/** Writes meshes: the header's length, the header, then per mesh the vertices (24 bytes: position as shares of the box, normal, uv, four
 *  bones and four weights, and which row of the moods it has, from 1) and the indices (32 bits). Last the moods: for every vertex that any
 *  of them moves a row of position and normal per mood, 8 bytes, as shares of `most` (m) and of 1, 128 being none */
function write(file: string, meshes: Mesh[]) {
  const all = meshes.flatMap(m => m.p),
    lo = [0, 1, 2].map(k => all.reduce((s, p) => Math.min(s, p[k]), 1e9)),
    size = [0, 1, 2].map(k => all.reduce((s, p) => Math.max(s, p[k]), -1e9) - lo[k]),
    parts: Buffer[] = [],
    rows: { p: V3; n: V3 }[][] = [];
  for (const m of meshes) {
    const b = Buffer.alloc(m.p.length * 24);
    m.p.forEach((p, i) => {
      const at = i * 24;
      for (let k = 0; k < 3; k++) {
        b.writeUInt16LE(Math.round(((p[k] - lo[k]) / size[k]) * 65535), at + k * 2);
        b.writeInt8(Math.round(m.n[i][k] * 127), at + 6 + k);
      }
      for (let k = 0; k < 2; k++) b.writeInt16LE(Math.round(Math.max(-1.99, Math.min(1.99, m.uv[i][k])) * 16384), at + 10 + k * 2);
      const w = [...m.w[i]].sort((a, b) => b[1] - a[1]).slice(0, 4),
        s = w.reduce((x, y) => x + y[1], 0) || 1;
      const v = m.from?.[i];
      if (v !== undefined && m.moods?.length) {
        const row = m.moods.map(q => ({ p: sub(q.p[v], m.still!.p[v]), n: sub(q.n[v], m.still!.n[v]) }));
        if (row.some(d => len(d.p) > 1e-4)) b.writeUInt16LE(rows.push(row), at + 22);
      }
      w.forEach(([j, x], k) => (b.writeUInt8(j, at + 14 + k), b.writeUInt8(Math.floor((x / s) * 255 + 0.5), at + 18 + k)));
    });
    parts.push(b, Buffer.from(Uint32Array.from(m.i).buffer));
  }
  const most = rows.flat().reduce((s, d) => Math.max(s, ...d.p.map(Math.abs)), 1e-6),
    table = Buffer.alloc(rows.length * Object.keys(MOODS).length * 8, 128),
    byte = (x: number) => 128 + Math.round(Math.max(-1, Math.min(1, x)) * 127);
  rows.flat().forEach((d, i) => {
    for (let k = 0; k < 3; k++) {
      table[i * 8 + k] = byte(d.p[k] / most);
      table[i * 8 + 4 + k] = byte(d.n[k]);
    }
  });
  parts.push(table);
  let head = Buffer.from(
    JSON.stringify({
      lo,
      size,
      moods: { rows: rows.length, most },
      parts: meshes.map(m => ({ part: m.part, vertices: m.p.length, indices: m.i.length })),
    }),
  );
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
  const h = Buffer.alloc(4);
  h.writeUInt32LE(head.length);
  writeFileSync(file, Buffer.concat([h, head, ...parts]));
  console.log(
    file,
    meshes.map(m => `${m.part}: ${m.p.length} vertices`).join(', '),
    `${rows.length} in expressions, up to ${(most * 1000).toFixed(1)} mm`,
    `${(parts.reduce((s, b) => s + b.length, 0) / 1024).toFixed(0)} KB`,
  );
}

// ---------------------------------------------------------------- the wanderer
/** What the shader paints, by part (hero_fs) */
const SKIN = 9,
  EYE = 10,
  HAIR = 11;
/** Where each picture lies in the atlas of hair, brows, lashes and eyes: x, y, size, in shares of it. The colour; its coverage half a width on */
const TILES = { hair: [0, 0, 0.5], brow: [0, 0.5, 0.25], lash: [0.25, 0.5, 0.25], eye: [0, 0.75, 0.25] } as const;
const inTile =
  ([x, y, s]: readonly [number, number, number]) =>
  ([u, v]: [number, number]): [number, number] => [
    x + (0.002 + 0.996 * Math.min(Math.max(u, 0), 1)) * s,
    y + (0.002 + 0.996 * Math.min(Math.max(v, 0), 1)) * s,
  ];

mkdirSync('assets/people', { recursive: true });
const sys = await pack('makehuman_system_assets', 'makehuman_system_assets_cc0'),
  wrists = (p: V3) =>
    [B.handL, B.handR].map(h => [h, len(sub(p, REST[h])), dot(sub(p, REST[h]), handAt(h === B.handL ? 1 : -1).dir)] as const);
/** Of the body only what the clothes leave bare: head and neck, the top of the chest, the hands and wrists */
const seen = (p: V3) =>
  (p[1] > 1.44 && Math.abs(p[0]) < 0.115) ||
  (p[1] > 1.24 && p[2] > 0.03 && Math.abs(p[0]) < 0.1) ||
  wrists(p).some(([h, d, along]) => d < 0.24 && along > -0.036 && p[1] < REST[h][1] + 0.13 && Math.abs(p[0]) > 0.2);

/** and less of it on the villagers, whose scarf hides the rest and whose coarser cloth would let it through */
const seenLess = (p: V3) =>
  p[1] > 1.4
    ? Math.hypot(p[0], p[2] + 0.015) < 0.07 + 0.035 * Math.min(1, Math.max(0, (p[1] - 1.45) / 0.03)) || p[1] > 1.51
    : seen(p) && (Math.abs(p[0]) > 0.2 || Math.abs(p[0]) < (p[1] - 1.24) * 0.4);

/** Skin that lies under cloth goes, or it comes through as the body bends: kept is what is bare, and a rim of it inside the openings, sunk a
 *  little so that the edge of the cloth moves over it */
function uncovered(skin: Mesh, cloth: Mesh[]): Mesh {
  const CELL = 0.05,
    REACH = 0.18,
    key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512),
    cell = (v: number) => Math.floor(v / CELL),
    grid = new Map<number, [V3, V3, V3][]>();
  for (const m of cloth)
    for (let i = 0; i < m.i.length; i += 3) {
      const t: [V3, V3, V3] = [m.p[m.i[i]], m.p[m.i[i + 1]], m.p[m.i[i + 2]]],
        lo = [0, 1, 2].map(k => cell(Math.min(t[0][k], t[1][k], t[2][k]))),
        hi = [0, 1, 2].map(k => cell(Math.max(t[0][k], t[1][k], t[2][k])));
      for (let x = lo[0]; x <= hi[0]; x++)
        for (let y = lo[1]; y <= hi[1]; y++)
          for (let z = lo[2]; z <= hi[2]; z++) {
            const k = key(x, y, z);
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k)!.push(t);
          }
    }
  const hits = (o: V3, d: V3) => {
    for (let s = -0.03; s <= REACH; s += CELL / 3) {
      const q = add(o, mul(d, s));
      for (const [a, b, c] of grid.get(key(cell(q[0]), cell(q[1]), cell(q[2]))) ?? []) {
        const e = sub(b, a),
          f = sub(c, a),
          h = cross(d, f),
          det = dot(e, h);
        if (Math.abs(det) < 1e-12) continue;
        const w = sub(o, a),
          u = dot(w, h) / det,
          g = cross(w, e),
          v = dot(d, g) / det,
          l = dot(f, g) / det;
        if (u >= 0 && v >= 0 && u + v <= 1 && l > -0.025 && l < REACH) return true;
      }
    }
    return false;
  };
  const under = skin.p.map((p, i) => hits(p, skin.n[i])),
    open = skin.p.filter((_, i) => !under[i]);
  // a point or two seen through a gap between folds is no opening
  skin.p.forEach((p, i) => (under[i] ||= open.filter(q => Math.abs(q[1] - p[1]) < 0.035 && len(sub(p, q)) < 0.035).length < 5));
  const bare = skin.p.filter((_, i) => !under[i]),
    rim = (p: V3) => (Math.abs(p[0]) > 0.2 ? 0.022 : 0.012),
    near = skin.p.map((p, i) => !under[i] || bare.some(q => Math.abs(q[1] - p[1]) < 0.03 && len(sub(p, q)) < rim(p))),
    kept = new Set(skin.p.filter((_, i) => near[i]));
  console.log(`  skin: ${bare.length} of ${skin.p.length} vertices bare, ${kept.size} kept`);
  const p = skin.p.map((q, i) => (under[i] ? sub(q, mul(skin.n[i], 0.004)) : q)),
    ends = new Set(p.filter((_, i) => near[i]));
  return only({ ...skin, p }, q => ends.has(q));
}

async function make(name: string, who: Person) {
  const body = await shapeBody(shapeOf(who)),
    smooth = subdivide(body.moved.p, body.moved.w, body.o.vt, body.o.groups.get('body')!),
    rough = { p: body.moved.p, w: body.moved.w, vt: body.o.vt, faces: body.o.groups.get('body')! },
    f = who.fine ? smooth : rough,
    quads = body.o.groups.get('body')!,
    whole = mesh(
      f.p,
      f.w,
      f.vt,
      f.faces,
      SKIN,
      undefined,
      body.movedFaces.map(p => (who.fine ? subdivide(p, body.moved.w, body.o.vt, quads).p : p)),
    ),
    skin = only(whole, who.fine ? seen : seenLess),
    cloth = process.env.BARE
      ? []
      : drape({ p: smooth.p.slice(), n: normals(smooth.p, smooth.faces), w: smooth.w }, REST, B, 12, who.fine ? 0.0075 : 0.0115),
    meshes = [process.env.BARE ? whole : uncovered(skin, cloth)];
  for (const [dir, thing, part, tile] of [
    ['hair', who.hair, HAIR, TILES.hair],
    ['eyebrows', who.brows, HAIR, TILES.brow],
    ['eyelashes', 'eyelashes01', HAIR, TILES.lash],
    ['eyes', 'high-poly', EYE, TILES.eye],
  ] as const) {
    const at = `${sys}/${dir}/${thing}/${thing}`,
      obj = readObj(`${at}.obj`),
      s = body.attach(`${at}.mhclo`, obj, B.head),
      moods = dir === 'hair' ? [] : body.faces.map(v => body.attach(`${at}.mhclo`, obj, B.head, v).p);
    // a little proud of the skull, or the temples come through it
    if (dir === 'hair') s.p = s.p.map(p => add(mul(sub(p, [0, 1.62, 0]), 1.02), [0, 1.62, 0]));
    meshes.push(mesh(s.p, s.w, obj.vt, [...obj.groups.values()].flat(), part, inTile(tile), moods));
  }
  if (!process.env.BARE) {
    meshes.push(...cloth);
    // cloth wound round the wrists and the backs of the hands: the skin there, a little outwards. uv: round, along the arm
    const wrap = only(
      { ...whole, part: 15, p: whole.p.map((p, i) => add(p, mul(whole.n[i], 0.0045))) },
      p => wrists(p).some(([, l, d]) => l < 0.2 && d > -0.085 && d < 0.042) && Math.abs(p[0]) > 0.25, // not the thigh beside them
    );
    // a straight edge across the hand rather than along the triangles
    wrap.p = wrap.p.map(p => {
      const L = p[0] > 0,
        { dir } = handAt(L ? 1 : -1);
      return add(p, mul(dir, Math.min(0, 0.028 - dot(sub(p, REST[L ? B.handL : B.handR]), dir))));
    });
    wrap.uv = wrap.p.map(p => {
      const h = p[0] > 0 ? B.handL : B.handR,
        d = sub(p, REST[h]);
      return [Math.atan2(d[0], d[2]) / Math.PI, dot(d, handAt(h === B.handL ? 1 : -1).dir)];
    });
    meshes.push(wrap);
  }
  write(`assets/people/${name}.bin`, meshes);
  // its pictures: the skin, and the atlas of hair, brows, lashes and eyes
  await withPage(async page => {
    const S = who.fine ? 2048 : 1024,
      A = who.fine ? 2048 : 1024,
      file = readdirSync(`${sys}/skins/${who.skin}`).find(f => f.endsWith('.png'))!;
    writeFileSync(
      `assets/people/${name}-skin.webp`,
      await webp(page, await decode(page, `${sys}/skins/${who.skin}/${file}`, S, S), S, S, 0.9),
    );
    const atlas = new Uint8Array(A * A * 4).fill(255),
      put = async (file: string, [x, y, s]: readonly [number, number, number], under: V3 | null) => {
        const n = s * A,
          a = await decode(page, file, n, n);
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const q = (j * n + i) * 4,
              k = ((y * A + j) * A + x * A + i) * 4,
              c = a[q + 3] / 255;
            for (let m = 0; m < 3; m++) {
              atlas[k + m] = under ? a[q + m] * c + under[m] * (1 - c) : a[q + m];
              atlas[k + A * 2 + m] = a[q + 3]; // half a width to the right
            }
          }
      };
    await put(`${sys}/hair/${who.hair}/${who.hair}_diffuse.png`, TILES.hair, [30, 26, 24]);
    await put(`${sys}/eyebrows/${who.brows}/${who.brows}.png`, TILES.brow, [30, 24, 20]);
    await put(`${sys}/eyelashes/eyelashes01/eyelashes01.png`, TILES.lash, [16, 12, 10]);
    await put(await data('eyes/materials/brown_eye.png'), TILES.eye, [226, 216, 208]);
    writeFileSync(`assets/people/${name}-hair.webp`, await webp(page, atlas, A, A, 0.9));
  });
}
const names = process.argv.slice(2);
for (const [name, who] of Object.entries(PEOPLE)) if (!names.length || names.includes(name)) await make(name, who);
