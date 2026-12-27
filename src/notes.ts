// Notes while playing: Tab takes a picture of the game as it is, pauses it, and asks what is wrong or could be better. Saved, the note and the
// picture land in the project's notes/ folder. The last second or two is kept as well, to go back to a moment that is over: see film(). Only there when the game is served by tools/playtest.ts, which marks the page and takes the notes

/** What a note says about the moment besides the comment: where, when, and a link to the same view */
export type About = Record<string, string>;
/** A frame that was shown: its picture, when it was, and what a note would say about it */
interface Shot {
  picture: HTMLCanvasElement;
  at: number;
  about: About;
}
/** How many frames are kept, at most how wide, and how many of them go with a note */
const KEPT = 80,
  WIDE = 1600,
  STRIP = { columns: 4, rows: 3, width: 640 };

export class Notes {
  /** the page came from tools/playtest.ts, which takes notes */
  static readonly on = 'notes' in document.documentElement.dataset;
  /** the key was pressed: a picture is taken after the next frame is drawn */
  wanted = false;
  /** what each note says besides, about the seconds before it */
  besides: About = {};
  private readonly dialog = document.createElement('dialog');
  private readonly picture = document.createElement('canvas');
  private readonly comment = document.createElement('textarea');
  private readonly status = document.createElement('span');
  private readonly save = document.createElement('button');
  private readonly clean = document.createElement('canvas');
  private readonly slider = document.createElement('input');
  private readonly play = document.createElement('button');
  private readonly when = document.createElement('output');
  /** the frames before this one, oldest first */
  private film_: Shot[] = [];
  /** the frame that is looked at: an index into film_, the last one the moment the key was pressed */
  private frame = 0;
  private playing = 0;
  /** a magnifying glass at the mouse, to point at a detail exactly */
  private readonly lens = document.createElement('canvas');
  /** in widths of the picture: the frames before the last are smaller */
  private rings: [x: number, y: number, r: number][] = [];

  constructor(private readonly closed: (saved: boolean) => void) {
    const { dialog, picture, comment, status, save } = this,
      row = document.createElement('div'),
      reel = document.createElement('div'),
      cancel = document.createElement('button');
    dialog.id = 'note';
    dialog.setAttribute('aria-label', 'A note on this view');
    comment.placeholder = 'What is wrong here, or what could be better?';
    comment.rows = 2;
    save.textContent = 'Save';
    cancel.textContent = 'Cancel';
    cancel.className = 'quiet';
    save.onclick = () => void this.#save();
    cancel.onclick = () => this.#close(false);
    row.append(comment, save, cancel);
    const { slider, play, when } = this;
    slider.type = 'range';
    slider.min = '0';
    slider.setAttribute('aria-label', 'Frame');
    slider.oninput = () => this.#show(+slider.value);
    play.textContent = 'Play slowly';
    play.className = 'quiet';
    play.onclick = () => this.#play(!this.playing);
    reel.append(play, slider, when);
    this.lens.className = 'lens';
    this.lens.hidden = true;
    dialog.append(picture, reel, row, status, this.lens);
    document.body.append(dialog);
    // a click puts a ring around something, a drag a larger one; a click in a ring takes it away
    let drag: [x: number, y: number, r: number] | null = null;
    const at = (e: MouseEvent): [number, number] => {
      const b = picture.getBoundingClientRect();
      return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.width];
    };
    picture.onpointerdown = e => {
      e.preventDefault(); // the comment keeps the keyboard
      if (e.button) return;
      this.#play(false);
      const [x, y] = at(e),
        in_ = this.rings.findIndex(([a, c, r]) => Math.hypot(a - x, c - y) < r);
      if (in_ >= 0) this.rings.splice(in_, 1);
      else {
        picture.setPointerCapture(e.pointerId);
        this.rings.push((drag = [x, y, RING]));
      }
      this.#draw();
      this.#magnify(e, x, y);
    };
    picture.onpointermove = e => {
      const [x, y] = at(e);
      if (drag) {
        drag[2] = Math.max(RING, Math.hypot(x - drag[0], y - drag[1]));
        this.#draw();
      }
      this.#magnify(e, x, y);
    };
    picture.onpointerup = picture.onpointercancel = () => (drag = null);
    picture.onpointerleave = () => (this.lens.hidden = true);
    // the wheel goes through the frames too, one at a time however the wheel turns
    let turned = 0;
    picture.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        turned += Math.sign(e.deltaY || e.deltaX) * Math.min(Math.abs(e.deltaY || e.deltaX), 40);
        const by = Math.trunc(turned / 40);
        if (!by) return;
        turned -= by * 40;
        this.#play(false);
        this.#show(this.frame + by);
      },
      { passive: false },
    );
    // the key that opened it may still be held down: its repeats are not part of the comment
    let fresh = true;
    dialog.addEventListener('keyup', () => (fresh = false));
    dialog.addEventListener('close', () => (fresh = true));
    dialog.addEventListener('keydown', e => {
      if (fresh && e.repeat) e.preventDefault();
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void this.#save();
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target === comment && !comment.value) {
        // in a comment that has text the arrows belong to the text
        e.preventDefault();
        this.#play(false);
        this.#show(this.frame + (e.key === 'ArrowLeft' ? -1 : 1));
      }
    });
    dialog.addEventListener('cancel', e => {
      e.preventDefault();
      this.#close(false);
    });
  }

  get open() {
    return this.dialog.open;
  }

  /** Keeps the frame just drawn. A copy from one canvas to another, in the graphics memory: nothing is read back or compressed */
  film(view: HTMLCanvasElement, at: number, about: About) {
    const old = this.film_.length >= KEPT ? this.film_.shift()! : null,
      picture = old?.picture ?? document.createElement('canvas'),
      k = Math.min(1, WIDE / view.width);
    copy(view, picture, Math.round(view.width * k), Math.round(view.height * k));
    this.film_.push({ picture, at, about });
  }

  /** Lets go of the frames kept so far */
  forget() {
    if (!this.open) this.film_ = [];
  }

  /** Right after a frame is drawn, before the browser clears the canvas */
  take(view: HTMLCanvasElement, at: number, about: About) {
    this.wanted = false;
    this.rings = [];
    // this one in full size
    copy(view, this.clean, view.width, view.height);
    this.film_ = this.film_.filter(f => f.at < at);
    this.film_.push({ picture: this.clean, at, about });
    this.slider.max = `${this.film_.length - 1}`;
    this.#show(this.film_.length - 1);
    this.comment.value = '';
    this.status.textContent =
      'Slider, mouse wheel, or ← → before you type: earlier frames · Click to circle something, drag for a larger circle, click a circle to remove it · Ctrl or Cmd + Enter saves · Esc cancels';
    this.lens.hidden = true;
    this.dialog.showModal();
    this.comment.focus();
  }
  #show(k: number) {
    this.frame = Math.min(Math.max(k, 0), this.film_.length - 1);
    this.slider.value = `${this.frame}`;
    const before = this.film_.length - 1 - this.frame;
    this.when.textContent = before
      ? `${before} frame${before > 1 ? 's' : ''} earlier, ${((this.film_.at(-1)!.at - this.film_[this.frame].at) / 1000).toFixed(2)} s`
      : 'the last frame';
    this.lens.hidden = true;
    this.#draw();
  }
  /** Over and over at a quarter of the speed */
  #play(on: boolean) {
    clearTimeout(this.playing);
    this.playing = 0;
    this.play.textContent = on ? 'Stop' : 'Play slowly';
    if (!on || this.film_.length < 2) return;
    const next = () => {
      const k = (this.frame + 1) % this.film_.length;
      this.#show(k);
      const wait = k + 1 < this.film_.length ? (this.film_[k + 1].at - this.film_[k].at) * 4 : 800;
      this.playing = window.setTimeout(next, Math.min(Math.max(wait, 30), 800));
    };
    next();
  }

  #draw() {
    const from = this.film_[this.frame].picture,
      w = from.width;
    copy(from, this.picture, w, from.height);
    const c = this.picture.getContext('2d')!;
    for (const [width, colour] of [
      [5, 'rgb(0 0 0 / .55)'],
      [2.5, '#ff3b1f'],
    ] as const) {
      c.lineWidth = (width * w) / 1920;
      c.strokeStyle = colour;
      for (const [x, y, r] of this.rings) {
        c.beginPath();
        c.arc(x * w, y * w, r * w, 0, 7);
        c.stroke();
      }
    }
  }

  /** The glass shows what is under the mouse three times as large as on the screen, right where it is */
  #magnify(e: PointerEvent, x: number, y: number) {
    const { lens, picture } = this,
      size = Math.round(Math.min(innerWidth, innerHeight) * 0.32),
      dpr = devicePixelRatio || 1,
      shown = picture.getBoundingClientRect().width / picture.width,
      from = size / (3 * shown);
    x *= picture.width;
    y *= picture.width;
    lens.hidden = false;
    lens.width = lens.height = Math.round(size * dpr);
    lens.style.width = lens.style.height = `${size}px`;
    lens.style.left = `${e.clientX - size / 2}px`;
    lens.style.top = `${e.clientY - size / 2}px`;
    const c = lens.getContext('2d')!,
      mid = lens.width / 2;
    c.drawImage(picture, x - from / 2, y - from / 2, from, from, 0, 0, lens.width, lens.height);
    c.strokeStyle = 'rgb(255 255 255 / .8)';
    c.lineWidth = dpr;
    c.beginPath();
    for (const [a, b] of [
      [1, 0],
      [0, 1],
    ]) {
      c.moveTo(mid - 14 * dpr * a, mid - 14 * dpr * b);
      c.lineTo(mid + 14 * dpr * a, mid + 14 * dpr * b);
    }
    c.stroke();
  }

  /** The frames round the chosen one, small, in rows from the oldest: a movement says more than a moment */
  #strip() {
    const n = STRIP.columns * STRIP.rows,
      from = Math.max(0, Math.min(this.frame - Math.round(n * 0.6), this.film_.length - n)),
      shots = this.film_.slice(from, from + n),
      size = this.picture,
      h = Math.round((STRIP.width * size.height) / size.width),
      sheet = document.createElement('canvas');
    sheet.width = STRIP.width * STRIP.columns;
    sheet.height = h * Math.ceil(shots.length / STRIP.columns);
    const c = sheet.getContext('2d')!;
    shots.forEach((f, i) => c.drawImage(f.picture, (i % STRIP.columns) * STRIP.width, Math.floor(i / STRIP.columns) * h, STRIP.width, h));
    const ms = shots.map(f => Math.round(f.at - this.film_[this.frame].at));
    return { sheet: sheet.toDataURL('image/jpeg', 0.88), about: `${STRIP.columns} to a row, ms from the picture above: ${ms.join(' ')}` };
  }

  async #save() {
    if (this.save.disabled) return;
    this.#play(false);
    this.save.disabled = true;
    this.status.textContent = 'Saving';
    try {
      const picture = this.picture.toDataURL('image/jpeg', 0.95),
        strip = this.film_.length > 1 ? this.#strip() : null,
        w = this.picture.width,
        earlier = this.film_.length - 1 - this.frame,
        r = await fetch('notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            comment: this.comment.value.trim(),
            picture,
            frames: strip?.sheet,
            about: {
              ...this.film_[this.frame].about,
              ...(earlier ? { chosen: `${earlier} frames before Tab, ${this.when.textContent!.split(', ')[1]}` } : {}),
              ...(strip ? { frames: strip.about } : {}),
              ...this.besides,
              ...(this.rings.length
                ? { circled: this.rings.map(r => r.map(v => Math.round(v * w)).join(' ')).join(', ') + ' (x y radius)' }
                : {}),
            },
          }),
        });
      if (!r.ok) throw new Error(await r.text());
      this.#close(true);
    } catch (e) {
      // the comment stays, to try again
      this.status.textContent = `Not saved: ${e instanceof Error ? e.message : e}`;
    } finally {
      this.save.disabled = false;
    }
  }
  #close(saved: boolean) {
    this.#play(false);
    this.film_ = [];
    this.dialog.close();
    this.closed(saved);
  }
}
/** The smallest ring, in widths of the picture */
const RING = 0.012;
function copy(from: HTMLCanvasElement, to: HTMLCanvasElement, w: number, h: number) {
  if (to.width !== w || to.height !== h) {
    to.width = w;
    to.height = h;
  }
  to.getContext('2d', { alpha: false })!.drawImage(from, 0, 0, w, h);
}
