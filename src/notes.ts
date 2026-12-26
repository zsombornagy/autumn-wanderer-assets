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
  private rings: [x: number, y: number][] = [];
  private about: About = {};

  constructor(private readonly closed: (saved: boolean) => void) {
    const { dialog, picture, comment, status, save } = this,
      row = document.createElement('div'),
      cancel = document.createElement('button');
    dialog.id = 'note';
    dialog.setAttribute('aria-label', 'A note on this view');
    comment.placeholder = 'What is wrong here, or what could be better?';
    comment.rows = 3;
    save.textContent = 'Save';
    cancel.textContent = 'Cancel';
    cancel.className = 'quiet';
    save.onclick = () => void this.#save();
    cancel.onclick = () => this.#close(false);
    row.append(save, cancel, status);
    dialog.append(picture, comment, row);
    document.body.append(dialog);
    // a click puts a ring around something, a click in a ring takes it away
    picture.onclick = e => {
      const b = picture.getBoundingClientRect(),
        x = ((e.clientX - b.left) / b.width) * picture.width,
        y = ((e.clientY - b.top) / b.height) * picture.height,
        at = this.rings.findIndex(([a, c]) => Math.hypot(a - x, c - y) < this.#ring());
      if (at < 0) this.rings.push([x, y]);
      else this.rings.splice(at, 1);
      this.#draw();
      comment.focus();
    };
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
    this.status.textContent = 'Click the picture to circle something';
    this.dialog.showModal();
    this.comment.focus();
  }

  #ring = () => this.picture.width * 0.03;
  #draw() {
    const c = this.picture.getContext('2d')!;
    c.drawImage(this.clean, 0, 0);
    for (const [width, colour] of [
      [8, 'rgb(0 0 0 / .55)'],
      [4, '#ff3b1f'],
    ] as const) {
      c.lineWidth = (width * this.picture.width) / 1920;
      c.strokeStyle = colour;
      for (const [x, y] of this.rings) {
        c.beginPath();
        c.arc(x, y, this.#ring(), 0, 7);
        c.stroke();
      }
    }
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
          body: JSON.stringify({ comment: this.comment.value.trim(), picture, about: this.about }),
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
