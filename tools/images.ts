// Shared by the image helpers: decodes images in a headless browser, so the tools need nothing beyond Playwright
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { chromium, type Page } from 'playwright';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
export const dataUrl = (path: string) =>
  `data:${TYPES[extname(path).toLowerCase()] ?? 'image/png'};base64,${readFileSync(path).toString('base64')}`;

/** Runs f with a blank page, closing the browser afterwards */
export async function withPage<T>(f: (page: Page) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    return await f(await browser.newPage());
  } finally {
    await browser.close();
  }
}

/** An image as RGBA bytes, scaled to w x h */
export async function decode(page: Page, path: string, w: number, h: number): Promise<Uint8Array> {
  const s = await page.evaluate(
    async ({ url, w, h }) => {
      const b = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }),
        g = new OffscreenCanvas(w, h).getContext('2d')!;
      g.drawImage(b, 0, 0);
      const a = g.getImageData(0, 0, w, h).data;
      let s = '';
      for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
      return btoa(s);
    },
    { url: dataUrl(path), w, h },
  );
  return Buffer.from(s, 'base64');
}
/** RGBA bytes as a WebP; quality 0 to 1 */
export async function webp(page: Page, data: Uint8Array, w: number, h: number, quality: number): Promise<Buffer> {
  const s = await page.evaluate(
    async ({ s, w, h, quality }) => {
      const c = new OffscreenCanvas(w, h),
        im = new ImageData(w, h);
      im.data.set(Uint8Array.from(atob(s), x => x.charCodeAt(0)));
      c.getContext('2d')!.putImageData(im, 0, 0);
      const a = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
      let t = '';
      for (let i = 0; i < a.length; i += 32768) t += String.fromCharCode(...a.subarray(i, i + 32768));
      return btoa(t);
    },
    { s: Buffer.from(data).toString('base64'), w, h, quality },
  );
  return Buffer.from(s, 'base64');
}
