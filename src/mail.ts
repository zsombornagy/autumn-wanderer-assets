// Messages from whoever works on the game to the player, when it is served by tools/playtest.ts: cards at the top right, until they are closed. The
// server sends the list of open ones whenever it changes, and remembers which were closed
interface Message {
  id: string;
  /** when it was sent, ms */ time: number;
  text: string;
  /** the player's note that it answers, how it began */ note?: string;
}
export class Mail {
  #cards = new Map<string, HTMLElement>();

  constructor(private readonly box: HTMLElement) {
    box.hidden = false;
    new EventSource('messages').onmessage = e => this.#show(JSON.parse(e.data as string) as Message[]);
  }
  #show(open: Message[]) {
    for (const [id, card] of this.#cards)
      if (!open.some(m => m.id === id)) {
        card.remove();
        this.#cards.delete(id);
      }
    for (const m of open) {
      if (this.#cards.has(m.id)) continue;
      const card = document.createElement('article'),
        line = (tag: string, text: string, name = '') => {
          const e = card.appendChild(document.createElement(tag));
          e.textContent = text;
          e.className = name;
          return e;
        };
      line('time', new Date(m.time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }));
      if (m.note) line('q', m.note);
      line('p', m.text);
      line('button', 'Close', 'quiet').onclick = () => this.#close(m.id);
      this.box.append(card);
      this.#cards.set(m.id, card);
    }
  }
  /** Closes the message at the top; false if there is none */
  close() {
    const first = this.#cards.keys().next().value;
    if (first === undefined) return false;
    this.#close(first);
    return true;
  }
  #close(id: string) {
    this.#cards.get(id)?.remove();
    this.#cards.delete(id);
    // if this fails, the server still has it open and shows it again
    void fetch('messages/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(
      () => {},
    );
  }
}
