// The people made from scans and settled cloth (assets/people, packed by tools/people.ts): their meshes, in the 48-byte skinned vertices the
// shaders know, joined with what is still built by code (body.ts: trousers, sash, feet, scarf, hat and what hangs on the belt)
import { B, tucked } from '../game/body.js';
import { MOODS } from '../game/face.js';
import { MAT, TRIPLANAR, rgba, type MeshData } from '../world/mesh.js';

/** The parts of the body built by code that a person from assets/people replaces: jacket, sleeves, hands, head (hero_fs) */
const REPLACED = new Set([1, 2, 5, 7]);
export interface PersonFiles {
  data: ArrayBuffer;
  skin: ImageBitmap;
  hair: ImageBitmap;
}
async function get(name: string) {
  const r = await fetch(`assets/people/${name}`);
  if (!r.ok) throw new Error(`assets/people/${name}: ${r.status}`);
  return r;
}
const picture = async (name: string) =>
  createImageBitmap(await (await get(name)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
export async function loadPerson(name: string): Promise<PersonFiles> {
  const [data, skin, hair] = await Promise.all([
    get(`${name}.bin`).then(r => r.arrayBuffer()),
    picture(`${name}-skin.webp`),
    picture(`${name}-hair.webp`),
  ]);
  return { data, skin, hair };
}
/** A dressed person: one buffer of vertices, and the triangles of each piece in the order they are drawn: first the hair (which a shaved
 *  head leaves out), then body and clothes, last the hat and what only the wanderer carries */
export interface Person {
  vertices: Float32Array;
  /** the expressions: for each vertex that they move a row of 16 texels, position and normal of each mood; positions in shares of `most` m */
  moods: { rows: number; most: number; data: Uint8Array };
  pieces: { kind: 'hair' | 'body' | 'head' | 'cloth' | 'hat' | 'kit'; indices: Uint32Array }[];
}
const HEAD = new Set([9, 10, 11]),
  /** jacket, collar and under-collar: they go down into the sash */
  CLOTH = new Set([12, 13, 14]);
/** The code-built body with the parts of the file in place of its own */
export function dress(body: MeshData, data: ArrayBuffer): Person {
  const d = new DataView(data),
    head = d.getUint32(0, true),
    { lo, size, moods, parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, head))) as {
      lo: number[];
      size: number[];
      moods: { rows: number; most: number };
      parts: { part: number; vertices: number; indices: number }[];
    },
    from = body.vertices.length / 12,
    vertices = new Float32Array(body.vertices.length + parts.reduce((s, p) => s + p.vertices, 0) * 12),
    u = new Uint32Array(vertices.buffer),
    old = new Uint32Array(body.vertices.buffer, body.vertices.byteOffset, body.vertices.length),
    hat = body.hat ?? body.indices.length,
    kit = body.kit ?? body.indices.length,
    kept: number[] = [];
  u.set(old);
  for (let i = 0; i < hat; i += 3)
    if (!REPLACED.has(old[body.indices[i] * 12 + 9] >>> 16)) kept.push(body.indices[i], body.indices[i + 1], body.indices[i + 2]);
  const pieces: Person['pieces'] = [{ kind: 'body', indices: Uint32Array.from(kept) }];
  let at = 4 + head,
    v = from,
    haired = false;
  const white = rgba([1, 1, 1]);
  for (const p of parts) {
    const first = v;
    let indices = new Uint32Array(p.indices);
    for (let i = 0; i < p.vertices; i++, v++, at += 24) {
      const k = v * 12;
      for (let a = 0; a < 3; a++) {
        vertices[k + a] = lo[a] + (d.getUint16(at + a * 2, true) / 65535) * size[a];
        vertices[k + 3 + a] = d.getInt8(at + 6 + a) / 127;
      }
      for (let a = 0; a < 2; a++) vertices[k + 6 + a] = d.getInt16(at + 10 + a * 2, true) / 16384;
      u[k + 8] = HEAD.has(p.part) ? d.getUint16(at + 22, true) : white; // of the head it is the vertex's row among the moods, from 1
      u[k + 9] = (MAT.CLOTH | TRIPLANAR | (p.part << 16)) >>> 0;
      u[k + 10] = d.getUint32(at + 14, true);
      u[k + 11] = d.getUint32(at + 18, true);
      if (CLOTH.has(p.part) && vertices[k + 1] < 1.112) {
        let arms = 0;
        for (let b = 0; b < 4; b++) if (((u[k + 10] >>> (8 * b)) & 255) >= B.uarmL) arms += (u[k + 11] >>> (8 * b)) & 255;
        if (arms < 90) vertices.set(tucked(vertices.subarray(k, k + 3)), k);
      }
    }
    for (let i = 0; i < p.indices; i++, at += 4) indices[i] = first + d.getUint32(at, true);
    // the wrists' wraps were cut out of the whole skin by a plane that also takes a slice of the thigh beside them
    if (p.part === 15) indices = indices.filter((_, i) => [0, 1, 2].every(c => (u[indices[i - (i % 3) + c] * 12 + 10] & 255) >= B.uarmL));
    // the first of the parts cut out of strands is the hair of the head; brows and lashes follow
    if (p.part === 11 && !haired) {
      haired = true;
      pieces.unshift({ kind: 'hair', indices });
    } else pieces.push({ kind: HEAD.has(p.part) ? 'head' : 'cloth', indices });
  }
  pieces.push({ kind: 'hat', indices: body.indices.slice(hat, kit) }, { kind: 'kit', indices: body.indices.slice(kit) });
  return { vertices, pieces, moods: { ...moods, data: new Uint8Array(data, at, moods.rows * MOODS * 8) } };
}
