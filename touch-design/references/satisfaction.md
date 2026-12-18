# Satisfaction: weight, springs and numbers

Read this when you make something move. Reuse these patterns so every touch in a project feels like the same hand made it. When you pick a value for a project, write it into the touch profile, so the next touch uses it too.

## Contents

- [The helpers](#the-helpers)
- [Weight: damping](#weight-damping)
- [The first notch](#the-first-notch)
- [No dead stretch](#no-dead-stretch)
- [Beats](#beats)
- [The hand: springs, flywheels, disturbances](#the-hand-springs-flywheels-disturbances)
- [Motion that runs on the visitor](#motion-that-runs-on-the-visitor)
- [Press feedback](#press-feedback)
- [Rest](#rest)
- [Length of a pin](#length-of-a-pin)
- [On mobile](#on-mobile)

## The helpers

Every engine starts with these. `win` is the tool for a timeline: it goes from 0 to 1 between two points of progress, with soft ends.

```js
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const win = (x, a, b) => smooth(clamp((x - a) / (b - a), 0, 1));
```

Damping must not depend on the screen's refresh rate. Turn elapsed time into `dt`, where 1 means one frame at 60 Hz:

```js
const ms = Math.min(50, last ? now - last : 16.7), dt = clamp(ms / 16.67, 0.5, 2.2);
sp += (target - sp) * (1 - Math.pow(0.88, dt));
if (Math.abs(target - sp) < 0.00004) sp = target;
```

The last line matters. Without it the value never quite arrives, so the loop never sleeps.

## Weight: damping

In `Math.pow(k, dt)`, a larger `k` means more weight. Choose by what the thing is.

| Thing | `k` | Feel |
|---|---|---|
| A big machine changing state | 0.90 to 0.91 | The heaviest |
| A pinned section's scroll | 0.88 | Heavy, but follows closely |
| CSS scrubs (`--p`) | 0.84 | Light: takes the edge off a wheel step |
| Letters or items under the cursor | 0.84 | Quick and soft |
| The cursor position | 0.80 | Close, not glued |
| A tracking box following its blob | 0.72 | Sticks, but never snaps |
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

A hold needs something still moving:

- **Drift.** A held state keeps rising a little: `y = -8 * u` across the hold.
- **Settling.** Things keep moving through the last stretch of a pin, slower towards the end: `drift = max * (1 - s * s)`.
- **The scroll pushes time.** Scrolling itself advances a scene's clock: `clock += Math.min(0.3, dY / H * 3)`.

Check with `--dead` in `scripts/touch_check.mjs`. It prints the share of pixels that changed in each 10vh of scroll. A healthy pin starts high, peaks, and never drops near zero. A long run of values under 1% is a dead stretch.

## Beats

For a long section, write the timeline as durations, then turn them into shares of the pin, so changing one beat never breaks the others:

```js
const D = [0.55, 1.1, 0.85, 0.95, 1.2, 0.85], B = [0];
D.forEach((d) => B.push(B[B.length - 1] + d));
const TOTAL = B[B.length - 1];
for (let i = 0; i < B.length; i++) B[i] /= TOTAL;
```

For a short section, use overlapping windows of `win`. The overlap matters: one thing starts before the last one ends, so there's never a gap with nothing happening.

```js
el.style.setProperty('--m', win(sp, 0.24, 0.36).toFixed(3));
drawWire(win(sp, 0.64, 0.93));
```

## The hand: springs, flywheels, disturbances

Listen to a real mouse for hover physics (`e.pointerType === 'mouse'`), and give touch its own version. A phone must get the full idea without a cursor.

**A spring**, for something pushed and let go. It leans, overshoots a little and rings. Take whole 60 Hz steps, so it rings the same on a 60 Hz, 120 Hz or slow screen:

```js
steps += dt;
while (steps >= 1) { steps -= 1; v = (v + (goal - x) * 0.05) * 0.88; x += v; }
const ringing = Math.abs(v) + Math.abs(goal - x) > 0.03; // keep the loop awake while true
```

Stiffer: raise 0.05. Less ring: lower 0.88. Keep 0.88 or lower, or it rings too long.

**A flywheel**, for a machine. A push adds speed, which drains slowly: `omega *= Math.pow(0.992, dt)`.

**A disturbance**, for an image or a field. Moving the hand builds a value that drains in about a second, so it's clean again once the hand stops: `s = Math.min(1, s + speed * 0.02); s *= Math.pow(0.968, dt)`.

**The type's own axis**, for words. A variable font can widen or thicken a letter near the cursor, and the line makes real room for it. This costs layout, so measure once and change only the letters near the cursor.

## Motion that runs on the visitor

This is what makes a UI feel like a machine under the hand, not a video. Build up energy when the visitor moves, drain it, and let it drive the motion. When they stop, it stops.

```js
energy = Math.min(1, energy + Math.abs(sp - was) * 40);
energy *= Math.pow(0.965, dt); if (energy < 0.002) energy = 0;
flow += energy * 0.012 * dt;
```

## Press feedback

A press is the smallest satisfying moment, and the one people hit most.

- Down: scale to 0.96 or 0.97 in about 90 ms, with no delay.
- Up: return on a spring, or in 160 to 220 ms with the project's ease.
- The pressed state also shows on `:focus-visible` and keyboard activation.
- On mobile, add a light haptic on the press or at the moment something lands (see [On mobile](#on-mobile)).

## Rest

Only ask for the next frame while something is still changing:

```js
const moving = Math.abs(sp - was) > 0.00001 || ringing || energy > 0 || need > 0;
if (need > 0) need--;
if (moving) raf = requestAnimationFrame(frame); else last = 0;
```

Scroll, pointer and resize wake it. An `IntersectionObserver` stops it off screen, and `visibilitychange` stops it in a hidden tab. `need` forces a frame or two after a change the loop can't see, like a theme change. `touch_check.mjs` fails if frames keep running when nothing moves.

## Length of a pin

Pins make up most of a page's length, and the visitor has to get through them to reach the rest. As a guide: one idea in about 200vh of travel, four chapters in about 500vh. Start short, and add length only if the idea feels rushed on the real page.

## On mobile

The same rules, in React Native with Reanimated and Expo:

```tsx
import * as Haptics from 'expo-haptics';
import { Pressable } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';

const SPRING = { damping: 18, stiffness: 260, mass: 0.9 }; // settles with a small ring

export function TouchButton({ onPress, children }) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Pressable
      onPressIn={() => { s.value = withTiming(0.96, { duration: 90 }); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
      onPressOut={() => { s.value = withSpring(1, SPRING); }}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Animated.View style={style}>{children}</Animated.View>
    </Pressable>
  );
}
```

- Scroll-linked: `useScrollViewOffset` (or `useAnimatedScrollHandler`) and `interpolate`, all on the UI thread. Never `setState` in a scroll handler.
- Gestures: `react-native-gesture-handler` with `withDecay` for a flick that coasts (the flywheel), and `withSpring` for a release (the spring).
- Haptics: `Light` for a press, `selectionAsync` for a tick on a picker or a snap point the user chose, `Medium` only for a real landing. Never on every frame, and never on scroll alone.
- Reduced motion: `useReducedMotion()` from Reanimated. Jump to end states and keep haptics.
