// Private normal grader warm-up and fresh custom graders in real Chromium/Pyodide.
// Custom packages are loaded on Check, not in the notebook or normal grader.
//
//   CTM_LIBS_EXTENSION=<ctm-libs>/_extensions/ctm-libs CTM_CHECKERS_EXTENSION=<ctm-checkers extension folder> \
//     node tests/browser/preload.mjs [name ...]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as H from './preload-harness.mjs';

for (const name of ['CTM_LIBS_EXTENSION', 'CTM_CHECKERS_EXTENSION']) if (!process.env[name]) throw new Error(name + ' is not set (see the top of this file)');
// Review builds name a ctm-libs with the page's package list; the pinned ctm-libs of the main branch may not have it yet.
if (!fs.existsSync(path.join(H.LIBS, 'lua/python.lua'))) { console.log('skipped: this ctm-libs has no page package list (ctm.python, API level 4)'); process.exit(0); }
const only = process.argv.slice(2);
const packages = await H.lockPackages();
const names = list => Object.keys(H.closure(packages, list)).sort();
const fetched = handle => Object.keys(H.fetchedPackages(handle.log, packages)).sort();

const exercise = (options, body) => '\n' + H.fence + '{math-exercise}\n' + options.map(line => '#| ' + line + '\n').join('') + body + '\n' + H.fence + '\n';
const header = '---\ntitle: t\nlang: en\n---\n';
const PAGES = {
  'equivalent': header + exercise(['label: eq'], 'For $3x+2=14$, enter $x=$ _[4].'),
  'custom-numpy': header + exercise(['label: cn', 'mode: custom', 'vars: x',
    'checker: |', '  def check(response, symbols):', '      import numpy as np', '      return {"correct": float(np.sum([1, 2])) == 3.0, "feedback": "no"}'], 'Enter anything: $f(x)=$ ___[].'),
  'packages': header + exercise(['label: pk', 'mode: custom', 'vars: x', 'packages: networkx',
    'checker: |', '  def check(response, symbols):', '      return {"correct": True, "feedback": "ok"}'], 'Enter anything: $f(x)=$ ___[].'),
  'parsons': header + exercise(['label: pa'], 'Put the steps in order.\n\n::: {.parsons #proof}\n- a: First.\n- b: Then.\n:::\n#| answer: [a, b]')
};
const failures = [];
const results = [];
async function check(name, fn) {
  if (only.length && !only.some(o => name.startsWith(o))) return;
  try { await fn(); console.log('ok   ' + name); } catch (error) { failures.push(name); console.log('FAIL ' + name + '\n' + (error.stack || error)); }
}

const cdn = await H.serveCdn();
const dir = H.renderProject(Object.fromEntries(Object.entries(PAGES).map(([name, text]) => [name + '.qmd', text])),
  {components: {'math-exercise': path.join(H.ROOT, '_extensions/math-exercise'), 'ctm-checkers': process.env.CTM_CHECKERS_EXTENSION}, filters: ['math-exercise']});
H.renderQuarto(dir);
const site = await H.serve(dir);
const browser = await H.launch(cdn);
console.log('browser: chromium ' + browser.version() + '; Pyodide ' + H.VERSION);

// The page until the worker's start stage is over.
async function started(name) {
  const handle = await H.open(browser, site.base, name + '.html');
  await handle.page.waitForSelector('.math-exercise-cell');
  // Only ordinary exercises warm a grader at page load. Wait for its SymPy download.
  if (name === 'equivalent') {
    for (let i=0; !fetched(handle).includes('sympy') && i<480; i++) await handle.page.waitForTimeout(250);
    assert.ok(fetched(handle).includes('sympy'));
    await handle.page.waitForTimeout(1000);
  }
  assert.equal(await handle.page.evaluate(() => typeof globalThis.mainPyodide), 'undefined',
    'math-exercise must not publish a notebook worker');
  handle.ready = handle.elapsed();
  handle.atStart = fetched(handle);
  results.push({label: name, ready: handle.ready, requests: handle.log.requests.length, bytes: H.totalBytes(handle.log),
    packages: handle.atStart.length, packageBytes: H.sum(Object.values(H.fetchedPackages(handle.log, packages)))});
  return handle;
}
const packageRequests = (handle, from) => handle.log.requests.slice(from).filter(r => Object.values(packages).some(p => p.file_name === r.name)).map(r => r.name);
const once = async handle => {
  for (const [name, bytes] of Object.entries(H.fetchedPackages(handle.log, packages))) {
    const entry = Object.values(packages).find(p => p.name.toLowerCase().replace(/[-_.]+/g, '-') === name);
    assert.ok(bytes <= (await H.pyodideFile(entry.file_name)).length, name + ' was fetched more than once');
  }
};
// Type an answer into the first field and press Check; resolves with the exercise's feedback text
// once the exercise says the answer is right (a wrong answer or an error never shows math-fb-ok).
async function answer(handle, text) {
  const at = handle.log.requests.length;
  await handle.page.fill('.math-exercise-cell textarea.math-input, .math-exercise-cell input[type=text], .math-exercise-cell .math-input input, .math-exercise-cell input', text);
  await handle.page.click('.math-check-btn');
  await handle.page.waitForSelector('.math-exercise-cell .math-feedback-area .math-fb-ok', {timeout: 120000});
  await handle.page.waitForTimeout(300);
  return {late: packageRequests(handle, at), text: await handle.page.evaluate(() => document.querySelector('.math-exercise-cell .math-feedback-area').innerText)};
}

await check('an exercise graded with SymPy: SymPy arrives in the start stage, before the first Check; the Check fetches nothing', async () => {
  const h = await started('equivalent');
  assert.deepEqual(h.atStart, names(['sympy']));
  const out = await answer(h, '4');
  assert.match(out.text, /\u2713/, 'x = 4 is the right answer of 3x+2=14: ' + out.text);
  assert.ok(out.late.every(name => !name.toLowerCase().includes('sympy')), 'no second SymPy download');
  assert.deepEqual(h.log.errors, []);
  await once(h); await h.context.close();
});

await check('a custom checker loads its imported numpy package in a fresh worker', async () => {
  const h = await started('custom-numpy');
  assert.deepEqual(h.atStart, []);
  await answer(h, '1');
  assert.deepEqual(fetched(h), names(['sympy', 'numpy']));
  await answer(h, '2');
  assert.deepEqual(h.log.errors, []);
  await h.context.close();
});

await check('the exercise packages option is loaded in its custom worker', async () => {
  const h = await started('packages');
  assert.deepEqual(h.atStart, []);
  await answer(h, '1');
  assert.deepEqual(fetched(h), names(['sympy', 'networkx']));
  assert.deepEqual(h.log.errors, []);
  await h.context.close();
});

await check('a drag-and-drop exercise does not preload SymPy', async () => {
  const h = await started('parsons');
  await h.page.waitForTimeout(1000);
  assert.deepEqual(fetched(h), []);
  await h.context.close();
});

await browser.close();
site.server.close(); cdn.server.close();
fs.rmSync(dir, {recursive: true, force: true});
const mb = bytes => (bytes / 1e6).toFixed(2) + ' MB';
console.log('\n' + 'page'.padEnd(16) + 'requests'.padStart(9) + 'all bytes'.padStart(12) + 'packages'.padStart(10) + 'pkg bytes'.padStart(12) + 'ready'.padStart(9));
for (const r of results) console.log(r.label.padEnd(16) + String(r.requests).padStart(9) + mb(r.bytes).padStart(12) + String(r.packages).padStart(10) + mb(r.packageBytes).padStart(12) + (r.ready + ' ms').padStart(9));
if (failures.length) { console.log('\nFailed: ' + failures.join('; ')); process.exit(1); }
