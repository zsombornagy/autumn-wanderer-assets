// The comparison page: views of the game beside pictures of other games and photographs of such places, with what they tell us to change.
//   node tools/compare.ts [scene ...]   renders these scenes (or all) from tools/serve.py on 8765, fetches missing references, writes the page
//   node tools/compare.ts --reset ...   the same, and from now on compares with the pictures there were before this
//   node tools/compare.ts --page        only writes the page again, after a change to the texts below
// It is served by tools/playtest.ts at /compare/. The pictures stay in .cache/compare: those of other games are their makers' and are for
// comparing with only, so neither they nor the page may be committed or published. Here are only links to them.
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile),
  root = resolve(import.meta.dirname, '..'),
  out = join(root, '.cache/compare'),
  site = join(root, '.cache/playtest');

const REFS: Record<string, { short: string; who: string; page: string; url: string }> = {
  'got-06': {
    short: 'Tsushima',
    who: 'Ghost of Tsushima (official screenshot)',
    page: 'https://store.steampowered.com/app/2215430',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/ss_b94e296457324be29466facc1fd93a91b6189a9b.1920x1080.jpg',
  },
  'yot-01': {
    short: 'Yōtei',
    who: 'Ghost of Yōtei (official screenshot)',
    page: 'https://www.gematsu.com/gallery/ghost-of-yotei',
    url: 'https://www.gematsu.com/wp-content/uploads/2024/09/Ghost-of-Yotei_2024_09-24-24_002.jpg',
  },
  'ror-12': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/96f5fbfbc085c368914c07911b1fac0dbbcaddbb/ss_96f5fbfbc085c368914c07911b1fac0dbbcaddbb.1920x1080.jpg',
  },
  'got-07': {
    short: 'Tsushima',
    who: 'Ghost of Tsushima (official screenshot)',
    page: 'https://store.steampowered.com/app/2215430',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/ss_21d0dcbd4c37f7d3fadfafad3c6cd729d616ec7d.1920x1080.jpg',
  },
  p04: {
    short: 'Photo: maple leaves',
    who: 'Photo: Raita Futo from Tokyo, Japan, CC BY 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Komoro_Castle_Ruins_%E2%80%9DKAIKOEN%E2%80%9D_(51981560340).jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/Komoro_Castle_Ruins_%E2%80%9DKAIKOEN%E2%80%9D_%2851981560340%29.jpg/1280px-Komoro_Castle_Ruins_%E2%80%9DKAIKOEN%E2%80%9D_%2851981560340%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  'sek-04': {
    short: 'Sekiro',
    who: 'Sekiro (official screenshot)',
    page: 'https://store.steampowered.com/app/814380',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/814380/ss_1e6f5540866a5564d65df915c22fe1e57e336a6f.1920x1080.jpg',
  },
  'ror-11': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/ed7f382b8871ac43acc73b6feb5f9f769cd62b0d/ss_ed7f382b8871ac43acc73b6feb5f9f769cd62b0d.1920x1080.jpg',
  },
  'acs-02': {
    short: 'AC Shadows',
    who: "Assassin's Creed Shadows (official screenshot)",
    page: 'https://store.steampowered.com/app/3159330',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3159330/86653e3e54574cb65155452fa6657b7214a8d877/ss_86653e3e54574cb65155452fa6657b7214a8d877.1920x1080.jpg',
  },
  'acs-05': {
    short: 'AC Shadows',
    who: "Assassin's Creed Shadows (official screenshot)",
    page: 'https://store.steampowered.com/app/3159330',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3159330/3e587ce8e677f7381748fdc0a61e4938b76625ba/ss_3e587ce8e677f7381748fdc0a61e4938b76625ba.1920x1080.jpg',
  },
  p02: {
    short: 'Photo: autumn hills',
    who: 'Photo: Raita Futo from Tokyo, Japan, CC BY 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Autumn_colored_Japanese_Alps_(51831653236).jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/fe/Autumn_colored_Japanese_Alps_%2851831653236%29.jpg/1280px-Autumn_colored_Japanese_Alps_%2851831653236%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  p06: {
    short: 'Photo: mossy thatch',
    who: 'Photo: Ray Swi-hymn from Sijhih-Taipei, Taiwan, CC BY-SA 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:20171030_Shiragawaminka_2317_(25263677768).jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/10/20171030_Shiragawaminka_2317_%2825263677768%29.jpg/1280px-20171030_Shiragawaminka_2317_%2825263677768%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  p07: {
    short: 'Photo: mud walls',
    who: 'Photo: タクナワン, CC0',
    page: 'https://commons.wikimedia.org/wiki/File:Earthen_walls_of_traditional_Japanese_houses.jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/31/Earthen_walls_of_traditional_Japanese_houses.jpg/1280px-Earthen_walls_of_traditional_Japanese_houses.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  'acs-09': {
    short: 'AC Shadows',
    who: "Assassin's Creed Shadows (official screenshot)",
    page: 'https://store.steampowered.com/app/3159330',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3159330/e27b352af4e7c1fa74718671c52e865a41449182/ss_e27b352af4e7c1fa74718671c52e865a41449182.1920x1080.jpg',
  },
  p12: {
    short: 'Photo: Nikko cedars',
    who: 'Photo: Miguel Vieira from Redwood City, CA, USA, CC BY 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Cryptomeria_japonica_at_Nikk%C5%8D_T%C5%8Dsh%C5%8D-g%C5%AB.jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/Cryptomeria_japonica_at_Nikk%C5%8D_T%C5%8Dsh%C5%8D-g%C5%AB.jpg/1280px-Cryptomeria_japonica_at_Nikk%C5%8D_T%C5%8Dsh%C5%8D-g%C5%AB.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  p13: {
    short: 'Photo: cedar twigs',
    who: 'Photo: harum.koh, CC BY-SA 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Cryptomeria_japonica,_Kobe-shi,_Hyogo_Prefecture,_Japan_(16230326878).jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/04/Cryptomeria_japonica%2C_Kobe-shi%2C_Hyogo_Prefecture%2C_Japan_%2816230326878%29.jpg/1280px-Cryptomeria_japonica%2C_Kobe-shi%2C_Hyogo_Prefecture%2C_Japan_%2816230326878%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  'ror-08': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/c30c146666bd8909d8b2298fdb5a2457007524bc/ss_c30c146666bd8909d8b2298fdb5a2457007524bc.1920x1080.jpg',
  },
  'ror-04': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/3e021f24d2a46084f100669d51be16f9e1336fb5/ss_3e021f24d2a46084f100669d51be16f9e1336fb5.1920x1080.jpg',
  },
  'ror-03': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/ss_03614ccd324365fcff7fdb5d3883a12eed8237d6.1920x1080.jpg',
  },
  'ror-01': {
    short: 'Ronin',
    who: 'Rise of the Ronin (official screenshot)',
    page: 'https://store.steampowered.com/app/1340990',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1340990/ss_59dec0f568aec0dc45d3df8f25c23aa32a7a2bbb.1920x1080.jpg',
  },
  'got-01': {
    short: 'Tsushima',
    who: 'Ghost of Tsushima (official screenshot)',
    page: 'https://store.steampowered.com/app/2215430',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/ss_51eb1a47a41271abb0aa781de576f704d95b601b.1920x1080.jpg',
  },
  'got-02': {
    short: 'Tsushima',
    who: 'Ghost of Tsushima (official screenshot)',
    page: 'https://store.steampowered.com/app/2215430',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/ss_d60e16422fc1605181e0fedee3e2cfc1e02c750e.1920x1080.jpg',
  },
  p17: {
    short: 'Photo: dry grass',
    who: 'Photo: Raita Futo from Tokyo, Japan, CC BY 2.0',
    page: 'https://commons.wikimedia.org/wiki/File:Autumn_Wakayama_(51929773181).jpg',
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/93/Autumn_Wakayama_%2851929773181%29.jpg/1280px-Autumn_Wakayama_%2851929773181%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  'acs-06': {
    short: 'AC Shadows',
    who: "Assassin's Creed Shadows (official screenshot)",
    page: 'https://store.steampowered.com/app/3159330',
    url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3159330/81bbd04dae05b0a52dc62818dc5219abeb849f8d/ss_81bbd04dae05b0a52dc62818dc5219abeb849f8d.1920x1080.jpg',
  },
  'yot-02': {
    short: 'Yōtei',
    who: 'Ghost of Yōtei (official screenshot)',
    page: 'https://www.gematsu.com/gallery/ghost-of-yotei',
    url: 'https://www.gematsu.com/wp-content/uploads/2025/04/Ghost-of-Yotei_2025_04-23-25_006-1920x1080.jpg',
  },
};
/** What to change, most important first; done: when it is */
const TODO: { text: string; done?: boolean }[] = [
  { text: 'The look: shadows, colour, green, blue and mist are too strong on purpose. Turn each down in the game with K.' },
  {
    text: 'Things: a more detailed model for every prop. The farmhouse has its first (chest of drawers, table, travelling chest, basin, bowls, flask); next the yard, the washing, tools and jars, then the pagoda and the hall.',
  },
  {
    text: 'Cedars: real ones have full, rounded crowns that grow into each other. Ours are thin and spiky, with a lot of bare trunk and sky between them.',
  },
  {
    text: 'Low sun: their tree is one strong dark shape before the sun. Ours goes pale, and the glare washes out the middle of the picture.',
  },
  {
    text: 'The forest floor: bushes and saplings should fill the space between the ground and the crowns. We still go straight from grass to trunks.',
  },
  {
    text: 'The pagoda: darker, older wood in place of pale walls and red paint, so that its lamps stand out, and trees close enough to overlap it.',
  },
  {
    text: 'The farmhouses: thicker moss, the lower edge of the thatch cut straight and thick, and a yard of swept, pale, hard earth with the wild flowers further away.',
  },
  { text: 'Night: smoke and mist in the light of the lamps, for depth.' },
  { text: 'Fallen leaves: a red and gold carpet under every maple and ginkgo.', done: true },
  { text: 'Light and dark: deeper shadows and fuller colours by day.', done: true },
  { text: 'The ground beside the paths: ferns, low shrubs and half-buried stones.', done: true },
  { text: 'The valley: mist in banks, and thinner haze, so that dark ridges stand one behind the other.', done: true },
  { text: 'The farmhouses: earth-coloured walls, grey-brown thatch.', done: true },
  { text: 'The wanderer: a straw mantle, a bedroll with a gourd and spare sandals, a patched cape with a torn hem.', done: true },
  { text: 'The meadows: fine, close grass over old turf, no more single blades on bare soil.', done: true },
  { text: 'Indoors: the corners fall into shadow, away from the windows and lamps.', done: true },
  { text: 'The villagers: no two alike side by side, in clothes, age or the way they stand.', done: true },
  { text: 'The stone lanterns: amber paper behind a lattice, light only from the opening, moss in cushions.', done: true },
];
/** view: parameters of test.html */
const SCENES: { id: string; title: string; view: string; refs: string[]; seen: string[] }[] = [
  {
    id: 'maple',
    title: 'Low sun through maples',
    view: 'frames=40&time=16.8&sun=6,0.6',
    refs: ['got-07', 'ror-11', 'p04'],
    seen: [
      'The ground now has its red leaves on the left. Theirs reaches right across the picture and catches the low light, leaf by leaf.',
      'Their tree is one dark shape with the sun at its edge. The wanderer is dark against the light now, but the trees nearest the sun turn pale, and the glare hides the middle of the picture.',
    ],
  },
  {
    id: 'wanderer',
    title: 'The wanderer before the valley',
    view: 'frames=40&time=16.5&along=100&orbit=200,5,0.5,1.3',
    refs: ['got-06', 'yot-01', 'ror-12', 'yot-02'],
    seen: [
      'The outline can be recognised now: straw, a bedroll, a gourd, a torn hem. Theirs still have one long thing that breaks it, a sword or an instrument.',
      'They stand dark before a bright distance. Our red cape is nearly as bright as the meadow around it.',
    ],
  },
  {
    id: 'vista',
    title: 'The valley from above',
    view: 'frames=40&still&time=7.0&look=70,75,190,-120,25,-250,45',
    refs: ['acs-05', 'acs-02', 'got-02', 'p02'],
    seen: [
      'Mist lies in banks over the lake now, and the ridges stand one behind the other. Their darks are still darker and their lights lighter.',
      'They always have something dark and near in the picture: a rider, a rock, a branch. Ours starts at the far trees.',
    ],
  },
  {
    id: 'forest',
    title: 'In the forest',
    view: 'frames=40&still&time=8&cam=80,2.2,140,60,8,50',
    refs: ['ror-08', 'p12', 'p13'],
    seen: [
      'Real cedars have full, rounded crowns that grow into each other. Ours are layers of thin branches with sky and trunk between them.',
      'They have one bright opening and darkness all round it. Ours is lit nearly everywhere.',
    ],
  },
  {
    id: 'house',
    title: 'The farmhouse',
    view: 'frames=40&still&time=11&home=1,7,1.8,8,0,1.8,0,52',
    refs: ['p06', 'p07', 'acs-09'],
    seen: [
      'The walls and the thatch have the right colours now.',
      'The moss on a real old roof is thicker, brighter and in larger patches, and the lower edge of the thatch is cut straight and very thick.',
      'The ground before a real house is swept, pale and hard. Ours is dark, loose soil, with wild flowers a few steps from the door.',
    ],
  },
  {
    id: 'pagoda',
    title: 'The pagoda',
    view: 'frames=40&time=17&goto=6',
    refs: ['ror-04', 'acs-02'],
    seen: [
      'The lit windows glow now, but between pale walls and red paint. Their wood is nearly black, so every lamp stands out.',
      'Trees stand close to their buildings and overlap them. Ours stands by itself on bare ground.',
    ],
  },
  {
    id: 'autumn',
    title: 'Autumn colours',
    view: 'frames=40&time=9&pos=80,140,0&orbit=160,4,0.5,1.3',
    refs: ['sek-04', 'ror-11', 'ror-01'],
    seen: [
      'The leaves, the light patches and the mist between the trees are close now.',
      'Sekiro mixes red, orange, olive and bare branches in one crown. Each of our trees has one colour.',
      'Their bushes and saplings fill the space between the ground and the crowns. We go straight from grass to trunks.',
    ],
  },
  {
    id: 'grass',
    title: 'Open grass',
    view: 'frames=40&still&time=14&cam=0.6,1.7,146,200,-3,55',
    refs: ['p17', 'yot-01'],
    seen: [
      'The meadow is dense now and soft further out, but close by it is still short clumps of one height. In a real one the seed heads stand as high as a person and hide the ground completely.',
      'The edge between path and grass is still quite clean. A real path is worn in, with tufts in the middle and stones along the side.',
    ],
  },
  {
    id: 'inside',
    title: 'Indoors',
    view: 'frames=40&time=17&goto=7',
    refs: ['ror-03'],
    seen: [
      'The corners fall into shadow now, but the walls are pale and empty. Theirs have beams, a patterned ceiling, screens and things in use.',
      'Theirs is an evening scene lit by a few lamps, ours is by day: compare the darkness only with our nights.',
    ],
  },
  {
    id: 'night',
    title: 'Night',
    view: 'frames=40&time=22&along=150&orbit=170,5,0.8,1.3',
    refs: ['got-01', 'ror-03'],
    seen: [
      'Close. The path, the red leaves and the lamps can all be read in the dark.',
      'Smoke and mist lit by a lamp give theirs depth. Our lamps have only a small glow around them.',
    ],
  },
];

const names = process.argv.slice(2).filter(a => !a.startsWith('--')),
  pageOnly = process.argv.includes('--page'),
  chosen = SCENES.filter(s => (names.length ? names.includes(s.id) : !pageOnly));
mkdirSync(join(out, 'refs'), { recursive: true });
mkdirSync(join(out, 'ours'), { recursive: true });

/** Fetches what is missing, one by one: the sites ask for that */
async function fetchRefs() {
  for (const [k, r] of Object.entries(REFS)) {
    const file = join(out, 'refs', `${k}.jpg`);
    if (existsSync(file)) continue;
    const a = await fetch(r.url, { headers: { 'User-Agent': 'asset-fetch/1.0' } }),
      b = Buffer.from(await a.arrayBuffer());
    if (!a.ok || b.length < 4 || b.readUInt16BE(0) !== 0xffd8) console.log(`${k}: not fetched (${a.status})`);
    else writeFileSync(file, b);
    await new Promise(done => setTimeout(done, 1500));
  }
}
/** One at a time: two of them at once lose the graphics context on a small machine. The first picture of a scene stays as its "before", until --reset */
async function render() {
  for (const s of chosen) {
    const png = join(out, `${s.id}.png`),
      jpg = join(out, 'ours', `${s.id}.jpg`),
      weather = s.view.includes('weather=') ? '' : '&weather=clear';
    const size = '&size=1600x900&scale=1';
    await run('node', ['tools/render.ts', `http://127.0.0.1:8765/test.html?${s.view}${weather}${size}`, png, '100', '1600', '900'], {
      cwd: root,
    });
    const before = join(out, 'ours', `${s.id}-before.jpg`);
    if (existsSync(jpg) && (!existsSync(before) || process.argv.includes('--reset'))) renameSync(jpg, before);
    await run('node', ['tools/sheet.ts', jpg, '1', '1600', png], { cwd: root });
    rmSync(png);
  }
}
await Promise.all([fetchRefs(), render()]);

const version = (await run('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root })).stdout.trim();
writeFileSync(
  join(out, 'data.json'),
  JSON.stringify({
    version,
    intro: 'Ten views of our game, each beside pictures of similar games and photographs of real places like it.',
    todo: TODO,
    scenes: SCENES.map(s => ({
      ...s,
      ours: `ours/${s.id}.jpg?${version}`,
      before: existsSync(join(out, 'ours', `${s.id}-before.jpg`)) ? `ours/${s.id}-before.jpg?${version}` : undefined,
      refs: s.refs.filter(k => existsSync(join(out, 'refs', `${k}.jpg`))).map(k => ({ ...REFS[k], file: `refs/${k}.jpg` })),
    })),
  }),
);
writeFileSync(join(out, 'index.html'), readFileSync(join(root, 'tools/compare.html')));
if (existsSync(site)) cpSync(out, join(site, 'compare'), { recursive: true });
console.log(`${chosen.length} rendered, page written`);
