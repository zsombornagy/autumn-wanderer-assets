// How people walk and run: average strides of real walkers and runners at five speeds, on our skeleton (gait-data.ts, made by tools/gait.ts),
// blended by speed, plus how a dozen real strides in a row differed from the average, so that no two steps are alike
import { lerp, sstep } from '../math.js';
import { CLIPS, WANDERING } from './gait-data.js';

/** Samples in a stride, from the left foot's landing to its next. Channels: the point between the hips (3, m), the turns of pelvis and trunk (3
 *  each, axis times angle), then the left side: the sole (3: sideways, up, ahead of the hips), the foot's yaw, pitch and roll, where the knee
 *  points, the turns of the upper arm and forearm (3 each), and whether the foot stands. The right side is its mirror image half a stride later */
export const PHASES = 48,
  CHANNELS = 23;
/** The strides in a row: how many, samples in each, channels: hips, pelvis and trunk as above, left arm, right arm */
export const WANDER = 12,
  WANDER_PHASES = 8,
  WANDER_CHANNELS = 21;

const unpack = (s: string) => {
  const b = atob(s),
    a = new Float32Array(b.length / 2);
  for (let i = 0; i < a.length; i++) a[i] = (((b.charCodeAt(2 * i) | (b.charCodeAt(2 * i + 1) << 8)) << 16) >> 16) / 8192;
  return a;
};
const clips = CLIPS.map(c => ({ ...c, rows: unpack(c.data) })),
  WALKS = clips.filter(c => !c.run),
  RUNS = clips.filter(c => c.run),
  wander = WANDERING.map(unpack);

/** Which strides a speed is made of: two neighbours and how far from one to the other. Slower or faster than any that was recorded, the
 *  strides get shorter or longer; the rest of the change is in how quickly the steps come. A fast runner reaches further much more than they
 *  step quicker: about 190 steps a minute at a sprint across country, not 230, which looks like a child's patter */
function between(set: typeof clips, v: number) {
  const last = set.length - 1,
    s = Math.min(Math.max(v, set[0].speed), set[last].speed);
  let i = 0;
  while (i < last - 1 && s > set[i + 1].speed) i++;
  const [a, b] = [set[i], set[i + 1]];
  return { a, b, t: (s - a.speed) / (b.speed - a.speed), stretch: (Math.max(v, 0.1) / s) ** (set === RUNS && v > s ? 0.75 : 0.35) };
}
/** Length of a stride, two steps, at v m/s. run: 0 walking, 1 running */
export function stride(v: number, run: number) {
  const of = (set: typeof clips) => {
    const { a, b, t, stretch } = between(set, v);
    return lerp(a.length, b.length, t) * stretch;
  };
  return lerp(run < 1 ? of(WALKS) : 0, run > 0 ? of(RUNS) : 0, run);
}

/** A smooth curve through n samples that repeat, k channels each, at x samples from the first; adds w times it to out */
function curve(rows: Float32Array, k: number, x: number, from: number, count: number, w: number, out: Float32Array, o: number) {
  const n = rows.length / k,
    i = Math.floor(x),
    t = x - i,
    at = (j: number) => ((((i + j) % n) + n) % n) * k + from,
    [a, b, c, d] = [at(-1), at(0), at(1), at(2)],
    t2 = t * t,
    t3 = t2 * t,
    [wa, wb, wc, wd] = [(2 * t2 - t3 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (4 * t2 - 3 * t3 + t) / 2, (t3 - t2) / 2];
  for (let j = 0; j < count; j++) out[o + j] += w * (wa * rows[a + j] + wb * rows[b + j] + wc * rows[c + j] + wd * rows[d + j]);
}

/** Everything at one moment: channels 0 to 8 for hips, pelvis and trunk, then 14 for the left side and 14 for the right */
export const LEFT = 9,
  SIDE = CHANNELS - LEFT,
  RIGHT = LEFT + SIDE,
  MOMENT = RIGHT + SIDE;
/** Channels that change sign in the mirror: sideways, and turns about the up and forward axes */
const FLIP = [1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0].map(f => (f ? -1 : 1));

/** The moment `phase` (0 to 1) of stride number `count` at v m/s; written to out. loose: how much the strides differ from each other */
export function gait(out: Float32Array, v: number, run: number, phase: number, count: number, loose: number) {
  out.fill(0);
  const x = phase * PHASES;
  let duty = 0;
  for (const [set, w] of [
    [WALKS, 1 - run],
    [RUNS, run],
  ] as const) {
    if (w < 0.001) continue;
    const { a, b, t, stretch } = between(set, v);
    for (const [c, k] of [
      [a, w * (1 - t)],
      [b, w * t],
    ] as const) {
      // however long the stride, a foot stands over the same stretch of ground: the leg is no longer. The rest is flight
      duty += (k * c.duty) / Math.max(stretch, 1);
      if (k < 0.001) continue;
      const before = [out[LEFT + 2], out[RIGHT + 2]];
      curve(c.rows, CHANNELS, x, 0, CHANNELS, k, out, 0);
      curve(c.rows, CHANNELS, x + PHASES / 2, LEFT, SIDE, k, out, RIGHT);
      // longer strides reach further both ways
      out[LEFT + 2] = before[0] + (out[LEFT + 2] - before[0]) * stretch;
      out[RIGHT + 2] = before[1] + (out[RIGHT + 2] - before[1]) * stretch;
    }
    const y = ((count % WANDER) + phase) * WANDER_PHASES,
      free = wander[set === RUNS ? 1 : 0],
      k = w * loose;
    if (k > 0.001) {
      curve(free, WANDER_CHANNELS, y, 0, 9, k, out, 0);
      curve(free, WANDER_CHANNELS, y, 9, 6, k, out, LEFT + 7);
    }
  }
  // between two gaits, a foot stands for a time between the two
  out[LEFT + SIDE - 1] = +(phase < duty);
  out[RIGHT + SIDE - 1] = +((phase + 0.5) % 1 < duty);
  for (let j = 0; j < SIDE; j++) out[RIGHT + j] *= FLIP[j];
  if (loose > 0.001)
    for (const [f, w] of [
      [0, 1 - run],
      [1, run],
    ])
      if (w > 0.001) curve(wander[f], WANDER_CHANNELS, ((count % WANDER) + phase) * WANDER_PHASES, 15, 6, w * loose, out, RIGHT + 7);
}
/** Walking turns into running over these speeds, m/s */
export const running = (v: number) => sstep(2.4, 3.6, v);
