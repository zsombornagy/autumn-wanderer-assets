// Tries the messages of tools/playtest.ts: one that waits, one that arrives while playing, Enter and the button close them, and they stay closed.
// Use: node tools/mailtest.ts <out.png> [address]; it needs two open messages and sends a third
import { execFileSync } from 'node:child_process';
import { webkit } from 'playwright';
const [out = 'mail.png', at = 'http://127.0.0.1:8771/'] = process.argv.slice(2),
  b = await webkit.launch(),
  p = await b.newPage({ viewport: { width: 1280, height: 720 } }),
  n = () => p.locator('#mail article').count();
p.on('pageerror', x => console.log('error', x.message));
await p.goto(at);
await p.waitForSelector('#walk:visible', { timeout: 60000 });
console.log('in the menu', await n());
await p.click('#walk');
await p.waitForTimeout(800);
execFileSync('node', ['tools/playtest.ts', 'say', 'This one arrives while you walk.']);
await p.waitForTimeout(2500);
console.log('walking', await n());
await p.screenshot({ path: out });
await p.keyboard.press('Enter');
await p.waitForTimeout(1500);
console.log('after Enter', await n(), 'still walking', await p.evaluate(() => document.getElementById('intro')!.classList.contains('off')));
await p.locator('#mail button').last().click();
await p.waitForTimeout(1500);
console.log('after a click', await n());
await p.reload();
await p.waitForTimeout(1500);
console.log('after a reload', await n());
await p.locator('#mail button').first().click();
await p.waitForTimeout(500);
await b.close();
