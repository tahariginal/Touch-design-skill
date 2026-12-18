// blob-tracker.js: blob tracking as described in references/blob-tracking.md. One dependency-free ES module.
//
//   createBlobTracker(opts)  finds bright, moving or keyed regions in a video, image or canvas, keeps an ID for each,
//                            and draws eased boxes, corner brackets, real labels and linking paths on an overlay canvas.
//                            It can also track the cursor or a finger as a blob of its own.
//   trackElements(opts)      the same look for chosen DOM elements ([data-track]) as they scroll through a section.
//
// Both return { setTheme(), wake(), destroy() } (trackElements returns a destroy function with those methods on it).
// The plain media is the default: the root only gets its live class once tracking can run.
//
// Options for createBlobTracker (defaults in brackets):
//   root          element that gets liveClass while live; the overlay canvas covers it
//   source        <video>, <img> or <canvas> to read pixels from (same-origin, or CORS with crossorigin="anonymous")
//   canvas        the overlay <canvas>, absolutely positioned over root, aria-hidden
//   mode          'bright' | 'motion' | 'key'                                            ['bright']
//   key           [r, g, b] colour for mode 'key'                                       [[245, 196, 0]]
//   sampleWidth   width of the copy that detection reads, in px                         [160]
//   detectHz      detection ticks per second while the source changes                   [20]
//   threshold     'auto' (top share of scores, with a floor) or a fixed score 0 to 255  ['auto']
//   topShare      share of pixels kept by the auto threshold                            [0.06]
//   floor         lowest auto threshold                                     [140 bright, 30 motion, 150 key]
//   follow        damping of the boxes towards their blobs (lower sticks closer)        [0.72]
//   minArea, maxArea  blob size limits, as shares of the sample                         [0.0012, 0.3]
//   maxBlobs      largest blobs kept per tick                                           [8]
//   maxDist       matching distance, as a share of the frame's diagonal                 [0.12]
//   hold          ticks a lost track keeps its box before it fades out                  [8]
//   live          keep detecting: true, false, or null for auto (video while playing, canvas always, image never) [null]
//   pointer       track the cursor or finger as its own blob                            [true]
//   links         'chain' (in ID order) | 'nearest' | 'none'                            ['chain']
//   labels        draw labels with real values                                          [true]
//   inner         null | 'tint' (a faint accent fill inside each box)                  [null]
//   color, ink    accent and label colour: a string, or a function read on setTheme()   ['#f5c400', '#ffffff']
//   font          label font: a string or a function                    ['10px ui-monospace, SFMono-Regular, Menlo, monospace']
//   lineWidth     in CSS px                                                             [1.25]
//   dprCap        highest pixel ratio for the overlay                                   [1.5]
//   liveClass     ['track-live']
//   onBlobs       called after each detection with the tracks (for your own use)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const damp = (v, t, k, dt) => { const n = v + (t - v) * (1 - Math.pow(k, dt)); return Math.abs(t - n) < 0.05 ? t : n; };
const pad = (n, w = 3) => String(Math.max(0, Math.round(n))).padStart(w, '0');
const val = (x) => (typeof x === 'function' ? x() : x);
const reducedQuery = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the source's pixels land inside its own box, for object-fit cover, contain or fill. */
function fitRect(sw, sh, box, fit) {
  if (!sw || !sh || fit === 'fill' || !fit) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const s = fit === 'contain' ? Math.min(box.w / sw, box.h / sh) : Math.max(box.w / sw, box.h / sh);
  const w = sw * s, h = sh * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Shared drawing: brackets, crosshair, label and links, in the material's line and accent. */
function drawTracks(ctx, tracks, opt, now, look) {
  const { color, ink, font, lineWidth } = look;
  ctx.lineWidth = lineWidth; ctx.font = font; ctx.textBaseline = 'bottom';
  const shown = tracks.filter((t) => t.alpha > 0.01).sort((a, b) => a.id - b.id);

  if (opt.links && opt.links !== 'none' && shown.length > 1) {
    ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = color;
    for (let i = 0; i < shown.length; i++) {
      const a = shown[i];
      let b = null;
      if (opt.links === 'chain') b = shown[i + 1] || null;
      else {
        let best = Infinity;
        for (const c of shown) { if (c === a || c.id < a.id) continue; const d = Math.hypot(c.x - a.x, c.y - a.y); if (d < best) { best = d; b = c; } }
      }
      if (!b) continue;
      ctx.globalAlpha = 0.55 * Math.min(a.alpha, b.alpha);
      const ay = opt.anchor === 'top' ? a.y : a.y + a.h / 2, by = opt.anchor === 'top' ? b.y : b.y + b.h / 2;
      ctx.beginPath(); ctx.moveTo(a.x + a.w / 2, ay);
      ctx.lineTo(b.x + b.w / 2, ay); ctx.lineTo(b.x + b.w / 2, by); // an elbow, 90 degrees
      ctx.stroke();
    }
    ctx.restore();
  }

  const placed = [];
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
    ctx.moveTo(cx - 3, cy); ctx.lineTo(cx + 3, cy); ctx.moveTo(cx, cy - 3); ctx.lineTo(cx, cy + 3);
    ctx.stroke();
    if (opt.labels !== false && t.label) {
      // Labels never pile up: a crowded one shrinks to its first word pair, and is dropped if it still collides.
      const hit = (r) => placed.some((p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h);
      let text = t.label, r = { x, y: y - 14, w: ctx.measureText(text).width + 8, h: 13 };
      if (hit(r)) { text = text.split('  ')[0]; r = { x, y: y - 14, w: ctx.measureText(text).width + 8, h: 13 }; }
      if (!hit(r)) {
        placed.push(r);
        ctx.fillStyle = color; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = ink; ctx.fillText(text, x + 4, y - 2.5);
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
    hold: o.hold ?? 8, links: o.links ?? 'chain', labels: o.labels, inner: o.inner ?? null, key: o.key || [245, 196, 0],
    lineWidth: o.lineWidth ?? 1.25, dprCap: o.dprCap ?? 1.5, follow: o.follow ?? 0.72,
  };
  const isVideo = typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement;
  const isImage = typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement;
  const reduced = reducedQuery();
  const look = {};
  const readLook = () => {
    look.color = val(o.color) || '#f5c400'; look.ink = val(o.ink) || '#ffffff';
    look.font = val(o.font) || '10px ui-monospace, SFMono-Regular, Menlo, monospace'; look.lineWidth = opt.lineWidth;
  };

  let W = 0, H = 0, q = 1, sw = 0, sh = 0, area = { x: 0, y: 0, w: 0, h: 0 };
  let lum = null, prev = null, mask = null, labels = null, stack = null, hist = new Uint32Array(256);
  let tracks = [], nextId = 1, raf = 0, last = 0, lastDetect = 0, running = false, near = false, destroyed = false, need = 2, rez = 0;
  const pointer = { x: 0, y: 0, on: false, type: '', energy: 0 }, ps = { x: 0, y: 0, vx: 0, vy: 0, w: 28 };
  let steps = 0;

  const srcSize = () => isVideo ? [src.videoWidth, src.videoHeight] : isImage ? [src.naturalWidth, src.naturalHeight] : [src.width, src.height];
  const ready = () => { const [a, b] = srcSize(); return a > 0 && b > 0 && (!isVideo || src.readyState >= 2) && (!isImage || src.complete); };
  const sourceLive = () => (o.live != null ? o.live : isVideo ? !src.paused && !src.ended : !isImage);

  const measure = () => {
    const r = root.getBoundingClientRect(), b = src.getBoundingClientRect();
    W = r.width; H = r.height; q = Math.min(window.devicePixelRatio || 1, opt.dprCap);
    canvas.width = Math.max(1, Math.round(W * q)); canvas.height = Math.max(1, Math.round(H * q));
    const [nw, nh] = srcSize();
    area = fitRect(nw, nh, { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height }, getComputedStyle(src).objectFit);
    if (nw && nh) {
      sw = Math.max(16, Math.min(opt.sampleWidth, nw)); sh = Math.max(9, Math.round(sw * nh / nw));
      if (sample.width !== sw || sample.height !== sh) {
        sample.width = sw; sample.height = sh;
        const n = sw * sh;
        lum = new Uint8ClampedArray(n); prev = null; mask = new Uint8Array(n); labels = new Int32Array(n); stack = new Int32Array(n);
      }
    }
    need = 2;
  };

  // One detection tick: sample, score, threshold, label connected regions, measure, filter.
  const detect = () => {
    if (!ready() || !lum) return null;
    let px;
    try { sctx.drawImage(src, 0, 0, sw, sh); px = sctx.getImageData(0, 0, sw, sh).data; } catch (e) { return 'blocked'; }
    const n = sw * sh, [kr, kg, kb] = opt.key;
    hist.fill(0);
    const score = mask; // reuse as scores first, then as the mask
    const had = prev;
    if (mode === 'motion' && !prev) prev = new Uint8ClampedArray(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const l = (0.2126 * px[j] + 0.7152 * px[j + 1] + 0.0722 * px[j + 2]) | 0;
      let s;
      if (mode === 'motion') { s = had ? Math.min(255, Math.abs(l - prev[i]) * 3) : 0; prev[i] = l; }
      else if (mode === 'key') { const d = Math.hypot(px[j] - kr, px[j + 1] - kg, px[j + 2] - kb); s = Math.max(0, 255 - d * 1.4) | 0; }
      else s = l;
      lum[i] = l; score[i] = s; hist[s]++;
    }
    let th = opt.threshold;
    if (th === 'auto') { let acc = 0, keep = n * opt.topShare; th = 255; while (th > 0 && acc + hist[th] < keep) acc += hist[th--]; th = Math.max(th, opt.floor); }
    for (let i = 0; i < n; i++) mask[i] = score[i] >= th ? 1 : 0;

    labels.fill(0);
    const blobs = [], minA = Math.max(2, n * opt.minArea), maxA = n * opt.maxArea;
    let lab = 0;
    for (let i = 0; i < n; i++) {
      if (!mask[i] || labels[i]) continue;
      lab++; let sp = 0, count = 0, sx = 0, sy = 0, x0 = sw, y0 = sh, x1 = 0, y1 = 0;
      stack[sp++] = i; labels[i] = lab;
      while (sp) {
        const k = stack[--sp], x = k % sw, y = (k / sw) | 0;
        count++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= sh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= sw) continue;
            const m = yy * sw + xx;
            if (mask[m] && !labels[m]) { labels[m] = lab; stack[sp++] = m; }
          }
        }
      }
      if (count >= minA && count <= maxA) blobs.push({ count, cx: sx / count, cy: sy / count, x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
    blobs.sort((a, b) => b.count - a.count);
    const sx = area.w / sw, sy = area.h / sh;
    return blobs.slice(0, opt.maxBlobs).map((b) => ({
      x: area.x + b.x0 * sx, y: area.y + b.y0 * sy, w: (b.x1 - b.x0) * sx, h: (b.y1 - b.y0) * sy,
      cx: area.x + b.cx * sx, cy: area.y + b.cy * sy, share: b.count / n,
    }));
  };

  // Greedy nearest-first matching keeps IDs from tick to tick.
  const match = (found, now) => {
    const maxD = Math.hypot(area.w, area.h) * opt.maxDist, pairs = [];
    tracks.forEach((t, ti) => found.forEach((f, fi) => {
      const d = Math.hypot(t.tx + t.tw / 2 - f.cx, t.ty + t.th / 2 - f.cy);
      if (d <= maxD) pairs.push([d, ti, fi]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const usedT = new Set(), usedF = new Set();
    for (const [, ti, fi] of pairs) {
      if (usedT.has(ti) || usedF.has(fi)) continue;
      usedT.add(ti); usedF.add(fi);
      const t = tracks[ti], f = found[fi];
      Object.assign(t, { tx: f.x, ty: f.y, tw: f.w, th: f.h, share: f.share, lost: 0 }); t.age++;
    }
    tracks.forEach((t, ti) => { if (!usedT.has(ti)) t.lost++; });
    found.forEach((f, fi) => {
      if (usedF.has(fi)) return;
      tracks.push({ id: nextId++, x: f.x, y: f.y, w: f.w, h: f.h, tx: f.x, ty: f.y, tw: f.w, th: f.h, share: f.share, age: 1, lost: 0, alpha: 1, born: now });
    });
    tracks = tracks.filter((t) => t.lost <= opt.hold);
    for (const t of tracks) {
      t.label = `ID ${pad(t.id, 2)}  x ${pad(t.tx + t.tw / 2)} y ${pad(t.ty + t.th / 2)}  ${(t.share * 100).toFixed(1)}%`;
    }
    if (o.onBlobs) o.onBlobs(tracks.slice());
  };

  const render = (dt, now, snap) => {
    ctx.setTransform(q, 0, 0, q, 0, 0); ctx.clearRect(0, 0, W, H);
    let moving = false;
    for (const t of tracks) {
      if (snap) { t.x = t.tx; t.y = t.ty; t.w = t.tw; t.h = t.th; t.born = -1e9; }
      else { const k = opt.follow; t.x = damp(t.x, t.tx, k, dt); t.y = damp(t.y, t.ty, k, dt); t.w = damp(t.w, t.tw, k, dt); t.h = damp(t.h, t.th, k, dt); }
      const a = t.lost ? 1 - t.lost / (opt.hold + 1) : 1;
      t.alpha = snap ? a : damp(t.alpha, a, 0.8, dt);
      if (t.x !== t.tx || t.y !== t.ty || t.w !== t.tw || t.h !== t.th || Math.abs(t.alpha - a) > 0.01 || now - t.born < 240) moving = true;
    }
    const all = tracks.slice();
    if (o.pointer !== false && !snap) {
      // The hand: a box on a spring, a little behind, that grows while the hand moves fast.
      const gx = pointer.on ? pointer.x : ps.x, gy = pointer.on ? pointer.y : ps.y;
      steps += dt;
      while (steps >= 1) { steps -= 1; ps.vx = (ps.vx + (gx - ps.x) * 0.07) * 0.84; ps.vy = (ps.vy + (gy - ps.y) * 0.07) * 0.84; ps.x += ps.vx; ps.y += ps.vy; }
      pointer.energy *= Math.pow(0.93, dt); if (pointer.energy < 0.01) pointer.energy = 0;
      ps.w = damp(ps.w, 26 + pointer.energy * 22, 0.82, dt);
      const ringing = Math.abs(ps.vx) + Math.abs(ps.vy) + Math.abs(gx - ps.x) + Math.abs(gy - ps.y) > 0.05;
      ps.alpha = damp(ps.alpha ?? 0, pointer.on ? 1 : 0, 0.82, dt);
      if (ringing || pointer.energy > 0 || Math.abs(ps.alpha - (pointer.on ? 1 : 0)) > 0.01) moving = true;
      if (ps.alpha > 0.01) {
        all.push({ id: 0, x: ps.x - ps.w / 2, y: ps.y - ps.w / 2, w: ps.w, h: ps.w, alpha: ps.alpha, born: ps.born ?? 0,
          label: `${pointer.type === 'touch' ? 'TOUCH' : 'CURSOR'}  x ${pad(ps.x)} y ${pad(ps.y)}` });
      }
    }
    drawTracks(ctx, all, opt, now, look);
    return moving;
  };

  const frame = (now) => {
    raf = 0;
    if (!running || destroyed) return;
    const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.5, 2.2);
    last = now;
    const liveSrc = sourceLive();
    let detected = false;
    if ((liveSrc && now - lastDetect >= 1000 / opt.detectHz) || need > 1) {
      const found = detect();
      if (found === 'blocked') { destroy(); return; }
      if (found) { match(found, now); detected = true; lastDetect = now; }
    }
    const moving = render(dt, now, false);
    const keep = liveSrc || moving || need > 0 || (!detected && !ready());
    if (need > 0) need--;
    if (keep) raf = requestAnimationFrame(frame); else last = 0;
  };

  const wake = () => { if (running && !raf && !destroyed) { last = 0; raf = requestAnimationFrame(frame); } };
  const sync = () => {
    const go = near && !document.hidden;
    if (go === running) return;
    running = go;
    if (go) { need = 2; wake(); } else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const onPointer = (e) => {
    const r = root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (!pointer.on) { ps.x = x; ps.y = y; ps.vx = ps.vy = 0; ps.born = performance.now(); }
    pointer.energy = Math.min(1, pointer.energy + Math.hypot(x - pointer.x, y - pointer.y) / 120);
    pointer.x = x; pointer.y = y; pointer.on = true; pointer.type = e.pointerType;
    wake();
  };
  const onLeave = (e) => { if (e.pointerType === 'mouse' || e.type !== 'pointerleave') { pointer.on = false; wake(); } };
  const onMedia = () => { need = 2; wake(); };
  const onResize = () => { clearTimeout(rez); rez = setTimeout(() => { if (!destroyed) { measure(); need = 2; reduced ? still() : wake(); } }, 160); };
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => { near = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '30% 0px' })
    : null;

  // Reduced motion: one detection on the current frame, drawn once, still.
  const still = () => {
    if (!ready()) return;
    const found = detect();
    if (found === 'blocked') { destroy(); return; }
    if (found) { tracks = []; match(found, 0); }
    render(1, 1e9, true);
  };

  function destroy() {
    destroyed = true; running = false;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(rez); if (io) io.disconnect();
    root.removeEventListener('pointermove', onPointer); root.removeEventListener('pointerdown', onPointer);
    root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerup', onLeave); root.removeEventListener('pointercancel', onLeave);
    window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', sync);
    ['play', 'playing', 'pause', 'seeked', 'loadeddata', 'load'].forEach((ev) => src.removeEventListener(ev, reduced ? still : onMedia));
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    restore();
  }

  readLook();
  root.classList.add(live);
  measure();
  window.addEventListener('resize', onResize);
  if (reduced) {
    ['loadeddata', 'seeked', 'load'].forEach((ev) => src.addEventListener(ev, still));
    still();
    return { setTheme() { readLook(); render(1, 1e9, true); }, wake() {}, destroy };
  }
  ['play', 'playing', 'pause', 'seeked', 'loadeddata', 'load'].forEach((ev) => src.addEventListener(ev, onMedia));
  if (o.pointer !== false) {
    root.addEventListener('pointermove', onPointer, { passive: true });
    root.addEventListener('pointerdown', onPointer, { passive: true });
    root.addEventListener('pointerleave', onLeave); root.addEventListener('pointerup', onLeave); root.addEventListener('pointercancel', onLeave);
  }
  document.addEventListener('visibilitychange', sync);
  if (io) io.observe(root); else { near = true; sync(); }
  return { setTheme() { readLook(); need = 2; wake(); }, wake, destroy };
}

/**
 * Boxes every [data-track] element inside root as it scrolls through, on a fixed overlay clipped to root.
 * Boxes trail their element a little (damped), so scrolling feels tracked. Labels use data-track-label,
 * or the element's real position on screen.
 * Options: root, canvas (optional: one is made), selector ['[data-track]'], color, ink, font, links ['chain'],
 * anchor ['top': links run along the top edges, off the text], lineWidth [1.25]
 */
export function trackElements(o) {
  const root = o.root, sel = o.selector || '[data-track]', live = o.liveClass || 'track-live';
  if (!root) return Object.assign(() => {}, { setTheme() {}, wake() {} });
  let canvas = o.canvas, made = false;
  if (!canvas) { canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true'); root.appendChild(canvas); made = true; }
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '2' });
  const ctx = canvas.getContext('2d');
  if (!ctx) return Object.assign(() => {}, { setTheme() {}, wake() {} });
  const opt = { links: o.links ?? 'chain', labels: o.labels, inner: o.inner ?? null, anchor: o.anchor ?? 'top' };
  const look = {};
  const readLook = () => { look.color = val(o.color) || '#f5c400'; look.ink = val(o.ink) || '#ffffff'; look.font = val(o.font) || '10px ui-monospace, SFMono-Regular, Menlo, monospace'; look.lineWidth = o.lineWidth ?? 1.25; };
  const reduced = reducedQuery();
  const els = [...root.querySelectorAll(sel)];
  const tracks = new Map();
  let id = 1, raf = 0, last = 0, W = 0, H = 0, q = 1, running = false, destroyed = false;

  const size = () => { W = innerWidth; H = innerHeight; q = Math.min(devicePixelRatio || 1, 1.5); canvas.width = Math.round(W * q); canvas.height = Math.round(H * q); };
  const frame = (now) => {
    raf = 0; if (!running || destroyed) return;
    const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.5, 2.2); last = now;
    ctx.setTransform(q, 0, 0, q, 0, 0); ctx.clearRect(0, 0, W, H);
    const rr = root.getBoundingClientRect();
    ctx.save(); ctx.beginPath(); ctx.rect(rr.left, Math.max(0, rr.top), rr.width, Math.min(H, rr.bottom) - Math.max(0, rr.top)); ctx.clip();
    let moving = false;
    for (const el of els) {
      const r = el.getBoundingClientRect(), on = r.bottom > 0 && r.top < H && r.width > 0;
      let t = tracks.get(el);
      if (on && !t) { t = { id: id++, x: r.left, y: r.top + 24, w: r.width, h: r.height, alpha: 0, born: now }; tracks.set(el, t); }
      if (!t) continue;
      const k = reduced ? 0 : 0.8;
      t.x = damp(t.x, r.left, k, dt); t.y = damp(t.y, r.top, k, dt); t.w = damp(t.w, r.width, k, dt); t.h = damp(t.h, r.height, k, dt);
      t.alpha = reduced ? (on ? 1 : 0) : damp(t.alpha, on ? 1 : 0, 0.82, dt);
      if (reduced) t.born = -1e9;
      t.label = el.dataset.trackLabel || `ID ${pad(t.id, 2)}  y ${pad(r.top + r.height / 2)}`;
      if (t.x !== r.left || t.y !== r.top || t.w !== r.width || t.h !== r.height || Math.abs(t.alpha - (on ? 1 : 0)) > 0.01 || now - t.born < 240) moving = true;
      if (!on && t.alpha < 0.01) tracks.delete(el);
    }
    drawTracks(ctx, [...tracks.values()], opt, now, look);
    ctx.restore();
    if (moving && !reduced) raf = requestAnimationFrame(frame); else last = 0;
  };
  const wake = () => { if (running && !raf && !destroyed) { last = 0; raf = requestAnimationFrame(frame); } };
  const io = new IntersectionObserver((en) => { running = en[en.length - 1].isIntersecting && !document.hidden; canvas.style.display = running ? 'block' : 'none'; wake(); });
  const onResize = () => { size(); wake(); };
  readLook(); size(); root.classList.add(live);
  io.observe(root);
  addEventListener('scroll', wake, { passive: true }); addEventListener('resize', onResize);
  const destroy = () => {
    destroyed = true; if (raf) cancelAnimationFrame(raf); io.disconnect();
    removeEventListener('scroll', wake); removeEventListener('resize', onResize);
    if (made) canvas.remove(); else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
    root.classList.remove(live);
  };
  return Object.assign(destroy, { setTheme() { readLook(); wake(); }, wake, destroy });
}
