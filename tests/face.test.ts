import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Face, MOOD, type Surroundings } from '../src/game/face.js';

const calm: Surroundings = { look: null, harsh: 0, breath: 0, glad: 0 };
/** Every sixtieth of a second for so long */
const film = (f: Face, s: Surroundings, seconds: number) =>
  Array.from({ length: seconds * 60 }, () => {
    f.update(1 / 60, s);
    return f.mood.slice();
  });
test('people blink every few seconds, briefly, and each in their own time', () => {
  const starts = [1, 2, 3].map(seed => {
    const shut = film(new Face(seed), calm, 60).map(m => m[MOOD.blink] > 0.5),
      begins = shut.flatMap((s, i) => (s && !shut[i - 1] ? [i] : []));
    assert.ok(begins.length > 8 && begins.length < 40, `${begins.length} blinks a minute`);
    const longest = Math.max(
      ...shut
        .join()
        .split('false')
        .map(r => r.split('true').length - 1),
    );
    assert.ok(longest < 15, `eyes shut for ${longest} frames`);
    return begins.join();
  });
  assert.equal(new Set(starts).size, 3);
});
test('the eyes find whoever is near and mostly stay on them, and a glad face smiles', () => {
  const f = new Face(5);
  film(f, calm, 4);
  const m = film(f, { ...calm, look: [0.3, 0.1], glad: 1 }, 20),
    on = m.filter(x => Math.abs(x[MOOD.aside] * 0.326 - 0.3) < 0.06).length / m.length;
  assert.ok(on > 0.5, `on them ${Math.round(on * 100)}% of the time`);
  assert.ok(m.at(-1)![MOOD.smile] > 0.5);
  assert.ok(m.every(x => x.every(v => Math.abs(v) <= 1.5)));
});
