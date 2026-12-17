"""A generated label names one review history for the whole project, so two questions may not share it.

Needs the installed native authoring (CTM_VARIANTS_NATIVE and CTM_CHECKERS_WHEEL), as test_variant_wrapper.py does.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WRAPPER = ROOT / "_extensions/math-exercise/question-variants.py"
# These tests record as the review server does for a person's click, so they run in any session.
PERSON = {"CTM_VARIANTS_REVIEW_PAGE": "1"}


def source(label, values="[1, 2]"):
    return "#| label: {}\n#| variables: |\n#|   a = pick({})\n#| field-labels: Answer\n#| note: a={{#a#}}\n_[{{#a#}}]".format(label, values)


def block(label, values="[1, 2]"):
    return "```{math-exercise}\n" + source(label, values) + "\n```\n"


@unittest.skipUnless(os.environ.get("CTM_VARIANTS_NATIVE") and os.environ.get("CTM_CHECKERS_WHEEL"),
                     "the installed native authoring is required")
class LabelPerProjectTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def page(self, name, *blocks):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("# Page\n\n" + "\n".join(blocks))

    def request(self, file, label, **more):
        return dict({"version": 1, "action": "generate", "source": source(label),
            "question": "_[{#a#}]", "options": {"label": label, "variables": "a = pick([1, 2])", "field-labels": "Answer", "note": "a={#a#}"},
            "projectRoot": str(self.root), "file": file, "label": label, "manifest": "_variants/{}.yml".format(label),
            "approval": "required", "renderMode": "review", "baseHash": None}, **more)

    def call(self, payload, *, ok=True):
        done = subprocess.run([sys.executable, str(WRAPPER), "--stdin"], cwd=self.root, input=json.dumps(payload),
            capture_output=True, text=True, timeout=180, env=dict(os.environ, **PERSON))
        if ok:
            self.assertEqual(done.returncode, 0, done.stderr)
            return json.loads(done.stdout)
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(done.stdout, "")
        return done.stderr

    def test_two_pages_with_the_same_label_stop_the_build_before_any_history_is_changed(self):
        self.page("lessons/one.qmd", block("triangle"))
        self.page("lessons/two.qmd", block("triangle", "[3, 4]"))
        for file in ("lessons/one.qmd", "lessons/two.qmd"):
            for action, mode in (("resolve", "publish"), ("resolve", "review"), ("generate", "review")):
                message = self.call(self.request(file, "triangle", action=action, renderMode=mode), ok=False)
                self.assertIn('The label "triangle" is used by more than one question', message)
                self.assertIn("lessons/one.qmd (math exercise, line 3)", message)
                self.assertIn("lessons/two.qmd (math exercise, line 3)", message)
                self.assertIn("Rename the label in one of them", message)
                self.assertIn("No history was changed", message)
        self.assertFalse((self.root / "_variants").exists())

    def test_the_same_exercise_on_two_pages_is_one_question_and_shares_its_history(self):
        self.page("one.qmd", block("same"))
        self.page("two.qmd", block("same"))
        generated = self.call(self.request("two.qmd", "same"))
        self.call(self.request("one.qmd", "same", action="resolve", renderMode="review"))
        saved = json.loads((self.root / "_variants/same.yml").read_text())
        self.assertEqual(saved["owner"], {"file": "one.qmd", "component": "math-exercise"})
        self.assertTrue(generated["records"])

    def test_a_math_exercise_and_a_stack_question_with_the_same_label_clash(self):
        self.page("math.qmd", block("shared"))
        self.page("stack.qmd", "```{.stack-question}\n#| label: shared\n#| file: q.xml\n#| question: Q\n```\n")
        message = self.call(self.request("math.qmd", "shared"), ok=False)
        self.assertIn("math.qmd (math exercise, line 3)", message)
        self.assertIn("stack.qmd (STACK question, line 3)", message)
        self.assertFalse((self.root / "_variants").exists())

    def test_different_labels_on_different_pages_are_fine_and_record_their_page(self):
        self.page("one.qmd", block("first"))
        self.page("two.qmd", block("second"))
        for file, label in (("one.qmd", "first"), ("two.qmd", "second")):
            self.call(self.request(file, label))
            saved = json.loads((self.root / "_variants/{}.yml".format(label)).read_text())
            self.assertEqual(saved["owner"], {"file": file, "component": "math-exercise"})

    def test_a_handwritten_exercise_with_the_same_label_has_no_history_to_share(self):
        self.page("one.qmd", block("t"))
        self.page("two.qmd", "```{math-exercise}\n#| label: t\n#| field-labels: Answer\n_[2]\n```\n")
        self.call(self.request("one.qmd", "t"))

    def test_one_question_in_an_included_file_may_be_used_by_several_pages(self):
        self.page("_includes/variants/t.qmd", block("t"))
        self.page("a.qmd", "{{< include _includes/variants/t.qmd >}}\n")
        self.page("b.qmd", "{{< include _includes/variants/t.qmd >}}\n")
        self.call(self.request("_includes/variants/t.qmd", "t"))
        for page in ("a.qmd", "b.qmd"):
            self.call(self.request(page, "t", action="resolve", renderMode="review"))

    def test_the_same_exercise_added_on_an_earlier_page_after_a_save_still_builds_on_both_pages(self):
        self.page("test.qmd", block("twin"))
        generated = self.call(self.request("test.qmd", "twin"))
        self.page("a-english.qmd", block("twin"))
        for file in ("test.qmd", "a-english.qmd"):
            resolved = self.call(self.request(file, "twin", action="resolve", renderMode="review"))
            self.assertEqual(resolved["baseHash"], generated["baseHash"])
        self.call(self.request("a-english.qmd", "twin", baseHash=generated["baseHash"]))
        saved = json.loads((self.root / "_variants/twin.yml").read_text())
        self.assertEqual(saved["owner"], {"file": "test.qmd", "component": "math-exercise"})

    def test_a_page_that_is_no_longer_built_hands_its_history_to_the_page_that_is(self):
        (self.root / "_quarto.yml").write_text("project:\n  render: ['*.qmd', '!old.qmd']\n")
        self.page("old.qmd", block("moved"))
        self.call(self.request("old.qmd", "moved"))
        self.page("new.qmd", block("moved"))
        self.call(self.request("new.qmd", "moved", action="resolve", renderMode="review"))

    def test_a_course_with_a_review_profile_and_no_render_list_is_still_checked(self):
        self.page("a.qmd", block("p"))
        self.page("b.qmd", block("p", "[3, 4]"))
        self.page("review.qmd", "# Review\n")
        (self.root / "_quarto.yml").write_text("project:\n  type: website\n")
        (self.root / "_quarto-variants-review.yml").write_text("project:\n  render: [review.qmd]\n")
        message = self.call(self.request("a.qmd", "p", action="resolve"), ok=False)
        self.assertIn("a.qmd (math exercise, line 3) and b.qmd (math exercise, line 3)", message)

    def test_a_history_from_before_pages_were_recorded_keeps_its_approvals(self):
        self.page("lesson.qmd", block("old"))
        generated = self.call(self.request("lesson.qmd", "old"))
        chosen = generated["records"][0]
        self.call(self.request("lesson.qmd", "old", action="decide", baseHash=generated["baseHash"],
            decision={"id": chosen["id"], "hash": chosen["hash"], "status": "approved"}))
        path = self.root / "_variants/old.yml"
        saved = json.loads(path.read_text())
        del saved["owner"]
        path.write_text(json.dumps(saved, indent=2) + "\n")
        before = path.read_bytes()
        published = self.call(self.request("lesson.qmd", "old", action="resolve", renderMode="publish"))
        self.assertEqual(published["deployableIds"], [chosen["id"]])
        self.assertEqual(path.read_bytes(), before, "building must not change the history")
        # The next save adds the page and keeps every decision.
        other = next(row for row in published["records"] if row["id"] != chosen["id"])
        self.call(self.request("lesson.qmd", "old", action="decide", baseHash=published["baseHash"],
            decision={"id": other["id"], "hash": other["hash"], "status": "rejected"}))
        after = json.loads(path.read_text())
        self.assertEqual(after["owner"], {"file": "lesson.qmd", "component": "math-exercise"})
        self.assertEqual([entry["status"] for entry in after["decisions"]], ["approved", "rejected"])


if __name__ == "__main__":
    unittest.main()
