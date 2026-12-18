// An `#|` option that options.yml does not list (a misspelling such as `tolerence`) is reported as a Quarto warning, which
// `ctm-assessment: strict: true` turns into a stop; before, the exercise was built and graded without the option.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {install, renderEnv} from './helpers/ctm-libs.mjs';

const quarto = process.env.QUARTO_BIN || 'quarto';
const available = spawnSync(quarto, ['--version']).status === 0;
const extension = fileURLToPath(new URL('../_extensions/math-exercise', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/option-names-probe.lua', import.meta.url));

// Every `where: cell` key of options.yml, read with a YAML-free scan of the file as option-names.lua does, and by a plain regular
// expression here; the two lists must agree, and the example pages' options must all be among them.
function listedCellKeys() {
  const keys = [];
  let key = null;
  for (const line of readFileSync(join(extension, 'options.yml'), 'utf8').split('\n')) {
    const name = /^\s*-\s*key:\s*([\w-]+)\s*$/.exec(line);
    if (name) key = name[1];
    const where = /^\s+where:\s*(\w+)/.exec(line);
    if (where && key) { if (where[1] === 'cell') keys.push(key); key = null; }
  }
  return keys.sort();
}

function probe(names) {
  const dir = mkdtempSync(join(tmpdir(), 'math-option-names-'));
  try {
    const input = join(dir, 'input.md');
    writeFileSync(input, 'x\n');
    const result = spawnSync(quarto, ['pandoc', input, '--from', 'markdown', '--to', 'plain', '--lua-filter', fixture], {
      env: {...process.env, MATH_OPTION_NAMES: join(extension, 'option-names.lua'), MATH_OPTIONS_YML: join(extension, 'options.yml'),
        MATH_OPTION_KEYS: names.join(',')}, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split('\n').map(line => line.trim());
    return {unknown: lines.filter(line => !line.startsWith('keys:')), keys: lines.find(line => line.startsWith('keys:')).slice(5).split(',')};
  } finally { rmSync(dir, {recursive: true, force: true}); }
}

test('every cell option of options.yml is known, and a misspelling is named with the option it resembles', {skip: !available && 'Quarto required'}, () => {
  const listed = listedCellKeys();
  assert.ok(listed.length > 30 && listed.includes('tolerance') && !listed.includes('lang'));
  const {unknown, keys} = probe([...listed, 'tolerence', 'mod', 'partial_credit', 'zzzzzz', 'tests-base', 'translations']);
  assert.deepEqual(keys, listed);
  assert.deepEqual([...unknown].sort(), ['mod|mode', 'partial_credit|partial-credit', 'tolerence|tolerance', 'zzzzzz|']);
});

function project(source, strict = false) {
  const dir = mkdtempSync(join(tmpdir(), 'math-option-names-'));
  cpSync(extension, join(dir, '_extensions/math-exercise'), {recursive: true});
  install(dir);
  const settings = strict ? 'filters: [math-exercise, _extensions/ctm-libs/ctm-libs-end.lua]\nctm-assessment: {strict: true}' : 'filters: [math-exercise]';
  writeFileSync(join(dir, 'lesson.qmd'), '---\ntitle: Options\nformat: html\n' + settings + '\nmath-exercise: {feedback: false}\n---\n\n' + source);
  return dir;
}
const fence = '```';
const exercise = (options, body = 'The area of a circle of radius 3 is _[28.27].') => `${fence}{.math-exercise}\n${options}\n${body}\n${fence}\n\n`;

test('misspelt choices and switches warn by default and stop a strict build', {skip: !available && 'Quarto required'}, () => {
  const bad = ['mode: numric', 'form: factord', 'vecdir: rpw', 'partial-credit: ture', 'pool: flase', 'embed-response: fals'];
  for (const strict of [false, true]) {
    const dir = project(exercise(['label: typo', 'tolerence: 0.01', ...bad].map(line => '#| ' + line).join('\n')), strict);
    try {
      const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
      const output = result.stdout + result.stderr;
      if (strict) {
        assert.notEqual(result.status, 0);
        assert.match(output, /strict: true stops the render.*7 warnings/);
      } else {
        assert.equal(result.status, 0, output);
        assert.equal(output.match(/is not understood/g).length, bad.length, output);
      }
      assert.match(output, /did you mean `tolerance`/);
      for (const line of bad) assert.ok(output.includes('typo: `#| ' + line + '` is not understood'), output);
      assert.match(output, /equivalent, exact, numeric, string, string_ci/);
      assert.match(output, /true, false/);
    } finally { rmSync(dir, {recursive: true, force: true}); }
  }
});

test('strict mode accepts listed values and leaves multiline text alone', {skip: !available && 'Quarto required'}, () => {
  const dir = project(exercise('#| label: words\n#| mode: string_ci\n#| pool: false\n#| embed-response: false\n#| context-text: |\n#|   mode: numric\n#|   pool: ture', 'Spell _[Hello].')
    + exercise('#| label: frac\n#| mode: exact\n#| form: single_fraction\n#| vecdir: row\n#| partial-credit: true', 'Answer _[1/2].'), true);
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stderr, /is not an option|is not understood/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('rendering warns once for each option that is not listed, and builds the exercise', {skip: !available && 'Quarto required'}, () => {
  const dir = project(exercise('#| label: area\n#| mode: numeric\n#| tolerence: 0.01') + exercise('#| label: fine\n#| mode: numeric\n#| tolerance: 0.01\n#| bogus: 1'));
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stderr);
    const warnings = result.stderr.split('\n').filter(line => /is not an option of math-exercise/.test(line));
    assert.equal(warnings.length, 2, result.stderr);
    assert.match(warnings[0], /area: `#\| tolerence` is not an option of math-exercise \(did you mean `tolerance`\?\) and is ignored/);
    assert.match(warnings[1], /fine: `#\| bogus` is not an option of math-exercise and is ignored/);
    assert.equal((readFileSync(join(dir, 'lesson.html'), 'utf8').match(/class="math-exercise-cell/g) || []).length, 2);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('an exercise whose options are all listed renders without a warning', {skip: !available && 'Quarto required'}, () => {
  const dir = project(exercise('#| label: area\n#| caption: Area\n#| mode: numeric\n#| tolerance: 0.01\n#| similar: false')
    + exercise('#| label: pair\n#| mode: set\n#| partial-credit: true', 'The solutions of $x^2=1$ are _[1, -1].'));
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /is not an option of math-exercise/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('an exercise with generated variants is checked for options that are not listed, too', {skip: !available && 'Quarto required'}, () => {
  const generated = (extra) => exercise('#| label: gen\n#| variables: |\n#|   a = pick([2])\n#| field-labels: Answer\n#| note: a={#a#}' + extra, 'Question _[{#a#}]');
  const dir = project(generated('\n#| tolerence: 0.01'));
  try {
    const run = () => spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: {...renderEnv, CTM_VARIANTS: 'review'}, encoding: 'utf8', timeout: 180000});
    const result = run();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const warnings = result.stderr.split('\n').filter(line => /is not an option of math-exercise/.test(line));
    assert.equal(warnings.length, 1, result.stderr);
    assert.match(warnings[0], /gen: `#\| tolerence` is not an option of math-exercise \(did you mean `tolerance`\?\)/);
    writeFileSync(join(dir, 'lesson.qmd'), readFileSync(join(dir, 'lesson.qmd'), 'utf8').replace('\n#| tolerence: 0.01', ''));
    assert.doesNotMatch(run().stderr, /is not an option of math-exercise/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('reject in numeric mode warns, in equivalent and exact mode it does not', {skip: !available && 'Quarto required'}, () => {
  const source = ['numeric', 'equivalent', 'exact'].map(mode => exercise(`#| label: m-${mode}\n#| mode: ${mode}\n#| reject: 2*x`, 'Answer _[2*x]')).join('');
  const dir = project(source);
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stderr);
    const warnings = result.stderr.split('\n').filter(line => /`reject` has no effect/.test(line));
    assert.equal(warnings.length, 1, result.stderr);
    assert.match(warnings[0], /m-numeric: `reject` has no effect in numeric mode; use `mode: exact` for a required form\./);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('an empty reject in numeric mode does not warn', {skip: !available && 'Quarto required'}, () => {
  const dir = project(exercise('#| label: empty\n#| mode: numeric\n#| reject: ""', 'Answer _[2]') + exercise('#| label: blank\n#| mode: numeric\n#| reject:', 'Answer _[3]'));
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /`reject` has no effect/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('two or three rounding options on one numeric exercise warn, naming the one that is used', {skip: !available && 'Quarto required'}, () => {
  const source = exercise('#| label: two\n#| mode: numeric\n#| decplaces: 2\n#| tolerance: 0.01')
    + exercise('#| label: later\n#| mode: numeric\n#| sigfigs: 3\n#| tolerance: 0.01')
    + exercise('#| label: all\n#| mode: numeric\n#| tolerance: 0.01\n#| sigfigs: 3\n#| decplaces: 2')
    + exercise('#| label: one\n#| mode: numeric\n#| tolerance: 0.01')
    + exercise('#| label: empty\n#| mode: numeric\n#| decplaces: 2\n#| tolerance: ""')
    + exercise('#| label: other-mode\n#| mode: equivalent\n#| decplaces: 2\n#| tolerance: 0.01', 'Answer _[2*x]');
  const dir = project(source);
  try {
    const result = spawnSync(quarto, ['render', 'lesson.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 180000});
    assert.equal(result.status, 0, result.stderr);
    const warnings = result.stderr.split('\n').filter(line => /only (decplaces|sigfigs|tolerance) is used/.test(line));
    assert.equal(warnings.length, 3, result.stderr);
    assert.match(warnings[0], /two: decplaces and tolerance are both set; only decplaces is used\. Remove the other\./);
    assert.match(warnings[1], /later: sigfigs and tolerance are both set; only sigfigs is used\. Remove the other\./);
    assert.match(warnings[2], /all: decplaces, sigfigs and tolerance are all set; only decplaces is used\. Remove the others\./);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
