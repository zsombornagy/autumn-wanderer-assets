// Walks and runs the wanderer without drawing: how far a standing foot slides, how evenly every joint moves (the largest jump in speed from
// one frame to the next), how high the hips ride, and the pace of the steps. Run like tools/capesim.ts
import { Character } from '../src/game/character.js';
import { Environment } from '../src/game/environment.js';
import { B, REST } from '../src/game/body.js';
import { len, sub, transform, type Vec3 } from '../src/math.js';

const env = new Environment(),
  DT = 1 / 60,
  bones = { hips: B.pelvis, head: B.head, handR: B.handR, elbowR: B.foreR, kneeL: B.shinL, footL: B.footL, footR: B.footR };
function go(name: string, slope: number, speed: (t: number) => number, secs = 8, from = 2) {
  const c = new Character({ ground: (_x: number, z: number) => z * slope, collide: () => {} } as never);
  c.teleport(0, 0, 0);
  const at = (b: number): Vec3 => transform(c.skin, b * 16, REST[b]),
    last: Record<string, Vec3[]> = {},
    jump: Record<string, [number, number]> = {},
    stand: (Vec3 | null)[] = [null, null];
  let slide = 0,
    lo = 9,
    hi = 0,
    steps = 0,
    was = false;
  for (let f = 0; f < secs * 60; f++) {
    c.update(DT, [0, speed(f * DT)], env, null);
    const on = f * DT >= from;
    for (const [k, b] of Object.entries(bones)) {
      const p = at(b),
        h = (last[k] ??= []);
      h.push(p);
      if (h.length > 3) h.shift();
      if (h.length === 3 && on) {
        const a = len(sub(sub(h[2], h[1]), sub(h[1], h[0]))) / DT;
        if (a > (jump[k]?.[0] ?? 0)) jump[k] = [a, f * DT];
      }
    }
    for (const [i, b] of [B.footL, B.footR].entries()) {
      // the point it stands on: the ball or the heel, whichever is lower
      const pts = [0.115, -0.045].map(z => transform(c.skin, b * 16, [REST[b][0], 0.013, z])),
        p = pts[0][1] - pts[0][2] * slope < pts[1][1] - pts[1][2] * slope ? 0 : 1;
      if (c.planted[i] && on) {
        const s = stand[i];
        if (s && s[0] === p) slide = Math.max(slide, Math.abs(pts[p][2] - s[2]) / DT);
        stand[i] = [p, 0, pts[p][2]];
      } else stand[i] = null;
    }
    if (on) {
      const h = at(B.pelvis)[1] - c.pos[1];
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (c.planted[0] && !was) steps++;
    }
    was = c.planted[0];
  }
  console.log(
    `${name.padEnd(22)} ${c.speed.toFixed(1)} m/s  ${((steps * 120) / (secs - from)).toFixed(0)} steps/min  slides ${(slide * 100).toFixed(0)} cm/s  hips ${lo.toFixed(3)} to ${hi.toFixed(3)}  jumps m/s: ${Object.entries(
      jump,
    )
      .map(([k, [a, t]]) => `${k} ${a.toFixed(2)} (${t.toFixed(2)} s)`)
      .join(', ')}`,
  );
}
for (const v of [0.6, 1, 1.4, 2.1, 3, 4.6, 6.8]) go(`level`, 0, () => v);
go('uphill', 0.2, () => 2.1);
go('downhill', -0.2, () => 2.1);
go('steep up', 0.6, () => 2.1);
go('start walking', 0, t => (t > 1 ? 2.1 : 0), 3, 0.5);
go('stop walking', 0, t => (t < 3 ? 2.1 : 0), 5, 2.5);
go('start running', 0, t => (t > 1 ? 6.8 : 0), 4, 0.5);
go('stop running', 0, t => (t < 3 ? 6.8 : 0), 6, 2.5);
