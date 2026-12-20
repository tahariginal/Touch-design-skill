---
name: touch-design
description: Motion, satisfaction, blob tracking and TouchDesigner point-cloud looks for UI. Use when the user says "zid chi trick", "bghit scroll ykoun zwin", "ma3jbnich", "effet", "wow", "make it satisfying", "blob tracking", "HUD boxes", "TouchDesigner", "point cloud", or asks for scroll storytelling, springs, drag-and-throw, transitions or feedback trails. Hands off React Native/Expo motion to expo-animation. Not for backend, SEO, static layout or copy-only work.
---

# Touch design

Use this skill to add a touch to a UI: a trick, a scroll moment, a hover or press, drag and throw, a blob-tracking layer, or a TouchDesigner-style point cloud with trails. The result must feel good in the hand, stay quiet visually, and look as if it was always part of the design.

It has three pillars:

- **Satisfaction.** Things answer at once, carry weight, settle calmly on every refresh rate, reverse, coast when thrown, and rest when still. Numbers and code: [satisfaction.md](references/satisfaction.md) and [touch-engine.js](assets/touch-engine.js).
- **Blob tracking.** Bright, dark, moving or chosen regions get found, boxed with velocity prediction, labelled honestly and linked live. Method and code: [blob-tracking.md](references/blob-tracking.md) and [blob-tracker.js](assets/blob-tracker.js).
- **TouchDesigner looks.** An image or canvas sampled into luma-extruded WebGL points with simplex noise, cursor disturbance, ping-pong feedback trails and optional operator toggles. Method and code: [touchdesigner-looks.md](references/touchdesigner-looks.md) and [touch-points.js](assets/touch-points.js).

This skill works in any project. Project-specific material and rules live in `.touch-design.md` (the **touch profile**). Where general advice disagrees with the profile, follow the profile. Where the user's words or the project's own rules (`CLAUDE.md`, `AGENTS.md`) disagree with either, follow those.

For React Native / Expo motion, springs, gestures, sheets and haptics, hand off implementation to the **`expo-animation`** skill; keep `touch-design` for the story map, the creative trick, and Skia / camera tracking treatments.

## Start here

1. **Read `STATUS.md` (if present) and look at the real thing.** Open the page or screen and scroll, click or tap through the section you'll touch plus its neighbours. You can't improve what you haven't seen. Never run `git pull` unless asked. If you can't open a browser or simulator, say so and read the code instead.
2. **Load the touch profile.** Look for `.touch-design.md` at the project root (or the path the project's docs name).
   - If missing, create it from [profile-template.md](references/profile-template.md) by reading the code (tokens, fonts, existing motion, stack, sections). Mark guesses as `ASSUMPTION`.
   - If stale, trust the code and update the profile.
3. **Read the guides** for anything bigger than a hover:

| Guide | It answers |
|---|---|
| [find-the-trick.md](references/find-the-trick.md) | Whether it should move, where a touch belongs, hand-offs, creative method |
| [satisfaction.md](references/satisfaction.md) | Frequency gate, damping, calm springs, drag and throw, scroll energy, rest |
| [blob-tracking.md](references/blob-tracking.md) | When blob tracking fits, velocity-predicted pipeline, look, elements, honesty |
| [touchdesigner-looks.md](references/touchdesigner-looks.md) | Point clouds from images, luma depth, simplex noise, trails, light/dark themes |
| [build-and-test.md](references/build-and-test.md) | Lifecycle, copy-paste levels, modern CSS, React/Expo handoff, testing |

4. **Plan and wait for GO.** For anything bigger than a small, obvious tweak, answer the gate and five questions below, present the one trick and step plan (with a few short questions only if needed), and **wait for GO before writing code**.

## The idea

1. **One story, one quiet material.** Reuse the project's tokens, type, hairlines and single restrained accent. Quiet, premium look: no glass, no hue gradients, no glow, no neon, no colored tiles or yellow tags.
2. **Every important section earns its own trick.** The move comes from what the section *says*. If it could sit on another company's site, it's decoration, not a trick.
3. **Hand-offs are the best part.** Ask what the previous section leaves behind (a line, position, tone, structure) and pick it up.
4. **The visitor's hand drives it.** Scroll, cursor, touch and drag power the motion with weight. What runs on the visitor stops when they stop, and reverses cleanly on the way back.
5. **Never frozen, never fighting.** The first notch answers. Long holds keep subtle scroll-driven life. Never hijack scrolling.
6. **Purpose, not noise.** Quiet sections let flagship moments land.
7. **Honest, always.** Labels show real computed values or are plainly decorative. Never invent metrics, detections or people.

## First: should this move at all?

Before answering the five questions, run the frequency gate from [satisfaction.md](references/satisfaction.md#first-should-this-move-at-all):

- **100+ times/day** (nav switches, typing, list scroll, settings toggles): **no animation.** Stop here.
- **Tens of times/day** (button press, hover, row select): fast and quiet (under 150 to 200 ms), or nothing.
- **Occasional** (drawers, reveals, filters): standard ease or calm spring.
- **Rare / flagship** (one hero visual, signature portrait, key demo): where the craft budget lives.

Name the purpose in one word: **feedback**, **continuity**, **state**, **explanation**, or **signature**. If you cannot name it, leave it still.

## The five questions

Answer these briefly before proposing your plan:

### Story: where does it sit?

- Which beat of the page or flow is this, and what does it say in one plain sentence?
- What does it pick up from the section before, and what does it hand to the next?
- Does the UI already use this move elsewhere? The same move must mean the same thing.

### Creativity: what is the trick?

1. Write the section's meaning in one sentence using its real words.
2. List physical actions in that world (scanning, measuring, assembling, coasting, routing, settling).
3. Draft three ideas and throw out the first cliché.
4. Filter the rest with three tests:
   - **Paste test:** could it sit on another company's site? Drop it.
   - **"Because" test:** finish "this section gets this move because…" in one sentence.
   - **Second-look test:** does the visitor understand something new when it lands?
5. Recommend the single best trick in your plan (don't dump a menu) and wait for **GO**. Never redesign working layout just to add motion.

### Scrolling and gesture: how does it move with the hand?

- Damped (`dt` clamped to `[0.05, 2.2]`, never `[0.5, 2.2]`), so 60, 120, 144 and 240 Hz feel identical.
- First pixel answers (real slope at zero).
- For drags, follow 1:1 with rubber-band bounds, project release velocity to the landing snap point, and keep every throw interruptible (`createDrag`).
- Length is earned: check pinned sections with `--dead` in `scripts/touch_check.mjs`.

### Animation: which curve, how long?

Use the profile's values, or start here: ease `cubic-bezier(.2,.7,.2,1)`, reveals 600–700 ms / 16–24 px / 60–80 ms stagger (hidden only under `.js`), hovers 160–220 ms (fine pointer only), press 90 ms down / 180 ms up. No bounce in timed motion. Use calm continuous-time springs (`omega 16`, `zeta 0.72` to `1.0`) only for hand-driven or pushed elements.

### Satisfaction: does it feel good in the hand?

Verify on the real page:

- [ ] **Answers at once** on the first notch, tap or drag.
- [ ] **Carries weight** and settles calmly at 60 to 240 Hz.
- [ ] **Reverses** cleanly on the way back.
- [ ] **Rewards the hand** (cursor, touch or drag) without dropping on a mouse click.
- [ ] **Lands cleanly** — crisp, still and readable at rest.
- [ ] **Locked to something real** — tracking boxes predict velocity so they sit on moving targets, and never draw across card text.
- [ ] **Sharp in both themes** — light mode is ink on paper, never inverted dark mode; labels scale with `rem` and stay inside edges.
- [ ] **Rests** — sleeps at 0 frames when idle, pauses off screen and under reduced motion.
- [ ] **On mobile** — touch gets the full idea; native apps route motion and haptics through `expo-animation`.

## Pick the smallest level that carries the idea

| Level | Use it for | Web | Mobile (Expo / React Native) | Risk |
|---|---|---|---|---|
| 1. Hover or press | One control's feedback | CSS with `(hover: hover)` + tokens | Hand off to `expo-animation` | Low |
| 2. Reveal | A group arriving once | `.js .rv` + IntersectionObserver | Hand off to `expo-animation` | Low |
| 3. Scrubbed | Scroll-tied, no pin | `startScrubs()` or CSS `animation-timeline` | Hand off to `expo-animation` | Low |
| 4. Small engine | Scroll/cursor, drag-throw, blobs, WebGL points | `touch-engine.js`, `blob-tracker.js`, `touch-points.js` | `expo-animation` / Skia canvas | Medium |
| 5. Pin | One flagship scroll beat | `.section.section-live` sticky stage + `createTouch({ progress: 'pin' })` | `expo-animation` scroll screen | High |
| 6. Inside a scene | Editing an existing engine | Read the whole engine first | Read the whole engine first | Highest |

## Never

- Stock filler: fade-in everything, decorative parallax, card hover tilt, particle bursts, typewriters, cursor trails, meaningless blob backgrounds.
- Glass, hue gradients, glow, neon, loud yellow tags, colored tiles, bouncy/cartoon springs.
- Hijacking scroll, dead pin stretches, or loops that run while idle or off screen.
- Fake tracking: invented confidence scores, face boxes on real people, or fake node sliders.
- Hiding content without JavaScript (`.rv { opacity: 0 }` without `.js` guard).
- Re-rendering React components on every scroll or animation frame.
- Installing Playwright inside a user project (keep it once in `~/.cache/touch-design`).

## Every touch, every time

- **Both themes** (dark and light designed on purpose, when the project has two).
- **Every screen:** phone upright, phone sideways, desktop, large screens (`rem` sizing, 44 px minimum tap targets).
- **Reduced motion:** still end states, paused autoplay videos, live media-query updates, zero moving pixels.
- **No JS / no canvas / no WebGL / no CORS:** plain content stays visible and complete.
- **Keyboard and screen reader:** focus mirrors hover, canvases are `aria-hidden="true"`, operator toggles use real `<button aria-pressed>`.
- **Honesty and scope:** no invented facts; follow the project's own rules.

## Before you finish

- [ ] Frequency gate and five questions answered; one-sentence "because" holds.
- [ ] Project tests and build pass without weakening checks.
- [ ] Web: `scripts/touch_check.mjs` passes all 8 setups (`desktop-dark`, `desktop-light`, `phone`, `phone-side`, `large`, `reduced`, `no-webgl`, `no-js`) with `--at` on your part and `--dead` on any pin.
- [ ] Screenshots inspected in both themes and at phone size.
- [ ] `.touch-design.md` story map and log updated, plus `STATUS.md` if planned work.
- [ ] Report states the trick, its "because", where to test, and what was and wasn't tested (real phone, Safari, Firefox, 120 Hz screen — never claim feel passed just because a script passed).
- [ ] **Last step:** polish with `unslop` without losing the motion.

## Last step: polish with unslop

Run `unslop` in **polish mode** only — never let it redesign the layout or strip the agreed scroll, spring, drag, tracking or WebGL touch that passed the paste test.

1. Check every piece of copy, spacing, alignment, color contrast, typography and chrome touched by this task against `unslop` (4px spacing rhythm, sentence-case labels, no trailing periods on headings/buttons, no hype words, no emoji, quiet surfaces, tabular numbers).
2. Keep the intentional motion and visual craft you just built — `unslop`'s "remove scroll/parallax motion" rule applies to decorative slop, not to a touch that passed the paste and "because" tests.
3. Do a final check against [Never](#never) to confirm zero glass, gradients, glow, yellow tags or idle loops slipped in.
