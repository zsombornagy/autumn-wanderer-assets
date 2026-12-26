// Packs recorded birds into assets/sounds/birds.m4a (mono, one phrase after another, without the noises below and above the bird, each equally
// loud) and birds.json (where each phrase is, by bird, in seconds). CC0 and CC BY, from Wikimedia Commons and OpenGameArt; see CREDITS.md.
// Needs macOS (afconvert):
//   node tools/birds.ts
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const RATE = 32000,
  GAP = 0.25,
  COMMONS = 'https://upload.wikimedia.org/wikipedia/commons';
/** from..to: the phrases, s; low, high: what the bird's voice spans, Hz */
const BIRDS: Record<string, { url: string; low: number; high: number; phrases: [from: number, to: number][] }[]> = {
  tit: [
    {
      url: `${COMMONS}/8/81/Een_koolmees_zingt_het_avondlied_van_de_lente_-_SoundCloud_-_De_Auditieve_Dienst.ogg`,
      low: 2600,
      high: 8500,
      phrases: [[0.4, 3.0], [7.7, 10.9], [13.0, 15.1], [16.8, 19.5], [29.6, 32.9], [35.6, 38.3]], // prettier-ignore
    },
    { url: `${COMMONS}/9/9c/Parus_major_15mars2011.ogg`, low: 2200, high: 9000, phrases: [[0.25, 2.85], [2.27, 4.9]] }, // prettier-ignore
  ],
  // the silvereye, a close relative of the Japanese white-eye
  whiteeye: [
    {
      url: `${COMMONS}/c/c8/Silvereye_or_wax-eye_or_tauhou_song.mp3`,
      low: 2000,
      high: 10000,
      phrases: [[2.7, 6.0], [6.8, 9.4], [9.9, 14.2], [14.8, 18.4], [33.1, 37.4], [42.5, 45.9]], // prettier-ignore
    },
  ],
  owl: [
    {
      url: `${COMMONS}/f/ff/Call_of_Brown_hawk-owl_%28Ninox_scutulata%29_from_South_Bengal.wav`,
      low: 450,
      high: 1500,
      phrases: [[16.7, 21.5], [44.2, 49.1]], // prettier-ignore
    },
  ],
  crow: [{ url: 'https://opengameart.org/sites/default/files/crow_caw.wav', low: 350, high: 5000, phrases: [[0, 0.5]] }],
};

mkdirSync('.cache/birds', { recursive: true });
const browser = await chromium.launch(),
  page = await browser.newPage(),
  all: number[] = [],
  table: Record<string, [at: number, length: number][]> = {};
for (const [bird, sources] of Object.entries(BIRDS)) {
  table[bird] = [];
  for (const { url, low, high, phrases } of sources) {
    const file = `.cache/birds/${url.split('/').pop()}`;
    if (!existsSync(file)) {
      const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } });
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      await new Promise(done => setTimeout(done, 3000)); // Commons asks for patience
    }
    const cuts = await page.evaluate(
      async ([b64, rate, low, high, phrases]) => {
        const d = await new OfflineAudioContext(1, 1, rate).decodeAudioData(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer),
          c = new OfflineAudioContext(1, d.length, rate),
          s = c.createBufferSource();
        s.buffer = d;
        let last: AudioNode = s;
        // steep: the filters twice over
        for (const [type, f] of [
          ['highpass', low],
          ['highpass', low],
          ['lowpass', high],
          ['lowpass', high],
        ] as const) {
          const q = c.createBiquadFilter();
          q.type = type;
          q.frequency.value = f;
          last.connect(q);
          last = q;
        }
        last.connect(c.destination);
        s.start();
        const x = (await c.startRendering()).getChannelData(0);
        return phrases.map(([a, b]) => Array.from(x.subarray(Math.round(a * rate), Math.round(b * rate))));
      },
      [readFileSync(file).toString('base64'), RATE, low, high, phrases] as const,
    );
    for (const x of cuts) {
      // what is between the notes, turned down: the noise of the place it was recorded in
      const env = new Float64Array(x.length);
      let e = 0;
      for (let i = 0; i < x.length; i++) env[i] = e = Math.max(Math.abs(x[i]), e * (1 - 1 / (0.03 * RATE)));
      for (let i = x.length - 2, b = 0; i >= 0; i--)
        env[i] = Math.max(env[i], (b = Math.max(Math.abs(x[i]), b * (1 - 1 / (0.008 * RATE)))));
      const top = env.slice().sort()[Math.floor(x.length * 0.97)],
        fade = 0.04 * RATE,
        y = x.map((v, i) => {
          const g = Math.min(1, env[i] / top / 0.16);
          return Math.tanh((v / top) * 0.6 * g * g) * Math.min(1, i / fade, (x.length - i) / fade);
        });
      table[bird].push([+(all.length / RATE).toFixed(4), +(y.length / RATE).toFixed(4)]);
      for (const v of y) all.push(v);
      for (let i = 0; i < GAP * RATE; i++) all.push(0);
      const quiet = env.slice().sort()[Math.floor(x.length * 0.1)] / top;
      console.log(`${bird} ${(y.length / RATE).toFixed(1)} s, between the notes ${(20 * Math.log10(quiet)).toFixed(0)} dB before the gate`);
    }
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
writeFileSync('.cache/birds.wav', wav);
execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '80000', '.cache/birds.wav', 'assets/sounds/birds.m4a']);
rmSync('.cache/birds.wav');
writeFileSync('assets/sounds/birds.json', JSON.stringify(table) + '\n');
console.log(
  `assets/sounds/birds.m4a: ${(all.length / RATE).toFixed(0)} s, ${(statSync('assets/sounds/birds.m4a').size / 1024).toFixed(0)} KB`,
);
