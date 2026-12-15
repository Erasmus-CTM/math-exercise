"""options.yml lists every option of math-exercise that the code reads, and nothing else.

The `#|` lines of an exercise are read as `opts["name"]` (and `opts.name`) by the Lua files of the extension;
the `math-exercise:` metadata section is read with `ctm.settings.*`. Both are compared with
`_extensions/math-exercise/options.yml` in both directions, with the allowed values and literal defaults too.
"""
import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import options_drift as drift  # noqa: E402

EXTENSION = ROOT / '_extensions' / 'math-exercise'
LUA = ['_extensions/math-exercise/*.lua']
NOT_OPTIONS = ('_extensions/math-exercise/ctm-bootstrap.lua',)  # its `opts` is the loader's, not an exercise's

RULES = [
    drift.Rule(LUA, 'cell', r"""\bopts\[["'](?P<key>[a-z][a-z-]*)["']\]"""),
    drift.Rule(LUA, 'cell', r"""\bopts\.(?P<key>[a-z][a-z-]*)\b"""),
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
        self.assertEqual(drift.compare(self.data, self.reads, self.calls, internal=INTERNAL), [])

    def test_the_extraction_finds_the_options(self):
        found = {(read.where, read.key) for read in self.reads}
        for expected in (('cell', 'mode'), ('cell', 'tolerance'), ('cell', 'feedback-policy'), ('cell', 'generation-policy'),
                         ('cell', 'harder'), ('settings', 'feedback')):
            self.assertIn(expected, found)

    def test_an_option_the_code_reads_but_the_file_lacks_is_reported(self):
        data = copy.deepcopy(self.data)
        data['options'] = [o for o in data['options'] if o['key'] != 'board-title']
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL)
        self.assertTrue(any('`board-title`' in p and 'does not declare' in p for p in problems), problems)

    def test_a_declared_option_that_no_code_reads_is_reported(self):
        data = copy.deepcopy(self.data)
        data['options'].append(dict(key='never-read', where='cell', type='string', description='Nothing reads this.', example='never-read: x'))
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL)
        self.assertTrue(any('`never-read`' in p and 'no code reads' in p for p in problems), problems)

    def test_changed_values_and_defaults_of_a_setting_are_reported(self):
        data = copy.deepcopy(self.data)
        for option in data['options']:
            if option['key'] == 'feedback':
                option['values'] = ['auto', 'true']
                option['default'] = 'true'
        problems = drift.compare(data, self.reads, self.calls, internal=INTERNAL)
        self.assertTrue(any('allows' in p and '`feedback`' in p for p in problems), problems)
        self.assertTrue(any('defaults to' in p and '`feedback`' in p for p in problems), problems)

    def test_every_mode_in_the_file_is_known_to_the_code(self):
        # The modes the code accepts are listed in the header comment of math-exercise.lua
        text = (EXTENSION / 'math-exercise.lua').read_text(encoding='utf-8')
        declared = next(o for o in self.data['options'] if o['key'] == 'mode')['values']
        for mode in declared:
            self.assertIn(mode, text, mode)


if __name__ == '__main__':
    unittest.main()
