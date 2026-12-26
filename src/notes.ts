// Notes while playing: Tab takes a picture of the game as it is, pauses it, and asks what is wrong or could be better. Saved, the note and the
// picture land in the project's notes/ folder. Only there when the game is served by tools/playtest.ts, which marks the page and takes the notes

/** What a note says about the moment besides the comment: where, when, and a link to the same view */
export type About = Record<string, string>;

export class Notes {
  /** the page came from tools/playtest.ts, which takes notes */
  static readonly on = 'notes' in document.documentElement.dataset;
  /** the key was pressed: a picture is taken after the next frame is drawn */
  wanted = false;
  private readonly dialog = document.createElement('dialog');
  private readonly picture = document.createElement('canvas');
  private readonly comment = document.createElement('textarea');
  private readonly status = document.createElement('span');
  private readonly save = document.createElement('button');
  private readonly clean = document.createElement('canvas');
  /** a magnifying glass at the mouse, to point at a detail exactly */
  private readonly lens = document.createElement('canvas');
  private rings: [x: number, y: number, r: number][] = [];
  private about: About = {};

  constructor(private readonly closed: (saved: boolean) => void) {
    const { dialog, picture, comment, status, save } = this,
      row = document.createElement('div'),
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
    this.lens.className = 'lens';
    this.lens.hidden = true;
    dialog.append(picture, row, status, this.lens);
    document.body.append(dialog);
    // a click puts a ring around something, a drag a larger one; a click in a ring takes it away
    let drag: [x: number, y: number, r: number] | null = null;
    const at = (e: MouseEvent): [number, number] => {
      const b = picture.getBoundingClientRect();
      return [((e.clientX - b.left) / b.width) * picture.width, ((e.clientY - b.top) / b.height) * picture.height];
    };
    picture.onpointerdown = e => {
      e.preventDefault(); // the comment keeps the keyboard
      if (e.button) return;
      const [x, y] = at(e),
        in_ = this.rings.findIndex(([a, c, r]) => Math.hypot(a - x, c - y) < r);
      if (in_ >= 0) this.rings.splice(in_, 1);
      else {
        picture.setPointerCapture(e.pointerId);
        this.rings.push((drag = [x, y, this.#ring()]));
      }
      this.#draw();
      this.#magnify(e, x, y);
    };
    picture.onpointermove = e => {
      const [x, y] = at(e);
      if (drag) {
        drag[2] = Math.max(this.#ring(), Math.hypot(x - drag[0], y - drag[1]));
        this.#draw();
      }
      this.#magnify(e, x, y);
    };
    picture.onpointerup = picture.onpointercancel = () => (drag = null);
    picture.onpointerleave = () => (this.lens.hidden = true);
    // the key that opened it may still be held down: its repeats are not part of the comment
    let fresh = true;
    dialog.addEventListener('keyup', () => (fresh = false));
    dialog.addEventListener('close', () => (fresh = true));
    dialog.addEventListener('keydown', e => {
      if (fresh && e.repeat) e.preventDefault();
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void this.#save();
    });
    dialog.addEventListener('cancel', e => {
      e.preventDefault();
      this.#close(false);
    });
  }

  get open() {
    return this.dialog.open;
  }

  /** Right after a frame is drawn, before the browser clears the canvas */
  take(view: HTMLCanvasElement, about: About) {
    this.wanted = false;
    this.about = about;
    this.rings = [];
    this.clean.width = this.picture.width = view.width;
    this.clean.height = this.picture.height = view.height;
    this.clean.getContext('2d')!.drawImage(view, 0, 0);
    this.#draw();
    this.comment.value = '';
    this.status.textContent =
      'Click to circle something, drag for a larger circle, click a circle to remove it · Ctrl or Cmd + Enter saves · Esc cancels';
    this.lens.hidden = true;
    this.dialog.showModal();
    this.comment.focus();
  }

  #ring = () => this.picture.width * 0.012;
  #draw() {
    const c = this.picture.getContext('2d')!;
    c.drawImage(this.clean, 0, 0);
    for (const [width, colour] of [
      [5, 'rgb(0 0 0 / .55)'],
      [2.5, '#ff3b1f'],
    ] as const) {
      c.lineWidth = (width * this.picture.width) / 1920;
      c.strokeStyle = colour;
      for (const [x, y, r] of this.rings) {
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.stroke();
      }
    }
  }

  /** The glass shows what is under the mouse three times as large as on the screen, beside the mouse so that it hides nothing near it */
  #magnify(e: PointerEvent, x: number, y: number) {
    const { lens, picture } = this,
      size = Math.round(Math.min(innerWidth, innerHeight) * 0.32),
      dpr = devicePixelRatio || 1,
      shown = picture.getBoundingClientRect().width / picture.width,
      from = size / (3 * shown),
      gap = 28,
      right = e.clientX + gap + size < innerWidth,
      above = e.clientY - gap - size > 0;
    lens.hidden = false;
    lens.width = lens.height = Math.round(size * dpr);
    lens.style.width = lens.style.height = `${size}px`;
    lens.style.left = `${right ? e.clientX + gap : e.clientX - gap - size}px`;
    lens.style.top = `${above ? e.clientY - gap - size : Math.min(e.clientY + gap, innerHeight - size)}px`;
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

  async #save() {
    if (this.save.disabled) return;
    this.save.disabled = true;
    this.status.textContent = 'Saving';
    try {
      const picture = this.picture.toDataURL('image/jpeg', 0.95),
        r = await fetch('notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            comment: this.comment.value.trim(),
            picture,
            about: {
              ...this.about,
              ...(this.rings.length ? { circled: this.rings.map(r => r.map(Math.round).join(' ')).join(', ') + ' (x y radius)' } : {}),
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
    this.dialog.close();
    this.closed(saved);
  }
}
