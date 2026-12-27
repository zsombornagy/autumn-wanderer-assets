// The people of the valley: villagers, pilgrims and monks walking the path. Each has a stretch of path it goes up and down, keeping to its
// side, slowing for whoever is in the way, and stopping now and then at a wayside shrine to bow. They are animated by the same procedural
// walk as the wanderer (character.ts, pose.ts), without the cape; far from the camera only their position is kept up
import { RNG, clamp, lerp, mix3, sstep, type Vec3 } from '../math.js';
import { Character, type Manner } from './character.js';
import type { Environment } from './environment.js';
import type { World } from '../world/world.js';
import { kindOf } from '../world/village.js';

/** A face for hero_fs and skin_vs: complexion (linear) and age 0..1; hair colour and style (0 short with a topknot, 1 shaved, 2 long
 * and tied back); beard (0 none, 1 stubble, 2 moustache and chin tuft, 3 full); brow thickness 0..1; eye size (1 the wanderer's);
 * feminine 0..1; and the shape: jaw width, nose, cheekbones, chin, each -1..1 */
export interface Face {
  skin: Vec3;
  age: number;
  hair: Vec3;
  style: number;
  beard: number;
  brows: number;
  eyes: number;
  fem: number;
  shape: [number, number, number, number];
}
/** Garment colours for hero_fs, linear: jacket, its woven pattern, trousers, sash and its pattern, scarf; whether a straw hat is worn;
 * and the face under it */
export interface Outfit {
  jacket: Vec3;
  pattern: Vec3;
  hakama: Vec3;
  sash: Vec3;
  sash2: Vec3;
  scarf: Vec3;
  hat: boolean;
  face: Face;
}
/** The wanderer's own clothes */
export const WANDERER: Outfit = {
  jacket: [0.02, 0.03, 0.066],
  pattern: [0.22, 0.25, 0.32],
  hakama: [0.06, 0.052, 0.05],
  sash: [0.155, 0.02, 0.016],
  sash2: [0.34, 0.16, 0.045],
  scarf: [0.3, 0.255, 0.19],
  hat: true,
  face: {
    skin: [0.5, 0.3, 0.195],
    age: 0.2,
    hair: [0.016, 0.012, 0.01],
    style: 0,
    beard: 1,
    brows: 0.6,
    eyes: 1,
    fem: 0,
    shape: [0.2, 0, 0.2, 0.1],
  },
};

const SKINS: Vec3[] = [
  [0.42, 0.25, 0.165],
  [0.38, 0.215, 0.135],
  [0.33, 0.185, 0.112],
  [0.26, 0.142, 0.085],
  [0.45, 0.28, 0.19],
  [0.36, 0.22, 0.15],
];
/** A villager's face: a monk's head is shaved; a woman wears her hair long and tied back; the old go grey */
function face(rng: RNG, monk: boolean, band: number): Face {
  const fem = !monk && rng.f() < 0.4,
    age = lerp([0, 0.36, 0.69][band], [0.34, 0.67, 1][band], rng.f()),
    grey = Math.max(0, age - 0.5) * 2 * rng.r(0.4, 1),
    dark: Vec3 = rng.f() < 0.8 ? [0.03, 0.022, 0.017] : [0.07, 0.042, 0.024],
    m = (k: number) => rng.r(-1, 1) * k;
  return {
    skin: mix3(SKINS[Math.floor(rng.f() * SKINS.length)], [0.38, 0.22, 0.14], rng.r(0, 0.4)),
    age,
    hair: mix3(dark, [0.28, 0.27, 0.26], grey),
    style: monk ? 1 : fem ? 2 : 0,
    beard: fem || (monk && rng.f() < 0.7) ? 0 : Math.floor(rng.f() * (age > 0.4 ? 4 : 2.6)),
    brows: rng.r(0.1, 1),
    eyes: rng.r(0.92, 1.05) * (fem ? 1.04 : 1),
    fem: fem ? 1 : 0,
    shape: [m(1) - (fem ? 0.5 : 0), m(1), m(1), m(1) - (fem ? 0.3 : 0)],
  };
}

/** Dyes of the country, for those who walk near each other to share none: jacket, trousers, scarf */
const CLOTHES: [Vec3, Vec3, Vec3][] = [
  [
    [0.03, 0.05, 0.115],
    [0.11, 0.095, 0.075],
    [0.3, 0.26, 0.19],
  ], // indigo over undyed hemp
  [
    [0.2, 0.075, 0.03],
    [0.04, 0.04, 0.05],
    [0.09, 0.11, 0.14],
  ], // rust
  [
    [0.075, 0.095, 0.045],
    [0.13, 0.1, 0.065],
    [0.24, 0.13, 0.05],
  ], // moss
  [
    [0.27, 0.235, 0.18],
    [0.045, 0.06, 0.1],
    [0.16, 0.035, 0.03],
  ], // pale hemp
  [
    [0.09, 0.045, 0.075],
    [0.09, 0.085, 0.08],
    [0.28, 0.25, 0.2],
  ], // plum
  [
    [0.24, 0.15, 0.045],
    [0.07, 0.05, 0.035],
    [0.05, 0.075, 0.1],
  ], // ochre
  [
    [0.085, 0.115, 0.14],
    [0.05, 0.045, 0.045],
    [0.26, 0.18, 0.06],
  ], // faded blue
  [
    [0.045, 0.045, 0.05],
    [0.16, 0.14, 0.11],
    [0.2, 0.06, 0.035],
  ], // soot grey
];
/** The same for monks */
const ROBES: [Vec3, Vec3, Vec3][] = [
  [
    [0.035, 0.034, 0.036],
    [0.035, 0.034, 0.036],
    [0.3, 0.17, 0.04],
  ], // black, with an ochre stole
  [
    [0.28, 0.24, 0.175],
    [0.09, 0.08, 0.07],
    [0.12, 0.1, 0.075],
  ], // undyed
  [
    [0.3, 0.13, 0.035],
    [0.13, 0.06, 0.028],
    [0.2, 0.17, 0.12],
  ], // persimmon tannin
  [
    [0.14, 0.15, 0.17],
    [0.19, 0.18, 0.165],
    [0.045, 0.05, 0.06],
  ], // ink-washed grey
  [
    [0.24, 0.17, 0.05],
    [0.05, 0.05, 0.06],
    [0.28, 0.25, 0.2],
  ], // turmeric over black
  [
    [0.11, 0.035, 0.04],
    [0.16, 0.14, 0.11],
    [0.05, 0.05, 0.055],
  ], // madder
];
const DYES: Vec3[] = [
  [0.02, 0.03, 0.066],
  [0.09, 0.075, 0.05],
  [0.16, 0.13, 0.09],
  [0.05, 0.07, 0.05],
  [0.12, 0.035, 0.03],
  [0.22, 0.2, 0.17],
  [0.035, 0.035, 0.04],
  [0.1, 0.11, 0.13],
];
const SASHES: Vec3[] = [
  [0.155, 0.02, 0.016],
  [0.05, 0.08, 0.15],
  [0.25, 0.2, 0.12],
  [0.03, 0.03, 0.03],
  [0.3, 0.12, 0.03],
];

/** How much of a person to draw seen from the camera: all of them, unless the camera is about to go inside them. Distance from the
 * camera to their body, a capsule from shin to crown, 0.3 m wide: gone within 0.35 m of it, whole from 0.8 m */
export function seenFrom(cam: Vec3, feet: Vec3): number {
  const y = clamp(cam[1], feet[1] + 0.3, feet[1] + 1.65),
    d = Math.hypot(cam[0] - feet[0], cam[1] - y, cam[2] - feet[2]) - 0.3;
  return sstep(0.05, 0.5, d);
}

/** How someone of this face walks; k: a few numbers of 0..1 of their own. Monks keep their hands in their sleeves, the old stoop, take short
 *  steps and often hold their hands behind them, the young stride out */
export function mannerOf(f: Face, monk: boolean, k: number[]): Manner {
  const old = sstep(0.5, 0.9, f.age),
    lively = (1 - old) * k[0],
    one = k[1] < 0.35 ? 0.6 : 1; // some hardly swing one of their arms
  return {
    step: 0.9 + 0.14 * k[2] - 0.13 * old - 0.05 * f.fem,
    tall: (f.fem ? 0.915 : 0.965) + 0.075 * k[3] - 0.03 * old,
    swing: k[4] < 0.5 ? [0.85 + 0.45 * lively, (0.85 + 0.45 * lively) * one] : [(0.85 + 0.45 * lively) * one, 0.85 + 0.45 * lively],
    sway: 0.65 + 0.75 * k[5] + 0.2 * f.fem,
    stoop: 0.2 * old + 0.05 * k[2] * (1 - old) - 0.02 * lively,
    toes: f.fem ? -0.07 * k[4] : 0.2 * k[4] ** 2 + 0.08 * old,
    hands: monk
      ? k[1] < 0.45
        ? 'front'
        : k[1] < 0.75
          ? 'back'
          : 'free'
      : f.fem && k[1] > 0.6
        ? 'front'
        : old > 0.2 && k[1] > 0.1
          ? 'back'
          : k[1] > 0.88
            ? 'front'
            : 'free',
    holds: k[5] < 0.45,
    // everyone has a few ways of standing of their own, starting with another
    rests: monk
      ? ['front', 'free', 'back']
      : (['free', 'folded', 'hip', 'scarf', 'back', 'front'] as const).filter(
          (_, i) =>
            i === 0 || (k[i % 6] * 7.3 + i * 0.37) % 1 < (old > 0.5 ? [1, 0.4, 0.3, 0.7, 0.9, 0.7] : [1, 0.75, 0.7, 0.6, 0.35, 0.3])[i],
        ),
  };
}

/** Who a villager is, of the people in assets/people */
export const LOOKS = ['man1', 'man2', 'man3', 'woman1', 'woman2', 'woman3'];
const lookOf = (f: Face) => (f.fem ? 'woman' : 'man') + (f.age < 0.35 ? 1 : f.age < 0.68 ? 2 : 3);

export class Walker {
  /** which of LOOKS */
  readonly looks: string;
  readonly body: Character;
  readonly outfit: Outfit;
  /** where it is going along the path (metres from its far end), which way, and its stretch */
  s: number;
  dir: number;
  lane: number;
  speed: number;
  wait = 0;
  /** before a shrine: they bow until this much of the wait is left */
  until = 0;
  done = new Set<number>();
  /** stopped in front of someone, until there is room to walk again */
  standing = false;
  /** drawn this frame: near enough to the camera */
  near = false;
  constructor(
    world: World,
    rng: RNG,
    readonly from: number,
    readonly to: number,
    nth: number,
  ) {
    this.body = new Character(world.collision);
    this.body.time = 9.7 * ((nth * 0.618034) % 1) + 9.7 * 3 * nth; // each at their own point in the slow sways, glances and ways of standing of pose.ts, not all in step
    const monk = rng.f() < 0.2,
      j = monk ? ([0.16, 0.13, 0.09] as Vec3) : DYES[Math.floor(rng.f() * DYES.length)];
    this.outfit = {
      jacket: j,
      pattern: mix3(j, [0.3, 0.3, 0.3], rng.r(0.15, 0.5)),
      hakama: monk ? [0.03, 0.03, 0.035] : DYES[Math.floor(rng.f() * DYES.length)],
      sash: SASHES[Math.floor(rng.f() * SASHES.length)],
      sash2: [rng.r(0.15, 0.35), rng.r(0.1, 0.2), rng.r(0.04, 0.1)],
      scarf: mix3([0.3, 0.255, 0.19], DYES[Math.floor(rng.f() * DYES.length)], rng.r(0, 0.8)),
      // most wear the straw hat on the road, monks too (the wide kasa of a mendicant), so faces are mostly seen in its shade
      hat: rng.f() < (monk ? 0.5 : 0.85),
      face: face(rng, monk, [0, 2, 1][nth % 3]), // young, old and in between in turn, so that neighbours look different (lookOf)
    };
    this.looks = lookOf(this.outfit.face);
    this.body.hatted = this.outfit.hat;
    this.body.glad = 0.25 + 0.75 * ((from * 0.37 + this.outfit.face.age * 5) % 1);
    this.s = rng.r(from, to);
    this.dir = rng.f() < 0.5 ? 1 : -1;
    this.lane = rng.r(0.5, 0.9);
    this.speed = rng.r(1.05, 1.45);
    // numbers of their own, without drawing from rng: who lives here and where stays as it was
    const own = new RNG(Math.floor(this.s * 977) + 13);
    this.body.manner = mannerOf(
      this.outfit.face,
      monk,
      Array.from({ length: 6 }, () => own.f()),
    );
    this.speed = clamp(this.speed * (1.12 - 0.3 * sstep(0.5, 0.9, this.outfit.face.age)) + 0.2 * (own.f() - 0.5), 0.88, 1.6);
  }
}

export class People {
  readonly walkers: Walker[] = [];
  private readonly rng = new RNG(808);
  private shrines: { x: number; z: number; s: number }[] = [];
  constructor(readonly world: World) {
    const L = world.path.length;
    // a stretch each: the village gets most of them
    const stretches: [number, number, number][] = [
      [5, 150, 3],
      [215, 360, 6],
      [340, 520, 3],
      [500, L - 5, 3],
    ];
    for (const [a, b, k] of stretches)
      for (let i = 0; i < k; i++) this.walkers.push(new Walker(world, this.rng, a, Math.min(b, L - 2), this.walkers.length));
    // shrines and jizō by the path, to stop at
    for (const s of world.sites)
      if (kindOf(s) === 'hokora' || kindOf(s) === 'jizo') {
        const a = world.path.closest(s.x, s.z);
        if (a.d < 9) this.shrines.push({ x: s.x, z: s.z, s: a.s });
      }
    const dealt = [0, 0];
    this.walkers.forEach((w, i) => {
      // dealt out along the path, so that the same clothes never meet
      const sets = w.outfit.face.style === 1 ? ROBES : CLOTHES,
        k = dealt[+(sets === ROBES)]++,
        [jacket, hakama, scarf] = sets[k % sets.length],
        worn = 0.85 + 0.3 * ((i * 0.618) % 1);
      Object.assign(w.outfit, {
        jacket: jacket.map(c => c * worn),
        hakama,
        scarf,
        pattern: mix3(jacket, [0.3, 0.3, 0.3], 0.15 + 0.35 * ((i * 0.37) % 1)),
      });
      // half of the hats come off: under them everyone looks the same
      if (i % 2) w.body.hatted = w.outfit.hat = false;
    });
    for (const w of this.walkers) {
      const p = world.path.at(w.s, w.dir * w.lane);
      w.body.teleport(p.x, p.z, w.dir > 0 ? 0 : Math.PI, world.heightAt(p.x, p.z) + 1); // on the path, not on a roof over it
    }
  }
  /** cam: where the camera is; others: positions to keep clear of (the wanderer) */
  update(dt: number, env: Environment, cam: Vec3, others: Vec3[]) {
    const W = this.walkers;
    for (const w of W) {
      const b = w.body,
        p = b.pos,
        d = Math.hypot(p[0] - cam[0], p[2] - cam[2]);
      w.near = d < 85;
      let move: [number, number] = [0, 0],
        pray = 0;
      if (w.wait > 0) {
        // standing: at a shrine, or turning round at the end of the stretch
        w.wait -= dt;
        const sh = this.shrines.find(q => Math.hypot(q.x - p[0], q.z - p[2]) < 7);
        if (sh && w.wait > 0.8) {
          pray = +(w.wait > w.until); // a bow, shorter or longer, then they stand a while
          const dx = sh.x - p[0],
            dz = sh.z - p[2],
            l = Math.hypot(dx, dz);
          move = [(dx / l) * 0.06, (dz / l) * 0.06];
        }
      } else {
        // the point it walks to runs a little ahead on its own side of the path, and waits when the walker falls behind
        const t = this.world.path.at(w.s + w.dir * 1.5, w.dir * w.lane);
        let dx = t.x - p[0],
          dz = t.z - p[2],
          l = Math.hypot(dx, dz);
        w.s += w.dir * w.speed * dt * clamp(3 - l, 0, 1);
        if (w.s > w.to || w.s < w.from) {
          w.dir = -w.dir;
          w.s = Math.min(Math.max(w.s, w.from), w.to);
          w.wait = this.rng.r(1.5, 5);
          w.done.clear();
        }
        for (const [k, q] of this.shrines.entries())
          if (!w.done.has(k) && Math.abs(q.s - w.s) < 1.5) {
            w.done.add(k);
            if (this.rng.f() < 0.45) {
              w.wait = this.rng.r(4, 8);
              w.until = w.wait * (0.25 + 0.55 * ((w.wait * 3.7) % 1));
            }
          }
        if (l > 0.05) {
          dx /= l;
          dz /= l;
        }
        // anyone in the way: step round them, on the side away from them; slow down only when nearly touching
        let slow = 1,
          sx = 0,
          sz = 0;
        for (const o of [...others, ...W.filter(x => x !== w).map(x => x.body.pos)]) {
          const ox = o[0] - p[0],
            oz = o[2] - p[2],
            od = Math.hypot(ox, oz);
          if (od > 3 || od < 1e-3) continue;
          const ahead = (ox * dx + oz * dz) / od,
            across = (ox * -dz + oz * dx) / od; // across > 0: they are on the left
          if (ahead > 0.2 && od < 2.6) {
            const k = ((2.6 - od) / 2.6) * 1.3 * ahead,
              side = across > 0 ? -1 : 1;
            sx += -dz * side * k;
            sz += dx * side * k;
            slow = Math.min(slow, clamp((od - 0.7) / 1.2, 0.3, 1));
          }
          if (od < 1.1) {
            const push = (1.1 - od) * 1.2;
            sx -= (ox / od) * push;
            sz -= (oz / od) * push;
          }
        }
        const v = w.speed * slow * Math.min(1, l / 0.4);
        move = [dx * v + sx, dz * v + sz];
        // walk properly or stand: at a crawl the feet would slide
        const m = Math.hypot(move[0], move[1]);
        if (m < 0.35) w.standing = true;
        else if (m > 0.6) w.standing = false;
        if (w.standing) move = [0, 0];
        else if (m < 0.8) move = [(move[0] / m) * 0.8, (move[1] / m) * 0.8];
        if (l > 6) w.s = this.world.path.closest(p[0], p[2]).s; // pushed far off the path: pick it up from where it is
      }
      b.pray = pray;
      // someone passing the wanderer turns their head to them
      const hero = others[0],
        hd = Math.hypot(hero[0] - p[0], hero[2] - p[2]);
      b.company = hd < 6 ? [hero[0], hero[1] + 1.62, hero[2]] : null;
      if (w.near) b.update(dt, move, env, hd < 6 ? Math.PI - Math.atan2(hero[0] - p[0], hero[2] - p[2]) : null);
      else {
        // where they are: in the pagoda's hall, not up on a storey over it
        b.teleport(p[0] + move[0] * dt, p[2] + move[1] * dt, Math.atan2(move[0], move[1]) || b.heading, p[1]);
      }
    }
  }
}
