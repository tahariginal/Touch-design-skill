# Find the trick

Read this to find where a touch belongs, what it can pick up, and what the idea should be. The project's own story map lives in its touch profile (`.touch-design.md`). This guide is the method for filling and using it.

## Contents

- [First: should it move at all?](#first-should-it-move-at-all)
- [Map the story](#map-the-story)
- [Kinds of trick](#kinds-of-trick)
- [Start from the words](#start-from-the-words)
- [Ideas by kind of product](#ideas-by-kind-of-product)
- [Where there is room](#where-there-is-room)

## First: should it move at all?

Before inventing a trick, check whether this section or control should stay completely still. High-frequency UI (tab switches, typing, scrolling lists, settings toggles) should stay instant. Quiet sections give the one or two flagship moments room to land. If you cannot name the purpose in one word (**feedback**, **continuity**, **state**, **explanation**, or **signature**), leave it still.

## Map the story

Before you add a touch to a page or a flow, have a table like this in the profile. One row per section or screen, in order:

| Section | It says (one line, real words) | The trick | It picks up | It hands on | Hook in code |
|---|---|---|---|---|---|
| Hero | "…" | What moves, and how | Nothing: first beat | The thing that carries on | Selector or component name |
| … | | None yet | Nothing yet | Nothing yet | |

Then also list what runs across the whole UI: the theme switch, a scroll glide, the small reveals, a cursor layer, a blob-tracking layer. A move used here should mean the same thing everywhere.

Rows that say "None yet" are where there's room. Rows with a big trick on either side are where a quiet section helps more than a loud one.

## Kinds of trick

Use these to think, and invent new ones. A strong section often combines two.

| Kind | What it does | Example |
|---|---|---|
| **The hidden truth** | What you were looking at turns out to be something else | A hairline grid turns out to be the surface seen from above |
| **The carry** | One thing keeps going across a border | A line fills down a list of steps, then runs on into the next section |
| **The landing** | A drawing or outline arrives on the real object | A blueprint's parts land on a photo of the real gear |
| **The match** | Two things share a shape, so the cut needs no effect | A tube's mouth becomes a turbine's opening |
| **The print** | The UI's own material forms the content | Figures printed in the same dots as the map |
| **The dissolve** | A photo breaks into luma-extruded points and trails, then reassembles | A portrait rises out of a substrate plane as you scroll in, with toggleable operators |
| **The return** | It ends where it began, running backwards | Photo back to points, to map, to ground |
| **The hand** | The visitor powers it | Pulses run along a wire only while the visitor scrolls, or a rail coasts when thrown |
| **The stretch** | The type itself is a physical thing | A wordmark widens on its variable axis until it fills the page |
| **The watch** | The UI notices things and marks them, live | Blob tracking boxes the sparks in a weld video, and the cursor gets its own box |
| **The same word** | A move repeats, and so means the same thing | The theme switch reuses a section's shutter |

## Start from the words

Search the section's own words before you search for effects.

1. Write what the section says in one sentence, using its real words.
2. Underline the verbs and the nouns that are physical things.
3. Ask what those things do in the real world: "circulate", "measure", "connect", "track", "settle", "assemble".
4. That action, done by the UI's own material, is usually the trick.

Example: "Know-how circulates as well as energy" → circulates → a circuit joins the two key words, with pulses that move only while the visitor scrolls. The pulses run in opposite directions at the same speed, because the sentence puts the two words on equal terms.

## Ideas by kind of product

Starting points, not answers. Each still has to pass the paste test for its own section.

| Product | Satisfaction ideas | Blob tracking / TouchDesigner ideas |
|---|---|---|
| B2B dashboard or pipeline tool | Cards settle into a column on a calm spring when dragged. A stage counter ticks over with weight | New items get a quiet corner-bracket box as they arrive in a live feed, linked to their stage |
| Dev tool or AI agent | A command palette that answers on the first keystroke. Logs or rails that coast when flicked | Each running agent or job is a tracked node on a canvas, linked by real calls between them |
| Mobile fitness or habit app | Hand off to `expo-animation`: a ring that fills smoothly with a light haptic when it closes | A camera form-check view tracks real joint markers from an on-device model |
| Trading or crypto tool | A chart cursor on a calm spring. Price ticks that settle instead of jumping | The cursor is a target reticle. Big moves in a live heatmap get tracked and labelled with real values |
| Industrial or training firm | Machines that turn under a push and coast | Sparks or lights in real footage get tracked as the section scrolls |
| Studio or portfolio | Type that responds under the cursor; a draggable case-study rail | A portrait breaks into luma-extruded points with feedback trails, or each project is boxed as it scrolls through |

## Where there is room

When the profile's map has gaps, rank them:

1. A section whose words have a strong physical verb but no trick yet.
2. A hand-off with nothing passed across it.
3. A long, quiet stretch at the end of the page, where one small level-1 to level-4 touch helps the page finish with weight.

Write first ideas into the profile under each gap, and remove an idea from the list once it's used.
