// The sounds of the comparison page, of the version with assets and of the one made only of code (../autumn-wanderer, or PLAIN=folder): eight
// steps on each ground, and half a minute of birds at three hours, as each version decides what is to be heard. Without wind and leaves, which
// are the same in both. The two of a pair are made louder by the same amount, so that they can be heard well and still be compared:
//   node tools/sounds.ts      then: node tools/compare.ts --page
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { webkit } from 'playwright'; // it can decode the birds' file, Playwright's Chromium cannot

const root = resolve(import.meta.dirname, '..'),
  out = join(root, '.cache/compare/sounds'),
  from = { ours: root, plain: resolve(process.env.PLAIN ?? join(root, '../autumn-wanderer')) },
  STEPS = ['grass', 'path', 'wood', 'stone', 'water'],
  /** the hour, how much of the dawn is on and of the dusk, and whether it is night: as soundscape.ts has them in calm, dry weather. seed: a draw
   *  in which the birds of that hour sing */
  BIRDS = {
    morning: { dawn: 1, dusk: 0, night: 0, seed: 5 },
    evening: { dawn: 0, dusk: 1, night: 0, seed: 9 },
    night: { dawn: 0, dusk: 0, night: 1, seed: 5 },
  };

const COMMON = `
  import { master, MIX } from './src/audio/soundscape.ts';
  import * as synth from './src/audio/synth.ts';
  const SR = 48000;
  // the same chances at every run
  const seeded = seed => { Math.random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647); for (let i = 0; i < 9; i++) Math.random(); };
  const start = seconds => { const c = new OfflineAudioContext(2, SR * seconds, SR); return [c, master(c, 0.9)]; };
  const end = async c => { const b = await c.startRendering(); return [0, 1].map(k => Array.from(b.getChannelData(k), v => Math.round(v * 1e6) / 1e6)); };
  // at a distance and to one side, as Soundscape.spot
  const spot = (c, m, a, d, ref) => { const g = c.createGain(), p = c.createStereoPanner(); g.gain.value = ref / (ref + d); p.pan.value = Math.max(-0.9, Math.min(0.9, Math.cos(a))); g.connect(p).connect(m); return g; };
  const crickets = (c, m, night) => { if (night) synth.crickets(c, m).gain.value = MIX.crickets; };
  const walk = (c, m, n, on) => { for (let i = 0; i < 8; i++) synth.step(c, m, n, 0.2 + i * 0.43, on, MIX.steps, 0, 0); };
`;
const CODE = {
  ours: `${COMMON}
  import { cutSteps, loadBirds, Singer, sing } from './src/audio/recorded.ts';
  const bytes = s => Uint8Array.from(atob(s), x => x.charCodeAt(0)).buffer;
  window.steps = async (on, f) => { seeded(11); const [c, m] = start(4), n = synth.makeNoise(c); n.steps = await cutSteps(c, bytes(f.steps), JSON.parse(f.stepsAt)); walk(c, m, n, on); return end(c); };
  window.birds = async (h, f, seconds) => {
    seeded(h.seed);
    window.fetch = async u => new Response(u.endsWith('.json') ? f.birdsAt : bytes(f.birds));
    const [c, m] = start(seconds), birds = await loadBirds(c), day = 1 - h.night, light = day * (1 - 0.5 * h.dusk), heard = [],
      likely = { tit: light * (0.5 + 0.5 * h.dawn), whiteeye: light * (0.3 + 0.5 * h.dawn), crow: day * (0.1 + 0.6 * h.dusk), owl: h.night * 0.35 },
      singers = [new Singer(1), new Singer(6)], dt = 1 / 30;
    crickets(c, m, h.night);
    for (let t = 0; t < seconds - 3; t += dt) singers.forEach((s, i) => {
      const song = s.update(dt * (i ? h.dawn : 1), likely, [0, 0, 0]);
      if (!song) return;
      const d = Math.hypot(...s.at);
      heard.push(song.bird);
      sing(c, spot(c, m, Math.atan2(s.at[2], s.at[0]), d, 14), birds, t, song.bird, song.which, song.rate, song.level * MIX.birds, d);
    });
    return [...await end(c), heard.join(' ')];
  };`,
  plain: `${COMMON}
  window.steps = async on => { seeded(11); const [c, m] = start(4); walk(c, m, synth.makeNoise(c), on); return end(c); };
  window.birds = async (h, f, seconds) => {
    seeded(h.seed);
    const [c, m] = start(seconds), rate = (1 - h.night) * (1 + 2 * h.dawn);
    let n = 0;
    crickets(c, m, h.night);
    if (rate > 0.02) for (let t = 1; t < seconds - 3; t += (3 + Math.random() * 9) / rate, n++) {
      const a = Math.random() * Math.PI * 2, d = Math.hypot(12 + Math.random() * 30, 6);
      synth.bird(c, spot(c, m, a, d, 10), t, Math.floor(Math.random() * 1e6), MIX.birds);
    }
    return [...await end(c), n + ' songs'];
  };`,
};
/** Two channels as a WAV of 16 bits, k times as loud */
function wav([l, r]: number[][], k: number) {
  const b = Buffer.alloc(44 + l.length * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + l.length * 4, 4);
  b.write('WAVEfmt ', 8);
  for (const [at, v] of [[16, 16], [24, 48000], [28, 192000], [40, l.length * 4]]) b.writeUInt32LE(v, at); // prettier-ignore
  for (const [at, v] of [[20, 1], [22, 2], [32, 4], [34, 16]]) b.writeUInt16LE(v, at); // prettier-ignore
  b.write('data', 36);
  l.forEach((v, i) => {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * k)) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i] * k)) * 32767), 46 + i * 4);
  });
  return b;
}
const file = (name: string, as: BufferEncoding) => readFileSync(join(root, 'assets/sounds', name), as),
  files = {
    steps: file('steps.wav', 'base64'),
    stepsAt: file('steps.json', 'utf8'),
    birds: file('birds.m4a', 'base64'),
    birdsAt: file('birds.json', 'utf8'),
  },
  browser = await webkit.launch(),
  pages = await Promise.all(
    (['ours', 'plain'] as const).map(async v => {
      const code = await build({
          stdin: { contents: CODE[v], resolveDir: from[v], loader: 'js' },
          bundle: true,
          format: 'iife',
          write: false,
          loader: { '.glsl': 'text' },
        }),
        page = await browser.newPage();
      page.on('pageerror', e => console.log(v, e.message));
      await page.addScriptTag({ content: code.outputFiles[0].text });
      return { v, page };
    }),
  );
mkdirSync(join(out, 'ours'), { recursive: true });
mkdirSync(join(out, 'plain'), { recursive: true });
for (const [id, hour] of [...STEPS.map(s => [s, null] as const), ...Object.entries(BIRDS)]) {
  const made = await Promise.all(
      pages.map(({ page }) =>
        page.evaluate(
          ([id, hour, f]) =>
            (hour ? (window as any).birds(hour, f, 30) : (window as any).steps(id, f)) as Promise<[number[], number[], string?]>,
          [id, hour, files] as const,
        ),
      ),
    ),
    peaks = made.map(m => m.slice(0, 2).reduce((p, ch) => (ch as number[]).reduce((q, v) => Math.max(q, Math.abs(v)), p), 0)),
    k = 0.6 / Math.max(...peaks);
  made.forEach((m, i) => writeFileSync(join(out, pages[i].v, `${id}.wav`), wav(m.slice(0, 2) as number[][], k)));
  console.log(id, `x${k.toFixed(1)}`, made.map((m, i) => `${pages[i].v}: peak ${peaks[i].toFixed(4)} ${m[2] ?? ''}`).join('; '));
}
await browser.close();
