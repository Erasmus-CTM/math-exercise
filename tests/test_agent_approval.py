"""Review of generated variants by an AI agent: the three approval levels, the agent commands, the guard.

Needs the installed native authoring (CTM_VARIANTS_NATIVE and CTM_CHECKERS_WHEEL), as test_variant_wrapper.py does.
The commands are run as a child of the test, with CLAUDECODE set, as they would run in an agent session.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WRAPPER = ROOT / "_extensions/math-exercise/question-variants.py"
REVIEW = ROOT / "_extensions/math-exercise/variants-review.py"
AGENT = "Test agent via unit tests"
SOURCE = ("#| label: q\n#| variables: |\n#|   a = pick([1, 2, 3])\n#| field-labels: Answer\n"
          "#| note: a={#a#}\n_[{#a#}]")
WITH_SOLUTION = SOURCE.replace("_[{#a#}]", "_[{#a#}]\n#| solution\nThe answer is {#a#}.")


def agent_environment(**extra):
    """The environment of an agent session, whatever shell runs the tests."""
    environment = {key: value for key, value in os.environ.items()
                   if key not in ("CLAUDECODE", "AI_AGENT", "CTM_VARIANTS_REVIEW_PAGE", "CTM_VARIANTS")}
    environment["CLAUDECODE"] = "1"
    environment.update(extra)
    return environment


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Project:
    """A copy of the generated project (three variants, none decided) and ways to run the commands on it."""

    def __init__(self, root, case):
        self.root = Path(root)
        self.assertion = case

    def write_source(self, source):
        (self.root / "lesson.qmd").write_text("```{math-exercise}\n" + source + "\n```\n")

    def run(self, command, *arguments, environment=None, ok=True):
        base = [sys.executable, str(WRAPPER), "--project", str(self.root), "--file", "lesson.qmd", "--label", "q"]
        completed = subprocess.run([*base, command, *map(str, arguments)], cwd=self.root, capture_output=True, text=True,
                                   timeout=240, env=environment or agent_environment())
        if ok:
            self.assertion.assertEqual(completed.returncode, 0, completed.stderr)
            return completed.stdout
        self.assertion.assertNotEqual(completed.returncode, 0, completed.stdout)
        return completed.stderr

    def export(self):
        return json.loads(self.run("agent-export"))

    def decide(self, export, statuses, reason="Fits the template, no exceptional case."):
        """Record the decisions; statuses maps the variable a (as text) to approved or rejected."""
        decisions = [{"id": item["id"], "hash": item["hash"], "status": statuses[item["variables"]["a"]], "reason": reason}
                     for item in export["proposals"] if item["variables"]["a"] in statuses]
        file = self.root / "decisions.json"
        file.write_text(json.dumps({"version": 1, "baseHash": export["baseHash"], "decisions": decisions}))
        return json.loads(self.run("agent-decide", "--agent", AGENT, "--decisions", file))

    def person_decides(self, status, a):
        """What the review server does for a person's click: apply a download, marked as the server's."""
        review = json.loads(self.run("review"))
        record = next(row for row in review["records"] if row["options"]["note"] == "a=" + a)
        file = self.root / "download.json"
        file.write_text(json.dumps({"version": 1, "action": "decide-many", "label": "q", "manifest": "_variants/q.yml",
            "baseHash": review["baseHash"], "decisions": [{"id": record["id"], "hash": record["hash"], "status": status}]}))
        self.run("apply", file, environment=agent_environment(CTM_VARIANTS_REVIEW_PAGE="1"))

    def publish(self, approval, ok=True):
        source = (self.root / "lesson.qmd").read_text().split("\n", 1)[1].rsplit("```", 1)[0].rstrip("\n")
        options = {"label": "q", "variables": "a = pick([1, 2, 3])", "field-labels": "Answer", "note": "a={#a#}"}
        if "#| solution" in source:
            options["solution"] = "The answer is {#a#}."
        payload = {"version": 1, "action": "resolve", "source": source, "question": "_[{#a#}]", "options": options,
                   "projectRoot": str(self.root), "file": "lesson.qmd", "label": "q", "manifest": "_variants/q.yml",
                   "approval": approval, "renderMode": "publish"}
        completed = subprocess.run([sys.executable, str(WRAPPER), "--stdin"], cwd=self.root, input=json.dumps(payload),
                                   capture_output=True, text=True, timeout=240, env=agent_environment())
        if not ok:
            self.assertion.assertNotEqual(completed.returncode, 0, completed.stdout)
            return completed.stderr
        self.assertion.assertEqual(completed.returncode, 0, completed.stderr)
        result = json.loads(completed.stdout)
        values = {row["options"]["note"][2:] for row in result["records"] if row["id"] in result["deployableIds"]}
        self.notes = result["notes"]
        return values, result["warnings"]

    def decisions(self):
        """The recorded decisions, by the variable a."""
        stored = json.loads((self.root / "_variants/q.yml").read_text())
        return {entry["snapshot"]["variables"]["a"]: entry for entry in stored["decisions"]}

    def manifest(self):
        return (self.root / "_variants/q.yml").read_text()


class AgentApprovalTests(unittest.TestCase):
    template = None

    @classmethod
    def setUpClass(cls):
        os.environ["CTM_VARIANTS_NATIVE"], os.environ["CTM_CHECKERS_WHEEL"]  # fail early, as test_variant_wrapper does
        cls.directory = tempfile.TemporaryDirectory()
        cls.template = Path(cls.directory.name) / "template"
        cls.template.mkdir()
        Project(cls.template, cls("run")).write_source(SOURCE)
        Project(cls.template, cls("run")).run("generate25more")

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        shutil.copytree(self.template, Path(self.work.name) / "p")
        self.project = Project(Path(self.work.name) / "p", self)

    def test_each_level_publishes_what_it_promises(self):
        project = self.project
        # Nothing decided: only optional publishes (all three, with a warning).
        self.assertIn("at least one current approved", project.publish("required", ok=False))
        self.assertIn("at least one current approved", project.publish("agent", ok=False))
        values, warnings = project.publish("optional")
        self.assertEqual(values, {"1", "2", "3"})
        self.assertTrue(any("unapproved" in warning for warning in warnings))
        # An agent approves 2 and 3 and rejects 1: required refuses and says why, agent publishes, a rejection never publishes.
        project.decide(project.export(), {"1": "rejected", "2": "approved", "3": "approved"})
        message = project.publish("required", ok=False)
        self.assertIn("only an agent's approval", message)
        self.assertIn("approval: agent", message)
        values, warnings = project.publish("agent")
        self.assertEqual(values, {"2", "3"})
        # A note, not a warning: the level was chosen on purpose, and a strict build stops on warnings.
        self.assertFalse(any("agent" in warning for warning in warnings), warnings)
        self.assertTrue(any("approved by an agent only" in note for note in project.notes), project.notes)
        self.assertEqual(project.publish("optional")[0], {"2", "3"})
        # A person approves 3 too and rejects 2: at required only the person's approval counts, and a person's rejection wins.
        project.person_decides("approved", "3")
        project.person_decides("rejected", "2")
        self.assertEqual(project.publish("required")[0], {"3"})
        self.assertEqual(project.publish("agent")[0], {"3"})

    def test_an_unknown_level_is_named_with_the_levels_that_exist(self):
        error = self.project.publish("sometimes", ok=False)
        self.assertIn("unknown approval level", error)
        self.assertIn("sometimes", error)
        for level in ("required", "agent", "optional"):
            self.assertIn(level, error)

    def test_export_decide_publish_at_agent_and_stay_refused_at_required(self):
        project = self.project
        exported = project.export()
        self.assertEqual(exported["kind"], "ctm-variants-agent-proposals")
        self.assertEqual(len(exported["proposals"]), 3)
        self.assertIn("exceptional", " ".join(exported["judge"]))
        self.assertIn("a = pick([1, 2, 3])", exported["template"]["source"])
        self.assertEqual(exported["template"]["sourceFile"], "lesson.qmd")
        for item in exported["proposals"]:
            self.assertEqual(item["status"], "undecided")
            self.assertTrue(item["canDecide"])
            self.assertTrue(item["tests"]["passed"])
        before = project.manifest()
        self.assertEqual(project.manifest(), before, "the export is read only")
        result = project.decide(exported, {"1": "rejected", "2": "approved", "3": "approved"},
                                reason="Nice numbers, same difficulty." )
        self.assertEqual((len(result["approved"]), len(result["rejected"]), result["stillUndecided"]), (2, 1, []))
        self.assertEqual(result["agent"], AGENT)
        stored = project.decisions()
        self.assertEqual({entry["by"] for entry in stored.values()}, {"agent"})
        self.assertEqual({entry["agent"] for entry in stored.values()}, {AGENT})
        self.assertEqual({entry["reason"] for entry in stored.values()}, {"Nice numbers, same difficulty."})
        self.assertEqual({a: entry["status"] for a, entry in stored.items()}, {"1": "rejected", "2": "approved", "3": "approved"})
        self.assertEqual(project.publish("agent")[0], {"2", "3"})
        self.assertIn("only an agent's approval", project.publish("required", ok=False))
        # The export now shows who decided, and the review page marks it.
        again = project.export()
        self.assertEqual({item["decision"]["by"] for item in again["proposals"]}, {"agent"})
        self.assertEqual({item["decision"]["agent"] for item in again["proposals"]}, {AGENT})

    def test_a_persons_decision_wins_over_an_agents(self):
        project = self.project
        project.decide(project.export(), {"1": "approved", "2": "approved", "3": "approved"})
        project.person_decides("rejected", "1")
        exported = project.export()
        by = {item["variables"]["a"]: item for item in exported["proposals"]}
        self.assertFalse(by["1"]["canDecide"])
        self.assertEqual(by["1"]["decision"]["by"], "person")
        before = project.manifest()
        file = project.root / "again.json"
        file.write_text(json.dumps({"version": 1, "baseHash": exported["baseHash"], "decisions": [
            {"id": by["1"]["id"], "hash": by["1"]["hash"], "status": "approved", "reason": "I disagree."}]}))
        error = project.run("agent-decide", "--agent", AGENT, "--decisions", file, ok=False)
        self.assertIn("a person's decision stands", error)
        self.assertEqual(project.manifest(), before)
        self.assertEqual(project.publish("agent")[0], {"2", "3"})

    def test_a_wrong_decision_records_nothing_and_every_problem_is_named(self):
        project = self.project
        exported = project.export()
        first, second = exported["proposals"][0], exported["proposals"][1]
        file = project.root / "bad.json"
        file.write_text(json.dumps({"version": 1, "baseHash": exported["baseHash"], "decisions": [
            {"id": first["id"], "hash": "0" * 16, "status": "approved", "reason": "stale hash"},
            {"id": second["id"], "hash": second["hash"], "status": "approved", "reason": "  "}]}))
        error = project.run("agent-decide", "--agent", AGENT, "--decisions", file, ok=False)
        self.assertIn("hash differs", error)
        self.assertIn("reason", error)
        self.assertEqual(project.decisions(), {})
        # The agent is named on the command line, never in the file.
        file.write_text(json.dumps({"version": 1, "baseHash": exported["baseHash"], "agent": "me", "decisions": [
            {"id": first["id"], "hash": first["hash"], "status": "approved", "reason": "ok"}]}))
        self.assertIn("--agent", project.run("agent-decide", "--agent", AGENT, "--decisions", file, ok=False))

    def test_approve_again_after_a_reworded_solution_is_recorded_as_the_agent(self):
        project = self.project
        project.decide(project.export(), {"1": "approved", "2": "approved", "3": "approved"})
        project.write_source(WITH_SOLUTION)
        self.assertIn("at least one current approved", project.publish("agent", ok=False))
        result = json.loads(project.run("agent-approve-again", "--agent", AGENT, "--reason", "Only the worked solution was added."))
        self.assertEqual(len(result["approved"]), 3)
        stored = project.decisions()
        self.assertEqual({entry["by"] for entry in stored.values()}, {"agent"})
        self.assertEqual({entry["reason"] for entry in stored.values()}, {"Only the worked solution was added."})
        self.assertEqual(project.publish("agent")[0], {"1", "2", "3"})
        self.assertIn("only an agent's approval", project.publish("required", ok=False))

    def test_the_review_script_exports_and_records_an_agents_decisions_end_to_end(self):
        project = self.project
        base = [sys.executable, str(REVIEW), "--project", str(project.root), "--file", "lesson.qmd", "--label", "q"]

        def review(*arguments, ok=True):
            completed = subprocess.run([*base, *map(str, arguments)], cwd=project.root, capture_output=True, text=True,
                                       timeout=240, env=agent_environment())
            self.assertEqual(completed.returncode == 0, ok, completed.stdout + completed.stderr)
            return completed.stdout if ok else completed.stderr
        exported = json.loads(review("--agent-export", "-"))
        file = project.root / "decisions.json"
        decisions = [{"id": item["id"], "hash": item["hash"], "status": "rejected" if item["variables"]["a"] == "1" else "approved",
                      "reason": "Checked."} for item in exported["proposals"]]
        file.write_text(json.dumps({"version": 1, "baseHash": exported["baseHash"], "decisions": decisions}))
        result = json.loads(review("--agent", AGENT, "--decisions", file))
        self.assertEqual((len(result["approved"]), len(result["rejected"])), (2, 1))
        stored = project.decisions()
        self.assertEqual({entry["by"] for entry in stored.values()}, {"agent"})
        self.assertEqual({entry["agent"] for entry in stored.values()}, {AGENT})
        self.assertEqual(project.publish("agent")[0], {"2", "3"})
        self.assertIn("need --agent", review("--decisions", file, ok=False))
        self.assertIn("--agent goes with", review("--agent", AGENT, ok=False))

    def test_the_agent_commands_resolve_the_records_themselves(self):
        project = self.project
        request = project.root / "request.json"
        request.write_text(json.dumps({"version": 1, "action": "decide-many", "records": []}))
        for command in ("agent-export", "agent-approve-again"):
            error = project.run(command, request, *(["--agent", AGENT] if command != "agent-export" else []), ok=False)
            self.assertIn("only apply accepts", error)
        self.assertIn("needs --agent", project.run("agent-decide", "--decisions", request, ok=False))
        self.assertIn("agent-export does not take --agent", project.run("agent-export", "--agent", AGENT, ok=False))
        self.assertIn("belong to the agent commands", project.run("review", "--agent", AGENT, ok=False))
        self.assertIn("write no review HTML", project.run("agent-export", "--html", project.root / "r.html", ok=False))
        # The export cannot overwrite the source or the history.
        self.assertIn("must not replace", project.run("agent-export", "--output", project.root / "lesson.qmd", ok=False))
        # Without generated variants there is nothing to review, and nothing is invented.
        empty = Path(self.work.name) / "empty"
        empty.mkdir()
        Project(empty, self).write_source(SOURCE)
        self.assertIn("no retained proposals", Project(empty, self).run("agent-export", ok=False))
        self.assertFalse((empty / "_variants").exists())

    def test_a_person_decision_from_the_command_line_is_refused_in_an_agent_session(self):
        project = self.project
        review = json.loads(project.run("review"))
        record = review["records"][0]
        decision = {"version": 1, "action": "decide-many", "label": "q", "manifest": "_variants/q.yml",
                    "baseHash": review["baseHash"], "decisions": [{"id": record["id"], "hash": record["hash"], "status": "approved"}]}
        file = project.root / "download.json"
        file.write_text(json.dumps(decision))
        before = project.manifest()
        for marker in ({"CLAUDECODE": "1"}, {"AI_AGENT": "some-agent"}):
            environment = {key: value for key, value in agent_environment().items() if key not in ("CLAUDECODE", "AI_AGENT")}
            environment.update(marker)
            self.assertIn("agent session", project.run("apply", file, environment=environment, ok=False))
        self.assertEqual(project.manifest(), before)
        # A decide request on standard input is refused the same way (the request is the one the build and the server send).
        source = (project.root / "lesson.qmd").read_text().split("\n", 1)[1].rsplit("```", 1)[0].rstrip("\n")
        stdin = dict(decision, source=source, question="_[{#a#}]", projectRoot=str(project.root), file="lesson.qmd",
                     options={"label": "q", "variables": "a = pick([1, 2, 3])", "field-labels": "Answer", "note": "a={#a#}"},
                     approval="required", renderMode="review")
        completed = subprocess.run([sys.executable, str(WRAPPER), "--stdin"], cwd=project.root, input=json.dumps(stdin),
                                   capture_output=True, text=True, timeout=240, env=agent_environment())
        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("agent session", completed.stderr)
        self.assertEqual(project.manifest(), before)
        # Only the review server's own marker records a person's click, and it records a person's decision.
        project.person_decides("approved", "2")
        entry = project.decisions()["2"]
        self.assertEqual(entry["status"], "approved")
        self.assertNotEqual(entry.get("by"), "agent")
        self.assertNotIn("agent", entry)

    def test_the_guard_function_refuses_an_agent_session_and_lets_a_person_through(self):
        native = Path(os.environ["CTM_VARIANTS_NATIVE"])
        sys.path.insert(0, str(native))
        self.addCleanup(sys.path.remove, str(native))
        for module in [key for key in sys.modules if key.split(".")[0] == "ctm_variants"]:
            del sys.modules[module]
        self.addCleanup(lambda: [sys.modules.pop(key) for key in [key for key in sys.modules if key.split(".")[0] == "ctm_variants"]])
        from ctm_variants import agent, model
        for action in ("decide", "decide-many"):
            for environ in ({"CLAUDECODE": "1"}, {"AI_AGENT": "x"}):
                with self.assertRaises(model.VariantError):
                    agent.refuse_person_request({"action": action}, environ)
            agent.refuse_person_request({"action": action}, {})
        agent.refuse_person_request({"action": "resolve"}, {"CLAUDECODE": "1"})
        agent.refuse_person_request({}, {"CLAUDECODE": "1"})

    def test_the_review_server_forwards_a_persons_click_marked_as_the_servers_own(self):
        review_server = load(REVIEW, "review_server_for_agent_tests")
        root = Path(self.work.name) / "server"
        root.mkdir()
        (root / "lesson.qmd").write_text("question")
        review = review_server.Review(root, "lesson.qmd", "q")
        self.addCleanup(review.preview_directory.cleanup)
        calls = []
        review.run = lambda *arguments, **options: calls.append(([str(argument) for argument in arguments], options))
        review.decide({"baseHash": "lease", "decisions": [{"id": "a", "status": "approved"}]})
        self.assertEqual(calls[0][0][0], "apply")
        self.assertTrue(calls[0][1].get("review_page"))


class HelpAndPageTests(unittest.TestCase):
    def help(self, script):
        completed = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, timeout=60,
                                   env=agent_environment(), cwd=tempfile.gettempdir())
        self.assertEqual(completed.returncode, 0, completed.stderr)
        return re.sub(r"\s+", " ", completed.stdout)

    def test_the_help_of_the_review_script_lets_an_agent_work_without_other_docs(self):
        text = self.help(REVIEW)
        for needed in ("--agent-export", "--agent NAME", "--decisions", "--approve-again", "--approval",
                       "baseHash", "id", "hash", "reason is required", "canDecide",
                       "fit", "exceptional", "division by zero", "degenerate matrix", "a = b", "repeated root",
                       "typical mistake", "worked solution",
                       "approval: agent", "approval: required", "A person's decision on the same variant always wins",
                       "Never edit the files in _variants/", "never apply a review page download",
                       "Do not try to get round the refusal", "Never write a request file",
                       "export again", "tests did not pass"):
            self.assertIn(needed, text)
        # Nothing an agent reads names what would get past the guard.
        for hidden in ("CLAUDECODE", "AI_AGENT", "CTM_VARIANTS_REVIEW_PAGE", "person-click", "unset"):
            self.assertNotIn(hidden, text)
        # The steps are in order.
        steps = [text.index(marker) for marker in ("1. Export", "2. Judge", "3. Record", "4. After")]
        self.assertEqual(steps, sorted(steps))

    def test_the_help_of_the_wrapper_names_the_agent_commands_and_the_guard(self):
        text = self.help(WRAPPER)
        for needed in ("agent-export", "agent-decide", "agent-approve-again", "--agent NAME", "--decisions", "--output",
                       "refused inside an agent session"):
            self.assertIn(needed, text)
        for hidden in ("CLAUDECODE", "AI_AGENT", "CTM_VARIANTS_REVIEW_PAGE", "person-click"):
            self.assertNotIn(hidden, text)

    def test_the_help_and_the_export_give_the_same_judging_criteria(self):
        native = Path(os.environ["CTM_VARIANTS_NATIVE"])
        completed = subprocess.run([sys.executable, "-I", "-c",
            "import sys; sys.path.insert(0, sys.argv[1]); from ctm_variants import agent; print(' '.join(agent.JUDGE))", str(native)],
            capture_output=True, text=True, timeout=60)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        for phrase in ("fit the intent of the template", "exceptional case", "division by zero", "degenerate matrix", "a = b",
                       "zero or repeated root", "typical mistake", "model answer that the checks would not accept"):
            self.assertIn(phrase, completed.stdout)
        text = self.help(REVIEW)
        for phrase in ("division by zero", "degenerate matrix", "a = b", "repeated root", "typical mistake", "model answer that the checks would not accept"):
            self.assertIn(phrase, text)


class ReviewPageApprovalTests(unittest.TestCase):
    """The review page is given the page's approval level, so agent-decided rows read correctly."""

    @classmethod
    def setUpClass(cls):
        os.environ["CTM_VARIANTS_NATIVE"]
        cls.directory = tempfile.TemporaryDirectory()
        cls.project = Project(Path(cls.directory.name), cls("run"))
        cls.project.write_source(SOURCE)
        cls.project.run("generate25more")
        cls.project.decide(cls.project.export(), {"1": "approved", "2": "approved", "3": "rejected"})
        cls.module = load(REVIEW, "review_server_for_page_tests")

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def review(self, **options):
        review = self.module.Review(self.project.root, "lesson.qmd", "q", **options)
        self.addCleanup(review.preview_directory.cleanup)
        return review

    def page(self, **options):
        review = self.review(**options)
        return review, review.page("/" + "a" * 43 + "/").decode()

    def test_the_page_level_decides_whether_an_agents_decision_still_needs_a_person(self):
        review, page = self.page()
        self.assertEqual(review.approval(), "required")
        self.assertEqual(page.count('data-needs="true"'), 3)
        self.assertIn("Decided by agent", page)
        review, page = self.page(approval="agent")
        self.assertEqual(page.count('data-needs="true"'), 0)
        self.assertEqual(page.count('data-needs="false"'), 3)
        self.assertIn("Decided by agent", page)

    def test_a_wrong_build_level_stops_as_the_build_does(self):
        from unittest import mock
        with mock.patch.dict(os.environ, {"CTM_VARIANTS": "sometimes"}):
            with self.assertRaisesRegex(ValueError, "CTM_VARIANTS must be required, optional, agent or review"):
                self.review().approval()

    def test_the_level_comes_from_the_build_environment_or_the_pages_settings(self):
        from unittest import mock
        with mock.patch.dict(os.environ, {"CTM_VARIANTS": "agent"}):
            self.assertEqual(self.review().approval(), "agent")
        with mock.patch.dict(os.environ, {"CTM_VARIANTS": "review"}):
            self.assertEqual(self.review(approval="optional").approval(), "optional")
        with self.assertRaises(ValueError):
            self.review(approval="sometimes")
        if not shutil.which("quarto") or not (ROOT / "_extensions/ctm-libs/read-settings.ts").is_file():
            self.skipTest("the page settings are read with ctm-libs' reader and Quarto")
        config = self.project.root / "_quarto.yml"
        self.addCleanup(lambda: config.exists() and config.unlink())
        config.write_text("project:\n  type: default\nctm-assessment:\n  variants:\n    approval: agent\n")
        with mock.patch.dict(os.environ):
            os.environ.pop("CTM_VARIANTS", None)
            self.assertEqual(self.review().approval(), "agent")
            config.write_text("project:\n  type: default\n")
            self.assertEqual(self.review().approval(), "required")


if __name__ == "__main__":
    unittest.main()
