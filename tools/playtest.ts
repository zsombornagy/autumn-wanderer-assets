// Playing on another machine (the host of this VM), with notes: serves a finished copy of the game to the local network and saves what the
// player notes with Tab in notes/, a picture, the frames around it and a text each, open until moved to notes/done/.
// Use: node tools/playtest.ts [port]     copies the built game and serves the copy (8770)
//      node tools/playtest.ts update     only renews the copy: a running server serves it at the next reload
//      node tools/playtest.ts say "text" [note]   shows the player a message in the game, until they close it; note: the name of a note it answers
// The copy keeps half-done edits away from the player. `npm run build` first
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watchFile, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..'),
  site = join(root, '.cache/playtest'),
  compare = join(root, '.cache/compare'),
  notes = join(root, 'notes'),
  letters = join(notes, 'messages.json');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.m4a': 'audio/mp4',
};

/** The site as the deploy lays it out: code in a folder named after the version, so a page never mixes two */
function copy() {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim(),
    changed = git('status', '--porcelain', '--', 'src', 'assets', 'index.html', 'style.css') !== '',
    version = git('rev-parse', '--short=7', 'HEAD') + (changed ? `x${Math.floor(Date.now() / 1000).toString(36)}` : ''),
    released = changed ? new Date().toISOString() : git('show', '-s', '--format=%cI', 'HEAD'),
    next = `${site}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(join(next, 'v', version), { recursive: true });
  for (const f of ['test.html', 'preview.jpg', 'assets']) cpSync(join(root, f), join(next, f), { recursive: true });
  for (const f of ['js', 'style.css']) cpSync(join(root, f), join(next, 'v', version, f), { recursive: true });
  const point = (s: string) =>
    s
      .replace(/(src|href)="(js\/main\.js|style\.css)"/g, `$1="v/${version}/$2"`)
      .replaceAll("'./js/", `'./v/${version}/js/`)
      .replace('<html lang="en">', `<html lang="en" data-notes data-released="${released}">`);
  const page = point(readFileSync(join(root, 'index.html'), 'utf8'));
  if (!page.includes('data-notes') || !page.includes(`v/${version}/js/main.js`)) throw new Error('index.html is not laid out as expected');
  writeFileSync(join(next, 'index.html'), page);
  writeFileSync(join(next, 'test.html'), point(readFileSync(join(root, 'test.html'), 'utf8')));
  if (existsSync(compare)) cpSync(compare, join(next, 'compare'), { recursive: true }); // the comparison page (tools/compare.ts)
  rmSync(site, { recursive: true, force: true });
  renameSync(next, site);
  console.log(`version ${version}`);
}

/** Writes a note; returns its name */
function save(body: string) {
  const { comment, picture, frames, about } = JSON.parse(body) as Record<string, unknown>;
  if (typeof comment !== 'string' || typeof picture !== 'string' || !about || typeof about !== 'object') throw new Error('not a note');
  const jpegs = [picture, frames]
    .filter(p => typeof p === 'string')
    .map(p => Buffer.from(p.replace(/^data:image\/jpeg;base64,/, ''), 'base64'));
  if (jpegs.some(j => j.readUInt16BE(0) !== 0xffd8)) throw new Error('the picture is not a JPEG');
  mkdirSync(notes, { recursive: true });
  const d = new Date(),
    two = (n: number) => String(n).padStart(2, '0'),
    stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  let name = stamp;
  for (let i = 2; existsSync(join(notes, `${name}.md`)); i++) name = `${stamp}-${i}`;
  const line = (s: unknown) => String(s).replace(/\s+/g, ' ').slice(0, 600),
    facts = Object.entries(about).map(([k, v]) => `- ${line(k)}: ${line(v)}`);
  const files = [`${name}.jpg`, `${name}-frames.jpg`].slice(0, jpegs.length);
  files.forEach((f, i) => writeFileSync(join(notes, f), jpegs[i]));
  writeFileSync(
    join(notes, `${name}.md`),
    `${comment || '(no comment)'}\n\n${files.map(f => `![](${f})`).join('\n')}\n\n${facts.join('\n')}\n`,
  );
  return name;
}

/** The messages to the player, oldest first (src/mail.ts shows the open ones) */
interface Message {
  id: string;
  time: number;
  text: string;
  note?: string;
  read?: string;
}
const messages = () => (existsSync(letters) ? (JSON.parse(readFileSync(letters, 'utf8')) as Message[]) : []);
function keep(all: Message[]) {
  mkdirSync(notes, { recursive: true });
  writeFileSync(`${letters}.next`, JSON.stringify(all, null, 1));
  renameSync(`${letters}.next`, letters);
}
function send(text: string, about?: string) {
  let note: string | undefined;
  if (about) {
    const file = [notes, join(notes, 'done')].map(d => join(d, `${about.replace(/\.md$/, '')}.md`)).find(existsSync);
    if (!file) throw new Error(`there is no note ${about}`);
    const first = readFileSync(file, 'utf8').split('\n')[0];
    note = first.length > 90 ? `${first.slice(0, 88)}…` : first;
  }
  const all = messages();
  keep([...all, { id: `${Date.now()}-${all.length}`, time: Date.now(), text, note }]);
}

if (process.argv[2] === 'update') copy();
else if (process.argv[2] === 'say') {
  if (!process.argv[3]) throw new Error('say what?');
  send(process.argv[3], process.argv[4]);
} else {
  const port = +(process.argv[2] ?? 8770),
    own = Object.values(networkInterfaces())
      .flat()
      .filter(a => a?.family === 'IPv4')
      .map(a => a!.address);
  copy();
  /** the pages that wait for messages */
  const players = new Set<ServerResponse>(),
    open = () => `data: ${JSON.stringify(messages().filter(m => !m.read))}\n\n`;
  watchFile(letters, { interval: 700 }, () => players.forEach(p => p.write(open())));
  createServer((q, r) => {
    const say = (code: number, text: string) => r.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);
    // only under its own address: no other website may reach it through a name that points here
    if (![...own, 'localhost'].some(h => q.headers.host === `${h}:${port}`)) return void say(403, 'unknown host');
    const path = decodeURIComponentSafe(new URL(q.url ?? '/', 'http://x').pathname);
    if (q.method === 'POST' && path === '/notes')
      return receive(q, say, body => {
        const name = save(body);
        console.log(`note ${name}`);
        return name;
      });
    if (q.method === 'POST' && path === '/messages/read')
      return receive(q, say, body => {
        const { id } = JSON.parse(body) as { id: unknown };
        keep(messages().map(m => (m.id === id ? { ...m, read: m.read ?? new Date().toISOString() } : m)));
        return 'closed';
      });
    if (q.method === 'GET' && path === '/messages') {
      r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      players.add(r);
      q.on('close', () => players.delete(r));
      return void r.write(open());
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return void say(405, 'no');
    const file = resolve(site, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    if (!file.startsWith(site + sep) || !existsSync(file) || !statSync(file).isFile()) return void say(404, 'not found');
    r.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    r.end(q.method === 'HEAD' ? undefined : readFileSync(file));
  }).listen(port, '0.0.0.0', () => {
    for (const a of own) console.log(`http://${a}:${port}`);
    console.log(`${existsSync(notes) ? readdirSync(notes).filter(f => f.endsWith('.md')).length : 0} open notes`);
  });
}
/** The body of a request, given to `use`, whose answer goes back */
function receive(q: IncomingMessage, say: (code: number, text: string) => void, use: (body: string) => string) {
  // a page from elsewhere cannot send this type without being asked for permission first, which is never given
  if (q.headers['content-type'] !== 'application/json') return void say(415, 'JSON only');
  const parts: Buffer[] = [];
  let size = 0;
  q.on('data', (b: Buffer) => {
    size += b.length;
    if (size > 4e7) q.destroy();
    else parts.push(b);
  });
  q.on('end', () => {
    try {
      say(200, use(Buffer.concat(parts).toString('utf8')));
    } catch (e) {
      say(400, e instanceof Error ? e.message : 'failed');
    }
  });
}
function decodeURIComponentSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return '/';
  }
}
