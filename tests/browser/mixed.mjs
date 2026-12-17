// Real mixed page: notebook context, fresh programming checks, private math graders.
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
    + cellIn('import numpy as np\nimport matplotlib.pyplot as plt\nnotebook_value = 17\nplt.plot(np.arange(3))\nplt.show()', '#| canvas: false\n')
    + block('py-exercise', ['label: total'], 'import numpy as np\nfrom scipy import stats\ndef total(values):\n    return int(np.sum(values))\n## TESTS ##\nassert total([1, 2, 3]) == 6')
    + block('math-exercise', ['label: eq'], 'For $3x+2=14$, enter $x=$ _[4].')
    + block('math-exercise', ['label: cn', 'mode: custom', 'vars: x', 'checker: |', '  def check(response, symbols):', '      import numpy as np', '      from pathlib import Path', '      marker = Path("/tmp/math-check-scratch")', '      fresh = not marker.exists()', '      marker.write_text("ordinary scratch data")', '      return {"correct": fresh, "feedback": "ok"}'], 'Anything: $f(x)=$ ___[].'),
  // the same page without the pyodide-interaktiv cell: what the two exercises share is fetched once as well
  'exercises': '---\ntitle: t\nlang: en\n---\n'
    + block('py-exercise', ['label: total'], 'import numpy as np\ndef total(values):\n    return int(np.sum(values))\n## TESTS ##\nassert total([1, 2, 3]) == 6')
    + block('math-exercise', ['label: cn', 'mode: custom', 'vars: x', 'checker: |', '  def check(response, symbols):', '      import numpy as np', '      from pathlib import Path', '      marker = Path("/tmp/math-check-scratch")', '      fresh = not marker.exists()', '      marker.write_text("ordinary scratch data")', '      return {"correct": fresh, "feedback": "ok"}'], 'Anything: $f(x)=$ ___[].')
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

await check('mixed page: notebook variables survive both kinds of exercise, and custom math checks start fresh', async () => {
  const h = await H.open(browser, site.base, 'mixed.html');
  const t = await H.whenReady(h);
  const atReady = fetched(h);
  results.push({label: 'mixed', ready: t, requests: h.log.requests.length, bytes: H.totalBytes(h.log), packages: atReady.length, packageBytes: H.sum(Object.values(H.fetchedPackages(h.log, packages)))});
  const own = names(['pyodide_http', 'micropip', 'numpy', 'matplotlib']);
  assert.ok(own.every(name => atReady.includes(name)), 'the notebook package closure is loaded');
  // the pyodide-interaktiv cell, the py-exercise and both math-exercises are used
  const out = await H.run(h, 1);
  await h.page.evaluate(() => { window.originalNotebook = mainPyodide; });
  assert.ok(out.images + out.canvases > 0, 'the plot');
  await h.page.evaluate(() => document.querySelector('.py-exercise-check').click());
  await h.page.waitForSelector('.py-exercise-all-passed', {timeout: 120000});
  await h.page.fill('.math-exercise-cell input', '4');
  await h.page.click('.math-check-btn');
  await h.page.waitForSelector('.math-exercise-cell .math-feedback-area .math-fb-ok', {timeout: 120000});
  assert.match(await h.page.evaluate(() => document.querySelector('.math-exercise-cell .math-feedback-area').innerText), /\u2713/, 'the math answer is marked right');
  assert.equal(await h.page.evaluate(() => mainPyodide.runPythonAsync('notebook_value')), 17);
  const custom = h.page.locator('.math-exercise-cell').nth(1);
  for (const value of ['1','2']) {
    await custom.locator('input,textarea').fill(value);
    await custom.locator('.math-check-btn').click();
    await custom.locator('.math-fb-ok').waitFor({timeout:120000});
  }
  assert.equal(await h.page.evaluate(() => mainPyodide === window.originalNotebook), true);
  assert.equal(await h.page.evaluate(() => mainPyodide.runPythonAsync('notebook_value')), 17);
  assert.deepEqual(h.log.errors, []);
  await h.context.close();
});

await check('exercise-only page: neither exercise publishes a notebook worker', async () => {
  const h = await H.open(browser, site.base, 'exercises.html');
  await h.page.waitForSelector('.py-exercise-check');
  await h.page.click('.py-exercise-check');
  await h.page.waitForSelector('.py-exercise-all-passed', {timeout:120000});
  await h.page.fill('.math-exercise-cell input, .math-exercise-cell textarea','1');
  await h.page.click('.math-check-btn');
  await h.page.waitForSelector('.math-fb-ok', {timeout:120000});
  assert.equal(await h.page.evaluate(() => typeof globalThis.mainPyodide), 'undefined');
  assert.deepEqual(h.log.errors, []);
  await h.context.close();
});

await browser.close();
site.server.close(); cdn.server.close();
fs.rmSync(dir, {recursive: true, force: true});
const mb = bytes => (bytes / 1e6).toFixed(2) + ' MB';
console.log('\n' + 'page'.padEnd(12) + 'requests'.padStart(9) + 'all bytes'.padStart(12) + 'packages'.padStart(10) + 'pkg bytes'.padStart(12) + 'ready'.padStart(9));
for (const r of results) console.log(r.label.padEnd(12) + String(r.requests).padStart(9) + mb(r.bytes).padStart(12) + String(r.packages).padStart(10) + mb(r.packageBytes).padStart(12) + (r.ready + ' ms').padStart(9));
if (failures.length) { console.log('\nFailed: ' + failures.join('; ')); process.exit(1); }
