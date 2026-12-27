// The characters on the GPU: the wanderer (skinned body, a cheaper body for shadows, and the cape, whose vertices change every frame) and
// the people of the valley (the same body with or without the hat, simpler further away, each with its own bones and clothes)
import { simplify } from '../world/simplify.js';
import { Block, MESH, SKIN, type GPU, type Tex, type Textures, type Uniforms } from './gl.js';
import { dress, type Person, type PersonFiles } from './person.js';
import type { MeshData } from '../world/mesh.js';
import type { Character } from '../game/character.js';
import { WANDERER, seenFrom, type Outfit, type People } from '../game/people.js';
import type { Vec3 } from '../math.js';
import type { Quality } from '../quality.js';

interface Part {
  vao: WebGLVertexArrayObject;
  count: number;
  /** where the hair ends, and where the hat begins and ends, among the indices */
  hair: number;
  hat: number;
  kit: number;
}
/** One of the people in assets/people: their pictures, the skin and the atlas of hair, brows, lashes and eyes; and their meshes */
interface Look {
  pictures: { skinT: Tex; hairT: Tex; moodT: Tex };
  /** the scale of the expressions, m */
  most: number;
  near: Part;
  far: Part;
}
/** The people: simplified body meshes, used up to this distance from the camera, and beyond it; drawn up to MAX_DIST, shadows up to SHADOW_DIST */
const NEAR_CELL = 0.011,
  FAR_CELL = 0.024,
  FAR_HEAD = 0.012,
  /** the wanderer's own head and hands on a phone */ HERO_HEAD = 0.004,
  FAR = 18,
  MAX_DIST = 80,
  SHADOW_DIST = 45;

/** Garment colours and the face, as hero_fs and skin_vs read them */
const look = (o: Outfit, seen: number, mood: Float32Array, most: number): Uniforms => ({
  seen: ['1f', [seen]],
  mood0: ['4f', mood.subarray(0, 4)],
  mood1: ['4f', mood.subarray(4, 8)],
  most: ['1f', [most]],
  jacket: ['4f', [...o.jacket, 0]],
  pattern: ['4f', [...o.pattern, 0]],
  hakama: ['4f', [...o.hakama, 0]],
  sash: ['4f', [...o.sash, 0]],
  sash2: ['4f', [...o.sash2, 0]],
  scarf: ['4f', [...o.scarf, 0]],
  skin: ['4f', [...o.face.skin, o.face.age]],
  hair: ['4f', [...o.face.hair, o.face.style]],
  face: ['4f', [o.face.beard, o.face.brows, o.face.eyes, o.face.fem]],
  shape: ['4f', o.face.shape],
});

export class Characters {
  /** for test pictures: the cape taken off */
  bareBack = false;
  private hero!: { skin: Block; body: Part; shadow: Part; capeVAO: WebGLVertexArrayObject; capeB: WebGLBuffer; prevB: WebGLBuffer };
  private crowd!: { looks: Map<string, Look>; skins: Block[] };
  /** people drawn this frame */
  private seen: number[] = [];
  private people!: People;
  private pictures!: Look['pictures'];
  private wanderer!: Character;
  /** the scale of the wanderer's expressions, m */
  private most = 0;

  constructor(
    private readonly gpu: GPU,
    private readonly q: Quality,
  ) {
    const r = (n: string, vs: string, fs?: string) => gpu.program(n, { vs, fs });
    r('hero', 'skin_vs', 'hero_fs');
    r('cape', 'cape_vs', 'cloth_fs');
    r('shHero', 'sh_skin_vs');
    r('shCape', 'sh_cape_vs');
    r('npc', 'skin_vs', 'hero_fs');
    r('shNpc', 'sh_skin_vs');
  }
  /** wanderer: the player's character; mesh: the skinned body (buildBody); people: who walks the valley; cast: the
   *  files of the wanderer and of everyone in LOOKS */
  init(wanderer: Character, mesh: MeshData, people: People, cast: Map<string, PersonFiles>) {
    this.wanderer = wanderer;
    const G = this.gpu,
      g = G.g,
      cape = this.wanderer.cape!,
      picture = (b: ImageBitmap) => {
        const t = G.image(b);
        G.mipmaps(t);
        b.close();
        return t;
      },
      pictures = (f: PersonFiles, p: Person) => ({ skinT: picture(f.skin), hairT: picture(f.hair), moodT: G.table(p.moods.data, 1024) }),
      self = cast.get('wanderer')!,
      own = dress(mesh, self.data);
    this.pictures = pictures(self, own);
    this.most = own.moods.most;
    /** the pieces of a person as one list of triangles, each piece simplified to cells of so many metres (0: not at all) */
    const part = (p: Person, from: WebGLBuffer, cell: (kind: Person['pieces'][number]['kind']) => number, strict = true): Part => {
      const lists = p.pieces.map(({ kind, indices }) => {
          const c = cell(kind);
          return c ? simplify(p.vertices, 12, indices, c, strict, strict && (kind === 'head' || kind === 'hair')) : indices;
        }),
        ix = new Uint32Array(lists.reduce((s, l) => s + l.length, 0)),
        starts: Partial<Record<Person['pieces'][number]['kind'], number>> = {};
      let at = 0;
      lists.forEach((l, i) => {
        starts[p.pieces[i].kind] ??= at;
        ix.set(l, at);
        at += l.length;
      });
      const vao = g.createVertexArray();
      g.bindVertexArray(vao);
      G.attributes(from, 48, SKIN);
      G.buffer('ELEMENT_ARRAY_BUFFER', ix);
      return { vao, count: ix.length, hair: p.pieces[0].kind === 'hair' ? lists[0].length : 0, hat: starts.hat!, kit: starts.kit! };
    };
    const ob = G.buffer('ARRAY_BUFFER', own.vertices),
      // the cloth stays whole: thinned out it would no longer lie clear of the collar and the skin under it
      body = part(own, ob, k => (k === 'cloth' || !this.q.heroCell ? 0 : k === 'head' || k === 'hair' ? HERO_HEAD : this.q.heroCell)),
      shadow = part(own, ob, () => this.q.heroShadowCell, false);
    const capeVAO = g.createVertexArray();
    g.bindVertexArray(capeVAO);
    const capeB = G.buffer('ARRAY_BUFFER', cape.vertices.byteLength, 'DYNAMIC_DRAW'),
      prevB = G.buffer('ARRAY_BUFFER', cape.previous.byteLength, 'DYNAMIC_DRAW');
    G.attributes(capeB, 40, MESH);
    G.attributes(prevB, 16, [[4, 4]]);
    G.buffer('ELEMENT_ARRAY_BUFFER', cape.indices);
    this.hero = { skin: new Block(G, 'Skin', 1), body, shadow, capeVAO, capeB, prevB };
    this.people = people;
    const looks = new Map<string, Look>();
    for (const [name, files] of cast) {
      if (name === 'wanderer') continue;
      const p = dress(mesh, files.data),
        b = G.buffer('ARRAY_BUFFER', p.vertices);
      looks.set(name, {
        pictures: pictures(files, p),
        most: p.moods.most,
        near: part(p, b, k => (k === 'body' || k === 'hat' ? NEAR_CELL : 0)),
        far: part(p, b, k => (k === 'head' || k === 'hair' ? FAR_HEAD : FAR_CELL)),
      });
    }
    this.crowd = { looks, skins: people.walkers.map(() => new Block(G, 'Skin', 1)) };
    g.bindVertexArray(null);
  }
  /** Bones and cape of this frame, and the bones of the people near the camera and in view */
  upload(cam: Vec3, fwd: Vec3) {
    const g = this.gpu.g,
      h = this.hero,
      { skin, cape } = this.wanderer;
    h.skin.f.set(skin);
    h.skin.upload();
    if (cape) {
      g.bindBuffer(g.ARRAY_BUFFER, h.capeB);
      g.bufferSubData(g.ARRAY_BUFFER, 0, cape.vertices);
      g.bindBuffer(g.ARRAY_BUFFER, h.prevB);
      g.bufferSubData(g.ARRAY_BUFFER, 0, cape.previous);
    }
    this.seen = [];
    this.people.walkers.forEach((w, k) => {
      if (!w.near) return;
      const p = w.body.pos,
        d = [p[0] - cam[0], p[1] + 0.9 - cam[1], p[2] - cam[2]],
        l = Math.hypot(d[0], d[1], d[2]);
      if (l > MAX_DIST || (l > 3 && (d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]) / l < 0.35)) return;
      this.crowd.skins[k].f.set(w.body.skin);
      this.crowd.skins[k].upload();
      this.seen.push(k);
    });
  }
  draw(shared: Textures, cam: Vec3) {
    const G = this.gpu,
      g = G.g,
      h = this.hero;
    h.skin.bind();
    G.use('hero', { ...shared, ...this.pictures }, look(WANDERER, seenFrom(cam, this.wanderer.pos), this.wanderer.face.mood, this.most)); // gone rather than seen from inside, in a tight corner
    this.#part(h.body);
    G.use('cape', shared, { worn: ['1f', seenFrom(cam, this.wanderer.pos)] });
    this.#cape();
    for (const k of this.seen) {
      const w = this.people.walkers[k],
        p = w.body.pos;
      const l = this.crowd.looks.get(w.looks)!;
      G.use('npc', { ...shared, ...l.pictures }, look(w.outfit, seenFrom(cam, p), w.body.face.mood, l.most));
      this.#person(k, Math.hypot(p[0] - cam[0], p[2] - cam[2]) > FAR);
    }
    g.bindVertexArray(null);
  }
  /** The wanderer into the first three cascades, the people only into the nearer two */
  drawShadow(c: number, vp: Uniforms, cam: Vec3) {
    const G = this.gpu,
      h = this.hero;
    if (c < 3) {
      h.skin.bind();
      G.use('shHero', {}, vp);
      this.#part(h.shadow);
      G.use('shCape', {}, vp);
      this.#cape();
    }
    if (c < 2) {
      for (const k of this.seen) {
        const p = this.people.walkers[k].body.pos;
        if (Math.hypot(p[0] - cam[0], p[2] - cam[2]) < SHADOW_DIST) {
          const f = this.people.walkers[k].outfit.face;
          G.use('shNpc', {}, { ...vp, hair: ['4f', [...f.hair, f.style]] });
          this.#person(k, true);
        }
      }
    }
  }
  #part(p: Part, from = 0, to = p.count) {
    const g = this.gpu.g;
    g.bindVertexArray(p.vao);
    g.drawElements(g.TRIANGLES, to - from, g.UNSIGNED_INT, from * 4);
  }
  #cape() {
    if (this.bareBack) return;
    const g = this.gpu.g;
    const { open, spread, indices } = this.wanderer.cape!,
      from = open > 0 ? 0 : spread, // rolled up, only the roll
      to = open < 1 ? indices.length : spread;
    g.bindVertexArray(this.hero.capeVAO);
    g.drawElements(g.TRIANGLES, to - from, g.UNSIGNED_INT, from * 4);
  }
  #person(k: number, far: boolean) {
    const { outfit, looks } = this.people.walkers[k],
      p = this.crowd.looks.get(looks)![far ? 'far' : 'near'];
    this.crowd.skins[k].bind();
    this.#part(p, outfit.face.style === 1 ? p.hair : 0, outfit.hat ? p.kit : p.hat);
  }
}
