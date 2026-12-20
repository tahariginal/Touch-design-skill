#!/usr/bin/env node
// test_behaviour.mjs: runs the skill's own code in a real browser and checks what a visitor would see.
//
//   node test_behaviour.mjs                                   every test
//   node --test-name-pattern="tracker" test_behaviour.mjs     only the tests whose name contains "tracker"
//
// Most tests turn the page's clock by hand (T.clock, T.step), so the result doesn't depend on how fast this machine is.
// Needs Playwright: browser.mjs says where it looks and how to install it.

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from './browser.mjs';

const SKILL = join(dirname(realpathSync(fileURLToPath(import.meta.url))), '..');
const media = new Map(); // made in the browser, below: a picture and a video of three bright dots
const DOTS = [[120, 100], [330, 220], [520, 90]];
let browser, site;

// Runs in every page, before the test. Small tools to build a scene and to look at what was drawn.
function tools() {
  const T = window.T = {};
  T.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** A box with a picture, video or canvas in it and a drawing layer on top. */
  T.stage = (w = 640, h = 360) => {
    const root = document.createElement('div'), layer = document.createElement('canvas');
    root.style.cssText = `position:relative;width:${w}px;height:${h}px`;
    layer.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
    document.body.append(root);
    return { root, layer, put(el) { el.style.cssText += ';width:100%;height:100%;display:block'; root.append(el, layer); return el; } };
  };
  T.canvas = (w = 640, h = 360) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  T.paint = (c, dots, size = 24, ink = '#fff', paper = '#101012') => {
    const x = c.getContext('2d');
    x.fillStyle = paper; x.fillRect(0, 0, c.width, c.height); x.fillStyle = ink;
    for (const [a, b] of dots) { x.beginPath(); x.arc(a, b, size, 0, 7); x.fill(); }
  };
  /** How many pixels are drawn in a part of a canvas (in its CSS px), optionally only those that pass `test`. */
  T.lit = (c, [x, y, w, h] = [0, 0, c.clientWidth, c.clientHeight], test = (r, g, b, a) => a > 40) => {
    const q = c.width / c.clientWidth, t = T.canvas(c.width, c.height), g = t.getContext('2d');
    g.drawImage(c, 0, 0);
    const d = g.getImageData(Math.round(x * q), Math.round(y * q), Math.max(1, Math.round(w * q)), Math.max(1, Math.round(h * q))).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) n++;
    return n;
  };
  /** Counts the frames a page asks for, with the real clock. */
  T.frames = async (ms) => {
    let n = 0; const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (f) => raf.call(window, (t) => { n++; f(t); });
    await T.sleep(300); n = 0; await T.sleep(ms);
    window.requestAnimationFrame = raf;
    return n;
  };
  /** Turns the clock by hand from here on: T.step(60) is one frame of a 60 Hz screen. */
  T.clock = () => {
    let queue = [], now = 1000, id = 0;
    window.requestAnimationFrame = (f) => { queue.push([++id, f]); return id; };
    window.cancelAnimationFrame = (n) => { queue = queue.filter(([m]) => m !== n); };
    performance.now = () => now;
    window.IntersectionObserver = undefined;
    T.now = () => now;
    T.step = (hz = 60) => { now += 1000 / hz; const run = queue; queue = []; run.forEach(([, f]) => f(now)); };
    T.waiting = () => queue.length;
  };
}

before(async () => {
  browser = await launch();
  site = await serve(join(SKILL, 'assets'), async (url, res) => {
    if (url.pathname === '/blank') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#101012;color:#eee">');
      return true;
    }
    const file = media.get(url.pathname);
    if (!file) return false;
    await sleep(Number(url.searchParams.get('wait')) || 0);
    res.writeHead(200, { 'content-type': url.pathname.endsWith('.png') ? 'image/png' : 'video/webm', 'content-length': file.length }).end(file);
    return true;
  });
  const p = await open();
  const made = await p.evaluate(async (dots) => {
    const c = T.canvas(); T.paint(c, dots);
    const png = c.toDataURL('image/png').split(',')[1];
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data); rec.start();
    const timer = setInterval(() => T.paint(c, dots), 33);
    await T.sleep(1500); clearInterval(timer);
    const done = new Promise((r) => { rec.onstop = r; }); rec.stop(); await done;
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { png, webm: btoa(s) };
  }, DOTS);
  media.set('/dots.png', Buffer.from(made.png, 'base64')); media.set('/dots.webm', Buffer.from(made.webm, 'base64'));
  await p.context().close();
});

after(async () => { await browser?.close(); site?.close(); });

async function open(options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, ...options });
  await ctx.addInitScript(tools);
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(e.message));
  await page.goto(`${site.base}/blank`);
  return page;
}

/** One test with its own page. It fails on any error in the page, too. */
function it(name, body, options) {
  test(name, async () => {
    const page = await open(options);
    try { await body(page); assert.deepEqual(page.problems, [], 'errors in the page'); } finally { await page.context().close(); }
  });
}

const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: got ${got}, expected ${want} (give or take ${by})`);

// ---------------------------------------------------------------- the blob tracker

for (const [mode, reducedMotion] of [['', 'no-preference'], [' with reduced motion', 'reduce']]) {
  it(`tracker: finds the blobs of a video that is still loading${mode}`, async (page) => {
    const found = await page.evaluate(async () => {
      const { createBlobTracker } = await import('/blob-tracker.js');
      const s = T.stage(), v = s.put(Object.assign(document.createElement('video'), { muted: true, loop: true, autoplay: true, playsInline: true, src: '/dots.webm?wait=300' }));
      let most = 0; createBlobTracker({ root: s.root, source: v, canvas: s.layer, onBlobs: (t) => { most = Math.max(most, t.length); } });
      await T.sleep(2000); return most;
    });
    assert.equal(found, 3);
  }, { reducedMotion });
}

it('tracker: finds the blobs of a picture that is still loading', async (page) => {
  const found = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), i = s.put(Object.assign(new Image(), { src: '/dots.png?wait=300' }));
    let most = 0; createBlobTracker({ root: s.root, source: i, canvas: s.layer, onBlobs: (t) => { most = Math.max(most, t.length); } });
    await T.sleep(1200); return most;
  });
  assert.equal(found, 3);
});

it('tracker: rests when the video cannot load', async (page) => {
  const frames = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), v = s.put(Object.assign(document.createElement('video'), { src: '/missing.webm' }));
    createBlobTracker({ root: s.root, source: v, canvas: s.layer });
    return T.frames(1200);
  });
  assert.ok(frames <= 3, `${frames} frames in 1.2 s`);
});

it('tracker: rests on a canvas that stopped changing, and wakes when it changes', async (page) => {
  const r = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[100, 100]]);
    let tracks = []; createBlobTracker({ root: s.root, source: c, canvas: s.layer, pointer: false, onBlobs: (t) => { tracks = t; } });
    await T.sleep(1800);
    const frames = await T.frames(1200);
    T.paint(c, [[400, 200]]); await T.sleep(900);
    return { frames, x: tracks.length ? Math.max(...tracks.map((t) => t.cx)) : null };
  });
  assert.ok(r.frames <= 8, `${r.frames} frames in 1.2 s`);
  near(r.x, 400, 4, 'the box after the change');
});

it('tracker: the cursor box stays after a mouse click', async (page) => {
  await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, []); window.layer = s.layer;
    createBlobTracker({ root: s.root, source: c, canvas: s.layer });
  });
  await page.mouse.move(300, 200); await page.mouse.move(320, 220, { steps: 5 }); await sleep(600);
  const before = await page.evaluate(() => T.lit(layer));
  await page.mouse.down(); await page.mouse.up(); await sleep(600);
  const after = await page.evaluate(() => T.lit(layer));
  assert.ok(before > 50, 'the cursor box is drawn'); near(after, before, before * 0.2, 'pixels of the box after a click');
});

it('tracker: the boxes follow when the element changes size on its own', async (page) => {
  const x = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), i = s.put(Object.assign(new Image(), { src: '/dots.png' })); await i.decode();
    let tracks = []; createBlobTracker({ root: s.root, source: i, canvas: s.layer, onBlobs: (t) => { tracks = t; } });
    await T.sleep(400); s.root.style.width = '320px'; s.root.style.height = '180px'; await T.sleep(700);
    return Math.min(...tracks.map((t) => t.cx));
  });
  near(x, 60, 2, 'the first dot, at half the size');
});

it('tracker: motion mode draws nothing when you come back to a still picture', async (page) => {
  const most = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    document.body.style.height = '5000px';
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[100, 100], [300, 100]]);
    let n = 0; createBlobTracker({ root: s.root, source: c, canvas: s.layer, mode: 'motion', live: true, pointer: false, onBlobs: (t) => { n = Math.max(n, t.length); } });
    await T.sleep(400); scrollTo(0, 4000); await T.sleep(400);
    T.paint(c, [[160, 100], [380, 100]]); n = 0; scrollTo(0, 0); await T.sleep(500);
    return n;
  });
  assert.equal(most, 0);
});

it('tracker: a label at the top or right edge can be read', async (page) => {
  const r = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[614, 22]], 20);
    createBlobTracker({ root: s.root, source: c, canvas: s.layer, pointer: false, color: '#ff0000', ink: '#00ff00' });
    await T.sleep(700);
    const green = (r, g, b, a) => g > 120 && r < 130 && a > 120;
    return { all: T.lit(s.layer, undefined, green), edge: T.lit(s.layer, [638, 0, 2, 360], green) };
  });
  assert.ok(r.all > 60, `${r.all} label pixels can be seen`); assert.equal(r.edge, 0, 'the label is cut off at the right');
});

it('tracker: labels grow with the text of the page', async (page) => {
  const size = await page.evaluate(async () => {
    document.documentElement.style.fontSize = '24px';
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[300, 200]]);
    createBlobTracker({ root: s.root, source: c, canvas: s.layer }); await T.sleep(400);
    return parseFloat(s.layer.getContext('2d').font);
  });
  assert.ok(size >= 15, `labels are ${size} px, on a page with 24 px text`);
});

for (const speed of [60, 200, 400]) {
  it(`tracker: the box sits on a dot that moves at ${speed} px per second`, async (page) => {
    const behind = await page.evaluate(async (speed) => {
      T.clock();
      const { createBlobTracker } = await import('/blob-tracker.js');
      const s = T.stage(800, 450), c = s.put(T.canvas(800, 450));
      let x = 40; T.paint(c, [[x, 225]], 20);
      createBlobTracker({ root: s.root, source: c, canvas: s.layer, live: true, pointer: false, labels: false, links: 'none', color: '#ff0000' });
      const middle = () => { // the middle of what is really drawn
        const q = s.layer.width / 800, d = s.layer.getContext('2d').getImageData(0, 0, s.layer.width, s.layer.height).data;
        let a = 1e9, b = -1; for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 40) { const px = n % s.layer.width; if (px < a) a = px; if (px > b) b = px; }
        return (a + b + 1) / 2 / q;
      };
      let sum = 0, n = 0;
      for (let i = 0; i < 90; i++) { x += speed / 60; T.paint(c, [[x, 225]], 20); T.step(60); if (i > 45) { sum += Math.abs(x - middle()); n++; } }
      return sum / n;
    }, speed);
    assert.ok(behind <= 2.5, `the box is ${behind.toFixed(1)} px away from its dot`);
  });
}

it('tracker: two dots that cross keep their own IDs', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(800, 450), c = s.put(T.canvas(800, 450)); let tracks = [], a = 100, b = 700;
    const paint = () => T.paint(c, [[a, 200], [b, 240]], 14); paint();
    createBlobTracker({ root: s.root, source: c, canvas: s.layer, live: true, pointer: false, onBlobs: (t) => { tracks = t; } });
    for (let i = 0; i < 20; i++) { a += 4; b -= 4; paint(); T.step(60); }
    const startLeft = tracks.reduce((m, t) => (t.cx < m.cx ? t : m));
    for (let i = 0; i < 110; i++) { a += 4; b -= 4; paint(); T.step(60); }
    const endRight = tracks.reduce((m, t) => (t.cx > m.cx ? t : m));
    return { left: startLeft.id, leftX: startLeft.cx, right: endRight.id, rightX: endRight.cx, n: tracks.length };
  });
  assert.equal(r.n, 2);
  assert.ok(Number.isFinite(r.leftX) && r.leftX < 300 && Number.isFinite(r.rightX) && r.rightX > 500, 'dots crossed the stage');
  assert.equal(r.right, r.left, 'the dot that started on the left has another ID on the right');
});

it('tracker: finds dark parts on a light picture', async (page) => {
  const n = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[120, 100], [400, 200]], 24, '#222', '#f4f2ec');
    let most = 0; createBlobTracker({ root: s.root, source: c, canvas: s.layer, mode: 'dark', pointer: false, onBlobs: (t) => { most = Math.max(most, t.length); } });
    await T.sleep(500); return most;
  });
  assert.equal(n, 2);
});

it('tracker: with reduced motion a looping video stands still', async (page) => {
  const r = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), v = s.put(Object.assign(document.createElement('video'), { muted: true, loop: true, autoplay: true, playsInline: true, src: '/dots.webm' }));
    createBlobTracker({ root: s.root, source: v, canvas: s.layer });
    await T.sleep(1200); return { paused: v.paused, drawn: T.lit(s.layer) };
  });
  assert.equal(r.paused, true, 'the video is paused'); assert.ok(r.drawn > 100, 'the boxes are drawn');
}, { reducedMotion: 'reduce' });

it('tracker: stops moving when the visitor turns reduced motion on', async (page) => {
  await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); let x = 60; window.layer = s.layer;
    setInterval(() => { x = 60 + (x + 3) % 500; T.paint(c, [[x, 100]]); }, 16);
    createBlobTracker({ root: s.root, source: c, canvas: s.layer, pointer: false });
  });
  await sleep(500); await page.emulateMedia({ reducedMotion: 'reduce' }); await sleep(300);
  const frames = await page.evaluate(() => T.frames(800));
  assert.ok(frames <= 2, `${frames} frames in 0.8 s`);
});

it('tracker: start, stop and start again works, and stopping leaves nothing behind', async (page) => {
  const r = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas()); T.paint(c, [[100, 100]]);
    let n = 0; const go = () => createBlobTracker({ root: s.root, source: c, canvas: s.layer, onBlobs: (t) => { n = t.length; } });
    go().destroy(); n = 0; const second = go(); await T.sleep(400); const found = n;
    second.destroy(); const frames = await T.frames(500);
    return { found, frames, left: T.lit(s.layer), live: s.root.className };
  });
  assert.deepEqual(r, { found: 1, frames: 0, left: 0, live: '' });
});

it('tracker: a video from another site without permission stays a plain video', async (page) => {
  const live = await page.evaluate(async () => {
    const { createBlobTracker } = await import('/blob-tracker.js');
    const s = T.stage(), c = s.put(T.canvas());
    const img = Object.assign(new Image(), { src: location.origin.replace('127.0.0.1', 'localhost') + '/dots.png' }); await img.decode();
    c.getContext('2d').drawImage(img, 0, 0); // a canvas the browser won't let us read
    createBlobTracker({ root: s.root, source: c, canvas: s.layer }); await T.sleep(400);
    return s.root.className;
  });
  assert.equal(live, '');
});

// ---------------------------------------------------------------- tracked elements

it('elements: the drawing layer is in place inside a moved parent', async (page) => {
  const off = await page.evaluate(async () => {
    document.body.innerHTML = '<div style="transform:translate(50px,120px)"><section id="w" style="height:400px;width:600px"><div data-track style="width:200px;height:100px"></div></section></div>';
    const { trackElements } = await import('/blob-tracker.js');
    trackElements({ root: document.querySelector('#w'), labels: false, color: '#ff0000' }); await T.sleep(700);
    const c = document.querySelector('canvas'), b = c.getBoundingClientRect(), q = c.width / b.width, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x = 1e9, y = 1e9; for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 40) { x = Math.min(x, n % c.width); y = Math.min(y, (n / c.width) | 0); }
    return [b.left + x / q - 50, b.top + y / q - 120];
  });
  near(off[0], 0, 2, 'left edge of the box against its card'); near(off[1], 0, 2, 'top edge of the box against its card');
});

it('elements: a card added later gets a box, and a removed one loses it', async (page) => {
  const r = await page.evaluate(async () => {
    document.body.innerHTML = '<section id="w" style="position:relative;height:600px"><div data-track style="width:100px;height:60px"></div></section>';
    const root = document.querySelector('#w'), { trackElements } = await import('/blob-tracker.js');
    trackElements({ root, links: 'none', labels: false }); await T.sleep(400);
    const card = document.createElement('div'); card.dataset.track = ''; card.style.cssText = 'position:absolute;left:400px;top:300px;width:100px;height:60px';
    root.append(card); await T.sleep(900);
    const c = document.querySelector('canvas'), area = [390, 290, 120, 80], added = T.lit(c, area);
    card.remove(); await T.sleep(900);
    return { added, removed: T.lit(c, area) };
  });
  assert.ok(r.added > 60, `${r.added} pixels around the new card`); assert.equal(r.removed, 0);
});

it('elements: the box sits on its card while a phone shows its address bar', async (page) => {
  const top = await page.evaluate(async () => {
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true }); // the bar takes 80 px
    document.body.innerHTML = '<section id="w" style="height:800px"><div data-track style="position:absolute;left:40px;top:600px;width:200px;height:60px"></div></section>';
    const { trackElements } = await import('/blob-tracker.js');
    trackElements({ root: document.querySelector('#w'), links: 'none', labels: false }); await T.sleep(800);
    const c = document.querySelector('canvas'), b = c.getBoundingClientRect(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 40) return b.top + ((n / c.width) | 0) * b.height / c.height;
    return -1;
  });
  near(top, 600, 2, 'top of the box');
}, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });

it('elements: nothing is drawn over the text of a card', async (page) => {
  const n = await page.evaluate(async () => {
    document.body.innerHTML = '<section id="w" style="width:300px;padding:40px 0">' + '<div data-track style="height:120px;margin-bottom:30px"></div>'.repeat(3) + '</section>';
    const { trackElements } = await import('/blob-tracker.js');
    trackElements({ root: document.querySelector('#w') }); await T.sleep(900);
    const c = document.querySelector('canvas');
    return { inside: [...document.querySelectorAll('[data-track]')].reduce((sum, e) => { const r = e.getBoundingClientRect(); return sum + T.lit(c, [r.left + 18, r.top + 18, r.width - 36, r.height - 36]); }, 0), all: T.lit(c) };
  });
  assert.ok(n.all > 200, 'the boxes are drawn'); assert.equal(n.inside, 0, 'pixels over the text');
});

// ---------------------------------------------------------------- the motion engine

it('engine: a section arrives in the same time on every screen', async (page) => {
  const times = await page.evaluate(async () => {
    T.clock();
    const { createTouch } = await import('/touch-engine.js'), out = {};
    for (const hz of [60, 120, 144, 240]) {
      document.body.innerHTML = '<section style="height:4000px"></section>'; scrollTo(0, 0);
      let s; const e = createTouch({ root: document.querySelector('section'), progress: 'pin', pointer: false, render: (x) => { s = x; } });
      for (let i = 0; i < 10; i++) T.step(hz);
      scrollTo(0, 2000); dispatchEvent(new Event('scroll')); await T.sleep(30);
      const t = T.now(); for (let i = 0; i < 2000 && !(s.target > 0 && s.sp >= s.target * 0.9); i++) T.step(hz);
      out[hz] = Math.round(T.now() - t); e.destroy();
    }
    return out;
  });
  for (const hz of [120, 144, 240]) near(times[hz], times[60], 20, `ms to arrive at ${hz} Hz`);
});

it('engine: the spring moves in every frame at 120 Hz', async (page) => {
  const still = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<section style="height:600px"></section>';
    const root = document.querySelector('section'), { createTouch } = await import('/touch-engine.js'); let s;
    createTouch({ root, render: (x) => { s = x; } }); for (let i = 0; i < 5; i++) T.step(120);
    const to = (x) => root.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 100, pointerType: 'mouse', bubbles: true }));
    to(100); T.step(120); to(400);
    let n = 0, last = s.spring.x; for (let i = 0; i < 24; i++) { T.step(120); if (s.spring.x === last) n++; last = s.spring.x; }
    return n;
  });
  assert.equal(still, 0, 'frames in which the spring stood still');
});

it('engine: the hand stays after a mouse click', async (page) => {
  await page.evaluate(async () => {
    document.body.innerHTML = '<section style="height:600px"></section>';
    const { createTouch } = await import('/touch-engine.js'); createTouch({ root: document.querySelector('section'), render: (x) => { window.s = x; } });
  });
  await page.mouse.move(200, 200); await page.mouse.move(300, 300, { steps: 3 }); await page.mouse.down(); await page.mouse.up(); await sleep(100);
  assert.equal(await page.evaluate(() => s.pointer.on), true);
});

it('engine: a scrub on the last block of a page gets to the end', async (page) => {
  const p = await page.evaluate(async () => {
    document.body.innerHTML = '<div style="height:2000px"></div><div id="e" data-scrub="0.9" style="height:200px"></div><div style="height:60px"></div>';
    const { startScrubs } = await import('/touch-engine.js'); startScrubs(); scrollTo(0, 1e6); await T.sleep(1200);
    return Number(document.querySelector('#e').style.getPropertyValue('--p'));
  });
  assert.equal(p, 1);
});

it('engine: a scrub that moves its own block gives the same value', async (page) => {
  const [still, moving] = await page.evaluate(async () => {
    document.body.innerHTML = '<style>.a{height:200px}.m{translate:0 calc((1 - var(--p)) * 200px)}</style><div style="height:900px"></div><div class="a" data-scrub="0.9"></div><div style="height:2000px"></div>';
    const { startScrubs } = await import('/touch-engine.js'), e = document.querySelector('.a'), out = [];
    for (const c of ['a', 'a m']) { e.className = c; scrollTo(0, 0); const stop = startScrubs(); scrollTo(0, 500); await T.sleep(1200); out.push(Number(e.style.getPropertyValue('--p'))); stop(); }
    return out;
  });
  assert.ok(still > 0.2); near(moving, still, 0.01, '--p of the block that moves itself');
});

it('engine: the default spring stays calm and settles quickly', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<section style="height:600px"></section>';
    const root = document.querySelector('section'), { createTouch } = await import('/touch-engine.js'); let s;
    createTouch({ root, render: (x) => { s = x; } }); for (let i = 0; i < 5; i++) T.step(60);
    const to = (x) => root.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 100, pointerType: 'mouse', bubbles: true }));
    to(100); T.step(60); to(300);
    let peak = 100, lastMoving = 0;
    for (let i = 1; i <= 180; i++) {
      T.step(60);
      if (s.spring.x > peak) peak = s.spring.x;
      if (Math.abs(300 - s.spring.x) > 4) lastMoving = i;
    }
    return { overshoot: (peak - 300) / 200, settleMs: (lastMoving / 60) * 1000 };
  });
  assert.ok(r.overshoot <= 0.08, `spring overshot by ${(r.overshoot * 100).toFixed(0)}%`);
  assert.ok(r.settleMs <= 800, `spring took ${Math.round(r.settleMs)} ms to settle`);
});

it('engine: energy after the same scroll does not depend on section height', async (page) => {
  const out = await page.evaluate(async () => {
    T.clock();
    const { createTouch } = await import('/touch-engine.js'), peaks = [];
    for (const h of [1000, 8000]) {
      document.body.innerHTML = `<section style="height:${h}px"></section><div style="height:3000px"></div>`;
      scrollTo(0, 0);
      let s, peak = 0;
      const e = createTouch({ root: document.querySelector('section'), pointer: false, render: (x) => { s = x; } });
      for (let i = 0; i < 5; i++) T.step(60);
      for (let i = 0; i < 8; i++) { scrollBy(0, 10); dispatchEvent(new Event('scroll')); T.step(60); peak = Math.max(peak, s.energy); }
      peaks.push(peak); e.destroy();
    }
    return peaks;
  });
  assert.ok(out[0] > 0.08 && out[0] < 0.95, `energy should be in active range: ${out[0]}`);
  near(out[1], out[0], out[0] * 0.15, 'energy on a tall section vs a short one');
});

it('engine: drag follows the pointer, throws with momentum and sleeps when settled', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<div id="d" style="width:200px;height:120px"></div>';
    const root = document.querySelector('#d'), { createDrag } = await import('/touch-engine.js');
    let s;
    const drag = createDrag({ root, axis: 'x', bounds: [0, 600], render: (x) => { s = { ...x }; } });
    const fire = (type, x) => (type === 'pointerdown' ? root : window).dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 40, pointerType: 'mouse', button: 0, bubbles: true }));
    fire('pointerdown', 100); T.step(60);
    fire('pointermove', 130); T.step(60);
    fire('pointermove', 170); T.step(60);
    fire('pointermove', 220); const held = s.x; T.step(60);
    fire('pointerup', 220);
    const released = s.x;
    for (let i = 0; i < 180; i++) T.step(60);
    const settled = s.x, waiting = T.waiting();
    drag.destroy();
    return { held, released, settled, waiting };
  });
  near(r.held, 120, 1, '1:1 drag distance');
  assert.ok(r.settled > r.released + 120, `coasted from ${r.released} to ${r.settled}`);
  assert.ok(r.settled <= 600, `stayed within bounds: ${r.settled}`);
  assert.equal(r.waiting, 0, 'loop sleeps after coast settles');
});

it('engine: drag flick lands on the projected snap point', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<div id="d" style="width:200px;height:120px"></div>';
    const root = document.querySelector('#d'), { createDrag } = await import('/touch-engine.js');
    let s;
    const drag = createDrag({ root, axis: 'x', bounds: [0, 600], snap: [0, 300, 600], render: (x) => { s = { ...x }; } });
    const fire = (type, x) => (type === 'pointerdown' ? root : window).dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 40, pointerType: 'mouse', button: 0, bubbles: true }));
    // Drag only 90 px (closer to 0 than 300), at ~900 px/s so the projected stop lands on 300.
    fire('pointerdown', 100); T.step(60);
    for (const x of [115, 130, 145, 160, 175, 190]) { fire('pointermove', x); T.step(60); }
    fire('pointerup', 190);
    for (let i = 0; i < 180; i++) T.step(60);
    const landed = s.x, waiting = T.waiting();
    drag.destroy();
    return { landed, waiting };
  });
  near(r.landed, 300, 1, 'snapped to projected stop');
  assert.equal(r.waiting, 0, 'loop sleeps after snap');
});

it('engine: drag resists past bounds and springs back cleanly', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<div id="d" style="width:200px;height:120px"></div>';
    const root = document.querySelector('#d'), { createDrag } = await import('/touch-engine.js');
    let s;
    const drag = createDrag({ root, axis: 'x', bounds: [0, 200], rubberBand: 100, render: (x) => { s = { ...x }; } });
    const fire = (type, x) => (type === 'pointerdown' ? root : window).dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 40, pointerType: 'mouse', button: 0, bubbles: true }));
    fire('pointerdown', 300); T.step(60);
    fire('pointermove', 100); // pull -200 px past 0
    const pulled = s.x;
    fire('pointerup', 100);
    for (let i = 0; i < 120; i++) T.step(60);
    const back = s.x, waiting = T.waiting();
    drag.destroy();
    return { pulled, back, waiting };
  });
  assert.ok(r.pulled < 0 && r.pulled > -100, `rubber-band stretch: ${r.pulled}`);
  near(r.back, 0, 1, 'sprang back to lower bound');
  assert.equal(r.waiting, 0);
});

it('engine: drag is interruptible mid-throw and jumps cleanly with reduced motion', async (page) => {
  const caught = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<div id="d" style="width:200px;height:120px"></div>';
    const root = document.querySelector('#d'), { createDrag } = await import('/touch-engine.js');
    let s;
    const drag = createDrag({ root, axis: 'x', bounds: [0, 600], render: (x) => { s = { ...x }; } });
    const fire = (type, x) => (type === 'pointerdown' ? root : window).dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 40, pointerType: 'mouse', button: 0, bubbles: true }));
    fire('pointerdown', 100); T.step(60);
    fire('pointermove', 150); T.step(60);
    fire('pointermove', 220); T.step(60);
    fire('pointerup', 220);
    for (let i = 0; i < 5; i++) T.step(60);
    const mid = s.x;
    fire('pointerdown', 220); // catch mid-coast
    for (let i = 0; i < 10; i++) T.step(60);
    const held = s.x;
    fire('pointerup', 220);
    drag.destroy();
    return { mid, held };
  });
  near(caught.held, caught.mid, 0.5, 'caught mid-throw without drifting');
});

it('engine: drag jumps straight to snap with reduced motion', async (page) => {
  const r = await page.evaluate(async () => {
    T.clock();
    document.body.innerHTML = '<div id="d" style="width:200px;height:120px"></div>';
    const root = document.querySelector('#d'), { createDrag } = await import('/touch-engine.js');
    let s;
    const drag = createDrag({ root, axis: 'x', bounds: [0, 600], snap: [0, 300, 600], render: (x) => { s = { ...x }; } });
    const fire = (type, x) => (type === 'pointerdown' ? root : window).dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 40, pointerType: 'mouse', button: 0, bubbles: true }));
    fire('pointerdown', 100); T.step(60);
    fire('pointermove', 280); T.step(60);
    fire('pointerup', 280);
    const out = { x: s.x, waiting: T.waiting() };
    drag.destroy();
    return out;
  });
  assert.equal(r.x, 300);
  assert.equal(r.waiting, 0);
}, { reducedMotion: 'reduce' });

// ---------------------------------------------------------------- TouchDesigner point field (WebGL)

it('points: renders a still-loading image in WebGL in both dark and light themes', async (page) => {
  const r = await page.evaluate(async () => {
    const { createPointField } = await import('/touch-points.js');
    const s = T.stage(360, 240);
    const img = s.put(Object.assign(new Image(), { src: '/dots.png?wait=250' }));
    let readyPts = 0, theme = 'dark';
    const field = createPointField({
      root: s.root, source: img, canvas: s.layer, cols: 64,
      bg: () => (theme === 'dark' ? '#0c0c0b' : '#f4f2ec'),
      fg: () => (theme === 'dark' ? '#f2f1ec' : '#111110'),
      accent: () => (theme === 'dark' ? '#3b82f6' : '#2563eb'),
      onReady: ({ points }) => { readyPts = points; },
    });
    await T.sleep(900);
    const corner = () => {
      const t = T.canvas(s.layer.width, s.layer.height), g = t.getContext('2d');
      g.drawImage(s.layer, 0, 0);
      return [...g.getImageData(2, 2, 1, 1).data.slice(0, 3)];
    };
    const darkLit = T.lit(s.layer, undefined, (r, g, b) => r + g + b > 150);
    const darkCorner = corner();

    // Switch live via setTheme() to light paper: background turns bright, points become dark ink.
    theme = 'light';
    field.setTheme();
    await T.sleep(250);
    const lightInk = T.lit(s.layer, undefined, (r, g, b) => r < 190 && g < 190 && b < 190);
    const lightCorner = corner();

    // Strict Mode check: destroy() and re-create on the same canvas must work cleanly.
    field.destroy();
    const liveAfterDestroy = s.root.className;
    const second = createPointField({ root: s.root, source: img, canvas: s.layer, cols: 48, bg: '#0c0c0b', fg: '#f2f1ec' });
    await T.sleep(250);
    const remountPts = second.stats().points;
    second.destroy();
    return { readyPts, darkLit, darkCorner, lightInk, lightCorner, liveAfterDestroy, remountPts, liveEnd: s.root.className };
  });
  assert.ok(r.readyPts > 500, `sampled ${r.readyPts} points`);
  assert.ok(r.darkLit > 100, `dark theme drew ${r.darkLit} lit pixels`);
  assert.ok(r.darkCorner[0] < 30, `dark ground corner: ${r.darkCorner}`);
  assert.ok(r.lightInk > 100, `light theme drew ${r.lightInk} dark ink pixels`);
  assert.ok(r.lightCorner[0] > 220, `light ground corner: ${r.lightCorner}`);
  assert.equal(r.liveAfterDestroy, '');
  assert.ok(r.remountPts > 300, `remounted cleanly with ${r.remountPts} points`);
  assert.equal(r.liveEnd, '');
});

it('points: rests when idle is false, wakes on pointer, and stops when source is toggled on', async (page) => {
  await page.evaluate(async () => {
    const { createPointField } = await import('/touch-points.js');
    const s = T.stage(360, 240);
    const c = s.put(T.canvas(360, 240)); T.paint(c, [[180, 120]], 40);
    window.pfRoot = s.root;
    window.pf = createPointField({ root: s.root, source: c, canvas: s.layer, cols: 56, idle: false });
  });
  await sleep(900);
  const idleFrames = await page.evaluate(() => T.frames(800));
  assert.ok(idleFrames <= 3, `${idleFrames} frames at rest`);

  await page.mouse.move(180, 120);
  await page.mouse.move(260, 140, { steps: 5 });
  await sleep(150);
  const yawActive = await page.evaluate(() => Math.abs(window.pf.stats().yaw));
  assert.ok(yawActive > 0.01, `expected orbit on pointer, got yaw=${yawActive}`);

  await page.evaluate(() => window.pf.setOps({ source: true }));
  await sleep(200);
  const sourceState = await page.evaluate(async () => ({ live: window.pfRoot.classList.contains('points-live'), frames: await T.frames(600) }));
  assert.equal(sourceState.live, false);
  assert.equal(sourceState.frames, 0);
});

it('points: stops moving when reduced motion turns on', async (page) => {
  await page.evaluate(async () => {
    const { createPointField } = await import('/touch-points.js');
    const s = T.stage(360, 240);
    const c = s.put(T.canvas(360, 240)); T.paint(c, [[180, 120]], 40);
    createPointField({ root: s.root, source: c, canvas: s.layer, cols: 56, idle: true });
  });
  await sleep(400);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sleep(200);
  const frames = await page.evaluate(() => T.frames(700));
  assert.ok(frames <= 2, `${frames} frames after reduced motion turned on`);
});

it('points: falls back to plain media when WebGL is missing or CORS blocks pixels', async (page) => {
  const r = await page.evaluate(async () => {
    const { createPointField } = await import('/touch-points.js');
    // Case 1: cross-origin image without CORS permission
    const s1 = T.stage(320, 200);
    const img = s1.put(Object.assign(new Image(), { src: location.origin.replace('127.0.0.1', 'localhost') + '/dots.png' }));
    await img.decode();
    createPointField({ root: s1.root, source: img, canvas: s1.layer, cols: 40 });
    await T.sleep(300);

    // Case 2: WebGL unavailable
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, ...rest) { return /webgl/i.test(String(t)) ? null : orig.call(this, t, ...rest); };
    const s2 = T.stage(320, 200), c = s2.put(T.canvas(320, 200)); T.paint(c, [[160, 100]], 30);
    createPointField({ root: s2.root, source: c, canvas: s2.layer, cols: 40 });
    HTMLCanvasElement.prototype.getContext = orig;

    return { corsClass: s1.root.className, noGlClass: s2.root.className };
  });
  assert.deepEqual(r, { corsClass: '', noGlClass: '' });
});

// ---------------------------------------------------------------- the samples in the guides, copied as they are

const sample = (part) => /```css\n([\s\S]*?)```/.exec(readFileSync(join(SKILL, 'references/build-and-test.md'), 'utf8').split(part)[1])[1];
const TOKENS = ':root{--ease:cubic-bezier(.2,.7,.2,1);--accent:rgb(255,0,0)} .card{border:1px solid rgb(0,0,255);width:200px;height:100px}';

it('guide: the hover sample lets go after a tap on a phone', async (page) => {
  await page.setContent(`<meta name="viewport" content="width=device-width"><style>${TOKENS}${sample('### Level 1')}</style><div class="card" id="c"></div>`);
  await page.tap('#c'); await sleep(600);
  assert.equal(await page.$eval('#c', (e) => getComputedStyle(e).borderTopColor), 'rgb(0, 0, 255)');
}, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });

it('guide: the reveal sample shows its text without JavaScript', async (page) => {
  await page.setContent(`<style>${TOKENS}${sample('### Level 2')}</style><p class="rv" id="c">Important text</p>`);
  assert.equal(await page.locator('#c').evaluate((e) => getComputedStyle(e).opacity), '1');
}, { javaScriptEnabled: false });

it('guide: the pin sample makes the section long and holds it', async (page) => {
  const r = await page.evaluate(async (css) => {
    document.body.innerHTML = `<style>${css}</style><section class="method" id="method"><div class="method-stage">x</div></section><div style="height:1500px"></div>`;
    const { createTouch } = await import('/touch-engine.js');
    createTouch({ root: document.querySelector('#method'), progress: 'pin', liveClass: 'method-live', render() {} });
    scrollTo(0, 700); await T.sleep(200);
    return { height: document.querySelector('#method').offsetHeight / innerHeight, top: document.querySelector('.method-stage').getBoundingClientRect().top };
  }, sample('### Level 5'));
  near(r.height, 3, 0.05, 'screens of height'); near(r.top, 0, 1, 'top of the pinned part');
});

// ---------------------------------------------------------------- the page checker, on pages that are broken on purpose

const BROKEN = [
  ['a loop that never sleeps while its section is on screen', 'desktop-dark', [],
    '<section id="t" style="height:100vh"></section><div style="height:300vh"></div><script>let on=1;new IntersectionObserver(e=>{on=e[0].isIntersecting;if(on)requestAnimationFrame(f)}).observe(t);function f(){if(on)requestAnimationFrame(f)}</script>'],
  ['a block that spins with reduced motion on', 'reduced', [],
    '<style>@keyframes s{to{rotate:360deg}}#t{width:200px;height:200px;background:#f5c400;animation:s 2s linear infinite}</style><div id="t"></div><div style="height:150vh"></div>'],
  ['text that only JavaScript makes visible', null, [],
    '<style>#t{opacity:0}#t.in{opacity:1}</style><h1 id="t">Important text</h1><div style="height:150vh"></div><script>requestAnimationFrame(()=>t.classList.add("in"))</script>'],
  ['a dead pin behind a scene that moves by itself', 'desktop-dark', ['--dead', '#t', '--idle-ok'],
    '<style>#t{height:500vh}#t>div{position:sticky;top:0;height:100vh}</style><section id="t"><div><canvas width="900" height="600"></canvas></div></section><script>const x=document.querySelector("canvas").getContext("2d");(function f(n){x.fillStyle="hsl("+(n/10)%360+" 60% 50%)";x.fillRect(0,0,900,600);requestAnimationFrame(f)})(0)</script>'],
];
for (const [what, setup, flags, body] of BROKEN) {
  test(`checker: fails on ${what}`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'touch-broken-')), file = join(dir, 'page.html');
    try {
      writeFileSync(file, `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#111;color:#eee">${body}`);
      const r = spawnSync(process.execPath, [join(SKILL, 'scripts/touch_check.mjs'), file, '--at', '#t', ...(setup ? ['--only', setup] : []), ...flags, '--out', join(dir, 'out')], { encoding: 'utf8', cwd: dir });
      assert.match(r.stdout, /RESULT: FAIL/, r.stdout.slice(-400) + r.stderr.slice(-400));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
