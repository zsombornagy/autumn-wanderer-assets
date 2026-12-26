// Shared by the asset packers: downloading CC0 scans, and the two images each packed texture becomes:
//   <name>.webp       the colour, as the square root of the linear colour
//   <name>-data.webp  grey, five squares in 3 x 2: normal x, normal y (pointing the way u and v grow), roughness, occlusion / height
//                     (grey, because the colour of a WebP is stored at half resolution and would blur the normals)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { webp } from './images.ts';

export const CACHE = '.cache';
export function download(url: string, to: string) {
  if (!existsSync(to)) execFileSync('curl', ['-sfL', '--retry', '3', '-A', 'asset-fetch/1.0', url, '-o', to]);
  return to;
}
/** The maps of an ambientcg.com asset, found by their endings (Color, NormalGL, Opacity ...) */
export function ambientcg(id: string, maps: string[], res = '2K'): string[] {
  const dir = join(CACHE, id),
    x = join(dir, res === '2K' ? 'x' : res);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(x)) execFileSync('unzip', ['-q', download(`https://ambientcg.com/get?file=${id}_${res}-JPG.zip`, `${x}.zip`), '-d', x]);
  const all = readdirSync(x);
  return maps.map(k => {
    const f = all.find(a => a.includes(`_${k}.`));
    if (!f) throw new Error(`${id} has no ${k}`);
    return join(x, f);
  });
}
/** The maps of a polyhaven.com texture (Diffuse, nor_gl, Rough, AO, Displacement ...) */
export async function polyhaven(id: string, maps: string[], res = '2k'): Promise<string[]> {
  const dir = join(CACHE, id);
  mkdirSync(dir, { recursive: true });
  const to = maps.map(k => join(dir, `${k}.jpg`));
  if (!to.every(existsSync)) {
    const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': 'asset-fetch/1.0' } })).json();
    maps.forEach((k, i) => download(files[k][res].jpg.url, to[i]));
  }
  return to;
}

/** A polyhaven.com model: its glTF, and its maps by kind (diff, nor_gl, rough or arm, and Alpha where it has one) */
export async function polyhavenModel(id: string): Promise<{ gltf: string; maps: Record<string, string> }> {
  const dir = join(CACHE, 'models', id),
    listing = join(dir, 'files.json');
  mkdirSync(join(dir, 'textures'), { recursive: true });
  download(`https://api.polyhaven.com/files/${id}`, listing);
  const files = JSON.parse(readFileSync(listing, 'utf8')),
    { url, include } = files.gltf['1k'].gltf,
    maps: Record<string, string> = {};
  for (const [name, f] of Object.entries<{ url: string }>(include)) {
    if (name.includes('..') || name.startsWith('/')) throw new Error(`${id}: ${name}`);
    const to = download(f.url, join(dir, name)),
      kind = name.match(/_(diff|nor_gl|rough|arm)_1k/)?.[1];
    if (kind) maps[kind] = to;
  }
  if (files.Alpha) maps.alpha = download(files.Alpha['1k'].jpg.url, join(dir, 'textures/alpha.jpg'));
  return { gltf: download(url, join(dir, `${id}.gltf`)), maps };
}

export const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
/** Writes the two images. colour(pixel, channel): linear, 0 to 1; data: the five squares, 0 to 255 */
export async function pack(page: Page, path: string, S: number, colour: (i: number, k: number) => number, data: ((i: number) => number)[]) {
  const n = S * S,
    c = new Uint8Array(n * 4).fill(255),
    W = S * 3,
    d = new Uint8Array(W * S * 2 * 4).fill(255);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[i * 4 + k] = 255 * Math.sqrt(Math.min(Math.max(colour(i, k), 0), 1)) + 0.5;
  data.forEach((f, t) => {
    const at = Math.floor(t / 3) * S * W + (t % 3) * S;
    for (let i = 0; i < n; i++) {
      const j = (at + Math.floor(i / S) * W + (i % S)) * 4;
      d[j] = d[j + 1] = d[j + 2] = Math.min(Math.max(f(i), 0), 255) + 0.5;
    }
  });
  const files = [`${path}.webp`, `${path}-data.webp`];
  writeFileSync(files[0], await webp(page, c, S, S, 0.86));
  writeFileSync(files[1], await webp(page, d, W, S * 2, 0.72));
  return files.map(f => Math.round(statSync(f).size / 1024));
}
