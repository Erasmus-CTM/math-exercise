// One page with the three Python components: pyodide-interaktiv cells, a py-exercise and a
// math-exercise. The page lists the packages of all of them once; the shared worker loads each once.
// A Run does not wait for another component's packages: pyodide-interaktiv's own packages are its start
// stage, the rest of the list follows in the background, and a Check that needs one shares its download.
// A page of exercises only has the whole list in the start stage. Chromium with real Pyodide, rendered by
// Quarto; see preload-harness.mjs for what it needs.
//
//   CTM_LIBS_EXTENSION=<ctm-libs>/_extensions/ctm-libs  CTM_CHECKERS_EXTENSION=<ctm-checkers extension folder> \
//   CTM_PYODIDE_INTERAKTIV_EXTENSION=<pyodide-interaktiv>/_extensions/pyodide-interaktiv \
//   CTM_PY_EXERCISE_EXTENSION=<py-exercise>/_extensions/py-exercise  node tests/browser/mixed.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as H from './preload-harness.mjs';

for (const name of ['CTM_LIBS_EXTENSION', 'CTM_CHECKERS_EXTENSION', 'CTM_PYODIDE_INTERAKTIV_EXTENSION', 'CTM_PY_EXERCISE_EXTENSION']) if (!process.env[name]) throw new Error(name + ' is not set (see the top of this file)');
// Review builds name a ctm-libs with the page's package list; the pinned ctm-libs of the main branch may not have it yet.
if (!fs.existsSync(path.join(H.LIBS, 'lua/python.lua'))) { console.log('skipped: this ctm-libs has no page package list (ctm.python, API level 4)'); process.exit(0); }
const pyi = process.env.CTM_PYODIDE_INTERAKTIV_EXTENSION;
const packages = await H.lockPackages();
const names = list => Object.keys(H.closure(packages, list)).sort();
const fetched = handle => Object.keys(H.fetchedPackages(handle.log, packages)).sort();
const cellIn = (code, options = '') => H.cell(code, options);
const block = (kind, options, body) => '\n' + H.fence + '{' + kind + '}\n' + options.map(line => '#| ' + line + '\n').join('') + body + '\n' + H.fence + '\n';

const PAGES = {
  // pyodide cells (numpy, matplotlib), a py-exercise (numpy, scipy) and a math-exercise (SymPy, numpy in a checker)
  'mixed': '---\ntitle: t\nlang: en\n---\n'
    + cellIn('import numpy as np\nimport matplotlib.pyplot as plt\nplt.plot(np.arange(3))\nplt.show()', '#| canvas: false\n')
    + block('py-exercise', ['label: total'], 'import numpy as np\nfrom scipy import stats\ndef total(values):\n    return int(np.sum(values))\n## TESTS ##\nassert total([1, 2, 3]) == 6')
    + block('math-exercise', ['label: eq'], 'For $3x+2=14$, enter $x=$ _[4].')
    + block('math-exercise', ['label: cn', 'mode: custom', 'vars: x', 'checker: |', '  def check(response, symbols):', '      import numpy as np', '      return {"correct": True, "feedback": "ok"}'], 'Anything: $f(x)=$ ___[].'),
  // the same page without the pyodide-interaktiv cell: what the two exercises share is fetched once as well
  'exercises': '---\ntitle: t\nlang: en\n---\n'
    + block('py-exercise', ['label: total'], 'import numpy as np\ndef total(values):\n    return int(np.sum(values))\n## TESTS ##\nassert total([1, 2, 3]) == 6')
    + block('math-exercise', ['label: cn', 'mode: custom', 'vars: x', 'checker: |', '  def check(response, symbols):', '      import numpy as np', '      return {"correct": True, "feedback": "ok"}'], 'Anything: $f(x)=$ ___[].')
};
const failures = [], results = [];
async function check(name, fn) { try { await fn(); console.log('ok   ' + name); } catch (error) { failures.push(name); console.log('FAIL ' + name + '\n' + (error.stack || error)); } }
const components = {'pyodide-interaktiv': pyi, 'py-exercise': process.env.CTM_PY_EXERCISE_EXTENSION, 'math-exercise': path.join(H.ROOT, '_extensions/math-exercise'),
  'ctm-checkers': process.env.CTM_CHECKERS_EXTENSION, 'ai-feedback': path.join(path.dirname(pyi), 'ai-feedback')};
const cdn = await H.serveCdn();
const dir = H.renderProject(Object.fromEntries(Object.entries(PAGES).map(([name, text]) => [name + '.qmd', text])),
  {components, filters: ['pyodide-interaktiv', 'py-exercise', 'math-exercise']});
H.renderQuarto(dir);
const site = await H.serve(dir);
const browser = await H.launch(cdn);
console.log('browser: chromium ' + browser.version() + '; Pyodide ' + H.VERSION);

const once = async handle => {
  for (const [name, bytes] of Object.entries(H.fetchedPackages(handle.log, packages))) {
    const entry = Object.values(packages).find(p => p.name.toLowerCase().replace(/[-_.]+/g, '-') === name);
    assert.ok(bytes <= (await H.pyodideFile(entry.file_name)).length, name + ' was fetched more than once');
  }
};

await check('pyodide cells, a py-exercise and a math-exercise on one page: the Run waits for its own packages only, the union arrives once', async () => {
  const h = await H.open(browser, site.base, 'mixed.html');
  const t = await H.whenReady(h);
  const atReady = fetched(h);
  results.push({label: 'mixed', ready: t, requests: h.log.requests.length, bytes: H.totalBytes(h.log), packages: atReady.length, packageBytes: H.sum(Object.values(H.fetchedPackages(h.log, packages)))});
  // H1: ready follows pyodide_http, micropip and the pyodide-interaktiv cell's own closure (numpy, matplotlib); scipy (py-exercise)
  // and SymPy (math-exercise) come after that, in the background.
  // The background load starts as soon as stage 2 ends, so a first file of it may be in when the page notices that it is ready;
  // what matters is that scipy and SymPy themselves (a second or more of downloading) are not.
  const own = names(['pyodide_http', 'micropip', 'numpy', 'matplotlib']);
  assert.ok(own.every(name => atReady.includes(name)), 'the cell\'s own packages at ready');
  assert.deepEqual(atReady.filter(name => ['scipy', 'sympy', 'mpmath'].includes(name)), [], 'the other components\' packages are not waited for');
  // the pyodide-interaktiv cell, the py-exercise and both math-exercises are used
  const out = await H.run(h, 1);
  assert.ok(out.images + out.canvases > 0, 'the plot');
  await h.page.evaluate(() => document.querySelector('.py-exercise-check').click());
  await h.page.waitForSelector('.py-exercise-all-passed', {timeout: 120000});
  await h.page.fill('.math-exercise-cell input', '4');
  await h.page.click('.math-check-btn');
  await h.page.waitForSelector('.math-exercise-cell .math-feedback-area .math-fb-ok', {timeout: 120000});
  assert.match(await h.page.evaluate(() => document.querySelector('.math-exercise-cell .math-feedback-area').innerText), /\u2713/, 'the math answer is marked right');
  // the union is there in the end (the background load goes on after the Checks, or the Checks shared it), each file once
  const union = names(['pyodide_http', 'micropip', 'numpy', 'matplotlib', 'scipy', 'sympy']);
  for (let waited = 0; JSON.stringify(fetched(h)) !== JSON.stringify(union); waited += 250) {
    if (waited > 120000) assert.deepEqual(fetched(h), union, 'the page\'s packages did not all arrive');
    await h.page.waitForTimeout(250);
  }
  await h.page.waitForTimeout(500);
  assert.deepEqual(h.log.errors, []);
  await once(h); await h.context.close();
});

await check('a page without a pyodide-interaktiv cell: the exercises\' packages arrive once, in the start stage, before the first Check', async () => {
  const h = await H.open(browser, site.base, 'exercises.html');
  await h.page.waitForSelector('.py-exercise-check');
  await h.page.evaluate(async () => { const py = await MathExerciseRuntime.ensurePyodide(); await py.whenSetup; });
  const atReady = fetched(h);
  results.push({label: 'exercises', ready: h.elapsed(), requests: h.log.requests.length, bytes: H.totalBytes(h.log), packages: atReady.length, packageBytes: H.sum(Object.values(H.fetchedPackages(h.log, packages)))});
  assert.deepEqual(atReady, names(['numpy', 'sympy']));
  await once(h); await h.context.close();
});

await browser.close();
site.server.close(); cdn.server.close();
fs.rmSync(dir, {recursive: true, force: true});
const mb = bytes => (bytes / 1e6).toFixed(2) + ' MB';
console.log('\n' + 'page'.padEnd(12) + 'requests'.padStart(9) + 'all bytes'.padStart(12) + 'packages'.padStart(10) + 'pkg bytes'.padStart(12) + 'ready'.padStart(9));
for (const r of results) console.log(r.label.padEnd(12) + String(r.requests).padStart(9) + mb(r.bytes).padStart(12) + String(r.packages).padStart(10) + mb(r.packageBytes).padStart(12) + (r.ready + ' ms').padStart(9));
if (failures.length) { console.log('\nFailed: ' + failures.join('; ')); process.exit(1); }
