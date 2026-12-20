# TouchDesigner looks: points, noise and feedback trails

Read this before turning a photo, artwork or live canvas into a TouchDesigner-style WebGL scene: a point cloud sculpted by brightness, displaced by simplex noise, reacting to the cursor, and leaving decaying feedback trails.

The reusable, dependency-free WebGL1 engine is [touch-points.js](../assets/touch-points.js).

## Contents

- [When it fits](#when-it-fits)
- [The operator network](#the-operator-network)
- [Craft details that make it read](#craft-details-that-make-it-read)
- [Both themes: light and dark](#both-themes-light-and-dark)
- [Using touch-points.js](#using-touch-pointsjs)
- [An optional operator strip](#an-optional-operator-strip)
- [Performance and fallbacks](#performance-and-fallbacks)

## When it fits

Run the paste test first. A point-cloud or feedback-trail treatment earns its place when the subject itself is about:

- generative art, creative coding, graphics, audio-visual work, hardware or robotics
- a personal portrait or flagship hero image where the visual reveals the craft underneath
- depth, scanning, point clouds, LiDAR, signals or transformation from raw input to system

It fails the paste test as a decorative background behind a pricing table or a generic SaaS landing page. Use at most one flagship point-cloud moment per page; keep everything around it quiet.

Good "because" line:

- "The portrait breaks into a luma-extruded point cloud with toggleable operators, because the site is about systems under the surface."

## The operator network

In TouchDesigner, visuals are built as a chain of operators that each do one clear job. Keeping that structure in shaders makes the effect easy to reason about, debug and toggle:

```
moviefilein (source image)
  -> lumadepth (sample into points, Z = normalized brightness)
  -> noise (3D simplex drift + cursor velocity disturbance)
  -> instance (lit points + sparse accent nodes)
  -> feedback (ping-pong framebuffer: max of this frame and decayed past)
  -> out (soft tone map onto the page ground)
```

## Craft details that make it read

These details separate a crisp, recognizable visual from muddy WebGL noise:

- **Normalize luminance (2nd to 98th percentile).** Real photos rarely span 0 to 1 cleanly. Stretching luma between the 2nd and 98th percentile makes both dark studio portraits and bright daylight photos read sharply.
- **Luma depth beats directional lighting on faces.** Normal-mapped shading muddies facial readability. Keep depth driven directly by luminance (`z = (luma - 0.45) * depth`).
- **Small random jitter on sample coordinates.** Jittering each point by ±0.17 cell breaks up ugly regular moiré patterns when orbiting.
- **Soft edge fade.** Fade the bottom and side borders smoothly so a cropped photo dissolves into the page instead of showing a hard rectangle.
- **Measure the cursor before noise.** Compute pointer distance on the clean projected point so the hand stays locked to the visual even when noise is active.
- **Prevent immortal ghost trails.** In the feedback shader, subtract a tiny floor (`2.0 / 255.0`) after multiplying by `uDecay`: `max(prev * uDecay - 2.0 / 255.0, 0.0)`. Without it, 8-bit framebuffers round `1 * 0.8` back to `1`, leaving permanent faint smudges.
- **One quiet accent.** Keep the cloud in the page's primary ink colour. Let only a sparse ~0.6% of points sit in the accent colour as nodes, and warm points under a fast cursor toward the accent. No neon, no bloom, no glow.

## Both themes: light and dark

Never fake light mode by inverting a dark canvas.

- **Dark theme:** draw points additively in the foreground and accent colours onto black, then tone-map onto the dark ground (`bg + tone(c)`).
- **Light theme:** draw points additively as ink absorption (`bg - fg` and `bg - accent`) onto black, run the exact same `max(cur, prev * decay)` feedback buffer, then subtract from the light paper (`bg - tone(c)`). That produces real dark ink points and accent trails on light paper with the same code path.

[touch-points.js](../assets/touch-points.js) detects light vs dark from the ground luminance automatically and updates on `setTheme()`.

## Using touch-points.js

Plain media is the default: the `<canvas>` stays hidden until `points-live` arrives, so no-WebGL, no-JS, CORS failure or a `source: true` toggle all show the clean photograph.

```html
<div class="td-plate" data-points-root>
  <img src="subject.webp" alt="Description of the subject" />
  <canvas class="td-layer" aria-hidden="true"></canvas>
</div>
```

```css
.td-plate { position: relative; aspect-ratio: 4 / 5; overflow: hidden; }
.td-plate > img, .td-layer { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.td-layer { opacity: 0; transition: opacity .5s var(--ease); pointer-events: none; }
.td-plate.points-live .td-layer { opacity: 1; }
```

```js
import { createPointField } from './touch-points.js';

const root = document.querySelector('[data-points-root]');
const field = createPointField({
  root,
  source: root.querySelector('img'),
  canvas: root.querySelector('.td-layer'),
  assemble: 'scroll', // or 'instant'
  idle: false,        // sleeps when still; set true only for intentional ambient sway (use --idle-ok in touch_check)
});
// Toggle operators: field.setOps({ depth: false, feedback: true, source: false });
// On theme change:  field.setTheme();
// On unmount:       field.destroy();
```

## An optional operator strip

When the network itself is part of the story, expose real toggles under the plate (`moviefilein1`, `lumadepth1`, `noise1`, `feedback1`) as `<button type="button" aria-pressed="...">` controls:

- Toggling `moviefilein1` (`setOps({ source: true })`) reveals the original photograph and stops the GPU loop completely.
- Every toggle changes a real shader uniform smoothly. Never draw fake sliders or non-working node diagrams.
- On phones, shorten full operator names (`movie`, `depth`, `noise`, `trails`) and keep tap targets at least 44 px tall.

## Performance and fallbacks

- **Grid budget:** about 150 columns (~20k points) on desktop, scaled down automatically (~100 columns) on touch or low-core devices.
- **Pixel ratio:** cap at `1.5` (`dprCap`). Allocate ping-pong targets at the capped size and delete old targets on resize and `destroy()`.
- **Rest:** pause off screen (`IntersectionObserver`) and in hidden tabs (`visibilitychange`). With `idle: false` (default), sleep once orbit, assembly and trails finish settling.
- **Reduced motion:** draw one crisp, still point-cloud frame with no noise drift, no feedback trails and no sway; respond to live `prefers-reduced-motion` changes.
- **No WebGL or blocked CORS:** `createPointField` leaves the plain `<img>` visible with zero page errors. Test with `--only no-webgl` in `scripts/touch_check.mjs`.
