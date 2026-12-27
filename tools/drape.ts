// A jacket (kosode) left to settle on a body: a loose sheet round the trunk and arms with a little more cloth in it than the shape needs,
// so that it buckles into folds of its own where the sash and the bent arms gather it; and the collar, folded bands laid along its edge.
// Positions in metres, in the rest pose
import type { Mesh } from './people.ts';
import type { V3 } from './human.ts';

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k],
  dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len = (a: V3) => Math.hypot(a[0], a[1], a[2]),
  norm = (a: V3): V3 => mul(a, 1 / Math.max(len(a), 1e-12)),
  mix = (a: number, b: number, t: number) => a + (b - a) * t,
  step = (a: number, b: number, x: number) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
  },
  smin = (a: number, b: number, k: number) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };
function cone(p: V3, a: V3, b: V3, ra: number, rb: number) {
  const ab = sub(b, a),
    t = Math.min(Math.max(dot(sub(p, a), ab) / dot(ab, ab), 0), 1);
  return len(sub(p, add(a, mul(ab, t)))) - mix(ra, rb, t);
}

export interface Body {
  p: V3[];
  n: V3[];
  w: Map<number, number>[];
}
/** The nearest point of the body's surface */
class Near {
  private cells = new Map<number, number[]>();
  private readonly b: Body;
  private readonly h: number;
  constructor(b: Body, h = 0.03) {
    this.b = b;
    this.h = h;
    b.p.forEach((p, i) => {
      const k = this.key(...(p.map(x => Math.floor(x / this.h)) as V3));
      if (!this.cells.has(k)) this.cells.set(k, []);
      this.cells.get(k)!.push(i);
    });
  }
  private key(x: number, y: number, z: number) {
    return (x + 500) * 1e6 + (y + 500) * 1e3 + (z + 500);
  }
  at(p: V3, reach = 2): number {
    const c = p.map(x => Math.floor(x / this.h));
    let best = -1,
      d = 1e9;
    for (let r = 0; r <= reach && (best < 0 || r <= 1); r++)
      for (let x = -r; x <= r; x++)
        for (let y = -r; y <= r; y++)
          for (let z = -r; z <= r; z++) {
            if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
            for (const i of this.cells.get(this.key(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
              const q = this.b.p[i],
                e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
              if (e < d) ((d = e), (best = i));
            }
          }
    return best;
  }
}

/** Surface nets: the surface f = 0 as triangles */
function net(lo: V3, hi: V3, h: number, f: (p: V3) => number) {
  const n = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / h) + 2),
    I = (x: number, y: number, z: number) => (z * n[1] + y) * n[0] + x,
    d = new Float32Array(n[0] * n[1] * n[2]),
    id = new Int32Array(d.length).fill(-1),
    p: V3[] = [],
    t: number[] = [];
  for (let z = 0; z < n[2]; z++)
    for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) d[I(x, y, z)] = f([lo[0] + x * h, lo[1] + y * h, lo[2] + z * h]);
  for (let z = 0; z < n[2] - 1; z++)
    for (let y = 0; y < n[1] - 1; y++)
      for (let x = 0; x < n[0] - 1; x++) {
        let s: V3 = [0, 0, 0],
          c = 0;
        for (let a = 0; a < 8; a++)
          for (let k = 0; k < 3; k++) {
            const b = a | (1 << k);
            if (a === b) continue;
            const A: V3 = [a & 1, (a >> 1) & 1, a >> 2],
              da = d[I(x + A[0], y + A[1], z + A[2])],
              db = d[I(x + (b & 1), y + ((b >> 1) & 1), z + (b >> 2))];
            if (da < 0 === db < 0) continue;
            A[k] += da / (da - db);
            ((s = add(s, A)), c++);
          }
        if (!c) continue;
        id[I(x, y, z)] = p.length;
        p.push([0, 1, 2].map(k => lo[k] + ([x, y, z][k] + s[k] / c) * h) as V3);
      }
  const quad = (a: number, b: number, c: number, e: number, flip: boolean) => {
    if (Math.min(a, b, c, e) < 0) return;
    if (flip) t.push(a, c, b, a, e, c);
    else t.push(a, b, c, a, c, e);
  };
  for (let z = 1; z < n[2] - 1; z++)
    for (let y = 1; y < n[1] - 1; y++)
      for (let x = 1; x < n[0] - 1; x++) {
        const o = d[I(x, y, z)] >= 0,
          v = (a: number, b: number, c: number) => id[I(x - a, y - b, z - c)];
        if (o !== d[I(x + 1, y, z)] >= 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), o);
        if (o !== d[I(x, y + 1, z)] >= 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), o);
        if (o !== d[I(x, y, z + 1)] >= 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), o);
      }
  return { p, t };
}
/** Drops the triangles any corner of which is not kept, and the points no triangle needs */
function cut(p: V3[], t: number[], keep: (p: V3) => boolean) {
  const k = p.map(keep),
    to = new Int32Array(p.length).fill(-1),
    q: V3[] = [],
    u: number[] = [];
  for (let i = 0; i < t.length; i += 3) {
    if (!k[t[i]] || !k[t[i + 1]] || !k[t[i + 2]]) continue;
    for (const v of [t[i], t[i + 1], t[i + 2]]) {
      if (to[v] < 0) ((to[v] = q.length), q.push(p[v]));
      u.push(to[v]);
    }
  }
  return { p: q, t: u };
}
const vertexNormals = (p: V3[], t: number[]) => {
  const n: V3[] = p.map(() => [0, 0, 0]);
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i], t[i + 1], t[i + 2]],
      x = cross(sub(p[b], p[a]), sub(p[c], p[a]));
    for (const v of [a, b, c]) n[v] = add(n[v], x);
  }
  return n.map(norm);
};

/** The sash, which gathers the cloth: heights, and half its width and depth inside */
const SASH = { from: 0.985, to: 1.1, x: 0.172, z: 0.134 };
/** Where the collar runs, from the nape over the shoulder down the front to the sash. side 1: the left half, which lies on top and crosses
 *  over to the right hip; -1 the right half */
function collarLine(side: number): V3[] {
  const l: V3[] = [
      [0, 1.512, -0.082],
      [0.045, 1.51, -0.072],
      [0.074, 1.498, -0.03],
      [0.076, 1.474, 0.022],
      [0.056, 1.428, 0.066],
      [0.026, 1.365, 0.1],
      [-0.012, 1.285, 0.122],
      [-0.052, 1.195, 0.13],
      [-0.088, 1.1, 0.128],
      [-0.105, 1.03, 0.12],
    ],
    out: V3[] = [];
  for (let i = 0; i < l.length - 1; i++) {
    const [a, b, c, d] = [l[Math.max(i - 1, 0)], l[i], l[i + 1], l[Math.min(i + 2, l.length - 1)]];
    for (let k = 0; k < 8; k++) {
      const u = k / 8;
      out.push(
        [0, 1, 2].map(
          m => b[m] + 0.5 * u * (c[m] - a[m] + u * (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m] + u * (3 * (b[m] - c[m]) + d[m] - a[m]))),
        ) as V3,
      );
    }
  }
  out.push(l[l.length - 1]);
  return out.map(p => [p[0] * side, p[1], p[2]]);
}

export function drape(body: Body, REST: V3[], B: Record<string, number>, part: number, H: number): Mesh[] {
  // dressed with the arms held out, which are then lowered while the cloth settles, as one puts on a jacket: it creases at the armpits
  const OUT = 0.85,
    ARM = new Set([B.uarmL, B.foreL, B.handL, B.uarmR, B.foreR, B.handR, B.fingersR, B.tipsR, B.thumbR, B.fingersL, B.tipsL, B.thumbL]),
    share = body.w.map(m => {
      let k = 0,
        all = 0;
      for (const [b, x] of m) ((all += x), (k += ARM.has(b) ? x : 0));
      return k / all;
    }),
    /** q turned out by the angle a about the shoulder on its side */
    turn = (q: V3, a: number, about = true): V3 => {
      const s = q[0] > 0 ? 1 : -1,
        o = about ? REST[s > 0 ? B.uarmL : B.uarmR] : ([0, 0, 0] as V3),
        c = Math.cos(a),
        k = Math.sin(a) * s,
        x = q[0] - o[0],
        y = q[1] - o[1];
      return [o[0] + x * c - y * k, o[1] + x * k + y * c, q[2]];
    },
    posed = (a: number): Body => ({
      p: body.p.map((q, i) => (share[i] > 0 ? add(mul(turn(q, a), share[i]), mul(q, 1 - share[i])) : q)),
      n: body.n.map((v, i) => {
        if (share[i] === 0) return v;
        const s = body.p[i][0] > 0 ? 1 : -1,
          c = Math.cos(a * share[i]),
          k = Math.sin(a * share[i]) * s;
        return [v[0] * c - v[1] * k, v[0] * k + v[1] * c, v[2]];
      }),
      w: body.w,
    });
  let now = posed(OUT),
    near = new Near(now);
  const arms = [1, -1].map(s => {
    const L = s > 0,
      a = REST[L ? B.uarmL : B.uarmR],
      b = turn(REST[L ? B.foreL : B.foreR], OUT),
      c = turn(REST[L ? B.handL : B.handR], OUT),
      dir = norm(sub(c, b));
    return { s, a, b, c, dir, end: add(c, mul(dir, -0.058)) };
  });
  // ---- the shape before it settles: loose round the trunk, sleeves wide at the shoulder and narrow at the wrist, so that no bag of cloth hangs over the hand
  const shape = (p: V3) => {
    const y = p[1],
      wide = mix(0.172, 0.186, step(1.05, 1.32, y)) - 0.03 * step(1.4, 1.5, y),
      deep = mix(0.134, 0.13, step(1.05, 1.3, y)) - 0.025 * step(1.38, 1.5, y);
    let d = (Math.hypot(p[0] / wide, (p[2] + 0.004) / deep) - 1) * deep;
    d = Math.max(d, y - 1.47, 0.95 - y);
    d = smin(d, cone(p, [-0.15, 1.418, -0.012], [0.15, 1.418, -0.012], 0.068, 0.068), 0.07);
    d = smin(d, cone(p, [0, 1.42, -0.02], [0, 1.52, -0.022], 0.1, 0.082), 0.06);
    for (const { a, b, end, dir } of arms) {
      const beyond = add(end, mul(dir, 0.005)),
        low: V3 = [0, -1, -0.25];
      let e = smin(cone(p, a, b, 0.072, 0.062), cone(p, b, beyond, 0.061, 0.046), 0.05);
      e = smin(e, cone(p, add(b, mul(low, 0.014)), add(b, mul(dir, 0.1)), 0.05, 0.044), 0.05); // a little fullness under the elbow
      d = smin(d, e, 0.035);
    }
    return d;
  };
  const left = collarLine(1),
    right = collarLine(-1),
    // the opening at the neck: above the line where the halves cross, between the two collars, and all round the neck behind
    open = (p: V3) => {
      const at = left.reduce((b, q) =>
        Math.abs(q[1] - p[1]) + (q[2] > 0 === p[2] > 0 ? 0 : 1) < Math.abs(b[1] - p[1]) + (b[2] > 0 === p[2] > 0 ? 0 : 1) ? q : b,
      );
      if (p[1] > 1.505) return true;
      return p[2] > 0.0 && p[1] > 1.31 && Math.abs(p[0]) < at[0] - 0.004;
    };
  const raw = net([-0.86, 0.93, -0.24], [0.86, 1.56, 0.26], H, shape),
    { p, t } = cut(raw.p, raw.t, q => {
      if (q[1] < 0.985 && Math.abs(q[0]) < 0.24) return false;
      if (arms.some(({ s, end, dir }) => q[0] * s > 0.2 && dot(sub(q, end), dir) > 0)) return false;
      return !open(q);
    });

  // ---- settling: position based dynamics. Distances along the triangles' edges, longer than the shape's own by the ease; across each pair
  // of triangles a weaker one against sharp creases
  const n = p.length,
    P = new Float64Array(n * 3),
    Q = new Float64Array(n * 3),
    edge = new Map<number, number[]>();
  p.forEach((q, i) => (P.set(q, i * 3), Q.set(q, i * 3)));
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = t[i + k],
        b = t[i + ((k + 1) % 3)],
        key = Math.min(a, b) * 1e6 + Math.max(a, b);
      if (!edge.has(key)) edge.set(key, []);
      edge.get(key)!.push(t[i + ((k + 2) % 3)]);
    }
  const ci: number[] = [],
    cl: number[] = [],
    ck: number[] = [],
    fixed = new Uint8Array(n),
    onArm = (q: V3) => step(0.17, 0.25, Math.abs(q[0]));
  const ease = (a: V3, b: V3) => {
    const d = norm(sub(b, a)),
      m = mul(add(a, b), 0.5),
      k = onArm(m),
      arm = arms[m[0] > 0 ? 0 : 1],
      axis = m[1] > arm.b[1] ? norm(sub(arm.b, arm.a)) : arm.dir,
      along = Math.abs(dot(d, axis));
    // the sleeves have a little length to spare above the elbow and none at the wrist, where it would slide down over the hand. The trunk has cloth to spare around, more above the sash, and blouses over it
    const wrist = step(0.2, 0.02, -dot(sub(m, arm.end), arm.dir)),
      sleeve = 1 + (0.035 - 0.035 * wrist) * along + (0.045 - 0.025 * wrist) * (1 - along),
      trunk = 1 + 0.05 * (1 - Math.abs(d[1])) + 0.06 * step(1.32, 1.14, m[1]) * Math.abs(d[1]);
    return mix(trunk, sleeve, k);
  };
  for (const [key, opp] of edge) {
    const a = Math.floor(key / 1e6),
      b = key % 1e6;
    ci.push(a, b);
    cl.push(len(sub(p[a], p[b])) * ease(p[a], p[b]));
    ck.push(1);
    if (opp.length === 2) {
      ci.push(opp[0], opp[1]);
      cl.push(len(sub(p[opp[0]], p[opp[1]])) * ease(p[opp[0]], p[opp[1]]));
      ck.push(0.22);
    }
  }
  // sewn to the collar: the edge of the opening stays where the collar is
  const line = [...left.filter(q => q[1] > 1.3), ...right.filter(q => q[1] > 1.3)];
  const border = new Set<number>(),
    cuffs: [number, V3][] = [];
  for (const [key, opp] of edge) if (opp.length === 1) (border.add(Math.floor(key / 1e6)), border.add(key % 1e6));
  for (const i of border) {
    const q = p[i];
    const arm = arms.find(a => q[0] * a.s > 0.25);
    if (arm) {
      // gathered into the wrap round the wrist
      const d = sub(q, arm.end),
        h = dot(d, arm.dir),
        r = sub(d, mul(arm.dir, h)),
        at = add(arm.end, mul(r, 0.041 / len(r)));
      P.set(at, i * 3);
      Q.set(at, i * 3);
      cuffs.push([i, at]);
      fixed[i] = 1;
      continue;
    }
    if (q[1] < 1.3 || Math.abs(q[0]) > 0.13) continue;
    const c = line.reduce((b, l) => (len(sub(l, q)) < len(sub(b, q)) ? l : b));
    P.set(c, i * 3);
    Q.set(c, i * 3);
    fixed[i] = 1;
  }
  // a small unevenness, or a perfectly regular shape would not know which way to buckle
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < n * 3; i++) if (!fixed[Math.floor(i / 3)]) P[i] += rand() * 0.003;
  // the bones it follows are those of the body under it, while the arms are clear of the trunk
  const under = p.map(q => near.at(q, 6)),
    sashed = p.map(q => Math.abs(q[0]) < 0.24 && q[1] < 1.2);
  const GAP = 0.009,
    STEPS = 440,
    LOWER = 180,
    G = (9.8 / 60 / 60) * 0.5,
    touch = new Int32Array(n).fill(-1),
    sleeved = p.map(q => (Math.abs(q[0]) > 0.25 ? (q[0] > 0 ? 1 : 2) : 0));
  /** The sleeves' ends as the arms are now, and which way the forearms go */
  let ends = arms.map(a => ({ at: a.end, dir: a.dir }));
  for (let s = 0; s < STEPS; s++) {
    if (s <= LOWER && s % 2 === 0) {
      const a = OUT * (1 - step(0.05, 1, s / LOWER));
      now = posed(a);
      for (const [i, q] of cuffs) (P.set(turn(q, a - OUT), i * 3), Q.set(P.subarray(i * 3, i * 3 + 3), i * 3));
      near = new Near(now);
      ends = arms.map(({ s: side, end, dir }) => {
        const c = Math.cos(a - OUT),
          k = Math.sin(a - OUT) * side;
        return { at: turn(end, a - OUT), dir: [dir[0] * c - dir[1] * k, dir[0] * k + dir[1] * c, dir[2]] as V3 };
      });
    }
    const calm = s > STEPS * 0.75 ? 0.9 : 0.97;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k,
          v = (P[j] - Q[j]) * calm;
        Q[j] = P[j];
        P[j] += v - (k === 1 ? G : 0);
      }
    }
    for (let it = 0; it < 14; it++) {
      const back = it % 2;
      for (let c0 = 0; c0 < cl.length; c0++) {
        const c = back ? cl.length - 1 - c0 : c0,
          a = ci[c * 2],
          b = ci[c * 2 + 1],
          x = P[b * 3] - P[a * 3],
          y = P[b * 3 + 1] - P[a * 3 + 1],
          z = P[b * 3 + 2] - P[a * 3 + 2],
          l = Math.sqrt(x * x + y * y + z * z) || 1e-9,
          wa = fixed[a] ? 0 : 1,
          wb = fixed[b] ? 0 : 1;
        if (wa + wb === 0) continue;
        const g = ((l - cl[c]) / l / (wa + wb)) * ck[c];
        P[a * 3] += x * g * wa;
        P[a * 3 + 1] += y * g * wa;
        P[a * 3 + 2] += z * g * wa;
        P[b * 3] -= x * g * wb;
        P[b * 3 + 1] -= y * g * wb;
        P[b * 3 + 2] -= z * g * wb;
      }
      if (it % 7 !== 6) continue;
      // off the body, and inside the sash
      for (let i = 0; i < n; i++) {
        if (fixed[i]) continue;
        const q: V3 = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        if (it === 6 || touch[i] < 0) touch[i] = near.at(q);
        const b = touch[i];
        if (b >= 0) {
          const nb = now.n[b],
            d = dot(sub(q, now.p[b]), nb);
          if (d < GAP && d > -0.08)
            for (let k = 0; k < 3; k++) {
              P[i * 3 + k] += nb[k] * (GAP - d);
              Q[i * 3 + k] += (P[i * 3 + k] - Q[i * 3 + k]) * 0.35; // friction
            }
        }
        // held at the wrist, the sleeve cannot slide down over the hand: it stays above its end, and narrows towards it
        if (sleeved[i]) {
          const { at: end, dir } = ends[sleeved[i] - 1],
            d: V3 = [P[i * 3] - end[0], P[i * 3 + 1] - end[1], P[i * 3 + 2] - end[2]],
            h = dot(d, dir);
          if (h > -0.16) {
            const to = Math.min(h, -0.004),
              r = sub(d, mul(dir, h)),
              most = 0.047 + 0.14 * -to,
              l = len(r),
              q2 = add(end, add(mul(dir, to), mul(r, Math.min(1, most / Math.max(l, 1e-6)))));
            for (let k = 0; k < 3; k++) {
              Q[i * 3 + k] += q2[k] - P[i * 3 + k];
              P[i * 3 + k] = q2[k];
            }
          }
        }
        const y = P[i * 3 + 1];
        if (sashed[i] && y < SASH.to + 0.012) {
          const r = Math.hypot(P[i * 3] / SASH.x, P[i * 3 + 2] / SASH.z),
            most = 1 + 2.5 * Math.max(0, y - SASH.to + 0.012) * 10 * 0.1;
          if (r > most) ((P[i * 3] *= most / r), (P[i * 3 + 2] *= most / r));
          if (y < 1.0) ((P[i * 3 + 1] = Math.max(y, 0.965)), (Q[i * 3 + 1] = P[i * 3 + 1]));
        }
      }
    }
  }
  const at: V3[] = p.map((_, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
  // one light smoothing takes out the grid
  const link: number[][] = p.map(() => []);
  for (const key of edge.keys()) (link[Math.floor(key / 1e6)].push(key % 1e6), link[key % 1e6].push(Math.floor(key / 1e6)));
  const smooth = (v: V3[], k: number) =>
    v.map((q, i) =>
      fixed[i]
        ? q
        : add(
            mul(q, 1 - k),
            mul(
              link[i].reduce<V3>((s, j) => add(s, v[j]), [0, 0, 0]),
              k / link[i].length,
            ),
          ),
    );
  const done = smooth(smooth(at, 0.4), 0.25);

  // ---- the bones it follows: those of the body under it, evened out along the cloth
  let w = under.map(b => new Map(b < 0 ? [[B.chest, 1]] : body.w[b]));
  // no cloth hangs on the hands, the head or the legs
  const instead = new Map([
    [B.handL, B.foreL],
    [B.handR, B.foreR],
    [B.fingersR, B.foreR],
    [B.tipsR, B.foreR],
    [B.thumbR, B.foreR],
    [B.fingersL, B.foreL],
    [B.tipsL, B.foreL],
    [B.thumbL, B.foreL],
    [B.head, B.chest],
    [B.thighL, B.pelvis],
    [B.thighR, B.pelvis],
  ]);
  w = w.map((m, i) => {
    const o = new Map<number, number>(),
      trunk = Math.abs(p[i][0]) < 0.17;
    for (const [b, x] of m) {
      let to = instead.get(b) ?? b;
      if (trunk && (to === B.foreL || to === B.foreR)) to = B.chest;
      o.set(to, (o.get(to) ?? 0) + x);
    }
    return o;
  });
  for (let k = 0; k < 24; k++)
    w = w.map((m, i) => {
      const o = new Map<number, number>();
      for (const [b, x] of m) o.set(b, x * 0.5);
      for (const j of link[i]) for (const [b, x] of w[j]) o.set(b, (o.get(b) ?? 0) + (x * 0.5) / link[i].length);
      return o;
    });
  // how deep in a fold each point lies, for the shader: against the smoothed cloth
  const nrm = vertexNormals(done, t);
  let flat = done;
  for (let k = 0; k < 14; k++) flat = smooth(flat, 0.6);
  const jacket: Mesh = {
    p: done,
    n: nrm,
    // u: depth in the folds, m x 40; v: distance to the cuff along the arm (2 on the trunk)
    uv: done.map((q, i) => {
      const arm = arms.find(a => p[i][0] * a.s > 0.25);
      return [
        Math.max(-1, Math.min(1, dot(sub(q, flat[i]), nrm[i]) * 40)),
        arm ? Math.min(1.9, Math.max(0, -dot(sub(p[i], arm.end), arm.dir))) : 1.9,
      ];
    }),
    w,
    part,
    i: t,
  };

  // ---- the collars: two folded bands, the white one of the undergarment showing inside each
  const cloth = new Near({ p: done, n: nrm, w }, 0.03);
  const front = done.filter((q, i) => q[2] > 0.02 && Math.abs(p[i][0]) < 0.17);
  const band = (side: number, half: number, lift: number, inwards: number, id: number, until: number): Mesh => {
    const l = collarLine(side),
      m: Mesh = { p: [], n: [], uv: [], w: [], part: id, i: [] },
      C = 9;
    let run = 0;
    const rows: { c: V3; x: V3; o: V3; s: number }[] = [];
    l.forEach((c, k) => {
      const d = norm(sub(l[Math.min(k + 1, l.length - 1)], l[Math.max(k - 1, 0)]));
      if (k) run += len(sub(c, l[k - 1]));
      // outwards from the body there; across, away from the neck
      const b = near.at(c, 6),
        o = norm(b < 0 ? [c[0], 0.2, c[2]] : sub(mul(body.n[b], 1), mul(d, dot(body.n[b], d)))),
        x = mul(cross(d, o), side);
      if (c[1] > until) rows.push({ c, x, o, s: run });
    });
    rows.forEach(({ c, x, o, s }, k) => {
      for (let j = 0; j <= C; j++) {
        // a flat, folded band: rounded along both edges
        const a = (j / C) * 2 - 1,
          round = Math.sqrt(Math.max(0, 1 - a ** 6));
        let q = add(c, add(mul(x, a * half - inwards), mul(o, lift + 0.0045 * round)));
        // on the cloth, wherever that has settled, and never in the body
        const e = cloth.at(q, 4);
        if (c[2] > 0.03) {
          // down the front: as far out as the cloth is there
          let z = -1;
          for (const f of front) if ((f[0] - q[0]) ** 2 + (f[1] - q[1]) ** 2 < (H * 1.7) ** 2) z = Math.max(z, f[2]);
          if (z > 0) q = [q[0], q[1], z + lift + 0.0035 * round];
        }
        const f = near.at(q, 2);
        if (f >= 0) {
          const over = dot(sub(q, body.p[f]), body.n[f]);
          if (over < 0.004 && over > -0.03) q = add(q, mul(body.n[f], 0.004 - over));
        }
        m.p.push(q);
        m.uv.push([a, s]);
        const we = e >= 0 ? w[e] : f >= 0 ? body.w[f] : new Map([[B.chest, 1]]);
        m.w.push(new Map([...we].map(([b, y]) => [b === B.head ? B.chest : b, y])));
      }
      if (k)
        for (let j = 0; j < C; j++) {
          const a = (k - 1) * (C + 1) + j,
            b = a + C + 1;
          m.i.push(...(side > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
        }
    });
    // even across the wobble of the cloth
    for (let r = 0; r < 6; r++)
      m.p = m.p.map((q, i) => {
        const k = Math.floor(i / (C + 1));
        return k === 0 || k === rows.length - 1 ? q : add(mul(q, 0.5), mul(add(m.p[i - C - 1], m.p[i + C + 1]), 0.25));
      });
    m.n = vertexNormals(m.p, m.i);
    // facing out
    const out = m.n.reduce((s, v, i) => s + dot(v, rows[Math.floor(i / (C + 1))].o), 0);
    if (out < 0) {
      m.n = m.n.map(v => mul(v, -1));
      for (let i = 0; i < m.i.length; i += 3) [m.i[i + 1], m.i[i + 2]] = [m.i[i + 2], m.i[i + 1]];
    }
    return m;
  };
  // the left sleeve, from its end up: how far from the arm's middle the cloth reaches, cm
  const { at: end, dir } = ends[0],
    wide = [0, 1, 2, 3, 4, 5].map(k =>
      Math.max(
        0,
        ...done
          .filter((_, i) => sleeved[i] === 1)
          .map(q => sub(q, end))
          .filter(d => Math.floor((-dot(d, dir) + 0.02) / 0.04) === k)
          .map(d => len(sub(d, mul(dir, dot(d, dir)))) * 100),
      ).toFixed(1),
    );
  console.log(`sleeve, every 4 cm up from its end: ${wide.join(' ')} cm`);
  console.log(`jacket: ${n} points, ${t.length / 3} triangles`);
  return [
    jacket,
    band(-1, 0.0235, 0.001, 0, part + 1, 1.262),
    band(1, 0.0235, 0.006, 0, part + 1, 1.03),
    band(-1, 0.02, -0.004, 0.011, part + 2, 1.3),
    band(1, 0.02, -0.001, 0.011, part + 2, 1.3),
  ];
}
