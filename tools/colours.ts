// Is our picture pale, or too yellow? Measures pictures in OKLab, where equal steps look equal:
//   node tools/colours.ts a.jpg b.jpg ...     these pictures
//   node tools/colours.ts                     all of the comparison page: ours, before, and the references (.cache/compare)
// light: how light the dark (10%), middle and light (90%) parts are, 0..100. colour: how colourful the darks, the middle and the lights are.
// Then the share of the picture (%) that is clearly green, blue, or red to yellow, and which way darks, middle and lights lean:
// first number + red / - green, second + yellow / - blue.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { webkit } from 'playwright';

type Row = Record<string, number | string>;
const dir = '.cache/compare',
  given = process.argv.slice(2),
  groups: Record<string, string[]> = {};
if (given.length) groups.pictures = given;
else {
  const ours = readdirSync(join(dir, 'ours')).map(f => join(dir, 'ours', f)),
    refs = [
      ...new Set(
        (JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')).scenes as { refs: { file: string; short: string }[] }[]).flatMap(s =>
          s.refs.map(r => (r.short.startsWith('Photo') ? 'p' : 'g') + join(dir, r.file)),
        ),
      ),
    ];
  groups.before = ours.filter(f => f.includes('-before'));
  groups.ours = ours.filter(f => !f.includes('-before'));
  groups.games = refs.filter(f => f[0] === 'g').map(f => f.slice(1));
  groups.photos = refs.filter(f => f[0] === 'p').map(f => f.slice(1));
}
const browser = await webkit.launch(),
  page = await browser.newPage(),
  measure = (file: string) =>
    page.evaluate(
      async src => {
        const i = new Image();
        i.src = src;
        await i.decode();
        const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }),
          g = c.getContext('2d')!;
        g.drawImage(i, 0, 0, 320, 180);
        const d = g.getImageData(0, 0, 320, 180).data,
          px: number[][] = [],
          lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        for (let k = 0; k < d.length; k += 4) {
          const [r, gr, b] = [lin(d[k]), lin(d[k + 1]), lin(d[k + 2])],
            l = Math.cbrt(0.4122 * r + 0.5363 * gr + 0.0815 * b),
            m = Math.cbrt(0.2119 * r + 0.6807 * gr + 0.1074 * b),
            s = Math.cbrt(0.0883 * r + 0.2817 * gr + 0.63 * b);
          px.push([21.05 * l + 79.36 * m - 0.41 * s, 197.8 * l - 242.86 * m + 45.06 * s, 2.59 * l + 78.28 * m - 80.87 * s]);
        }
        const L = px.map(p => p[0]).sort((a, b) => a - b),
          at = (q: number) => L[Math.floor(q * (L.length - 1))],
          mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length,
          out: Record<string, number> = { dark: at(0.1), middle: at(0.5), light: at(0.9) };
        const parts = { darks: [0, 35], mids: [35, 65], lights: [65, 101] };
        for (const [n, [lo, hi]] of Object.entries(parts)) {
          const p = px.filter(p => p[0] >= lo && p[0] < hi);
          out[`colour ${n}`] = p.length > 300 ? mean(p.map(p => Math.hypot(p[1], p[2]))) : NaN;
        }
        const share = (from: number, to: number) =>
          (100 *
            px.filter(p => Math.hypot(p[1], p[2]) > 2 && (h => h >= from && h < to)(((Math.atan2(p[2], p[1]) * 180) / Math.PI + 360) % 360))
              .length) /
          px.length;
        out['% green'] = share(105, 190);
        out['% blue'] = share(190, 310);
        out['% warm'] = share(0, 105) + share(310, 360);
        for (const [n, [lo, hi]] of Object.entries(parts)) {
          const p = px.filter(p => p[0] >= lo && p[0] < hi);
          out[`${n} r/g`] = p.length > 300 ? mean(p.map(p => p[1])) : NaN;
          out[`${n} y/b`] = p.length > 300 ? mean(p.map(p => p[2])) : NaN;
        }
        return out;
      },
      `data:image/${file.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`,
    );
const averages: Record<string, Row> = {};
for (const [name, files] of Object.entries(groups)) {
  const rows: Record<string, Row> = {},
    all: Record<string, number>[] = [];
  for (const f of files.filter(f => existsSync(f))) {
    const m = await measure(f);
    all.push(m);
    rows[basename(f)] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, +v.toFixed(1)]));
  }
  if (!all.length) continue;
  console.log(name);
  console.table(rows);
  averages[name] = Object.fromEntries(
    Object.keys(all[0]).map(k => {
      const v = all.map(m => m[k]).filter(x => !Number.isNaN(x));
      return [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)];
    }),
  );
}
console.log('on average');
console.table(averages);
await browser.close();
