// The game itself, not test.html, at a place and time, for what depends on play: how the eye adapts, the weather coming and going.
// Prints the exposure and the mean brightness every second. Use: node tools/live.ts <out.png> <address> <x,z> <hour> <weather: 0 to 3> [seconds]
import { chromium, webkit } from 'playwright';
const [out, at, pos, hour, weather, seconds = '12'] = process.argv.slice(2),
  chrome = process.env.ENGINE === 'chromium',
  b = await (chrome ? chromium : webkit).launch(chrome ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}),
  p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const told = new Set<string>();
p.on('pageerror', x => !told.has(x.message) && told.add(x.message) && console.log('error', x.message));
await p.goto(at);
await p.waitForSelector('#walk:visible', { timeout: 120000 });
await p.click('#walk');
await p.evaluate(
  ([x, z, h, w]) => {
    const g = (globalThis as any).wanderer.game;
    g.hero.teleport(x, z, 0);
    g.rig.reset(g.hero.pos);
    g.env.setHour(h);
    g.env.setWeather(w);
  },
  [...pos.split(',').map(Number), +hour, +weather],
);
for (let s = 0; s < +seconds; s++) {
  await p.waitForTimeout(1000);
  console.log(
    s + 1,
    await p.evaluate(() => {
      const { game } = (globalThis as any).wanderer,
        r = game.renderer,
        g = r.gpu.g,
        px = new Float32Array(4),
        fb = g.createFramebuffer();
      g.bindFramebuffer(g.READ_FRAMEBUFFER, fb);
      g.framebufferTexture2D(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, r.post.exposure[r.frame & 1].t, 0);
      g.readPixels(0, 0, 1, 1, g.RGBA, g.FLOAT, px);
      g.deleteFramebuffer(fb);
      return `exposure ${px[0].toFixed(3)}, ${game.env.clock}, ${JSON.stringify(game.env.now)}`;
    }),
  );
}
await p.screenshot({ path: out });
await b.close();
