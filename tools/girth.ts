// How far the wanderer's clothes reach round the trunk, along the tilted loop on which the rolled cloak lies (src/game/bundle.ts): over the right shoulder,
// down the back to the left hip, up across the chest. Prints one radius for each step of the angle. Use: node tools/girth.ts [person]
import { readFileSync } from 'node:fs';
import { CENTRE, STEPS, UP_LOOP } from '../src/game/bundle.js';
const file = readFileSync(`assets/people/${process.argv[2] ?? 'wanderer'}.bin`),
  d = new DataView(file.buffer, file.byteOffset, file.length),
  head = d.getUint32(0, true),
  { lo, size, parts } = JSON.parse(file.subarray(4, 4 + head).toString()),
  out = new Array<number>(STEPS).fill(0),
  ARM = 10,
  side = [UP_LOOP[1], -UP_LOOP[0]]; // out of the loop's plane, in x and y
let at = 4 + head;
for (const p of parts) {
  for (let i = 0; i < p.vertices; i++, at += 24) {
    if (p.part < 12 || p.part > 14) continue;
    let arm = 0;
    for (let b = 0; b < 4; b++) if (d.getUint8(at + 14 + b) >= ARM) arm += d.getUint8(at + 18 + b);
    if (arm > 110) continue;
    const q = [0, 1, 2].map(a => lo[a] + (d.getUint16(at + a * 2, true) / 65535) * size[a] - CENTRE[a]);
    if (Math.abs(q[0] * side[0] + q[1] * side[1]) > 0.03) continue;
    const u = q[0] * UP_LOOP[0] + q[1] * UP_LOOP[1],
      k = (Math.atan2(q[2], u) / (2 * Math.PI)) * STEPS,
      r = Math.hypot(u, q[2]);
    for (const e of [Math.floor(k), Math.ceil(k)]) out[(e + STEPS) % STEPS] = Math.max(out[(e + STEPS) % STEPS], r);
  }
  at += p.indices * 4;
}
console.log(out.map(r => +r.toFixed(3)).join(', '));
