// What a stride looks like, in numbers, by speed: how far the trunk leans, how much the hips sway, turn and tilt, where the hands go as seen from
// the shoulders, how far the elbows are bent, and the sharpest change of speed of each arm joint. Run like tools/capesim.ts
import { Character } from '../src/game/character.js';
import { Environment } from '../src/game/environment.js';
import { B, REST } from '../src/game/body.js';
import { dot, len, norm, sub, transform, type Vec3 } from '../src/math.js';

const DEG = 180 / Math.PI,
  DT = 1 / 120;
for (const speed of [2.1, 4, 5.6, 6.8]) {
  const c = new Character({ ground: () => 0, collide: () => {} } as never),
    env = new Environment();
  env.autoWeather = false;
  c.teleport(0, 0, 0);
  const seen: Record<string, number[]> = {},
    put = (k: string, v: number) => (seen[k] ??= []).push(v),
    last: Record<string, Vec3[]> = {};
  for (let f = 0; f < 960; f++) {
    c.update(DT, [0, speed], env, null);
    const at = (b: number, p: Vec3 = REST[b]): Vec3 => sub(transform(c.skin, b * 16, p), [c.pos[0], c.pos[1], c.pos[2]]);
    if (f < 480) continue;
    const hips = at(B.pelvis),
      neck = at(B.head),
      side = sub(at(B.thighL), at(B.thighR));
    put('lean °', Math.atan2(neck[2] - hips[2], neck[1] - hips[1]) * DEG);
    put('hips sway cm', hips[0] * 100);
    put('hips turn °', Math.atan2(-side[2], side[0]) * DEG);
    put('hips tilt °', Math.asin(side[1] / len(side)) * DEG);
    for (const [n, s, e, h] of [
      ['L', B.uarmL, B.foreL, B.handL],
      ['R', B.uarmR, B.foreR, B.handR],
    ] as const) {
      const S = at(s),
        E = at(e),
        H = at(h);
      put(`hand${n} ahead cm`, (H[2] - S[2]) * 100);
      put(`hand${n} below cm`, (S[1] - H[1]) * 100);
      put(`elbow${n} °`, Math.acos(dot(norm(sub(S, E)), norm(sub(H, E)))) * DEG);
      for (const [k, p] of Object.entries({ [`elbow${n}`]: E, [`hand${n}`]: H })) {
        const l = (last[k] ??= []);
        l.push(p);
        if (l.length > 3) l.shift();
        if (l.length === 3) put(`${k} jerk m/s²`, len(l[0].map((x, i) => (x - 2 * l[1][i] + l[2][i]) / DT / DT) as Vec3));
      }
    }
  }
  console.log(`${speed} m/s`);
  for (const [k, v] of Object.entries(seen))
    console.log(
      `  ${k.padEnd(18)} ${Math.min(...v)
        .toFixed(1)
        .padStart(7)} … ${Math.max(...v)
        .toFixed(1)
        .padStart(7)}   mean ${(v.reduce((a, b) => a + b) / v.length).toFixed(1).padStart(6)}`,
    );
}
