// The comparison page: views of the game beside pictures of other games and photographs of such places, with what they tell us to change.
//   node tools/compare.ts [scene ...]   renders these scenes (or all) from tools/serve.py on 8765, fetches missing references, writes the page
//   node tools/compare.ts --plain ...   renders them of the version without assets instead (the repo autumn-wanderer, built, in PLAIN=folder,
//                                       or ../autumn-wanderer), with its own server on 8767
//   node tools/sounds.ts                makes the sounds of both versions, for the part to listen to
//   node tools/compare.ts --page        only writes the page again, after a change to the texts below
// It is served by tools/playtest.ts at /compare/. The pictures stay in .cache/compare: those of other games are their makers' and are for
// comparing with only, so neither they nor the page may be committed or published. Here are only links to them.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  { text: 'The run: a sprint that leans ahead, with quiet hips, bent elbows and hands that drive forward.', done: true },
  { text: 'The look: shadows, colour, green, blue and mist. The strength is settled; K in the game still turns each of them.', done: true },
  { text: 'The ground before the pagoda: worn paving, leaves and moss instead of bare earth.', done: true },
  { text: 'Trees: olive, yellow, orange and red in one crown, and boughs that are bare already.', done: true },
  { text: 'The meadows: stands of tall, pale grass, more plumes, and path edges that fray.', done: true },
  {
    text: 'Things: a more detailed model for every prop: furniture, washing, jars, bales, racks, nets, tools and rice sheaves of the farmhouses; altar, bell, rope, offering box and steps of the shrine hall; the wayside shrine; brackets, rafters and tiled roofs of the hall and the pagoda, and the furniture in it; stonework, Jizo figures, old bamboo.',
    done: true,
  },
  {
    text: 'The pagoda: ochre walls darkened by rain and smoke, in a grove of cedars and maples.',
    done: true,
  },
  {
    text: 'The farmhouses: moss in larger patches, and the lower edge of the thatch cut straight and thick.',
    done: true,
  },
  { text: 'Night: mist in the light of the lamps, for depth.', done: true },
  { text: 'The farmhouses: a yard of swept, hard earth, with the wild flowers further away.', done: true },
  { text: 'The forest floor: young cedars, young maples and tall bushes in thickets between the trunks.', done: true },
  { text: 'Cedars: tall bare trunks under full, rounded crowns that grow into each other.', done: true },
  { text: 'The great roofs: round tiles, two rows of rafters on real brackets, masks on the ridges, darker old paint.', done: true },
  { text: 'Fallen leaves: a red and gold carpet under every maple and ginkgo.', done: true },
  { text: 'Light and dark: deeper shadows and fuller colours by day.', done: true },
  { text: 'The ground beside the paths: ferns, low shrubs and half-buried stones.', done: true },
  { text: 'The valley: mist in banks, and thinner haze, so that dark ridges stand one behind the other.', done: true },
  { text: 'The farmhouses: earth-coloured walls, grey-brown thatch.', done: true },
  {
    text: 'The wanderer: a cloak rolled up and tied across the back, that opens only for a glide, instead of a large cape with things hanging from it.',
    done: true,
  },
  { text: 'The meadows: fine, close grass over old turf, no more single blades on bare soil.', done: true },
  { text: 'Indoors: the corners fall into shadow, away from the windows and lamps.', done: true },
  { text: 'The villagers: no two alike side by side, in clothes, age or the way they stand.', done: true },
  { text: 'Low sun: trees dark against it, and less glare.', done: true },
  { text: 'The stone lanterns: amber paper behind a lattice, light only from the opening, moss in cushions.', done: true },
];
/** view: parameters of test.html */
const SCENES: { id: string; title: string; view: string; refs: string[]; seen: string[] }[] = [
  // close up, where scans and recordings show most: only our two versions, no references
  {
    id: 'face',
    title: 'Close up: a face',
    view: 'frames=40&still&bare&time=11&face=1.6,20,11&who=4',
    refs: [],
    seen: [
      'With assets: a modelled head with photographed skin and hair. Only code: a simple painted face, kept simple on purpose, because every more realistic try looked uncanny.',
      'This is the largest difference between the two versions, but in play you rarely stand this close to anyone.',
    ],
  },
  {
    id: 'hand',
    title: 'Close up: a hand and the path',
    view: 'frames=40&still&time=11&along=60&bone=handR,0.6,-60,0.1',
    refs: [],
    seen: [
      'With assets: separate fingers with knuckles and nails. Only code: a mitten-like hand.',
      'The clothes differ in cut and pattern, but the weave is made by code in both.',
    ],
  },
  {
    id: 'path',
    title: 'Close up: the ground under the feet',
    view: 'frames=40&still&time=11&along=60&bone=footR,1.0,-70,0.55',
    refs: [],
    seen: [
      'With assets: scanned gravel, sharp and irregular, with small stones between the large ones. Only code: round pebbles on smooth sand, softer and more like a drawing.',
    ],
  },
  {
    id: 'leaves',
    title: 'Close up: fallen leaves and a mossy rock',
    view: 'frames=40&still&time=10&look=83.7,10.2,132.4,84.5,9.0,133.4,50',
    refs: [],
    seen: [
      'With assets: scanned litter of dry, curled leaves in many shapes, and a scanned rock. Only code: one shape of maple leaf laid over and over, flat and evenly bright.',
    ],
  },
  {
    id: 'planks',
    title: 'Close up: old wood',
    view: 'frames=40&still&time=11&home=1,4.6,1.1,3.6,3.2,0.45,2.2,45',
    refs: [],
    seen: [
      'With assets: photographed boards with knots, nail holes and scratches, and a scanned tub. Only code: streaks of grain that look stretched up close.',
      'The building itself is the same in both: beams, joints and tools are made by code.',
    ],
  },
  {
    id: 'maple',
    title: 'Low sun through maples',
    view: 'frames=40&time=16.8&sun=6,0.6',
    refs: ['got-07', 'ror-11', 'p04'],
    seen: [
      'The trees stand dark against the sun now, and the glare no longer hides the middle. Theirs is still one big, simple shape; ours is several small ones.',
      'Their red leaves reach right across the ground and catch the low light. Ours lie only on the left.',
    ],
  },
  {
    id: 'wanderer',
    title: 'The wanderer before the valley',
    view: 'frames=40&time=16.5&along=100&orbit=200,5,0.5,1.3',
    refs: ['got-06', 'yot-01', 'ror-12', 'yot-02'],
    seen: [
      'The wanderer is dark against the bright path now, and the reds stand out from real greens and a blue mountain.',
      'Theirs still have one long thing that breaks the outline, a sword or an instrument.',
    ],
  },
  {
    id: 'vista',
    title: 'The valley from above',
    view: 'frames=40&still&time=7.0&look=70,75,190,-120,25,-250,45',
    refs: ['acs-05', 'acs-02', 'got-02', 'p02'],
    seen: [
      'The mountain is nearly one blue; theirs shows more bare rock. The mist lies on the lake as a real bank now.',
      'Dark cedars stand near the picture now, as in theirs, but at its edge. A rock or a branch in the middle would give more depth.',
    ],
  },
  {
    id: 'forest',
    title: 'In the forest',
    view: 'frames=40&still&time=8&cam=80,2.2,140,60,8,50',
    refs: ['ror-08', 'p12', 'p13'],
    seen: [
      'Tall bare trunks, crowns that close overhead and mist between them: this is close to the photographs now.',
      'Brown litter, fallen trunks and young trees cover the floor now, as in the photographs. At the edge of this view it is still grassy.',
    ],
  },
  {
    id: 'house',
    title: 'The farmhouse',
    view: 'frames=40&still&time=11&home=1,7,1.8,8,0,1.8,0,52',
    refs: ['p06', 'p07', 'acs-09'],
    seen: [
      'It stands in a deep forest now, with bales, jars, washing and racks that look used.',
      'The thatch is thick and cut straight at its lower edge now, with moss in large patches. Theirs is rounder and softer over the whole roof.',
      'The yard is swept, hard earth now, and the wild flowers keep their distance. In the shade of the forest it still looks dark and blue.',
    ],
  },
  {
    id: 'pagoda',
    title: 'The pagoda',
    view: 'frames=40&time=17&goto=6',
    refs: ['ror-04', 'acs-02'],
    seen: [
      'The brackets, rafters and tiles are those of a real temple now. The walls are ochre and stained now; theirs are darker still, nearly black wood.',
      'Cedars and maples stand close around it now, as in theirs. Old flagstones, moss and drifts of leaves lie before the steps.',
    ],
  },
  {
    id: 'autumn',
    title: 'Autumn colours',
    view: 'frames=40&time=9&pos=80,140,0&orbit=160,4,0.5,1.3',
    refs: ['sek-04', 'ror-11', 'ror-01'],
    seen: [
      'Red and gold glow behind dark trunks, as in Sekiro, where before all was one yellow.',
      'Each crown mixes red, orange, gold and olive now, with some boughs bare, as in Sekiro.',
      'Thickets stand between the trunks now, but this spot is still open grass.',
    ],
  },
  {
    id: 'grass',
    title: 'Open grass',
    view: 'frames=40&still&time=14&cam=0.6,1.7,146,200,-3,55',
    refs: ['p17', 'yot-01'],
    seen: [
      'Pale stands of tall grass with plumes as high as a person now rise from the green. The photograph is paler still, all over.',
      'The edge of the path frays into bays and tongues of grass now. Close to it the grass is still short.',
    ],
  },
  {
    id: 'inside',
    title: 'Indoors',
    view: 'frames=40&time=17&goto=7',
    refs: ['ror-03'],
    seen: [
      'Daylight now comes into the rooms through the paper windows, on walls, boards and the wanderer. Theirs is still more a play of light and dark.',
      'The storeys are furnished now, but this view shows only a pale wall. Theirs have a patterned ceiling and screens.',
    ],
  },
  {
    id: 'night',
    title: 'Night',
    view: 'frames=40&time=22&along=150&orbit=170,5,0.8,1.3',
    refs: ['got-01', 'ror-03'],
    seen: [
      'Close. More mist lies over the lake at night too, and the lamp by the water glows in it.',
      'Every lamp lights the damp air around it now, along the whole path, as in theirs.',
    ],
  },
];

const names = process.argv.slice(2).filter(a => !a.startsWith('--')),
  pageOnly = process.argv.includes('--page'),
  plain = process.argv.includes('--plain') && resolve(process.env.PLAIN ?? join(root, '../autumn-wanderer')),
  into = plain ? 'plain' : 'ours',
  port = plain ? 8767 : 8765,
  chosen = SCENES.filter(s => (names.length ? names.includes(s.id) : !pageOnly));
/** What tools/sounds.ts made, and what to listen for */
const SOUNDS = [
  {
    id: 'morning',
    title: 'Birds in the morning',
    about: 'With assets: recorded tits and white-eyes, a phrase at a time. Only code: short whistles, more of them.',
  },
  {
    id: 'evening',
    title: 'Birds towards evening',
    about: 'With assets: mostly crows, far away. Only code: the same whistles, fewer of them.',
  },
  {
    id: 'night',
    title: 'Night',
    about: 'With assets: a recorded owl over the crickets. Only code: just the crickets, which are made by code in both.',
  },
  { id: 'grass', title: 'Steps on grass', about: 'With assets: recorded steps on soft ground. Only code: noise shaped like a step.' },
  { id: 'path', title: 'Steps on the path', about: 'The same recordings as on grass, played slower and duller.' },
  { id: 'wood', title: 'Steps on wood', about: 'With assets: recorded on wood.' },
  { id: 'stone', title: 'Steps on stone', about: 'With assets: recorded on stone, with the hard click of shoes filtered out.' },
  { id: 'water', title: 'Steps in water', about: 'The same in both: made by code.' },
];
mkdirSync(join(out, 'refs'), { recursive: true });
mkdirSync(join(out, into), { recursive: true });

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
/** One at a time: two of them at once lose the graphics context on a small machine */
async function render() {
  const server = plain && chosen.length && spawn('python3', ['tools/serve.py', String(port)], { cwd: plain, stdio: 'ignore' });
  if (server) await new Promise(done => setTimeout(done, 1000));
  try {
    await renderAll();
  } finally {
    if (server) server.kill();
  }
}
async function renderAll() {
  for (const s of chosen) {
    const png = join(out, `${s.id}.png`),
      jpg = join(out, into, `${s.id}.jpg`),
      weather = s.view.includes('weather=') ? '' : '&weather=clear';
    const size = '&size=1600x900&scale=1';
    await run('node', ['tools/render.ts', `http://127.0.0.1:${port}/test.html?${s.view}${weather}${size}`, png, '100', '1600', '900'], {
      cwd: root,
    });
    await run('node', ['tools/sheet.ts', jpg, '1', '1600', png], { cwd: root });
    rmSync(png);
  }
}
await Promise.all([fetchRefs(), render()]);

const commit = async (cwd: string) => (await run('git', ['rev-parse', '--short=7', 'HEAD'], { cwd })).stdout.trim(),
  version = await commit(root),
  made = join(out, 'plain/version'); // which version without assets the pictures show
if (plain && chosen.length) writeFileSync(made, await commit(plain));
const plainVersion = existsSync(made) ? readFileSync(made, 'utf8') : '';
writeFileSync(
  join(out, 'data.json'),
  JSON.stringify({
    version,
    plainVersion,
    intro:
      'Our game with assets and without. First something to listen to, then five close-ups, where the difference between the two is clear; then ten wider views, where it is small, each beside pictures of similar games and photographs of real places like it.',
    todo: TODO,
    sounds: SOUNDS.filter(s => existsSync(join(out, 'sounds/plain', `${s.id}.wav`))),
    scenes: SCENES.map(s => ({
      ...s,
      ours: `ours/${s.id}.jpg?${version}`,
      plain: existsSync(join(out, 'plain', `${s.id}.jpg`)) ? `plain/${s.id}.jpg?${plainVersion}` : '',
      refs: s.refs.filter(k => existsSync(join(out, 'refs', `${k}.jpg`))).map(k => ({ ...REFS[k], file: `refs/${k}.jpg` })),
    })),
  }),
);
writeFileSync(join(out, 'index.html'), readFileSync(join(root, 'tools/compare.html')));
if (existsSync(site)) cpSync(out, join(site, 'compare'), { recursive: true });
console.log(`${chosen.length} rendered, page written`);
