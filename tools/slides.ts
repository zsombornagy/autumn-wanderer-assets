// Renders the pictures that phones get instead of the game (src/slides.ts), upright, into assets/slides, one after the other
//   npm run build && node tools/slides.ts [number ...]
import { execFile, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { SLIDES } from '../src/slides.ts';

const run = promisify(execFile),
  root = resolve(import.meta.dirname, '..'),
  only = process.argv.slice(2).map(Number),
  port = 8766,
  server = spawn('python3', [join(root, 'tools/serve.py'), String(port)], { stdio: ['ignore', 'pipe', 'ignore'] }),
  dir = mkdtempSync(join(tmpdir(), 'slides-'));
mkdirSync(join(root, 'assets/slides'), { recursive: true });
try {
  await new Promise((up, down) => {
    server.stdout.once('data', up);
    server.once('exit', () => down(new Error(`nothing serves port ${port}`)));
  });
  for (const [k, { view }] of SLIDES.entries()) {
    if (only.length && !only.includes(k + 1)) continue;
    const png = join(dir, 'x.png');
    await run('node', [
      join(root, 'tools/render.ts'),
      `http://127.0.0.1:${port}/test.html?${view}&size=1080x1620&scale=0.85`,
      png,
      '90',
      '1080',
      '1620',
    ]);
    await run('node', [join(root, 'tools/sheet.ts'), join(root, `assets/slides/${k + 1}.jpg`), '1', '1080', png]);
    console.log(k + 1, view);
  }
} finally {
  server.kill();
  rmSync(dir, { recursive: true });
}
