// The woodwork of the shrine: the offering box and the steps before the hall, and the small wayside shrine
import { RNG, add, mul, quat, type Quat, type Vec2, type Vec3 } from '../math.js';
import { shide } from './buildings.js';
import { MAT, METAL, MOSSY, Mesh, TRIPLANAR } from './mesh.js';

const X: Vec3 = [1, 0, 0],
  WOOD = MAT.WOOD,
  grey: Vec3 = [0.4, 0.31, 0.22],
  dark: Vec3 = [0.17, 0.11, 0.07],
  bronze = { color: [0.42, 0.31, 0.13] as Vec3, mat: WOOD | METAL };

/** A board or beam: centre, half size, turned by q */
const beam = (m: Mesh, c: Vec3, h: Vec3, color: Vec3 = grey, q?: Quat, bevel = 0.006) => m.box(c, h, q, { color, mat: WOOD, bevel });
/** A round-headed nail or a boss, its head towards the front */
const boss = (m: Mesh, c: Vec3, r: number) =>
  m.lathe(
    c,
    [
      [r, 0],
      [r * 0.92, r * 0.3],
      [r * 0.55, r * 0.6],
      [0, r * 0.72],
    ],
    10,
    { ...bronze, q: quat(Math.PI / 2, X) },
  );

/** An offering box: boards between corner posts bound with bronze, and a grating of bars that slope inwards, for the coins. c: middle of its foot */
export function offeringBox(m: Mesh, c: Vec3, hw = 0.62, h = 0.62, hd = 0.3) {
  const at = (x: number, y: number, z: number): Vec3 => [c[0] + x, c[1] + y, c[2] + z];
  for (const x of [-1, 1]) {
    beam(m, at(x * (hw - 0.12), 0.03, 0), [0.05, 0.03, hd + 0.05], dark); // the feet it stands on
    for (const z of [-1, 1]) {
      beam(m, at(x * hw, 0.06 + (h - 0.06) / 2, z * hd), [0.036, (h - 0.06) / 2, 0.036], grey);
      for (const y of [0.13, h - 0.07]) m.box(at(x * hw, y, z * hd), [0.0385, 0.028, 0.0385], undefined, { ...bronze, bevel: 0.004 });
    }
  }
  const low = 0.09,
    top = h - 0.045,
    boards = 3,
    each = (top - low) / boards;
  for (let k = 0; k < boards; k++) {
    const y = low + each * (k + 0.5),
      tone = mul(grey, [0.94, 1.06, 0.88][k]);
    for (const s of [-1, 1]) {
      beam(m, at(0, y, s * (hd - 0.004)), [hw - 0.034, each / 2 - 0.0025, 0.014], tone);
      beam(m, at(s * (hw - 0.004), y, 0), [0.014, each / 2 - 0.0025, hd - 0.034], tone);
    }
  }
  for (const y of [0.085, h - 0.02])
    for (const s of [-1, 1]) {
      beam(m, at(0, y, s * (hd + 0.006)), [hw + 0.05, 0.024, 0.032], mul(grey, 0.85));
      beam(m, at(s * (hw + 0.006), y, 0), [0.032, 0.0235, hd - 0.02], mul(grey, 0.85));
    }
  m.box(at(0, h - 0.24, 0), [hw - 0.03, 0.004, hd - 0.03], undefined, {
    color: [0.012, 0.01, 0.008],
    mat: MAT.PLASTER | METAL | TRIPLANAR,
  }); // darkness inside
  const bars = 9;
  for (let k = 0; k < bars; k++) {
    const z = -hd + 0.05 + ((2 * hd - 0.1) * k) / (bars - 1);
    beam(m, at(0, h - 0.022 - 0.05 * (1 - Math.abs(z) / hd), z), [hw - 0.036, 0.009, 0.009], mul(grey, 0.9), quat(Math.PI / 4, X), 0.003);
  }
  // on the front two crests and the nails of the boards
  for (const s of [-1, 1]) {
    m.lathe(
      at(s * 0.3, h * 0.52, hd + 0.01),
      [
        [0.085, 0],
        [0.085, 0.008],
        [0.07, 0.012],
        [0.066, 0.006],
        [0, 0.006],
      ],
      28,
      { ...bronze, q: quat(Math.PI / 2, X) },
    );
    // a flower: eight petals round a heart
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      boss(m, at(s * 0.3 + Math.cos(a) * 0.043, h * 0.52 + Math.sin(a) * 0.043, hd + 0.015), 0.0165);
    }
    boss(m, at(s * 0.3, h * 0.52, hd + 0.015), 0.021);
    for (let k = 0; k < boards; k++) boss(m, at(s * (hw - 0.07), low + each * (k + 0.5), hd + 0.01), 0.011);
  }
}

/** A post with an onion-shaped bronze cap, as on bridges and shrine stairs, from y0 up to about y1 */
export function cappedPost(m: Mesh, x: number, z: number, y0: number, y1: number, r: number, color: Vec3) {
  m.lathe(
    [x, y0, z],
    [
      [r, 0],
      [r, y1 - y0],
    ],
    18,
    { color, mat: WOOD, uv: [0.8, 0.5] },
  );
  const cap = (
    [
      [1.12, 0],
      [1.12, 0.35],
      [1.22, 0.42],
      [1.12, 0.5],
      [1.12, 1.0],
      [1.25, 1.1],
      [0.8, 1.35],
      [0.72, 1.5],
      [1.1, 1.85],
      [1.12, 2.25],
      [0.8, 2.7],
      [0.25, 3.05],
      [0, 3.4],
    ] as Vec2[]
  ).map(([a, b]): Vec2 => [a * r, b * r]);
  m.lathe([x, y1 - 0.5 * r, z], cap, 18, bronze);
}

/** Wooden steps up to a veranda whose floor is at y1 and ends at z0, from the ground at y0: treads let into the cheeks, a rail on capped posts */
export function shrineSteps(m: Mesh, y0: number, y1: number, z0: number, hw: number, treads: number, deep: number) {
  const rise = (y1 - y0) / (treads + 1),
    far = z0 + treads * deep;
  for (let k = 0; k < treads; k++) {
    const y = y0 + rise * (k + 1),
      z = far - deep * (k + 0.5);
    beam(m, [0, y - 0.028, z], [hw, 0.028, deep / 2 + 0.018], mul(grey, k % 2 ? 0.95 : 1.05), undefined, 0.01);
    beam(m, [0, y - 0.056 - (rise - 0.056) / 2, z - deep / 2 + 0.03], [hw - 0.02, (rise - 0.056) / 2, 0.012], mul(grey, 0.6));
  }
  const slope = Math.atan2(y1 - y0, far - z0 + deep * 0.4),
    run = Math.hypot(y1 - y0, far - z0 + deep * 0.4) / 2;
  for (const s of [-1, 1]) {
    beam(
      m,
      [s * (hw + 0.03), (y0 + y1) / 2 - 0.05, (z0 + far + deep * 0.4) / 2 - 0.03],
      [0.034, 0.12, run],
      mul(grey, 0.8),
      quat(slope, X),
      0.01,
    );
    const x = s * (hw + 0.03);
    cappedPost(m, x, far + 0.02, y0, y0 + 0.98, 0.052, mul(grey, 0.9));
    cappedPost(m, x, z0 - 0.06, y1, y1 + 0.72, 0.048, mul(grey, 0.9));
    const from: Vec3 = [x, y0 + 0.82, far + 0.02],
      to: Vec3 = [x, y1 + 0.58, z0 - 0.06];
    m.tube([from, to], [0.03, 0.03], 12, { color: mul(grey, 0.95), mat: WOOD });
    m.tube([add(from, [0, -0.3, 0]), add(to, [0, -0.28, 0])], [0.018, 0.018], 10, { color: mul(grey, 0.85), mat: WOOD });
  }
}

/** The small shrine by the wayside, on its stone: posts and tie beams, a double door, a veranda with a rail, and a roof of bark whose front
 *  sweeps further out than its back */
export function waysideShrine(m: Mesh, y: number) {
  const W = 0.29,
    D = 0.23,
    H = 0.5,
    wood = grey,
    r = new RNG(5);
  // sill, veranda round three sides on short posts
  for (const s of [-1, 1]) {
    beam(m, [0, y + 0.03, s * D], [W + 0.06, 0.028, 0.026], dark);
    beam(m, [s * W, y + 0.032, 0], [0.026, 0.028, D + 0.06], dark);
  }
  for (let k = 0; k < 5; k++)
    beam(m, [0, y + 0.085, -0.06 + k * 0.106], [W + 0.13, 0.011, 0.051], mul(wood, 0.85 + 0.07 * (k % 3)), undefined, 0.003);
  for (const x of [-1, 1])
    for (const z of [0.4]) {
      beam(m, [x * (W + 0.1), y + 0.036, z - 0.03], [0.018, 0.036, 0.018], dark);
      cappedPost(m, x * (W + 0.11), z - 0.02, y + 0.095, y + 0.2, 0.013, wood);
      for (const h of [0.135, 0.18]) {
        beam(m, [x * (W + 0.11), y + h, 0.18], [0.006, 0.007, 0.2], wood, undefined, 0.002);
        beam(m, [x * (W + 0.03), y + h, z - 0.02], [0.08, 0.007, 0.006], wood, undefined, 0.002);
      }
    }
  // body: round posts, boards between them, beams with their ends showing
  for (const x of [-W, W])
    for (const z of [-D, D])
      m.lathe(
        [x, y + 0.09, z],
        [
          [0.027, 0],
          [0.026, H],
        ],
        14,
        { color: wood, mat: WOOD, uv: [0.8, 0.5] },
      );
  for (let k = 0; k < 4; k++) {
    const h = y + 0.15 + k * 0.115;
    beam(m, [0, h, -D], [W, 0.056, 0.01], mul(wood, 0.8 + 0.08 * (k % 2)));
    for (const s of [-1, 1]) beam(m, [s * W, h, 0], [0.01, 0.056, D], mul(wood, 0.88 - 0.08 * (k % 2)));
  }
  for (const h of [0.13, H + 0.02])
    for (const s of [-1, 1]) {
      beam(m, [0, y + h, s * D], [W + 0.07, 0.022, 0.032], mul(wood, 0.95));
      beam(m, [s * W, y + h + 0.002, 0], [0.032, 0.021, D + 0.07], mul(wood, 0.95));
    }
  // the doors: a frame, two leaves of a panel in a frame with a cross rail, hinges and a lock
  beam(m, [0, y + 0.325, D - 0.006], [W - 0.02, 0.18, 0.006], [0.03, 0.022, 0.016]);
  for (const s of [-1, 1]) {
    const x = s * 0.126;
    beam(m, [x, y + 0.325, D + 0.004], [0.105, 0.165, 0.006], mul(wood, 0.72));
    for (const e of [-1, 1]) {
      beam(m, [x + e * 0.108, y + 0.325, D + 0.012], [0.014, 0.17, 0.011], wood, undefined, 0.003);
      beam(m, [x, y + 0.325 + e * 0.157, D + 0.011], [0.096, 0.013, 0.01], wood, undefined, 0.003);
      m.box([x + s * 0.075, y + 0.325 + e * 0.105, D + 0.0235], [0.045, 0.007, 0.002], undefined, { ...bronze, bevel: 0.001 });
    }
    beam(m, [x, y + 0.34, D + 0.011], [0.096, 0.01, 0.009], wood, undefined, 0.003);
    boss(m, [s * 0.03, y + 0.3, D + 0.024], 0.01);
  }
  m.box([0, y + 0.3, D + 0.03], [0.05, 0.006, 0.005], undefined, { ...bronze, bevel: 0.002 });
  // roof: courses of bark following a sweep, the front one longer; a dark eave under each, boards along the gables
  const top = y + H + 0.36,
    hx = W + 0.17,
    sweep = (t: number, front: boolean): Vec2 => (front ? [t * 0.56, -0.34 * t + 0.085 * t * t] : [-t * 0.4, -0.33 * t + 0.05 * t * t]);
  for (const front of [true, false]) {
    const n = front ? 9 : 7,
      s = front ? 1 : -1;
    for (let k = 0; k < n; k++) {
      const a = sweep(k / n, front),
        b = sweep((k + 1.35) / n, front),
        tilt = Math.atan2(a[1] - b[1], Math.abs(b[0] - a[0])) * s,
        len = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      // each course in pieces of bark of their own, some lifted, moss on a few, more of it low down
      let x = -hx;
      while (x < hx - 0.01) {
        const w = Math.min(r.r(0.09, 0.19), hx - x),
          end = hx - x - w < 0.05 ? hx - x : w,
          lift = r.r(0, 0.007);
        m.box(
          [x + end / 2, top + (a[1] + b[1]) / 2 + 0.01 + lift, (a[0] + b[0]) / 2],
          [end / 2 - 0.001, 0.012, len + r.r(-0.006, 0.004)],
          quat(tilt, X),
          {
            color: mul([0.2, 0.155, 0.115], r.r(0.7, 1.15)),
            mat: r.f() < 0.12 + (0.4 * k) / n ? MAT.THATCH | MOSSY : MAT.THATCH,
            bevel: 0.005,
            uvScale: 1.6,
          },
        );
        x += end;
      }
      for (const e of [-1, 1])
        beam(
          m,
          [e * (hx - 0.012), top + (a[1] + b[1]) / 2 - 0.022, (a[0] + b[0]) / 2],
          [0.013, 0.03, len],
          mul(wood, 0.8),
          quat(tilt, X),
          0.003,
        );
    }
    const e = sweep(1, front);
    beam(m, [0, top + e[1] - 0.025, e[0] - s * 0.03], [hx - 0.02, 0.012, 0.012], mul(wood, 0.8));
    for (let k = 0; k < 9; k++) {
      const a = sweep(0.35, front),
        tilt = Math.atan2(a[1] - e[1], Math.abs(e[0] - a[0])) * s;
      beam(
        m,
        [-hx + 0.05 + (k * (2 * hx - 0.1)) / 8, top + (a[1] + e[1]) / 2 - 0.032, (a[0] + e[0]) / 2],
        [0.008, 0.009, Math.hypot(e[0] - a[0], e[1] - a[1]) / 2],
        wood,
        quat(tilt, X),
        0.002,
      );
    }
  }
  // gable walls, a strut in each
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++)
      beam(m, [s * W, y + H + 0.065 + k * 0.062, 0], [0.009, 0.031, D * (1 - k * 0.24)], mul(wood, 0.75 + 0.06 * (k % 2)));
    beam(m, [s * (W + 0.014), y + H + 0.17, 0], [0.012, 0.13, 0.018], wood);
  }
  // the ridge with its billets, and the crossed boards at both ends
  beam(m, [0, top + 0.036, 0], [hx + 0.03, 0.022, 0.03], dark);
  for (const x of [-0.2, 0, 0.2])
    m.tube(
      [
        [x, top + 0.076, -0.085],
        [x, top + 0.076, 0.085],
      ],
      [0.017, 0.017],
      12,
      { color: mul(wood, 0.9), mat: WOOD },
    );
  for (const x of [-1, 1])
    for (const s of [-1, 1])
      beam(m, [x * (hx - 0.03) + s * 0.006, top + 0.1, s * 0.045], [0.0055, 0.115, 0.013], mul(wood, 0.95), quat(s * 0.62, X), 0.002);
  // before the door: flasks, a dish with fruit; a straw rope with paper across
  for (const s of [-1, 1])
    m.lathe(
      [s * 0.17, y + 0.096, 0.31],
      [
        [0.022, 0],
        [0.03, 0.014],
        [0.031, 0.032],
        [0.012, 0.052],
        [0.01, 0.066],
        [0.015, 0.074],
        [0, 0.07],
      ],
      16,
      { color: [0.85, 0.83, 0.78], mat: MAT.PLASTER | METAL | TRIPLANAR },
    );
  m.lathe(
    [0, y + 0.096, 0.32],
    [
      [0.025, 0],
      [0.03, 0.008],
      [0.062, 0.018],
      [0.058, 0.02],
      [0, 0.012],
    ],
    20,
    { color: [0.3, 0.05, 0.035], mat: WOOD | METAL },
  );
  for (const [x, z] of [
    [-0.022, 0.31],
    [0.024, 0.315],
    [0.002, 0.342],
  ])
    m.lathe(
      [x, y + 0.108, z],
      [
        [0.008, 0],
        [0.021, 0.01],
        [0.022, 0.022],
        [0.012, 0.034],
        [0, 0.034],
      ],
      14,
      { color: [0.8, 0.27, 0.05], mat: MAT.CLOTH },
    );
  const rope: Vec3[] = [],
    thick: number[] = [];
  for (let k = 0; k <= 16; k++) {
    const x = k / 8 - 1;
    rope.push([x * (W + 0.05), y + H - 0.02 - 0.05 * (1 - x * x), D + 0.05]);
    thick.push(0.009 + 0.009 * (1 - x * x));
  }
  m.tube(rope, thick, 10, { color: [1, 0.95, 0.8], mat: MAT.STRAW, uv: [0.2, 2] });
  for (const x of [-0.17, 0, 0.17]) shide(m, [x, y + H - 0.05, D + 0.055], 0.16);
}
