# Build and test

Read this when you're ready to change code. The profile says where motion lives in this project. This guide covers the parts that are the same everywhere: the life cycle, wiring by level, the fallbacks, and the tests.

## Contents

- [The life cycle](#the-life-cycle)
- [Wire it, by level](#wire-it-by-level)
- [In React and Next.js](#in-react-and-nextjs)
- [In Expo and React Native](#in-expo-and-react-native)
- [Themes, sizes and fallbacks](#themes-sizes-and-fallbacks)
- [Test](#test)
- [Record it](#record-it)

## The life cycle

Every engine, in any stack, keeps the same contract. Missing one part is the usual bug: a theme change that doesn't reach it, or a loop that outlives the page.

1. **Start** only when it can run. Check reduced motion, the canvas or WebGL context, and the media. Then add the section's `-live` class.
2. **The plain document is the default.** CSS shows the scene only under the `-live` class, so when nothing starts, the plain content simply stays.
3. **Sleep** when nothing moves, **pause** off screen (`IntersectionObserver`) and in a hidden tab (`visibilitychange`).
4. **Measure** on resize (debounced, about 160 ms) and once fonts are ready.
5. **`setTheme()`** re-reads tokens from the section itself, not only from `:root`, because sections can set their own.
6. **`destroy()`** cancels the frame, disconnects observers, removes every listener, and removes the `-live` class.

[touch-engine.js](../assets/touch-engine.js) and [blob-tracker.js](../assets/blob-tracker.js) already follow this. They return `{ setTheme, wake, destroy }`.

## Wire it, by level

### Level 1: hover or press

```css
.card { transition: border-color .2s var(--ease), transform .09s var(--ease); }
.card:hover, .card:focus-visible { border-color: var(--accent); }
.card:active { transform: scale(.97); }
@media (prefers-reduced-motion: reduce) { .card { transition: none; } }
```

### Level 2: reveal

```css
.rv { opacity: 0; translate: 0 22px; transition: opacity .7s var(--ease), translate .7s var(--ease); transition-delay: calc(var(--i, 0) * 70ms); }
.rv.in { opacity: 1; translate: 0 0; }
@media (prefers-reduced-motion: reduce) { .rv { opacity: 1; translate: none; transition: none; } }
```

```js
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('.rv').forEach((el) => io.observe(el));
```

Reveal a group, not every line in it. Without JavaScript, `.rv` must still show: add the hiding rule only under a class that your script sets on `<html>`, such as `.js .rv`.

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

Prefer `transform`, `opacity` and `clip-path`. Declare `--p: 1` as the default when 0 would hide something.

### Level 4: a small engine

```js
import { createTouch, win } from './touch-engine.js';
const engine = createTouch({
  root: document.querySelector('#method'),
  render(s) {
    // s.sp is damped progress, s.spring follows the hand, s.energy runs on the visitor.
    // Draw here. Return true only while motion of your own is still running.
  },
});
```

For blob tracking, use [blob-tracker.js](../assets/blob-tracker.js) as shown in [blob-tracking.md](blob-tracking.md). A working page with both is [demo.html](../assets/demo.html).

### Level 5: a pin

A tall section with a sticky inner part. The sticky rule applies only under the `-live` class, so the plain document stays a normal section.

```css
.method-live .method { height: 300vh; }
.method-live .method-stage { position: sticky; top: 0; height: 100vh; overflow: hidden; }
```

Use `createTouch({ progress: 'pin' })`, so progress runs from 0 to 1 across the pinned travel. Fill every 10vh with something, and run `--dead`.

## In React and Next.js

Drive motion through refs and custom properties, never through state on every scroll.

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { createTouch } from '@/lib/touch-engine';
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
- In Strict Mode effects run twice in development, so `destroy()` must fully undo `start`. Both assets do.

## In Expo and React Native

- Levels 1 to 3 use Reanimated: see [On mobile](satisfaction.md#on-mobile) for a press with haptics and scroll-linked values.
- Level 4 uses `useFrameCallback` or a Skia canvas (`@shopify/react-native-skia`). The same maths applies: damping by `dt`, fixed-step springs, sleep when settled.
- Blob tracking on a camera feed needs a frame processor (`react-native-vision-camera`) and runs on the device. For elements, measure them with `onLayout` and draw the same brackets and labels with Skia.
- Test on a real device. The simulator says little about how a spring or a haptic feels.

## Themes, sizes and fallbacks

- **Themes:** read colours from tokens. Look at each section in each theme, on purpose.
- **Sizes:** size lines, labels and offsets in `rem` (multiply by `rem / 16` in canvas code), so a big screen scales with the type.
- **Pixel ratio:** cap canvases at 1.5 to 2.
- **Reduced motion:** end states, still frames, no loops.
- **No canvas, WebGL or camera:** the `-live` class never arrives, so the plain document shows.
- **Touch:** every cursor idea needs a touch version or a no-cursor version that still carries the meaning.

## Test

1. **The project's own tests and build.** Don't weaken a check to pass.
2. **touch_check.mjs** on the web (needs Playwright: `npm i -D playwright`):

   ```bash
   node <skill>/scripts/touch_check.mjs http://localhost:3000 --at '#method' --dead '#method'
   node <skill>/scripts/touch_check.mjs path/to/page.html --quick
   ```

   It runs seven setups (desktop dark and light, phone upright and on its side, a large screen, reduced motion, no WebGL). It fails on page errors, sideways scroll, a missing `--at` target, a loop that keeps running at rest, and a dead stretch. It reports the first notch and script time per frame. **Look at the pictures it saves**, in each theme and at phone size.
3. **By hand,** on the real thing: the satisfaction checklist in [SKILL.md](../SKILL.md#satisfaction-does-it-feel-good-in-the-hand). Then say what you couldn't try: a real phone, a real trackpad, Safari, Firefox, a 120 Hz screen.
4. **Clean up:** close test tabs and stop local servers you started.

## Record it

- Add the touch to the profile's story map, remove the idea from "Where there is room", and add a log entry: the trick, its "because", what was checked and what wasn't.
- Follow the project's commit and change-log rules.
- Then call `unslop`, as the last step in [SKILL.md](../SKILL.md#last-step-call-unslop) says.
