# Blob tracking

Read this before you add tracking boxes to anything. Blob tracking finds regions (bright, moving, a colour, or chosen elements), draws a box around each one, labels it, links it to the others, and follows it from frame to frame. Its look comes from computer-vision debug views: thin boxes, corner brackets, crosshairs, coordinates, linking paths.

The code is [blob-tracker.js](../assets/blob-tracker.js). [demo.html](../assets/demo.html) runs it on a live canvas source.

## Contents

- [When it fits](#when-it-fits)
- [Three sources](#three-sources)
- [The pipeline](#the-pipeline)
- [Tracking: keeping IDs](#tracking-keeping-ids)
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
- a product whose real media has meaningful bright or moving parts (sparks, lights, players, vehicles)

It fails the paste test on a page about something else, as a background for its own sake, or on top of text the visitor is trying to read.

Good "because" lines:

- "The inspection section tracks the sparks in the weld video, because the product finds defects."
- "Each case study gets a box as it enters, with its real coordinates on the page, because the studio's work is about precision."
- "The cursor is tracked like a target, because the app is a scope for traders."

## Three sources

| Source | What gets tracked | Best for |
|---|---|---|
| **Media** | Bright, moving or keyed regions in a video, image or canvas | A hero video, a product clip, a live scene |
| **The hand** | The cursor or a finger, as one blob with its own box | Any page, as a small extra on top of the others |
| **Elements** | Chosen DOM elements (`[data-track]`) as they scroll through | Cards, figures, portfolio items, map pins |

A strong section often combines two: media blobs plus a cursor box, linked by a path.

## The pipeline

For media, every detection tick:

1. **Sample.** Draw the source into a small offscreen canvas, about 160 px wide (keep the aspect ratio). Read it with `getImageData`.
2. **Score each pixel.**
   - `bright`: luminance `0.2126 R + 0.7152 G + 0.0722 B`.
   - `motion`: the absolute difference from the previous sample's luminance.
   - `key`: distance from a key colour (for one product colour, or a team kit).
3. **Threshold** into a mask. Pick the threshold adaptively: the top few percent of scores, with a floor, so a darker video still finds blobs.
4. **Label connected regions** with a flood fill or a two-pass labeller over the mask (4- or 8-connected).
5. **Measure** each region: pixel count (area), bounding box, centroid, mean score.
6. **Filter**: drop regions under a minimum area (noise) or over a maximum (the whole frame lit), and keep the largest N (6 to 12 reads well).
7. **Scale** boxes back up to the display size.

Media must be same-origin or served with CORS headers (`crossOrigin="anonymous"` on the `<video>`), or `getImageData` throws. Catch that and fall back to the plain media.

## Tracking: keeping IDs

Detection alone flickers. Tracking is what makes it feel alive:

- Match each new blob to the nearest existing track by centroid, within a maximum distance (about 12% of the frame's diagonal). Greedy nearest-first matching is enough for up to about 12 blobs.
- A matched track keeps its ID and its age goes up.
- An unmatched new blob starts a track with the next ID.
- A track with no match counts lost frames. It holds its box for a few ticks, then fades out. This stops boxes blinking when a blob dims for one frame.
- IDs only go up. Never reuse one on screen.

## The look

Use the project's material: its line weight, its accent, its mono or label font. The defaults below are a starting point.

- **Boxes:** 1 to 1.25 px lines, square corners. Corner brackets (about 18% of the side, 6 to 14 px) read as tracking more than a full box. A full box at low opacity plus brackets also works.
- **Centre:** a small crosshair or dot at the centroid.
- **Labels:** mono, 10 to 11 px (in `rem`), above the box's top-left corner. When labels crowd, one shrinks to its ID, and is dropped if it still collides. Show real values: `ID 07`, `x 412 y 188`, `area 3.2%`, the track's age. Pad numbers so they don't jitter in width (`String(n).padStart(3, '0')` plus `font-variant-numeric: tabular-nums` in DOM labels).
- **Paths:** link blobs in order of ID, or each to its nearest neighbour. Straight, elbow (90 degrees) or a soft arc, in a thinner or dashed line.
- **Inside the box (optional):** `inner: 'tint'` lays a faint accent over the region. For an invert, threshold or halftone inside the box, put a second canvas with `mix-blend-mode: difference` (or your own shader) over the media and draw the boxes filled. One effect, used the same way everywhere.
- **One accent.** No neon, no glow. Light mode is the same drawing printed on paper: ink lines, the accent as a highlighter.

## The feel

The satisfaction rules apply here too ([satisfaction.md](satisfaction.md)).

- **Boxes ease to their targets** with `Math.pow(0.72, dt)` damping on x, y, width and height (the `follow` option). Never snap. This alone moves it from "debug view" to "satisfying".
- **Draw in:** a new track's brackets grow out from the centroid over about 200 ms.
- **Fade out:** a lost track fades over its hold frames.
- **The hand:** the cursor box follows on a spring, a little behind the cursor, and grows slightly while the cursor moves fast (use the energy pattern). On touch, the box appears where the finger lands and fades after release.
- **Scroll pushes it:** on a scrubbed section, scroll speed can raise the detection threshold's sensitivity or the path's dash speed, so the tracking reacts to the visitor.
- **It rests:** when the source is a paused video or a still image, detect once, then stop the loop. Wake it on play, scroll or pointer movement.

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
  mode: 'bright',                         // 'bright' | 'motion' | 'key'
  maxBlobs: 8,
  pointer: true,                          // track the cursor or finger as well
  links: 'chain',                         // 'chain' | 'nearest' | 'none'
  color: () => getComputedStyle(root).getPropertyValue('--accent').trim() || '#f5c400',
  ink: () => getComputedStyle(root).getPropertyValue('--ink').trim() || '#ffffff',
});
// On theme change:  tracker.setTheme();
// On unmount:       tracker.destroy();
```

Every option, with its default, is documented at the top of the file.

## Tracking DOM elements

For cards, figures or pins, you don't need pixels. `trackElements` in [blob-tracker.js](../assets/blob-tracker.js) boxes every `[data-track]` element inside a root as it scrolls through, with the same look and feel, and labels it with `data-track-label` or its real position on screen.

```js
import { trackElements } from './blob-tracker.js';
const stop = trackElements({ root: document.querySelector('#work'), canvas: document.querySelector('#work .track-layer') });
```

## Performance

- Detect on a copy about 160 px wide, at 15 to 30 Hz (`detectHz`). Draw every frame for smooth easing.
- Use `getContext('2d', { willReadFrequently: true })` on the sampling canvas.
- Reuse typed arrays between ticks. Don't allocate per pixel.
- Cap the drawing canvas's pixel ratio at 1.5 to 2.
- Pause with an `IntersectionObserver` and on `visibilitychange`.
- Budget: detection under 2 ms per tick on a laptop. `touch_check.mjs` reports the work per frame.

## Fallbacks and accessibility

- **Reduced motion:** run one detection on the current frame, draw it once, and stop. The visitor still sees the idea, still.
- **No canvas or a CORS failure:** remove the `-live` class. The media stays as plain media.
- **Phones:** keep it. Media blobs work without a cursor, and the finger gets its own box.
- The drawing canvas is `aria-hidden="true"`. If the tracking carries meaning, say it in real text nearby.
- Never cover text the visitor needs to read. Keep boxes off body copy, or dim the layer there.

## Honesty

Tracking looks like evidence, so it must not lie.

- Labels show values the code actually computed, or are plainly decorative (a section number, a plate name).
- No invented confidence scores, classes or detections ("person 98%", "threat", "defect found") unless a real model produced them, and say which.
- Don't put boxes on real people's faces or label people with identities or traits. Track light, motion and objects instead.
- If the footage is stock or illustrative, say so with a credit, as the project's rules ask.
