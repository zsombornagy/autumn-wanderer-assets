// The recorded sounds (assets/sounds). Footsteps, packed by tools/steps.ts: soft ground, stone and wood; until they have loaded, and in
// water, the steps are the synthesised ones of synth.ts. And birds, packed by tools/birds.ts
import type { Footing } from '../world/parts.js';
import type { Ctx } from './synth.js';

type Kind = 'soft' | 'stone' | 'wood';
export type Steps = Record<Kind, AudioBuffer[]>;

/** How each footing sounds: which recordings, how loud, played how fast (slower is heavier and lower), and how much of the top is left, Hz:
 *  the shoes recorded were harder than straw sandals */
const HOW: Partial<Record<Footing, { kind: Kind; level: number; rate: number; top: number }>> = {
  grass: { kind: 'soft', level: 0.21, rate: 1.05, top: 2600 },
  path: { kind: 'soft', level: 0.42, rate: 0.84, top: 1050 },
  stone: { kind: 'stone', level: 0.44, rate: 0.95, top: 1000 },
  wood: { kind: 'wood', level: 0.42, rate: 1, top: 2500 },
};

type Places = [at: number, length: number][];
/** Cuts a file into its recordings, by the table beside it */
async function cut<K extends string>(ctx: Ctx, file: ArrayBuffer, table: Record<K, Places>): Promise<Record<K, AudioBuffer[]>> {
  const all = await ctx.decodeAudioData(file),
    d = all.getChannelData(0),
    sr = all.sampleRate,
    out = {} as Record<K, AudioBuffer[]>;
  for (const k in table)
    out[k] = table[k].map(([at, length]) => {
      const n = Math.round(length * sr),
        b = ctx.createBuffer(1, n, sr),
        from = Math.round(at * sr);
      b.getChannelData(0).set(d.subarray(from, from + n));
      return b;
    });
  return out;
}
async function load<K extends string>(ctx: Ctx, file: string, table: string) {
  const [sound, places] = await Promise.all(
    [file, table].map(async f => {
      const r = await fetch(`assets/sounds/${f}`);
      if (!r.ok) throw new Error(`assets/sounds/${f}: ${r.status}`);
      return r;
    }),
  );
  return cut(ctx, await sound.arrayBuffer(), (await places.json()) as Record<K, Places>);
}
export const cutSteps = (ctx: Ctx, wav: ArrayBuffer, table: Record<Kind, Places>): Promise<Steps> => cut(ctx, wav, table);
export const loadSteps = (ctx: Ctx): Promise<Steps> => load<Kind>(ctx, 'steps.wav', 'steps.json');

export type Bird = 'tit' | 'whiteeye' | 'crow' | 'owl';
export type Birds = Record<Bird, AudioBuffer[]>;
export const loadBirds = (ctx: Ctx): Promise<Birds> => load<Bird>(ctx, 'birds.m4a', 'birds.json');
/** How the birds sing: phrases in a row before one falls silent, and the pause between them, s; how loud; how far away they keep, m */
const SONG: Record<Bird, { phrases: [number, number]; pause: [number, number]; level: number; far: [number, number] }> = {
  tit: { phrases: [2, 5], pause: [3, 7], level: 1, far: [14, 45] },
  whiteeye: { phrases: [1, 3], pause: [4, 9], level: 0.8, far: [14, 45] },
  crow: { phrases: [1, 2], pause: [3, 8], level: 0.9, far: [60, 140] },
  owl: { phrases: [1, 3], pause: [8, 16], level: 1, far: [50, 110] },
};
const between = ([a, b]: [number, number], random: () => number) => a + (b - a) * random();
/** One bird at a time (now and then, at dawn, one more), sitting somewhere among the trees: it sings a few phrases with pauses between them,
 *  and then it is quiet until another starts elsewhere */
export class Singer {
  private bird: Bird | null = null;
  private left = 0;
  private wait: number;
  private last = -1;
  private pitch = 1;
  at: [number, number, number] = [0, 0, 0];
  constructor(
    first: number,
    private readonly random: () => number = Math.random,
  ) {
    this.wait = first;
  }
  /** likely: how much each bird is to be heard at this hour, 0..1. What to play now, if anything */
  update(
    dt: number,
    likely: Record<Bird, number>,
    ear: readonly [number, number, number],
  ): { bird: Bird; which: (n: number) => number; rate: number; level: number } | null {
    if ((this.wait -= dt) > 0) return null;
    const r = this.random;
    if (!this.bird || this.left <= 0 || likely[this.bird] <= 0) {
      const kinds = Object.keys(likely) as Bird[],
        all = kinds.reduce((s, k) => s + likely[k], 0);
      this.bird = null;
      if (all <= 0.02) {
        this.wait = 3;
        return null;
      }
      let x = r() * all;
      this.bird = kinds.find(k => (x -= likely[k]) <= 0 && likely[k] > 0) ?? kinds[0];
      const s = SONG[this.bird],
        a = r() * Math.PI * 2,
        d = between(s.far, r);
      this.left = Math.round(between(s.phrases, r));
      this.pitch = 0.96 + 0.08 * r();
      this.at = [ear[0] + Math.cos(a) * d, ear[1] + 8, ear[2] + Math.sin(a) * d];
    }
    const { pause, level } = SONG[this.bird];
    this.left--;
    // a phrase lasts about 3 s; after the last one a silence, longer when little sings
    const most = Math.max(...Object.values(likely));
    this.wait = 3 + (this.left > 0 ? between(pause, r) : between([8, 26], r) / Math.max(most, 0.2));
    return {
      bird: this.bird,
      which: n => {
        let k = Math.floor(r() * (n > 1 && this.last >= 0 && this.last < n ? n - 1 : n));
        if (n > 1 && this.last >= 0 && this.last < n && k >= this.last) k++;
        return (this.last = k);
      },
      rate: this.pitch,
      level,
    };
  }
}
/** Plays a phrase; far away the high notes are lost on the way. A crow calls two to four times */
export function sing(
  ctx: Ctx,
  out: AudioNode,
  birds: Birds,
  t: number,
  bird: Bird,
  which: (n: number) => number,
  rate: number,
  loud: number,
  distance: number,
) {
  const buffer = birds[bird][which(birds[bird].length)],
    air = ctx.createBiquadFilter(),
    g = ctx.createGain(),
    calls = bird === 'crow' ? 2 + Math.floor(Math.random() * 3) : 1;
  air.type = 'lowpass';
  air.frequency.value = 9500 / (1 + distance / 60);
  air.Q.value = 0.3;
  g.gain.value = loud;
  air.connect(g).connect(out);
  for (let k = 0; k < calls; k++) {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.playbackRate.value = rate * (bird === 'crow' ? 0.8 - 0.015 * k : 1); // a large-billed crow, deeper than the one recorded
    s.connect(air);
    s.start(t + k * 0.85);
  }
}

const last = new Map<Kind, number>();
/** Plays a recorded step, never the same recording twice in a row, each a little different in pitch, brightness and loudness. False if there
 *  is none for this ground */
export function recordedStep(ctx: Ctx, out: AudioNode, steps: Steps, t: number, on: Footing, loud: number): boolean {
  const how = HOW[on];
  if (!how) return false;
  const list = steps[how.kind],
    before = last.get(how.kind) ?? -1;
  let k = Math.floor(Math.random() * (list.length - (before < 0 ? 0 : 1)));
  if (before >= 0 && k >= before) k++;
  last.set(how.kind, k);
  const s = ctx.createBufferSource(),
    f = ctx.createBiquadFilter(),
    g = ctx.createGain();
  s.buffer = list[k];
  s.playbackRate.value = how.rate * (0.92 + 0.16 * Math.random());
  f.type = 'lowpass';
  f.frequency.value = how.top * (0.8 + 0.4 * Math.random());
  f.Q.value = 0.5;
  g.gain.value = how.level * loud;
  s.connect(f).connect(g).connect(out);
  s.start(t);
  return true;
}
