"""Focused component identity and exact marker transport contracts."""
import copy
import importlib.util
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("variant_resolver", ROOT / "_extensions/math-exercise/variant_resolver.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ResolverTests(unittest.TestCase):
    def row(self, question="Find $x + {@a@}$: _[{@a/2@}]", *, options=None, variables=None, choices=None):
        from sympy import Integer, Symbol
        options = {"field-labels": "Answer", "mode": "equivalent", "vars": "x", **(options or {})}
        return module.resolver(question, options, file="lesson.qmd", label="q")({
            "variables": variables or {"a": Integer(2), "x": Symbol("x")},
            "choices": [Integer(2)] if choices is None else choices})

    def test_exact_teacher_marker_and_actual_grading(self):
        from ctm_checkers.variants import decode_context
        from ctm_variants.validation import validate_math_candidate
        row = self.row()
        data = row["data"]
        fields, variables, teacher, identity = decode_context(data["context"])
        self.assertEqual(fields, ["Answer"])
        self.assertEqual(teacher["Answer"], 1)
        self.assertIsNone(identity)
        self.assertEqual(data["teacher_inputs"], {"Answer": "1"})
        self.assertTrue(data["options"]["question"].endswith("_[1]"))
        self.assertTrue(validate_math_candidate(data["options"], ".", context=data["context"],
            teacher_inputs=data["teacher_inputs"])["passed"])

    def test_b1_prose_and_generated_variable_names_do_not_change_content_hash(self):
        from sympy import Integer, Symbol
        first = self.row()
        renamed = self.row("Calculate $x + {@b@}$ please: _[{@b/2@}]",
            variables={"b": Integer(2), "x": Symbol("x"), "unused": Integer(9)})
        self.assertEqual(first["hash"], renamed["hash"])
        self.assertEqual(first["id"], renamed["id"])
        self.assertNotEqual(first["snapshot"]["checksum"], renamed["snapshot"]["checksum"])

    def test_b1_order_operator_raw_prose_answer_and_grading_changes_void_approval(self):
        baseline = self.row("$x + {@a@}$, raw {#a#}: _[{@a/2@}]")
        for question, options in [
            ("$x - {@a@}$, raw {#a#}: _[{@a/2@}]", None),
            ("$x + {@a@}$, raw {#a+1#}: _[{@a/2@}]", None),
            ("$x + {@a@}$, raw {#a#}: _[{@a@}]", None),
            ("$x + {@a@}$, raw {#a#}: _[{@a/2@}]", {"tolerance": "0.1"}),
        ]:
            self.assertNotEqual(baseline["hash"], self.row(question, options=options)["hash"])
        self.assertNotEqual(self.row("${@a@}-{@a+1@}$ _[1]")["hash"],
                            self.row("${@a+1@}-{@a@}$ _[1]")["hash"])

    def test_stricter_equivalence_rules_change_approval_and_saved_variant_hash(self):
        old = self.row()
        self.assertEqual(old["hash"], "8236396ee4ed2804")  # Before these options were tracked.
        defaults = {"check-domain": "false", "decimals": "close"}
        self.assertEqual(old["hash"], self.row(options=defaults)["hash"])
        for rule in ({"check-domain": "true"}, {"decimals": "exact"}):
            with self.subTest(rule=rule):
                changed = self.row(options=rule)
                self.assertEqual(old["id"], changed["id"])
                self.assertNotEqual(old["hash"], changed["hash"])
        numeric = {"mode": "numeric"}
        ignored = dict(numeric, **{"check-domain": "true", "decimals": "exact"})
        self.assertEqual(self.row(options=numeric)["hash"], self.row(options=ignored)["hash"])

    def test_written_form_and_domain_use_the_key_that_students_see(self):
        from ctm_variants.validation import validate_math_candidate
        for key, simplified, flags in (("x+x", "2*x", {"mode": "exact"}),
                                       ("x/x", "1", {"check-domain": "true"})):
            with self.subTest(key=key):
                row = self.row("_[" + key + "]", options=dict(flags, tests=[
                    {"name": "different form or domain", "answers": ["raw('" + simplified + "')"],
                     "expect": "wrong"}]))
                data = row["data"]
                self.assertTrue(validate_math_candidate(data["options"], ".", context=data["context"],
                    teacher_inputs=data["teacher_inputs"])["passed"])
                self.assertNotEqual(row["hash"], self.row("_[" + simplified + "]", options=flags)["hash"])

    def test_custom_grading_tracks_variables_used_only_by_the_checker(self):
        from sympy import Integer
        from ctm_variants.validation import validate_math_candidate
        checker = """def check(response, symbols):
    values = response['variables']
    return {'correct': bool(abs(response['answers']['Answer'] - values['a']) <= values['margin'])}
"""
        rows = []
        for margin, expected in ((1, "wrong"), (2, "correct")):
            row = self.row("Estimate {@a@}: _[{@a@}]",
                variables={"a": Integer(5), "margin": Integer(margin)}, choices=[Integer(5)],
                options={"mode": "custom", "checker": checker,
                         "tests": [{"name": "upper bound", "answers": [7], "expect": expected}]})
            data = row["data"]
            self.assertTrue(validate_math_candidate(data["options"], ".", context=data["context"],
                teacher_inputs=data["teacher_inputs"])["passed"])
            rows.append(row)
        self.assertEqual(rows[0]["id"], rows[1]["id"])
        self.assertEqual(rows[0]["snapshot"]["teacher"], rows[1]["snapshot"]["teacher"])
        self.assertNotEqual(rows[0]["hash"], rows[1]["hash"])

    def test_labels_required_and_counted_and_tests_not_silently_discarded(self):
        for options in ({}, {"field-labels": ""}, {"field-labels": "A,A"}, {"field-labels": "A,B"}):
            with self.assertRaisesRegex(ValueError, "field-labels"):
                module.resolver("_[1]", options)
        with self.assertRaisesRegex(ValueError, "declarative tests"):
            self.row(options={"tests": "assert False"})

    def test_scalar_marker_after_text_uses_input_syntax_like_existing_component(self):
        row = self.row("x_[{@a/3@}]")
        self.assertEqual(row["data"]["options"]["question"], "x_[2/3]")
        self.assertEqual(row["data"]["teacher_inputs"], {"Answer": "2/3"})

    def test_translation_copies_do_not_duplicate_mathematics_identity(self):
        plain = self.row()
        translated = self.row(options={"translations": {"nb": {"question": "Finn $x + {@a@}$: _[{@a/2@}]", "solution": ""}}})
        self.assertEqual(plain["hash"], translated["hash"])
        self.assertTrue(translated["data"]["options"]["translations"]["nb"]["question"].endswith("_[1]"))

    def test_translations_cannot_change_teacher_answers_or_field_structure(self):
        for question in ("_[{@a/2+1@}]", "No input", "_[1] _[2]"):
            with self.assertRaisesRegex(ValueError, "teacher answers|field-labels"):
                self.row(options={"translations": {"nb": {"question": question, "solution": ""}}})

    def test_explicit_board_projection_is_plain_json_and_preserves_exact_grading_values(self):
        from sympy import Integer, Rational, Symbol, Matrix
        from ctm_checkers.variants import decode_context
        variables = {"a": Integer(2), "x": Symbol("x"), "half": Rational(1,2),
                     "third": Rational(1,3), "large": Integer(2)**70, "matrix": Matrix([[Rational(1,2)]]),
                     "optional": None, "nested": [None, {"empty": None}]}
        row = self.row(options={"boards": "diagram"}, variables=variables)
        values = row["data"]["options"]["board-values"]
        self.assertEqual(values, {"a": 2, "x": "x", "half": .5, "third": "1/3",
                                  "large": str(2**70), "matrix": [[.5]], "optional": None, "nested": [None, {"empty": None}]})
        context_variables = decode_context(row["data"]["context"])[1]
        self.assertEqual(context_variables["third"], Rational(1,3))
        self.assertEqual(context_variables["large"], Integer(2)**70)
        self.assertNotIn("board-values", self.row()["data"]["options"])


    def test_review_teacher_display_is_exact_late_and_rejects_printer_markup(self):
        from sympy import Rational, Matrix, Symbol, pi
        values={'ratio':Rational(1,3),'matrix':Matrix([[1,Rational(2,3)],[3,4]]),'greek':pi,
                'hostile':Symbol('<script>alert(1)</script>'),'literal':'plain text'}
        before=copy.deepcopy(values)
        row=self.row();candidate_before=copy.deepcopy(row)
        display=module.teacher_display_projection(values)
        self.assertEqual(set(display),{'ratio','matrix','greek'})
        self.assertIn('<mfrac>',display['ratio']['mathml']);self.assertEqual(display['ratio']['latex'],r'\frac{1}{3}')
        self.assertIn('<mtable>',display['matrix']['mathml']);self.assertNotIn('mfenced',display['matrix']['mathml'])
        self.assertIn('π',display['greek']['mathml'])
        self.assertEqual(values,before);self.assertEqual(row,candidate_before)
        self.assertEqual(set(row['data']),{'options','context','teacher_inputs'})


if __name__ == "__main__":
    unittest.main()
