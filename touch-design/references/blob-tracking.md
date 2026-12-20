# Blob tracking

Read this before you add tracking boxes to anything. Blob tracking finds regions (bright, dark, moving, a colour, or chosen elements), draws a box around each one, labels it, links it to the others, and follows it from frame to frame. Its look comes from computer-vision debug views: thin boxes, corner brackets, crosshairs, coordinates, linking paths.

The code is [blob-tracker.js](../assets/blob-tracker.js). [demo.html](../assets/demo.html) runs it on a live canvas source and on DOM cards.

## Contents

- [When it fits](#when-it-fits)
- [Three sources](#three-sources)
- [The pipeline](#the-pipeline)
- [Tracking: keeping IDs and zero lag](#tracking-keeping-ids-and-zero-lag)
- [The look](#the-look)
- [The feel](#the-feel)
- [Using blob-tracker.js](#using-blob-trackerjs)
- [Tracking DOM elements](#tracking-dom-elements)
- [Performance](#performance)
- [Fallbacks and accessibility](#fallbacks-and-accessibility)
- [Honesty](#honesty)

## When it fits

Run the paste test first. Blob tracking earns its place when the section is about:

- seeing, scanning, detecting, inspecting, measuring
- cameras, vision AI, security, quality control, sport analysis, logistics, fleets, maps
- data that moves: live events, sensors, markets, traffic
- a product whose real media has meaningful bright, dark or moving parts (sparks, lights, players, vehicles)

It fails the paste test on a page about something else, as a background for its own sake, or on top of text the visitor is trying to read.

Good "because" lines:

- "The inspection section tracks the sparks in the weld video, because the product finds defects."
- "Each case study gets a box as it enters, with its real coordinates on the page, because the studio's work is about precision."
- "The cursor is tracked like a target, because the app is a scope for traders."

## Three sources

| Source | What gets tracked | Best for |
|---|---|---|
| **Media** | Bright, dark, moving or keyed regions in a video, image or canvas | A hero video, a product clip, a live scene |
| **The hand** | The cursor or a finger, as one blob with its own box | Any page, as a small extra on top of the others |
| **Elements** | Chosen DOM elements (`[data-track]`) as they scroll through | Cards, figures, portfolio items, map pins |

A strong section often combines two: media blobs plus a cursor box, linked by a path.

## The pipeline

For media, every detection tick:

1. **Sample.** Draw the source into a small offscreen canvas, about 160 px wide (keep the aspect ratio). Read it with `getImageData`. If the `<video>` or `<img>` is still loading, wait for its media events (`loadedmetadata`, `loadeddata`, `load`), measure once dimensions arrive, and never spin while waiting or on load error.
2. **Score each pixel.**
   - `bright`: luminance `0.2126 R + 0.7152 G + 0.0722 B`.
   - `dark`: inverted luminance `255 - L` (for dark objects on light paper or daylight photos).
   - `motion`: the absolute difference from the previous sample's luminance. Always drop the previous-frame buffer when scrolled off screen or hidden so returning to a still image never flashes fake motion.
   - `key`: distance from a key colour (for one product colour, or a team kit).
3. **Threshold** into a mask. Pick the threshold adaptively: the top few percent of scores, with a floor, so a darker video still finds blobs.
4. **Label connected regions** with an 8-connected flood fill over the mask.
5. **Measure** each region: pixel count (area), bounding box, and luminance-weighted sub-pixel centroid (removes downsample stair-stepping).
6. **Filter**: drop regions under a minimum area (noise) or over a maximum (the whole frame lit), and keep the largest N (6 to 12 reads well).
7. **Scale** boxes back up to the display size, updating on element resize (`ResizeObserver`), not only window resize.

Media must be same-origin or served with CORS headers (`crossOrigin="anonymous"` on the `<video>`), or `getImageData` throws. Catch that and fall back to the plain media.

## Tracking: keeping IDs and zero lag

Detection alone flickers, and naive exponential damping falls far behind moving targets:

- **Velocity prediction (alpha-beta tracking):** each matched track estimates its velocity `(vx, vy)` in px/s from consecutive detections.
- **Match** each new blob to the nearest **predicted** track centre, within `maxDist` (about 12% of the frame's diagonal). This keeps IDs stable even when fast blobs cross paths.
- **Feed-forward draw:** between detection ticks, advance the target and box by `v * dtSec`, then gently damp residual error (`follow: 0.72`). Moving dots stay locked within ~2 px at 60, 200 and 400 px/s without jittering or snapping.
- A track with no match decays its velocity and holds its box for `hold` ticks before fading out.
- IDs only go up. Never reuse one on screen.

## The look

Use the project's quiet material: thin hairlines, neutral ink, and one restrained accent (never loud yellow tags, never neon, never glow).

- **Boxes:** 1 to 1.25 px lines (scaled by `rem`), square corners. Corner brackets (about 18% of the side, 6 to 14 px) read as tracking more than a heavy frame.
- **Centre:** a small crosshair at the centroid on media blobs (omitted on DOM cards so text stays untouched).
- **Labels:** mono, scaled with page text (`0.6875rem`), clamped cleanly inside the canvas bounds (flipping below the box near the top edge, clamping left near the right edge) so labels are never cut off. When labels crowd, shrink to the ID, and drop if it still collides. Show real values (`ID 07  x 412 y 188  3.2%`), padded with `padStart` so numbers never jitter.
- **Paths:** link blobs in order of ID (`chain`) or to nearest neighbour (`nearest`) in a thinner dashed elbow line. On DOM cards, route paths along facing outer edges and clip out box interiors so no line ever crosses card text.
- **Inside the box (optional):** `inner: 'tint'` lays a faint accent wash inside media boxes. Keep `inner: null` on cards with text.
- **Both themes:** dark uses crisp light or accent hairlines; light mode is the same technical drawing printed on paper.

## The feel

The satisfaction rules apply here too ([satisfaction.md](satisfaction.md)).

- **Draw in:** a new track's brackets grow out from the centroid over ~220 ms.
- **Fade out:** a lost track fades over its hold frames.
- **The hand:** the cursor box follows on a calm continuous-time spring (smooth at 60 to 240 Hz), stays active across mouse clicks, and clears cleanly on `pointerleave` (mouse) or `pointerup` (touch).
- **It rests:** still images detect once and stop. Paused or broken videos stop. A `<canvas>` source that stops changing drops out of `requestAnimationFrame` automatically and checks lightly on a low-frequency timer, waking the instant pixels change again.

## Using blob-tracker.js

It's a plain ES module with no dependencies.

```html
<div class="track-wrap" data-track-root>
  <video src="weld.mp4" crossorigin="anonymous" muted playsinline loop autoplay></video>
  <canvas class="track-layer" aria-hidden="true"></canvas>
</div>
```

```css
.track-wrap { position: relative; }
.track-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; display: none; }
.track-live .track-layer { display: block; }
```

```js
import { createBlobTracker } from './blob-tracker.js';

const root = document.querySelector('[data-track-root]');
const tracker = createBlobTracker({
  root,                                   // gets the `track-live` class once it runs
  source: root.querySelector('video'),    // video, image or canvas
  canvas: root.querySelector('.track-layer'),
  mode: 'bright',                         // 'bright' | 'dark' | 'motion' | 'key'
  maxBlobs: 8,
  pointer: true,                          // track the cursor or finger as well
  links: 'chain',                         // 'chain' | 'nearest' | 'none'
  color: () => getComputedStyle(root).getPropertyValue('--accent').trim() || '#2563eb',
  ink: () => getComputedStyle(root).getPropertyValue('--on-accent').trim() || '#ffffff',
});
// On theme change:  tracker.setTheme();
// On unmount:       tracker.destroy();
```

Every option, with its default, is documented at the top of the file.

## Tracking DOM elements

For cards, figures or pins, you don't need pixels. `trackElements` in [blob-tracker.js](../assets/blob-tracker.js) boxes every `[data-track]` element inside a root as it scrolls through, observes added and removed elements (`MutationObserver`), accounts for transformed ancestors and mobile browser address bars (`canvas.getBoundingClientRect()`), and keeps links and labels off the card's text.

```js
import { trackElements } from './blob-tracker.js';
const stop = trackElements({ root: document.querySelector('#work') });
```

## Performance

- Detect on a copy about 160 px wide, at 15 to 30 Hz (`detectHz`). Draw every frame while moving for smooth prediction and easing.
- Use `getContext('2d', { willReadFrequently: true })` on the sampling canvas.
- Reuse typed arrays between ticks. Don't allocate per pixel.
- Cap the drawing canvas's pixel ratio at 1.5 (`dprCap`).
- Pause off screen (`IntersectionObserver`), in hidden tabs (`visibilitychange`), and when a canvas stops changing.
- Budget: detection under 2 ms per tick on a laptop. `touch_check.mjs` reports script time per frame.

## Fallbacks and accessibility

- **Reduced motion:** pause autoplay/looping video, run one detection on the current frame, draw it once, and stop. Also respond live if the visitor toggles reduced motion while the page is open.
- **No canvas or a CORS failure:** remove the `-live` class. The media stays as plain media.
- **Phones:** keep it. Media blobs work without a cursor, and the finger gets its own box while pressed.
- The drawing canvas is `aria-hidden="true"`. If the tracking carries meaning, say it in real text nearby.
- Never draw over text the visitor needs to read.

## Honesty

Tracking looks like evidence, so it must not lie.

- Labels show values the code actually computed, or are plainly decorative (a section number, a plate name).
- No invented confidence scores, classes or detections ("person 98%", "threat", "defect found") unless a real model produced them, and say which.
- Don't put boxes on real people's faces or label people with identities or traits. Track light, motion and objects instead.
- If the footage is stock or illustrative, say so with a credit, as the project's rules ask.
