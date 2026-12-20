# Build and test

Read this when you're ready to change code. The profile says where motion lives in this project. This guide covers the parts that are the same everywhere: the life cycle, wiring by level, the fallbacks, and the tests.

## Contents

- [The life cycle](#the-life-cycle)
- [Wire it, by level](#wire-it-by-level)
- [Modern CSS before JavaScript](#modern-css-before-javascript)
- [In React and Next.js](#in-react-and-nextjs)
- [In Expo and React Native](#in-expo-and-react-native)
- [Themes, sizes and fallbacks](#themes-sizes-and-fallbacks)
- [Test](#test)
- [Record it](#record-it)

## The life cycle

Every engine, in any stack, keeps the same contract. Missing one part is the usual bug: a theme change that doesn't reach it, or a loop that outlives the page.

1. **Start** only when it can run. Check reduced motion, the canvas or WebGL context, and the media. Then add the section's `-live` class.
2. **The plain document is the default.** CSS shows the scene only under the `-live` class, so when nothing starts (no JS, no WebGL, CORS failure), the plain content stays visible and complete.
3. **Sleep** when nothing moves, **pause** off screen (`IntersectionObserver`) and in a hidden tab (`visibilitychange`).
4. **Measure** on element resize (`ResizeObserver`), window resize, and once fonts are ready.
5. **`setTheme()`** re-reads tokens from the section itself, not only from `:root`, because sections can set their own.
6. **Listen to `prefers-reduced-motion` live**, not only once on mount.
7. **`destroy()`** cancels the frame, disconnects observers, removes every listener, frees GPU resources, and removes the `-live` class.

[touch-engine.js](../assets/touch-engine.js), [blob-tracker.js](../assets/blob-tracker.js) and [touch-points.js](../assets/touch-points.js) all follow this contract.

## Wire it, by level

### Level 1: hover or press

Guard `:hover` behind `(hover: hover) and (pointer: fine)` so a tap on a phone never leaves hover stuck. Press down fast (90 ms) and release smoothly (180 ms).

```css
.card { transition: border-color .2s var(--ease), transform .18s var(--ease); }
@media (hover: hover) and (pointer: fine) {
  .card:hover { border-color: var(--accent); }
}
.card:focus-visible { border-color: var(--accent); }
.card:active { transform: scale(.97); transition-duration: .09s; }
@media (prefers-reduced-motion: reduce) { .card { transition: none; } }
```

### Level 2: reveal

Hide `.rv` only under `.js .rv`, so text is always readable without JavaScript. Add `document.documentElement.classList.add('js')` once, early in your script.

```css
.js .rv { opacity: 0; translate: 0 22px; transition: opacity .7s var(--ease), translate .7s var(--ease); transition-delay: calc(var(--i, 0) * 70ms); }
.js .rv.in { opacity: 1; translate: 0 0; }
@media (prefers-reduced-motion: reduce) { .js .rv { opacity: 1; translate: none; transition: none; } }
```

```js
document.documentElement.classList.add('js');
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('.rv').forEach((el) => io.observe(el));
```

Reveal a group, not every line in it.

### Level 3: scrubbed

```html
<div class="rule" data-scrub="0.9" aria-hidden="true"></div>
```

```css
.rule { --p: 1; height: 2px; background: var(--accent); transform-origin: left; transform: scaleX(var(--p)); }
@media (prefers-reduced-motion: reduce) { .rule { --p: 1 !important; } }
```

```js
import { startScrubs } from './touch-engine.js';
const stop = startScrubs();
```

Prefer `transform`, `opacity` and `clip-path`. `startScrubs` reads untransformed layout positions (`offsetTop`), so animating `translate` on the `[data-scrub]` element itself never feeds back into `--p`, and the last block on a page still reaches `1`.

### Level 4: a small engine

Scroll + cursor physics:

```js
import { createTouch, win } from './touch-engine.js';
const engine = createTouch({
  root: document.querySelector('#method'),
  render(s) {
    // s.sp is damped progress, s.spring follows the hand smoothly on every refresh rate, s.energy runs on the visitor.
    // Draw here. Return true only while motion of your own is still running.
  },
});
```

Drag and throw with projected snap points:

```js
import { createDrag } from './touch-engine.js';
const drag = createDrag({
  root: document.querySelector('#rail'),
  axis: 'x',
  bounds: [0, 320],
  snap: [0, 160, 320],
  render({ x }) { rail.style.transform = `translate3d(${x}px, 0, 0)`; },
});
```

For blob tracking, see [blob-tracking.md](blob-tracking.md) and [blob-tracker.js](../assets/blob-tracker.js).
For TouchDesigner point clouds and trails, see [touchdesigner-looks.md](touchdesigner-looks.md) and [touch-points.js](../assets/touch-points.js).
A working page with all three pillars is [demo.html](../assets/demo.html).

### Level 5: a pin

A tall section with a sticky inner part. `createTouch` puts `liveClass` on `root` itself, so target `.method.method-live` (same element), not a descendant.

```css
.method.method-live { height: 300vh; }
.method.method-live .method-stage { position: sticky; top: 0; height: 100vh; overflow: hidden; }
```

Use `createTouch({ root: document.querySelector('#method'), progress: 'pin', liveClass: 'method-live', render })`, so progress runs from 0 to 1 across the pinned travel. Fill every 10vh with something, and run `--dead`.

## Modern CSS before JavaScript

Use native CSS when it covers the whole idea cleanly:

- **`linear()` easing** (widely supported) handles gentle multi-point curves in pure CSS without JS springs.
- **`@starting-style`** animates elements entering from `display: none` (like `<dialog>` or popovers) with zero script.
- **Same-document View Transitions** (`document.startViewTransition`) animate state and layout swaps cleanly when guarded by `prefers-reduced-motion`.
- **Scroll-driven animations** (`animation-timeline: view()`): wrap in `@supports (animation-timeline: view())` when you only need a simple CSS progress bar, and fall back to `startScrubs()` where unsupported or when you need damped weight.

## In React and Next.js

Drive motion through refs and custom properties, never through React state on every scroll or frame.

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { createBlobTracker } from '@/lib/blob-tracker';

export function TrackedHero({ src }: { src: string }) {
  const root = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), layer = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!root.current || !video.current || !layer.current) return;
    const t = createBlobTracker({ root: root.current, source: video.current, canvas: layer.current, mode: 'bright' });
    return () => t.destroy();
  }, []);
  return (
    <div ref={root} className="track-wrap">
      <video ref={video} src={src} crossOrigin="anonymous" muted playsInline loop autoPlay />
      <canvas ref={layer} className="track-layer" aria-hidden="true" />
    </div>
  );
}
```

- Copy the asset files into `lib/` (or the project's equivalent) and keep their header comments.
- Engines only run in the browser: `'use client'`, and start them in `useEffect`.
- On a theme change, call each engine's `setTheme()` from wherever the theme is switched.
- In Strict Mode effects run twice in development, so `destroy()` must fully undo `start` without permanently killing the `<canvas>`. All three assets do.

## In Expo and React Native

Hand off all mobile motion implementation to the **`expo-animation`** skill. It owns the mobile build sequence: the frequency gate, UI-thread Reanimated worklets, Apple-style `{ duration, dampingRatio }` springs, Gesture Handler, native Expo Router transitions/sheets/tabs, and `expo-haptics`.

Keep `touch-design` for:

- the story map, the "because" trick, and the paste test
- visual treatments on `@shopify/react-native-skia` or `react-native-vision-camera` (blob tracking, point clouds, custom canvas scenes)

Always judge mobile feel on a release build on a real device, never only in the simulator.

## Themes, sizes and fallbacks

- **Themes:** read colours from tokens. Design light mode on purpose (ink on paper, never inverted dark mode).
- **Sizes:** size lines, labels and offsets in `rem` (multiply by `rem / 16` in canvas code), so a big screen scales with the type.
- **Pixel ratio:** cap canvases at 1.5 to 2.
- **Reduced motion:** end states, still frames, paused autoplay videos, no loops, live media-query updates.
- **No JavaScript, no canvas, no WebGL, no CORS:** the `-live` class never arrives, so the plain document stays visible and complete.
- **Touch:** every cursor idea needs a touch or no-cursor version that still carries the meaning, and hover styles stay inside `(hover: hover) and (pointer: fine)`.

## Test

1. **The project's own tests and build.** Don't weaken a check to pass.
2. **Playwright setup (once per machine, outside your projects):**

   ```bash
   npm i --prefix ~/.cache/touch-design playwright
   ~/.cache/touch-design/node_modules/.bin/playwright install chromium-headless-shell
   ```

   `scripts/browser.mjs` finds Playwright in `~/.cache/touch-design` (or your project) and finds Chrome automatically.
3. **`touch_check.mjs`** on the web:

   ```bash
   node <skill>/scripts/touch_check.mjs http://localhost:3000 --at '#method' --dead '#method'
   node <skill>/scripts/touch_check.mjs path/to/page.html --quick
   ```

   It runs eight setups (`desktop-dark`, `desktop-light`, `phone`, `phone-side`, `large`, `reduced`, `no-webgl`, `no-js`). It fails on page errors, sideways scroll, a missing `--at` target, loops that never rest (at `--at` or page end), motion that keeps playing under reduced motion, text hidden without JavaScript, and dead stretches (even behind an autonomous loop). **Look at the screenshots it saves**, in both themes and at phone size.
4. **The skill's own tests** (when editing the skill itself):

   ```bash
   python3 <skill>/scripts/test_skill.py
   node <skill>/scripts/test_behaviour.mjs
   ```

5. **By hand,** on the real thing: run the satisfaction checklist in [SKILL.md](../SKILL.md#satisfaction-does-it-feel-good-in-the-hand). Say what you couldn't test (a real phone, a real trackpad, Safari, Firefox, a 120 Hz screen).
6. **Clean up:** close test tabs and stop local servers you started.

## Record it

- Add the touch to the profile's story map, remove the idea from "Where there is room", and add a log entry: the trick, its "because", what was checked and what wasn't.
- Follow the project's commit and `STATUS.md` rules.
- Then run the quiet craft / `unslop` polish pass in [SKILL.md](../SKILL.md#last-step-polish-with-unslop) without removing the agreed motion.
