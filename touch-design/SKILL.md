---
name: touch-design
description: Add or improve anything that moves or delights in any web or mobile UI, built for satisfaction and blob tracking. Use it for scroll storytelling, an animation, a hover, press or cursor effect, a transition, smoother or more satisfying scrolling, blob tracking or CCTV/HUD tracking boxes, or a creative idea for a page or screen. Use it even when the user only says "add something cool", "make it satisfying", "give it its own trick", "effet", "wow", "zid chi trick", "bghit scroll ykoun zwin" or "ma3jbnich". Not for SEO, backend work, a wording-only change, or a static layout with nothing that moves.
---

# Touch design

Use this skill to add a touch to a UI: a trick, an animation, a scroll moment, a hover, a press, a transition, or a blob-tracking layer. The result must feel good in the hand and look as if it was always part of the design.

It has two pillars:

- **Satisfaction.** Things answer at once, carry weight, settle, reverse, and reward the hand. This is the difference between "it moves" and "I want to do that again". The numbers and code are in [satisfaction.md](references/satisfaction.md).
- **Blob tracking.** Bright, moving or chosen regions get found, boxed, labelled and linked, live. It's a strong signature move when the content is about seeing, finding, measuring or tracking. Done badly, it's just a trend. The method and code are in [blob-tracking.md](references/blob-tracking.md).

This skill works in any project. What makes a touch fit one particular project is stored in that project's **touch profile** (see step 2). Where general advice disagrees with the profile, follow the profile. Where the developer's words in this conversation disagree with either, follow the developer.

## Start here

1. **Pull, then look at the real thing before you think.** Run `git pull` if it's a repo. Open the page or screen and scroll or tap through the part you'll touch, plus the parts just before and after it, the way a visitor would. You can't improve what you haven't seen. If you can't open a browser or a simulator, say so, and read the code instead.
2. **Load the touch profile.** Look for `.touch-design.md` at the project root (or the path the project's `CLAUDE.md` gives). It holds the project's material, tokens, motion values, story map and rules.
   - If it's missing, create it from [profile-template.md](references/profile-template.md). Fill it by reading the code: design tokens, fonts, the existing motion, the stack and the sections. Mark anything you guessed as `ASSUMPTION`. Ask at most one question, and only if the answer changes what you'll build.
   - If it exists, check it against the code. Values in code win over a stale profile, so fix the profile.
3. **Read the guides** for anything bigger than a hover:

| Guide | It answers |
|---|---|
| [find-the-trick.md](references/find-the-trick.md) | Where a touch belongs, what it picks up and hands on, kinds of trick, the creative method |
| [satisfaction.md](references/satisfaction.md) | Weight, springs, the first notch, rest: the numbers behind the feel, as reusable code |
| [blob-tracking.md](references/blob-tracking.md) | When blob tracking fits, the detection pipeline, the look, performance and honesty |
| [build-and-test.md](references/build-and-test.md) | Where the code goes in each stack, the life cycle, the fallbacks, and how to test |

## The idea

These beliefs are the method. The profile can add to them, but it shouldn't contradict them.

1. **One story, one material.** A page or app is one story told in one visual material: its tokens, its type, its accent, its kind of line. A new touch reuses that material. Nothing arrives from outside.
2. **Every important section earns its own trick.** A trick is one idea that comes from what the section *says*. If the same move could sit on another company's site, it's an effect, not a trick.
3. **The hand-offs are the best part.** Always ask what the last section leaves behind: a line, a shape, a colour, a position on screen. Pick it up.
4. **The visitor's hand drives it.** Scroll, cursor, touch and drag move things, with weight. Motion that runs on the visitor stops when they stop. Everything runs backwards on the way back.
5. **Never frozen, never fighting.** The first notch of the wheel or the first pixel of a drag shows something. A long hold keeps a small drift. The UI never takes the scroll away from the visitor.
6. **Purpose, not decoration.** Every move says something about the content. Blob tracking boxes real things. A spring follows a real push.
7. **Quality, not quantity.** Quiet sections let the loud ones land. If a part gets crowded, simplify it.
8. **Honest, always.** Motion never makes something look true that isn't. A tracking label shows a real computed value or is clearly decorative. No invented figures, clients, detections or people.

## The five questions

Answer these in a few written lines before you write code. The answers become the entry in the profile's log.

### Story: where does it sit?

- Which beat of the page or flow is this? What does it say, in one plain sentence?
- What does it receive from the section before? What does it hand to the next? Name the actual thing.
- Does the UI already use this move? The same move should mean the same thing everywhere.

### Creativity: what is the trick?

1. Write the section's meaning in one sentence, using its real words.
2. List what physically happens in that world: measuring, scanning, printing, turning, wiring, stamping, developing, tracking.
3. Write three ideas. The first is usually the effect you've seen elsewhere, so throw it out.
4. Test each idea that's left:
   - **The paste test:** could it sit on another company's site? If yes, drop it.
   - **The "because" test:** can you finish "this section gets this move because…" in one sentence?
   - **The second-look test:** does the visitor understand something new when it lands?
5. Choose one and build it. Don't offer a menu. Ask only if the choice would change content or a product decision. The developer judges it on the real thing.
6. Cut everything that doesn't serve that one idea. Never redesign what already works just to add something.

### Scrolling and gesture: how does it move with the hand?

- Damped, never set straight from the scroll or drag position, so a coarse wheel step never shows as a jump.
- The first pixel answers: give the first stretch a real slope at zero.
- Length is earned. A pinned section changes something in every 10vh of travel. If you can't fill a stretch, shorten it. Check with `--dead` in `scripts/touch_check.mjs`.

### Animation: which curve, how long?

Use the profile's values. If it has none yet, start from these and record them: an ease of `cubic-bezier(.2,.7,.2,1)`, 600 to 700 ms reveals, 16 to 24 px of travel, a 60 to 80 ms stagger, hovers at 160 to 280 ms, presses at about 90 ms down. No bounce and no elastic in timed motion. A spring is only for something the visitor pushed, dragged or let go.

### Satisfaction: does it feel good in the hand?

Check each one on the real thing:

- [ ] **It answers at once.** No wait between the hand and the first change.
- [ ] **It has weight.** It arrives a little after the hand, and settles.
- [ ] **It reverses.** Scrolling back plays it backwards, not something different.
- [ ] **It rewards the hand.** Something responds to the cursor, touch or push, and rings or coasts a moment after.
- [ ] **It lands.** At the end, the composition is still, clean and readable.
- [ ] **It's locked to something real.** A mark sits on the actual part, and a box sits on the actual blob, even while things move.
- [ ] **It's sharp.** Type and lines stay crisp at every size. Canvases respect the pixel ratio, capped.
- [ ] **It rests.** With no input, it stops using the machine.
- [ ] **On a phone, it's felt.** Touch gets the full idea, and a native app adds light haptics at the moment something lands.

## Blob tracking: the short version

Use it when the content is about seeing, detecting, scanning, measuring, logistics, security, sport, cameras, AI vision, inspection or data. It also works when there's real media (video, photos, a live canvas) whose bright or moving parts mean something. Don't use it as decoration on a page about something else. That fails the paste test.

- **Sources:** media pixels (brightness, motion or a colour key), the cursor or a finger as its own tracked blob, or chosen DOM elements (`[data-track]`) boxed as they scroll through.
- **The look:** thin lines in the profile's line weight, square corner brackets, one accent, mono labels with real values (position, size, ID, age), and paths that link blobs. Boxes ease to their targets and IDs persist, so it reads as tracking, not flicker.
- **The feel:** a new blob draws its box in. A lost blob holds for a few frames, then fades. The cursor box leads slightly and settles on a spring.
- **The cost:** detect on a downsampled copy (about 160 px wide) at 15 to 30 Hz, draw at the frame rate, and pause off screen. The tested code is [blob-tracker.js](assets/blob-tracker.js).

## Pick the smallest level that carries the idea

More machinery means more risk and a slower UI. Go up a level only when the idea needs it.

| Level | Use it for | Web | Mobile (Expo / React Native) | Risk |
|---|---|---|---|---|
| 1. Hover or press | Feedback on one element | CSS transition with tokens | `Pressable` + Reanimated scale, haptic on press | Low |
| 2. Reveal | A group arriving once | IntersectionObserver + a stagger index | `entering` layout animation with a delay | Low |
| 3. Scrubbed | Something tied to the scroll, no pin | A damped `--p` custom property, used in CSS | `useScrollViewOffset` + `interpolate` | Low |
| 4. A small engine | Cursor physics, a canvas, blob tracking | [touch-engine.js](assets/touch-engine.js) or [blob-tracker.js](assets/blob-tracker.js) | `useFrameCallback` / Skia canvas | Medium |
| 5. A pin | One section's big idea | A sticky inner part with its own `-live` class | A scroll-driven screen with a fixed layer | High: adds length, needs every fallback |
| 6. Inside a scene | Changing an existing engine | Read the whole engine first | Read the whole engine first | Highest |

Be slow to add a pin. Two or three big moments per page is plenty. The rest usually lands better at levels 1 to 4.

## Never

- A stock effect: fade-in everything, parallax for its own sake, a tilt on hover, a particle burst, a typewriter, a cursor trail, a blob background that means nothing.
- Neon, glow, gradients for mood, cartoon motion, bounce.
- Taking the scroll from the visitor: snap they didn't ask for, a hold where nothing happens, a page that won't scroll back.
- A loop that runs for nothing. Idle motion stays subtle, stops off screen, and honours any pause control.
- A second signature. A new material needs a very good reason.
- Fake tracking: invented confidence scores, "person detected", face boxes on real people, or labels on things that aren't there.
- Colours hard-coded to one theme, or a light mode made by inversion.
- Re-rendering a component on every scroll event. Drive motion through refs, custom properties or shared values.
- Leaving test state in the developer's browser or device.

## Every touch, every time

A touch isn't done until all of these hold. `scripts/touch_check.mjs` tests most of them on the web.

- **Both themes,** if the project has two. Design the light version on purpose.
- **Every screen:** phone upright, phone on its side, desktop, and big screens. Size in `rem` (or the platform's scale). A trick still has to mean something on a phone, without a cursor.
- **Reduced motion:** everything is present and nothing moves. Scrubbed values go to their end state. Blob tracking shows one still, annotated frame.
- **No canvas, WebGL or camera:** the plain document is complete.
- **Keyboard and screen reader:** whatever a hover shows, focus shows too. Decorative drawing is `aria-hidden`. Text stays real text. Tap targets are at least 44 px.
- **Performance:** it sleeps when still, pauses off screen, and caps the pixel ratio at 1.5 to 2. Measure milliseconds of work per frame, not headless frame rates.
- **Honesty:** no invented figure, client, place, person or detection. Media needs a licence and a credit.
- **Scope:** follow the project's own rules (its `CLAUDE.md` and profile) on what may be built and where.

## How to report

- Say the trick in one sentence, with its "because".
- Give the link or the screen, and say exactly where to scroll or tap to see it.
- Say what you tested and what you couldn't (a real phone, a real trackpad, Safari, Firefox, a 120 Hz screen). Only the developer can judge the feel. Don't claim it feels good because a tool passed.
- If something isn't good enough yet, say so, and fix it if you can.

## Before you finish

- [ ] The five questions have answers, and the "because" fits in one sentence.
- [ ] The project's own tests and build pass. You didn't weaken a check to get there.
- [ ] On the web, `scripts/touch_check.mjs` passes on the page, in all its setups, with `--at` on your part and `--dead` on any pin.
- [ ] You looked at its screenshots in each theme and at phone size.
- [ ] The touch profile's story map and log describe the move, why it's there, and what was and wasn't checked.
- [ ] You followed the project's commit and log rules.
- [ ] **Then call unslop.** This is the last step, every time. See below.

## Last step: call unslop

When the touch is built and checked, run the `unslop` skill over every piece of text this task produced: new UI copy and labels, the profile entry, the commit message, and your report.

1. If `unslop` is in your skill list, invoke it with the Skill tool and pass it that text. Apply what it returns, unless that would change the meaning of a label, a value or a fact.
2. If it's installed but only runs when the user types it (some versions set `disable-model-invocation`), say so in one line and ask the user to type `/unslop`.
3. If it isn't installed, do the pass yourself: cut filler openers and closers, hype words ("seamless", "elevate", "delightful", "stunning"), the "not just X, it's Y" pattern, groups of three added for rhythm, and em dashes used as decoration. Then say that unslop wasn't available.

Then do the same pass on the design itself, using [Never](#never) as the checklist. That's the visual unslop.
