// touch-engine.js: the satisfaction rules from references/satisfaction.md as one small, dependency-free ES module.
//
//   createTouch(opts)  a level-4 engine for one section: damped scroll progress, a cursor or finger on a calm
//                      frame-rate-independent spring, height-independent scroll energy, and a loop that sleeps at rest.
//   createDrag(opts)   a level-4 drag-and-throw engine: 1:1 tracking with rubber-band bounds, velocity projection
//                      on release, smooth coasting or velocity-preserving spring to snap points, and full interruptibility.
//   startScrubs(opts)  level 3: gives every [data-scrub] element a damped --p from 0 to 1, immune to self-transforms.
//   clamp, smooth, win, damp, stepSpring: the shared helpers.
//
// The plain document is the default. A section only gets its live class once the engine knows it can run,
// so reduced motion, an error or no JavaScript all leave a complete page.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (t) => t * t * (3 - 2 * t);
export const win = (x, a, b) => smooth(clamp((x - a) / (b - a), 0, 1));
/** Frame-rate independent damping. k near 1 is heavy, k near 0.7 answers almost at once. */
export const damp = (value, target, k, dt) => {
  if (k <= 0) return target;
  const next = value + (target - value) * (1 - Math.pow(k, dt));
  return Math.abs(target - next) < 0.00004 ? target : next;
};

/**
 * Continuous-time damped spring step for one axis.
 * Moves smoothly on every frame at 60, 120, 144 and 240 Hz with identical trajectory.
 * omega: natural frequency in rad/s (16 is crisp and calm).
 * zeta: damping ratio (0.72 gives ~4% overshoot; 1.0 gives zero overshoot).
 */
export function stepSpring(pos, vel, goal, dtSec, omega = 16, zeta = 0.72) {
  const sub = Math.max(1, Math.ceil(dtSec / 0.004));
  const h = dtSec / sub;
  let x = pos, v = vel;
  const w2 = omega * omega, c = 2 * zeta * omega;
  for (let i = 0; i < sub; i++) {
    const a = (goal - x) * w2 - c * v;
    v += a * h;
    x += v * h;
  }
  return [x, v];
}

const reducedMedia = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null);

/**
 * @param {object} o
 * @param {Element} o.root            the section. It gets `liveClass` while the engine runs.
 * @param {(s: object) => boolean|void} o.render  draws one frame. Return true to ask for another frame
 *                                    (for motion of your own). Gets the state described below.
 * @param {string}  [o.liveClass='touch-live']
 * @param {'through'|'pin'} [o.progress='through']  through: 0 as the root enters at the bottom, 1 as it leaves at the top.
 *                                    pin: 0 when its top reaches the top of the screen, 1 when its bottom reaches the bottom.
 * @param {number}  [o.weight=0.88]   damping of the scroll progress (see the table in satisfaction.md)
 * @param {boolean} [o.pointer=true]  follow the cursor and touch inside the root
 * @param {number}  [o.frequency=16]  pointer spring natural frequency (rad/s)
 * @param {number}  [o.dampingRatio=0.72] pointer spring damping ratio (0.72 ≈ 4% overshoot, 1 = none)
 * @param {boolean} [o.mouseOnly=false]  ignore touch and pen for the pointer
 * @param {() => void} [o.onTheme]    called by setTheme(), before a redraw
 *
 * State passed to render: { sp, target, dt, ms, energy, flow, reduced, W, H, q,
 *   pointer: { x, y, on, type }, spring: { x, y, vx, vy }, time }
 * @returns {{ setTheme(): void, wake(): void, destroy(): void }}
 */
export function createTouch(o) {
  const root = o.root, live = o.liveClass || 'touch-live';
  const restore = () => root && root.classList.remove(live);
  if (!root || typeof o.render !== 'function') return { setTheme() {}, wake() {}, destroy: restore };
  restore();

  const weight = o.weight ?? 0.88;
  // Support both physical (frequency / dampingRatio) and legacy (stiffness / friction) options.
  const omega = o.frequency ?? (o.stiffness != null ? Math.sqrt(Math.max(0.001, o.stiffness)) * 60 : 16);
  const zeta = o.dampingRatio ?? (o.friction != null ? clamp(-Math.log(clamp(o.friction, 0.1, 0.999)) * 60 / (2 * omega), 0.3, 1.5) : 0.72);

  const mq = reducedMedia();
  const state = {
    sp: 0, target: 0, dt: 1, ms: 16.7, energy: 0, flow: 0, reduced: Boolean(mq && mq.matches), W: 0, H: 0, q: 1, time: 0,
    pointer: { x: 0, y: 0, on: false, type: '' }, spring: { x: 0, y: 0, vx: 0, vy: 0 },
  };
  let raf = 0, last = 0, running = false, near = false, need = 2, destroyed = false, rez = 0;

  const travelPx = (r, vh) => (o.progress === 'pin' ? Math.max(1, r.height - vh) : Math.max(1, r.height + vh));
  const progress = () => {
    const vh = window.innerHeight || 800, r = root.getBoundingClientRect();
    if (o.progress === 'pin') return clamp(-r.top / Math.max(1, r.height - vh), 0, 1);
    return clamp((vh - r.top) / (r.height + vh), 0, 1);
  };
  const measure = () => {
    const r = root.getBoundingClientRect();
    state.W = r.width; state.H = r.height; state.q = Math.min(window.devicePixelRatio || 1, 1.5);
    need = 2;
  };

  const renderReduced = () => {
    measure();
    state.sp = state.target = 1;
    state.energy = 0;
    state.pointer.on = false;
    try { o.render(state); } catch (e) { destroy(); throw e; }
  };

  const frame = (now) => {
    raf = 0;
    if (!running || destroyed || state.reduced) return;
    const ms = Math.min(50, last ? now - last : 16.7);
    const dt = clamp(ms / 16.67, 0.05, 2.2);
    const dtSec = ms / 1000;
    const was = state.sp;
    last = now; state.dt = dt; state.ms = ms; state.time += ms;

    const vh = window.innerHeight || 800, r = root.getBoundingClientRect();
    state.target = o.progress === 'pin'
      ? clamp(-r.top / Math.max(1, r.height - vh), 0, 1)
      : clamp((vh - r.top) / (r.height + vh), 0, 1);
    state.sp = damp(state.sp, state.target, weight, dt);

    // Energy scales by real viewport heights moved, so short and tall sections feel identical.
    const movedVh = Math.abs(state.sp - was) * travelPx(r, vh) / vh;
    state.energy = Math.min(1, state.energy + movedVh * 3.5);
    state.energy *= Math.pow(0.95, dt);
    if (state.energy < 0.005) state.energy = 0;
    state.flow += state.energy * 0.012 * dt;

    // Continuous-time pointer spring: moves on every frame at 60, 120, 144 and 240 Hz.
    const p = state.pointer, s = state.spring, gx = p.on ? p.x : s.x, gy = p.on ? p.y : s.y;
    const [nx, nvx] = stepSpring(s.x, s.vx, gx, dtSec, omega, zeta);
    const [ny, nvy] = stepSpring(s.y, s.vy, gy, dtSec, omega, zeta);
    s.x = nx; s.vx = nvx; s.y = ny; s.vy = nvy;
    const ringing = Math.hypot(s.vx, s.vy) > 1.2 || Math.hypot(gx - s.x, gy - s.y) > 0.15;
    if (!ringing) { s.x = gx; s.y = gy; s.vx = 0; s.vy = 0; }

    let more = false;
    try { more = o.render(state) === true; } catch (e) { destroy(); throw e; }
    const moving = state.sp !== state.target || state.energy > 0 || ringing || more || need > 0;
    if (need > 0) need--;
    if (moving) raf = requestAnimationFrame(frame); else last = 0;
  };

  const wake = () => { if (running && !raf && !destroyed && !state.reduced) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const sync = () => {
    const go = near && !document.hidden && !state.reduced;
    if (go === running) return;
    running = go;
    if (go) { need = 2; wake(); } else if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
  };
  const onPointer = (e) => {
    if (state.reduced || o.pointer === false || (o.mouseOnly && e.pointerType !== 'mouse')) return;
    const r = root.getBoundingClientRect(), p = state.pointer;
    if (!p.on) { state.spring.x = e.clientX - r.left; state.spring.y = e.clientY - r.top; state.spring.vx = 0; state.spring.vy = 0; }
    p.x = e.clientX - r.left; p.y = e.clientY - r.top; p.on = true; p.type = e.pointerType;
    wake();
  };
  const onLeave = (e) => {
    if (e.type === 'pointerleave' || e.pointerType !== 'mouse') {
      state.pointer.on = false;
      wake();
    }
  };
  const onScroll = () => wake();
  const onResize = () => {
    clearTimeout(rez);
    rez = setTimeout(() => {
      if (destroyed) return;
      if (state.reduced) renderReduced(); else { measure(); wake(); }
    }, 100);
  };
  const onReducedChange = () => {
    state.reduced = Boolean(mq && mq.matches);
    if (state.reduced) {
      running = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      renderReduced();
    } else {
      state.sp = state.target = progress();
      sync();
    }
  };

  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => { near = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '50% 0px' })
    : null;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;

  root.classList.add(live);
  if (state.reduced) {
    renderReduced();
  } else {
    measure(); state.sp = state.target = progress();
    try { o.render(state); } catch (e) { restore(); throw e; }
  }

  if (io) io.observe(root); else { near = true; sync(); }
  if (ro) ro.observe(root);
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  root.addEventListener('pointermove', onPointer, { passive: true });
  root.addEventListener('pointerdown', onPointer, { passive: true });
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('pointerup', onLeave);
  root.addEventListener('pointercancel', onLeave);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', sync);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!destroyed) { if (state.reduced) renderReduced(); else { measure(); wake(); } } });

  function destroy() {
    destroyed = true; running = false;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(rez);
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
    root.removeEventListener('pointermove', onPointer); root.removeEventListener('pointerdown', onPointer);
    root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerup', onLeave);
    root.removeEventListener('pointercancel', onLeave);
    window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', sync);
    restore();
  }

  return {
    setTheme() { if (o.onTheme) o.onTheme(); if (state.reduced) o.render(state); else { need = 2; wake(); } },
    wake,
    destroy,
  };
}

/**
 * Drag and throw: tracks a pointer 1:1, stretches with rubber-band resistance past bounds,
 * coasts with momentum on release, or springs cleanly to the projected snap point with velocity handoff.
 *
 * @param {object} o
 * @param {Element} o.root              draggable element (gets `liveClass` while active)
 * @param {(s: object) => void} o.render  called with { x, y, vx, vy, dragging, progress, reduced }
 * @param {'x'|'y'|'both'} [o.axis='x']
 * @param {[number, number] | { x?: [number, number], y?: [number, number] }} [o.bounds]
 * @param {number[] | ((projected: number, current: number, v: number) => number)} [o.snap]  snap points along primary axis
 * @param {number} [o.decay=4.2]        coasting friction per second (higher stops sooner)
 * @param {number} [o.rubberBand=120]   softness of stretch past bounds (px; 0 for hard wall)
 * @param {number} [o.frequency=18]     spring natural frequency when snapping or returning to bounds
 * @param {number} [o.dampingRatio=0.86] spring damping ratio (calm settle)
 * @param {number} [o.threshold=4]      px of pointer travel before drag engages
 * @param {string} [o.liveClass='drag-live']
 * @returns {{ set(x: number, y?: number): void, to(x: number, y?: number): void, wake(): void, destroy(): void }}
 */
export function createDrag(o) {
  const root = o.root, live = o.liveClass || 'drag-live';
  const restore = () => root && root.classList.remove(live);
  if (!root || typeof o.render !== 'function') return { set() {}, to() {}, wake() {}, destroy: restore };

  const axis = o.axis || 'x';
  const useX = axis === 'x' || axis === 'both';
  const useY = axis === 'y' || axis === 'both';
  const bx = Array.isArray(o.bounds) ? (axis === 'y' ? null : o.bounds) : (o.bounds?.x || null);
  const by = Array.isArray(o.bounds) ? (axis === 'y' ? o.bounds : null) : (o.bounds?.y || null);
  const decay = o.decay ?? 4.2;
  const band = o.rubberBand ?? 120;
  const omega = o.frequency ?? 18;
  const zeta = o.dampingRatio ?? 0.86;
  const threshold = o.threshold ?? 4;

  const mq = reducedMedia();
  const state = { x: o.x ?? 0, y: o.y ?? 0, vx: 0, vy: 0, dragging: false, progress: 0, reduced: Boolean(mq && mq.matches) };
  let raf = 0, last = 0, destroyed = false, pointerId = null;
  let startPX = 0, startPY = 0, startX = 0, startY = 0, engaged = false;
  let goalX = null, goalY = null, samples = [];

  const rubber = (v, b) => {
    if (!b) return v;
    const [lo, hi] = b;
    if (v < lo) return band > 0 ? lo - band * (1 - 1 / (1 + (lo - v) / band)) : lo;
    if (v > hi) return band > 0 ? hi + band * (1 - 1 / (1 + (v - hi) / band)) : hi;
    return v;
  };
  const clampBound = (v, b) => (b ? clamp(v, b[0], b[1]) : v);
  const updateProgress = () => {
    const b = axis === 'y' ? by : bx;
    const v = axis === 'y' ? state.y : state.x;
    state.progress = b && b[1] !== b[0] ? clamp((v - b[0]) / (b[1] - b[0]), 0, 1) : 0;
  };
  const emit = () => { updateProgress(); o.render(state); };

  const pickSnap = (proj, cur, v, b) => {
    if (!o.snap) return null;
    if (typeof o.snap === 'function') return clampBound(o.snap(proj, cur, v), b);
    if (!o.snap.length) return null;
    let best = o.snap[0], bestD = Math.abs(proj - best);
    for (let i = 1; i < o.snap.length; i++) {
      const d = Math.abs(proj - o.snap[i]);
      if (d < bestD) { bestD = d; best = o.snap[i]; }
    }
    return clampBound(best, b);
  };

  const frame = (now) => {
    raf = 0;
    if (destroyed || state.dragging) return;
    const ms = Math.min(50, last ? now - last : 16.7);
    const dtSec = clamp(ms / 1000, 0.001, 0.05);
    last = now;

    let moving = false;
    const stepAxis = (pos, vel, b, goal, enabled) => {
      if (!enabled) return [pos, 0, false];
      // If we have an explicit goal or we are past bounds, spring toward the target preserving velocity.
      let g = goal, boundHit = false;
      if (g == null && b) {
        if (pos < b[0]) { g = b[0]; boundHit = true; }
        else if (pos > b[1]) { g = b[1]; boundHit = true; }
      }
      if (g != null) {
        const useZeta = boundHit ? Math.max(zeta, 1) : zeta;
        const [nx, nv] = stepSpring(pos, vel, g, dtSec, omega, useZeta);
        const still = Math.abs(nv) < 2 && Math.abs(g - nx) < 0.25;
        return still ? [g, 0, false, null] : [nx, nv, true, g];
      }
      // Free coasting with exponential decay (flywheel).
      const factor = Math.exp(-decay * dtSec);
      const nx = pos + (vel * (1 - factor)) / decay;
      const nv = vel * factor;
      // If coasting crosses a bound, lock goal onto that bound and hand off to a critically damped return.
      if (b && nx < b[0]) return [nx, nv, true, b[0]];
      if (b && nx > b[1]) return [nx, nv, true, b[1]];
      if (Math.abs(nv) < 4) return [nx, 0, false, null];
      return [nx, nv, true, null];
    };

    const [nx, nvx, mx, nextGX] = stepAxis(state.x, state.vx, bx, goalX, useX);
    const [ny, nvy, my, nextGY] = stepAxis(state.y, state.vy, by, goalY, useY);
    state.x = nx; state.vx = nvx; state.y = ny; state.vy = nvy;
    goalX = mx ? nextGX : null;
    goalY = my ? nextGY : null;
    moving = mx || my;
    emit();
    if (moving) raf = requestAnimationFrame(frame); else last = 0;
  };

  const wake = () => { if (!raf && !destroyed && !state.dragging) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  const onDown = (e) => {
    if (destroyed || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
    pointerId = e.pointerId;
    startPX = e.clientX; startPY = e.clientY;
    startX = state.x; startY = state.y;
    engaged = false;
    goalX = goalY = null;
    state.vx = 0; state.vy = 0;
    const now = performance.now();
    samples = [[now, e.clientX, e.clientY]];
    try { root.setPointerCapture(pointerId); } catch { /* synthetic events may not support capture */ }
  };

  const onMove = (e) => {
    if (pointerId == null || e.pointerId !== pointerId) return;
    const dx = e.clientX - startPX, dy = e.clientY - startPY;
    if (!engaged) {
      if (Math.hypot(useX ? dx : 0, useY ? dy : 0) < threshold) return;
      engaged = true;
      state.dragging = true;
    }
    const now = performance.now();
    samples.push([now, e.clientX, e.clientY]);
    const cutoff = now - 90;
    while (samples.length > 2 && samples[0][0] < cutoff) samples.shift();

    if (useX) state.x = rubber(startX + dx, bx);
    if (useY) state.y = rubber(startY + dy, by);
    emit();
  };

  const onUp = (e) => {
    if (pointerId == null || e.pointerId !== pointerId) return;
    try { root.releasePointerCapture(pointerId); } catch { /* ignore */ }
    pointerId = null;
    if (!engaged) return;
    engaged = false;
    state.dragging = false;

    // Velocity in px/s from the recent pointer window.
    const now = performance.now();
    const first = samples[0], lastS = samples[samples.length - 1];
    const dtSec = first && lastS ? (lastS[0] - first[0]) / 1000 : 0;
    const stale = lastS ? now - lastS[0] > 80 : true;
    const vx = !stale && useX && dtSec > 0.004 ? clamp((lastS[1] - first[1]) / dtSec, -4000, 4000) : 0;
    const vy = !stale && useY && dtSec > 0.004 ? clamp((lastS[2] - first[2]) / dtSec, -4000, 4000) : 0;
    state.vx = vx; state.vy = vy;

    if (state.reduced) {
      state.vx = 0; state.vy = 0;
      if (o.snap) {
        if (axis === 'y') state.y = pickSnap(state.y, state.y, 0, by) ?? clampBound(state.y, by);
        else state.x = pickSnap(state.x, state.x, 0, bx) ?? clampBound(state.x, bx);
      } else {
        if (useX) state.x = clampBound(state.x, bx);
        if (useY) state.y = clampBound(state.y, by);
      }
      goalX = goalY = null;
      emit();
      return;
    }

    // Projected landing positions if coasting freely under exponential decay.
    const projX = state.x + vx / decay;
    const projY = state.y + vy / decay;

    if (o.snap) {
      if (axis === 'y') goalY = pickSnap(projY, state.y, vy, by);
      else goalX = pickSnap(projX, state.x, vx, bx);
    } else {
      if (useX && bx) { if (state.x < bx[0]) goalX = bx[0]; else if (state.x > bx[1]) goalX = bx[1]; }
      if (useY && by) { if (state.y < by[0]) goalY = by[0]; else if (state.y > by[1]) goalY = by[1]; }
    }

    emit();
    wake();
  };

  const onReducedChange = () => { state.reduced = Boolean(mq && mq.matches); };

  root.classList.add(live);
  if (axis === 'x') root.style.touchAction = root.style.touchAction || 'pan-y';
  else if (axis === 'y') root.style.touchAction = root.style.touchAction || 'pan-x';
  else root.style.touchAction = root.style.touchAction || 'none';

  root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  emit();

  return {
    set(x, y = state.y) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      goalX = goalY = null; state.vx = state.vy = 0;
      if (useX) state.x = clampBound(x, bx);
      if (useY) state.y = clampBound(y, by);
      emit();
    },
    to(x, y = state.y) {
      if (state.reduced) {
        if (useX) state.x = clampBound(x, bx);
        if (useY) state.y = clampBound(y, by);
        state.vx = state.vy = 0; goalX = goalY = null;
        emit();
        return;
      }
      if (useX) goalX = clampBound(x, bx);
      if (useY) goalY = clampBound(y, by);
      wake();
    },
    wake,
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      root.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
      restore();
    },
  };
}

/** Untransformed document top of an element (ignores its own CSS transform / translate). */
function layoutTop(el) {
  let top = 0, cur = el;
  while (cur) { top += cur.offsetTop; cur = cur.offsetParent; }
  return top;
}

/**
 * Level 3: a damped --p from 0 to 1 on every [data-scrub] element, for CSS to use. No pin, no canvas.
 * data-scrub="0.6"  how many screen heights of scroll it takes, from when its top enters at the bottom
 * data-scrub="self" as long as the element is tall
 * Declare `--p: 1` in CSS as the default when 0 would hide something, and force it to 1 under reduced motion.
 */
export function startScrubs({ root = document, weight = 0.84 } = {}) {
  const els = [...root.querySelectorAll('[data-scrub]')].map((el) => ({ el, p: 0, top: 0, height: 0 }));
  const mq = reducedMedia();
  let reduced = Boolean(mq && mq.matches);
  const setAllOne = () => els.forEach((s) => { s.p = 1; s.el.style.setProperty('--p', '1'); });
  if (!els.length) return () => {};

  let raf = 0, last = 0, stopped = false, vh = window.innerHeight || 800, docH = document.documentElement.scrollHeight;
  const measure = () => {
    vh = window.innerHeight || 800;
    docH = document.documentElement.scrollHeight;
    for (const s of els) {
      s.top = layoutTop(s.el);
      s.height = s.el.offsetHeight || 1;
    }
  };
  const goal = (s) => {
    const a = s.el.dataset.scrub;
    const rawLen = a === 'self' ? s.height : (parseFloat(a) || 1) * vh;
    // Cap travel by what remains below the element on the page so the last block can still reach 1.
    const len = Math.max(1, Math.min(rawLen, Math.max(1, docH - s.top)));
    const rTop = s.top - window.scrollY;
    return clamp((vh - rTop) / len, 0, 1);
  };
  const tick = (now) => {
    raf = 0; if (stopped || reduced) return;
    const ms = Math.min(50, last ? now - last : 16.7);
    const dt = clamp(ms / 16.67, 0.05, 2.2);
    last = now;
    let moving = false;
    for (const s of els) {
      const g = goal(s), n = damp(s.p, g, weight, dt);
      if (n !== s.p) { s.p = n; s.el.style.setProperty('--p', n.toFixed(4)); }
      if (n !== g) moving = true;
    }
    if (moving) raf = requestAnimationFrame(tick); else last = 0;
  };
  const wake = () => { if (!raf && !stopped && !reduced) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  const onResize = () => { measure(); if (reduced) setAllOne(); else wake(); };
  const onReducedChange = () => {
    reduced = Boolean(mq && mq.matches);
    if (reduced) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      setAllOne();
    } else {
      measure(); wake();
    }
  };

  measure();
  if (reduced) {
    setAllOne();
  } else {
    els.forEach((s) => { s.p = goal(s); s.el.style.setProperty('--p', s.p.toFixed(4)); });
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  if (ro) ro.observe(document.documentElement);
  if (mq && mq.addEventListener) mq.addEventListener('change', onReducedChange);
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', onResize);

  return () => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    if (ro) ro.disconnect();
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onReducedChange);
    window.removeEventListener('scroll', wake);
    window.removeEventListener('resize', onResize);
  };
}
