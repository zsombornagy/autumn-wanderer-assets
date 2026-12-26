// The recorded footsteps (assets/sounds, packed by tools/steps.ts): soft ground, stone and wood. Until they have loaded, and in water, the
// steps are the synthesised ones of synth.ts
import type { Footing } from '../world/parts.js';
import type { Ctx } from './synth.js';

type Kind = 'soft' | 'stone' | 'wood';
export type Steps = Record<Kind, AudioBuffer[]>;
type Table = Record<Kind, [at: number, length: number][]>;

/** How each footing sounds: which recordings, how loud, played how fast (slower is heavier and lower), and how much of the top is left, Hz:
 *  the shoes recorded were harder than straw sandals */
const HOW: Partial<Record<Footing, { kind: Kind; level: number; rate: number; top: number }>> = {
  grass: { kind: 'soft', level: 0.21, rate: 1.05, top: 2600 },
  path: { kind: 'soft', level: 0.42, rate: 0.84, top: 1050 },
  stone: { kind: 'stone', level: 0.44, rate: 0.95, top: 1000 },
  wood: { kind: 'wood', level: 0.42, rate: 1, top: 2500 },
};

/** Cuts the file into its recordings */
export async function cutSteps(ctx: Ctx, wav: ArrayBuffer, table: Table): Promise<Steps> {
  const all = await ctx.decodeAudioData(wav),
    d = all.getChannelData(0),
    sr = all.sampleRate,
    cut = ([at, length]: [number, number]) => {
      const n = Math.round(length * sr),
        b = ctx.createBuffer(1, n, sr),
        from = Math.round(at * sr);
      b.getChannelData(0).set(d.subarray(from, from + n));
      return b;
    };
  return { soft: table.soft.map(cut), stone: table.stone.map(cut), wood: table.wood.map(cut) };
}
export async function loadSteps(ctx: Ctx): Promise<Steps> {
  const [wav, table] = await Promise.all(
    ['steps.wav', 'steps.json'].map(async f => {
      const r = await fetch(`assets/sounds/${f}`);
      if (!r.ok) throw new Error(`assets/sounds/${f}: ${r.status}`);
      return r;
    }),
  );
  return cutSteps(ctx, await wav.arrayBuffer(), (await table.json()) as Table);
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
