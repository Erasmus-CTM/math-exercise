// The kinds in `vars` (`vars: x real, n integer`) and the options `check-domain` and `decimals`: the page passes them to the checker, and only when they are set.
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

function recordingRuntime(reply = {status: 'correct', score: 1}) {
  const requests = [];
  let pending = null;
  return {
    requests,
    loadPackage: async () => {},
    globals: {set: async (name, value) => { if (name === '_ctm_request') pending = value; }},
    runPythonAsync: async code => {
      if (!code.includes(ANY_CHECK)) return undefined;
      requests.push(JSON.parse(pending));
      return JSON.stringify(reply);
    },
  };
}

// What the page sends for one answer typed into a cell with these data attributes.
async function pageRequest(attributes, answer, key, vars = 'x', mode = 'equivalent', reply, lang = 'en', feedback) {
  const attrs = Object.entries({mode, vars, ...attributes}).map(([name, value]) => ` data-${name}="${value}"`).join('');
  const html = `<div id="cell" class="math-exercise-cell" data-label="cell" data-context-mode="none"${attrs}>
    <div class="math-exercise-question"></div><button class="math-check-btn">Check</button>
    <button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>`;
  const p = loadPage(html, {lang});
  const py = recordingRuntime(reply);
  p.window.mathWorker = py;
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
    if (feedback) {
      for (let i = 0; i < 400 && !cell.querySelector('.math-feedback-area').textContent.trim(); i++) await new Promise(resolve => setTimeout(resolve, 5));
      feedback.text = cell.querySelector('.math-feedback-area').textContent.replace(/\s+/g, ' ').trim();
    }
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
  return JSON.parse(result.stdout);
}

test('an exercise without the options sends the request it always sent', async () => {
  const request = await pageRequest({}, 'x+1', 'x+1');
  assert.deepEqual(Object.keys(request).sort(), ['correct', 'decplaces', 'form', 'form_credit', 'mode', 'partial_credit', 'reject', 'sigfigs', 'student', 'tolerance', 'vars']);
});

test('the options are sent when they are set, and only then', async () => {
  const request = await pageRequest({'var-kinds': 'x positive', 'check-domain': 'true', 'decimals': 'exact'}, 'x', 'sqrt(x^2)');
  assert.equal(request.var_kinds, 'x positive');
  assert.equal(request.vars, 'x');
  assert.equal(request.check_domain, true);
  assert.equal(request.decimals, 'exact');
  const off = await pageRequest({'check-domain': 'false', 'decimals': 'close', 'var-kinds': ''}, 'x', 'x');
  assert.ok(!('var_kinds' in off) && !('check_domain' in off) && !('decimals' in off), JSON.stringify(off));
});

test('the checker grades the request of the page as each option says', async () => {
  const cases = [
    // [data attributes, key, answer, grade without the option, grade with it]
    [{'var-kinds': 'x real'}, 'sqrt(x^2)', 'Abs(x)', 'wrong', 'correct'],
    [{'var-kinds': 'x positive'}, 'sqrt(x^2)', 'x', 'wrong', 'correct'],
    [{'check-domain': 'true'}, 'x+1', '(x^2-1)/(x-1)', 'correct', 'wrong'],
    [{'check-domain': 'true'}, 'x+20', '(x^2-400)/(x-20)', 'correct', 'wrong'],
    [{'decimals': 'exact'}, '1/3', '0.33333333333', 'correct', 'wrong'],
    [{'decimals': 'exact'}, '1/2', '0.5', 'correct', 'correct'],
  ];
  for (const [attributes, key, answer, without, withOption] of cases) {
    assert.equal(grade(await pageRequest({}, answer, key)).status, without, `${key} / ${answer} without ${JSON.stringify(attributes)}`);
    assert.equal(grade(await pageRequest(attributes, answer, key)).status, withOption, `${key} / ${answer} with ${JSON.stringify(attributes)}`);
  }
});

test('the page tells the student the point, in their language', async () => {
  const gap = {status: 'wrong', score: 0, domain: {point: [['x', '1'], ['y', '1/2']], answer_defined: false}};
  const extra = {status: 'wrong', score: 0, domain: {point: [['x', '1']], answer_defined: true}};
  const texts = [];
  for (const [lang, reply] of [['en', gap], ['en', extra], ['nb', gap], ['de', extra]]) {
    const feedback = {};
    await pageRequest({'check-domain': 'true'}, 'x', 'x', 'x', 'equivalent', reply, lang, feedback);
    texts.push(feedback.text);
  }
  assert.match(texts[0], /Your answer is not defined at x = 1, y = 1\/2, but the correct answer is\./);
  assert.match(texts[1], /Your answer is defined at x = 1, but the correct answer is not\./);
  assert.match(texts[2], /Svaret ditt er ikke definert for x = 1, y = 1\/2, men det riktige svaret er det\./);
  const approx = {status: 'wrong', score: 0, domain: {point: [['x', '\u2248 1.414'], ['y', '\u03c0/2']], answer_defined: false}};
  const feedback = {};
  await pageRequest({'check-domain': 'true', vars: 'x, y'}, 'x', 'x', 'x, y', 'equivalent', approx, 'en', feedback);
  assert.match(feedback.text, /not defined at x \u2248 1\.414, y = \u03c0\/2, but the correct answer is\./);
  for (const [lang, expected] of [['en', /x \u2248 1\.414, y = 3\.14/], ['nb', /x \u2248 1,414, y = 3,14/], ['de', /x \u2248 1,414, y = 3,14/]]) {
    const decimals = {status: 'wrong', score: 0, domain: {point: [['x', '\u2248 1.414'], ['y', '3.14']], answer_defined: false}};
    const shown = {};
    await pageRequest({'check-domain': 'true', vars: 'x, y'}, 'x', 'x', 'x, y', 'equivalent', decimals, lang, shown);
    assert.match(shown.text, expected, lang);
  }
  assert.match(texts[3], /Deine Antwort ist bei x = 1 definiert, die richtige Antwort aber nicht\./);
});

test('a refusal because of the domain names the point', async () => {
  const request = await pageRequest({'check-domain': 'true'}, '(x^2-1)/(x-1)', 'x+1');
  const result = grade(request);
  assert.deepEqual(result.domain, {point: [['x', '1']], answer_defined: false});
});

// ---- a generated practice problem -------------------------------------------------------------------------------------------------

test('a generated problem keeps only the kinds of its own variables', async () => {
  await import('../_extensions/math-exercise/math-similar.js');
  const {keptKinds, storedOptions} = globalThis.MathSimilar;
  assert.equal(keptKinds('x real, n integer', 'x n'), 'x real, n integer');
  assert.equal(keptKinds('x real, n integer', 'n, t'), 'n integer');
  assert.equal(keptKinds('x real, n integer', 't'), '');
  assert.equal(keptKinds('', 'x'), '');
  assert.equal(keptKinds(undefined, 'x'), '');
  assert.equal(keptKinds('x real', ['x']), 'x real');
  assert.equal(keptKinds('xy real', 'x'), '');
  const authored = {mode: 'equivalent', varKinds: 'x real, n integer', checkDomain: true, decimals: 'exact', reject: ''};
  // the stored problem: the kinds of the variables it has, and no key for the kinds when none is left
  assert.deepEqual(storedOptions(authored, {vars: 'n t'}), {varKinds: 'n integer', checkDomain: true, decimals: 'exact', reject: ''});
  const renamed = storedOptions(authored, {vars: 't'});
  assert.ok(!('varKinds' in renamed), JSON.stringify(renamed));
  assert.equal(renamed.checkDomain, true);
  // an exercise without the options stores none of them
  assert.deepEqual(storedOptions({reject: '', checkDomain: false, decimals: 'close'}, {vars: 'x'}), {reject: ''});
});

// ---- Quarto -----------------------------------------------------------------------------------------------------------------------

const quarto = process.env.QUARTO_BIN || 'quarto';
const fence = '```';
const exercise = (label, options, text) => fence + '{.math-exercise}\n#| label: ' + label + '\n' + options.map(line => '#| ' + line + '\n').join('') + text + '\n' + fence + '\n\n';
const page = body => '---\ntitle: Options\nformat: html\nfilters: [math-exercise]\nmath-exercise: {feedback: false}\n---\n\n' + body;
const source = page(exercise('plain', ['vars: x'], 'Simplify $\\sqrt{x^2}$: _[sqrt(x^2)].')
  + exercise('real', ['vars: x real, n integer, y'], 'Simplify $\\sqrt{x^2}$ for real $x$: _[sqrt(x^2)].')
  + exercise('domain', ['vars: x', 'check-domain: true', 'decimals: exact'], 'Simplify: _[x+1].')
  + exercise('ignored', ['mode: numeric', 'vars: x real', 'check-domain: true', 'decimals: exact'], 'Compute: _[3].')
  + exercise('yes', ['vars: x', 'check-domain: yes'], 'Simplify: _[x+1].'));
const available = spawnSync(quarto, ['--version']).status === 0;

function render(body, edit = dir => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ctm-kinds-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), {recursive: true});
    install(dir);
    edit(dir);
    writeFileSync(join(dir, 'lesson.qmd'), body);
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    const html = result.status === 0 ? readFileSync(join(dir, 'lesson.html'), 'utf8') : '';
    return {result, output: result.stdout + result.stderr, html};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

test('a rendered page carries the options, and warns where a mode ignores them or a switch is not understood', {skip: !available && 'Quarto is not available'}, () => {
  const {result, output, html} = render(source);
  assert.equal(result.status, 0, output);
  const dom = new JSDOM(html);
  try {
    const cell = label => dom.window.document.querySelector(`.math-exercise-cell[data-label="${label}"]`);
    for (const name of ['var-kinds', 'check-domain', 'decimals']) assert.ok(!cell('plain').hasAttribute('data-' + name), name + ' is not on a plain exercise');
    assert.equal(cell('plain').getAttribute('data-vars'), 'x');
    // the kinds are taken out of vars: every other part of the page reads the variables as it always did
    assert.equal(cell('real').getAttribute('data-vars'), 'x, n, y');
    assert.equal(cell('real').getAttribute('data-var-kinds'), 'x real, n integer');
    assert.ok(!cell('real').hasAttribute('data-check-domain'));
    assert.equal(cell('domain').getAttribute('data-check-domain'), 'true');
    assert.equal(cell('domain').getAttribute('data-decimals'), 'exact');
  } finally {
    dom.window.close();
  }
  const warnings = output.split('\n').filter(line => line.includes('has no effect in numeric mode'));
  assert.equal(warnings.length, 3, warnings.join('\n'));
  assert.ok(output.includes('`check-domain: yes` is not understood'), output);
  assert.ok(!output.includes('is not an option of math-exercise'));
});

for (const [vars, message] of [
  ['x reals', 'is not a kind of number. Did you mean `real`?'],
  ['x postive', 'Did you mean `positive`?'],
  ['real x', 'must stand after a variable'],
  ['x real positive', 'has two kinds'],
]) {
  test(`a wrong kind in vars stops the build with a plain message: ${vars}`, {skip: !available && 'Quarto is not available'}, () => {
    const {result, output} = render(page(exercise('bad', ['vars: ' + vars], 'Simplify: _[x].')));
    assert.notEqual(result.status, 0, output);
    assert.ok(output.includes(message), output);
  });
}

test('names that look like kinds stay variables, and only a word after a variable is a misspelt kind', {skip: !available && 'Quarto is not available'}, () => {
  const {result, output, html} = render(page(
    exercise('a', ['vars: x, x_real'], 'Simplify: _[x].') + exercise('b', ['vars: r, rel'], 'Simplify: _[r].')
    + exercise('c', ['vars: inter'], 'Simplify: _[inter].') + exercise('d', ['vars: Real'], 'Simplify: _[Real].')
    + exercise('e', ['vars: theta, realx, rea'], 'Simplify: _[theta].')));
  assert.equal(result.status, 0, output);
  const dom = new JSDOM(html);
  try {
    const vars = label => dom.window.document.querySelector(`[data-label="${label}"]`).getAttribute('data-vars');
    assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map(vars), ['x, x_real', 'r, rel', 'inter', 'Real', 'theta, realx, rea']);
    assert.equal(dom.window.document.querySelectorAll('[data-var-kinds]').length, 0);
  } finally {
    dom.window.close();
  }
  const capital = render(page(exercise('bad', ['vars: x Real'], 'Simplify: _[x].')));
  assert.notEqual(capital.result.status, 0);
  assert.ok(capital.output.includes('is not a kind of number. Did you mean `real`?'), capital.output);
});

test('decimals: another value stops the build', {skip: !available && 'Quarto is not available'}, () => {
  const {result, output} = render(page(exercise('bad', ['vars: x', 'decimals: exakt'], 'Simplify: _[x].')));
  assert.notEqual(result.status, 0, output);
  assert.ok(output.includes('Write `decimals: close` (the default) or `decimals: exact`'), output);
});

test('a ctm-checkers older than API 1.2 stops a page that uses the options, and not one that does not', {skip: !available && 'Quarto is not available'}, () => {
  const old = dir => {
    const file = join(dir, '_extensions/ctm-checkers/checkers.json');
    writeFileSync(file, JSON.stringify({...JSON.parse(readFileSync(file, 'utf8')), api: '1.1'}));
  };
  const plain = render(page(exercise('plain', ['vars: x'], 'Simplify: _[x].')), old);
  assert.equal(plain.result.status, 0, plain.output);
  const kinds = render(page(exercise('kinds', ['vars: x real'], 'Simplify: _[x].')), old);
  assert.notEqual(kinds.result.status, 0);
  assert.ok(kinds.output.includes('needs ctm-checkers API 1.2'), kinds.output);
});

test('teachers may reserve differentiation for students', async () => {
  const opts = {'forbid-calls': 'diff, integrate'};
  const answer = 'diff(x^2,x)';
  assert.equal(grade(await pageRequest({}, answer, '2*x')).status, 'correct');
  const reply = grade(await pageRequest(opts, answer, '2*x'));
  assert.equal(reply.reason, 'forbidden-call');
  const shown = {};
  await pageRequest(opts, answer, '2*x', 'x', 'equivalent', reply, 'en', shown);
  assert.match(shown.text, /Carry out diff yourself/);
});

test('both spellings of Euler’s number work in answer fields without an obsolete hint', async () => {
  for (const answer of ['e^x', 'E^x', 'exp(x)']) {
    const key = 'exp(x)';
    const reply = grade(await pageRequest({}, answer, key));
    assert.equal(reply.status, 'correct');
    const shown = {};
    await pageRequest({}, answer, key, 'x', 'equivalent', reply, 'en', shown);
    assert.doesNotMatch(shown.text, /Euler/);
  }
});

test('a wrong answer shows the checker hint below the verdict', async () => {
  for (const [answer, key, expected] of [['xsin(x)', 'x*sin(x)', /xsin is read/]]) {
    const reply = grade(await pageRequest({}, answer, key));
    assert.equal(reply.status, 'wrong');
    const shown = {};
    await pageRequest({}, answer, key, 'x', 'equivalent', reply, 'en', shown);
    assert.match(shown.text, expected);
  }
});

test('comma and YAML lists give the same restriction', {skip: !available}, () => {
  const cases = [['diff, integrate'], ['[diff, "integrate"]'], ['', '  - diff', '  - integrate']];
  const {result, output, html} = render(page(cases.map(([first, ...rest], i) =>
    exercise('calls-' + i, ['vars: x', 'forbid-calls: ' + first, ...rest], 'Differentiate: _[2*x].')).join('')));
  assert.equal(result.status, 0, output);
  const dom = new JSDOM(html);
  assert.deepEqual([...dom.window.document.querySelectorAll('.math-exercise-cell')].map(c => c.dataset.forbidCalls),
    cases.map(() => 'diff, integrate'));
  dom.window.close();
});
