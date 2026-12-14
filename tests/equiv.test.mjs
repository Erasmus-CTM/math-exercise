// Equivalence reasoning cells (docs/equiv.md): what the Lua filter builds from `::: {.equiv #id}`, the sources it refuses at build time, and
// that a page without such a cell carries nothing of the runtime.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { install, renderEnv } from './helpers/ctm-libs.mjs';
import { ctmStack, install as installStack, skipReason } from './helpers/ctm-stack.mjs';

const fence = String.fromCharCode(96).repeat(3);
const unescape = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const cell = (body, options = ['#| label: solve']) => [fence + '{math-exercise}', ...options, body, fence].join('\n');
const GOOD = ['Solve it.', '', '::: {.equiv #s}', 'x^2-1=0', ':::', '#| answer: |', '#|   x^2-1=0', '#|   (x-1)*(x+1)=0', '#|   x=1 or x=-1'].join('\n');

function render(sources, { stack = true, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'math-equiv-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), { recursive: true });
    install(dir);
    if (stack && ctmStack) installStack(dir);
    return Object.entries(sources).map(([name, text]) => {
      writeFileSync(join(dir, name + '.qmd'), '---\nformat: html\nfilters: [math-exercise]\n---\n\n' + text + '\n');
      const result = spawnSync(process.env.QUARTO || 'quarto', ['render', name + '.qmd'], { cwd: dir, env: { ...renderEnv, ...env }, encoding: 'utf8', timeout: 420000 });
      let html = '';
      try { html = readFileSync(join(dir, name + '.html'), 'utf8'); } catch (e) { /* a refused source writes none */ }
      let libs = [];
      try { libs = readdirSync(join(dir, name + '_files', 'libs', 'quarto-contrib')); } catch (e) { /* none */ }
      return { name, status: result.status, output: result.stdout + result.stderr, html, libs };
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const refused = (result, pattern) => {
  assert.notEqual(result.status, 0, result.name + ' should stop the build');
  assert.match(result.output, pattern, result.name);
};

test('the Lua notation: refusals at build time, before anything of the runtime is needed', () => {
  const sources = {
    noanswer: cell('Solve.\n\n::: {.equiv #s}\nx=1\n:::'),
    noid: cell('Solve.\n\n::: {.equiv}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    unknown: cell('Solve.\n\n::: {.equiv #s fancy=true}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    badbool: cell('Solve.\n\n::: {.equiv #s comments=yes}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    badint: cell('Solve.\n\n::: {.equiv #s insertstars=9}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    badalign: cell('Solve.\n\n::: {.equiv #s align=middle}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    two: cell('Solve.\n\n::: {.equiv #a}\nx=1\n:::\n\n::: {.equiv #b}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    // with variables the options come first, as that syntax needs them
    variables: cell('Solve.\n\n::: {.equiv #s}\nx=1\n:::', ['#| label: solve', '#| variables: |', '#|   a: 1', '#| answer: |', '#|   x=1']),
    pool: cell(GOOD + '\n#| pool: true'),
    partial: cell(GOOD + '\n#| partial-credit: true'),
    checker: cell(GOOD + '\n#| checker: |\n#|   True'),
    mode: cell(GOOD + '\n#| mode: equivalent'),
    unclosed: cell('Solve.\n\n::: {.equiv #s}\nx=1\n#| answer: |\n#|   x=1'),
    toolong: cell('Solve.\n\n::: {.equiv #s}\nx=1\n:::\n#| answer: |\n' + Array.from({length: 201}, (_, i) => '#|   x=' + i).join('\n')),
    longline: cell('Solve.\n\n::: {.equiv #s}\nx=1\n:::\n#| answer: |\n#|   x=' + '1+'.repeat(300) + '1'),
    fields: cell('Solve $y$ too: _[ ]\n\n::: {.equiv #s}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    allowempty: cell('Solve.\n\n::: {.equiv #s allowempty=true}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    minlines: cell('Solve.\n\n::: {.equiv #s minlines=21}\nx=1\n:::\n#| answer: |\n#|   x=1'),
    badfinal: cell('Solve.\n\n::: {.equiv #s final=value}\nx=1\n:::\n#| answer: |\n#|   x=1'),
  };
  const results = render(sources);
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  refused(by.noanswer, /needs the model answer/);
  refused(by.noid, /needs an id/);
  refused(by.unknown, /unknown attribute fancy/);
  refused(by.badbool, /comments must be true or false/);
  refused(by.badint, /insertstars must be a whole number from 0 to 5/);
  refused(by.badalign, /align must be left or right/);
  refused(by.two, /one equiv input/);
  refused(by.variables, /does not combine with the option variables/);
  refused(by.pool, /does not combine with a pool/);
  refused(by.partial, /does not combine with partial-credit/);
  refused(by.checker, /does not combine with the option checker/);
  refused(by.mode, /has mode equiv, not equivalent/);
  refused(by.unclosed, /not closed/);
  refused(by.toolong, /more than 200 lines/);
  refused(by.longline, /longer than 500 characters/);
  refused(by.fields, /does not combine with answer fields/);
  refused(by.allowempty, /allowempty is not an option of a cell/);
  refused(by.minlines, /minlines must be a whole number from 0 to 20/);
  refused(by.badfinal, /final must be form, equiv or none, not value/);
});

test('a cell builds its host, its data and the dependency of the runtime, and only on a page that has one', { skip: skipReason }, () => {
  const [page, plain, legacy, strict] = render({
    page: cell(GOOD.replace('{.equiv #s}', '{.equiv #s firstline=true comments=true assume_pos=true insertstars=2 align=right monospace=true final=equiv}')
      .replace('x=1 or x=-1', 'x=1 or x=-1\n#|   "end"')),
    plain: cell('What is $1+1$?\n#| answer: 2\n#| mode: equivalent'),
    // final: the older spellings are the new ones (false is none, true is form), and a cell that does not say leaves the check of the last line to the default
    legacy: cell(GOOD.replace('{.equiv #s}', '{.equiv #s final=false}')),
    strict: cell(GOOD.replace('{.equiv #s}', '{.equiv #s final=true}')),
  });
  const optionsOf = result => JSON.parse(unescape(/data-equiv="([^"]*)"/.exec(result.html)[1])).inputs[0].options;
  assert.equal(legacy.status, 0, legacy.output);
  assert.deepEqual([optionsOf(legacy), optionsOf(strict)], [{ final: 'none' }, { final: 'form' }]);
  assert.equal(page.status, 0, page.output);
  const html = page.html.replace(/&quot;/g, '"');
  assert.match(html, /data-mode="equiv"/);
  assert.match(html, /<div class="math-equiv" id="math-exercise-1-equiv-s" data-equiv-name="s"><ol class="math-equiv-static"><li><code>x\^2-1=0<\/code><\/li>/);
  const data = JSON.parse(unescape(/data-equiv="([^"]*)"/.exec(page.html)[1]));
  assert.equal(data.inputs.length, 1);
  assert.deepEqual(data.inputs[0].answer, ['x^2-1=0', '(x-1)*(x+1)=0', 'x=1 or x=-1', '"end"']);
  assert.deepEqual(data.inputs[0].initial, ['x^2-1=0']);
  assert.deepEqual(data.inputs[0].options, { assumepos: true, comments: true, final: 'equiv', firstline: true, insertstars: 2 });
  assert.equal(data.inputs[0].align, 'right');
  assert.equal(data.inputs[0].monospace, true);
  assert.match(data.packageHash, /^[a-f0-9]{64}$/);
  // the folder of the dependency is named after the version of ctm-stack (its _extension.yml), not after the version of ctm-libs
  const stackVersion = /^version:\s*(\S+)/m.exec(readFileSync(join(ctmStack, '_extension.yml'), 'utf8'))[1];
  assert.ok(page.libs.includes('ctm-stack-equiv-' + stackVersion), page.libs.join());
  assert.ok(page.libs.some(name => name.startsWith('ctm-equiv-input')));
  assert.ok(page.libs.some(name => name.startsWith('ctm-checkers-stack')));
  // the Check button has no legend of the Python syntax, and the text of the page holds no answer key outside the cell's data
  assert.match(html, /<button type="button" class="btn btn-light math-legend-btn" hidden(="")?>/);
  // a page without an equiv cell: nothing of the runtime, the widget or the STACK admission
  assert.equal(plain.status, 0, plain.output);
  assert.ok(!plain.libs.some(name => /ctm-stack|ctm-equiv|ctm-checkers-stack/.test(name)), plain.libs.join());
  assert.doesNotMatch(plain.html, /equiv-client|data-equiv=/);
});

test('a page whose ctm-stack is missing says what to install', () => {
  const [page] = render({ page: cell(GOOD) }, { stack: false });
  refused(page, /needs ctm-stack/);
});

test('the model answer and the lines filled in beforehand are read at build time by the admission of the learner\'s lines', { skip: skipReason }, () => {
  const model = lines => ['Solve it.', '', '::: {.equiv #s}', 'x^2-1=0', ':::', '#| answer: |', ...lines.map(line => '#|   ' + line)].join('\n');
  const results = render({
    string: cell(model(['x^2-1=0', 'x+"q"=0'])),
    scientific: cell(model(['x^2-1=0', 'x=1e10'])),
    letAfterEquals: cell(model(['x^2-1=0', '= let x=1'])),
    prefilled: cell(['Solve it.', '', '::: {.equiv #s}', 'x^2-1=0', 'x=', ':::', '#| answer: |', '#|   x^2-1=0', '#|   x=1'].join('\n')),
    good: cell(GOOD),
  });
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  refused(by.string, /the model answer, line 2 `x\+"q"=0`: A text in quotes is a comment/);
  refused(by.scientific, /the model answer, line 2 `x=1e10`: Forbidden function: displaysci/);
  refused(by.letAfterEquals, /the model answer, line 2 `= let x=1`/);
  refused(by.prefilled, /the lines filled in beforehand, line 2 `x=`/);
  assert.equal(by.good.status, 0, by.good.output);
});

test('a build without node stops and says what to install: a model answer that was not read is not a checked one', { skip: skipReason }, () => {
  const [page] = render({ page: cell(GOOD) }, { env: { MATH_EXERCISE_NODE: '/nonexistent/node', CTM_STACK_NODE: '/nonexistent/node' } });
  refused(page, /node could not run, so the model answer of .* could not be checked at build time.*needs node 20 or later when the page is built.*MATH_EXERCISE_NODE/s);
  assert.equal(page.html, '', 'no page is written');
});

// The model answer at the build: STACK's validation of its lines and the model answer graded against itself (full marks)
const model = (lines, attributes = '') => cell(['Solve it.', '', '::: {.equiv #s' + attributes + '}', lines[0], ':::', '#| answer: |', ...lines.map(line => '#|   ' + line)].join('\n'), ['#| label: solve']);

test('a model answer that STACK does not take as input, or that cannot have full marks against itself, stops the build with the reason', { skip: skipReason }, () => {
  const stopped = {
    system: ['[x+y=3,x-y=1]', '[x=2,y=1]'],
    norealsolution: ['x^2=-1', 'false'],
    repeats: ['x^2=9', 'x^2=9'],
    mixed: ['x^2-1=0', '= (x-1)*(x+1)', 'x=1'],
    text: ['x^2=9', 'x=ascii(51)'],
  };
  // every cell of a page is checked, not the first only: the good cell comes first, the bad one after it
  const named = (label, lines) => model(lines).replace('#| label: solve', '#| label: ' + label);
  const results = render({...Object.fromEntries(Object.entries(stopped).map(([name, lines]) => [name, model(lines)])),
    second: named('first-cell', ['x^2=9', 'x=3 or x=-3']) + '\n\n' + named('second-cell', ['x^2=-1', 'false'])});
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  refused(by.system, /does not take the model answer as input.*Lists are not allowed when reasoning by equivalence/s);
  refused(by.norealsolution, /the model answer graded against itself does not have full marks: a step does not follow/);
  refused(by.repeats, /does not have full marks: it has lines that only repeat a line before them, so that fewer than minlines 2 lines count/);
  refused(by.mixed, /does not take the model answer as input.*mix both/s);
  // a function that makes a text is refused by the admission, before the runtime starts; the others are the check of the model answers of the page, by cell and label
  refused(by.text, /equiv s, the model answer, line 2 `x=ascii\(51\)`: The function ascii makes a text/);
  refused(by.second, /equiv second-cell:s: .*graded against itself/);
  assert.doesNotMatch(by.second.output, /first-cell:s: /);
  for (const result of results.filter(result => !['text', 'second'].includes(result.name))) assert.match(result.output, /equiv solve:s: /, result.name);
});

test('a model answer that starts with its own last line stops the build where the last line is checked in form (final=form) and builds with final=equiv or final=none', { skip: skipReason }, () => {
  const lines = ['x^2=9', 'x=3 or x=-3', 'x^2=9'];
  const results = render({
    form: model(lines, ' firstline=false'),
    equiv: model(lines, ' firstline=false final=equiv'),
    none: model(lines, ' firstline=false final=none'),
  });
  const by = Object.fromEntries(results.map(r => [r.name, r]));
  refused(by.form, /does not have full marks: it starts with its own last line, and the cell lets an argument start anywhere \(firstline=false\) and checks the last line in form \(final=form\)/);
  for (const name of ['equiv', 'none']) assert.equal(by[name].status, 0, name + '\n' + by[name].output);
});

test('a model answer that STACK takes, with every option of the cell, builds; the options apply to the model answer as to a learner\'s', { skip: skipReason }, () => {
  const results = render({
    good: model(['x^2=9', 'x=3 or x=-3']),
    plusminus: model(['x^2=4', 'x=+-2']),
    anystart: model(['x^2=9', 'x=3 or x=-3'], ' firstline=false'),
    comments: model(['x^2=9', '"take the root"', 'x=3 or x=-3'], ' comments=true'),
    oneline: model(['x=1']),
    relaxed: model(['x^2=9', 'x^2=9'], ' minlines=0 firstline=false'),
  });
  for (const result of results) assert.equal(result.status, 0, result.name + '\n' + result.output);
});

test('the fallback text of a line that only repeats an earlier line says "a line before it": the check compares a line with every line before it', () => {
  const source = readFileSync(new URL('../_extensions/math-exercise/math-exercise.js', import.meta.url), 'utf8');
  assert.match(source, /equivText\('checkRepeat', 'A line that only repeats a line before it \(/);
  assert.doesNotMatch(source, /only repeats the line before it/);
  const docs = readFileSync(new URL('../docs/equiv.md', import.meta.url), 'utf8');
  assert.doesNotMatch(docs, /repeats\s+the line before it/);
});

test('the extension folder ships the AGPL licence text that NOTICE refers to (quarto add copies only that folder)', () => {
  const folder = readFileSync(new URL('../_extensions/math-exercise/LICENSE', import.meta.url), 'utf8');
  assert.match(folder, /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
  assert.equal(folder, readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'));
});
