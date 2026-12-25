// PDF, Word, EPUB and other formats without the page's scripts print the question with room for the answers. The answers, the checker
// and the options of a cell are in none of them.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { install, renderEnv } from './helpers/ctm-libs.mjs';

const quarto = process.env.QUARTO_BIN || 'quarto';
const skip = spawnSync(quarto, ['--version']).status === 0 ? false : 'Quarto required';
const extension = fileURLToPath(new URL('../_extensions/math-exercise', import.meta.url));
const cell = (lines, open = '{.math-exercise}') => ['```' + open, ...lines, '```'].join('\n');

const page = [
  cell(['#| label: fields', '#| caption: A *sum* with $x^2$', '#| reject: SECRET1', '#| mode: custom', '#| checker: |', '#|   def check(response, symbols):',
    '#|       return SECRET2', 'What is $6\\cdot7$? _[SECRET3], it costs \\$5 and a<b.', 'Next line __[SECRET4]', '', 'New paragraph ___[SECRET5]'], '{.math-exercise #first}'),
  cell(['vec[SECRET6, f(1,2)] and mat[1, SECRET7; 3, 4] and mat{name=SECRET8, rows=2, cols=3}']),
  cell(['#| vecdir: row', '#| initial-values: ["40", "", "7"]', 'Old form _[SECRET9] vec[SECRET10, 1]'], '{math-exercise}'),
  cell(['Order these.', '::: {.parsons #proof}', '- SECRET11: Let $n=2k$,', '  so it goes on.', '- b: Then $n^2=4k^2$.', ':::', '#| answer: [SECRET11, b]', 'Text below.']),
  cell(['::: {.parsons #match columns="Function|$f\'$" rows="2" index="|1|2"}', '- a: $x^2$', '- b: $2x$', ':::', '#| answer: {Function: [a], SECRET12: [b]}']),
  cell(['Solve.', '::: {.equiv #solve}', 'x^2 = 4', ':::', '#| answer: |', '#|   x^2 = 4', '#|   x = SECRET13']),
  cell(['mat{name=A, rows=2, cols=2}, then _[SECRET16]_[SECRET17]', '#| initial-values: ["1", "2", "3", "", "", "START"]', '#| reject:', '#|   - SECRET18']),
  cell(['Order.', '::: {.parsons #heads header="First to last" available-header="Events"}', '- a: One', '- b: Two', ':::', '#| answer: [a, b]']),
  cell(['#| pool: true', 'First task _[SECRET14]', '---', 'Second task _[SECRET15]']),
].join('\n\n');

function project(run) {
  const dir = mkdtempSync(join(tmpdir(), 'math-print-'));
  cpSync(extension, join(dir, '_extensions/math-exercise'), { recursive: true });
  install(dir);
  return Promise.resolve(run(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}
function render(dir, name, format, text, front = [], env = renderEnv, filters = '[math-exercise]') {
  writeFileSync(join(dir, name + '.qmd'), ['---', 'title: Page', 'filters: ' + filters, ...front, '---', '', text, ''].join('\n'));
  return new Promise(resolve => {
    const child = spawn(quarto, ['render', name + '.qmd', '--to', format], { cwd: dir, env, timeout: 120000 });
    let log = '';
    child.stdout.on('data', data => { log += data; });
    child.stderr.on('data', data => { log += data; });
    child.on('close', status => resolve({ status, log }));
  });
}
const blank = n => '\\_'.repeat(n);

test('every kind of question is printed with room for the answers', { skip }, () => project(async dir => {
  const result = await render(dir, 'page', 'gfm', page);
  assert.equal(result.status, 0, result.log);
  const text = readFileSync(join(dir, 'page.md'), 'utf8').replace(/\s*\n(?=\S)/g, '\n');
  assert.doesNotMatch(text, /SECRET|#\||checker|math-exercise/);
  for (const expected of [
    '<div id="first">', '**A *sum* with $x^2$**', `What is $6\\cdot7$? ${blank(10)}, it costs \\$5 and a\\<b.`, `Next line ${blank(20)}`,
    `New paragraph ${blank(25)}`, 'Order these.', `- ${blank(4)} Let $n=2k$, so it goes on.`, `- ${blank(4)} Then $n^2=4k^2$.`, 'Text below.',
    '- $x^2$', '- $2x$', 'Solve.', '`x^2 = 4`', `First task ${blank(10)}`, `\`1, 2; 3, …\` ${blank(20)}, then`, `${blank(10)} \`START\` ${blank(10)}`, '**First to last**', '**Events**',
    '<div id="fields-question">', `Old form \`40\` ${blank(10)}`, '`…, 7`',
  ]) assert.ok(text.includes(expected), expected + '\n' + text);
  assert.doesNotMatch(text, /Second task/);
  assert.match(result.log, /a line that starts with `#\|` is not an option/);
  assert.match(text, /\|\s+\| Function\s+\| \$f'\$\s+\|\n\|[-|]+\|\n\| 1 +\| (\\_){10} .*\n\| 2 /);
  // The page shows the size of a vector and a matrix as well, but not that of a resizable matrix.
  const cells = [...text.matchAll(/\\begin\{bmatrix\}(.*?)\\end\{bmatrix\}/g)].map(m => m[1].split('\\\\').map(row => row.split('&').length));
  assert.deepEqual(cells, [[1, 1], [2, 2], [2]]);
  assert.ok(text.includes(`and ${blank(20)}`), text);
}));

test('no answer is in a LaTeX, Word, EPUB or notebook file', { skip }, () => project(async dir => {
  const formats = [['latex', 'tex'], ['docx', 'docx'], ['epub', 'epub'], ['ipynb', 'ipynb']];
  for (let i = 0; i < formats.length; i += 2) {
    await Promise.all(formats.slice(i, i + 2).map(async ([format, end]) => {
      const result = await render(dir, format + '-page', format, page);
      assert.equal(result.status, 0, result.log);
      const file = join(dir, `${format}-page.${end}`);
      const zip = end === 'docx' || end === 'epub';
      const text = zip ? spawnSync('python3', ['-c', 'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nsys.stdout.reconfigure(encoding="utf-8")\n'
        + 'print("".join(z.read(n).decode("utf-8","replace") for n in z.namelist() if n.endswith(("xml","html"))))', file], { encoding: 'utf8' }).stdout : readFileSync(file, 'utf8');
      assert.match(text, /New paragraph/, format);
      assert.doesNotMatch(text, /SECRET/, format);
    }));
  }
}));

test('ids, bare environments and wide matrices do not stop a LaTeX or Word file', { skip }, () => project(async dir => {
  const text = [
    ...['exr-one', 'thm-one', 'lst-one'].map(id => cell(['#| caption: Title', '#| label: ' + id + '-label', 'One _[SECRET]', '', 'Two'], `{.math-exercise #${id}}`)),
    cell(['Solve.', '\\begin{align}', 'x + y &= 3 \\\\', 'x - y &= 1', '\\end{align}', '$x =$ _[SECRET]', '\\begin{split}', 'a &= b', '\\end{split}']),
    cell(['mat[' + Array(11).fill('SECRET').join(',') + ']']),
  ].join('\n\n');
  const [latex, docx] = await Promise.all(['latex', 'docx'].map(format => render(dir, 'stop-' + format, format, text)));
  assert.equal(latex.status, 0, latex.log);
  assert.equal(docx.status, 0, docx.log);
  const tex = readFileSync(join(dir, 'stop-latex.tex'), 'utf8');
  assert.doesNotMatch(tex, /SECRET|\\\[\s*\\begin\{align\}|\{split\}/);
  assert.match(tex, /\\begin\{align\}/);
  assert.match(tex, /\\begin\{array\}\{c{11}\}/);
}));

test('an opening line that is no exercise stops the render instead of showing the answers', { skip }, () => project(async dir => {
  const openings = ['{math-exercise #first}', '{math-exercise .foo a="b"}'];
  const results = await Promise.all(openings.map((open, i) => render(dir, 'open' + i, 'gfm', cell(['What? _[SECRET]'], open))));
  for (const result of results) {
    assert.notEqual(result.status, 0);
    assert.match(result.log, /is not an exercise/);
  }
  const fine = await render(dir, 'fine', 'gfm', 'Write `{math-exercise #first}` or `{.math-exercise}`.');
  assert.equal(fine.status, 0, fine.log);
}));

const generated = cell(['#| label: generated', '#| variables: |', '#|   a = pick([2, 4])', '#| field-labels: Answer', '#| note: a={#a#}',
  'Find $1 + {@a@}$: _[{@a+1@}]', '#| solution', 'SECRET', '#| lang: nb', 'Finn $1 + {@a@}$: _[{@a+1@}]', '#| solution', 'SECRET']);
test('a generated exercise prints its first variant, in the language and with the approval of the page', { skip }, () => project(async dir => {
  const front = approval => ['lang: nb', 'ctm-assessment: {variants: {approval: ' + approval + '}}'];
  const env = { ...renderEnv, CTM_VARIANTS: '' };
  const printed = await render(dir, 'optional', 'gfm', generated, front('optional'), env);
  assert.equal(printed.status, 0, printed.log);
  const page = readFileSync(join(dir, 'optional.md'), 'utf8');
  assert.match(page, /\*\*[^*]+\*\*\s+Finn/);
  assert.match(page, /Finn \$1 \+ \{?[24]\}?\$: (\\_){10}/);
  assert.doesNotMatch(page, /SECRET|\{@|variables/);
  const refused = await render(dir, 'required', 'gfm', generated, front('required'), env);
  assert.notEqual(refused.status, 0);
}));

test('a page that sets one key keeps the approval that the project sets', { skip }, () => project(async dir => {
  // In Quarto's metadata the page's `ctm-assessment:` replaces the project's.
  writeFileSync(join(dir, '_quarto.yml'), 'ctm-assessment: {variants: {approval: optional}}\n');
  const result = await render(dir, 'key', 'gfm', generated, ['ctm-assessment: {lang: de}'], { ...renderEnv, CTM_VARIANTS: '' });
  assert.equal(result.status, 0, result.log);
  assert.match(readFileSync(join(dir, 'key.md'), 'utf8'), /Find|Finn/);
  writeFileSync(join(dir, '_quarto.yml'), 'ctm-assessment: {variants: {approval: optionel}}\n');
  const misspelt = await render(dir, 'key', 'gfm', generated, [], { ...renderEnv, CTM_VARIANTS: '' });
  assert.notEqual(misspelt.status, 0);
  assert.match(misspelt.log, /variants\.approval must be required, optional or agent/);
}));

test('a misspelt setting or option gives the warnings of a web page, and stops a strict render', { skip }, () => project(async dir => {
  const text = cell(['#| label: one', '#| hnt: Think.', 'What is $6\\cdot7$? _[42]']);
  const loose = await render(dir, 'loose', 'gfm', text, ['math-exercise:', '  feedbak: false']);
  assert.equal(loose.status, 0, loose.log);
  assert.match(loose.log, /unknown option feedbak/);
  assert.match(loose.log, /math-exercise: one: `#\| hnt` is not an option of math-exercise/);
  const strict = await render(dir, 'strict', 'gfm', text, ['ctm-assessment:', '  strict: true'], renderEnv, '[math-exercise, _extensions/ctm-libs/ctm-libs-end.lua]');
  assert.notEqual(strict.status, 0, strict.log);
  assert.match(strict.log, /strict: true stops the render/);
}));

test('checked choice options stop both HTML and worksheet builds', {skip}, () => project(async dir => {
  const text = cell(['#| label: mistake', 'Which is right?', '', '- [x] The answer']);
  for (const format of ['html', 'gfm']) {
    const result = await render(dir, 'choice-mistake', format, text);
    assert.notEqual(result.status, 0, result.log);
    assert.match(result.log, /- \[x\] The answer[^\n]+\{\.choice-exercise\}/);
  }
}));

test('an inline code span with TeX delimiters stays code in print', {skip}, () => project(async dir => {
  const result = await render(dir, 'literal', 'gfm', cell(['Enter _[2]. The code is `\\(x\\)`.']));
  assert.equal(result.status, 0, result.log);
  assert.match(readFileSync(join(dir, 'literal.md'), 'utf8'), /`\\\(x\\\)`/);
}));

test('a question paragraph supplies the listing teaser before a solution', {skip}, () => project(async dir => {
  writeFileSync(join(dir, 'index.qmd'), '---\ntitle: Index\nlisting: {contents: exercise.qmd}\n---\n');
  writeFileSync(join(dir, '_quarto.yml'), 'project: {type: website}\nfilters: [ctm-libs, math-exercise]\n');
  writeFileSync(join(dir, 'exercise.qmd'), '---\ntitle: Lesson\n---\n\n' +
    cell(['#| label: sums', 'Find the sum. _[5]']) + '\n\n::: {.solution}\nSOLUTION_MARKER\n:::\n');
  const r = spawnSync(quarto, ['render'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 120000});
  assert.equal(r.status, 0, r.stderr);
  const index = readFileSync(join(dir, '_site/index.html'), 'utf8');
  assert.match(index, /Find the sum\./);
  assert.doesNotMatch(index, /SOLUTION_MARKER/);
}));

test('requesting similar problems for a drag-and-drop exercise warns and leaves the button out', {skip}, () => project(async dir => {
  const body = cell(['#| label: order', '#| similar: true', '#| answer: [a, b]',
    'Order these.', '::: {.parsons #steps}', '- a: A first step', '- b: A second step', ':::']);
  const r = await render(dir, 'no-similar', 'html', body, ['math-exercise: {feedback: true}']);
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /order: similar problems are unavailable for drag-and-drop and reasoning exercises/);
  assert.doesNotMatch(readFileSync(join(dir, 'no-similar.html'), 'utf8'), /data-similar="true"|math-similar-toggle/);
}));
