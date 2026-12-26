import assert from 'node:assert/strict';
import test from 'node:test';
import { Singer, type Bird } from '../src/audio/recorded.js';
import { makeNoise, type Ctx } from '../src/audio/synth.js';

test('the noise loops without a jump or a dip where it wraps', () => {
  const sampleRate = 24000,
    ctx = {
      sampleRate,
      createBuffer: (_: number, n: number) => {
        const d = new Float32Array(n);
        return { getChannelData: () => d };
      },
    } as unknown as Ctx;
  for (const [name, buf] of Object.entries(makeNoise(ctx))) {
    const d = buf.getChannelData(0) as Float32Array,
      n = d.length,
      rms = (from: number, len: number) => {
        let s = 0;
        for (let i = 0; i < len; i++) s += d[(from + i + n) % n] ** 2;
        return Math.sqrt(s / len);
      };
    if (name === 'brown') {
      let step = 0;
      for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
      assert.ok(Math.abs(d[0] - d[n - 1]) <= step, 'no jump');
    } else {
      const k = sampleRate * 0.1;
      assert.ok(rms(-k / 2, k) > 0.85 * rms(n / 2, k * 10), `${name}: no dip`);
      assert.ok(rms(0, k) > 0.85 * rms(n / 2, k * 10), `${name}: no dip`);
    }
  }
});

test('birds sing by the hour, with silence between them, and never the same phrase twice in a row', () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    listen = (likely: Record<Bird, number>, minutes: number) => {
      const s = new Singer(1, random),
        heard: { t: number; bird: Bird; k: number }[] = [];
      for (let t = 0; t < minutes * 60; t += 1 / 30) {
        const x = s.update(1 / 30, likely, [0, 0, 0]);
        if (x) heard.push({ t, bird: x.bird, k: x.which(6) });
      }
      return heard;
    };
  const day = listen({ tit: 0.5, whiteeye: 0.3, crow: 0.05, owl: 0 }, 30);
  assert.ok(day.length > 60 && day.length < 220, `${day.length} phrases in half an hour`);
  assert.ok(!day.some(x => x.bird === 'owl'), 'no owl by day');
  assert.ok(new Set(day.map(x => x.bird)).size >= 2);
  for (let i = 1; i < day.length; i++) {
    assert.ok(day[i].t - day[i - 1].t >= 5.9, 'a pause after each phrase');
    assert.notEqual(day[i].k, day[i - 1].k);
  }
  assert.ok(listen({ tit: 0, whiteeye: 0, crow: 0, owl: 0.3 }, 10).every(x => x.bird === 'owl'));
  assert.equal(listen({ tit: 0, whiteeye: 0, crow: 0, owl: 0 }, 10).length, 0, 'silence in a storm');
});
