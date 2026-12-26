// Packs the scanned materials: downloads the originals (all CC0) into .cache/, brings each to the average colour given below, and writes
// them into assets/materials/ (two images each, see scans.ts).
// Use: node tools/materials.ts [name ...]   (all without names)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { decode, withPage } from './images.ts';
import { ambientcg, pack, polyhaven, toLinear } from './scans.ts';

/** Side of a packed material */
const SIZE = 1024;
interface Scan {
  /** ph: polyhaven.com, acg: ambientcg.com */
  from: 'ph' | 'acg';
  id: string;
  /** average linear colour to bring the scan to; without it, the scan's own colours stay. Materials tinted by the mesh are kept near grey */
  mean?: [number, number, number];
  /** how much of the scan's shine to keep: single small leaves glint, but a carpet of them seen from standing height scatters the light */
  gloss?: number;
  /** how much of the scan's own colour is kept, 0 grey to 1 */
  colour?: number;
  /** contrast around the average, 1 as scanned */
  contrast?: number;
}
const SCANS: Record<string, Scan> = {
  soil: { from: 'ph', id: 'forrest_ground_01', mean: [0.105, 0.088, 0.05] },
  path: { from: 'ph', id: 'forest_ground_04', mean: [0.19, 0.148, 0.105] },
  litter: { from: 'ph', id: 'leaves_forest_ground', gloss: 0.5 },
  moss: { from: 'acg', id: 'Moss002', mean: [0.075, 0.092, 0.024], gloss: 0.15 },
  pebble: { from: 'ph', id: 'ganges_river_pebbles', mean: [0.17, 0.155, 0.135] },
  rock: { from: 'ph', id: 'rock_face_03', mean: [0.2, 0.188, 0.168], colour: 0.6 },
  masonry: { from: 'ph', id: 'japanese_stone_wall', mean: [0.21, 0.2, 0.18] },
  cedar: { from: 'ph', id: 'japanese_cedar_bark', mean: [0.115, 0.09, 0.07], contrast: 1.7 },
  maple: { from: 'ph', id: 'trident_maple_bark', mean: [0.125, 0.105, 0.085], contrast: 1.4 },
  wood: { from: 'ph', id: 'weathered_planks', mean: [0.6, 0.585, 0.56], colour: 0.6 },
  timber: { from: 'ph', id: 'rough_wood', mean: [0.6, 0.585, 0.56], colour: 0.35, contrast: 0.7 },
  thatch: { from: 'ph', id: 'reed_roof_04', mean: [0.4, 0.33, 0.23] },
  plaster: { from: 'ph', id: 'white_plaster_rough_01', mean: [0.84, 0.81, 0.75], colour: 0.5, contrast: 0.8 },
};

const out = 'assets/materials',
  names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCANS);
mkdirSync(out, { recursive: true });
await withPage(async page => {
  for (const name of names) {
    const scan = SCANS[name];
    if (!scan) throw new Error(`no material ${name}: ${Object.keys(SCANS).join(', ')}`);
    const { from, id, colour = 1, contrast = 1 } = scan,
      S = SIZE,
      n = S * S,
      files =
        from === 'ph'
          ? await polyhaven(id, ['Diffuse', 'nor_gl', 'Rough', 'AO', 'Displacement'])
          : ambientcg(id, ['Color', 'NormalGL', 'Roughness', 'AmbientOcclusion', 'Displacement']),
      [col, nor, rough, ao, high] = await Promise.all(files.map(f => decode(page, f, S, S))),
      own = [0, 0, 0],
      hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) own[k] += toLinear[col[i * 4 + k]] / n;
      hist[high[i * 4]]++;
    }
    const to = scan.mean ?? own,
      // heights between the lowest and highest hundredth
      level = (part: number) => {
        let sum = 0,
          k = 0;
        while (k < 255 && (sum += hist[k]) < part * n) k++;
        return k;
      },
      lo = level(0.01),
      hi = Math.max(level(0.99), lo + 1);
    const kB = await pack(
      page,
      join(out, name),
      S,
      (i, k) => {
        // relative to its average, so any average can be asked for
        const own1 = (j: number) => toLinear[col[i * 4 + j]] / own[j],
          grey = (own1(0) + own1(1) + own1(2)) / 3;
        return to[k] * (1 + (grey + (own1(k) - grey) * colour - 1) * contrast);
      },
      [
        i => nor[i * 4],
        i => 255 - nor[i * 4 + 1],
        i => 255 - (255 - rough[i * 4]) * (scan.gloss ?? 1),
        i => ao[i * 4],
        i => (255 * (high[i * 4] - lo)) / (hi - lo),
      ],
    );
    console.log(name.padEnd(8), id.padEnd(24), 'own average', own.map(x => x.toFixed(3)).join(' '), ' kB', ...kB);
  }
});
