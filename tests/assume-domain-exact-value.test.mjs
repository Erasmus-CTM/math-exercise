// The options `assume`, `same-domain` and `exact-value`: the page passes them to the checker, and only when they are set.
//
// * Lua writes them as data attributes (and the build warns when a mode ignores them);
// * the page sends them in the check request, so that the request of every other exercise is as it was;
// * the real ctm-checkers (the installed wheel, in native Python) grades the request of the page as the option says.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {loadPage} from './helpers/ai-context.mjs';
import {install, renderEnv} from './helpers/ctm-libs.mjs';
import {ANY_CHECK, pythonEnv} from './helpers/ctm-checkers.mjs';

function recordingRuntime() {
  const requests = [];
  let pending = null;
  return {
    requests,
    loadPackage: async () => {},
    globals: {set: async (name, value) => { if (name === '_ctm_request') pending = value; }},
    runPythonAsync: async code => {
      if (!code.includes(ANY_CHECK)) return undefined;
      requests.push(JSON.parse(pending));
      return JSON.stringify({status: 'correct', score: 1});
    },
  };
}

// What the page sends for one answer typed into a cell with these data attributes.
async function pageRequest(attributes, answer, key, vars = 'x', mode = 'equivalent') {
  const attrs = Object.entries({mode, vars, ...attributes}).map(([name, value]) => ` data-${name}="${value}"`).join('');
  const html = `<div id="cell" class="math-exercise-cell" data-label="cell" data-context-mode="none"${attrs}>
    <div class="math-exercise-question"></div><button class="math-check-btn">Check</button>
    <button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>`;
  const p = loadPage(html, {lang: 'en'});
  const py = recordingRuntime();
  p.window.mainPyodide = py;
  try {
    const cell = p.document.querySelector('#cell');
    const rendered = p.api.renderTaskText('Answer: _[' + key + ']', 'cell', vars, 'col', mode);
    p.api.setQuestionContent(cell.querySelector('.math-exercise-question'), rendered);
    cell.dataset.fields = JSON.stringify(rendered.fieldIds);
    p.api.setupCell(cell);
    cell.querySelector('.math-input').value = answer;
    cell.querySelector('.math-check-btn').click();
    for (let i = 0; i < 400 && !py.requests.length; i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(py.requests.length, 1);
    return py.requests[0];
  } finally {
    p.dom.window.close();
  }
}

// The real checker on that request.
function grade(request) {
  const code = 'import json, sys\nfrom ctm_checkers.math_exercise import check\nprint(json.dumps(check(json.loads(sys.argv[1]))))';
  const result = spawnSync(process.env.QUARTO_PYTHON || 'python3', ['-c', code, JSON.stringify(request)], {env: pythonEnv, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).status;
}

test('an exercise without the options sends the request it always sent', async () => {
  const request = await pageRequest({}, 'x+1', 'x+1');
  assert.deepEqual(Object.keys(request).sort(), ['correct', 'decplaces', 'form', 'form_credit', 'mode', 'partial_credit', 'reject', 'sigfigs', 'student', 'tolerance', 'vars']);
});

test('the options are sent when they are set, and only then', async () => {
  const request = await pageRequest({'assume': 'x positive', 'same-domain': 'true', 'exact-value': 'true'}, 'x', 'sqrt(x^2)');
  assert.equal(request.assume, 'x positive');
  assert.equal(request.same_domain, true);
  assert.equal(request.exact_value, true);
  const off = await pageRequest({'same-domain': 'false', 'exact-value': 'false', 'assume': ''}, 'x', 'x');
  assert.ok(!('assume' in off) && !('same_domain' in off) && !('exact_value' in off), JSON.stringify(off));
});

test('the checker grades the request of the page as each option says', async () => {
  const cases = [
    // [data attributes, key, answer, grade without the option, grade with it]
    [{'assume': 'real'}, 'sqrt(x^2)', 'Abs(x)', 'wrong', 'correct'],
    [{'assume': 'positive'}, 'sqrt(x^2)', 'x', 'wrong', 'correct'],
    [{'same-domain': 'true'}, 'x+1', '(x^2-1)/(x-1)', 'correct', 'wrong'],
    [{'exact-value': 'true'}, '1/3', '0.33333333333', 'correct', 'wrong'],
    [{'exact-value': 'true'}, '1/2', '0.5', 'correct', 'correct'],
  ];
  for (const [attributes, key, answer, without, withOption] of cases) {
    assert.equal(grade(await pageRequest({}, answer, key)), without, `${key} / ${answer} without ${JSON.stringify(attributes)}`);
    assert.equal(grade(await pageRequest(attributes, answer, key)), withOption, `${key} / ${answer} with ${JSON.stringify(attributes)}`);
  }
});

// ---- Quarto -----------------------------------------------------------------------------------------------------------------------

const quarto = process.env.QUARTO_BIN || 'quarto';
const fence = '```';
const exercise = (label, options, text) => fence + '{.math-exercise}\n#| label: ' + label + '\n' + options.map(line => '#| ' + line + '\n').join('') + text + '\n' + fence + '\n\n';
const source = '---\ntitle: Options\nformat: html\nfilters: [math-exercise]\nmath-exercise: {feedback: false}\n---\n\n'
  + exercise('plain', ['vars: x'], 'Simplify $\\sqrt{x^2}$: _[sqrt(x^2)].')
  + exercise('real', ['vars: x', 'assume: x real'], 'Simplify $\\sqrt{x^2}$: _[sqrt(x^2)].')
  + exercise('domain', ['vars: x', 'same-domain: true', 'exact-value: true'], 'Simplify: _[x+1].')
  + exercise('ignored', ['mode: numeric', 'assume: real', 'exact-value: true'], 'Compute: _[3].');

test('a rendered page carries the options, and warns where a mode ignores them', {skip: spawnSync(quarto, ['--version']).status !== 0 && 'Quarto is not available'}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctm-assume-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), {recursive: true});
    install(dir);
    writeFileSync(join(dir, 'lesson.qmd'), source);
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const dom = new JSDOM(readFileSync(join(dir, 'lesson.html'), 'utf8'));
    try {
      const cell = label => dom.window.document.querySelector(`.math-exercise-cell[data-label="${label}"]`);
      for (const name of ['assume', 'same-domain', 'exact-value']) assert.ok(!cell('plain').hasAttribute('data-' + name), name + ' is not on a plain exercise');
      assert.equal(cell('real').getAttribute('data-assume'), 'x real');
      assert.ok(!cell('real').hasAttribute('data-same-domain'));
      assert.equal(cell('domain').getAttribute('data-same-domain'), 'true');
      assert.equal(cell('domain').getAttribute('data-exact-value'), 'true');
    } finally {
      dom.window.close();
    }
    const warnings = (result.stdout + result.stderr).split('\n').filter(line => line.includes('has no effect in numeric mode'));
    assert.equal(warnings.length, 2, warnings.join('\n'));
    assert.ok(warnings.some(line => line.includes('`assume`')) && warnings.some(line => line.includes('`exact-value`')));
    assert.ok(!(result.stdout + result.stderr).includes('is not an option of math-exercise'));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
