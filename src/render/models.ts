// Scanned shapes: reads assets/models/<name>.bin (written by tools/models.ts) into the 40-byte vertices the shaders know.
// The file: length of the header, the header (JSON: a Part per object), then per object and level of detail the vertices (14 bytes:
// position as shares of the box, normal, texture coordinates) and the indices (16 bits)
import { rgba, type MeshData } from '../world/mesh.js';

interface Part {
  name?: string;
  lo: number[];
  size: number[];
  /** detailed, simple: number of vertices and of indices */
  lods: [number, number][];
}
/** How a scan is drawn: its material and flags; leaves: a plant, lit as a soft mass rather than as single leaves */
export interface Look {
  mat: number;
  leaves?: boolean;
}

/** named: called with every object of the file, detailed, and what it is called */
export async function loadShapes(
  name: string,
  { mat, leaves }: Look,
  named?: (part: string, shape: MeshData) => void,
): Promise<MeshData[][]> {
  const r = await fetch(`assets/models/${name}.bin`);
  if (!r.ok) throw new Error(`assets/models/${name}.bin: ${r.status}`);
  const b = await r.arrayBuffer(),
    d = new DataView(b),
    head = d.getUint32(0, true),
    parts = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, head))) as Part[];
  let at = 4 + head;
  const shapes = parts.map(({ lo, size, lods }) =>
    lods.map(([n, m]) => {
      const vertices = new Float32Array(n * 10),
        u = new Uint32Array(vertices.buffer),
        indices = new Uint32Array(m);
      let radius = 0;
      for (let i = 0; i < n; i++, at += 14) {
        const v = i * 10;
        for (let k = 0; k < 3; k++) {
          vertices[v + k] = lo[k] + (d.getUint16(at + k * 2, true) / 65535) * size[k];
          vertices[v + 3 + k] = d.getInt8(at + 6 + k) / 127;
        }
        for (let k = 0; k < 2; k++) vertices[v + 6 + k] = d.getInt16(at + 10 + k * 2, true) / 16384;
        let ao = 1;
        if (leaves) {
          // both sides of a frond are lit alike, mostly from above; darker down in the middle
          const s = vertices[v + 4] < 0 ? -1 : 1,
            q = [vertices[v + 3] * s * 0.6, vertices[v + 4] * s * 0.6 + 0.6, vertices[v + 5] * s * 0.6],
            l = Math.hypot(q[0], q[1], q[2]);
          vertices.set(
            q.map(x => x / l),
            v + 3,
          );
          ao = 0.45 + 0.55 * Math.min((vertices[v + 1] - lo[1]) / (size[1] * 0.6), 1);
        }
        u[v + 8] = rgba([1, 1, 1], ao);
        u[v + 9] = mat;
        radius = Math.max(radius, Math.hypot(vertices[v], vertices[v + 1], vertices[v + 2]));
      }
      for (let i = 0; i < m; i++, at += 2) indices[i] = d.getUint16(at, true);
      return { vertices, indices, radius };
    }),
  );
  if (named) parts.forEach((p, k) => named(p.name!, shapes[k][0]));
  return shapes;
}
