// browser.mjs: finds Playwright, starts a hidden Chrome and serves a folder, for touch_check.mjs and test_behaviour.mjs.
//
// It never installs anything. Playwright is looked for next to this skill, then in the project you run from, then in
// ~/.cache/touch-design, which is the best home for it: one copy for every project, and nothing added to any of them.

import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(realpathSync(fileURLToPath(import.meta.url)));
const CACHE = join(homedir(), '.cache', 'touch-design');

const INSTALL = `Playwright is missing. Install it once, outside your projects:
  npm i --prefix ~/.cache/touch-design playwright
  ~/.cache/touch-design/node_modules/.bin/playwright install chromium-headless-shell`;

async function findPlaywright() {
  for (const dir of [HERE, process.cwd(), CACHE]) {
    let file;
    try { file = createRequire(join(dir, 'noop.js')).resolve('playwright'); } catch { continue; }
    const mod = await import(pathToFileURL(file).href);
    return mod.chromium ? mod : mod.default;
  }
  return null;
}

/** Chromes that an older or newer Playwright already downloaded, newest first. They work with this one too. */
function downloaded() {
  const homes = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), '.cache/ms-playwright'), join(homedir(), 'Library/Caches/ms-playwright'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright')].filter((d) => d && existsSync(d));
  const names = /^(chrome-headless-shell|headless_shell|chrome|Chromium|Google Chrome for Testing)(\.exe)?$/;
  const found = [];
  const look = (dir, depth, build) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isFile() && names.test(e.name)) found.push({ path: p, build });
      else if (e.isDirectory() && depth > 0 && !/^(locales|resources|swiftshader)$/.test(e.name)) look(p, depth - 1, build);
    }
  };
  for (const home of homes) for (const d of readdirSync(home)) if (/^chromium/.test(d)) look(join(home, d), 5, Number(/(\d+)$/.exec(d)?.[1] || 0));
  const shell = (f) => (/headless/.test(f.path) ? 1 : 0);
  return found.sort((a, b) => b.build - a.build || shell(b) - shell(a)).map((f) => f.path);
}

/** Starts a hidden Chrome, or stops the program with what to do about it. */
export async function launch() {
  const playwright = await findPlaywright();
  if (!playwright) { console.error(INSTALL); process.exit(2); }
  const system = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'].filter(existsSync);
  const ways = [process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }, {}, { channel: 'chrome' },
    ...[...downloaded(), ...system].map((executablePath) => ({ executablePath }))].filter(Boolean);
  // Newer Chromes need the flag to draw WebGL without a graphics card.
  for (const way of ways) {
    try { return await playwright.chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...way }); } catch { /* the next one */ }
  }
  console.error('Could not start Chrome. Run `~/.cache/touch-design/node_modules/.bin/playwright install chromium-headless-shell`, or set CHROME_PATH.');
  process.exit(2);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };

/**
 * Serves a folder on this machine only, because ES modules don't load from file://.
 * `answer(url, res)` can handle a request first: it returns true when it did.
 */
export async function serve(folder, answer) {
  const root = resolve(folder);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (answer && await answer(url, res)) return;
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
