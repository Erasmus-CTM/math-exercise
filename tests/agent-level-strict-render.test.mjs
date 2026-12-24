// `approval: agent` is chosen on purpose, so "N of N published variants were approved by an agent only" is a note, not a warning:
// a strict build (`ctm-assessment: strict: true`) renders at `agent` and still stops at `optional`, where unapproved variants are a
// warning for the teacher.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {install, renderEnv} from './helpers/ctm-libs.mjs';

const quarto = process.env.QUARTO || process.env.QUARTO_BIN || 'quarto';
const python = process.env.QUARTO_PYTHON || 'python3';
const available = spawnSync(quarto, ['--version']).status === 0 && !!process.env.CTM_VARIANTS_NATIVE;
const extension = fileURLToPath(new URL('../_extensions/math-exercise', import.meta.url));
const fence = '```';
const page = fence + '{math-exercise}\n#| label: q\n#| variants: 2\n#| variables: |\n#|   a = pick([2, 4])\n#| field-labels: Answer\n#| note: a={#a#}\n'
  + 'Find _[{@a/2@}].\n' + fence + '\n';

function course(approval) {
  const dir = mkdtempSync(join(tmpdir(), 'math-agent-strict-'));
  cpSync(extension, join(dir, '_extensions/math-exercise'), {recursive: true});
  install(dir);
  writeFileSync(join(dir, '_quarto.yml'), 'project:\n  type: default\nformat: html\nfilters: [math-exercise, _extensions/ctm-libs/ctm-libs-end.lua]\n'
    + 'execute:\n  enabled: false\nctm-assessment:\n  strict: true\n  variants:\n    approval: ' + approval + '\nai-feedback:\n  enabled: false\nmath-exercise:\n  feedback: false\n');
  writeFileSync(join(dir, 'lesson.qmd'), page);
  return dir;
}

const env = {...renderEnv, CTM_VARIANTS: undefined};
delete env.CTM_VARIANTS;
const wrapper = (dir, ...args) => spawnSync(python, [join(dir, '_extensions/math-exercise/question-variants.py'), '--project', dir, '--file', 'lesson.qmd', '--label', 'q', ...args],
  {cwd: dir, env, encoding: 'utf8', timeout: 120000});
const render = (dir, ...args) => spawnSync(quarto, ['render', 'lesson.qmd', ...args], {cwd: dir, env, encoding: 'utf8', timeout: 180000});

// An agent approves both generated variants through the agent commands.
function approveAsAgent(dir) {
  let result = wrapper(dir, 'generate25more');
  assert.equal(result.status, 0, result.stderr);
  result = wrapper(dir, 'agent-export', '--output', join(dir, 'proposals.json'));
  assert.equal(result.status, 0, result.stderr);
  const exported = JSON.parse(readFileSync(join(dir, 'proposals.json'), 'utf8'));
  assert.equal(exported.proposals.length, 2);
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({version: 1, baseHash: exported.baseHash,
    decisions: exported.proposals.map(item => ({id: item.id, hash: item.hash, status: 'approved', reason: 'Fits the template, no exceptional case.'}))}));
  result = wrapper(dir, 'agent-decide', '--agent', 'Test agent via unit tests', '--decisions', join(dir, 'decisions.json'));
  assert.equal(result.status, 0, result.stderr);
}

test('a strict render at approval: agent passes, and the agent-only approvals are a note', {skip: !available && 'Quarto and the native authoring installation required'}, () => {
  const dir = course('agent');
  try {
    approveAsAgent(dir);
    const result = render(dir);
    const log = result.stdout + result.stderr;
    assert.equal(result.status, 0, log);
    assert.ok(existsSync(join(dir, 'lesson.html')));
    assert.match(log, /q: 2 of 2 published variants were approved by an agent only/);
    assert.doesNotMatch(log, /\(W\)[^\n]*approved by an agent only/);
    assert.doesNotMatch(log, /strict: true stops the render/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('a strict render at approval: optional still stops on unapproved variants', {skip: !available && 'Quarto and the native authoring installation required'}, () => {
  const dir = course('optional');
  try {
    let result = wrapper(dir, 'generate25more');
    assert.equal(result.status, 0, result.stderr);
    result = render(dir);
    const log = result.stdout + result.stderr;
    assert.notEqual(result.status, 0, log);
    assert.match(log, /strict: true stops the render, because the CTM filters gave \d+ warnings?/);
    assert.match(log, /unapproved variants are visible/);
    assert.equal(existsSync(join(dir, 'lesson.html')), false);
    // A file without scripts is as strict.
    const printed = render(dir, '--to', 'gfm');
    assert.notEqual(printed.status, 0, printed.stdout + printed.stderr);
    assert.match(printed.stdout + printed.stderr, /strict: true stops the render, because the CTM filters gave \d+ warnings?/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
