# touch-design

An agent skill for adding motion that feels good in the hand: scroll moments, hovers, presses, drag and throw, blob tracking, and TouchDesigner-style point clouds. It works on any web or mobile project, and it runs `unslop` as its last step.

![Blob tracking on a live scene, with a cursor box](docs/preview-tracking.png)

It has three pillars:

- **Satisfaction.** Things answer at once, carry weight, settle, reverse, reward the hand, and rest when nothing moves. The skill gives the numbers (damping, springs, the first notch) as reusable code.
- **Blob tracking.** Bright, moving or chosen regions get found, boxed, labelled with real values, linked, and followed with stable IDs. The skill says when it fits, and when it's just a trend.
- **TouchDesigner looks.** An image or canvas becomes a WebGL point cloud: brightness gives depth, noise and the cursor disturb it, and feedback leaves short trails.

It's the general version of a project-specific skill I built for one website concept. That design's choices are gone. In their place is a **touch profile** (`.touch-design.md`) that the skill writes for each project from its code: material, tokens, motion values, a story map and a log.

## What's inside

```
touch-design/
├── SKILL.md                    the method: should it move, five questions, levels, checks, unslop
├── references/
│   ├── satisfaction.md         weight, springs, first notch, drag and throw, rest, press feedback
│   ├── blob-tracking.md        when it fits, the pipeline, ID tracking, the look, performance, honesty
│   ├── touchdesigner-looks.md  points from an image, noise, trails, light and dark
│   ├── find-the-trick.md       the story map, kinds of trick, ideas by kind of product
│   ├── build-and-test.md       the life cycle, wiring by level, React/Next, Expo/RN, testing
│   └── profile-template.md     the per-project touch profile
├── assets/
│   ├── touch-engine.js         createTouch, createDrag, startScrubs: damped scroll, springs, throws, sleep
│   ├── blob-tracker.js         createBlobTracker (video, image, canvas) + trackElements (DOM)
│   ├── touch-points.js         createPointField: the WebGL point cloud
│   └── demo.html               all three, on one page
└── scripts/
    ├── touch_check.mjs         runs a page in hidden Chrome in eight setups and checks the feel
    ├── test_behaviour.mjs      browser tests of the three engines and the guides
    ├── browser.mjs             finds Playwright and Chrome for both
    └── test_skill.py           tests the skill itself
```

The three files in `assets/` ending in `.js` are plain ES modules with no dependencies.

## Install

**Claude Code:** copy the `touch-design` folder into `~/.claude/skills/` (for all projects) or into a project's `.claude/skills/`.

```bash
git clone https://github.com/tahariginal/touch-design-skill
cp -r touch-design-skill/touch-design ~/.claude/skills/
```

**Claude app:** zip the `touch-design` folder and upload it as a skill, if your plan and organization allow that.

**unslop:** the last step calls an `unslop` skill if one is installed. There are several. For example:

```bash
npx skills add theclaymethod/unslop -g -a claude-code
```

Some versions only run when you type `/unslop`. The skill notices that and asks you to type it. If no unslop is installed, it does a built-in pass and says so.

## Use

Ask for something that moves: "make the pricing section satisfying", "add blob tracking to the hero video", "zid chi trick l Experts". On the first run in a project, the skill writes `.touch-design.md` from your code. Every later touch reads it and adds to its log.

## Try the demo

```bash
cd touch-design/assets && python3 -m http.server 8000
# open http://localhost:8000/demo.html
```

![Elements tracked as they scroll through](docs/preview-elements.png)

## Test

```bash
npm i --prefix ~/.cache/touch-design playwright                  # once, outside your projects
~/.cache/touch-design/node_modules/.bin/playwright install chromium-headless-shell
python3 touch-design/scripts/test_skill.py
TOUCH_E2E=1 python3 touch-design/scripts/test_skill.py           # also the browser tests and the demo check
node touch-design/scripts/touch_check.mjs http://localhost:3000 --at '#hero' --dead '#story'
```

`touch_check.mjs` runs desktop dark and light, phone upright and on its side, a large screen, reduced motion, no WebGL and no JavaScript. It fails on page errors, sideways scroll, a loop that runs at rest, motion that ignores reduced motion, text hidden without JavaScript, and dead stretches in a pin. It also reports how much one wheel step changes the screen at the top, and the script time per frame.

What it can't tell you is how it feels. Try it on a real phone and a real trackpad.
