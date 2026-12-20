// Normal mathematics uses a private worker; checker calls still use ctm-libs.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import test from 'node:test';
import { LOCALE, RUNTIME, runInContext, sources } from './helpers/ctm-libs.mjs';
import { ANY_CHECK, script as checkersScript } from './helpers/ctm-checkers.mjs';

const [runtimeSource] = sources(RUNTIME);
const exerciseSource = readFileSync(new URL('../_extensions/math-exercise/math-exercise.js', import.meta.url), 'utf8');
const python = process.env.MATH_EXERCISE_PYTHON || 'python3';

function load(globals = {}) {
  const listeners = {};
  const window = { __mathExerciseConfig: { lang: 'en' }, __mathExerciseTestMode: true,
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    dispatch: type => (listeners[type] || []).forEach(fn => fn({ type })) };
  const context = vm.createContext({ AbortController, console, setTimeout, clearTimeout, document: { addEventListener() {} }, window, ...globals });
  context.globalThis = context;
  context.addEventListener = window.addEventListener;
  vm.runInContext(runtimeSource, context);
  vm.runInContext(checkersScript, context);
  runInContext(context, LOCALE);
  vm.runInContext(exerciseSource, context);
  return { context, window, api: window.__mathExerciseTestApi };
}

// A runtime that logs ctm-checkers' install and the checks (ctm-libs' call
// text); the guard's install and the request's removal are not logged.
function fakeRuntime(name, log, { failOnce } = {}) {
  let failed = false;
  return {
    name,
    loadPackage: async pkg => { log.push(name + ':load:' + pkg); },
    globals: { set: async () => {} },
    runPythonAsync: async code => {
      if (code.includes('_ctm_checkers_install')) { log.push(name + ':install'); return undefined; }
      if (!code.includes(ANY_CHECK)) return undefined;
      if (failOnce && !failed) { failed = true; await failOnce(); throw new Error('Python was restarted.'); }
      log.push(name + ':check');
      return JSON.stringify({ status: 'correct', score: 1 });
    },
  };
}

test('normal grader is reused independently of the notebook; Stop starts a replacement', async () => {
  const log = [];
  const first = fakeRuntime('a', log), second = fakeRuntime('b', log);
  first.terminate = () => log.push('a:terminated');
  second.terminate = () => log.push('b:terminated');
  const {context, window, api} = load({CTMWorker: {start: async options => {
    assert.equal(options.publish, false); assert.equal(options.page, false);
    return log.includes('a:terminated') ? second : first;
  }}});
  const notebook = {loadPackage() {throw Error('Notebook used by math');}};
  context.mainPyodide = notebook;
  context.qpyodideInstance = Promise.resolve(notebook);
  assert.equal(await api.ensureSympy(), first);
  await api.ensurePackages(['networkx']); await api.ensurePackages(['networkx']);
  window.dispatch('qpyodide-runtime-restart');
  assert.equal(await api.ensureSympy(), first);
  assert.deepEqual(log, ['a:load:sympy','a:install','a:load:networkx']);
  api.stopNormal();
  assert.equal(context.mainPyodide, notebook);
  assert.equal(await api.ensureSympy(), second);
  await api.ensurePackages(['networkx']);
  assert.deepEqual(log.slice(3), ['a:terminated','b:load:sympy','b:install','b:load:networkx']);
});

test('custom checker workers are fresh on every call and discarded afterwards', async () => {
  const log = []; let starts = 0;
  const {api} = load({CTMWorker:{start:async()=>{
    const name = String(++starts), py = fakeRuntime(name, log);
    py.terminate = () => log.push(name + ':terminated');
    return py;
  }}});
  const field = {value:'1',dataset:{answer:'1'}};
  await api.checkField(field, 'equivalent', {});
  await api.checkCustom({kind:'expressions',raw:['1'],inputs:{}}, {checker:'def check(r): return True',packages:['networkx']});
  await api.checkCustom({kind:'expressions',raw:['1'],inputs:{}}, {checker:'def check(r): return True',packages:['networkx']});
  await api.checkField(field, 'equivalent', {});
  assert.equal(starts,3);
  assert.deepEqual(log.filter(x=>x.endsWith(':check')||x.endsWith(':terminated')),
    ['1:check','2:check','2:terminated','3:check','3:terminated','1:check']);
});

test('a stopped hung grader holds up no check on its replacement', async () => {
  const log = [];
  const hung = fakeRuntime('a', log), next = fakeRuntime('b', log);
  const run = hung.runPythonAsync; let sent = false, starts = 0;
  hung.terminate = () => {};
  next.terminate = () => {};
  hung.runPythonAsync = code => {
    if (!code.includes(ANY_CHECK)) return run(code);
    sent = true; return new Promise(() => {});
  };
  const {api} = load({CTMWorker:{start:async()=> (++starts === 1 ? hung : next)}});
  const first = api.checkField({value:'1',dataset:{answer:'1'}},'equivalent',{});
  const stopped = assert.rejects(first, /stopped by the learner/);
  for(let i=0;i<400&&!sent;i++) await new Promise(r=>setTimeout(r,5));
  assert.ok(sent); api.stopNormal(); await stopped;
  assert.equal((await api.checkField({value:'2',dataset:{answer:'2'}},'equivalent',{})).status,'correct');
  assert.equal(starts,2);
});

test('normal grader failure is visible; the next Check creates a replacement', async () => {
  const log = []; let starts = 0, fail;
  const first = fakeRuntime('a',log), next = fakeRuntime('b',log);
  const run = first.runPythonAsync;
  first.terminate = () => {};
  next.terminate = () => {};
  first.runPythonAsync = code => {
    if (!code.includes(ANY_CHECK)) return run(code);
    fail(new Error('worker gone'));
    return Promise.reject(new Error('worker gone'));
  };
  const {api} = load({ CTMWorker: {start: async options => {
    fail = options.onFailure;
    return ++starts === 1 ? first : next;
  } } });
  const field = {value:'1',dataset:{answer:'1'}};
  await assert.rejects(api.checkField(field,'equivalent',{}),/worker gone/);
  assert.equal(starts,1,'failed checks are not silently replayed');
  assert.equal((await api.checkField(field,'equivalent',{})).status,'correct');
  assert.equal(starts,2);
});

test('stopping math during startup retires a late worker without touching the notebook', async () => {
  const log = []; let finish, starts = 0;
  const first = fakeRuntime('a',log), second = fakeRuntime('b',log);
  first.terminate = () => log.push('a:terminated');
  second.terminate = () => {};
  const {context,api} = load({CTMWorker:{start:async()=>{
    if (++starts === 1) return new Promise(r=>{finish=r;});
    return second;
  }}});
  const notebook = context.mainPyodide = {name:'notebook'};
  const pending = api.checkField({value:'1',dataset:{answer:'1'}},'equivalent',{});
  const stopped = assert.rejects(pending,/stopped by the learner/);
  for(let i=0;i<100&&!finish;i++) await new Promise(r=>setTimeout(r,2));
  assert.ok(finish);
  api.stopNormal(); await stopped;
  assert.equal(await api.ensureSympy(),second);
  finish(first);
  await new Promise(r=>setTimeout(r,5));
  assert.ok(log.includes('a:terminated'));
  assert.equal(context.mainPyodide,notebook);
});

test('learner rebinding of SymPy names and of the names call texts use does not reach the checks (CPython)', { skip: spawnSync(python, ['-c', 'import sympy']).status ? 'SymPy required' : false }, async () => {
  // Record exactly what the browser sends to Pyodide (the setup, then a
  // check: its request and ctm-libs' call text), then replay it in CPython,
  // where ctm-checkers' install code writes the wheel and imports it.
  const ops = [];
  const recorder = { loadPackage: async () => {}, globals: { set: async (name, value) => { ops.push(['set', name, value]); } },
    runPythonAsync: async code => { ops.push(['run', code]); return code.includes(ANY_CHECK) ? '{"status": "correct", "score": 1.0}' : undefined; } };
  const { api } = load({ CTMWorker: {start: async () => recorder} });
  await api.ensureSympy();
  const setup = ops.length;
  await api.checkField({ value: '1', dataset: { answer: '1' } }, 'equivalent', {});
  const call = ops.slice(setup).find(op => op[0] === 'run' && op[1].includes(ANY_CHECK))[1];
  const cleanup = ops[ops.length - 1][1];
  assert.match(cleanup, /\.pop\("_ctm_request", None\)/);
  const dir = mkdtempSync(join(tmpdir(), 'math-isolation-'));
  try {
    writeFileSync(join(dir, 'case.json'), JSON.stringify({ ops: ops.slice(0, setup), call, cleanup }));
    const script = String.raw`
import ast, builtins, json, shutil, sys
case = json.load(open(sys.argv[1]))
main = {'__name__': '__main__'}
def run(code):
    # As runPythonAsync: the value of a last expression.
    tree = ast.parse(code)
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    exec(compile(tree, '<exec>', 'exec'), main)
    return eval(compile(ast.Expression(last.value), '<exec>', 'eval'), main) if last else None
for op in case['ops']:
    if op[0] == 'set':
        main[op[1]] = op[2]
    else:
        run(op[1])
left = sorted(k for k in main if k.startswith('_ctm_'))
assert left == [], ('the setup leaves no _ctm_ name in the namespace', left)
wheel = sys.modules['ctm_checkers'].__file__.split('/ctm_checkers/')[0]
exec('symbols = None\nSymbol = None\nsympify = None\nMatrix = None\nsqrt = None\nsimplify = None\nparse_expr = None\n_mj = None\n'
     '__import__ = None\nglobals = None\n_ctm_import = None\n_ctm_globals = dict\nbuiltins = None\njson = None', main)
def ask(request, name='check'):
    # The recorded call text of a check, for check_custom with that name.
    main['_ctm_request'] = json.dumps(request)
    try:
        return json.loads(run(case['call'].replace('"math_exercise.check"', '"math_exercise.' + name + '"')))
    finally:
        run(case['cleanup'])
def check(answer, key='sqrt(72)', mode='equivalent', decplaces='', sigfigs=''):
    return ask({'student': answer, 'correct': key, 'vars': '', 'mode': mode, 'reject': '', 'tolerance': '', 'decplaces': decplaces,
                'sigfigs': sigfigs, 'form': '', 'partial_credit': False, 'form_credit': 0.5})
assert check('6*sqrt(2)')['status'] == 'correct'
# The call leaves no _ctm_ name behind, the learner's _ctm_import and _ctm_globals included.
assert not [k for k in main if k.startswith('_ctm_')], sorted(k for k in main if k.startswith('_ctm_'))
# Answers are evaluated by SymPy's parser: no access to Python internals.
try:
    check("__import__('builtins').__dict__.clear()")
    raise SystemExit('dunder answer was evaluated')
except ValueError as error:
    assert 'unsupported input' in str(error)
assert builtins.len is len and check('6*sqrt(2)')['status'] == 'correct'
assert '_ctm_request' not in main
# Only the request's learner strings count: string answers are never
# evaluated; author data of a response (a variant's context) is free.
assert check('__init__', key='__init__', mode='string')['status'] == 'correct'
custom = {'checker': 'def check(response, symbols):\n    return True\n', 'vars': 'x',
          'response': {'kind': 'expressions', 'raw': ['x + 1'], 'inputs': {}, 'variant': {'context': 'The value is __important__'}}}
assert ask(custom, 'check_custom')['status'] == 'correct'
try:
    ask(dict(custom, response={'kind': 'expressions', 'raw': ['x + 1'], 'inputs': {'m': {'type': 'matrix', 'raw': ['__a']}}}), 'check_custom')
    raise SystemExit('dunder matrix entry accepted')
except ValueError:
    pass
try:
    check('x__1')
    raise SystemExit('dunder answer accepted')
except ValueError:
    pass
assert check('6*sqrt(2)')['status'] == 'correct', 'a rejected answer must not block later checks'
# Rounding as written in decimal, half away from zero: 5.395 is 5.40 to two
# places (the binary float rounds to 5.39), 0.125 is 0.13.
def numeric(answer, key, decplaces='', sigfigs=''):
    return check(answer, key=key, mode='numeric', decplaces=decplaces, sigfigs=sigfigs)['status']
assert numeric('5.395', '5.40', decplaces='2') == 'correct'
assert numeric('5.394', '5.40', decplaces='2') != 'correct'
assert numeric('0.125', '0.13', decplaces='2') == 'correct'
assert numeric('-2.5', '-3', decplaces='0') == 'correct'
assert numeric('2.675', '2.68', sigfigs='3') == 'correct'
assert numeric('1e30', '1e30', decplaces='2') == 'correct'
assert numeric('2.00', '1.05*1.9', decplaces='2') == 'correct'   # key computed as 1.9949999999999999
assert numeric('5.085', '1.13*4.5', decplaces='2') == 'correct'
shutil.rmtree(wheel.rsplit('/', 1)[0], ignore_errors=True)   # the install code wrote under /tmp/ctm-checkers
print('isolated')
`;
    const r = spawnSync(python, ['-c', script, join(dir, 'case.json')], { encoding: 'utf8', timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /isolated/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('editing can prepare only one unused worker and each custom check consumes one', async () => {
  const log = []; let starts = 0;
  const {window, api} = load({CTMWorker:{start:async()=>{
    const name = String(++starts), py = fakeRuntime(name, log);
    py.terminate = () => log.push(name + ':terminated');
    return py;
  }}});
  const check = () => api.checkCustom({kind:'expressions',raw:['1'],inputs:{}},
    {checker:'def check(response, symbols): return True',packages:['numpy']});
  api.prepareWhileEditing();
  await check();
  assert.equal(starts, 1);
  api.prepareWhileEditing(); api.prepareWhileEditing();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(log.filter(x=>x.startsWith('2:')), ['2:load:sympy','2:install']);
  await Promise.all([check(),check()]);
  assert.equal(starts, 3);
  for (const name of ['2','3']) assert.deepEqual(log.filter(x=>x.startsWith(name+':')),
    ['load:sympy','install','load:numpy','check','terminated'].map(x=>name+':'+x));
  api.prepareWhileEditing();
  await new Promise(resolve => setImmediate(resolve));
  window.dispatch('pagehide');
  assert.equal(log.at(-1),'4:terminated');
  await check();
  assert.equal(starts,5);
});

test('a worker that fails after preparation cannot consume the next Check', async () => {
  const log = [], starts = [];
  const {api} = load({CTMWorker:{start:async options=>{
    starts.push(options);
    const name = String(starts.length), py = fakeRuntime(name, log);
    py.terminate = () => log.push(name + ':terminated');
    return py;
  }}});
  const check = () => api.checkCustom({kind:'expressions',raw:['1'],inputs:{}},
    {checker:'def check(response, symbols): return True'});
  await check();
  api.prepareWhileEditing();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(log.at(-1),'2:install');
  starts[1].onFailure(new Error('lost prepared worker'));
  await check();
  assert.equal(starts.length,3);
  assert.deepEqual(log.filter(x=>x.endsWith(':check')),['1:check','3:check']);
});
