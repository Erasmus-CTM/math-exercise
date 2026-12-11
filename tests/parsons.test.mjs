// Drag-and-drop answers (docs/parsons.md): the Lua filter's output and errors at real Quarto build time, the page
// (ctm-libs' widget driven from the keyboard, the request sent to ctm-checkers) and the grading in native Python.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { install, renderEnv } from './helpers/ctm-libs.mjs';
import { pythonEnv } from './helpers/ctm-checkers.mjs';
import { loadPage } from './helpers/ai-context.mjs';

const fence = String.fromCharCode(96).repeat(3);
const plain = value => JSON.parse(JSON.stringify(value));   // objects of the page's realm

function cellSource(body, options = ['#| label: proof']) {
  return [fence + '{math-exercise}', ...options, body, fence].join('\n');
}
const PROOF = [
  'Put the steps in order.', '',
  '::: {.parsons #proof}',
  '- a: Assume $n$ is even.',
  '- b: Then $n = 2k$ for some integer $k$.',
  '- c: So $n^2 = 2(2k^2)$ is even.',
  '- x: Then $n = 2k+1.$',
  ':::',
].join('\n');

// The data-parsons attribute of each exercise cell, parsed.
function specsOf(html) {
  const unescape = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return [...html.matchAll(/data-parsons="([^"]*)"/g)].map(m => JSON.parse(unescape(m[1])));
}

function render(sources) {
  const dir = mkdtempSync(join(tmpdir(), 'math-parsons-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), { recursive: true });
    install(dir);
    return Object.entries(sources).map(([name, text]) => {
      writeFileSync(join(dir, name + '.qmd'), '---\nformat: html\nfilters: [math-exercise]\n---\n\n' + text + '\n');
      const result = spawnSync(process.env.QUARTO || 'quarto', ['render', name + '.qmd'], { cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 120000 });
      let html = '';
      try { html = readFileSync(join(dir, name + '.html'), 'utf8'); } catch (e) { /* a refused source writes none */ }
      return { name, status: result.status, output: result.stdout + result.stderr, html };
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the filter builds the input, keeps a static list and runs the declarative tests', () => {
  const [ok] = render({ ok: cellSource(PROOF + '\n#| answer: [a, b, c]\n#| partial-credit: true\n#| tests: |\n#|   - name: right\n#|     answers: {proof: [a, b, c]}\n#|     expect: correct\n#|   - name: distractor\n#|     answers: {proof: [a, x, c]}\n#|     expect: partial', ['#| label: proof', '#| partial-credit: true']) });
  assert.equal(ok.status, 0, ok.output);
  const html = ok.html.replace(/&quot;/g, '"');
  assert.match(html, /data-mode="parsons"/);
  assert.match(html, /<div class="math-parsons" id="math-exercise-1-parsons-proof" data-parsons-name="proof"><ul class="math-parsons-static"><li>Assume \\\(n\\\) is even\.<\/li>/);
  const specs = specsOf(ok.html)[0];
  assert.deepEqual(specs[0].items.map(i => i.key), ['a', 'b', 'c', 'x']);
  assert.equal(specs[0].answer, '[a, b, c]');
  assert.match(html, /ctm-parsons-input/);
  assert.doesNotMatch(html, /actual|"expect"/);
});

test('a failing declarative test of a parsons input stops the build by name', () => {
  const [bad] = render({ bad: cellSource(PROOF + '\n#| answer: [a, b, c]\n#| tests: |\n#|   - name: the wrong order is accepted\n#|     answers: {proof: [b, a, c]}\n#|     expect: correct') });
  assert.notEqual(bad.status, 0);
  assert.match(bad.output, /the wrong order is accepted/);
});

test('mistakes in the source are refused at build time with a message', () => {
  const results = render({
    nested: cellSource(PROOF.replace('- c: So', '  - c: So') + '\n#| answer: [a, b, c]'),
    noanswer: cellSource(PROOF),
    unknown: cellSource(PROOF.replace('{.parsons #proof}', '{.parsons #proof colour="red"}') + '\n#| answer: [a, b, c]'),
    duplicate: cellSource(PROOF.replace('- x:', '- a:') + '\n#| answer: [a, b, c]'),
    badkey: cellSource(PROOF.replace('- x:', '- "x y":') + '\n#| answer: [a, b, c]'),
    withfield: cellSource(PROOF + '\nAnd _[2].\n#| answer: [a, b, c]'),
  });
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  for (const name of Object.keys(by)) assert.notEqual(by[name].status, 0, name + ' must be refused:\n' + by[name].output);
  assert.match(by.nested.output, /answer/i);
  assert.match(by.noanswer.output, /answer/i);
  assert.match(by.unknown.output, /colour/);
  assert.match(by.duplicate.output, /\ba\b.*(twice|duplicate|unique|more than once)|(twice|duplicate|unique|more than once).*\ba\b/is);
});

test('grouping and matching write the answer as a mapping', () => {
  const [ok] = render({ group: [
    cellSource(['Sort.', '', '::: {.parsons #sort columns="Even|Odd"}', '- a: $2$', '- b: $7$', '- c: $10$', '- d: $3$', ':::',
      '#| answer: {Even: [a, c], Odd: [b, d]}', '#| tests: |', '#|   - name: sorted', '#|     answers: {sort: {Even: [a, c], Odd: [b, d]}}', '#|     expect: correct',
      '#|   - name: swapped', '#|     answers: {sort: {Even: [b, c], Odd: [a, d]}}', '#|     expect: wrong'].join('\n'), ['#| label: sorting']),
    cellSource(['Match.', '', '::: {.parsons #match columns="Function|Derivative" rows="2" index="|1|2"}', '- f1: $x^2$', '- f2: $\\sin x$', '- d1: $2x$', '- d2: $\\cos x$', ':::',
      '#| answer: {Function: [f1, f2], Derivative: [d1, d2]}', '#| tests: |', '#|   - name: matched', '#|     answers: {match: {Function: [f1, f2], Derivative: [d1, d2]}}', '#|     expect: correct'].join('\n'), ['#| label: matching']),
  ].join('\n\n') });
  assert.equal(ok.status, 0, ok.output);
  const specs = specsOf(ok.html);
  assert.deepEqual(specs[0][0].headers, ['Even', 'Odd']);
  assert.equal(specs[1][0].rows, 2);
});

// --- the page

const SPECS = [{ name: 'proof', answer: '[a, b, c]', compare: '', depends: '', clone: false, transpose: false, items: [
  { key: 'a', text: 'Assume $n$ is even.' }, { key: 'b', text: 'Then $b$' }, { key: 'c', text: 'So **c**' },
  { key: 'x', text: '<img src=x onerror="window.pwned=1"> x' }] }];

function pageWith(specs = SPECS, mode = 'parsons', extra = '') {
  const html = `<div id="cell" class="math-exercise-cell" data-label="cell" data-context-mode="none" data-mode="${mode}" data-partial-credit="true"
    data-parsons='${JSON.stringify(specs)}' ${extra}><div class="math-exercise-question">${specs.map(s => `<div class="math-parsons" id="cell-parsons-${s.name}" data-parsons-name="${s.name}"></div>`).join('')}</div>
    <button class="math-check-btn">Check</button><button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>`;
  const page = loadPage(html, { lang: 'en' });
  const cell = page.document.querySelector('#cell');
  cell.dataset.fields = '[]';
  return { page, cell };
}
function keyboard(page, cell) {
  const win = page.window;
  const press = (el, key) => el.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const item = key => cell.querySelector('.ctm-parsons-item[data-key="' + key + '"]');
  return {
    press, item,
    // The widget reports a change in a microtask: wait for it, as a learner's click comes later.
    async place(keys) {
      for (const k of keys) { const li = item(k); li.focus(); press(li, ' '); press(li, 'ArrowLeft'); press(li, ' '); }
      await new Promise(resolve => setTimeout(resolve, 0));
    },
    used: () => [...cell.querySelectorAll('.ctm-parsons-used .ctm-parsons-item')].map(n => n.dataset.key),
  };
}
// A runtime that records each request and grades it with native Python and ctm-checkers (as Pyodide does in the page).
function nativeRuntime() {
  const requests = [];
  let pending = null;
  return {
    requests,
    loadPackage: async () => {},
    globals: { set: async (name, value) => { if (name === '_ctm_request') pending = value; } },
    runPythonAsync: async code => {
      if (!code.includes('"parsons.check"')) return undefined;
      requests.push(JSON.parse(pending));
      const run = spawnSync('python3', ['-c', 'import json,sys\nfrom ctm_checkers.parsons.check import check\nprint(json.dumps(check(json.loads(sys.stdin.read()))))'],
        { input: pending, env: pythonEnv, encoding: 'utf8', timeout: 60000 });
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim();
    },
  };
}
// Waits until the check has finished: a result in the feedback area, or an empty area after an empty check.
async function settled(cell, started) {
  for (let i = 0; i < 1200; i++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    if (started() && !cell.querySelector('.math-fb-checking')) return;
  }
  await new Promise(resolve => setTimeout(resolve, 50));
}
async function check(page, cell, py) {
  page.window.mainPyodide = py;
  const before = py.requests.length;
  cell.querySelector('.math-check-btn').click();
  await settled(cell, () => py.requests.length > before);
}

test('the page mounts the widget, escapes the item text and grades with ctm-checkers', async () => {
  const { page, cell } = pageWith();
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  assert.equal(cell.querySelectorAll('.ctm-parsons-item').length, 4);
  assert.equal(page.window.pwned, undefined);
  assert.equal(cell.querySelector('.ctm-parsons-item img'), null, 'item text is escaped, not parsed as HTML');
  assert.match(cell.querySelector('.ctm-parsons-item[data-key="x"]').textContent, /<img src=x/);
  const py = nativeRuntime();
  // An empty answer is not sent to the checker.
  await check(page, cell, py);
  assert.equal(py.requests.length, 0);
  // The right order is correct; the request holds the strict reading, the keys and the model answer.
  await kb.place(['a', 'b', 'c']);
  assert.deepEqual(kb.used(), ['a', 'b', 'c']);
  await check(page, cell, py);
  assert.equal(py.requests.length, 1);
  const request = plain(py.requests[0]);
  assert.equal(request.mode, 'parsons');
  assert.deepEqual(request.parsons.keys, ['a', 'b', 'c', 'x']);
  assert.equal(request.answer, '[a, b, c]');
  assert.equal(request.partial, true);
  const sent = JSON.parse(request.student);
  assert.deepEqual(sent[0][0].used, [[['a', 'b', 'c']]]);
  assert.ok(cell.querySelector('.math-feedback-area .math-fb-ok'), cell.querySelector('.math-feedback-area').innerHTML);
  assert.ok(cell.querySelector('.math-parsons').classList.contains('math-input-ok'));
  page.dom.window.close();
});

test('a wrong order is graded partly and the feedback names the steps to change', async () => {
  const { page, cell } = pageWith();
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  const py = nativeRuntime();
  await kb.place(['b', 'a', 'c']);
  await check(page, cell, py);
  assert.equal(py.requests.length, 1);
  const feedback = cell.querySelector('.math-feedback-area');
  assert.ok(feedback.querySelector('.math-fb-partial'), feedback.innerHTML);
  assert.match(feedback.textContent, /Steps to change: 1/);
  assert.ok(cell.querySelector('.math-parsons').classList.contains('math-input-partial'));
  page.dom.window.close();
});

test('a custom checker receives the input by name with its keys and the JSON', async () => {
  const checker = 'def check(response, symbols):\n    return response["inputs"]["proof"]["order"] == ["a", "b"]\n';
  const { page, cell } = pageWith(SPECS.map(s => ({ ...s, answer: '' })), 'custom', `data-checker='${JSON.stringify(checker)}'`);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  const requests = [];
  let pending = null;
  page.window.mainPyodide = {
    loadPackage: async () => {},
    globals: { set: async (name, value) => { if (name === '_ctm_request') pending = value; } },
    runPythonAsync: async code => {
      if (!code.includes('.call("math_exercise.check')) return undefined;
      requests.push(JSON.parse(pending));
      return JSON.stringify({ status: 'correct', score: 1, show_score: true, feedback: '', assessment: {} });
    },
  };
  await kb.place(['a', 'b']);
  cell.querySelector('.math-check-btn').click();
  await settled(cell, () => requests.length > 0);
  assert.equal(requests.length, 1);
  const input = requests[0].response.inputs.proof;
  assert.equal(input.type, 'parsons');
  assert.deepEqual(plain(input.keys), ['a', 'b', 'c', 'x']);
  assert.deepEqual(JSON.parse(input.json)[0][0].used, [[['a', 'b']]]);
  page.dom.window.close();
});

test('the checker module grades the page request in native Python, strictly', () => {
  const run = request => JSON.parse(spawnSync('python3', ['-c', 'import json,sys\nfrom ctm_checkers.parsons.check import check\ntry:\n    print(json.dumps(check(json.loads(sys.stdin.read()))))\nexcept ValueError as e:\n    print(json.dumps({"refused": str(e)}))'],
    { input: JSON.stringify(request), env: pythonEnv, encoding: 'utf8', timeout: 60000 }).stdout);
  const state = used => JSON.stringify([[{ used: [[used]], available: [] }, 0]]);
  const base = { mode: 'parsons', parsons: { keys: ['a', 'b', 'c', 'x'], columns: null, rows: null, headers: null }, answer: '[a, b, c]', depends: '', partial: false, compare: '' };
  assert.equal(run({ ...base, student: state(['a', 'b', 'c']) }).status, 'correct');
  assert.notEqual(run({ ...base, student: state(['a', 'c', 'b']) }).status, 'correct');
  for (const student of [state(['zz']), state(['a', 'a']), 'not json', '[[{"used":[[["a"]]],"available":[],"used":[[["b"]]]},0]]', state(['a"; quit();"']), state([1])]) {
    assert.ok(run({ ...base, student }).refused !== undefined, 'refused: ' + student);
  }
});

test('a page whose ctm-libs has no widget keeps the list of steps and says so; the rest of the cell is set up', async () => {
  const { page, cell } = pageWith();
  delete page.window.ParsonsInput;
  page.window.Sortable = undefined;
  page.api.setupCell(cell);            // does not throw
  assert.equal(cell.querySelectorAll('.ctm-parsons-item').length, 0);
  assert.match(cell.querySelector('.math-parsons-missing').textContent, /drag-and-drop input could not load/);
  assert.equal(cell.querySelector('.math-parsons-missing').getAttribute('role'), 'alert');
  const py = nativeRuntime();
  page.window.mainPyodide = py;
  cell.querySelector('.math-check-btn').click();
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(py.requests.length, 0);
  page.dom.window.close();
});
