// How deep the left arm, sleeve and all, goes into the rolled cloak under it as the wanderer moves, by speed: the deepest point, how much of the
// sleeve is inside at worst, and where on the arm. Bundle it first, as armsim.ts:
//   npx esbuild tools/rollsim.ts --bundle --platform=node --format=esm --outfile=.cache/rollsim.mjs --log-level=warning && node .cache/rollsim.mjs
import { readFileSync } from 'node:fs';
import { buildBody } from '../src/game/body.js';
import { Character } from '../src/game/character.js';
import { Environment } from '../src/game/environment.js';
import { Collision } from '../src/world/collision.js';
import { dress } from '../src/render/person.js';
import { inRoll } from './trunk.js';

const file = readFileSync('assets/people/wanderer.bin'),
  who = dress(buildBody(), file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
for (const speed of process.argv[2] ? process.argv.slice(2).map(Number) : [0, 1, 1.4, 1.86, 2.1, 3, 4.2, 5, 6]) {
  const c = new Character(new Collision(() => 0), 60),
    env = new Environment();
  let worst = { depth: -1, share: 0, at: [0, 0, 0] },
    phase = 0,
    time = 0,
    n = 0;
  c.teleport(0, 0, 0);
  for (let f = 0; f < 270; f++) {
    c.update(1 / 60, [0, speed], env, null);
    if (f < 180 || f % 4) continue;
    const r = inRoll(who, c);
    n++;
    if (r.depth > 0.004) time++;
    if (r.depth > worst.depth) [worst, phase] = [r, c.phase];
  }
  console.log(
    `${speed} m/s: ${(worst.depth * 100).toFixed(1)} cm at ${phase.toFixed(2)}, ${(worst.share * 100).toFixed(1)}% of the arm, at ${worst.at.map(x => x.toFixed(2))} of the rest pose; inside ${Math.round((time / n) * 100)}% of the time`,
  );
}
