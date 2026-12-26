// Packs the recorded footsteps into assets/sounds/steps.wav (mono, every recording trimmed to its first contact, without the rumble under
// it, and equally loud) and steps.json (where each one is, by what is walked on, in seconds). Originals are CC0, from OpenGameArt; see CREDITS.md:
//   node tools/steps.ts
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const RATE = 32000,
  LONGEST = 0.42;
const PACKS = {
  tiny: ['https://opengameart.org/sites/default/files/%5Bkdd%5DDifferentSteps_0.zip', 'zip'],
  fantozzi: ['https://opengameart.org/sites/default/files/Fantozzi-footsteps.7z', '7z'],
} as const;
const six = (kind: string) => ['L1', 'R1', 'L2', 'R2', 'L3', 'R3'].map(n => `fantozzi/Fantozzi-footsteps/flac/Fantozzi-${kind}${n}.flac`);
const STEPS = {
  soft: six('Sand'),
  stone: six('Stone'),
  wood: ['tiny/wood01.ogg', 'tiny/wood02.ogg', 'tiny/wood03.ogg'],
};

for (const [name, [url, ext]] of Object.entries(PACKS)) {
  const dir = `.cache/steps/${name}`;
  if (existsSync(dir)) continue;
  const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`.cache/steps/${name}.${ext}`, Buffer.from(await r.arrayBuffer()));
  execFileSync('bsdtar', ['-xf', `.cache/steps/${name}.${ext}`, '-C', dir]);
}
const browser = await chromium.launch(),
  page = await browser.newPage();
/** A recording as mono samples, high-passed */
const decode = async (file: string) =>
  Float32Array.from(
    await page.evaluate(
      async ([b64, rate]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer,
          d = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes),
          c = new OfflineAudioContext(1, d.length, rate),
          s = c.createBufferSource(),
          f = c.createBiquadFilter();
        s.buffer = d;
        f.type = 'highpass';
        f.frequency.value = 45;
        s.connect(f).connect(c.destination);
        s.start();
        return Array.from((await c.startRendering()).getChannelData(0));
      },
      [readFileSync(`.cache/steps/${file}`).toString('base64'), RATE] as const,
    ),
  );
const all: number[] = [],
  table: Record<string, [at: number, length: number][]> = {};
for (const [on, files] of Object.entries(STEPS)) {
  table[on] = [];
  for (const file of files) {
    const x = await decode(file),
      peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
      from = Math.max(0, x.findIndex(v => Math.abs(v) > peak * 0.12) - Math.round(0.004 * RATE)),
      d = x.slice(from, from + Math.round(LONGEST * RATE)),
      energy = Math.sqrt(d.reduce((s, v) => s + v * v, 0) / RATE),
      fadeIn = 0.002 * RATE,
      fadeOut = 0.08 * RATE;
    // equal energy; the recordings with a sharp click in them are kept below full scale by rounding the click, not by turning all of it down
    const y = d.map((v, i) => (Math.tanh((v / energy) * 0.022 * 1.2) / 1.2) * Math.min(1, i / fadeIn, (d.length - i) / fadeOut));
    table[on].push([+(all.length / RATE).toFixed(5), +(y.length / RATE).toFixed(5)]);
    for (const v of y) all.push(v);
    for (let i = 0; i < 0.02 * RATE; i++) all.push(0);
    console.log(
      on,
      file.split('/').pop(),
      `${(y.length / RATE).toFixed(2)} s, peak ${y.reduce((m, v) => Math.max(m, Math.abs(v)), 0).toFixed(2)}`,
    );
  }
}
await browser.close();
const wav = Buffer.alloc(44 + all.length * 2);
wav.write('RIFF');
wav.writeUInt32LE(36 + all.length * 2, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(all.length * 2, 40);
all.forEach((v, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
mkdirSync('assets/sounds', { recursive: true });
writeFileSync('assets/sounds/steps.wav', wav);
writeFileSync('assets/sounds/steps.json', JSON.stringify(table) + '\n');
console.log(`assets/sounds/steps.wav: ${(wav.length / 1024).toFixed(0)} KB`);
