// Stop and its timing while Python reloads after a restart, with several
// checks on one page (review round 9).
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPage } from './helpers/ai-context.mjs';
import { ANY_CHECK, CHECK_CUSTOM } from './helpers/ctm-checkers.mjs';

const CELL = (id, mode, pkgs) => `<div id="${id}" class="math-exercise-cell" data-label="${id}" data-context-mode="none" data-mode="${mode}" data-packages='${JSON.stringify(pkgs)}' data-checker='"def check(r): return True"'><div class="math-exercise-question"></div><button class="math-check-btn">Check</button><button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>`;

function prep(p, id, mode) {
  const cell = p.document.querySelector('#' + id);
  const rendered = p.api.renderTaskText('Compute: _[2]', id, '', 'col', mode);
  p.api.setQuestionContent(cell.querySelector('.math-exercise-question'), rendered);
  cell.dataset.fields = JSON.stringify(rendered.fieldIds);
  return cell;
}
const tick = (ms = 1) => new Promise(r => setTimeout(r, ms));
async function until(fn, n = 400, ms = 5) { for (let i = 0; i < n && !fn(); i++) await tick(ms); return fn(); }
const area = cell => cell.querySelector('.math-feedback-area').textContent;

for (const mode of ['equivalent', 'custom']) {
  test(mode + ': Check restores keyboard focus unless the student moved on', async t => {
    const p = loadPage(CELL('cell', mode, []), {lang: 'en'});
    t.after(() => p.dom.window.close());
    const cell = prep(p, 'cell', mode);
    p.window.CTMWorker.start = async () => ({
      loadPackage: async () => {}, globals: {set() {}},
      runPythonAsync: async () => JSON.stringify({status: 'correct', score: 1}),
      terminate() {}
    });
    p.api.setupCell(cell);
    const input = cell.querySelector('.math-input'), check = cell.querySelector('.math-check-btn');
    input.value = '2';
    for (const move of [false, true]) {
      check.focus();
      check.click();
      assert.ok(check.disabled);
      p.document.body.tabIndex = -1;
      (move ? input : p.document.body).focus(); // jsdom leaves a disabled button focused
      assert.ok(await until(() => !check.disabled));
      assert.equal(p.document.activeElement, move ? input : check);
    }
  });

  test(mode + ': removing a practice problem stops its own calculation', async t => {
    const p = loadPage(CELL('practice', mode, []), {lang: 'en'});
    t.after(() => p.dom.window.close());
    const cell = prep(p, 'practice', mode);
    cell.dataset.similarGenerated = 'true';
    let running = false, ended = 0;
    p.window.mathWorker = {
      loadPackage: async () => {}, globals: {set() {}},
      runPythonAsync: async code => {
        if (code.includes(ANY_CHECK)) { running = true; return new Promise(() => {}); }
      },
      terminate() { ended++; }
    };
    p.api.setupCell(cell);
    cell.querySelector('.math-input').value = '2';
    const check = cell.querySelector('.math-check-btn');
    check.click();
    assert.ok(await until(() => running));
    cell._mathExerciseDispose();
    cell.remove();
    assert.equal(ended, 1);
    assert.ok(await until(() => !check.disabled));
    assert.equal(area(cell), '');
  });

  test(mode + ': an edit leaves Stop available and a retry checks only the latest answer', async t => {
    const p = loadPage(CELL('cell', mode, []), {lang: 'en'}, w => { w.__mathExerciseSlowCheckMs = 10; });
    t.after(() => p.dom.window.close());
    const cell = prep(p, 'cell', mode);
    let starts = 0, ends = 0;
    const requests = [];
    p.window.CTMWorker.start = async () => {
      const attempt = ++starts;
      return {
        loadPackage: async () => {},
        globals: {set(name, text) {
          if (name === '_ctm_request') {
            const request = JSON.parse(text);
            requests.push(mode === 'custom' ? request.response.raw[0] : request.student);
          }
        }},
        runPythonAsync: async code => {
          if (!code.includes(ANY_CHECK)) return;
          if (attempt === 1) return new Promise(() => {});
          return JSON.stringify({status: 'correct', score: 1});
        },
        terminate() { ends++; }
      };
    };
    p.api.setupCell(cell);
    const input = cell.querySelector('.math-input'), check = cell.querySelector('.math-check-btn');
    input.value = '1';
    check.click();
    const stop = await until(() => cell.querySelector('.math-stop-btn'));
    assert.ok(stop);
    assert.equal(area(cell).includes('other ordinary maths checks'), mode !== 'custom');
    stop.focus();
    input.value = '2';
    input.dispatchEvent(new p.window.Event('input', {bubbles: true}));
    assert.ok(stop.isConnected);
    stop.click();
    assert.ok(await until(() => !check.disabled));
    assert.equal(p.window.document.activeElement, check);
    assert.equal(ends, 1);
    assert.equal(area(cell), '');
    assert.equal(input.value, '2');
    check.click();
    assert.ok(await until(() => !check.disabled));
    assert.match(area(cell), /Correct/);
    assert.deepEqual(requests, ['1', '2']);
  });
}

test('removing a queued practice problem leaves the active ordinary check alone', async t => {
  const p = loadPage(CELL('a', 'equivalent', []) + CELL('b', 'equivalent', []), {lang: 'en'});
  t.after(() => p.dom.window.close());
  const a = prep(p, 'a', 'equivalent'), b = prep(p, 'b', 'equivalent');
  b.dataset.similarGenerated = 'true';
  let finish, calls = 0, ends = 0;
  p.window.mathWorker = {
    loadPackage: async () => {}, globals: {set() {}},
    runPythonAsync: async code => {
      if (!code.includes(ANY_CHECK)) return;
      if (++calls === 1) return new Promise(resolve => { finish = resolve; });
      return JSON.stringify({status: 'correct', score: 1});
    },
    terminate() { ends++; }
  };
  for (const cell of [a, b]) {
    p.api.setupCell(cell);
    cell.querySelector('.math-input').value = '2';
  }
  a.querySelector('.math-check-btn').click();
  assert.ok(await until(() => finish));
  b.querySelector('.math-check-btn').click();
  await tick();
  b._mathExerciseDispose();
  b.remove();
  finish(JSON.stringify({status: 'correct', score: 1}));
  assert.ok(await until(() => !b.querySelector('.math-check-btn').disabled));
  assert.match(area(a), /Correct/);
  assert.equal(ends, 0);
  assert.equal(calls, 1);
});

test('a hard restart cancels active and queued checks without package loads or replay', async () => {
  const p = loadPage(CELL('a', 'equivalent', ['scipy']) + CELL('b', 'equivalent', ['numpy']), {lang:'en'}, w => { w.__mathExerciseSlowCheckMs = 50; });
  const a = prep(p,'a','equivalent'), b = prep(p,'b','equivalent');
  let rejectCustom, numpyLoads = 0, replacementLoads = 0;
  const v1 = {loadPackage: async name => {if(String(name).includes('numpy')) numpyLoads++;},
    globals:{set:async()=>{}}, terminate(){},
    runPythonAsync: code => code.includes(ANY_CHECK) ? new Promise((_,reject)=>{rejectCustom=reject;}) : Promise.resolve(JSON.stringify({status:'correct',score:1}))};
  p.window.mathWorker = v1;
  p.api.setupCell(a); p.api.setupCell(b);
  for(const cell of [a,b])cell.querySelector('.math-input').value='2';
  a.querySelector('.math-check-btn').click();
  assert.ok(await until(()=>rejectCustom),'A owns the interpreter');
  b.querySelector('.math-check-btn').click();
  await tick(30);
  assert.equal(numpyLoads,0,'queued B cannot load packages while A runs');
  assert.ok(await until(()=>a.querySelector('.math-stop-btn')));
  a.querySelector('.math-stop-btn').click();
  p.window.mathWorker={loadPackage:async()=>{replacementLoads++;},globals:{set:async()=>{}},runPythonAsync:async()=>JSON.stringify({status:'correct',score:1})};
  rejectCustom(new Error('Python was restarted.'));
  assert.ok(await until(()=>![a,b].some(cell=>cell.querySelector('.math-check-btn').disabled)));
  assert.equal(numpyLoads,0);
  assert.equal(replacementLoads,0,'a replacement never replays either cancelled check');
  assert.match(area(a),/Stopped/);assert.match(area(b),/Stopped/);
  b.querySelector('.math-check-btn').click();
  assert.ok(await until(()=>!b.querySelector('.math-check-btn').disabled));
  assert.ok(replacementLoads>0,'only an explicit new Check starts on the replacement');
  assert.match(area(b),/Correct/);
  p.dom.window.close();
});

test('the loading Stop note is taken back when the check itself starts', async () => {
  const p = loadPage(CELL('cell', 'equivalent', []), {lang: 'en'}, w => { w.__mathExerciseSlowCheckMs = 5000; w.__qExercisePyodideTimeout = 100; });
  const cell = prep(p, 'cell', 'equivalent');
  let loaded = null, checking = false;
  p.window.mathWorker = {loadPackage: () => new Promise(r => { loaded = r; }), globals: {set: async () => {}}, terminate() {},
    runPythonAsync: code => code.includes(ANY_CHECK) ? (checking = true, new Promise(() => {})) : Promise.resolve()};
  p.api.setupCell(cell);
  cell.querySelector('.math-input').value = '2';
  cell.querySelector('.math-check-btn').click();
  assert.ok(await until(() => cell.querySelector('.math-stop-btn')), 'Stop after the load limit');
  loaded();                                  // SymPy arrives; the check starts (stop-after 5 s)
  assert.ok(await until(() => checking));
  await tick(50);
  assert.doesNotMatch(area(cell), /still loading/, 'shows the loading phase while checking');
  p.dom.window.close();
});

test('a Stop note offered after an edit during the check goes with the abandoned check', async () => {
  const p = loadPage(CELL('cell', 'equivalent', []), {lang: 'en'}, w => { w.__mathExerciseSlowCheckMs = 60; w.__qExercisePyodideTimeout = 5000; });
  const cell = prep(p, 'cell', 'equivalent');
  let restarts = 0;
  p.window.mathWorker = {loadPackage: async () => {}, globals: {set: async () => {}}, terminate() { restarts++; },
    runPythonAsync: code => code.includes(ANY_CHECK) ? new Promise(r => setTimeout(() => r(JSON.stringify({status: 'correct', score: 1})), 300)) : Promise.resolve()};
  p.api.setupCell(cell);
  const input = cell.querySelector('.math-input');
  input.value = '2';
  cell.querySelector('.math-check-btn').click();
  await tick(20);
  input.value = '3'; input.dispatchEvent(new p.window.Event('input', {bubbles: true}));
  await until(() => !cell.querySelector('.math-check-btn').disabled, 400, 5);
  await tick(20);
  assert.equal(cell.querySelector('.math-stop-btn'), null, 'no Stop left for a check that has ended');
  assert.equal(restarts, 0);
  p.dom.window.close();
});

test('Stop aborts the underlying worker during startup', async t => {
  const p = loadPage(CELL('cell', 'equivalent', []), {lang:'en'}, w => { w.__mathExerciseSlowCheckMs = 10; });
  t.after(() => p.dom.window.close());
  let signal;
  p.window.CTMWorker.start = options => new Promise((resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
  });
  const cell = prep(p, 'cell', 'equivalent');
  p.api.setupCell(cell);
  cell.querySelector('.math-input').value = '2';
  cell.querySelector('.math-check-btn').click();
  assert.ok(await until(() => signal));
  assert.equal(signal.aborted, false);
  p.api.stopNormal();
  assert.equal(signal.aborted, true);
});
