# Touch profile template

Copy everything below the line into `.touch-design.md` at the project root, then fill it from the code. Mark each guess as `ASSUMPTION` until the developer confirms it. Keep it short: it's read before every touch.

---

# Touch profile: <project name>

The `touch-design` skill reads this before every touch. Values in code win over this file, so fix this file when they differ.

## The material

- **In one line:** <for example: "thin lines, dots and one yellow, like a drawing office">
- **Accent:** `<token>` = <value> (dark) / <value> (light)
- **Ink and paper:** `<token>`, `<token>`
- **Line weight:** <for example 1.25 px, scaled by rem>
- **Type:** display `<font>`, body `<font>`, labels `<mono font>`. Variable axes: <none / wdth / wght>
- **Corners:** <square / radius token>
- **Themes:** <dark only / dark and light. How light differs, on purpose>

## Motion values

| Name | Value | Where it's defined |
|---|---|---|
| Ease | `cubic-bezier(.2,.7,.2,1)` | `<file>` |
| Reveal | 700 ms, 22 px, 70 ms stagger | |
| Hover | 160 to 280 ms | |
| Press | 90 ms down, spring back | |
| Damping (scroll) | 0.88 | |
| Damping (cursor) | 0.80 | |
| Spring | 0.05 / 0.88 per 60 Hz step | |

## Stack and hooks

- **Stack:** <for example Next.js + Tailwind / Expo + Reanimated / a single HTML file>
- **Where motion code lives:** <file or folder>
- **How engines start and stop:** <for example a hook per section, a `start…()` method returning `{ setTheme, destroy }`>
- **How to run it locally:** <command and URL>
- **Tests to run:** <commands>

## Story map

| Section | It says | The trick | It picks up | It hands on | Hook |
|---|---|---|---|---|---|
| | | | | | |

**Across the whole UI:** <theme switch, glide, reveals, cursor or tracking layer>

## Where there is room

- <section>: <first idea>, because <one line>

## Rules for this project

- <for example: "no real website code until the client approves", "every photo needs a licence and a credit", "French copy is a placeholder to validate">

## Log

Newest first. One entry per touch: the trick, its "because", what was checked, what wasn't.

- <YYYY-MM-DD> <section>: <trick>. Because <…>. Checked: <…>. Not checked: <…>.
