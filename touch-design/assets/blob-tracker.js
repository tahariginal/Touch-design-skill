// blob-tracker.js: blob tracking as described in references/blob-tracking.md. One dependency-free ES module.
//
//   createBlobTracker(opts)  finds bright, dark, moving or keyed regions in a video, image or canvas, keeps an ID for
//                            each with velocity prediction, and draws eased boxes, corner brackets, real labels and
//                            linking paths on an overlay canvas. It can also track the cursor or a finger.
//   trackElements(opts)      the same look for chosen DOM elements ([data-track]) as they scroll through a section.
//
// Both return { setTheme(), wake(), destroy() } (trackElements returns a destroy function with those methods on it).
// The plain media is the default: the root only gets its live class once tracking can run.
//
// Options for createBlobTracker (defaults in brackets):
//   root          element that gets liveClass while live; the overlay canvas covers it
//   source        <video>, <img> or <canvas> to read pixels from (same-origin, or CORS with crossorigin="anonymous")
//   canvas        the overlay <canvas>, absolutely positioned over root, aria-hidden
//   mode          'bright' | 'dark' | 'motion' | 'key'                                   ['bright']
//   key           [r, g, b] colour for mode 'key'                                        [[59, 130, 246]]
//   sampleWidth   width of the copy that detection reads, in px                          [160]
//   detectHz      detection ticks per second while the source changes                    [20]
//   threshold     'auto' (top share of scores, with a floor) or a fixed score 0 to 255   ['auto']
//   topShare      share of pixels kept by the auto threshold                             [0.06]
//   floor         lowest auto threshold                                      [140 bright/dark, 30 motion, 150 key]
//   follow        damping of the boxes towards their blobs (lower sticks closer)         [0.72]
//   minArea, maxArea  blob size limits, as shares of the sample                          [0.0012, 0.3]
//   maxBlobs      largest blobs kept per tick                                            [8]
//   maxDist       matching distance, as a share of the frame's diagonal                  [0.12]
//   hold          ticks a lost track keeps its box before it fades out                   [8]
//   live          keep detecting: true, false, or null for auto (video while playing, canvas while changing, image once) [null]
//   pointer       track the cursor or finger as its own blob                             [true]
//   links         'chain' (in ID order) | 'nearest' | 'none'                             ['chain']
//   labels        draw labels with real values                                           [true]
//   inner         null | 'tint' (a faint accent fill inside each box)                    [null]
//   color, ink    accent and label colour: a string, or a function read on setTheme()    ['#2563eb', '#ffffff']
//   font          label font: a string or a function (defaults to 0.6875rem monospace)
//   lineWidth     in CSS px                                                              [1.25]
//   dprCap        highest pixel ratio for the overlay                                    [1.5]
//   liveClass     ['track-live']
//   onBlobs       called after each detection with the tracks (for your own use)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const damp = (v, t, k, dt) => {
  if (k <= 0) return t;
  const n = v + (t - v) * (1 - Math.pow(k, dt));
  return Math.abs(t - n) < 0.05 ? t : n;
};
const pad = (n, w = 3) => String(Math.max(0, Math.round(n))).padStart(w, '0');
const val = (x) => (typeof x === 'function' ? x() : x);
const rootRem = () => (typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16);
const defaultFont = () => {
  const px = Math.max(10, Math.round(rootRem() * 0.6875 * 10) / 10);
  return `${px}px ui-monospace, SFMono-Regular, Menlo, monospace`;
};
const fontPx = (font) => parseFloat(font) || 11;
const reducedMedia = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null);

/** Continuous-time critically/lightly damped spring step: smooth on 60, 120, 144 and 240 Hz alike. */
function stepSpring2D(s, gx, gy, dtSec, omega = 16, zeta = 0.85) {
  const sub = Math.max(1, Math.ceil(dtSec / 0.008));
  const h = dtSec / sub;
  for (let i = 0; i < sub; i++) {
    const ax = (gx - s.x) * omega * omega - 2 * zeta * omega * s.vx;
    const ay = (gy - s.y) * omega * omega - 2 * zeta * omega * s.vy;
    s.vx += ax * h; s.vy += ay * h;
    s.x += s.vx * h; s.y += s.vy * h;
  }
}

/** Where the source's pixels land inside its own box, for object-fit cover, contain or fill. */
function fitRect(sw, sh, box, fit) {
  if (!sw || !sh || fit === 'fill' || !fit) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const s = fit === 'contain' ? Math.min(box.w / sw, box.h / sh) : Math.max(box.w / sw, box.h / sh);
  const w = sw * s, h = sh * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Pick facing edges between two boxes so linking paths stay in the gaps between cards. */
function linkPoints(a, b, opt) {
  if (opt.avoidBoxes) {
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    if (b.y >= a.y + a.h - 2) return [acx, a.y + a.h, bcx, b.y, true];
    if (a.y >= b.y + b.h - 2) return [acx, a.y, bcx, b.y + b.h, true];
    if (b.x >= a.x + a.w - 2) return [a.x + a.w, acy, b.x, bcy, false];
    if (a.x >= b.x + b.w - 2) return [a.x, acy, b.x + b.w, bcy, false];
  }
  const ay = opt.anchor === 'top' ? a.y : a.y + a.h / 2;
  const by = opt.anchor === 'top' ? b.y : b.y + b.h / 2;
  return [a.x + a.w / 2, ay, b.x + b.w / 2, by, false];
}

/** Shared drawing: brackets, optional crosshair, edge-safe labels and links, in the material's line and accent. */
function drawTracks(ctx, tracks, opt, now, look, W, H) {
  const { color, ink, font, lineWidth } = look;
  const fs = fontPx(font);
  const lh = Math.ceil(fs * 1.35);
  const padX = Math.max(4, Math.round(fs * 0.4));
  ctx.lineWidth = lineWidth; ctx.font = font; ctx.textBaseline = 'middle';
  const shown = tracks.filter((t) => t.alpha > 0.01).sort((a, b) => a.id - b.id);

  if (opt.links && opt.links !== 'none' && shown.length > 1) {
    ctx.save();
    if (opt.avoidBoxes) {
      // Exclude box interiors so linking lines never cross card text in any layout.
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      for (const b of shown) {
        const ix = b.x + 2, iy = b.y + 2, iw = Math.max(0, b.w - 4), ih = Math.max(0, b.h - 4);
        if (iw > 0 && ih > 0) ctx.rect(ix, iy, iw, ih);
      }
      ctx.clip('evenodd');
    }
    ctx.setLineDash([3, 4]); ctx.strokeStyle = color;
    for (let i = 0; i < shown.length; i++) {
      const a = shown[i];
      let b = null;
      if (opt.links === 'chain') b = shown[i + 1] || null;
      else {
        let best = Infinity;
        for (const c of shown) {
          if (c === a || c.id < a.id) continue;
          const d = Math.hypot(c.x - a.x, c.y - a.y);
          if (d < best) { best = d; b = c; }
        }
      }
      if (!b) continue;
      ctx.globalAlpha = 0.55 * Math.min(a.alpha, b.alpha);
      const [ax, ay, bx, by, vertical] = linkPoints(a, b, opt);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      if (vertical) {
        const my = (ay + by) / 2;
        ctx.lineTo(ax, my); ctx.lineTo(bx, my); ctx.lineTo(bx, by);
      } else {
        ctx.lineTo(bx, ay); ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  const placed = [];
  const hit = (r) => placed.some((p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h);
  const placeLabel = (t, text) => {
    const rw = ctx.measureText(text).width + padX * 2;
    const maxX = Math.max(2, W - rw - 2);
    const rx = clamp(t.x, 2, maxX);
    let ry = t.y - lh - 2;
    if (ry < 2) {
      const below = t.y + t.h + 2;
      if (below + lh <= H - 2) ry = below;
      else ry = opt.avoidBoxes ? Math.max(2, Math.min(H - lh - 2, below)) : clamp(t.y + 2, 2, Math.max(2, H - lh - 2));
    }
    return { x: rx, y: ry, w: rw, h: lh };
  };

  for (const t of shown) {
    const g = smooth(clamp((now - t.born) / 220, 0, 1)); // the box draws in from its centre
    const cx = t.x + t.w / 2, cy = t.y + t.h / 2, w = t.w * (0.6 + 0.4 * g), h = t.h * (0.6 + 0.4 * g);
    const x = cx - w / 2, y = cy - h / 2, L = clamp(Math.min(w, h) * 0.18, 6, 14) * g;
    ctx.globalAlpha = t.alpha;
    if (opt.inner === 'tint') { ctx.save(); ctx.globalAlpha = 0.1 * t.alpha; ctx.fillStyle = color; ctx.fillRect(x, y, w, h); ctx.restore(); }
    ctx.strokeStyle = color; ctx.globalAlpha = 0.28 * t.alpha; ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.globalAlpha = t.alpha; ctx.beginPath();
    ctx.moveTo(x, y + L); ctx.lineTo(x, y); ctx.lineTo(x + L, y);
    ctx.moveTo(x + w - L, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + L);
    ctx.moveTo(x + w, y + h - L); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - L, y + h);
    ctx.moveTo(x + L, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - L);
    if (opt.crosshair !== false) {
      ctx.moveTo(cx - 3, cy); ctx.lineTo(cx + 3, cy); ctx.moveTo(cx, cy - 3); ctx.lineTo(cx, cy + 3);
    }
    ctx.stroke();
    if (opt.labels !== false && t.label) {
      let text = t.label;
      let r = placeLabel({ x, y, w, h }, text);
      if (hit(r)) {
        text = text.split('  ')[0];
        r = placeLabel({ x, y, w, h }, text);
      }
      if (!hit(r)) {
        placed.push(r);
        ctx.fillStyle = color; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = ink; ctx.fillText(text, r.x + padX, r.y + r.h / 2 + 0.5);
      }
    }
  }
  ctx.globalAlpha = 1;
}

export function createBlobTracker(o) {
  const root = o.root, canvas = o.canvas, src = o.source, live = o.liveClass || 'track-live';
  const restore = () => root && root.classList.remove(live);
  const none = { setTheme() {}, wake() {}, destroy: restore };
  if (!root || !canvas || !src) return none;
  restore();
  const ctx = canvas.getContext('2d');
  const sample = document.createElement('canvas');
  const sctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx || !sctx) return none;

  const mode = o.mode || 'bright';
  const opt = {
    sampleWidth: o.sampleWidth || 160, detectHz: o.detectHz || 20, threshold: o.threshold ?? 'auto',
    topShare: o.topShare ?? 0.06, floor: o.floor ?? (mode === 'motion' ? 30 : mode === 'key' ? 150 : 140),
    minArea: o.minArea ?? 0.0012, maxArea: o.maxArea ?? 0.3, maxBlobs: o.maxBlobs ?? 8, maxDist: o.maxDist ?? 0.12,
    hold: o.hold ?? 8, links: o.links ?? 'chain', labels: o.labels, inner: o.inner ?? null, key: o.key || [59, 130, 246],
    lineWidth: o.lineWidth ?? 1.25, dprCap: o.dprCap ?? 1.5, follow: o.follow ?? 0.72, crosshair: o.crosshair ?? true,
  };
  const isVideo = typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement;
  const isImage = typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement;
  const isCanvas = !isVideo && !isImage;
  const mq = reducedMedia();
  let reduced = Boolean(mq && mq.matches);
  const look = {};
  const readLook = () => {
    const cssAccent = typeof getComputedStyle === 'function' ? getComputedStyle(root).getPropertyValue('--accent').trim() : '';
    look.color = val(o.color) || cssAccent || '#2563eb';
    look.ink = val(o.ink) || '#ffffff';
    look.font = val(o.font) || defaultFont();
    look.lineWidth = opt.lineWidth * (rootRem() / 16);
  };

  let W = 0, H = 0, q = 1, sw = 0, sh = 0, lastNW = 0, lastNH = 0, area = { x: 0, y: 0, w: 0, h: 0 };
  let lum = null, prev = null, prevSample = null, mask = null, labels = null, stack = null, hist = new Uint32Array(256);
  let tracks = [], nextId = 1, raf = 0, last = 0, lastDetect = -1e9, running = false, near = false, destroyed = false;
  let need = 2, rez = 0, probeTimer = 0, stillTicks = 0, mediaFailed = false;
  const pointer = { x: 0, y: 0, on: false, type: '', energy: 0 };
  const ps = { x: 0, y: 0, vx: 0, vy: 0, w: 28, alpha: 0, born: 0 };

  const srcSize = () => isVideo ? [src.videoWidth, src.videoHeight] : isImage ? [src.naturalWidth, src.naturalHeight] : [src.width, src.height];
  const ready = () => {
    if (mediaFailed) return false;
    const [a, b] = srcSize();
    return a > 0 && b > 0 && (!isVideo || (src.readyState >= 2 && !src.error)) && (!isImage || (src.complete && a > 0));
  };
  const canvasAsleep = () => isCanvas && o.live == null && stillTicks >= 6;
  const sourceLive = () => {
    if (!ready()) return false;
    if (o.live != null) return Boolean(o.live);
    if (isVideo) return !src.paused && !src.ended;
    if (isImage) return false;
    return !canvasAsleep();
  };

  const pauseReducedVideo = () => {
    if (reduced && isVideo && (src.loop || src.autoplay) && !src.paused) {
      try { src.pause(); } catch { /* ignore */ }
    }
  };

  const measure = () => {
    const r = root.getBoundingClientRect(), b = src.getBoundingClientRect();
    const prevArea = area;
    W = r.width; H = r.height; q = Math.min(window.devicePixelRatio || 1, opt.dprCap);
    canvas.width = Math.max(1, Math.round(W * q)); canvas.height = Math.max(1, Math.round(H * q));
    const [nw, nh] = srcSize();
    lastNW = nw; lastNH = nh;
    area = fitRect(nw, nh, { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height }, getComputedStyle(src).objectFit);
    // Keep existing boxes aligned when the element changes size on its own.
    if (prevArea.w > 0 && prevArea.h > 0 && area.w > 0 && area.h > 0 && (prevArea.w !== area.w || prevArea.h !== area.h)) {
      const rx = area.w / prevArea.w, ry = area.h / prevArea.h;
      for (const t of tracks) {
        t.x = area.x + (t.x - prevArea.x) * rx; t.y = area.y + (t.y - prevArea.y) * ry;
        t.w *= rx; t.h *= ry;
        t.tx = area.x + (t.tx - prevArea.x) * rx; t.ty = area.y + (t.ty - prevArea.y) * ry;
        t.tw *= rx; t.th *= ry;
        t.cx = area.x + (t.cx - prevArea.x) * rx; t.cy = area.y + (t.cy - prevArea.y) * ry;
        t.vx *= rx; t.vy *= ry;
      }
    }
    if (nw && nh) {
      sw = Math.max(16, Math.min(opt.sampleWidth, nw)); sh = Math.max(9, Math.round(sw * nh / nw));
      if (sample.width !== sw || sample.height !== sh || !lum) {
        sample.width = sw; sample.height = sh;
        const n = sw * sh;
        lum = new Uint8ClampedArray(n); prev = null; prevSample = null;
        mask = new Uint8Array(n); labels = new Int32Array(n); stack = new Int32Array(n);
      }
    }
    readLook();
    need = 2;
  };

  // One detection tick: sample, score, threshold, label connected regions, measure, filter.
  const detect = () => {
    if (!ready()) return null;
    const [nw, nh] = srcSize();
    if (!lum || nw !== lastNW || nh !== lastNH) measure();
    if (!lum) return null;
    let px;
    try { sctx.drawImage(src, 0, 0, sw, sh); px = sctx.getImageData(0, 0, sw, sh).data; } catch { return 'blocked'; }

    const n = sw * sh, [kr, kg, kb] = opt.key;
    hist.fill(0);
    const score = mask;
    const had = prev;
    if (mode === 'motion' && !prev) prev = new Uint8ClampedArray(n);
    let diffPixels = 0;
    const checkStatic = isCanvas && o.live == null;
    if (checkStatic && !prevSample) prevSample = new Uint8ClampedArray(n);

    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const l = (0.2126 * px[j] + 0.7152 * px[j + 1] + 0.0722 * px[j + 2]) | 0;
      if (checkStatic) {
        if (Math.abs(l - prevSample[i]) > 2) diffPixels++;
        prevSample[i] = l;
      }
      let s;
      if (mode === 'motion') { s = had ? Math.min(255, Math.abs(l - prev[i]) * 3) : 0; prev[i] = l; }
      else if (mode === 'dark') s = 255 - l;
      else if (mode === 'key') { const d = Math.hypot(px[j] - kr, px[j + 1] - kg, px[j + 2] - kb); s = Math.max(0, 255 - d * 1.4) | 0; }
      else s = l;
      lum[i] = l; score[i] = s; hist[s]++;
    }

    if (checkStatic) {
      if (diffPixels === 0 && tracks.length >= 0 && lastDetect > -1e8) stillTicks++;
      else stillTicks = 0;
    }

    let th = opt.threshold;
    if (th === 'auto') {
      let acc = 0, keep = n * opt.topShare;
      th = 255;
      while (th > 0 && acc + hist[th] < keep) acc += hist[th--];
      th = Math.max(th, opt.floor);
    }
    for (let i = 0; i < n; i++) mask[i] = score[i] >= th ? 1 : 0;

    labels.fill(0);
    const blobs = [], minA = Math.max(2, n * opt.minArea), maxA = n * opt.maxArea;
    let lab = 0;
    for (let i = 0; i < n; i++) {
      if (!mask[i] || labels[i]) continue;
      lab++;
      let sp = 0, count = 0, wsum = 0, wx = 0, wy = 0, x0 = sw, y0 = sh, x1 = 0, y1 = 0;
      stack[sp++] = i; labels[i] = lab;
      while (sp) {
        const k = stack[--sp], x = k % sw, y = (k / sw) | 0;
        const w = (mode === 'dark' ? 255 - lum[k] : lum[k]) + 1;
        count++; wsum += w; wx += (x + 0.5) * w; wy += (y + 0.5) * w;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= sh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= sw) continue;
            const m = yy * sw + xx;
            if (mask[m] && !labels[m]) { labels[m] = lab; stack[sp++] = m; }
          }
        }
      }
      if (count >= minA && count <= maxA) {
        const cx = wx / wsum, cy = wy / wsum;
        const boxCx = (x0 + x1 + 1) / 2, boxCy = (y0 + y1 + 1) / 2;
        const dx = clamp(cx - boxCx, -0.5, 0.5), dy = clamp(cy - boxCy, -0.5, 0.5);
        blobs.push({ count, cx, cy, x0: x0 + dx, y0: y0 + dy, w: x1 + 1 - x0, h: y1 + 1 - y0 });
      }
    }
    blobs.sort((a, b) => b.count - a.count);
    const sx = area.w / sw, sy = area.h / sh;
    return blobs.slice(0, opt.maxBlobs).map((b) => ({
      x: area.x + b.x0 * sx, y: area.y + b.y0 * sy, w: b.w * sx, h: b.h * sy,
      cx: area.x + b.cx * sx, cy: area.y + b.cy * sy, share: b.count / n,
    }));
  };

  // Greedy nearest-first matching with velocity prediction keeps IDs stable across crossings and fast motion.
  const match = (found, now) => {
    const maxD = Math.hypot(area.w, area.h) * opt.maxDist, pairs = [];
    tracks.forEach((t, ti) => {
      const dtPred = clamp((now - t.seen) / 1000, 0, 0.25);
      const pcx = t.cx + t.vx * dtPred, pcy = t.cy + t.vy * dtPred;
      found.forEach((f, fi) => {
        const d = Math.hypot(pcx - f.cx, pcy - f.cy);
        if (d <= maxD) pairs.push([d, ti, fi]);
      });
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const usedT = new Set(), usedF = new Set();
    for (const [, ti, fi] of pairs) {
      if (usedT.has(ti) || usedF.has(fi)) continue;
      usedT.add(ti); usedF.add(fi);
      const t = tracks[ti], f = found[fi];
      const dtSec = (now - t.seen) / 1000;
      if (dtSec > 0.004 && dtSec < 0.5) {
        const ivx = (f.cx - t.cx) / dtSec, ivy = (f.cy - t.cy) / dtSec;
        const beta = t.age <= 1 ? 1 : 0.48;
        t.vx += (ivx - t.vx) * beta;
        t.vy += (ivy - t.vy) * beta;
        if (Math.hypot(t.vx, t.vy) < 3) { t.vx = 0; t.vy = 0; }
      }
      Object.assign(t, { tx: f.x, ty: f.y, tw: f.w, th: f.h, cx: f.cx, cy: f.cy, share: f.share, lost: 0, seen: now });
      t.age++;
    }
    tracks.forEach((t, ti) => {
      if (!usedT.has(ti)) {
        t.lost++;
        t.vx *= 0.5; t.vy *= 0.5;
      }
    });
    found.forEach((f, fi) => {
      if (usedF.has(fi)) return;
      tracks.push({
        id: nextId++, x: f.x, y: f.y, w: f.w, h: f.h, tx: f.x, ty: f.y, tw: f.w, th: f.h,
        cx: f.cx, cy: f.cy, vx: 0, vy: 0, share: f.share, age: 1, lost: 0, alpha: 1, born: now, seen: now,
      });
    });
    tracks = tracks.filter((t) => t.lost <= opt.hold);
    for (const t of tracks) {
      t.label = `ID ${pad(t.id, 2)}  x ${pad(t.cx)} y ${pad(t.cy)}  ${(t.share * 100).toFixed(1)}%`;
    }
    if (o.onBlobs) o.onBlobs(tracks.map((t) => ({ ...t })));
  };

  const render = (dt, ms, now, snap) => {
    ctx.setTransform(q, 0, 0, q, 0, 0); ctx.clearRect(0, 0, W, H);
    const dtSec = ms / 1000;
    const maxLead = Math.max(0.12, 2.5 / opt.detectHz);
    let moving = false;
    for (const t of tracks) {
      const elapsed = (!snap && !t.lost && sourceLive()) ? clamp((now - t.seen) / 1000, 0, maxLead) : 0;
      const px = t.tx + t.vx * elapsed, py = t.ty + t.vy * elapsed;
      if (snap) { t.x = t.tx; t.y = t.ty; t.w = t.tw; t.h = t.th; t.born = -1e9; }
      else {
        const k = opt.follow;
        const stepX = !t.lost && sourceLive() ? t.vx * dtSec : 0;
        const stepY = !t.lost && sourceLive() ? t.vy * dtSec : 0;
        t.x = damp(t.x + stepX, px, k, dt);
        t.y = damp(t.y + stepY, py, k, dt);
        t.w = damp(t.w, t.tw, k, dt);
        t.h = damp(t.h, t.th, k, dt);
      }
      const a = t.lost ? 1 - t.lost / (opt.hold + 1) : 1;
      t.alpha = snap ? a : damp(t.alpha, a, 0.8, dt);
      if (t.x !== px || t.y !== py || t.w !== t.tw || t.h !== t.th || Math.abs(t.alpha - a) > 0.01 || now - t.born < 240) moving = true;
    }
    const all = tracks.slice();
    if (o.pointer !== false && !snap) {
      const gx = pointer.on ? pointer.x : ps.x, gy = pointer.on ? pointer.y : ps.y;
      stepSpring2D(ps, gx, gy, dtSec, 17, 0.86);
      pointer.energy *= Math.pow(0.93, dt); if (pointer.energy < 0.01) pointer.energy = 0;
      ps.w = damp(ps.w, 26 + pointer.energy * 22, 0.82, dt);
      const ringing = Math.hypot(ps.vx, ps.vy) > 1.5 || Math.hypot(gx - ps.x, gy - ps.y) > 0.2;
      if (!ringing) { ps.x = gx; ps.y = gy; ps.vx = ps.vy = 0; }
      ps.alpha = damp(ps.alpha, pointer.on ? 1 : 0, 0.82, dt);
      if (ringing || pointer.energy > 0 || Math.abs(ps.alpha - (pointer.on ? 1 : 0)) > 0.01) moving = true;
      if (ps.alpha > 0.01) {
        all.push({
          id: 0, x: ps.x - ps.w / 2, y: ps.y - ps.w / 2, w: ps.w, h: ps.w, alpha: ps.alpha, born: ps.born,
          label: `${pointer.type === 'touch' ? 'TOUCH' : 'CURSOR'}  x ${pad(ps.x)} y ${pad(ps.y)}`,
        });
      }
    }
    drawTracks(ctx, all, opt, now, look, W, H);
    return moving;
  };

  const clearProbe = () => { if (probeTimer) { clearTimeout(probeTimer); probeTimer = 0; } };
  const scheduleCanvasProbe = () => {
    if (probeTimer || destroyed || reduced || !running || !isCanvas || o.live != null) return;
    probeTimer = setTimeout(() => {
      probeTimer = 0;
      if (destroyed || reduced || !running) return;
      const now = performance.now();
      const found = detect();
      if (found === 'blocked') { destroy(); return; }
      if (found && stillTicks === 0) {
        match(found, now);
        lastDetect = now;
        wake();
      } else {
        scheduleCanvasProbe();
      }
    }, 240);
  };

  const frame = (now) => {
    raf = 0;
    if (!running || destroyed || reduced) return;
    const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.05, 2.2);
    last = now;
    const liveSrc = sourceLive();
    if ((liveSrc && now - lastDetect >= 1000 / opt.detectHz) || (need > 1 && ready())) {
      const found = detect();
      if (found === 'blocked') { destroy(); return; }
      if (found) { match(found, now); lastDetect = now; }
    }
    const moving = render(dt, ms, now, false);
    const keep = sourceLive() || moving || (need > 0 && ready());
    if (need > 0) need--;
    if (keep) {
      clearProbe();
      raf = requestAnimationFrame(frame);
    } else {
      last = 0;
      if (canvasAsleep()) scheduleCanvasProbe();
    }
  };

  const wake = () => {
    clearProbe();
    if (running && !raf && !destroyed && !reduced) { last = 0; raf = requestAnimationFrame(frame); }
  };

  // Reduced motion: one detection on the current frame, drawn once, still.
  const still = () => {
    pauseReducedVideo();
    if (!ready()) return;
    const found = detect();
    if (found === 'blocked') { destroy(); return; }
    if (found) { tracks = []; match(found, 0); }
    render(1, 16.7, 1e9, true);
  };

  const sync = () => {
    const go = near && !document.hidden && !reduced;
    if (go === running) return;
    running = go;
    if (go) {
      stillTicks = 0;
      need = 2;
      wake();
    } else {
      clearProbe();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      last = 0;
      // Drop stale previous-frame memory so returning to a still scene never triggers fake motion.
      prev = null;
      if (mode === 'motion') tracks = [];
    }
  };

  const onPointer = (e) => {
    if (reduced) return;
    const r = root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (!pointer.on) { ps.x = x; ps.y = y; ps.vx = ps.vy = 0; ps.born = performance.now(); }
    pointer.energy = Math.min(1, pointer.energy + Math.hypot(x - pointer.x, y - pointer.y) / 120);
    pointer.x = x; pointer.y = y; pointer.on = true; pointer.type = e.pointerType;
    wake();
  };
  const onLeave = (e) => {
    if (e.type === 'pointerleave' || e.pointerType !== 'mouse') {
      pointer.on = false;
      wake();
    }
  };
  const onMedia = (e) => {
    if (e && e.type === 'error') { mediaFailed = true; clearProbe(); return; }
    mediaFailed = false;
    pauseReducedVideo();
    measure();
    stillTicks = 0;
    need = 2;
    if (reduced) still(); else wake();
  };
  const onResize = () => {
    clearTimeout(rez);
    rez = setTimeout(() => {
      if (destroyed) return;
      measure();
      stillTicks = 0;
      need = 2;
      if (reduced) still(); else wake();
    }, 60);
  };
  const onReducedChange = () => {
    reduced = Boolean(mq && mq.matches);
    if (reduced) {
      running = false;
      clearProbe();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      last = 0;
      pointer.on = false;
      still();
    } else {
      sync();
    }
  };

  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => { near = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '30% 0px' })
    : null;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  const mediaEvents = ['loadedmetadata', 'loadeddata', 'canplay', 'play', 'playing', 'pause', 'seeked', 'load', 'error'];

  function destroy() {
    destroyed = true; running = false;
    clearProbe();
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(rez);
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
    root.removeEventListener('pointermove', onPointer); root.removeEventListener('pointerdown', onPointer);
    root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerup', onLeave); root.removeEventListener('pointercancel', onLeave);
    window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', sync);
    mediaEvents.forEach((ev) => src.removeEventListener(ev, onMedia));
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    restore();
  }

  readLook();
  root.classList.add(live);
  measure();
  window.addEventListener('resize', onResize);
  if (ro) { ro.observe(root); if (src !== root) ro.observe(src); }
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  mediaEvents.forEach((ev) => src.addEventListener(ev, onMedia));
  if (o.pointer !== false) {
    root.addEventListener('pointermove', onPointer, { passive: true });
    root.addEventListener('pointerdown', onPointer, { passive: true });
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerup', onLeave);
    root.addEventListener('pointercancel', onLeave);
  }
  document.addEventListener('visibilitychange', sync);
  if (reduced) {
    still();
  } else if (io) {
    io.observe(root);
  } else {
    near = true; sync();
  }

  return {
    setTheme() { readLook(); if (reduced) still(); else { need = 2; wake(); } },
    wake() { stillTicks = 0; if (reduced) still(); else wake(); },
    destroy,
  };
}

/**
 * Boxes every [data-track] element inside root as it scrolls through, on a fixed overlay clipped to root.
 * Boxes trail their element a little (damped), so scrolling feels tracked. Labels use data-track-label,
 * or the element's real position on screen.
 * Options: root, canvas (optional: one is made), selector ['[data-track]'], color, ink, font, links ['chain'],
 * anchor ['top': links run along the outer edges, off card text], lineWidth [1.25]
 */
export function trackElements(o) {
  const root = o.root, sel = o.selector || '[data-track]', live = o.liveClass || 'track-live';
  if (!root) return Object.assign(() => {}, { setTheme() {}, wake() {}, destroy() {} });
  let canvas = o.canvas, made = false;
  if (!canvas) { canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); root.appendChild(canvas); made = true; }
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '2' });
  const ctx = canvas.getContext('2d');
  if (!ctx) return Object.assign(() => {}, { setTheme() {}, wake() {}, destroy() {} });
  const opt = { links: o.links ?? 'chain', labels: o.labels, inner: o.inner ?? null, anchor: o.anchor ?? 'top', crosshair: false, avoidBoxes: true };
  const look = {};
  const readLook = () => {
    const cssAccent = typeof getComputedStyle === 'function' ? getComputedStyle(root).getPropertyValue('--accent').trim() : '';
    look.color = val(o.color) || cssAccent || '#2563eb';
    look.ink = val(o.ink) || '#ffffff';
    look.font = val(o.font) || defaultFont();
    look.lineWidth = (o.lineWidth ?? 1.25) * (rootRem() / 16);
  };
  const mq = reducedMedia();
  let reduced = Boolean(mq && mq.matches);
  let els = [...root.querySelectorAll(sel)];
  const tracks = new Map();
  let id = 1, raf = 0, last = 0, W = 0, H = 0, q = 1, running = false, destroyed = false;

  const size = () => {
    const cb = canvas.getBoundingClientRect();
    W = Math.max(1, cb.width || window.innerWidth);
    H = Math.max(1, cb.height || window.innerHeight);
    q = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(W * q));
    canvas.height = Math.max(1, Math.round(H * q));
    readLook();
  };

  const frame = (now) => {
    raf = 0; if (!running || destroyed) return;
    const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.05, 2.2); last = now;
    const cb = canvas.getBoundingClientRect();
    if (Math.abs(cb.width - W) > 1 || Math.abs(cb.height - H) > 1) size();
    ctx.setTransform(q, 0, 0, q, 0, 0); ctx.clearRect(0, 0, W, H);
    const rr = root.getBoundingClientRect();
    const clipTop = Math.max(0, rr.top - cb.top), clipBottom = Math.min(H, rr.bottom - cb.top);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rr.left - cb.left, clipTop, rr.width, Math.max(0, clipBottom - clipTop));
    ctx.clip();

    const activeSet = new Set(els);
    let moving = false;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const rx = r.left - cb.left, ry = r.top - cb.top;
      const on = r.bottom > cb.top && r.top < cb.top + H && r.width > 0 && r.height > 0;
      let t = tracks.get(el);
      if (on && !t) {
        t = { id: id++, x: rx, y: ry + (reduced ? 0 : 24), w: r.width, h: r.height, alpha: reduced ? 1 : 0, born: reduced ? -1e9 : now };
        tracks.set(el, t);
      }
      if (!t) continue;
      const k = reduced ? 0 : 0.8;
      t.x = damp(t.x, rx, k, dt); t.y = damp(t.y, ry, k, dt); t.w = damp(t.w, r.width, k, dt); t.h = damp(t.h, r.height, k, dt);
      t.alpha = reduced ? (on ? 1 : 0) : damp(t.alpha, on ? 1 : 0, 0.82, dt);
      if (reduced) t.born = -1e9;
      t.label = el.dataset.trackLabel || `ID ${pad(t.id, 2)}  y ${pad(r.top + r.height / 2)}`;
      if (t.x !== rx || t.y !== ry || t.w !== r.width || t.h !== r.height || Math.abs(t.alpha - (on ? 1 : 0)) > 0.01 || now - t.born < 240) moving = true;
      if (!on && t.alpha < 0.01) tracks.delete(el);
    }
    // Fade out elements that were removed from the DOM or no longer match the selector.
    for (const [el, t] of tracks) {
      if (activeSet.has(el)) continue;
      t.alpha = reduced ? 0 : damp(t.alpha, 0, 0.72, dt);
      if (t.alpha < 0.01) tracks.delete(el);
      else moving = true;
    }
    drawTracks(ctx, [...tracks.values()], opt, now, look, W, H);
    ctx.restore();
    if (moving && !reduced) raf = requestAnimationFrame(frame); else last = 0;
  };

  const wake = () => { if (running && !raf && !destroyed) { last = 0; raf = requestAnimationFrame(frame); } };
  const refreshEls = () => { els = [...root.querySelectorAll(sel)]; wake(); };
  const onResize = () => { size(); wake(); };
  const onReducedChange = () => { reduced = Boolean(mq && mq.matches); wake(); };

  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => {
        running = en[en.length - 1].isIntersecting && !document.hidden;
        canvas.style.display = running ? 'block' : 'none';
        wake();
      })
    : null;
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(refreshEls) : null;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;

  readLook(); size(); root.classList.add(live);
  if (io) io.observe(root); else { running = true; wake(); }
  if (mo) mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-track', 'data-track-label'] });
  if (ro) { ro.observe(root); ro.observe(canvas); }
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

  const destroy = () => {
    destroyed = true; running = false;
    if (raf) cancelAnimationFrame(raf);
    if (io) io.disconnect();
    if (mo) mo.disconnect();
    if (ro) ro.disconnect();
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
    removeEventListener('scroll', wake);
    removeEventListener('resize', onResize);
    if (window.visualViewport) window.visualViewport.removeEventListener('resize', onResize);
    if (made) canvas.remove(); else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
    root.classList.remove(live);
  };
  return Object.assign(destroy, { setTheme() { readLook(); wake(); }, wake, destroy });
}
