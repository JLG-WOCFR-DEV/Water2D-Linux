/** U5: every text of the workshop against its panel, at least 4.5 to 1 whatever the water shows behind the glass.
 *
 *   node scripts/contrast-check.mjs --base=http://127.0.0.1:4199 [--all]
 *
 * The panels are translucent: a reading on one scene says nothing of the next. Each text is therefore measured with
 * black, then white, behind the glass; every scene lies in between. Its panels are painted one over the other as the
 * browser does, a gradient by each of its stops. Disabled controls are left out, as in WCAG. `--all` lists every text
 * under the limit, not only the worst of each place. */
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
import { launchHeadless } from './headless-gpu.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4199',
  all = process.argv.includes('--all');
const lock = defaultLockPath();
if (!acquire(lock, 'contrast-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const browser = await launchHeadless();
const failures = [];
let measured = 0;

/** In the page: the contrast of each visible text under `root`, over the darkest and the lightest backdrop. */
function readContrast() {
  const paper = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  const over = (layers) => {
    for (const layer of layers) {
      paper.fillStyle = '#000';
      paper.fillStyle = layer;
      paper.fillRect(0, 0, 1, 1);
    }
    return [...paper.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const light = (rgb) =>
    rgb
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => {
    const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  /** The colours of a gradient: what stands between the outer commas and starts like a colour. */
  const stops = (image) =>
    image.startsWith('linear-gradient')
      ? (image.match(/(?:oklch|oklab|rgba?|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi) ?? [])
      : [];
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement,
      words = node.textContent.trim();
    if (
      !words ||
      !element ||
      element.closest('script, style, .ui-sr-only, :disabled, [aria-disabled=true], svg')
    )
      continue;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    let choices = [[]],
      solid = false,
      faded = 1;
    for (let at = element; at && !solid; at = at.parentElement) {
      const style = getComputedStyle(at);
      faded *= Number(style.opacity);
      const gradient = stops(style.backgroundImage),
        colours = gradient.length ? gradient : [style.backgroundColor];
      choices = choices.flatMap((below) => colours.map((colour) => [colour, ...below]));
      // The page itself lies behind the canvas: only a panel can be opaque.
      if (at.matches('main, body, html')) break;
      solid = !gradient.length && over(['#000', ...colours]).join() === over(['#fff', ...colours]).join();
      if (at.matches('dialog')) break;
    }
    const colour = getComputedStyle(element).color;
    let worst = Infinity;
    for (const layers of choices)
      for (const behind of ['#000', '#fff']) {
        const ground = over([behind, ...layers]),
          ink = over([behind, ...layers, colour]).map((v, i) => ground[i] + (v - ground[i]) * faded);
        worst = Math.min(worst, ratio(ink, ground));
      }
    const key = `${element.tagName.toLowerCase()}.${element.className || element.parentElement?.className || ''}`;
    const before = found.get(key);
    if (!before || worst < before.worst)
      found.set(key, { key, words: words.slice(0, 40), worst: Math.round(worst * 100) / 100 });
  }
  return [...found.values()];
}

async function visit(theme, route, places) {
  // The interface follows the system's theme, as at a first visit.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme });
  await context.addInitScript(() => {
    localStorage.setItem('water2d.tour', 'done');
    localStorage.setItem('water2d.gestureHintSeen', '1');
  });
  const page = await context.newPage();
  await page.goto(`${base}/${route}`);
  await page.waitForFunction(
    () =>
      document.querySelector('.time-bar button:not(:disabled)') && !document.querySelector('.loading-view'),
    null,
    { timeout: 60000 },
  );
  const dark = await page.evaluate(() => {
    const paper = new OffscreenCanvas(1, 1).getContext('2d');
    paper.fillStyle = getComputedStyle(document.body).backgroundColor;
    paper.fillRect(0, 0, 1, 1);
    return paper.getImageData(0, 0, 1, 1).data[0] < 128;
  });
  if (dark !== (theme === 'dark')) throw new Error(`The page is not in the ${theme} theme`);
  for (const [name, open] of [['bar', null], ...places]) {
    if (open) await open(page);
    await page.waitForTimeout(350);
    const texts = await page.evaluate(readContrast);
    measured += texts.length;
    const low = texts.filter(({ worst }) => worst < 4.5).sort((a, b) => a.worst - b.worst);
    for (const text of all ? low : low.slice(0, 3)) failures.push({ theme, route, name, ...text });
  }
  await context.close();
}
const menu = (index) => [
  `menu ${index + 1}`,
  (page) =>
    page.evaluate((index) => {
      const menus = [...document.querySelectorAll('details.liquid-menu')];
      for (const other of menus) other.open = false;
      if (menus[index]) menus[index].open = true;
    }, index),
];
const menus = [0, 1, 2, 3, 4, 5, 6].map(menu);
try {
  await Promise.all(
    ['light', 'dark'].map(async (theme) => {
      await visit(theme, '#/atelier', [
        ...menus,
        [
          'performance',
          (page) =>
            page.evaluate(() => {
              for (const other of document.querySelectorAll('details.liquid-menu')) other.open = false;
              document.querySelector('.liquid-perf-chip').click();
            }),
        ],
        [
          'drawer',
          (page) =>
            page.evaluate(() => {
              document.querySelector('.liquid-perf-chip').click();
              document.querySelector('.play-drawer-trigger').click();
            }),
        ],
      ]);
      await visit(theme, '#/play/aquarium-table', []);
      await visit(theme, '#/play/canal-essai', []); // the push gauge
      await visit(theme, '#/play/bois-pierre', [
        ['object', (page) => page.evaluate(() => document.querySelector('.liquid-object')?.click())],
      ]);
    }),
  );
} finally {
  await browser.close();
  release(lock, 'contrast-check');
}
console.log(`${measured} texts measured, ${failures.length} under 4.5`);
for (const { theme, route, name, key, words, worst } of failures)
  console.log(`${worst}  ${theme} ${route} ${name}  ${key}  « ${words} »`);
if (failures.length || !measured) process.exitCode = 1;
