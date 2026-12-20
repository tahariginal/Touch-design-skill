#!/usr/bin/env python3
"""Test the touch-design skill itself.

    python3 touch-design/scripts/test_skill.py

Checks that the skill is well formed: frontmatter, relative links and #anchors,
referenced files, exports and documented defaults across all three engines, and JS syntax.

To also run the real browser behaviour tests and demo checks (needs Playwright in ~/.cache/touch-design):

    TOUCH_E2E=1 python3 touch-design/scripts/test_skill.py
"""
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
SKILL = SCRIPTS.parent
MAIN = SKILL / "SKILL.md"
DOCS = [MAIN, *sorted((SKILL / "references").glob("*.md"))]
ENGINE = SKILL / "assets/touch-engine.js"
TRACKER = SKILL / "assets/blob-tracker.js"
POINTS = SKILL / "assets/touch-points.js"
DEMO = SKILL / "assets/demo.html"


def read(p):
    return p.read_text(encoding="utf-8")


def frontmatter(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    assert m, "SKILL.md must start with --- frontmatter ---"
    out = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip()
    return out


def slug(heading):
    s = heading.strip().lower()
    s = re.sub(r"[^\w\s-]", "", s)
    return re.sub(r"\s", "-", s)


def anchors(text):
    return {slug(h) for h in re.findall(r"^#{1,6}\s+(.+)$", text, re.M)}


class Frontmatter(unittest.TestCase):
    def test_name_and_description(self):
        fm = frontmatter(read(MAIN))
        self.assertEqual(fm.get("name"), SKILL.name, "name must match the folder")
        self.assertRegex(fm["name"], r"^[a-z0-9-]{1,64}$")
        d = fm.get("description", "")
        self.assertTrue(50 < len(d) <= 550, f"description is {len(d)} characters (keep concise for skill budget)")
        self.assertNotRegex(d, r"[<>]", "no angle brackets in the description")
        for word in ("satisf", "blob tracking", "touchdesigner", "zid chi trick"):
            self.assertIn(word, d.lower())
        # Darija triggers appear early in the description.
        self.assertLess(d.lower().index("zid chi trick"), 120)

    def test_main_stays_short(self):
        self.assertLess(len(read(MAIN).splitlines()), 500, "keep SKILL.md under 500 lines; move detail to references/")

    def test_rules_and_last_step(self):
        text = read(MAIN)
        self.assertIn("wait for GO", text)
        self.assertIn("expo-animation", text)
        self.assertIn("## First: should this move at all?", text)
        self.assertIn("## Last step: polish with unslop", text)
        last_heading = re.findall(r"^## (.+)$", text, re.M)[-1]
        self.assertEqual(last_heading, "Last step: polish with unslop")


class Links(unittest.TestCase):
    def test_every_relative_link_and_anchor_resolves(self):
        for doc in DOCS:
            text = read(doc)
            for target in re.findall(r"\]\(([^)\s]+)\)", text):
                if re.match(r"^[a-z]+:", target):
                    continue
                path, _, anchor = target.partition("#")
                dest = (doc.parent / path).resolve() if path else doc
                self.assertTrue(dest.exists(), f"{doc.name}: broken link {target}")
                if anchor and dest.suffix == ".md":
                    self.assertIn(anchor, anchors(read(dest)), f"{doc.name}: no heading for #{anchor} in {dest.name}")

    def test_contents_lists_match_headings(self):
        for doc in DOCS:
            text = read(doc)
            if "## Contents" not in text:
                continue
            listed = re.findall(r"^- \[[^\]]+\]\(#([^)]+)\)", text.split("## Contents", 1)[1].split("\n## ", 1)[0], re.M)
            self.assertTrue(listed, f"{doc.name}: empty contents")
            for a in listed:
                self.assertIn(a, anchors(text), f"{doc.name}: contents lists #{a}, which has no heading")

    def test_named_files_exist(self):
        for doc in DOCS:
            for name in re.findall(r"`((?:scripts|assets|references)/[\w./-]+)`", read(doc)):
                self.assertTrue((SKILL / name).exists(), f"{doc.name} names {name}, which doesn't exist")


class Code(unittest.TestCase):
    def test_js_parses(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node is not installed")
        js_files = [
            ENGINE, TRACKER, POINTS,
            SCRIPTS / "browser.mjs", SCRIPTS / "touch_check.mjs", SCRIPTS / "test_behaviour.mjs",
        ]
        for f in js_files:
            r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, f"{f.name}: {r.stderr}")

    def test_exports_the_guides_use(self):
        engine, tracker, points = read(ENGINE), read(TRACKER), read(POINTS)
        for name in ("createTouch", "createDrag", "startScrubs", "clamp", "smooth", "win", "damp", "stepSpring"):
            self.assertRegex(engine, rf"export (const|function) {name}\b")
        for name in ("createBlobTracker", "trackElements"):
            self.assertRegex(tracker, rf"export function {name}\b")
        self.assertRegex(points, r"export function createPointField\b")

    def test_tracker_options_in_the_guide_exist(self):
        guide, tracker = read(SKILL / "references/blob-tracking.md"), read(TRACKER)
        block = re.search(r"createBlobTracker\(\{(.*?)\}\);", guide, re.S).group(1)
        for opt in re.findall(r"^\s*(\w+):", block, re.M):
            self.assertRegex(tracker, rf"o\.{opt}\b", f"the guide uses option {opt}, which the tracker doesn't read")

    def test_points_options_in_the_guide_exist(self):
        guide, points = read(SKILL / "references/touchdesigner-looks.md"), read(POINTS)
        block = re.search(r"createPointField\(\{(.*?)\}\);", guide, re.S).group(1)
        for opt in re.findall(r"^\s*(\w+):", block, re.M):
            self.assertRegex(points, rf"o\.{opt}\b", f"the guide uses option {opt}, which touch-points doesn't read")

    def test_documented_defaults_match_the_code(self):
        for src in (TRACKER, POINTS):
            text = read(src)
            for opt, value in re.findall(r"^//   (\w+)\s.*\[([\d.]+)\]\s*$", text, re.M):
                self.assertRegex(
                    text,
                    rf"o\.{opt} \?\? {re.escape(value)}\b|o\.{opt} \|\| {re.escape(value)}\b",
                    f"{src.name} {opt}: the header says {value}, the code differs",
                )

    def test_satisfaction_values_in_the_engine(self):
        engine = read(ENGINE)
        for snippet in ("0.88", "stepSpring", "Math.pow(0.95, dt)", "Math.min(50,", "clamp(ms / 16.67, 0.05, 2.2)"):
            self.assertIn(snippet, engine)

    def test_scripts_resolve_symlinks(self):
        for f in (SCRIPTS / "browser.mjs", SCRIPTS / "test_behaviour.mjs"):
            self.assertIn("realpathSync", read(f), f"{f.name} should resolve symlinks with realpathSync")


@unittest.skipUnless(os.environ.get("TOUCH_E2E"), "set TOUCH_E2E=1 to run browser tests and demo check")
class EndToEnd(unittest.TestCase):
    def test_behaviour_suite_passes(self):
        r = subprocess.run(["node", str(SCRIPTS / "test_behaviour.mjs")], capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])

    def test_demo_passes_touch_check(self):
        r = subprocess.run(
            ["node", str(SCRIPTS / "touch_check.mjs"), str(DEMO), "--at", "#work", "--dead", "#ledger"],
            capture_output=True, text=True, timeout=600,
        )
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])
        self.assertIn("RESULT: PASS", r.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
