"""options.yml lists every option of math-exercise that the code reads, and nothing else.

The `#|` lines of an exercise are read as `opts["name"]` (and `opts.name`) by the Lua files of the extension;
the `math-exercise:` metadata section is read with `ctm.settings.*`. Both are compared with
`_extensions/math-exercise/options.yml` in both directions, with the allowed values and literal defaults too.
"""
import copy
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import options_drift as drift  # noqa: E402

EXTENSION = ROOT / '_extensions' / 'math-exercise'
LUA = ['_extensions/math-exercise/*.lua']
PYTHON = ['_extensions/math-exercise/*.py']
NOT_OPTIONS = ('_extensions/math-exercise/ctm-bootstrap.lua',)  # its `opts` is the loader's, not an exercise's

RULES = [
    drift.Rule(LUA, 'cell', r"""\bopts\[["'](?P<key>[a-z][a-z-]*)["']\]"""),
    drift.Rule(LUA, 'cell', r"""\bopts\.(?P<key>[a-z][a-z-]*)\b"""),
    # the generator and the question tests read the options of a source file too: options.get("variants", 25), options["tests"]
    drift.Rule(PYTHON, 'cell', r"""\boptions(?:\.get\(|\[)["'](?P<key>[a-z][a-z-]*)["']"""),
    # ctm-libs reads the policy options of a cell: ctm.feedback.selection(el, opts[, key])
    drift.Rule(LUA, 'cell', r"""\bfeedback\.selection\(el, opts\)""", key='feedback-policy'),
    drift.Rule(LUA, 'cell', r"""\bfeedback\.selection\(el, opts, ["'](?P<key>[a-z-]+)["']\)"""),
]

# Set or read by the code itself, never written by an author.
INTERNAL = {
    ('cell', None, 'tests-base'),    # the page's folder, added before the tests run
    ('cell', None, 'question'),      # the question text, added before the tests run
    ('cell', None, 'parsons'),       # the drag-and-drop input, encoded for the page
    ('cell', None, 'translations'),  # the language sections of a generated exercise
    ('cell', None, 'solution'),      # the solution section of a generated exercise
    ('cell', None, 'parameters'),    # removed: the build stops and says to use variables
    # ai-feedback: similar is declared by ctm-libs
    ('settings', 'ai-feedback', 'similar'),
}


# Declared options that no pattern above can find: `note` is read from the resolved variant (variant_resolver.py: resolved.get("note")).
UNREAD_OK = {('cell', None, 'note')}

# The defaults the code gives an option that the author left out, written as literals:
#   opts["key"] or "literal"      opts.key or "literal"      bool(opts, 'key', true)   integer(opts, 'key', 3)
# Only literals count; `opts["label"] or eid` and `or nil` name no default.
LITERAL = r"""(?P<literal>"[^"]*"|'[^']*'|true|false|-?\d+(?:\.\d+)?)(?![\w.])"""
OR_DEFAULT = re.compile(r"""\bopts(?:\[(?P<q>["'])(?P<key>[a-z][a-z-]*)(?P=q)\]|\.(?P<dotted>[a-z][a-z-]*))\s+or\s+""" + LITERAL)
# opts["key"] == "x" and "x" or "y": the default is y.
TERNARY_DEFAULT = re.compile(r"""\bopts\[(?P<q>["'])(?P<key>[a-z][a-z-]*)(?P=q)\]\s*==\s*(?:"[^"]*"|'[^']*')\s+and\s+(?:"[^"]*"|'[^']*')\s+or\s+""" + LITERAL)
# opts["key"] == "true" means the option is off when it is left out; opts["key"] ~= "false" means it is on.
SWITCH = re.compile(r"""\bopts\[(?P<q>["'])(?P<key>[a-z][a-z-]*)(?P=q)\]\s*(?P<op>==|~=)\s*(?P<q2>["'])(?P<word>true|false)(?P=q2)""")
HELPER_DEFAULT = re.compile(r"""\b(?:bool|integer|number)\(\s*opts\s*,\s*(?P<q>["'])(?P<key>[a-z][a-z-]*)(?P=q)\s*,\s*""" + LITERAL)

# An option name with a literal default that the options.yml entry does not describe, because it belongs to another kind of
# block than the plain exercise: the parsons input and the equivalence reasoning cell have their own `mode`.
OTHER_DEFAULTS = {
    ('mode', 'parsons'): 'a parsons input: its mode is parsons or custom',
    ('mode', 'equiv'): 'an equivalence reasoning cell: its mode is equiv',
}


def literal_defaults():
    """[(key, literal text, python value, file, line)] for every literal default in the Lua files."""
    found = []
    for path in sorted(ROOT.glob(LUA[0])):
        rel = str(path.relative_to(ROOT))
        if rel in NOT_OPTIONS:
            continue
        text = path.read_text(encoding='utf-8')
        for match in SWITCH.finditer(text):  # a boolean's default, as the comparison implies it
            if (match.group('op'), match.group('word')) in (('==', 'true'), ('~=', 'false')):
                implied = 'false' if match.group('op') == '==' else 'true'
                found.append((match.group('key'), implied, implied == 'true', rel, text.count('\n', 0, match.start()) + 1))
        for pattern in (OR_DEFAULT, HELPER_DEFAULT, TERNARY_DEFAULT):
            for match in pattern.finditer(text):
                key = match.groupdict().get('key') or match.groupdict().get('dotted')
                literal = match.group('literal')
                if literal in ('true', 'false'):
                    value = literal == 'true'
                elif literal[0] in '"\'':
                    value = literal[1:-1]
                else:
                    value = float(literal) if '.' in literal else int(literal)
                found.append((key, literal, value, rel, text.count('\n', 0, match.start()) + 1))
    return found


def number_of(value):
    """The number a literal stands for (a string that reads as one counts), or None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def default_problems(data, defaults):
    """Where a literal default of the code disagrees with options.yml: in value or in type."""
    options = {o['key']: o for o in data['options'] if o['where'] == 'cell'}
    problems = []
    for key, literal, value, file, line in defaults:
        where = '%s:%d: `%s` defaults to %s in the code' % (file, line, key, literal)
        option = options.get(key)
        if option is None:
            continue  # an undeclared option is the other test's finding
        if (key, value) in OTHER_DEFAULTS:
            continue
        kind, declared = option['type'], option.get('default')
        if kind == 'boolean':
            if not (isinstance(value, bool) or value in ('true', 'false')):
                problems.append(where + ', which is not a boolean, but options.yml gives the type boolean')
            elif declared is not None and str(declared).lower() != str(value).lower():
                problems.append(where + ' but options.yml says %r' % declared)
        elif kind in ('integer', 'number'):
            if number_of(value) is None:
                if value == '':
                    if declared is not None:
                        problems.append(where + ' (no default) but options.yml says %r' % declared)
                else:
                    problems.append(where + ', which is not a number, but options.yml gives the type %s' % kind)
            elif kind == 'integer' and number_of(value) != int(number_of(value)):
                problems.append(where + ', which is not a whole number, but options.yml gives the type integer')
            elif declared is None or number_of(declared) != number_of(value):
                problems.append(where + ' but options.yml says %r' % declared)
        else:  # choice, string, text, path, list, json: written as text
            if not isinstance(value, str):
                problems.append(where + ', which is not text, but options.yml gives the type %s' % kind)
            elif value == '':
                if declared not in (None, ''):
                    problems.append(where + ' (empty) but options.yml says %r' % declared)
            elif declared is None or str(declared) != value:
                problems.append(where + ' but options.yml says %r' % declared)
    for key, option in options.items():
        if 'default' in option and key not in DEFAULT_ELSEWHERE and not any(d[0] == key and (key, d[2]) not in OTHER_DEFAULTS for d in defaults):
            problems.append('options.yml gives `%s` the default %r, but no literal default in the code says so (`opts["%s"] or <literal>`, a comparison with "true", or a `bool`/`integer` helper)' % (key, option['default'], key))
    return problems


# Options whose default is applied by the code in another way than a literal (the reason is kept here). None today.
DEFAULT_ELSEWHERE = {}


def code():
    reads = drift.collect(ROOT, RULES, exclude=NOT_OPTIONS)
    calls = drift.settings_calls(ROOT, LUA, exclude=NOT_OPTIONS)
    reads += [drift.Read('settings', call.section, call.key, call.file, call.line) for call in calls]
    return reads, calls


class Options(unittest.TestCase):
    def setUp(self):
        self.data = drift.load(EXTENSION / 'options.yml')
        self.reads, self.calls = code()

    def test_the_file_matches_the_code_in_both_directions(self):
        self.assertEqual(drift.compare(self.data, self.reads, self.calls, internal=INTERNAL, unread_ok=UNREAD_OK), [])

    def test_the_extraction_finds_the_options(self):
        found = {(read.where, read.key) for read in self.reads}
        for expected in (('cell', 'mode'), ('cell', 'tolerance'), ('cell', 'feedback-policy'), ('cell', 'generation-policy'),
                         ('cell', 'harder'), ('settings', 'feedback')):
            self.assertIn(expected, found)

    def test_the_options_that_python_reads_are_found_and_must_be_listed(self):
        found = {(read.where, read.key) for read in self.reads}
        self.assertIn(('cell', 'variants'), found)
        data = copy.deepcopy(self.data)
        data['options'] = [o for o in data['options'] if o['key'] != 'variants']
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL, unread_ok=UNREAD_OK)
        self.assertTrue(any('`variants`' in p and 'does not declare' in p for p in problems), problems)

    def test_an_option_the_code_reads_but_the_file_lacks_is_reported(self):
        data = copy.deepcopy(self.data)
        data['options'] = [o for o in data['options'] if o['key'] != 'board-title']
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL, unread_ok=UNREAD_OK)
        self.assertTrue(any('`board-title`' in p and 'does not declare' in p for p in problems), problems)

    def test_a_declared_option_that_no_code_reads_is_reported(self):
        data = copy.deepcopy(self.data)
        data['options'].append(dict(key='never-read', where='cell', type='string', description='Nothing reads this.', example='never-read: x'))
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL, unread_ok=UNREAD_OK)
        self.assertTrue(any('`never-read`' in p and 'no code reads' in p for p in problems), problems)

    def test_changed_values_and_defaults_of_a_setting_are_reported(self):
        data = copy.deepcopy(self.data)
        for option in data['options']:
            if option['key'] == 'feedback':
                option['values'] = ['auto', 'true']
                option['default'] = 'true'
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL, unread_ok=UNREAD_OK)
        self.assertTrue(any('allows' in p and '`feedback`' in p for p in problems), problems)
        self.assertTrue(any('defaults to' in p and '`feedback`' in p for p in problems), problems)

    def test_the_modes_of_the_file_are_the_modes_the_code_documents_and_the_input_kinds_add(self):
        # Both directions: the header comment of math-exercise.lua lists the modes of a plain exercise; a parsons input and an
        # equivalence reasoning cell add theirs (the literal defaults of `mode` in OTHER_DEFAULTS).
        text = (EXTENSION / 'math-exercise.lua').read_text(encoding='utf-8')
        block = re.search(r'^-- Modes \(#\| mode:\):\n((?:--[ ]+.*\n)+)', text, re.M).group(1)
        documented = set()
        for line in block.splitlines():
            match = re.match(r'--   ([a-z_ /]+?)\s+(?:\(default\)\s+)?[\u2013-]', line)
            if match:
                documented |= {mode.strip() for mode in match.group(1).split('/')}
        documented |= {value for key, value in OTHER_DEFAULTS if key == 'mode'}
        declared = set(next(o for o in self.data['options'] if o['key'] == 'mode')['values'])
        self.assertEqual(declared, documented)

    def test_warnings_go_through_quarto_log_so_strict_builds_and_the_docs_build_see_them(self):
        # `ctm-assessment: strict: true` and the documentation build collect what quarto.log.warning prints, not what is written to
        # stderr. The one stderr write that remains is a fatal error (it exits 1 on the next line), not a warning.
        allowed = {'math-exercise.lua': 1}
        for path in sorted(EXTENSION.glob('*.lua')):
            writes = len(re.findall(r'io\.stderr:write', path.read_text(encoding='utf-8')))
            self.assertEqual(writes, allowed.get(path.name, 0), path.name)

    def test_the_extraction_finds_the_literal_defaults(self):
        found = {(key, value) for key, _, value, _, _ in literal_defaults()}
        for expected in (('mode', 'equivalent'), ('form-credit', '0.5'), ('tolerance', ''), ('vars', ''), ('mode', 'parsons'), ('mode', 'equiv'),
                         ('vecdir', 'col'), ('pool', False), ('partial-credit', False), ('embed-response', False)):
            self.assertIn(expected, found)

    def test_every_literal_default_of_the_code_matches_the_file_in_value_and_type(self):
        self.assertEqual(default_problems(self.data, literal_defaults()), [])

    def test_a_changed_default_in_the_file_is_reported(self):
        data = copy.deepcopy(self.data)
        for option in data['options']:
            if option['key'] == 'form-credit':
                option['default'] = 0.75
            if option['key'] == 'mode':
                option['default'] = 'exact'
            if option['key'] == 'pool':
                option['default'] = True
        problems = default_problems(data, literal_defaults())
        self.assertTrue(any('`pool` defaults to false' in p for p in problems), problems)
        self.assertTrue(any('`form-credit` defaults to "0.5"' in p and '0.75' in p for p in problems), problems)
        self.assertTrue(any('`mode` defaults to "equivalent"' in p and "'exact'" in p for p in problems), problems)

    def test_a_changed_default_in_the_code_is_reported(self):
        defaults = [d if d[0] != 'form-credit' else (d[0], '"0.9"', '0.9', d[3], d[4]) for d in literal_defaults()]
        problems = default_problems(self.data, defaults)
        self.assertTrue(any('`form-credit` defaults to "0.9"' in p for p in problems), problems)

    def test_a_default_of_the_wrong_type_is_reported(self):
        for key, literal, value, expect in (('form-credit', 'true', True, 'not a number'), ('form-credit', '"half"', 'half', 'not a number'),
                                            ('decplaces', '2.5', 2.5, 'not a whole number'), ('pool', '3', 3, 'not a boolean'),
                                            ('mode', '2', 2, 'not text')):
            defaults = [(key, literal, value, 'x.lua', 1)]
            problems = default_problems(self.data, defaults)
            self.assertTrue(any(expect in p and '`%s`' % key in p for p in problems), (key, problems))

    def test_a_declared_default_that_the_code_never_applies_is_reported(self):
        data = copy.deepcopy(self.data)
        next(o for o in data['options'] if o['key'] == 'tolerance')['default'] = '0.5'
        problems = default_problems(data, literal_defaults())
        self.assertTrue(any('`tolerance`' in p for p in problems), problems)

    def test_the_helper_form_is_found_too(self):
        text = "local a = bool(opts, 'pool', true)\nlocal b = integer(opts, \"decplaces\", 2)\nlocal c = opts.harder or 4\n"
        found = {}
        for pattern in (OR_DEFAULT, HELPER_DEFAULT):
            for match in pattern.finditer(text):
                found[match.groupdict().get('key') or match.groupdict().get('dotted')] = match.group('literal')
        self.assertEqual(found, {'pool': 'true', 'decplaces': '2', 'harder': '4'})


if __name__ == '__main__':
    unittest.main()
