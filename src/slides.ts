// What phones get instead of the game: this version needs far more memory than they allow a page, and iOS would end it without a word

/** Rendered by tools/slides.ts into assets/slides/1.jpg and on: what to see on them, and the view (parameters of test.html) */
export const SLIDES: { text: string; view: string }[] = [
  { text: 'On the way through the valley', view: 'frames=40&time=16.5&along=100&orbit=200,5,0.5,1.3' },
  { text: 'The cedar forest in the morning', view: 'frames=40&time=9&pos=80,140,0&orbit=160,4,0.5,1.3' },
  { text: 'The pagoda in the evening', view: 'frames=40&time=17&goto=6' },
  { text: 'The lake at dawn', view: 'frames=40&time=6.6&goto=2' },
  { text: 'A house in the village', view: 'frames=40&time=17&goto=3' },
  { text: 'The path at night', view: 'frames=40&time=22&along=150&orbit=170,5,0.8,1.3' },
];
const EACH = 6000;

/** Shows them behind the title, one fading into the next; a tap goes on, on the left side back */
export function showSlides(box: HTMLElement, caption: HTMLElement) {
  let at = -1,
    timer = 0;
  const pictures: HTMLImageElement[] = [],
    picture = (k: number) => {
      if (!pictures[k]) {
        const p = (pictures[k] = new Image());
        p.alt = SLIDES[k].text;
        p.src = `assets/slides/${k + 1}.jpg`;
        box.append(p);
      }
      return pictures[k];
    },
    go = async (step: number) => {
      const k = (at + step + SLIDES.length) % SLIDES.length,
        p = picture(k);
      at = k;
      clearTimeout(timer);
      await p.decode().catch(() => {}); // not loaded: the next one may be
      if (at !== k) return; // tapped on meanwhile
      pictures.forEach((o, i) => o.classList.toggle('on', i === k));
      caption.textContent = `${SLIDES[k].text} (${k + 1} of ${SLIDES.length})`;
      picture((k + 1) % SLIDES.length); // fetched ahead
      timer = window.setTimeout(() => void go(1), EACH);
    };
  // not click: iOS sends none for a tap on what is no button
  addEventListener('pointerup', e => {
    if (!(e.target as Element).closest('a, button')) void go(e.clientX < innerWidth / 3 ? -1 : 1);
  });
  box.hidden = false;
  void go(1);
}
