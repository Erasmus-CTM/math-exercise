#!/usr/bin/env python3
"""Mutation check of the build-time reading of an equivalence cell (_extensions/math-exercise/equiv-admit.mjs, the Lua filter's calls of it and of ctm-stack's
check of the model answers, and the refusals of equiv.lua). Each mutant changes one guard in a scratch copy of the extension and of the test (a temporary folder
of its own, deleted at the end: the repository is never changed), and `node --test` on the tests named for the mutant must fail on it.

  CTM_LIBS_EXTENSION=... CTM_CHECKERS_EXTENSION=... CTM_STACK_EXTENSION=... CTM_STACK_NATIVE_PACKAGE=... python3 tests/mutate-equiv-build.py [NAME ...]

Exit status 1 when a mutant survives that is not listed in EQUIVALENT, or is out of date."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXT = '_extensions/math-exercise/'
ADMIT, LUA, EQUIV = EXT + 'equiv-admit.mjs', EXT + 'math-exercise.lua', EXT + 'equiv.lua'
# The tests that must notice a mutant (--test-name-pattern); a render with a cell takes the time of a Maxima start, so a mutant runs only the tests that read it.
LUA_NOTATION, MODEL_READ, CELL_BUILDS = 'the Lua notation', 'the model answer and the lines filled in beforehand', 'a cell builds its host'
NO_NODE, STOPS, TAKES = 'a build without node', 'a model answer that STACK does not take', 'a model answer that STACK takes'
MUTANTS = {
    # the lines that the author wrote, read by the admission (equiv-admit.mjs)
    'admission-not-run': (LUA, "local checked, reply = pcall(pandoc.pipe, node,", "local checked, reply = false, pcall(pandoc.pipe, node,", [MODEL_READ]),
    'problems-ignored': (LUA, "elseif type(verdict.problems) == 'table' and #verdict.problems > 0 then", "elseif false then", [MODEL_READ]),
    'model-answer-not-read': (ADMIT, "check(cell, 'the model answer', cell.answer || [], true);", "", [MODEL_READ]),
    'initial-lines-not-read': (ADMIT, "check(cell, 'the lines filled in beforehand', cell.initial || [], !!(cell.options && cell.options.comments));", "", [MODEL_READ]),
    'model-answer-read-without-comments': (ADMIT, "check(cell, 'the model answer', cell.answer || [], true);", "check(cell, 'the model answer', cell.answer || [], false);", [MODEL_READ, TAKES]),
    'refused-line-passes': (ADMIT, "if (line.status !== 'admitted') problems.push", "if (false) problems.push", [MODEL_READ]),
    'whole-refusal-passes': (ADMIT, "if (result.status === 'invalid' && !result.lines.length) problems.push", "if (false) problems.push", [MODEL_READ]),
    'allowempty-accepted': (EQUIV, 'if attrs.allowempty ~= nil then', 'if false then', [LUA_NOTATION]),
    'minlines-unbounded': (EQUIV, 'minlines = {0, 20}', 'minlines = {0, 2000}', [LUA_NOTATION]),
    'final-any-value': (EQUIV, 'if not options.final then fail(', 'if false then fail(', [LUA_NOTATION]),
    'final-false-is-form': (EQUIV, '["false"] = "none"}', '["false"] = "form"}', [CELL_BUILDS]),
    'final-true-is-none': (EQUIV, '["true"] = "form",', '["true"] = "none",', [CELL_BUILDS]),
    'final-equiv-is-form': (EQUIV, 'equiv = "equiv", none', 'equiv = "form", none', [CELL_BUILDS]),
    'final-option-dropped': (EQUIV, 'options.final = FINAL[attrs.final]', 'options.final = nil', [CELL_BUILDS]),
    # without node the build stops (a model answer that was not read is not a checked one)
    'node-missing-is-not-said': (LUA, "could not be checked at build time. An equivalence reasoning cell ' ..", "was not read. An equivalence reasoning cell ' ..", [NO_NODE]),
    'node-missing-does-not-say-what-to-install': (LUA, "(install node from https://nodejs.org, or set MATH_EXERCISE_NODE to it)", "(install node)", [NO_NODE]),
    'node-missing-is-not-reached': (LUA, "if type(verdict) ~= 'table' then\n        -- node reads", "if false then\n        -- node reads", [NO_NODE]),
    # the model answers, checked in the Maxima runtime at the end of the document
    'check-of-the-model-answers-not-registered': (LUA, "  { Pandoc = equivFinish },\n", "", [STOPS]),
    'cells-not-queued': (LUA, "equivPending.cells[#equivPending.cells + 1] = {name = spec.name, label = opts['label'] or eid, options = spec.options, answer = spec.answer}", "", [STOPS]),
    'runtime-root-not-taken': (LUA, "equivPackage, equivRuntime = register(", "equivPackage = register(", [STOPS, TAKES]),
    'problems-of-the-model-answers-ignored': (LUA, "if type(verdict.problems) == 'table' and #verdict.problems > 0 then\n    local lines = {}\n    for _, problem in ipairs(verdict.problems) do lines[#lines + 1] = 'equiv ' ..", "if false then\n    local lines = {}\n    for _, problem in ipairs(verdict.problems) do lines[#lines + 1] = 'equiv ' ..", [STOPS]),
    'fault-of-the-check-ignored': (LUA, "if verdict.error then fail(", "if false then fail(", [STOPS]),
    'name-of-the-cell-lost': (LUA, "name = cell.label .. ':' .. cell.name,", "name = cell.name,", [STOPS]),
    'options-of-the-cell-lost': (LUA, "cells[#cells + 1] = {name = cell.label .. ':' .. cell.name, options = cell.options, answer = cell.answer}", "cells[#cells + 1] = {name = cell.label .. ':' .. cell.name, options = {}, answer = cell.answer}", [TAKES]),
    'model-answer-lost': (LUA, "cells[#cells + 1] = {name = cell.label .. ':' .. cell.name, options = cell.options, answer = cell.answer}", "cells[#cells + 1] = {name = cell.label .. ':' .. cell.name, options = cell.options, answer = {}}", [STOPS]),
    'only-the-first-cell-is-checked': (LUA, "for _, cell in ipairs(pending.cells) do\n    cells[#cells + 1]", "for _, cell in ipairs({pending.cells[1]}) do\n    cells[#cells + 1]", [STOPS]),
}
# Mutants that cannot change a verdict, with the reason.
EQUIVALENT = {
    'whole-refusal-passes': 'a refusal of the whole response without a line is the limit of 32768 characters, and equiv.lua stops a cell at 8000 characters first',
    'fault-of-the-check-ignored': 'the runtime of ctm-stack answers a fault with a non-zero status, which stops the build one line earlier (pandoc.pipe raises); the line is for a status 0 with an error, which '
                                  'equiv-build-check.mjs does not write',
}


def main(names):
    results = {}
    with tempfile.TemporaryDirectory(prefix='mutate-equiv-build-') as folder:
        copy = Path(folder) / 'repo'
        for part in ('_extensions/math-exercise', 'tests/helpers', 'tests/equiv.test.mjs', 'package.json'):
            source = ROOT / part
            target = copy / part
            target.parent.mkdir(parents=True, exist_ok=True)
            if source.is_dir():
                shutil.copytree(source, target, ignore=shutil.ignore_patterns('__pycache__'))
            else:
                shutil.copy2(source, target)
        originals = {}
        for name in names or MUTANTS:
            file, old, new, patterns = MUTANTS[name]
            if file not in originals:
                originals[file] = (copy / file).read_text(encoding='utf-8')
            text = originals[file]
            if text.count(old) != 1:
                print(f'{name}: the text to change occurs {text.count(old)} times; the mutant is out of date', flush=True)
                results[name] = 'stale'
                continue
            (copy / file).write_text(text.replace(old, new), encoding='utf-8')
            command = ['node', '--test'] + [arg for pattern in patterns for arg in ('--test-name-pattern', pattern)] + ['tests/equiv.test.mjs']
            try:
                run = subprocess.run(command, cwd=copy, capture_output=True, text=True, timeout=3000, env=os.environ)
                results[name] = 'killed' if run.returncode != 0 else 'SURVIVED'
            finally:
                (copy / file).write_text(text, encoding='utf-8')
            print(f'{name}: {results[name]}', flush=True)
    killed = [n for n, r in results.items() if r == 'killed']
    equivalent = [n for n, r in results.items() if r == 'SURVIVED' and n in EQUIVALENT]
    bad = [n for n, r in results.items() if r != 'killed' and n not in EQUIVALENT]
    print(f'{len(results)} mutants: {len(killed)} killed, {len(equivalent)} equivalent, {len(bad)} survivors or stale: {bad}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
