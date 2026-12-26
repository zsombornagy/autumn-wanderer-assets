// Tries the notes of tools/playtest.ts in both browsers: play, Tab, circle, type, save, play on, Esc. Use: node tools/notetest.ts <out> [address]; it leaves two notes
import { chromium, webkit } from 'playwright';
const out = process.argv[2] ?? 'note',
  at = process.argv[3] ?? 'http://127.0.0.1:8770/';
for (const [name, e] of [
  ['webkit', webkit],
  ['chromium', chromium],
] as const) {
  const b = await e.launch(name === 'chromium' ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('pageerror', x => console.log(name, 'error', x.message));
  p.on('console', m => m.type() === 'error' && console.log(name, m.text()));
  await p.goto(at);
  await p.waitForSelector('#walk:visible', { timeout: 120000 });
  await p.click('#walk');
  await p.waitForTimeout(1500);
  await p.keyboard.down('KeyW');
  await p.waitForTimeout(1500);
  const lock = await p.evaluate(() => !!document.pointerLockElement);
  await p.keyboard.down('Tab');
  await p.waitForSelector('#note[open]');
  await p.keyboard.down('Tab');
  await p.keyboard.up('Tab');
  await p.keyboard.up('KeyW');
  const pos = () => p.evaluate(() => (globalThis as any).wanderer.game.hero.pos.join());
  const a = await pos();
  const c = (await p.locator('#note canvas:not(.lens)').boundingBox())!;
  await p.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.6);
  // back five frames with the arrows, two more with the wheel, before typing
  for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowLeft');
  await p.mouse.wheel(0, -80);
  await p.waitForTimeout(200);
  console.log(
    name,
    'frame',
    await p.locator('#note output').textContent(),
    'of',
    1 + +(await p.locator('#note input').getAttribute('max'))!,
  );
  await p.keyboard.type(`test ${name}: kwasd 1 g m <b>x</b>`);
  await p.waitForTimeout(700);
  console.log(
    name,
    'locked',
    lock,
    'paused',
    a === (await pos()),
    'menu hidden',
    await p.evaluate(() => document.getElementById('intro')!.classList.contains('off')),
    'text',
    await p.inputValue('#note textarea'),
  );
  await p.screenshot({ path: `${out}-${name}.png` });
  await p.click('#note button:text-is("Save")');
  await p.waitForSelector('#note', { state: 'hidden' });
  await p.keyboard.down('KeyW');
  await p.waitForTimeout(1200);
  await p.keyboard.up('KeyW');
  console.log(
    name,
    'walks on',
    a !== (await pos()),
    'menu hidden',
    await p.evaluate(() => document.getElementById('intro')!.classList.contains('off')),
    'locked',
    await p.evaluate(() => !!document.pointerLockElement),
  );
  await p.keyboard.press('Tab');
  await p.waitForSelector('#note[open]');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log(name, 'esc closes', await p.locator('#note').isHidden());
  await b.close();
}
