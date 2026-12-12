#!/usr/bin/env python3
"""Mutation check of the build-time reading of an equivalence cell's lines (_extensions/math-exercise/equiv-admit.mjs and its call in math-exercise.lua,
and the refusals of equiv.lua). Each mutant changes one guard in a scratch copy of the extension; `node --test tests/equiv.test.mjs` must fail on it.

  CTM_CHECKERS_EXTENSION=... CTM_STACK_EXTENSION=... CTM_STACK_NATIVE_PACKAGE=... python3 tests/mutate-equiv-build.py [NAME ...]

The files are restored after every mutant (and at the end, whatever happens). Exit status 1 when a mutant survives that is not listed in EQUIVALENT."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / '_extensions/math-exercise'
ADMIT, LUA, EQUIV = EXT / 'equiv-admit.mjs', EXT / 'math-exercise.lua', EXT / 'equiv.lua'
MUTANTS = {
    'admission-not-run': (LUA, "local checked, reply = pcall(pandoc.pipe, node,", "local checked, reply = false, pcall(pandoc.pipe, node,"),
    'problems-ignored': (LUA, "elseif type(verdict.problems) == 'table' and #verdict.problems > 0 then", "elseif false then"),
    'a-failed-node-is-an-error': (LUA, "if type(verdict) ~= 'table' then\n        io.stderr:write", "if type(verdict) ~= 'table' then\n        fail('node')\n        io.stderr:write"),
    'model-answer-not-read': (ADMIT, "check(cell, 'the model answer', cell.answer || [], true);", ""),
    'initial-lines-not-read': (ADMIT, "check(cell, 'the lines filled in beforehand', cell.initial || [], !!(cell.options && cell.options.comments));", ""),
    'model-answer-read-without-comments': (ADMIT, "check(cell, 'the model answer', cell.answer || [], true);", "check(cell, 'the model answer', cell.answer || [], false);"),
    'refused-line-passes': (ADMIT, "if (line.status !== 'admitted') problems.push", "if (false) problems.push"),
    'whole-refusal-passes': (ADMIT, "if (result.status === 'invalid' && !result.lines.length) problems.push", "if (false) problems.push"),
    'allowempty-accepted': (EQUIV, 'if attrs.allowempty ~= nil then', 'if false then'),
    'minlines-unbounded': (EQUIV, 'minlines = {0, 20}', 'minlines = {0, 2000}'),
    'final-any-value': (EQUIV, 'if not options.final then fail(', 'if false then fail('),
    'final-false-is-form': (EQUIV, '["false"] = "none"}', '["false"] = "form"}'),
    'final-true-is-none': (EQUIV, '["true"] = "form",', '["true"] = "none",'),
    'final-equiv-is-form': (EQUIV, 'equiv = "equiv", none', 'equiv = "form", none'),
    'final-option-dropped': (EQUIV, 'options.final = FINAL[attrs.final]', 'options.final = nil'),
}
# Mutants that cannot change a verdict, with the reason.
EQUIVALENT = {
    'whole-refusal-passes': 'a refusal of the whole response without a line is the limit of 32768 characters, and equiv.lua stops a cell at 8000 characters first',
}


def main(names):
    originals = {path: path.read_bytes() for path in (ADMIT, LUA, EQUIV)}
    results = {}
    try:
        for name in names or MUTANTS:
            path, old, new = MUTANTS[name]
            text = originals[path].decode()
            if text.count(old) != 1:
                print(f'{name}: the text to change occurs {text.count(old)} times; the mutant is out of date')
                results[name] = 'stale'
                continue
            path.write_text(text.replace(old, new))
            run = subprocess.run(['node', '--test', 'tests/equiv.test.mjs'], cwd=ROOT, capture_output=True, text=True, timeout=1500)
            path.write_bytes(originals[path])
            results[name] = 'killed' if run.returncode != 0 else 'SURVIVED'
            print(f'{name}: {results[name]}', flush=True)
    finally:
        for path, data in originals.items():
            path.write_bytes(data)
    bad = [n for n, r in results.items() if r != 'killed' and n not in EQUIVALENT]
    print(f'{len(results)} mutants, {sum(1 for r in results.values() if r == "killed")} killed, {sum(1 for n, r in results.items() if r != "killed" and n in EQUIVALENT)} equivalent, survivors or stale: {bad}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
