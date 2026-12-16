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

// compare: the five ways of ctm-checkers' parsons/check.py; cells, row-sets and set-rows read the rows of a matching.
const GROUP = ['Sort.', '', '::: {.parsons #sort columns="Even|Odd"}', '- a: $2$', '- b: $7$', ':::'].join('\n');
const MATCH = ['Match.', '', '::: {.parsons #match columns="Function|Derivative" rows="2" index="|1|2"}', '- f1: $x^2$', '- f2: $\\sin x$', '- d1: $2x$', '- d2: $\\cos x$', ':::'].join('\n');
const MATCH_ANSWER = '#| answer: {Function: [f1, f2], Derivative: [d1, d2]}';
const WAYS = ['cells', 'column-sets', 'row-sets', 'set-columns', 'set-rows'];

test('a compare that is not one of the five ways stops the build and names compare, the value and the valid values', () => {
  const results = render({
    bad: cellSource([MATCH, MATCH_ANSWER, '#| compare: rows'].join('\n')),
    onDiv: cellSource([MATCH.replace('index=', 'compare="by-rows" index='), MATCH_ANSWER].join('\n')),
    spelling: cellSource([GROUP, '#| answer: {Even: [a], Odd: [b]}', '#| compare: Set-Rows'].join('\n')),
  });
  for (const r of results) {
    assert.notEqual(r.status, 0, r.name + ' must be refused:\n' + r.output);
    assert.match(r.output, /compare/, r.name);
    for (const way of WAYS) assert.ok(r.output.includes(way), r.name + ' names ' + way + ':\n' + r.output);
    assert.doesNotMatch(r.output, /explicit verdict expectation/, r.name);
  }
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  assert.match(by.bad.output, /compare must be cells, column-sets, row-sets, set-columns or set-rows, not rows/);
  assert.match(by.onDiv.output, /compare must be cells, column-sets, row-sets, set-columns or set-rows, not by-rows/);
  assert.match(by.spelling.output, /compare must be cells, column-sets, row-sets, set-columns or set-rows, not Set-Rows/);
});

test('cells, row-sets and set-rows without rows stop the build; column-sets and set-columns do not need them', () => {
  const sources = {};
  for (const way of WAYS) sources[way.replace('-', '')] = cellSource([GROUP, '#| answer: {Even: [a], Odd: [b]}', '#| compare: ' + way].join('\n'));
  const results = Object.fromEntries(render(sources).map(r => [r.name, r]));
  for (const way of ['cells', 'row-sets', 'set-rows']) {
    const r = results[way.replace('-', '')];
    assert.notEqual(r.status, 0, way + ' needs rows:\n' + r.output);
    assert.ok(r.output.includes('compare: ' + way + ' needs rows (a matching): add rows="N" to the div, or use column-sets or set-columns'), r.output);
  }
  for (const way of ['column-sets', 'set-columns']) {
    const r = results[way.replace('-', '')];
    assert.equal(r.status, 0, way + ' is valid without rows:\n' + r.output);
    assert.equal(specsOf(r.html)[0][0].compare, way);
  }
});

// An ordering is compared step by step: ctm-checkers never reads compare for it.
const ORDER = ['Order.', '', '::: {.parsons #proof}', '- a: first', '- b: second', ':::'].join('\n');

test('compare on the div of an ordering stops the build with its own message', () => {
  const [bad] = render({ bad: cellSource([ORDER.replace('#proof}', '#proof compare="set-rows"}'), '#| answer: [a, b]'].join('\n')) });
  assert.notEqual(bad.status, 0, bad.output);
  assert.match(bad.output, /compare is for a grouping or a matching \(an input with columns\); an ordering is compared step by step, so leave compare out/);
});

test('a cell-level compare applies to the groupings and matchings of the cell and is ignored for an ordering in the same cell', () => {
  const body = [ORDER.replace('#proof}', '#proof answer="[a, b]"}'),
    MATCH.replace('index=', 'answer="{Function: [f1, f2], Derivative: [d1, d2]}" index='), '#| compare: set-rows'].join('\n\n');
  const [ok] = render({ mixed: cellSource(body) });
  assert.equal(ok.status, 0, ok.output);
  const [ordering, matching] = specsOf(ok.html)[0];
  assert.equal(ordering.compare, '');
  assert.equal(matching.compare, 'set-rows');
});

test('each of the five valid values of compare still builds on a matching', () => {
  const sources = {};
  for (const way of WAYS) sources[way.replace('-', '')] = cellSource([MATCH, MATCH_ANSWER, '#| compare: ' + way].join('\n'));
  sources.onDiv = cellSource([MATCH.replace('index=', 'compare="set-rows" index='), MATCH_ANSWER].join('\n'));
  sources.none = cellSource([MATCH, MATCH_ANSWER].join('\n'));
  for (const r of render(sources)) {
    assert.equal(r.status, 0, r.name + ':\n' + r.output);
    const spec = specsOf(r.html)[0][0];
    const expected = r.name === 'onDiv' ? 'set-rows' : r.name === 'none' ? '' : WAYS.find(w => w.replace('-', '') === r.name);
    assert.equal(spec.compare, expected, r.name);
  }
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

function pageWith(specs = SPECS, mode = 'parsons', extra = '', lang = 'en', feedback = false) {
  const html = `<div id="cell" class="math-exercise-cell" data-label="cell" data-context-mode="none" data-mode="${mode}" data-partial-credit="true"
    data-parsons='${JSON.stringify(specs)}' ${extra}><div class="math-exercise-question">${specs.map(s => `<div class="math-parsons" id="cell-parsons-${s.name}" data-parsons-name="${s.name}"></div>`).join('')}</div>
    <button class="math-check-btn">Check</button>${feedback ? '<button class="math-feedback-btn">Feedback</button>' : ''}<button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>`;
  const page = loadPage(html, { lang });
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

// --- clone: every item may be used any number of times

test('an input that clones: the page sends the option, and the checker accepts the copies', async () => {
  const specs = SPECS.map(s => ({ ...s, answer: '[a, b, a]', clone: true }));
  const { page, cell } = pageWith(specs);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  // In clone mode Space on an available item adds a copy to the answer; Space again drops it.
  for (const key of ['a', 'b', 'a']) {
    const source = cell.querySelector('.ctm-parsons-available .ctm-parsons-item[data-key="' + key + '"]');
    source.focus(); kb.press(source, ' '); kb.press(source, ' ');
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(kb.used(), ['a', 'b', 'a']);
  assert.equal(cell.querySelectorAll('.ctm-parsons-available .ctm-parsons-item').length, 4, 'every item stays available');
  const py = nativeRuntime();
  await check(page, cell, py);
  assert.equal(py.requests.length, 1);
  const request = plain(py.requests[0]);
  assert.equal(request.parsons.clone, true);
  assert.deepEqual(JSON.parse(request.student)[0][0].available, ['a', 'b', 'c', 'x'], 'the widget keeps every key available');
  assert.ok(cell.querySelector('.math-feedback-area .math-fb-ok'), cell.querySelector('.math-feedback-area').innerHTML);
  assert.ok(cell.querySelector('.math-parsons').classList.contains('math-input-ok'));
  // an answer with one copy too many is graded, not an error
  const extra = cell.querySelector('.ctm-parsons-available .ctm-parsons-item[data-key="a"]');
  extra.focus(); kb.press(extra, ' '); kb.press(extra, ' ');
  await new Promise(resolve => setTimeout(resolve, 0));
  await check(page, cell, py);
  assert.equal(py.requests.length, 2);
  assert.ok(cell.querySelector('.math-feedback-area .math-fb-partial'), cell.querySelector('.math-feedback-area').innerHTML);
  page.dom.window.close();
});

test('an input without clone sends clone false', async () => {
  const { page, cell } = pageWith();
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  await kb.place(['a']);
  const py = nativeRuntime();
  await check(page, cell, py);
  assert.equal(plain(py.requests[0]).parsons.clone, false);
  page.dom.window.close();
});

test('the build runs the #| tests: of an input that clones with the widget\'s own state', () => {
  const clone = [
    'Build the word.', '', '::: {.parsons #word clone="true"}', '- b: B', '- a: A', '- n: N', ':::',
    '#| answer: [b, a, n, a, n, a]', '#| partial-credit: true', '#| tests: |',
    '#|   - name: banana', '#|     answers: {word: [b, a, n, a, n, a]}', '#|     expect: correct',
    '#|   - name: one letter missing', '#|     answers: {word: [b, a, n, a, n]}', '#|     expect: partial',
    '#|   - name: nothing', '#|     answers: {word: []}', '#|     expect: wrong'].join('\n');
  const wrongClaim = clone.replace('expect: correct', 'expect: wrong');
  const [ok, bad] = render({ clone: cellSource(clone, ['#| label: clone']), claim: cellSource(wrongClaim, ['#| label: clone']) });
  assert.equal(ok.status, 0, ok.output);
  assert.equal(specsOf(ok.html)[0][0].clone, true);
  assert.notEqual(bad.status, 0, 'the wrong claim must fail the build');
  assert.match(bad.output, /banana/);
});

// --- the sizes are held to the widget's own patterns

test('sizes the widget would refuse stop the build; the ones it takes pass', () => {
  const proof = (attributes, body = '#| answer: [a, b, c]') => cellSource(PROOF.replace('{.parsons #proof}', '{.parsons #proof ' + attributes + '}') + '\n' + body);
  const refused = {
    unit: proof('width="5foo"'), unitless: proof('width="500"'), dots: proof('height="5.5.5px"'), ratioDigits: proof('width="400px" aspect-ratio="12345/2"'),
    ratioText: proof('width="400px" aspect-ratio="4:3"'), ratioSecond: proof('width="400px" aspect-ratio="4/3/2"'), ratioFraction: proof('width="400px" aspect-ratio="1.23456"'),
  };
  const accepted = {
    percent: proof('width="50%"'), em: proof('width="12.5em"'), leadingDot: proof('height=".5rem" width="30vw"'), ratio: proof('width="400px" aspect-ratio="4/3"'),
    ratioSpaces: proof("width='400px' aspect-ratio='16 / 9'"), ratioDecimal: proof('height="300px" aspect-ratio="1.5"'),
  };
  const results = render({ ...refused, ...accepted });
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  for (const name of Object.keys(refused)) assert.notEqual(by[name].status, 0, name + ' must be refused at build time');
  for (const name of Object.keys(accepted)) assert.equal(by[name].status, 0, name + ' must build:\n' + by[name].output);
  assert.match(by.unit.output, /5foo/);
  assert.match(by.ratioDigits.output, /12345\/2/);
});

// --- only a text with a parsons div is refused with variables

test('an exercise with variables that only mentions .parsons builds; one with a parsons div does not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'math-parsons-vars-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), { recursive: true });
    install(dir);
    writeFileSync(join(dir, '_quarto.yml'), 'project:\n  type: default\nformat: html\nfilters: [math-exercise]\nexecute:\n  enabled: false\nctm-assessment:\n  variants:\n    approval: required\nai-feedback:\n  enabled: false\nmath-exercise:\n  feedback: false\n');
    const build = (name, question) => {
      writeFileSync(join(dir, name + '.qmd'), fence + '{math-exercise}\n#| label: ' + name + '\n#| vars: x\n#| variables: |\n#|   a = pick([2, 4])\n#| field-labels: Answer\n#| tests:\n#|   - name: resolved answer\n#|     answers: [a/2]\n#|     expect: correct\n' + question + '\n' + fence + '\n');
      const result = spawnSync(process.env.QUARTO || 'quarto', ['render', name + '.qmd'], { cwd: dir, env: { ...renderEnv, CTM_VARIANTS: 'optional' }, encoding: 'utf8', timeout: 120000 });
      return { status: result.status, output: result.stdout + result.stderr };
    };
    const mention = build('mention', 'Find $x + {@a@}$: _[{@a/2@}]. (An item list is written ::: {.parsons} in other exercises.)');
    assert.doesNotMatch(mention.output, /does not combine with variables/);
    // Where the native authoring distribution of CTM Assessment is installed (CI), the exercise builds; without it the build stops later,
    // when it resolves the variants, which is not what this test is about.
    if (!/native authoring distribution/.test(mention.output)) assert.equal(mention.status, 0, mention.output);
    const real = build('real', 'Find $x$: _[{@a/2@}].\n\n::: {.parsons #p}\n- a: one\n- b: two\n:::\n#| answer: [a, b]');
    assert.notEqual(real.status, 0);
    assert.match(real.output, /does not combine with variables or a pool/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- the notice of a page without the widget is in the page's language

test('the notice of a page without the widget is translated', () => {
  const { page, cell } = pageWith(SPECS, 'parsons', '', 'nb');
  delete page.window.ParsonsInput;
  page.window.Sortable = undefined;
  page.api.setupCell(cell);
  assert.match(cell.querySelector('.math-parsons-missing').textContent, /Dra-og-slipp-feltet kunne ikke lastes\. Oppdater CTM Assessment\./);
  page.dom.window.close();
});

test('the text a screen reader gets for an item is its text before KaTeX typesets it, without the delimiters', async () => {
  const { createRequire } = await import('node:module');
  const katexAutoRender = createRequire(import.meta.url)('katex/dist/contrib/auto-render.js');
  const render = katexAutoRender.default || katexAutoRender;
  const specs = [{ name: 'proof', answer: '[a, b]', compare: '', depends: '', clone: false, transpose: false, items: [
    { key: 'a', text: 'Assume $x^2$ is even.' }, { key: 'b', text: 'So \\(y\\) and \\[z\\]' }] }];
  const { page, cell } = pageWith(specs);
  const win = page.window;
  global.Node = win.Node; global.document = win.document;
  try {
    // KaTeX's own auto-render, in this page, as the page runs it
    page.api.useMathRenderer((el, options) => render(el, options));
    page.api.setupCell(cell);
    const a = cell.querySelector('.ctm-parsons-item[data-key="a"]'), b = cell.querySelector('.ctm-parsons-item[data-key="b"]');
    assert.ok(a.querySelector('.katex'), 'the formula is typeset');
    assert.equal(a.getAttribute('data-text'), 'Assume x^2 is even.');
    assert.equal(b.getAttribute('data-text'), 'So y and z');
    // the announcement of a move uses it, not the glyphs ("x2x^2x2")
    a.focus(); a.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    const said = cell.querySelector('.ctm-parsons-live').textContent;
    assert.match(said, /Assume x\^2 is even\./);
    assert.doesNotMatch(said, /x2x/);
  } finally { delete global.Node; delete global.document; page.dom.window.close(); }
});

// --- AI feedback: the arrangement of each input is part of the request (docs/parsons.md)

// Presses Feedback (API mode, the HTTP request recorded by the page helper) and returns the request's JSON, or null when none was sent.
async function askFeedback(page, cell) {
  page.window.AIFeedback.saveConfig({ mode: 'api', storage: 'local', baseUrl: 'https://example.invalid/v1', model: 'test', apiKey: 'test-only' });
  const count = page.requests.length, button = cell.querySelector('.math-feedback-btn');
  button.click();
  for (let i = 0; i < 200 && (button.disabled || page.requests.length === count); i++) await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 20));
  if (page.requests.length === count) return null;
  const content = page.requests.at(-1).body.messages[1].content;
  return JSON.parse(Array.isArray(content) ? content[0].text : content);
}
// The text of each <field label="..."> of the response, by label.
function fieldsOf(request) {
  const unescape = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return Object.fromEntries([...request.responses[0].value.matchAll(/<field label="([^"]*)">([\s\S]*?)<\/field>/g)].map(m => [unescape(m[1]), unescape(m[2])]));
}
const press = (page, el, key) => el.dispatchEvent(new page.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
// Space on an available item adds a copy to the answer (clone), Space again drops it.
async function cloneTo(page, cell, keys) {
  for (const key of keys) {
    const source = cell.querySelector('.ctm-parsons-available .ctm-parsons-item[data-key="' + key + '"]');
    source.focus(); press(page, source, ' '); press(page, source, ' ');
  }
  await tick();
}

test('feedback on an ordering input sends the placed steps in order and the steps not used, as text', async () => {
  const { page, cell } = pageWith(SPECS, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  await kb.place(['b', 'a']);
  const request = await askFeedback(page, cell);
  assert.ok(request, 'a request is sent: ' + cell.querySelector('.math-feedback-area').textContent);
  const value = fieldsOf(request).proof;
  assert.ok(value, request.responses[0].value);
  assert.equal(value, ['Placed, in order:', '1. Then \\(b\\)', '2. Assume \\(n\\) is even.', 'Not used: So **c**; <img src=x onerror="window.pwned=1"> x'].join('\n'));
  assert.doesNotMatch(request.responses[0].value, /\[\["|"used"/, 'the internal state is not sent');
  assert.equal(page.window.pwned, undefined);
  page.dom.window.close();
});

test('feedback on a grouping input sends each column under its header', async () => {
  const specs = [{ name: 'sort', answer: '{Even: [a, c], Odd: [b, d]}', compare: '', depends: '', clone: false, transpose: false, columns: 2, headers: ['Even', 'Odd'],
    items: [{ key: 'a', text: '$2$' }, { key: 'b', text: '$7$' }, { key: 'c', text: '$10$' }, { key: 'd', text: '$3$' }] }];
  const { page, cell } = pageWith(specs, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  // The keyboard drops an item in the column next to the pool (Odd); 2 and 10 are moved one column to the left.
  await kb.place(['b', 'a', 'c']);
  for (const key of ['a', 'c']) { const li = kb.item(key); li.focus(); press(page, li, ' '); press(page, li, 'ArrowLeft'); press(page, li, ' '); }
  await tick();
  const request = await askFeedback(page, cell);
  assert.ok(request, cell.querySelector('.math-feedback-area').textContent);
  const lines = fieldsOf(request).sort.split('\n');
  assert.equal(lines.length, 3, lines.join('|'));
  assert.match(lines[0], /^Even: .*\\\(2\\\)/);
  assert.match(lines[0], /\\\(10\\\)/);
  assert.match(lines[1], /^Odd: \\\(7\\\)$/);
  assert.equal(lines[2], 'Not used: \\(3\\)');
  page.dom.window.close();
});

test('feedback on a matching input sends the rows, the names of the rows and the empty cells', async () => {
  const specs = [{ name: 'match', answer: '{Function: [f1, f2], Derivative: [d1, d2]}', compare: '', depends: '', clone: false, transpose: false, columns: 2, rows: 2,
    headers: ['Function', 'Derivative'], index: ['', 'first', 'second'],
    items: [{ key: 'f1', text: '$x^2$' }, { key: 'f2', text: '$\\sin x$' }, { key: 'd1', text: '$2x$' }, { key: 'd2', text: '$\\cos x$' }] }];
  const { page, cell } = pageWith(specs, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  await kb.place(['f1']);
  const request = await askFeedback(page, cell);
  assert.ok(request, cell.querySelector('.math-feedback-area').textContent);
  const lines = fieldsOf(request).match.split('\n');
  assert.equal(lines.length, 3, lines.join('|'));
  assert.match(lines[0], /^Row 1 \(first\) - /);
  assert.match(lines[1], /^Row 2 \(second\) - /);
  assert.ok(lines[0].includes('Function: ') && lines[0].includes('Derivative: '), lines[0]);
  assert.ok(lines.slice(0, 2).join('\n').includes('\\(x^2\\)'), lines.join('|'));
  assert.ok(lines.slice(0, 2).join('\n').includes('(empty)'), 'cells without an item are said to be empty');
  assert.equal(lines[2], 'Not used: \\(\\sin x\\); \\(2x\\); \\(\\cos x\\)');
  page.dom.window.close();
});

test('feedback on a cloning input sends the copies in order and no list of unused items', async () => {
  const specs = SPECS.map(s => ({ ...s, answer: '[a, b, a]', clone: true }));
  const { page, cell } = pageWith(specs, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  await cloneTo(page, cell, ['a', 'b', 'a']);
  const request = await askFeedback(page, cell);
  assert.ok(request, cell.querySelector('.math-feedback-area').textContent);
  assert.equal(fieldsOf(request).proof, ['Placed, in order:', '1. Assume \\(n\\) is even.', '2. Then \\(b\\)', '3. Assume \\(n\\) is even.'].join('\n'));
  page.dom.window.close();
});

test('feedback with nothing placed asks for an answer first and sends no request', async () => {
  const { page, cell } = pageWith(SPECS, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  const request = await askFeedback(page, cell);
  assert.equal(request, null);
  assert.match(cell.querySelector('.ai-feedback-output').textContent + cell.querySelector('.math-feedback-area').textContent, /enter an answer first/i);
  // Placing an item and putting it back is empty again.
  const kb = keyboard(page, cell);
  await kb.place(['a']);
  const first = cell.querySelector('.ctm-parsons-used .ctm-parsons-item'); first.focus(); press(page, first, 'Delete'); await tick();
  assert.deepEqual(kb.used(), []);
  assert.equal(await askFeedback(page, cell), null);
  page.dom.window.close();
});

test('feedback uses the evidence of Check while the arrangement is unchanged, and none after it changed', async () => {
  const { page, cell } = pageWith(SPECS, 'parsons', '', 'en', true);
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  const py = nativeRuntime();
  await kb.place(['b', 'a']);
  assert.equal((await askFeedback(page, cell)).evidence.length, 0, 'no Check yet: no evidence');
  await check(page, cell, py);
  assert.ok(cell.querySelector('.math-feedback-area .math-fb-partial, .math-feedback-area .math-fb-wrong'), cell.querySelector('.math-feedback-area').innerHTML);
  page.window.mainPyodide = py;
  let request = await askFeedback(page, cell);
  assert.equal(request.evidence.length, 1);
  assert.match(request.evidence[0].text, /"status"/);
  assert.equal(py.requests.length, 1, 'Feedback does not grade again');
  assert.match(fieldsOf(request).proof, /1\. Then \\\(b\\\)\n2\. Assume/);
  // Moving one more step changes the arrangement: the old assessment is not sent with it.
  await kb.place(['c']);
  request = await askFeedback(page, cell);
  assert.equal(request.evidence.length, 0);
  assert.match(fieldsOf(request).proof, /3\. So \*\*c\*\*/);
  page.dom.window.close();
});

test('the question text of the feedback request carries the instruction and every item, distractors included', async () => {
  const { page, cell } = pageWith(SPECS, 'parsons', '', 'en', true);
  const question = cell.querySelector('.math-exercise-question');
  question.insertAdjacentHTML('afterbegin', '<p>Put the steps in order.</p>');
  // The Lua filter keeps the authored question, with the static list of the items, as the question's source.
  question.dataset.mathExerciseSource = '<p>Put the steps in order.</p><div class="math-parsons"><ul class="math-parsons-static"><li>Assume \\(n\\) is even.</li><li>Then \\(b\\)</li><li>Distractor \\(x\\)</li></ul></div>';
  page.api.setupCell(cell);
  const kb = keyboard(page, cell);
  await kb.place(['a']);
  const request = await askFeedback(page, cell);
  assert.match(request.task, /Put the steps in order\./);
  for (const text of ['Assume \\(n\\) is even.', 'Then \\(b\\)', 'Distractor \\(x\\)']) assert.ok(request.task.includes(text), request.task);
  page.dom.window.close();
});
