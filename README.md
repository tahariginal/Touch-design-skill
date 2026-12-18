# touch-design

An agent skill for adding motion that feels good in the hand: scroll moments, hovers, presses, transitions, and blob tracking. It works on any web or mobile project, and it runs `unslop` as its last step.

![Blob tracking on a live scene, with a cursor box](docs/preview-tracking.png)

It has two pillars:

- **Satisfaction.** Things answer at once, carry weight, settle, reverse, reward the hand, and rest when nothing moves. The skill gives the numbers (damping, springs, the first notch) as reusable code.
- **Blob tracking.** Bright, moving or chosen regions get found, boxed, labelled with real values, linked, and followed with stable IDs. The skill says when it fits, and when it's just a trend.

It's the general version of a project-specific skill I built for one website concept. That design's choices are gone. In their place is a **touch profile** (`.touch-design.md`) that the skill writes for each project from its code: material, tokens, motion values, a story map and a log.

## What's inside

```
touch-design/
├── SKILL.md                    the method: the profile, eight beliefs, five questions, levels, checks, unslop
├── references/
│   ├── satisfaction.md         weight, springs, first notch, rest, press feedback, Reanimated + haptics
│   ├── blob-tracking.md        when it fits, the pipeline, ID tracking, the look, performance, honesty
│   ├── find-the-trick.md       the story map, kinds of trick, ideas by kind of product
│   ├── build-and-test.md       the life cycle, wiring by level, React/Next, Expo/RN, testing
│   └── profile-template.md     the per-project touch profile
├── assets/
│   ├── touch-engine.js         createTouch + startScrubs: damped scroll, pointer spring, energy, sleep
│   ├── blob-tracker.js         createBlobTracker (video, image, canvas) + trackElements (DOM)
│   └── demo.html               both, on one page
└── scripts/
    ├── touch_check.mjs         runs a page in hidden Chrome in seven setups and checks the feel
    └── test_skill.py           tests the skill itself
```

Both JavaScript files are plain ES modules with no dependencies.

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
npm i -D playwright                     # once, for touch_check
python3 touch-design/scripts/test_skill.py
TOUCH_E2E=1 python3 touch-design/scripts/test_skill.py           # also runs the demo in hidden Chrome
node touch-design/scripts/touch_check.mjs http://localhost:3000 --at '#hero' --dead '#story'
```

`touch_check.mjs` runs desktop dark and light, phone upright and on its side, a large screen, reduced motion and no WebGL. It fails on page errors, sideways scroll, a loop that runs at rest, and dead stretches in a pin. It also reports how much one wheel step changes the screen at the top, and the script time per frame.

What it can't tell you is how it feels. Try it on a real phone and a real trackpad.
