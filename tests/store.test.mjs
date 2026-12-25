import {matrixInputSource} from './helpers/ctm-libs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {ctmLibs} from './helpers/ctm-libs.mjs';

const source = name => readFileSync(new URL('../_extensions/math-exercise/' + name, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const ui = {sourceChanged: 'Source changed', variantChanged: 'Variant changed', variantWithdrawn: 'Variant withdrawn',
  copyAnswer: 'Copy answer', copyAnswerLabel: id => 'Copy the answer in exercise ' + id,
  showSaved: 'Show saved answers', outdated: 'Outdated', statusCorrect: 'Correct', statusPartial: 'Partial',
  statusWrong: 'Wrong', statusInvalid: 'Invalid', confirmNewVariant: 'Replace the answers?',
  lastChecked: (date, status, percent) => 'Last checked ' + date + ': ' + status + ' (' + percent + '%)'};
const math = new Proxy({legend: [], feedbackFieldSingle: 'Answer', feedbackFieldNumbered: n => 'Field ' + n,
  vecComponent: n => 'v' + n, matrixCell: (name, row, col) => name + row + ',' + col,
  matCell: (row, col) => 'm' + row + ',' + col, resPartial: n => 'Partial ' + n, resScore: n => 'Score ' + n,
  resSummary: (correct, total) => correct + ' of ' + total + ' correct', resNotChecked: 'Not checked', errNotCheckable: 'Please tell your teacher.'},
{get: (object, key) => key in object ? object[key] : String(key)});

function page({meta = {state: 'empty'}, question = '<input class="math-input" id="e-f1" data-answer="42">',
  labels = [], variants = [], pool = null, mode = 'equivalent', partial = false, graphical = false, rootId = 'e',
  automatic = false, rendererError = null, missing = [], status = true, generated = false, equiv = null, lang = 'en'} = {}) {
  question = question.replaceAll('id="e-', 'id="' + rootId + '-');
  const html = '<div class="math-exercise-cell" id="' + rootId + '" data-label="task" data-ctm-id="task" data-ctm-source="0123456789abcdef"'
    + ' data-mode="' + mode + '" data-fields="[]" data-field-labels="' + esc(JSON.stringify(labels)) + '"'
    + ' data-storage-variants="' + esc(JSON.stringify(variants)) + '" data-partial-credit="' + partial + '"'
    + (generated ? ' data-similar-generated="true"' : '')
    + (equiv ? ' data-equiv="' + esc(JSON.stringify(equiv)) + '"' : '')
    + (pool ? ' data-pool="' + esc(JSON.stringify(pool)) + '"' : '')
    + (graphical ? ' data-response="jsxgraph:board"' : '') + '>'
    + '<div class="math-exercise-question">' + question + '</div>'
    + (pool ? '<button class="math-pool-reload"></button>' : '')
    + '<button class="math-check-btn"></button><button class="math-legend-btn"></button>'
    + '<div class="math-legend-panel"></div>'
    + (status ? '<div class="math-exercise-status" role="status" aria-live="polite" aria-atomic="true"></div>' : '') + '<div class="math-feedback-area"></div></div>';
  const dom = new JSDOM(html, {url: 'https://example.invalid/tasks', runScripts: 'outside-only'});
  const w = dom.window;
  w.__mathExerciseConfig = {lang};
  let domReady;
  w.document.addEventListener = (name, callback) => {
    if (name === 'DOMContentLoaded') domReady = callback;
  }; // Start initial UI explicitly; never start CDN preloading.
  w.CTMAssets = {url(name) { if (name === 'pyodide') return 'https://example.invalid/pyodide/'; throw rendererError || new Error('Unexpected renderer request'); }};
  w.__mathExerciseTestMode = true;
  w.CTMLocales = {table: component => component === 'ui' ? ui : missing.length ? new Proxy(math, {get: (object, key) => missing.includes(key) ? undefined : object[key]}) : math};
  w.confirm = () => false;
  w.Math.random = () => 0;
  w.TextEncoder = TextEncoder;
  let registration, changes = 0, runtimeCalls = 0, verdict = {status: 'correct', score: 1};
  const events = [], copies = [], initialUI = [];
  w.CTMCopy = {text: (text, options) => {copies.push({text, options});}};
  // Only the shared-store boundary is mocked: revision matching is tested in
  // ctm-libs; this suite verifies the adapter writes solely when asked to.
  w.CTMStore = {seed: () => 'adapter-fixture', page: '/tasks', register(options) {
    registration = options;
    return {restoreChoice() { return meta.variant ? {variant: meta.variant} : meta.record || null; }, restore() {
      if (meta.state === 'restored') options.write(meta.record.inputs, meta);
      return meta;
    }, changed() { changes++; }, result(value) { events.push(plain(value)); }, clear() { options.clear(); }};
  }};
  const py = {loadPackage: async () => {}};
  w.eval(readFileSync(new URL('runtime/pyodide-runtime.js', 'file://' + ctmLibs + '/'), 'utf8'));
  w.CTMWorker = {start: async () => {runtimeCalls++; return Object.assign(py, {terminate() {}});}};
  Object.assign(w.MathExerciseRuntime, {trackInitialUI: promise => {initialUI.push(promise); return promise;}, ensurePyodide: async () => {runtimeCalls++; return py;},
    ensureGuard: async () => {}, ensureCheckers: async () => {}, stopCount: () => 0,
    whenSlow: () => () => {}, callCheckers: async (py, name, request) => JSON.stringify(typeof verdict === 'function' ? verdict(request) : verdict)});
  w.eval(readFileSync(new URL('ui/variants.js', 'file://' + ctmLibs + '/'), 'utf8'));
  w.eval(matrixInputSource);
  w.eval(source('math-store.js'));
  w.eval(source('math-exercise.js'));
  const cell = w.document.getElementById(rootId);
  if (generated) cell._generatedStore = {changed() { changes++; }, result(value) { events.push(plain(value)); }};
  if (equiv) {
    // Use a simple editor and finished check in place of the STACK worker
    // and widget; the exercise's real announcement and edit handlers run.
    w.CTMCheckersStack = {admission: {admitEquiv() {}}};
    w.CTMEquivRuntime = {open() { return {running: true, grade: async () => ({status: 'graded', passed: true, input: {valid: true}})}; }};
    w.EquivInput = {create(options) { return {mount(host) {
      const input = w.document.createElement('input');
      input.className = 'ctm-equiv-input';
      host.appendChild(input);
      input.addEventListener('input', options.onChange);
      return {element: input, seq: 0, read: () => ({text: input.value}), setValidation() {}};
    }}; }};
  }
  if (!automatic) w.__mathExerciseTestApi.setupCell(cell);
  return {dom, w, cell, initialUI, get registration() {return registration;}, get changes() {return changes;},
    start() { domReady(); return initialUI[0]; },
    get runtimeCalls() {return runtimeCalls;}, events, copies, verdict(value) {verdict = value;},
    field() {return cell.querySelector('input.math-input');}};
}
async function check(p) {
  const button = p.cell.querySelector('.math-check-btn');
  button.click();
  for (let i = 0; i < 30 && button.disabled; i++) await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(button.disabled, false, p.cell.textContent);
}

test('matching saved fields restore without Python, checks or fresh result events', () => {
  const p = page({labels: ['x'], meta: {state: 'restored', outdated: false,
    record: {inputs: {fields: {x: '3/4'}, matrices: {}}, result: {at: '2026-10-20T10:30:12Z', status: 'partial', score: .5}}}});
  assert.equal(p.field().value, '3/4');
  assert.equal(p.runtimeCalls, 0);
  assert.deepEqual(p.events, []);
  assert.match(p.cell.querySelector('.math-saved-result').textContent, /Partial \(50%\)/);
  assert.equal(p.field().classList.contains('math-input-partial'), false);
  assert.deepEqual(plain(p.registration.read()).fields, {x: '3/4'});
  p.field().value = 'edited';
  p.field().dispatchEvent(new p.w.Event('input', {bubbles: true}));
  assert.match(p.cell.querySelector('.math-saved-result').textContent, /Partial \(50%\).*Outdated/);
  assert.equal(p.runtimeCalls, 0);
  p.dom.window.close();
});

test('a saved date follows the Nynorsk page language', () => {
  const at = '2026-03-04T12:00:00Z';
  const p = page({lang: 'nn', meta: {state: 'restored', record: {
    inputs: {fields: {x: '3'}, matrices: {}}, result: {at, status: 'correct', score: 1},
  }}});
  try {
    assert.ok(p.cell.querySelector('.math-saved-result').textContent.includes(new Date(at).toLocaleDateString(['nn', 'nb'])));
  } finally { p.dom.window.close(); }
});

test('changed and withdrawn answers stay read-only, with empty current fields', () => {
  for (const state of ['changed', 'withdrawn']) {
    const p = page({meta: {state, outdated: true, record: {
      inputs: {fields: {old: '<script>old answer</script>'}}, result: {at: '2026-10-20', status: 'wrong', score: 0}}}});
    assert.equal(p.field().value, '');
    assert.match(p.cell.querySelector('.math-saved-answer pre').textContent, /<script>old answer<\/script>/);
    assert.equal(p.cell.querySelector('.math-saved-answer script'), null);
    assert.equal(p.cell.querySelector('.math-saved-answer input'), null);
    assert.match(p.cell.querySelector('.math-saved-result').textContent, /Outdated/);
    assert.equal(p.runtimeCalls, 0);
    assert.deepEqual(p.events, []);
    p.dom.window.close();
  }
});

test('a saved deployed hash selects its variant before filling the fields', () => {
  const variants = [{n: 1, id: 'a', hash: 'a'.repeat(16)}, {n: 2, id: 'b', hash: 'b'.repeat(16)}];
  const p = page({variants, pool: ['First _[1]', 'Second _[2]'], labels: ['x'],
    meta: {state: 'restored', variant: variants[1], record: {inputs: {fields: {x: '2'}, matrices: {}}}}});
  assert.match(p.cell.querySelector('.math-exercise-question').textContent, /Second/);
  assert.equal(p.field().value, '2');
  assert.deepEqual(plain(p.registration.variant()), variants[1]);
  // A learner must confirm replacing filled fields. Cancelling preserves them.
  p.cell.querySelector('.math-pool-reload').click();
  assert.equal(p.field().value, '2');
  assert.equal(p.runtimeCalls, 0);
  p.dom.window.close();
});

test('duplicate field labels fall back to distinct ids instead of losing responses', () => {
  const p = page({labels: ['x', 'x'], question: '<input class="math-input" id="e-f1"><input class="math-input" id="e-f2">'});
  const fields = p.cell.querySelectorAll('input');
  fields[0].value = 'one'; fields[1].value = 'two';
  assert.deepEqual(plain(p.registration.read()).fields, {f1: 'one', f2: 'two'});
  p.dom.window.close();
});

test('matrix sizes and field values restore together through the real editor', () => {
  const values = {'e-dm-A-1-1': '1', 'e-dm-A-1-2': '2', 'e-dm-A-2-1': '3', 'e-dm-A-2-2': '4'};
  const p = page({mode: 'custom', variants: [{n: 1, id: 'a', hash: 'a'.repeat(16)}],
    pool: ['mat{name=A, rows=auto, cols=auto, initial-rows=1, initial-cols=1, min-rows=0, min-cols=0, max-rows=3, max-cols=3}'],
    meta: {state: 'restored', record: {inputs: {fields: values, matrices: {A: {rows: 2, cols: 2}}}}}});
  const editor = p.cell.querySelector('.math-dynamic-matrix-wrap').matrixInput;
  assert.deepEqual(plain(editor.read()).raw, ['1', '2', '3', '4']);
  assert.equal(editor.read().rows, 2);
  assert.equal(editor.read().cols, 2);
  assert.equal(p.runtimeCalls, 0);
  assert.equal(p.changes, 0, 'programmatic restore must not schedule another save');
  assert.equal(p.registration.exportItem().parts[0].text, '[[1, 2], [3, 4]]');
  p.dom.window.close();
});

test('a new check publishes the actual result; editing requests a shared save', async () => {
  const p = page({labels: ['x']});
  p.field().value = '42';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'correct', score: 1});
  p.verdict({status: 'wrong', score: 0});
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'wrong', score: 0});
  p.field().value = '';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0}, 'empty input is not an attempt');
  p.field().dispatchEvent(new p.w.Event('input', {bubbles: true}));
  assert.ok(p.changes > 0);
  p.dom.window.close();
});

const two = '<input class="math-input" id="e-f1" data-answer="42"><input class="math-input" id="e-f2" data-answer="7">';

test('a blank field is a valid zero: the saved result is the score on the screen', async () => {
  const p = page({labels: ['a', 'b'], question: two, partial: true});
  const [first, second] = p.cell.querySelectorAll('.math-input');
  first.value = '42';
  await check(p);
  assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 50/);
  assert.deepEqual(p.events.at(-1), {status: 'partial', score: 0.5});
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, '1 of 2 correct. Score 50');
  // Both blank is no attempt: nothing is graded as an answer.
  first.value = '';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
  // The other field blank gives the same grade.
  first.value = ''; second.value = '7';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'partial', score: 0.5});
  // A wrong answer beside a blank one is a valid zero, not an error.
  p.verdict({status: 'wrong', score: 0});
  first.value = '1'; second.value = '';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'wrong', score: 0});
  p.dom.window.close();
});

test('without partial credit a blank field makes the exercise wrong, not invalid', async () => {
  const p = page({labels: ['a', 'b'], question: two});
  p.cell.querySelector('.math-input').value = '42';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'wrong', score: 0});
  assert.equal(p.cell.querySelector('.math-fb-score'), null);
  p.dom.window.close();
});

test('an unreadable field earns zero like a blank one; nothing checked at all is invalid', async () => {
  const p = page({labels: ['a', 'b'], question: two, partial: true});
  const [first, second] = p.cell.querySelectorAll('.math-input');
  first.value = '42'; second.value = '7+';
  p.verdict(request => request.student === '7+' ? {status: 'error', message: 'broken'} : {status: 'correct', score: 1});
  await check(p);
  // The score on the screen and the saved score agree, and the unreadable field still says so.
  assert.deepEqual(p.events.at(-1), {status: 'partial', score: 0.5});
  assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 50/);
  assert.equal(p.cell.querySelectorAll('.math-fb-err').length, 1);
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, '1 of 2 correct. Score 50');
  // Blank and unreadable: nothing could be checked.
  first.value = '';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
  assert.equal(p.cell.querySelector('.math-fb-score'), null);

  // Both unreadable.
  first.value = '4+'; second.value = '7+';
  p.verdict({status: 'error', message: 'broken'});
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, 'Not checked');
  // Without partial credit an unreadable field makes the exercise wrong, not invalid.
  const q = page({labels: ['a', 'b'], question: two});
  const [one, two2] = q.cell.querySelectorAll('.math-input');
  one.value = '42'; two2.value = '7+';
  q.verdict(request => request.student === '7+' ? {status: 'error', message: 'broken'} : {status: 'correct', score: 1});
  await check(q);
  assert.deepEqual(q.events.at(-1), {status: 'wrong', score: 0});
  p.dom.window.close(); q.dom.window.close();
});

test('a text the checker refuses is that field\'s own zero; a stop or a failed load still ends the check', async () => {
  const refuse = () => { throw new Error('PythonError: Traceback (most recent call last):\nValueError: SyntaxError: unsupported input'); };
  const p = page({labels: ['a', 'b', 'c'], question: two + '<input class="math-input" id="e-f3" data-answer="42">', partial: true});
  const [a, b, c] = p.cell.querySelectorAll('.math-input');
  a.value = '42'; b.value = '('; c.value = '42';
  p.verdict(request => request.student === '(' ? refuse() : {status: 'correct', score: 1});
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'partial', score: 2 / 3});
  assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 67/);
  assert.equal(p.cell.querySelectorAll('.math-fb-err').length, 1);
  assert.equal(p.cell.querySelectorAll('.math-fb-ok').length, 2);
  // Every field refused: nothing could be checked.
  a.value = 'x='; c.value = '@';
  p.verdict(request => request.student ? refuse() : {status: 'empty', score: 0});
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
  // A runtime that did not load is not the learner's fault: the whole check shows the error and saves nothing new.
  a.value = '42'; b.value = '42'; c.value = '42';
  const before = p.events.length;
  p.verdict(() => { throw new Error('Python did not finish loading'); });
  await check(p);
  assert.equal(p.events.length, before);
  assert.equal(p.cell.querySelectorAll('.math-fb-ok').length, 0);
  assert.equal(p.cell.querySelectorAll('.math-fb-err').length, 1);
  p.dom.window.close();
});

test('a generated practice field refused for learner notation earns zero; other fields are graded', async () => {
  const p = page({labels: ['a', 'b'], question: two.replaceAll('class="math-input"', 'class="math-input" data-vars="x"'),
    partial: true, generated: true});
  const [first, second] = p.cell.querySelectorAll('.math-input');
  first.value = '42';
  function refuse(msg) {
    p.verdict(request => {
      assert.equal(request.generated, true);
      assert.equal(request.learner, true);
      if (request.correct === '7') throw new Error('PythonError: Traceback (most recent call last):\nValueError: ' + msg);
      return {status: 'correct', score: 1};
    });
  }
  for (const [answer, msg] of [
    ['y', 'Unsupported mathematical name'],
    ['(', 'Unsupported learner mathematics'],
    ['x=', 'Unsupported learner syntax'],
    ['1+'.repeat(260) + '1', 'Learner expression is too large'],
    ['1+'.repeat(2049) + '1', 'Invalid generated answer'],
  ]) {
    second.value = answer;
    refuse(msg);
    await check(p);
    assert.deepEqual(p.events.at(-1), {status: 'partial', score: .5}, msg);
    assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 50/);
    assert.equal(p.cell.querySelectorAll('.math-fb-ok').length, 1);
    assert.equal(p.cell.querySelectorAll('.math-fb-err').length, 1);
    assert.equal(p.cell.querySelector('.math-exercise-status').textContent, '1 of 2 correct. Score 50');
  }
  // These are not learner-notation refusals, even if the traceback mentions one.
  second.value = '7';
  for (const msg of ['Unsupported generated mathematics', 'Invalid generated variables', 'Unsupported generated mode', 'Invalid generated answer']) {
    const before = p.events.length;
    refuse(msg);
    await check(p);
    assert.equal(p.events.length, before, msg);
    assert.equal(p.cell.querySelectorAll('.math-fb-ok').length, 0);
    assert.equal(p.cell.querySelector('.math-fb-score'), null);
  }
  p.verdict(request => {
    if (request.correct === '7') throw new Error("PythonError: Traceback (most recent call last):\n    raise ValueError('Unsupported mathematical name')\nRuntimeError: worker stopped");
    return {status: 'correct', score: 1};
  });
  const before = p.events.length;
  await check(p);
  assert.equal(p.events.length, before);
  assert.equal(p.cell.querySelectorAll('.math-fb-ok').length, 0);
  p.dom.window.close();
});

test('skipping an uncheckable key or typing a refused answer does not change the grade', async () => {
  for (const key of ['x', '', '  ']) for (const partial of [true, false]) {
    const p = page({mode: 'numeric', labels: ['a', 'b'], question: two.replace('data-answer="7"', `data-answer="${key}"`), partial});
    const [first, second] = p.cell.querySelectorAll('.math-input');
    const seen = [];
    p.verdict(request => {
      seen.push(request.student);
      if (request.student === '(') throw new Error('ValueError: SyntaxError: unsupported input');
      if (request.correct === 'x') return {status: 'error', message: 'the key could not be evaluated'};
      return {status: 'correct', score: 1};
    });
    await check(p);
    assert.deepEqual(seen, [], 'checking a wholly blank submission stays local');
    first.value = '42';
    for (const answer of ['2', '', '(', '3']) {
      second.value = answer;
      seen.length = 0;
      await check(p);
      assert.deepEqual(p.events.at(-1), {status: 'correct', score: 1});
      assert.match(p.cell.querySelector('.math-fb-err').textContent, /tell your teacher/);
      assert.deepEqual(seen, !key.trim() ? ['42'] : answer === '(' ? ['42', '(', ''] : ['42', answer]);
    }
    p.dom.window.close();
  }
});

test('a field whose key cannot be checked is left out of the grade, not counted as zero; unreadable answers still are', async () => {
  for (const badKey of ['This answer cannot be checked: the number cannot be read to the decimal places asked for.', 'the key could not be evaluated'])
  for (const partial of [true, false]) {
    const verdict = request => request.student === 'key' ? {status: 'error', message: badKey} : {status: 'correct', score: 1};
    const p = page({labels: ['a', 'b'], question: two, partial});
    const [first, second] = p.cell.querySelectorAll('.math-input');
    first.value = '42'; second.value = 'key';
    p.verdict(verdict);
    await check(p);
    // One bad key and one correct answer: correct, not 0.5 (and not wrong without partial credit).
    assert.deepEqual(p.events.at(-1), {status: 'correct', score: 1}, 'partial credit: ' + partial);
    if (partial) assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 100/);
    assert.equal(p.cell.querySelectorAll('.math-fb-err').length, 1);
    assert.match(p.cell.querySelector('.math-fb-err').textContent, /tell your teacher|Please tell/i);
    assert.equal(p.cell.querySelector('.math-exercise-status').textContent, partial ? '1 of 1 correct. Score 100' : '1 of 1 correct.');
    // The bad key beside a wrong answer: wrong, as that one field.
    first.value = '4+';
    p.verdict(request => request.student === 'key' ? {status: 'error', message: badKey} : {status: 'wrong', score: 0});
    await check(p);
    assert.deepEqual(p.events.at(-1), {status: 'wrong', score: 0});
    // The bad key beside a blank or an unreadable answer: nothing could be graded, so nothing is saved.
    first.value = '';
    await check(p);
    assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
    first.value = '4+';
    p.verdict(request => request.student === 'key' ? {status: 'error', message: badKey} : {status: 'error', message: 'broken'});
    await check(p);
    assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
    // Every field's key bad.
    first.value = 'key';
    await check(p);
    assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
    p.dom.window.close();
  }
  // The aggregation itself: the left-out field is in neither the sum nor the total.
  const q = page({labels: ['a']});
  const aggregate = (results, options) => plain(q.w.__mathExerciseTestApi.aggregateResults(results, options));
  const bad = {status: 'invalid', notCheckable: true};
  assert.deepEqual(aggregate([{status: 'correct', score: 1}, bad], {partialCredit: true}),
    {status: 'correct', score: 1, percent: 100, complete: true, correct: 1, count: 1});
  assert.deepEqual(aggregate([{status: 'correct', score: 1}, {status: 'invalid'}], {partialCredit: true}),
    {status: 'partial', score: 0.5, percent: 50, complete: true, correct: 1, count: 2});
  assert.equal(aggregate([bad, bad], {partialCredit: true}).status, 'invalid');
  assert.equal(aggregate([bad, {status: 'empty'}], {partialCredit: true}).status, 'invalid');
  q.dom.window.close();
});

test('one aggregation gives the percentage and the saved grade', () => {
  const p = page({labels: ['a']});
  const aggregate = (results, options) => plain(p.w.__mathExerciseTestApi.aggregateResults(results, options));
  const fields = [{status: 'correct', score: 1}, {status: 'empty', score: 0}, {status: 'partial', score: 0.25}];
  assert.deepEqual(aggregate(fields, {partialCredit: true}),
    {status: 'partial', score: 0.4166666666666667, percent: 42, complete: true, correct: 1, count: 3});
  assert.equal(aggregate(fields, {}).score, 0, 'without partial credit only all-correct counts');
  assert.equal(aggregate([{status: 'correct'}, {status: 'correct'}], {}).status, 'correct');
  assert.equal(aggregate([{status: 'empty'}, {status: 'empty'}], {partialCredit: true}).status, 'invalid');
  assert.deepEqual(aggregate([{status: 'correct', score: 1}, {status: 'invalid'}], {partialCredit: true}),
    {status: 'partial', score: 0.5, percent: 50, complete: true, correct: 1, count: 2});
  assert.equal(aggregate([{status: 'invalid'}, {status: 'empty'}], {partialCredit: true}).status, 'invalid');
  assert.equal(aggregate([{status: 'invalid'}, {status: 'invalid'}], {partialCredit: true}).complete, false);
  assert.equal(aggregate([{status: 'invalid'}], {custom: true}).status, 'invalid');
  assert.equal(aggregate([], {}).status, 'invalid');
  assert.deepEqual([aggregate([{status: 'partial', score: 0.3}], {custom: true}).status, aggregate([{status: 'incorrect'}], {custom: true}).status], ['partial', 'wrong']);
  p.dom.window.close();
});

test('a ctm-libs without the new texts still grades and saves; the announcement falls back', async () => {
  const p = page({labels: ['a', 'b'], question: two, partial: true, missing: ['resSummary', 'resNotChecked']});
  const [first] = p.cell.querySelectorAll('.math-input');
  first.value = '42';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'partial', score: 0.5});
  assert.match(p.cell.querySelector('.math-fb-score').textContent, /Score 50/);
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, '1 / 2. Score 50');
  p.verdict({status: 'error', message: 'broken'});
  p.cell.querySelectorAll('.math-input')[0].value = '4+';
  p.cell.querySelectorAll('.math-input')[1].value = '7+';
  await check(p);
  assert.deepEqual(p.events.at(-1), {status: 'invalid', score: 0});
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, 'The answer could not be checked.');
  p.dom.window.close();
});

test('one field: the spoken result is the line that is shown, without its symbol', async () => {
  const p = page({labels: ['x']});
  p.field().value = '1';
  p.verdict({status: 'not_exact', score: 0});
  await check(p);
  const shown = p.cell.querySelector('.math-feedback-area').firstElementChild.textContent;
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, shown);
  assert.equal(shown, 'resNotExact');
  p.verdict({status: 'wrong', score: 0});
  await check(p);
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, 'resWrong');
  p.verdict({status: 'error', message: 'broken'});
  await check(p);
  assert.doesNotMatch(p.cell.querySelector('.math-exercise-status').textContent, /^[^\p{L}\p{N}]/u);
  assert.notEqual(p.cell.querySelector('.math-exercise-status').textContent, '');
  p.dom.window.close();
});

test('a domain refusal announces the reason after the wrong-answer message', async () => {
  const p = page({labels: ['x']});
  p.field().value = '(x^2-1)/(x-1)';
  p.verdict({status: 'wrong', score: 0, domain: {point: [['x', '1']], answer_defined: false}});
  await check(p);
  assert.equal(p.cell.querySelector('.math-fb-domain').textContent, 'Your answer is not defined at x = 1, but the correct answer is.');
  assert.equal(p.cell.querySelector('.math-exercise-status').textContent, 'resWrong Your answer is not defined at x = 1, but the correct answer is.');
  assert.deepEqual(p.events, [{status: 'wrong', score: 0}]);
  p.dom.window.close();
});

test('a practice problem cell without the region gets one', async () => {
  const p = page({labels: ['x'], status: false});
  const region = p.cell.querySelector('.math-exercise-status');
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.nextElementSibling, p.cell.querySelector('.math-feedback-area'));
  p.field().value = '42';
  await check(p);
  assert.equal(region.textContent, 'resCorrect');
  p.dom.window.close();
});

test('a slow equivalence check offers Stop without a notebook and cannot grade a later edit', async t => {
  const p = page({mode: 'equiv', question: '<div class="math-equiv"></div>',
    equiv: {inputs: [{name: 'proof', initial: [''], answer: ['x=1'], options: {}}]}});
  t.after(() => p.dom.window.close());
  const input = p.cell.querySelector('.ctm-equiv-input'), button = p.cell.querySelector('.math-check-btn');
  const client = p.w.CTMEquivRuntime.open();
  let offerStop, rejectGrade;
  const schedule = p.w.setTimeout.bind(p.w);
  p.w.setTimeout = (callback, delay, ...args) => {
    if (delay !== 20000) return schedule(callback, delay, ...args);
    offerStop = callback;
  };
  p.w.CTMEquivRuntime.open = () => ({
    running: true,
    grade: () => new Promise((_, reject) => { rejectGrade = reject; }),
    stop: reason => rejectGrade(new Error(reason))
  });
  input.value = 'x=2';
  button.click();
  assert.equal(typeof offerStop, 'function');
  offerStop();
  input.value = 'x=1';
  input.dispatchEvent(new p.w.Event('input', {bubbles: true}));
  p.cell.querySelector('.math-stop-btn').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.events, []);
  assert.equal(button.disabled, false);
  assert.equal(input.value, 'x=1');
  assert.equal(p.cell.querySelector('.math-feedback-area').textContent, '');
  p.w.CTMEquivRuntime.open = () => client;
  await check(p);
  assert.deepEqual(p.events, [{status: 'correct', score: 1}]);
});

test('editing or checking again cancels a delayed equivalence announcement', async () => {
  const p = page({mode: 'equiv', question: '<div class="math-equiv"></div>',
    equiv: {inputs: [{name: 'proof', initial: [''], answer: ['x=1'], options: {}}]}});
  const region = p.cell.querySelector('.math-exercise-status');
  const input = p.cell.querySelector('.ctm-equiv-input');
  const pending = new Map();
  let id = 1000;
  const schedule = p.w.setTimeout.bind(p.w), cancel = p.w.clearTimeout.bind(p.w);
  // Hold just the delayed announcement until the test releases it; no timing
  // assumption about how quickly the host can dispatch an edit.
  p.w.setTimeout = (callback, delay, ...args) => {
    if (delay !== 30) return schedule(callback, delay, ...args);
    pending.set(++id, () => callback(...args)); return id;
  };
  p.w.clearTimeout = timer => { if (!pending.delete(timer)) cancel(timer); };
  const edit = value => { input.value = value; input.dispatchEvent(new p.w.Event('input', {bubbles: true})); };
  const flush = () => { for (const [timer, callback] of pending) { pending.delete(timer); callback(); } };
  edit('x=1');
  await check(p);
  assert.equal(pending.size, 1);
  edit('x=2');
  flush();
  assert.equal(region.textContent, '', 'the earlier result is not spoken after an edit');
  await check(p);
  assert.equal(pending.size, 1);
  await check(p);
  assert.equal(pending.size, 1, 'a new check cancels the earlier announcement');
  flush();
  assert.equal(region.textContent, 'resCorrect');
  p.dom.window.close();
});

function key(w, el, init) {
  const event = new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true, ...init});
  el.dispatchEvent(event);
  return event.defaultPrevented;
}
test('Enter checks from a one-line field, and Ctrl+Enter or Cmd+Enter from a two-line field', async () => {
  const html = '<input class="math-input" id="e-f1" data-answer="1"><textarea class="math-input math-input-large" id="e-f2" data-answer="2"></textarea>';
  // A check disables Check while it runs, so each key press has its own page.
  const press = async (target, init) => {
    const p = page({question: html});
    const el = p.cell.querySelectorAll('.math-input')[target];
    let clicks = 0;
    p.cell.querySelector('.math-check-btn').addEventListener('click', () => { clicks++; });
    const prevented = key(p.w, el, init);
    const shortcuts = el.getAttribute('aria-keyshortcuts');
    if (clicks) await check(p);
    p.dom.window.close();
    return {prevented, clicks, shortcuts};
  };
  assert.deepEqual(await press(0, {}), {prevented: true, clicks: 1, shortcuts: 'Enter Control+Enter Meta+Enter'}, 'Enter in a one-line field checks');
  assert.deepEqual(await press(0, {isComposing: true}), {prevented: false, clicks: 0, shortcuts: 'Enter Control+Enter Meta+Enter'}, 'Enter that ends an input method composition does not');
  assert.equal((await press(0, {keyCode: 229})).clicks, 0, 'Safari ends a composition with keyCode 229');
  assert.equal((await press(1, {})).clicks, 0, 'Enter in a two-line field leaves the new line to the browser');
  assert.equal((await press(1, {})).prevented, false);
  assert.equal((await press(1, {shiftKey: true})).clicks, 0);
  assert.deepEqual(await press(1, {ctrlKey: true}), {prevented: true, clicks: 1, shortcuts: 'Control+Enter Meta+Enter'});
  assert.deepEqual(await press(1, {metaKey: true}), {prevented: true, clicks: 1, shortcuts: 'Control+Enter Meta+Enter'});
});

test('Ctrl+Enter or Cmd+Enter checks once from every kind of input, before the input uses the key', async () => {
  const html = '<input class="math-input" id="e-f1" data-answer="1">'
    + '<ol class="ctm-equiv-rows"><li><input class="ctm-equiv-input" type="text"></li></ol>'
    + '<ul><li role="listitem" tabindex="0" class="ctm-parsons-item">step</li></ul>'
    + '<input class="matrix-cell" type="text">';
  const targets = ['.math-input', '.ctm-equiv-input', '.ctm-parsons-item', '.matrix-cell'];
  for (const [i, selector] of targets.entries()) for (const init of [{ctrlKey: true}, {metaKey: true}]) {
    const p = page({question: html});
    const el = p.cell.querySelector(selector);
    let ownKey = 0, clicks = 0;
    el.addEventListener('keydown', () => { ownKey++; });   // the editor's own Enter (a new line, picking up)
    p.cell.querySelector('.math-check-btn').addEventListener('click', () => { clicks++; });
    el.dispatchEvent(new p.w.FocusEvent('focusin', {bubbles: true}));
    assert.equal(el.getAttribute('aria-keyshortcuts') === null, false, selector);
    assert.match(el.getAttribute('aria-keyshortcuts'), /Control\+Enter Meta\+Enter/);
    assert.equal(key(p.w, el, init), true, selector);
    assert.equal(clicks, 1, selector + ' checks exactly once');
    assert.equal(ownKey, 0, selector + ': the input does not see the key');
    if (clicks) await check(p);
    p.dom.window.close();
  }
  // A button is left alone, and so is Alt+Ctrl+Enter.
  const p = page({question: html + '<button class="in-question">b</button>'});
  let clicks = 0;
  p.cell.querySelector('.math-check-btn').addEventListener('click', () => { clicks++; });
  assert.equal(key(p.w, p.cell.querySelector('.in-question'), {ctrlKey: true}), false);
  assert.equal(key(p.w, p.cell.querySelector('.math-input'), {ctrlKey: true, altKey: true}), false);
  assert.equal(clicks, 0);
  p.dom.window.close();
});

test('export exposes typed answers only, and graphical responses do not opt into saving', () => {
  const p = page({labels: ['x']});
  p.field().value = '<typed> 3/4';
  assert.deepEqual(plain(p.registration.exportItem()), {title: 'task', parts: [{kind: 'answer', label: 'x', text: '<typed> 3/4'}]});
  p.dom.window.close();
  const graphical = page({graphical: true});
  assert.equal(graphical.registration.save, false);
  assert.equal(graphical.registration.read(), null);
  graphical.dom.window.close();
});

test('copy uses the shared helper with visible, exercise-specific labeling and no check', () => {
  const p = page({labels: ['x']});
  p.field().value = '3/4';
  const copy = p.cell.querySelector('.math-copy-answer');
  assert.equal(copy.textContent, 'Copy answer');
  assert.equal(copy.getAttribute('aria-label'), 'Copy the answer in exercise task');
  copy.click();
  assert.deepEqual(plain(p.copies), [{text: 'x: 3/4', options: {label: 'Copy the answer in exercise task'}}]);
  assert.equal(p.runtimeCalls, 0);
  p.dom.window.close();
});

test('unlabelled field keys survive a preceding exercise changing generated DOM prefixes', () => {
  const first=page({question:'<input class="math-input" id="e-f1"><input class="math-input" id="e-f2">'});
  const inputs=first.cell.querySelectorAll('input');
  inputs[0].value='first';inputs[1].value='second';
  const saved=plain(first.registration.read());
  assert.deepEqual(saved.fields,{f1:'first',f2:'second'});
  first.dom.window.close();
  const later=page({rootId:'math-exercise-27',question:'<input class="math-input" id="e-f1"><input class="math-input" id="e-f2">'});
  later.registration.write(saved,{});
  assert.deepEqual([...later.cell.querySelectorAll('input')].map(x=>x.value),['first','second']);
  assert.deepEqual(plain(later.registration.read()),saved);
  assert.equal(later.runtimeCalls,0);
  later.dom.window.close();
});
test('configured labels cannot collide with exercise-relative fallback keys', () => {
  const p=page({labels:['f2',''],question:'<input class="math-input" id="e-f1"><input class="math-input" id="e-f2">'});
  const fields=p.cell.querySelectorAll('input');fields[0].value='named';fields[1].value='unnamed';
  assert.deepEqual(plain(p.registration.read()).fields,{f2:'named','@field:f2':'unnamed'});
  p.dom.window.close();
});

test('dynamic matrix cell keys restore after the exercise gets a different page ordinal', () => {
  const values={'dm-A-1-1':'1','dm-A-1-2':'2','dm-A-2-1':'3','dm-A-2-2':'4'};
  const p=page({rootId:'math-exercise-27',mode:'custom',variants:[{n:1,id:'a',hash:'a'.repeat(16)}],
    pool:['mat{name=A, rows=auto, cols=auto, initial-rows=1, initial-cols=1, min-rows=0, min-cols=0, max-rows=3, max-cols=3}'],
    meta:{state:'restored',record:{inputs:{fields:values,matrices:{A:{rows:2,cols:2}}}}}});
  assert.deepEqual(plain(p.cell.querySelector('.math-dynamic-matrix-wrap').matrixInput.read()).raw,['1','2','3','4']);
  assert.deepEqual(plain(p.registration.read()).fields,values);
  assert.equal(p.runtimeCalls,0);
  p.dom.window.close();
});

test('forget removes only saved history and preserves current answers and feedback', () => {
  for (const state of ['restored', 'changed', 'withdrawn']) {
    const p = page({labels: ['x'], meta: {state, outdated: state !== 'restored',
      record: {inputs: {fields: {x: 'saved answer'}, matrices: {}},
        result: {at: '2026-10-20', status: 'partial', score: .5}}}});
    p.field().value = 'live answer';
    const feedback = p.cell.querySelector('.math-feedback-area');
    feedback.textContent = 'keep current feedback and output';
    const sibling = p.w.document.createElement('div');
    sibling.className = 'math-saved-result'; sibling.textContent = 'another exercise history';
    p.w.document.body.append(sibling);
    assert.notEqual(p.cell.querySelector('.math-saved-result').textContent, '');
    p.registration.forget(); p.registration.forget();
    assert.equal(p.field().value, 'live answer');
    assert.equal(feedback.textContent, 'keep current feedback and output');
    assert.equal(p.cell.querySelector('.math-saved-answer').textContent, '');
    assert.equal(p.cell.querySelector('.math-saved-result').textContent, '');
    assert.equal(sibling.textContent, 'another exercise history');
    assert.equal(p.changes, 0);
    assert.equal(p.runtimeCalls, 0);
    assert.deepEqual(p.events, []);
    p.dom.window.close();
  }
});

test('explicit clear resets current fields and removes saved history without scheduling a save', () => {
  const p = page({labels: ['x'], meta: {state: 'changed', outdated: true,
    record: {inputs: {fields: {x: 'old answer'}}, result: {at: '2026-10-20', status: 'wrong', score: 0}}}});
  p.field().value = 'live answer';
  assert.ok(p.cell.querySelector('.math-saved-answer pre'));
  p.registration.clear();
  assert.equal(p.field().value, '');
  assert.equal(p.cell.querySelector('.math-saved-answer').textContent, '');
  assert.equal(p.cell.querySelector('.math-saved-result').textContent, '');
  assert.equal(p.changes, 0);
  assert.equal(p.runtimeCalls, 0);
  p.dom.window.close();
});

test('initial question UI registers before DOMContentLoaded and does not start Python during registration',()=>{
  const p=page(); assert.equal(p.initialUI.length,1); assert.equal(typeof p.initialUI[0].then,'function');
  assert.equal(p.runtimeCalls,0); p.dom.window.close();
});

test('failed initial renderer retains its error while automatic Check and storage remain functional', async () => {
  const failure = new Error('KaTeX assets unavailable');
  const p = page({automatic: true, rendererError: failure});
  assert.equal(p.registration, undefined);
  await assert.rejects(p.start(), error => error === failure);
  assert.equal(p.cell.querySelector('.math-render-unavailable').textContent, 'renderUnavailable');
  assert.equal(p.cell.querySelector('.math-render-unavailable').getAttribute('role'), 'status');
  assert.ok(p.registration);
  p.field().value = '42';
  p.field().dispatchEvent(new p.w.Event('input', {bubbles: true}));
  assert.equal(p.changes, 1);
  await check(p);
  assert.equal(p.events.length, 1);
  assert.equal(p.events[0].status, 'correct');
  assert.deepEqual(plain(p.registration.read()).fields, {f1: '42'});
  p.dom.window.close();
});
