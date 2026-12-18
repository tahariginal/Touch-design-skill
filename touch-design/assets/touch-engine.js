// touch-engine.js: the satisfaction rules from references/satisfaction.md as one small, dependency-free ES module.
//
//   createTouch(opts)  a level-4 engine for one section: damped scroll progress, a cursor or finger on a spring,
//                      energy that runs on the visitor, and a loop that sleeps when nothing moves.
//   startScrubs(opts)  level 3: gives every [data-scrub] element a damped --p from 0 to 1, for CSS to use.
//   clamp, smooth, win, damp: the shared helpers.
//
// The plain document is the default. A section only gets its live class once the engine knows it can run,
// so reduced motion, an error or no JavaScript all leave a complete page.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (t) => t * t * (3 - 2 * t);
export const win = (x, a, b) => smooth(clamp((x - a) / (b - a), 0, 1));
/** Frame-rate independent damping. k near 1 is heavy, k near 0.7 answers almost at once. */
export const damp = (value, target, k, dt) => {
  const next = value + (target - value) * (1 - Math.pow(k, dt));
  return Math.abs(target - next) < 0.00004 ? target : next;
};

const reducedQuery = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
 * @param {number}  [o.stiffness=0.05], [o.friction=0.88]  the pointer spring, per 60 Hz step
 * @param {boolean} [o.mouseOnly=false]  ignore touch and pen for the pointer
 * @param {() => void} [o.onTheme]    called by setTheme(), before a redraw
 *
 * State passed to render: { sp, target, dt, energy, flow, reduced, W, H, q,
 *   pointer: { x, y, on, type }, spring: { x, y, vx, vy }, time }
 * @returns {{ setTheme(): void, wake(): void, destroy(): void }}
 */
export function createTouch(o) {
  const root = o.root, live = o.liveClass || 'touch-live';
  const restore = () => root && root.classList.remove(live);
  if (!root || typeof o.render !== 'function') return { setTheme() {}, wake() {}, destroy: restore };
  restore();

  const weight = o.weight ?? 0.88, K = o.stiffness ?? 0.05, F = o.friction ?? 0.88;
  const state = {
    sp: 0, target: 0, dt: 1, energy: 0, flow: 0, reduced: reducedQuery(), W: 0, H: 0, q: 1, time: 0,
    pointer: { x: 0, y: 0, on: false, type: '' }, spring: { x: 0, y: 0, vx: 0, vy: 0 },
  };
  let raf = 0, last = 0, steps = 0, running = false, near = false, need = 2, destroyed = false, rez = 0;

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

  // Reduced motion: everything present, nothing moves. Draw the end state once, and again only on resize.
  if (state.reduced) {
    root.classList.add(live);
    measure(); state.sp = state.target = 1;
    try { o.render(state); } catch (e) { restore(); throw e; }
    const onR = () => { clearTimeout(rez); rez = setTimeout(() => { measure(); o.render(state); }, 160); };
    window.addEventListener('resize', onR);
    return {
      setTheme() { if (o.onTheme) o.onTheme(); o.render(state); },
      wake() {},
      destroy() { clearTimeout(rez); window.removeEventListener('resize', onR); restore(); },
    };
  }

  const frame = (now) => {
    raf = 0;
    if (!running || destroyed) return;
    const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.5, 2.2), was = state.sp;
    last = now; state.dt = dt; state.time += ms;
    state.target = progress();
    state.sp = damp(state.sp, state.target, weight, dt);

    // Energy builds while the visitor scrolls, and drains when they stop.
    state.energy = Math.min(1, state.energy + Math.abs(state.sp - was) * 40);
    state.energy *= Math.pow(0.965, dt); if (state.energy < 0.002) state.energy = 0;
    state.flow += state.energy * 0.012 * dt;

    // The pointer spring takes whole 60 Hz steps, so it rings the same on any screen.
    const p = state.pointer, s = state.spring, gx = p.on ? p.x : s.x, gy = p.on ? p.y : s.y;
    steps += dt;
    while (steps >= 1) { steps -= 1; s.vx = (s.vx + (gx - s.x) * K) * F; s.vy = (s.vy + (gy - s.y) * K) * F; s.x += s.vx; s.y += s.vy; }
    const ringing = Math.abs(s.vx) + Math.abs(s.vy) + Math.abs(gx - s.x) + Math.abs(gy - s.y) > 0.03;

    let more = false;
    try { more = o.render(state) === true; } catch (e) { destroy(); throw e; }
    const moving = state.sp !== state.target || state.energy > 0 || ringing || more || need > 0;
    if (need > 0) need--;
    if (moving) raf = requestAnimationFrame(frame); else last = 0;
  };

  const wake = () => { if (running && !raf && !destroyed) { last = 0; raf = requestAnimationFrame(frame); } };
  const sync = () => {
    const go = near && !document.hidden;
    if (go === running) return;
    running = go;
    if (go) { need = 2; wake(); } else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const onPointer = (e) => {
    if (o.pointer === false || (o.mouseOnly && e.pointerType !== 'mouse')) return;
    const r = root.getBoundingClientRect(), p = state.pointer;
    if (!p.on) { state.spring.x = e.clientX - r.left; state.spring.y = e.clientY - r.top; }
    p.x = e.clientX - r.left; p.y = e.clientY - r.top; p.on = true; p.type = e.pointerType;
    wake();
  };
  const onLeave = (e) => { if (e.pointerType === 'mouse' || e.type === 'pointercancel' || e.type === 'pointerup') { state.pointer.on = false; wake(); } };
  const onScroll = () => wake();
  const onResize = () => { clearTimeout(rez); rez = setTimeout(() => { if (!destroyed) { measure(); wake(); } }, 160); };
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((en) => { near = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '50% 0px' })
    : null;

  root.classList.add(live);
  measure(); state.sp = state.target = progress();
  try { o.render(state); } catch (e) { restore(); throw e; }

  if (io) io.observe(root); else { near = true; sync(); }
  root.addEventListener('pointermove', onPointer, { passive: true });
  root.addEventListener('pointerdown', onPointer, { passive: true });
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('pointerup', onLeave);
  root.addEventListener('pointercancel', onLeave);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', sync);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!destroyed) { measure(); wake(); } });

  function destroy() {
    destroyed = true; running = false;
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(rez); if (io) io.disconnect();
    root.removeEventListener('pointermove', onPointer); root.removeEventListener('pointerdown', onPointer);
    root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerup', onLeave);
    root.removeEventListener('pointercancel', onLeave);
    window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', sync);
    restore();
  }

  return {
    setTheme() { if (o.onTheme) o.onTheme(); need = 2; wake(); },
    wake,
    destroy,
  };
}

/**
 * Level 3: a damped --p from 0 to 1 on every [data-scrub] element, for CSS to use. No pin, no canvas.
 * data-scrub="0.6"  how many screen heights of scroll it takes, from when its top enters at the bottom
 * data-scrub="self" as long as the element is tall
 * Declare `--p: 1` in CSS as the default when 0 would hide something, and force it to 1 under reduced motion.
 */
export function startScrubs({ root = document, weight = 0.84 } = {}) {
  const els = [...root.querySelectorAll('[data-scrub]')].map((el) => ({ el, p: 0 }));
  if (!els.length || reducedQuery()) { els.forEach(({ el }) => el.style.setProperty('--p', '1')); return () => {}; }
  let raf = 0, last = 0, stopped = false;
  const goal = (el) => {
    const vh = window.innerHeight || 800, r = el.getBoundingClientRect(), a = el.dataset.scrub;
    const len = a === 'self' ? r.height : (parseFloat(a) || 1) * vh;
    return clamp((vh - r.top) / len, 0, 1);
  };
  const tick = (now) => {
    raf = 0; if (stopped) return;
    const dt = clamp((last ? now - last : 16.7) / 16.67, 0.5, 2.2); last = now;
    let moving = false;
    for (const s of els) {
      const g = goal(s.el), n = damp(s.p, g, weight, dt);
      if (n !== s.p) { s.p = n; s.el.style.setProperty('--p', n.toFixed(4)); }
      if (n !== g) moving = true;
    }
    if (moving) raf = requestAnimationFrame(tick); else last = 0;
  };
  const wake = () => { if (!raf && !stopped) raf = requestAnimationFrame(tick); };
  els.forEach((s) => { s.p = goal(s.el); s.el.style.setProperty('--p', s.p.toFixed(4)); });
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', wake);
  return () => { stopped = true; if (raf) cancelAnimationFrame(raf); window.removeEventListener('scroll', wake); window.removeEventListener('resize', wake); };
}
