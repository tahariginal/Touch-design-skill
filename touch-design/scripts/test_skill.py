#!/usr/bin/env python3
"""Test the touch-design skill itself.

    python3 touch-design/scripts/test_skill.py

It checks that the skill is well formed: the frontmatter, every relative link and #anchor in the guides,
the files the guides name, the options the guides use against the code, and that the JavaScript parses.

To also run the demo page in hidden Chrome (about a minute, needs Playwright):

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
        self.assertTrue(50 < len(d) <= 1024, f"description is {len(d)} characters")
        self.assertNotRegex(d, r"[<>]", "no angle brackets in the description")
        for word in ("satisf", "blob tracking"):
            self.assertIn(word, d.lower())

    def test_main_stays_short(self):
        self.assertLess(len(read(MAIN).splitlines()), 500, "keep SKILL.md under 500 lines; move detail to references/")

    def test_unslop_is_the_last_step(self):
        text = read(MAIN)
        self.assertIn("## Last step: call unslop", text)
        last_heading = re.findall(r"^## (.+)$", text, re.M)[-1]
        self.assertEqual(last_heading, "Last step: call unslop")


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
        for f in [ENGINE, TRACKER, SCRIPTS / "touch_check.mjs"]:
            r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, f"{f.name}: {r.stderr}")

    def test_exports_the_guides_use(self):
        engine, tracker = read(ENGINE), read(TRACKER)
        for name in ("createTouch", "startScrubs", "clamp", "smooth", "win", "damp"):
            self.assertRegex(engine, rf"export (const|function) {name}\b")
        for name in ("createBlobTracker", "trackElements"):
            self.assertRegex(tracker, rf"export function {name}\b")

    def test_tracker_options_in_the_guide_exist(self):
        guide, tracker = read(SKILL / "references/blob-tracking.md"), read(TRACKER)
        block = re.search(r"createBlobTracker\(\{(.*?)\}\);", guide, re.S).group(1)
        for opt in re.findall(r"^\s*(\w+):", block, re.M):
            self.assertRegex(tracker, rf"o\.{opt}\b", f"the guide uses option {opt}, which the tracker doesn't read")

    def test_documented_defaults_match_the_code(self):
        tracker = read(TRACKER)
        for opt, value in re.findall(r"^//   (\w+)\s.*\[([\d.]+)\]\s*$", tracker, re.M):
            self.assertRegex(tracker, rf"o\.{opt} \?\? {re.escape(value)}\b|o\.{opt} \|\| {re.escape(value)}\b",
                             f"{opt}: the header says {value}, the code differs")

    def test_satisfaction_values_in_the_engine(self):
        engine = read(ENGINE)
        for snippet in ("0.88", "0.05", "Math.pow(0.965, dt)", "Math.min(50,", "clamp(ms / 16.67, 0.5, 2.2)"):
            self.assertIn(snippet, engine)


@unittest.skipUnless(os.environ.get("TOUCH_E2E"), "set TOUCH_E2E=1 to run the demo in hidden Chrome")
class EndToEnd(unittest.TestCase):
    def test_demo_passes_touch_check(self):
        r = subprocess.run(["node", str(SCRIPTS / "touch_check.mjs"), str(DEMO), "--at", "#work", "--dead", "#ledger"],
                           capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])
        self.assertIn("RESULT: PASS", r.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
