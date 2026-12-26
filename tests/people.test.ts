import { test } from 'node:test';
import assert from 'node:assert/strict';
import { People, seenFrom } from '../src/game/people.js';
import { PAGODA, World } from '../src/world/world.js';
import { chooseSites } from '../src/world/village.js';
import { Path } from '../src/world/path.js';
import { RES, layPath } from '../src/world/terrain.js';

test('a villager fades only when the camera is nearly inside them', () => {
  const feet: [number, number, number] = [0, 10, 0];
  assert.equal(seenFrom([0, 11.5, 3], feet), 1, 'a few steps away');
  assert.equal(seenFrom([0.9, 11.6, 0], feet), 1, 'close beside');
  assert.equal(seenFrom([0.2, 11.6, 0], feet), 0, 'inside the head');
  assert.equal(seenFrom([0, 11.85, 0.1], feet), 0, 'in the top of the head');
  const half = seenFrom([0.6, 11, 0], feet);
  assert.ok(half > 0 && half < 1, `${half}`);
});
test('every villager has a face of their own', async () => {
  const h = new Float32Array(RES * RES).fill(5),
    path = new Path(layPath(h, PAGODA)),
    { sites } = chooseSites(h, path, PAGODA),
    people = new People(await World.build({ h, path, sites }, async () => {})),
    faces = people.walkers.map(w => w.outfit.face);
  assert.equal(new Set(faces.map(f => JSON.stringify(f))).size, faces.length);
  for (const f of faces) {
    if (f.fem) assert.equal(f.beard, 0, 'no beards on the women');
    if (f.style === 1) assert.equal(f.fem, 0, 'shaved heads are monks');
    assert.ok(f.age >= 0 && f.age <= 1 && f.eyes > 0.9 && f.eyes < 1.1);
  }
  assert.ok(faces.some(f => f.fem) && faces.some(f => !f.fem), 'women and men');
  const ways = people.walkers.map(w => w.body.manner);
  assert.equal(new Set(ways.map(m => JSON.stringify(m))).size, ways.length, 'nor do any two walk alike');
  const beats = people.walkers.map(w => (w.body.time / 9.7) % 1).sort((a, b) => a - b);
  assert.ok(Math.min(...beats.slice(1).map((b, i) => b - beats[i])) > 0.005, 'nor stand in step');
  for (let i = 1; i < people.walkers.length; i++) {
    const [a, b] = [people.walkers[i - 1], people.walkers[i]];
    assert.ok(a.looks !== b.looks && a.outfit.jacket.join() !== b.outfit.jacket.join(), `${i - 1} and ${i} are no twins`);
  }
  for (const hands of ['free', 'front', 'back'])
    assert.ok(
      ways.some(m => m.hands === hands),
      `someone with their hands ${hands}`,
    );
  for (const m of ways) assert.ok(m.step > 0.7 && m.step < 1.1 && m.tall > 0.87 && m.tall < 1.06, JSON.stringify(m));
});
