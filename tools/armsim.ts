// How deep the hands and forearms go into the trunk (jacket, sash and all) as the wanderer moves, by speed: the deepest point of a stride,
// and where in the stride. Bundle it first, as capesim.ts:
//   npx esbuild tools/armsim.ts --bundle --platform=node --format=esm --outfile=.cache/armsim.mjs --log-level=warning && node .cache/armsim.mjs
import { readFileSync } from 'node:fs';
import { buildBody } from '../src/game/body.js';
import { Character } from '../src/game/character.js';
import { Environment } from '../src/game/environment.js';
import { Collision } from '../src/world/collision.js';
import { dress } from '../src/render/person.js';
import { through } from './trunk.js';

const file = readFileSync('assets/people/wanderer.bin'),
  who = dress(buildBody(), file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
for (const speed of [0, 1.4, 2.1, 3, 4.2, 5, 6, 6.8]) {
  const c = new Character(new Collision(() => 0), 60),
    env = new Environment(),
    worst: Record<string, [depth: number, at: number, share: number]> = {};
  c.teleport(0, 0, 0);
  for (let f = 0; f < 300; f++) {
    c.update(1 / 60, [0, speed], env, null);
    if (f < 180 || f % 2) continue;
    for (const [k, d] of Object.entries(through(who, c))) {
      const w = (worst[k] ??= [-1, 0, 0]);
      if (d > w[0]) [w[0], w[1]] = [d, c.phase];
      if (d > 0.005) w[2] += 1 / 60;
    }
  }
  console.log(
    `${speed} m/s`,
    Object.entries(worst)
      .map(([k, [d, p, s]]) => `${k} ${(d * 100).toFixed(1)} cm at ${p.toFixed(2)} (${Math.round(s * 100)}% of the time)`)
      .join('  '),
  );
}
