// What goes on in a face: blinking, eyes that jump from one thing to the next and settle on whoever is near, brows and mouth that are never
// quite still. Gives how much of each of the shapes in assets/people (tools/moods.ts, in this order) to blend in
import { clamp, sstep, vnoise } from '../math.js';

export const MOOD = { blink: 0, aside: 1, down: 2, brows: 3, frown: 4, smile: 5, open: 6, round: 7 };
export const MOODS = 8;
/** How far the shapes 'aside' and 'down' turn the eyes, radians (as the poses have it) */
const ASIDE = 0.326,
  DOWN = 0.372;

export interface Surroundings {
  /** where someone to look at is, from the face: radians to their left, and down; null when there is nobody */
  look: [aside: number, down: number] | null;
  /** 0..1: rain and wind in the face, a low sun */
  harsh: number;
  /** 0..1: out of breath */
  breath: number;
  /** 0..1: how glad to see them */
  glad: number;
}
export class Face {
  readonly mood = new Float32Array(MOODS);
  #t: number;
  #blink = -1;
  #next: number;
  #again = false;
  /** where the eyes are, where they jump to, and until when they stay there */
  #eye = [0, 0];
  #to = [0, 0];
  #until = 0;
  #met = false;
  #smile = 0;
  #seed: number;
  constructor(seed: number) {
    this.#seed = seed * 17.31;
    this.#t = seed * 3.7;
    this.#next = this.#t + 1;
  }
  /** Of 0..1, another at every call */
  #chance() {
    this.#seed = (this.#seed * 16.807 + 0.7131) % 1000;
    return (this.#seed * 7.77) % 1;
  }
  update(dt: number, s: Surroundings) {
    const t = (this.#t += dt),
      m = this.mood;
    // the eyes stay on one thing for a while and get to the next in a few hundredths of a second
    if (t > this.#until || (!!s.look && !this.#met)) {
      const from = this.#to,
        there = s.look && this.#chance() < 0.8;
      // even looking at someone, from one of their eyes to the other
      this.#to = there
        ? [s.look![0] + (this.#chance() - 0.5) * 0.05, s.look![1] + (this.#chance() - 0.5) * 0.04]
        : [(this.#chance() - 0.5) * 0.5 * this.#chance(), 0.03 + (this.#chance() - 0.4) * 0.22];
      this.#until = t + (there ? 0.6 + this.#chance() * 1.8 : 0.35 + this.#chance() ** 2 * 3);
      // a big jump often takes a blink with it
      if (Math.hypot(this.#to[0] - from[0], this.#to[1] - from[1]) > 0.22 && this.#chance() < 0.5) this.#next = Math.min(this.#next, t);
    }
    this.#met = !!s.look;
    const k = 1 - Math.exp(-dt * 45);
    this.#eye = this.#eye.map((e, i) => e + (this.#to[i] - e) * k);
    m[MOOD.aside] = clamp(this.#eye[0] / ASIDE, -1.5, 1.5);
    m[MOOD.down] = clamp(this.#eye[1] / DOWN, -0.6, 1);
    // a blink: shut in six hundredths of a second, open again more slowly; now and then two in a row; more often in rain
    if (this.#blink < 0 && t > this.#next) this.#blink = 0;
    let shut = 0;
    if (this.#blink >= 0) {
      const b = (this.#blink += dt);
      shut = sstep(0, 0.07, b) * (1 - sstep(0.1, 0.27, b));
      if (b > 0.27) {
        this.#blink = -1;
        this.#again = !this.#again && this.#chance() < 0.15;
        this.#next = t + (this.#again ? 0.08 : (1.4 + this.#chance() * 4.5) * (1 - 0.45 * s.harsh));
      }
    }
    const drift = (speed: number, of: number) => vnoise(t * speed, of, 4.4),
      squint = 0.3 * s.harsh + 0.05 * Math.max(0, drift(0.3, 1.1)) + 0.12 * this.#smile;
    // looking down the lids are part of the way already
    m[MOOD.blink] = Math.max(squint, shut * (1 - 0.4 * Math.max(0, m[MOOD.down])));
    this.#smile += (s.glad - this.#smile) * (1 - Math.exp(-dt * 2.2));
    m[MOOD.smile] = clamp(0.75 * this.#smile + 0.14 * Math.max(0, drift(0.13, 2.2)), 0, 1);
    m[MOOD.brows] = clamp(0.35 * Math.max(0, drift(0.35, 3.3)) + 0.3 * this.#smile - 0.6 * Math.min(0, this.#eye[1]) - 0.3 * s.harsh, 0, 1);
    m[MOOD.frown] = clamp(0.55 * s.harsh + 0.25 * Math.max(0, drift(0.21, 5.5)) - 0.4 * this.#smile, 0, 1);
    m[MOOD.open] = clamp(0.05 * Math.max(0, drift(0.27, 6.6)) + s.breath * (0.3 + 0.12 * Math.sin(t * 7)), 0, 1);
    m[MOOD.round] = 0.06 * Math.max(0, drift(0.17, 7.7));
  }
}
