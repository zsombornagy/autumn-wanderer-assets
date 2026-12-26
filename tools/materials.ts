// Packs the scanned materials: downloads the originals (all CC0) into .cache/, and writes two images for each into assets/materials/:
//   <name>.webp       the colour, as the square root of the linear colour, brought to the average given below
//   <name>-data.webp  grey, six squares in 3 x 2: normal x, normal y (both pointing the way u and v grow), roughness / occlusion, height, -
//                     (grey, because the colour of a WebP is stored at half resolution and would blur the normals)
// Use: node tools/materials.ts [name ...]   (all without names)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataUrl, withPage } from './images.ts';

/** Side of a packed material */
const SIZE = 1024;
interface Scan {
  /** ph: polyhaven.com, acg: ambientcg.com */
  from: 'ph' | 'acg';
  id: string;
  /** average linear colour to bring the scan to; without it, the scan's own colours stay. Materials tinted by the mesh are kept near grey */
  mean?: [number, number, number];
  /** how much of the scan's own colour is kept, 0 grey to 1 */
  colour?: number;
  /** contrast around the average, 1 as scanned */
  contrast?: number;
}
const SCANS: Record<string, Scan> = {
  soil: { from: 'ph', id: 'forrest_ground_01', mean: [0.105, 0.088, 0.05] },
  path: { from: 'ph', id: 'rocky_trail', mean: [0.2, 0.16, 0.118] },
  litter: { from: 'ph', id: 'leaves_forest_ground' },
  moss: { from: 'acg', id: 'Moss002', mean: [0.075, 0.092, 0.024] },
  pebble: { from: 'ph', id: 'ganges_river_pebbles', mean: [0.17, 0.155, 0.135] },
  rock: { from: 'ph', id: 'rock_face_03', mean: [0.2, 0.188, 0.168], colour: 0.6 },
  masonry: { from: 'ph', id: 'japanese_stone_wall', mean: [0.21, 0.2, 0.18] },
  cedar: { from: 'ph', id: 'japanese_cedar_bark', mean: [0.115, 0.09, 0.07] },
  maple: { from: 'ph', id: 'trident_maple_bark', mean: [0.125, 0.105, 0.085] },
  wood: { from: 'ph', id: 'weathered_planks', mean: [0.6, 0.585, 0.56], colour: 0.6 },
  thatch: { from: 'ph', id: 'reed_roof_04', mean: [0.4, 0.33, 0.23] },
  plaster: { from: 'ph', id: 'white_plaster_rough_01', mean: [0.84, 0.81, 0.75], colour: 0.5, contrast: 0.8 },
};

const cache = '.cache',
  out = 'assets/materials',
  get = (url: string, to: string) => {
    if (!existsSync(to)) execFileSync('curl', ['-sfL', '--retry', '3', '-A', 'asset-fetch/1.0', url, '-o', to]);
    return to;
  };
/** The five maps of a scan: colour, normal (y up), roughness, occlusion, height */
async function maps({ from, id }: Scan): Promise<string[]> {
  const dir = join(cache, id);
  mkdirSync(dir, { recursive: true });
  if (from === 'ph') {
    const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': 'asset-fetch/1.0' } })).json();
    return ['Diffuse', 'nor_gl', 'Rough', 'AO', 'Displacement'].map(k => get(files[k]['2k'].jpg.url, join(dir, `${k}.jpg`)));
  }
  if (!existsSync(join(dir, 'x')))
    execFileSync('unzip', ['-q', get(`https://ambientcg.com/get?file=${id}_2K-JPG.zip`, join(dir, 'x.zip')), '-d', join(dir, 'x')]);
  const all = readdirSync(join(dir, 'x'));
  return ['_Color', '_NormalGL', '_Roughness', '_AmbientOcclusion', '_Displacement'].map(k => {
    const f = all.find(a => a.includes(k));
    if (!f) throw new Error(`${id} has no ${k}`);
    return join(dir, 'x', f);
  });
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCANS);
mkdirSync(out, { recursive: true });
await withPage(async page => {
  for (const name of names) {
    const scan = SCANS[name];
    if (!scan) throw new Error(`no material ${name}: ${Object.keys(SCANS).join(', ')}`);
    const files = await maps(scan);
    const r = await page.evaluate(
      async ({ urls, S, mean, colour, contrast }) => {
        const read = async (url: string) => {
          const b = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: S, resizeHeight: S, resizeQuality: 'high' }),
            g = new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true })!;
          g.drawImage(b, 0, 0);
          return g.getImageData(0, 0, S, S).data;
        };
        const save = async (c: OffscreenCanvas, quality: number) => {
          const a = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
          let s = '';
          for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
          return btoa(s);
        };
        const [col, nor, rough, ao, high] = await Promise.all(urls.map(read)),
          n = S * S,
          lin = new Float32Array(n * 3),
          own = [0, 0, 0];
        for (let i = 0; i < n; i++)
          for (let k = 0; k < 3; k++) {
            const c = col[i * 4 + k] / 255;
            own[k] += (lin[i * 3 + k] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) / n;
          }
        const to = mean ?? own,
          grey = (own[0] + own[1] + own[2]) / 3,
          c = new OffscreenCanvas(S, S),
          g = c.getContext('2d')!,
          im = g.createImageData(S, S);
        for (let i = 0; i < n; i++) {
          const L = (lin[i * 3] + lin[i * 3 + 1] + lin[i * 3 + 2]) / 3 / grey;
          for (let k = 0; k < 3; k++) {
            // relative to its average, so any average can be asked for
            const x = L + (lin[i * 3 + k] / own[k] - L) * colour;
            im.data[i * 4 + k] = 255 * Math.sqrt(Math.min(Math.max(to[k] * (1 + (x - 1) * contrast), 0), 1)) + 0.5;
          }
          im.data[i * 4 + 3] = 255;
        }
        g.putImageData(im, 0, 0);
        // heights between the lowest and highest hundredth
        const hist = new Uint32Array(256);
        for (let i = 0; i < n; i++) hist[high[i * 4]]++;
        const at = (part: number) => {
          let sum = 0,
            k = 0;
          while (k < 255 && (sum += hist[k]) < part * n) k++;
          return k;
        };
        const lo = at(0.01),
          hi = Math.max(at(0.99), lo + 1),
          d = new OffscreenCanvas(S * 3, S * 2),
          dg = d.getContext('2d')!;
        const tile = (t: number, f: (i: number) => number) => {
          const x = dg.createImageData(S, S);
          for (let i = 0; i < n; i++) {
            x.data[i * 4] = x.data[i * 4 + 1] = x.data[i * 4 + 2] = f(i);
            x.data[i * 4 + 3] = 255;
          }
          dg.putImageData(x, (t % 3) * S, Math.floor(t / 3) * S);
        };
        tile(0, i => nor[i * 4]);
        tile(1, i => 255 - nor[i * 4 + 1]);
        tile(2, i => rough[i * 4]);
        tile(3, i => ao[i * 4]);
        tile(4, i => (255 * (high[i * 4] - lo)) / (hi - lo));
        return { own, color: await save(c, 0.86), data: await save(d, 0.72) };
      },
      { urls: files.map(dataUrl), S: SIZE, mean: scan.mean, colour: scan.colour ?? 1, contrast: scan.contrast ?? 1 },
    );
    const paths = [join(out, `${name}.webp`), join(out, `${name}-data.webp`)];
    writeFileSync(paths[0], Buffer.from(r.color, 'base64'));
    writeFileSync(paths[1], Buffer.from(r.data, 'base64'));
    console.log(
      name.padEnd(8),
      scan.id.padEnd(24),
      'own average',
      r.own.map(x => x.toFixed(3)).join(' '),
      ' kB',
      ...paths.map(p => Math.round(statSync(p).size / 1024)),
    );
  }
});
