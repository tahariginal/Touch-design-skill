# Satisfaction: weight, springs and numbers

Read this when you make something move. Reuse these patterns so every touch in a project feels like the same hand made it. When you pick a value for a project, write it into the touch profile, so the next touch uses it too.

## Contents

- [First: should this move at all?](#first-should-this-move-at-all)
- [The helpers](#the-helpers)
- [Weight: damping](#weight-damping)
- [The first notch](#the-first-notch)
- [No dead stretch](#no-dead-stretch)
- [Beats](#beats)
- [The hand: springs, flywheels, disturbances](#the-hand-springs-flywheels-disturbances)
- [Drag and throw](#drag-and-throw)
- [Motion that runs on the visitor](#motion-that-runs-on-the-visitor)
- [Press feedback](#press-feedback)
- [Rest](#rest)
- [Length of a pin](#length-of-a-pin)
- [On mobile](#on-mobile)

## First: should this move at all?

The worst motion mistake is animating something that should stay still. Gate every request by frequency and purpose before choosing curves:

| How often the user hits it | Decision |
|---|---|
| 100+ times a day — nav switches, typing, scrolling lists, settings toggles | **No animation.** Instant state change. Stop here. |
| Tens of times a day — button press, row select, hover feedback | **Fast and quiet:** under 150 to 200 ms, or nothing. |
| Occasional — drawers, modals, section reveals, filter changes | Standard ease or calm spring. |
| Rare / flagship — one hero moment, a key showcase, a tracked visual | Where the craft budget lives. |

Name the purpose in one word: **feedback**, **continuity**, **state**, **explanation**, or **signature** (flagship only). If you can't name it, don't animate it.

## The helpers

Every engine starts with these. `win` is the tool for a timeline: it goes from 0 to 1 between two points of progress, with soft ends.

```js
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const win = (x, a, b) => smooth(clamp((x - a) / (b - a), 0, 1));
```

Damping must feel identical at 60, 120, 144 and 240 Hz. Turn elapsed time into `dt`, where 1 means one frame at 60 Hz, and **never clamp the lower end above 0.05** (clamping at 0.5 makes 240 Hz run twice as fast!):

```js
const ms = Math.min(50, last ? now - last : 16.7);
const dt = clamp(ms / 16.67, 0.05, 2.2);
sp += (target - sp) * (1 - Math.pow(0.88, dt));
if (Math.abs(target - sp) < 0.00004) sp = target;
```

Set `last = performance.now()` when waking from sleep so the very first frame uses the real elapsed time too. The snap threshold (`0.00004`) lets the loop sleep once settled.

## Weight: damping

In `Math.pow(k, dt)`, a larger `k` means more weight. Choose by what the thing is.

| Thing | `k` | Feel |
|---|---|---|
| A big machine changing state | 0.90 to 0.91 | The heaviest |
| A pinned section's scroll | 0.88 | Heavy, but follows closely |
| CSS scrubs (`--p`) | 0.84 | Light: takes the edge off a wheel step |
| Letters or items under the cursor | 0.84 | Quick and soft |
| The cursor position | 0.80 | Close, not glued |
| A tracking box correcting residual error | 0.72 | Sticks, never snaps |
| The answer to the first notch | 0.70 | Almost at once |

Rule of thumb: what the visitor must feel at once gets a light channel, and what must feel heavy gets a heavy one. Two channels at once give both: a headline answers on 0.7 while the scene behind it moves on 0.9.

## The first notch

A first scroll that shows nothing feels frozen. "Nothing happens when I scroll" is a real complaint. Measure it: one wheel notch at the top should change a visible share of the pixels (aim for several percent, not a fraction of one).

Give the first stretch a real slope at zero by mixing a straight line into the easing:

```js
const e = 0.4 * x + 0.6 * smooth(x);
```

Then let parts spread apart from one shared value, so the first notch moves several things a little:

```css
.hero-live .eyebrow { translate: 0 calc(var(--hs, 0) * -0.2px); }
.hero-live .cta     { translate: 0 calc(var(--hs, 0) *  0.22px); }
```

## No dead stretch

A hold needs something still moving with scroll:

- **Drift.** A held state keeps rising a little: `y = -8 * u` across the hold.
- **Settling.** Things keep moving through the last stretch of a pin, slower towards the end: `drift = max * (1 - s * s)`.
- **The scroll pushes time.** Scrolling itself advances a scene's clock: `clock += Math.min(0.3, dY / H * 3)`.

Check with `--dead` in `scripts/touch_check.mjs`. It measures the share of pixels that scroll actually changes in each 10vh step (subtracting autonomous loops). A healthy pin never drops under 0.5% for three steps in a row.

## Beats

For a long section, write the timeline as durations, then turn them into shares of the pin, so changing one beat never breaks the others:

```js
const D = [0.55, 1.1, 0.85, 0.95, 1.2, 0.85], B = [0];
D.forEach((d) => B.push(B[B.length - 1] + d));
const TOTAL = B[B.length - 1];
for (let i = 0; i < B.length; i++) B[i] /= TOTAL;
```

For a short section, use overlapping windows of `win`. One thing starts before the last one ends, so there's never a gap with nothing happening.

```js
el.style.setProperty('--m', win(sp, 0.24, 0.36).toFixed(3));
drawWire(win(sp, 0.64, 0.93));
```

## The hand: springs, flywheels, disturbances

Listen to a real mouse for hover physics (`e.pointerType === 'mouse'`), and keep the pointer active across a mouse click (only clear on `pointerleave` for mouse, or `pointerup`/`pointercancel` for touch/pen). Give phones the full idea without hover.

**A calm, continuous-time spring**, for something pushed, dragged or let go. Sub-step in real seconds (`dtSec`) so it moves smoothly on **every frame** at 60, 120, 144 and 240 Hz with the same curve:

```js
// omega = 16 rad/s (crisp), zeta = 0.72 (~4% subtle settle; use 1.0 for zero overshoot)
function stepSpring(pos, vel, goal, dtSec, omega = 16, zeta = 0.72) {
  const sub = Math.max(1, Math.ceil(dtSec / 0.004)), h = dtSec / sub;
  let x = pos, v = vel;
  for (let i = 0; i < sub; i++) {
    v += ((goal - x) * omega * omega - 2 * zeta * omega * v) * h;
    x += v * h;
  }
  return [x, v];
}
```

Keep `zeta >= 0.70` so motion feels calm and intentional, never bouncy or cartoony.

**A flywheel**, for a machine or a thrown rail. A push adds speed, which drains exponentially: `v *= Math.exp(-decay * dtSec)`.

**A disturbance**, for an image or a point field. Moving the hand builds a value that drains in about a second, so it's clean again once the hand stops: `s = Math.min(1, s + speed * 0.02); s *= Math.exp(-dtSec * 3)`.

**The type's own axis**, for words. A variable font can widen or thicken a letter near the cursor, and the line makes real room for it. Measure once and change only the letters near the cursor.

## Drag and throw

When the visitor grabs a slider, card deck, drawer or timeline, follow the hand directly and hand off velocity cleanly on release. `createDrag` in [touch-engine.js](../assets/touch-engine.js) implements this:

- **1:1 under the finger**, with asymptotic rubber-band resistance past `[min, max]` bounds: `lo - band * (1 - 1 / (1 + (lo - v) / band))`.
- **Recent velocity window (~90 ms)** so a shaky final touch-up pixel never kills or spikes a flick.
- **Projected landing:** `projected = x + v / decay`. Pick the nearest snap point to `projected` (not current `x`), then spring there **carrying the release velocity**.
- **Bound return:** returning from past a bound uses a critically damped spring (`zeta >= 1`) so it never bounces away from the wall.
- **Interruptible at any frame:** touching mid-coast or mid-spring catches the object right where it is.
- **Reduced motion:** drags still work directly; releases jump straight to the nearest snap point or bound with no coasting.

## Motion that runs on the visitor

This is what makes a UI feel like a machine under the hand, not a video. Scale scroll energy by real viewport heights moved (`travelPx / vh`), so short and tall sections feel identical, and drain it cleanly so the loop sleeps in under two seconds:

```js
const movedVh = Math.abs(sp - was) * travelPx / vh;
energy = Math.min(1, energy + movedVh * 3.5);
energy *= Math.pow(0.95, dt);
if (energy < 0.005) energy = 0;
flow += energy * 0.012 * dt;
```

## Press feedback

A press is the smallest satisfying moment, and the one people hit most.

- Down: scale to 0.96 or 0.97 in about 90 ms, with no delay.
- Up: return in 160 to 220 ms with the project's ease (or a calm spring).
- Hover stays inside `@media (hover: hover) and (pointer: fine)` so touch taps never stick.
- The focus state shows cleanly on `:focus-visible`.

## Rest

Only ask for the next frame while something is still changing:

```js
const moving = sp !== target || ringing || energy > 0 || more || need > 0;
if (need > 0) need--;
if (moving) raf = requestAnimationFrame(frame); else last = 0;
```

Scroll, pointer and resize wake it. `IntersectionObserver` stops it off screen, and `visibilitychange` stops it in a hidden tab. `touch_check.mjs` fails if frames keep running at rest, both at `--at` and at the end of the page.

## Length of a pin

Pins make up most of a page's length, and the visitor has to get through them to reach the rest. As a guide: one idea in about 200vh of travel, four chapters in about 500vh. Start short, and add length only if the idea feels rushed on the real page.

## On mobile

Use the **`expo-animation`** skill for all React Native / Expo motion, gestures, springs (`{ duration, dampingRatio }`), native sheets/tabs and `expo-haptics`. Don't rewrite Reanimated patterns by hand here; `expo-animation` is the source of truth for mobile.
