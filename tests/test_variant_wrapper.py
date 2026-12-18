"""Installed native wrapper checks; set CTM_VARIANTS_NATIVE/CTM_CHECKERS_WHEEL."""
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
WRAPPER = ROOT / "_extensions/math-exercise/question-variants.py"
# apply and a decide request on standard input record a person's decision, which the wrapper refuses in an agent
# session. These tests record as the review server does for a person's click, so they run everywhere;
# tests/test_agent_approval.py covers the refusal.
PERSON = {"CTM_VARIANTS_REVIEW_PAGE": "1"}


def has_notebook_reader():
    # Older native installations must explain which component to update.
    native = os.environ.get("CTM_VARIANTS_NATIVE", str(ROOT / "_extensions/ctm-checkers/native-authoring"))
    with patch.object(sys, "path", [native, *sys.path]):
        from ctm_variants import identity
        return hasattr(identity, "markdown_parts")


def process_state(pid, proc=Path("/proc")):
    """The state letter of a process from /proc/<pid>/stat, read once; None when the process is gone.

    A zombie can be reaped between looking for its entry and reading it, so the entry is only read, never
    looked for first. The state follows the closing parenthesis of the command name, which may hold spaces."""
    try:
        text = (proc / str(pid) / "stat").read_text()
    except (FileNotFoundError, ProcessLookupError):
        return None
    return text.rpartition(")")[2].split()[0]


class ProcessStateTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.proc = Path(self.directory.name)

    def entry(self, pid, text):
        (self.proc / str(pid)).mkdir()
        (self.proc / str(pid) / "stat").write_text(text)

    def test_a_process_that_is_gone_is_not_an_error(self):
        self.assertIsNone(process_state(4242, self.proc))

    def test_an_entry_that_vanishes_between_looking_and_reading_is_not_an_error(self):
        # The racy form looked for the entry first; here the entry is reported present and then cannot be read.
        class Vanishing:
            def __truediv__(self, other):
                return self

            def read_text(self):
                raise FileNotFoundError("reaped")
        self.assertIsNone(process_state(4242, Vanishing()))

    def test_a_process_that_cannot_be_looked_up_is_gone(self):
        class Lookup:
            def __truediv__(self, other):
                return self

            def read_text(self):
                raise ProcessLookupError("no such process")
        self.assertIsNone(process_state(4242, Lookup()))

    def test_the_state_is_read_after_the_command_name_even_when_it_holds_spaces(self):
        self.entry(7, "7 (sleep 60) Z 1 7 7 0 -1\n")
        self.assertEqual(process_state(7, self.proc), "Z")
        self.entry(8, "8 (a) b) S 1 8 8 0 -1\n")
        self.assertEqual(process_state(8, self.proc), "S")

    def test_a_running_process_is_reported_as_not_a_zombie(self):
        self.entry(9, "9 (python3) R 1 9 9 0 -1\n")
        self.assertEqual(process_state(9, self.proc), "R")


class WrapperTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        # These names must never be imported from the lesson working directory.
        (self.root / "ctm_variants.py").write_text("raise RuntimeError('hostile lesson import')")
        (self.root / "ctm_checkers.py").write_text("raise RuntimeError('hostile checker import')")
        self.request = {"version": 1, "action": "generate", "source": "#| label: q\n#| variables: |\n#|   a = pick([1, 2])\n#| field-labels: Answer\n#| note: a={#a#}\n_[{#a#}]",
            "question": "_[{#a#}]", "options": {"label": "q", "variables": "a = pick([1, 2])", "field-labels": "Answer", "note": "a={#a#}"},
            "projectRoot": str(self.root), "file": "lesson.qmd", "label": "q", "manifest": "_variants/q.yml",
            "approval": "required", "renderMode": "review", "baseHash": None}
        self.write_source(self.request["source"])

    def write_source(self, source):
        (self.root / "lesson.qmd").write_text("```{math-exercise}\n" + source + "\n```\n")

    def call(self, payload, *, ok=True, environment=None):
        completed = subprocess.run([sys.executable, str(WRAPPER), "--stdin"], cwd=self.root,
            input=json.dumps(payload), capture_output=True, text=True, timeout=120,
            env=environment or dict(os.environ, **PERSON))
        if ok:
            self.assertEqual(completed.returncode, 0, completed.stderr)
            return json.loads(completed.stdout)
        self.assertNotEqual(completed.returncode, 0)
        self.assertEqual(completed.stdout, "")
        return completed.stderr

    def installed_cli(self):
        """Use an actual installed wrapper/native/wheel tuple from hostile cwd."""
        import shutil
        extensions = self.root / "installed pack" / "_extensions"
        component = extensions / "math-exercise"
        component.mkdir(parents=True)
        for name in ("question-variants.py", "variant_resolver.py"):
            shutil.copy2(ROOT / "_extensions" / "math-exercise" / name, component / name)
        checker = extensions / "ctm-checkers"
        checker.mkdir()
        wheel = Path(os.environ["CTM_CHECKERS_WHEEL"])
        shutil.copy2(wheel, checker / wheel.name)
        shutil.copy2(wheel.parent / "checkers.json", checker / "checkers.json")
        shutil.copytree(Path(os.environ["CTM_VARIANTS_NATIVE"]), checker / "native-authoring")
        hostile = self.root / "hostile lesson cwd"
        hostile.mkdir()
        for name in ("json", "math", "ctm_variants", "ctm_checkers"):
            (hostile / (name + ".py")).write_text("raise RuntimeError('foreign lesson import')")
        environment = dict(os.environ, **PERSON)
        for key in ("CTM_VARIANTS_NATIVE", "CTM_CHECKERS_WHEEL"):
            environment.pop(key, None)
        command = [sys.executable, str(component / "question-variants.py"),
                   "--project", str(self.root), "--file", "lesson.qmd", "--label", "q"]
        def run(*arguments, ok=True):
            completed = subprocess.run([*command, *map(str, arguments)], cwd=hostile,
                capture_output=True, text=True, timeout=120, env=environment)
            if ok:
                self.assertEqual(completed.returncode, 0, completed.stderr)
                return json.loads(completed.stdout)
            self.assertNotEqual(completed.returncode, 0)
            self.assertEqual(completed.stdout, "")
            return completed.stderr
        return run

    def test_installed_file_cli_generate_html_apply_download_and_current_source_refusal(self):
        cli = self.installed_cli()
        page = self.root / "review output" / "q.html"
        generated = cli("generate25more", "--html", page)
        self.assertEqual(generated["counters"]["tested"], 2)
        self.assertTrue(all(row["n"] is None for row in generated["records"]))
        self.assertIn("Variant review: q", page.read_text())
        self.assertIn('"path": "_variants/q.yml"', page.read_text())
        manifest = self.root / "_variants/q.yml"
        original = manifest.read_bytes()
        cli("review", "--html", page)
        self.assertEqual(manifest.read_bytes(), original, "review must remain read-only")
        selected = generated["records"][0]
        downloaded = {"version": 1, "action": "decide-many", "label": "q", "manifest": "_variants/q.yml",
            "baseHash": generated["baseHash"], "projectRoot": "/downloaded-context-is-not-authoritative",
            "source": "not current source", "options": {}, "records": [{"id": "forged-record-is-ignored"}],
            "decisions": [{"id": selected["id"], "hash": selected["hash"], "status": "approved"}]}
        request_file = self.root / "downloaded decisions.json"
        request_file.write_text(json.dumps(downloaded))
        decided = cli("apply", request_file)
        current = next(row for row in decided["records"] if row["id"] == selected["id"])
        self.assertEqual(current["context"]["variant"]["n"], 1)
        saved = manifest.read_bytes()
        self.assertIn("manifest changed", cli("apply", request_file, ok=False))
        self.assertEqual(manifest.read_bytes(), saved)
        downloaded["baseHash"] = decided["baseHash"]
        request_file.write_text(json.dumps(downloaded))
        self.write_source(self.request["source"].replace("_[{#a#}]", "_[{#a+1#}]"))
        self.assertIn("differs from current candidate", cli("apply", request_file, ok=False))
        self.assertEqual(manifest.read_bytes(), saved)

    def test_file_cli_requires_explicit_generation_and_keeps_html_away_from_source_and_history(self):
        cli = self.installed_cli()
        source = (self.root / "lesson.qmd").read_bytes()
        self.assertIn("run generate25more", cli("review", ok=False))
        for target in (self.root / "lesson.qmd", self.root / "_variants/q.yml"):
            self.assertIn("must not replace", cli("generate25more", "--html", target, ok=False))
            self.assertEqual((self.root / "lesson.qmd").read_bytes(), source)
            self.assertFalse((self.root / "_variants/q.yml").exists())

    def test_installed_generate_decide_publish_and_stale_write(self):
        generated = self.call(self.request)
        self.assertEqual(generated["counters"]["tested"], 2)
        self.assertTrue(generated["counters"]["exhausted"])
        self.assertTrue(all(row["context"]["variant"] is None for row in generated["records"]))
        target = self.root / "_variants/q.yml"
        before = target.read_bytes()
        selected = generated["records"][0]
        decision = dict(self.request, action="decide", baseHash=generated["baseHash"],
            decision={"id": selected["id"], "hash": selected["hash"], "status": "approved"})
        decided = self.call(decision)
        row = next(row for row in decided["records"] if row["id"] == selected["id"])
        self.assertEqual(row["context"]["variant"], {"n": 1, "id": row["id"], "hash": row["hash"]})
        published = self.call(dict(self.request, action="resolve", renderMode="publish"))
        self.assertEqual(published["deployableIds"], [row["id"]])
        self.assertTrue(published["warnings"])
        after = target.read_bytes()
        self.assertNotEqual(before, after)
        self.assertIn("manifest changed", self.call(decision, ok=False))
        self.assertEqual(target.read_bytes(), after)

    def test_preview_is_read_only_required_publish_stops_optional_warns(self):
        self.call(dict(self.request, renderMode="publish"), ok=False)
        self.assertFalse((self.root / "_variants/q.yml").exists())
        opened_new = self.call(dict(self.request, action="resolve", approval="optional", renderMode="publish"))
        self.assertEqual(len(opened_new["deployableIds"]), 2)
        self.assertFalse((self.root / "_variants/q.yml").exists())
        preview = self.call(dict(self.request, action="resolve", renderMode="preview"))
        self.assertEqual(len(preview["records"]), 2)
        self.assertFalse((self.root / "_variants/q.yml").exists())
        self.call(self.request)
        self.assertIn("at least one current approved", self.call(dict(self.request, action="resolve", renderMode="publish"), ok=False))
        opened = self.call(dict(self.request, action="resolve", approval="optional", renderMode="publish"))
        self.assertEqual(len(opened["deployableIds"]), 2)
        self.assertTrue(any("unapproved" in warning for warning in opened["warnings"]))

    def test_replacing_every_choice_offers_fresh_review_and_optional_render_only(self):
        generated = self.call(self.request)
        path = self.root / "_variants/q.yml"
        before = path.read_bytes()
        source = self.request["source"].replace("[1, 2]", "[3]")
        self.write_source(source)
        changed = dict(self.request, action="resolve", source=source,
                       options=dict(self.request["options"], variables="a = pick([3])"))
        for mode, level in (("review", "required"), ("publish", "optional")):
            result = self.call(dict(changed, renderMode=mode, approval=level))
            self.assertEqual(result["counters"]["gone"], 2)
            self.assertEqual(result["baseHash"], generated["baseHash"])
            self.assertEqual(result["manifest"]["proposals"][:2], generated["manifest"]["proposals"])
            self.assertEqual(result["manifest"]["events"], [])
            self.assertEqual(result["manifest"]["decisions"], [])
            row, = result["records"]
            self.assertEqual(row["teacherInputs"], {"Answer": "3"})
            self.assertTrue(row["tests"]["passed"])
            self.assertIsNone(row["n"])
            self.assertEqual(result["deployableIds"], [row["id"]])
            self.assertTrue(any("unapproved" in warning for warning in result["warnings"]))
        for level in ("required", "agent"):
            message = self.call(dict(changed, renderMode="publish", approval=level), ok=False)
            self.assertIn("at least one current approved", message)
        # An individual review can only decide a retained proposal. It must
        # still offer the teacher the chance to retire missing decisions.
        cli = self.installed_cli()
        self.assertEqual(cli("review")["records"], [])
        self.assertEqual(cli("agent-export")["proposals"], [])
        self.assertEqual(path.read_bytes(), before)

    def test_native_manifest_tamper_and_source_mismatch_stop_before_execution(self):
        import shutil
        native = Path(os.environ["CTM_VARIANTS_NATIVE"])
        copied = self.root / "native"
        shutil.copytree(native, copied)
        (copied / "ctm_variants/model.py").write_text("raise RuntimeError('tampered import')")
        error = self.call(self.request, ok=False, environment=dict(os.environ, CTM_VARIANTS_NATIVE=str(copied)))
        self.assertIn("differs from its manifest", error)
        error = self.call(dict(self.request, source="#| variables: |\n#|   a = 99"), ok=False)
        self.assertIn("differs from the component-parsed", error)
        self.assertIn("differs from the component-parsed", self.call(dict(self.request, question="_[99]"), ok=False))
        self.assertFalse((self.root / "_variants/q.yml").exists())

    def test_decision_cannot_implicitly_generate_or_succeed_without_current_selection(self):
        error = self.call(dict(self.request, action="decide", decision={"id": "missing", "hash": "missing", "status": "approved"}), ok=False)
        self.assertIn("current candidate", error)
        self.assertFalse((self.root / "_variants/q.yml").exists())

    def test_total_supervisor_bounds_bootstrap_without_persisting(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("question_variants", WRAPPER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        code, stdout, stderr = module.supervised(json.dumps(self.request).encode(), timeout=0.000001)
        self.assertEqual(code, 1)
        self.assertEqual(stdout, b"")
        self.assertIn(b"total native request time budget exceeded", stderr)
        self.assertFalse((self.root / "_variants/q.yml").exists())

    def test_total_supervisor_includes_a_caller_pipe_without_input_or_eof(self):
        import importlib.util
        import io
        import time
        from unittest.mock import patch
        spec = importlib.util.spec_from_file_location("question_variants", WRAPPER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        read_fd, write_fd = os.pipe()
        with io.TextIOWrapper(os.fdopen(read_fd, "rb")) as stalled:
            try:
                started = time.monotonic()
                with patch.object(module.sys, "stdin", stalled):
                    code, stdout, stderr = module.supervised(None, timeout=0.25)
                self.assertLess(time.monotonic() - started, 3)
            finally:
                os.close(write_fd)
        self.assertEqual(code, 1)
        self.assertEqual(stdout, b"")
        self.assertIn(b"total native request time budget exceeded", stderr)
        self.assertFalse((self.root / "_variants/q.yml").exists())

    @unittest.skipIf(os.name == "nt", "POSIX process-group teardown proof")
    def test_supervisor_terminates_descendant_of_stalled_author_checker(self):
        import importlib.util
        import time
        spec = importlib.util.spec_from_file_location("question_variants", WRAPPER)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        marker = self.root / "child-pid"
        checker = "\n".join([
            "def check(response, symbols):", "    import subprocess, sys, time", "    from pathlib import Path",
            "    child = subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(60)'])",
            "    Path(" + repr(str(marker)) + ").write_text(str(child.pid))", "    time.sleep(60)", "    return True"])
        options = dict(self.request["options"], mode="custom", checker=checker)
        source = self.request["source"].replace("_[{#a#}]", "#| mode: custom\n#| checker: |\n" +
            "\n".join("#|   " + line for line in checker.splitlines()) + "\n_[{#a#}]")
        payload = dict(self.request, options=options, source=source)
        self.write_source(source)
        code, stdout, stderr = module.supervised(json.dumps(payload).encode(), timeout=5)
        self.assertEqual(code, 1)
        self.assertIn(b"time budget exceeded", stderr)
        self.assertTrue(marker.is_file(), stderr.decode())
        pid = int(marker.read_text())
        state = process_state(pid)
        if state is not None:  # None: already reaped, which is also a stopped descendant
            self.assertEqual(state, "Z", "descendant is still running")
        self.assertFalse((self.root / "_variants/q.yml").exists())

    def test_downloaded_decision_resolves_current_file_and_rejects_changed_teacher(self):
        generated = self.call(self.request)
        selected = generated["records"][0]
        decision = dict(self.request, action="decide", baseHash=generated["baseHash"],
            sourceFile="lesson.qmd", decision={"id": selected["id"], "hash": selected["hash"], "status": "approved"})
        before = (self.root / "_variants/q.yml").read_bytes()
        self.write_source(self.request["source"].replace("_[{#a#}]", "_[{#a+1#}]"))
        self.assertIn("differs from current candidate", self.call(decision, ok=False))
        self.assertEqual((self.root / "_variants/q.yml").read_bytes(), before)

    def test_documentation_fence_does_not_define_an_authoritative_question(self):
        literal = "~~~~markdown\n```{math-exercise}\n" + self.request["source"].replace("_[{#a#}]", "_[99]") + "\n```\n~~~~\n"
        (self.root / "lesson.qmd").write_text(literal + "```{math-exercise}\n" + self.request["source"] + "\n```\n")
        generated = self.call(self.request)
        self.assertEqual(generated["counters"]["tested"], 2)

    def test_dot_form_block_is_an_authoritative_question(self):
        # ```{.math-exercise} (the class form that every Quarto leaves for filters) is found like the older ```{math-exercise}.
        (self.root / "lesson.qmd").write_text("```{.math-exercise}\n" + self.request["source"] + "\n```\n")
        generated = self.call(self.request)
        self.assertEqual(generated["counters"]["tested"], 2)

    def test_dot_form_block_with_attributes_is_found_beside_an_older_form_block(self):
        # Attributes after the class on the opening line are not options; the other block has another label.
        other = self.request["source"].replace("_[{#a#}]", "_[99]").replace("label: q", "label: other")
        (self.root / "lesson.qmd").write_text("```{.math-exercise #fence-id key=value}\n" + self.request["source"] + "\n```\n"
            + "```{math-exercise}\n" + other + "\n```\n")
        generated = self.call(self.request)
        self.assertEqual(generated["counters"]["tested"], 2)

    def test_commented_and_raw_html_examples_are_not_authoritative_questions(self):
        example = "```{math-exercise}\n" + self.request["source"].replace("_[{#a#}]", "_[99]") + "\n```\n"
        hidden = "<!--\n" + example + "-->\n\n<pre>\n" + example + "</pre>\n\n"
        (self.root / "lesson.qmd").write_text(hidden + "```{math-exercise}\n" + self.request["source"] + "\n```\n")
        generated = self.call(self.request)
        self.assertEqual(generated["counters"]["tested"], 2)

    def test_notebook_freshness_reads_markdown_cells_independently_and_ignores_outputs(self):
        block = "```{.math-exercise}\n#| label: q\n#| pool: true\nFirst _[2]\n---\nSecond _[3]\n```"
        path = self.root / "notebook.IPYNB"
        # The read-only pool request must use the current notebook, not the
        # template in the request or the nearby lesson.qmd.
        request = dict(self.request, action="check-pool", sourceFile=path.name)
        cells = [
            {"cell_type": "markdown", "source": "<!-- Example of math-exercise"},
            {"cell_type": "code", "source": block, "outputs": [{"text": block + "x" * (1024 * 1024)}]},
            {"cell_type": "raw", "source": block},
            {"cell_type": "markdown", "source": block.splitlines(keepends=True)},
        ]
        path.write_text(json.dumps({"cells": cells}), encoding="utf-8")
        if not has_notebook_reader():
            self.assertIn("Update CTM Assessment", self.call(request, ok=False))
            return
        self.assertEqual(self.call(request)["count"], 2)
        cells[-1]["source"] = block.replace("---\nSecond _[3]\n", "")
        path.write_text(json.dumps({"cells": cells}), encoding="utf-8")
        self.assertEqual(self.call(request)["count"], 1)
        cells.append({"cell_type": "markdown", "source": block})
        path.write_text(json.dumps({"cells": cells}), encoding="utf-8")
        self.assertIn("exactly one current block", self.call(request, ok=False))
        self.assertFalse((self.root / "_variants").exists())

    def test_notebook_freshness_limits_total_markdown_and_never_stitches_cells(self):
        path = self.root / "notebook.ipynb"
        request = dict(self.request, action="check-pool", file=path.name)
        if not has_notebook_reader():
            path.write_text('{"cells": []}', encoding="utf-8")
            self.assertIn("Update CTM Assessment", self.call(request, ok=False))
            return
        for parts, expected in [
            (["```{math-exercise}", "#| label: q\n#| pool: true\nFirst _[2]\n```"], "exactly one current block"),
            (["x" * (512 * 1024), "y" * (512 * 1024 + 1)], "Markdown exceeds 1 MiB"),
        ]:
            with self.subTest(expected=expected):
                cells = [{"cell_type": "markdown", "source": text} for text in parts]
                path.write_text(json.dumps({"cells": cells}), encoding="utf-8")
                self.assertIn(expected, self.call(request, ok=False))


if __name__ == "__main__":
    unittest.main()
