#!/usr/bin/env node
// touch_check.mjs: runs a page in hidden Chrome and looks for what a visitor would feel.
//
//   node touch_check.mjs <url | file.html> [options]
//
//   --at <selector>    the part you changed: picture it in every setup, check it rests at idle, and fail if missing
//   --dead <selector>  walk through a pinned or long section in 10vh steps and report the share of pixels that
//                      scroll actually changes (subtracting autonomous loops). Fails on a dead stretch (three
//                      steps in a row under 0.5%)
//   --only <names>     only these setups, comma-separated. Setups: desktop-dark, desktop-light, phone, phone-side,
//                      large, reduced, no-webgl, no-js
//   --quick            only desktop-dark
//   --root <folder>    for a file: the folder to serve (default: the file's folder). Needed when the page imports
//                      from a parent folder
//   --idle-ok          don't fail when frames keep running with nothing moving (a video or scene meant to keep playing)
//   --out <folder>     where the pictures go (default: a new temporary folder)
//
// It fails on: a page error, sideways scroll, an --at target that's missing, a loop that keeps running at rest
// (either at --at or at the end of the page), motion that keeps playing under reduced motion, text hidden without
// JavaScript, and a dead stretch. It reports the first notch and script time per frame.
//
// Needs Playwright: browser.mjs looks next to this skill, in your project, or in ~/.cache/touch-design.

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { launch, serve, sleep } from './browser.mjs';

const USAGE = 'usage: node touch_check.mjs <url | file.html> [--at <sel>] [--dead <sel>] [--only <names>] [--quick] [--root <dir>] [--idle-ok] [--out <dir>]';
const SETUPS = {
  'desktop-dark': { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', wheel: true },
  'desktop-light': { viewport: { width: 1440, height: 900 }, colorScheme: 'light', wheel: true },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark' },
  'phone-side': { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark' },
  large: { viewport: { width: 2560, height: 1440 }, colorScheme: 'dark', wheel: true },
  reduced: { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce' },
  'no-webgl': { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', noGL: true },
  'no-js': { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', javaScriptEnabled: false },
};

const args = process.argv.slice(2), opt = { targets: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--quick') opt.quick = true;
  else if (a === '--idle-ok') opt.idleOk = true;
  else if (['--at', '--dead', '--only', '--out', '--root'].includes(a)) {
    if (i + 1 >= args.length) { console.error(`${a} needs a value\n${USAGE}`); process.exit(2); }
    opt[a.slice(2)] = args[++i];
  } else if (a.startsWith('--')) { console.error(`unknown option ${a}\n${USAGE}`); process.exit(2); }
  else opt.targets.push(a);
}
if (opt.targets.length !== 1) { console.error(USAGE); process.exit(2); }
const names = opt.quick ? ['desktop-dark'] : opt.only ? opt.only.split(',') : Object.keys(SETUPS);
const unknown = names.filter((n) => !SETUPS[n]);
if (unknown.length) { console.error(`unknown setup: ${unknown.join(', ')}. Known: ${Object.keys(SETUPS).join(', ')}`); process.exit(2); }

let site = null, url = opt.targets[0];
if (!/^https?:\/\//.test(url)) {
  const file = resolve(url);
  if (!existsSync(file)) { console.error(`no such file: ${file}`); process.exit(2); }
  const root = resolve(opt.root || dirname(file));
  site = await serve(root);
  url = `${site.base}/${relative(root, file).split(sep).join('/')}`;
}

const out = resolve(opt.out || mkdtempSync(join(tmpdir(), 'touch-check-')));
mkdirSync(out, { recursive: true });

const browser = await launch();

// A blank page that compares screenshots off-page, so the page under test isn't disturbed.
const diffCtx = await browser.newContext();
const diffPage = await diffCtx.newPage();

const diff = (a, b) => diffPage.evaluate(async ([a, b]) => {
  const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + s; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const w = 320, h = Math.max(1, Math.round(320 * ia.height / ia.width)), c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  x.drawImage(ia, 0, 0, w, h); const da = x.getImageData(0, 0, w, h).data;
  x.clearRect(0, 0, w, h); x.drawImage(ib, 0, 0, w, h); const db = x.getImageData(0, 0, w, h).data;
  let n = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) n++;
  return n / (w * h);
}, [a.toString('base64'), b.toString('base64')]);

/** Compares a scroll step (s0 -> s1) against an equal still wait (s1 -> s2) to separate scroll change from autonomous loops. */
const netScrollDiff = (s0, s1, s2) => diffPage.evaluate(async ([a, b, c64]) => {
  const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + s; });
  const [ia, ib, ic] = await Promise.all([load(a), load(b), load(c64)]);
  const w = 320, h = Math.max(1, Math.round(320 * ia.height / ia.width)), cv = new OffscreenCanvas(w, h), x = cv.getContext('2d');
  const read = (img) => { x.clearRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
  const da = read(ia), db = read(ib), dc = read(ic);
  let scrollCh = 0, stillCh = 0, onlyScroll = 0;
  for (let i = 0; i < da.length; i += 4) {
    const ds = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24;
    const di = Math.abs(db[i] - dc[i]) + Math.abs(db[i + 1] - dc[i + 1]) + Math.abs(db[i + 2] - dc[i + 2]) > 24;
    if (ds) scrollCh++;
    if (di) stillCh++;
    if (ds && !di) onlyScroll++;
  }
  const total = w * h;
  const dScroll = scrollCh / total, dStill = stillCh / total, outside = onlyScroll / total;
  return Math.max(outside, Math.max(0, dScroll - dStill * 1.35));
}, [s0.toString('base64'), s1.toString('base64'), s2.toString('base64')]);

const INIT = `(() => {
  window.__raf = 0; const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => raf((t) => { window.__raf++; f(t); });
  window.__long = 0;
  try { new PerformanceObserver((l) => { window.__long += l.getEntries().length; }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
})();`;
const NO_GL = `(() => { const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/i.test(String(t)) ? null : g.call(this, t, ...r); }; })();`;

let failed = false;
const fail = (setup, msg) => { failed = true; console.log(`  FAIL  ${setup}: ${msg}`); };
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const results = [];

for (const name of names) {
  const s = SETUPS[name];
  const noJS = s.javaScriptEnabled === false;
  const ctx = await browser.newContext({
    viewport: s.viewport, isMobile: s.isMobile, hasTouch: s.hasTouch, deviceScaleFactor: s.deviceScaleFactor || 1,
    colorScheme: s.colorScheme, reducedMotion: s.reducedMotion || 'no-preference',
    javaScriptEnabled: !noJS,
  });
  if (!noJS) await ctx.addInitScript(INIT);
  if (s.noGL) await ctx.addInitScript(NO_GL);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const row = { setup: name };
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await sleep(noJS ? 300 : 1200);
    await page.screenshot({ path: resolve(out, `${name}-top.png`) });

    if (noJS) {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 1) fail(name, `the page scrolls sideways by ${wide}px`);
      const hidden = await page.evaluate((atSel) => {
        const isSrOnly = (el, cs) => {
          const r = el.getBoundingClientRect();
          return r.width <= 2 && r.height <= 2 && cs.overflow === 'hidden';
        };
        const hiddenByOpacity = (el) => {
          for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
            const cs = getComputedStyle(cur);
            if (cs.display === 'none') return null; // intentionally collapsed (e.g. closed panel), not opacity-0 reveal
            if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.1) return cs.visibility === 'hidden' ? 'visibility:hidden' : `opacity:${cs.opacity}`;
          }
          return null;
        };
        const targets = new Set(document.querySelectorAll('h1, h2, h3, p'));
        if (atSel) { const a = document.querySelector(atSel); if (a) targets.add(a); }
        const bad = [];
        for (const el of targets) {
          if (el.closest('[hidden], [aria-hidden="true"], template, noscript')) continue;
          const text = (el.textContent || '').trim();
          if (!text) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || isSrOnly(el, cs)) continue;
          const why = hiddenByOpacity(el);
          if (why) bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} (${why}): "${text.slice(0, 40)}"`);
        }
        return bad;
      }, opt.at || null);
      for (const h of hidden.slice(0, 5)) fail(name, `text is hidden without JavaScript: ${h}`);
      if (opt.at) {
        const el = await page.$(opt.at);
        if (!el) fail(name, `--at target not found: ${opt.at}`);
        else {
          await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await sleep(150);
          await page.screenshot({ path: resolve(out, `${name}-at.png`) });
        }
      }
      results.push(row);
      await ctx.close();
      continue;
    }

    // Reduced motion: verify nothing visibly keeps moving on its own.
    if (s.reducedMotion === 'reduce') {
      const r1 = await page.screenshot();
      await sleep(500);
      const r2 = await page.screenshot();
      const drift = await diff(r1, r2);
      row.reducedDrift = drift;
      if (drift > 0.002) fail(name, `pixels kept changing (${pct(drift)}) with reduced motion on`);
    }

    if (s.wheel) {
      await page.mouse.move(s.viewport.width / 2, s.viewport.height / 2);
      await sleep(300);
      const before = await page.screenshot();
      await page.mouse.wheel(0, 100);
      await sleep(160);
      row.firstNotch = await diff(before, await page.screenshot());
    }

    // Walk the page as a visitor would, then measure script time per frame.
    const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const m0 = await metric(), r0 = await page.evaluate(() => window.__raf);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const step = Math.round(s.viewport.height * 0.25);
    for (let y = 0; y < height; y += step) {
      if (s.wheel) await page.mouse.wheel(0, step); else await page.evaluate((d) => window.scrollBy(0, d), step);
      await sleep(70);
    }
    await sleep(600);
    const m1 = await metric(), r1 = await page.evaluate(() => window.__raf);
    const frames = Math.max(1, r1 - r0);
    row.msPerFrame = ((m1.ScriptDuration - m0.ScriptDuration) * 1000) / frames;
    row.longTasks = await page.evaluate(() => window.__long);
    await page.screenshot({ path: resolve(out, `${name}-end.png`) });

    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 1) fail(name, `the page scrolls sideways by ${wide}px`);

    // Rest at the end of the page.
    await sleep(2200);
    const a = await page.evaluate(() => window.__raf); await sleep(1200);
    row.idleFrames = (await page.evaluate(() => window.__raf)) - a;
    if (row.idleFrames > 10 && !opt.idleOk) fail(name, `${row.idleFrames} frames ran in 1.2 s with nothing moving at the end of the page (use --idle-ok if that's intended)`);

    if (opt.at) {
      const el = await page.$(opt.at);
      if (!el) fail(name, `--at target not found: ${opt.at}`);
      else {
        await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await sleep(2200);
        const atShot = await page.screenshot({ path: resolve(out, `${name}-at.png`) });
        if (s.reducedMotion === 'reduce') {
          await sleep(500);
          const atDrift = await diff(atShot, await page.screenshot());
          if (atDrift > 0.002) fail(name, `pixels kept changing (${pct(atDrift)}) at ${opt.at} with reduced motion on`);
        } else if (!opt.idleOk) {
          // Rest while the changed section itself is on screen.
          const ra = await page.evaluate(() => window.__raf); await sleep(1200);
          row.atIdleFrames = (await page.evaluate(() => window.__raf)) - ra;
          if (row.atIdleFrames > 10) fail(name, `${row.atIdleFrames} frames ran in 1.2 s with nothing moving while ${opt.at} is on screen (use --idle-ok if that's intended)`);
        }
      }
    }

    if (opt.dead && name === names[0]) {
      const el = await page.$(opt.dead);
      if (!el) fail(name, `--dead target not found: ${opt.dead}`);
      else {
        const top = await el.evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
        const h = await el.evaluate((e) => e.getBoundingClientRect().height);
        const vh = s.viewport.height, shares = [];
        await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, top - vh * 0.5));
        await sleep(800);

        // Check whether the section is already changing on its own with no scroll.
        const probe0 = await page.screenshot();
        await sleep(300);
        const probe1 = await page.screenshot();
        const selfMoving = (await diff(probe0, probe1)) >= 0.005;

        let prev = probe1;
        for (let y = top - vh * 0.4; y <= top + Math.max(h - vh, 0) + vh * 0.2; y += vh * 0.1) {
          await page.evaluate((yy) => window.scrollTo(0, yy), y);
          await sleep(selfMoving ? 300 : 500);
          const cur = await page.screenshot();
          if (selfMoving) {
            // Take a matched still control shot so autonomous loops can't hide a dead scroll stretch.
            await sleep(300);
            const still = await page.screenshot();
            shares.push(await netScrollDiff(prev, cur, still));
            prev = still;
          } else {
            shares.push(await diff(prev, cur));
            prev = cur;
          }
        }
        row.dead = shares;
        console.log(`  dead-stretch ${opt.dead}${selfMoving ? ' (net of autonomous loop)' : ''}: ${shares.map(pct).join(' ')}`);
        let run = 0;
        for (const v of shares) {
          run = v < 0.005 ? run + 1 : 0;
          if (run >= 3) { fail(name, `dead stretch in ${opt.dead}: three 10vh steps in a row under 0.5%`); break; }
        }
      }
    }
  } catch (e) {
    fail(name, e.message.split('\n')[0]);
  }
  for (const e of errors) fail(name, `page error: ${e}`);
  results.push(row);
  await ctx.close();
}

console.log('\nsetup           first notch   ms script/frame   long tasks   idle frames');
for (const r of results) {
  console.log(`${r.setup.padEnd(16)}${(r.firstNotch != null ? pct(r.firstNotch) : '-').padEnd(14)}${(r.msPerFrame != null ? r.msPerFrame.toFixed(2) : '-').padEnd(18)}${String(r.longTasks ?? '-').padEnd(13)}${r.idleFrames ?? '-'}`);
}
const notch = results.find((r) => r.firstNotch != null);
if (notch && notch.firstNotch < 0.01) console.log(`\nNote: one wheel step at the top changes only ${pct(notch.firstNotch)} of the pixels. The first notch may feel frozen.`);
writeFileSync(resolve(out, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\nPictures and results.json: ${out}`);
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
await browser.close();
if (site) site.close();
process.exit(failed ? 1 : 0);
