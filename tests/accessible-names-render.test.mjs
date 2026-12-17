// Every answer field has an accessible name, in the Lua rendering and in the
// JS one (pools, redraws): the author's field label, else the vector
// component or matrix cell (after the answer's number when there are several
// vectors or matrices), else "Answer" / "Answer field n"; ctm-libs names
// dynamic matrix cells. Both renderers give the same names, in each language.
import assert from 'node:assert/strict';
import test from 'node:test';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadPage} from './helpers/ai-context.mjs';
import {install, renderEnv} from './helpers/ctm-libs.mjs';

const quarto = process.env.QUARTO_BIN || 'quarto';
const available = !spawnSync(quarto, ['--version']).error;
const custom = '#| mode: custom\n#| checker: |\n#|   def check(response, symbols):\n#|       return True\n';
const exercises = [
  ['single', '', 'What is 6*7? _[42]'],
  ['labelled', '#| field-labels: Slope, Intercept\n', 'The line $y=2x+1$ has slope _[2] and intercept _[1].'],
  ['numbered', '', 'Enter _[1] and the longer __[2] and ___[3].'],
  ['vector', '', 'Enter vec[1,2].'],
  ['matrix', '', 'Enter mat[1,0;0,1].'],
  ['several', '', 'Enter vec[1,2], mat[1;2] and _[3].'],
  ['dynamic', custom, 'Enter mat{name=B,rows=2,cols=auto,initial-cols=1}.'],
  ['pool', '#| pool: true\n', 'First _[1]\n---\nSecond _[2]'],
];
const expected = {
  en: {single: ['Answer'], labelled: ['Slope', 'Intercept'],
    numbered: ['Answer field 1', 'Answer field 2', 'Answer field 3'],
    vector: ['Component 1', 'Component 2'],
    matrix: ['Row 1, column 1', 'Row 1, column 2', 'Row 2, column 1', 'Row 2, column 2'],
    several: ['Answer field 1, Component 1', 'Answer field 1, Component 2',
      'Answer field 2, Row 1, column 1', 'Answer field 2, Row 2, column 1', 'Answer field 3'],
    dynamic: ['B, row 1, column 1', 'B, row 2, column 1'], pool: ['Answer']},
  nb: {single: ['Svar'], labelled: ['Slope', 'Intercept'],
    numbered: ['Svarfelt 1', 'Svarfelt 2', 'Svarfelt 3'],
    vector: ['Komponent 1', 'Komponent 2'],
    matrix: ['Rad 1, kolonne 1', 'Rad 1, kolonne 2', 'Rad 2, kolonne 1', 'Rad 2, kolonne 2'],
    several: ['Svarfelt 1, Komponent 1', 'Svarfelt 1, Komponent 2',
      'Svarfelt 2, Rad 1, kolonne 1', 'Svarfelt 2, Rad 2, kolonne 1', 'Svarfelt 3'],
    dynamic: ['B, rad 1, kolonne 1', 'B, rad 2, kolonne 1'], pool: ['Svar']},
};
const statusTexts = {
  en: {second: 'Column 2: depends on the others', legend: '\u2713 correct \u00B7 \u2248 depends on the others'},
  nb: {second: 'Kolonne 2: er avhengig av de andre', legend: '\u2713 riktig \u00B7 \u2248 er avhengig av de andre'},
};
const names = root => [...root.querySelectorAll('input.math-input, textarea.math-input')]
  .map(input => input.getAttribute('aria-label'));

test('every answer field has a localized accessible name in the Lua and JS renderers', {skip: available ? false : 'Quarto required'}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'math-accessible-names-'));
  try {
    cpSync(new URL('../_extensions/math-exercise', import.meta.url), join(dir, '_extensions/math-exercise'), {recursive: true});
    install(dir);
    const blocks = exercises.map(([label, options, question]) =>
      '```{math-exercise}\n#| label: ' + label + '\n' + options + question + '\n```').join('\n\n');
    for (const lang of ['en', 'nb']) {
      writeFileSync(join(dir, lang + '.qmd'), '---\nformat: html\nlang: ' + lang + '\nfilters: [math-exercise]\nmath-exercise: {feedback: false}\n---\n\n' + blocks + '\n');
      const r = spawnSync(quarto, ['render', lang + '.qmd'], {cwd: dir, env: renderEnv, encoding: 'utf8', timeout: 120000});
      assert.equal(r.status, 0, r.stderr);
      const page = loadPage(readFileSync(join(dir, lang + '.html'), 'utf8'), {lang});
      try {
        for (const cell of page.document.querySelectorAll('.math-exercise-cell')) {
          const label = cell.dataset.label;
          const [, options, question] = exercises.find(exercise => exercise[0] === label);
          if (label !== 'pool') {
            // The Lua rendering, as the JS renderer redraws the same question.
            assert.deepEqual(names(cell), expected[lang][label], lang + ' Lua: ' + label);
            const box = page.document.createElement('div');
            box.innerHTML = page.api.renderTaskText(question, cell.id, '', 'col', label === 'dynamic' ? 'custom' : 'equivalent', false,
              JSON.parse(cell.dataset.fieldLabels || '[]')).html;
            assert.deepEqual(names(box), expected[lang][label], lang + ' JS: ' + label);
          }
          page.api.setupCell(cell);
          assert.deepEqual(names(cell), expected[lang][label], lang + ' after setup: ' + label);
          if (label === 'dynamic') {
            // The status markers of the shared matrix speak the page's language (the labels are the page's whole catalogue).
            const editor = cell.querySelector('.math-dynamic-matrix-wrap').matrixInput;
            editor.resize(2, 2);
            editor.setState({columns: ['correct', 'dependent']});
            const second = cell.querySelector('[data-matrix-row="1"][data-matrix-column="2"]');
            const described = second.getAttribute('aria-describedby').split(' ')
              .map(id => cell.ownerDocument.getElementById(id).textContent);
            assert.deepEqual(described, [statusTexts[lang].second], lang + ' status text');
            assert.equal(cell.querySelector('.math-mat-legend').textContent, statusTexts[lang].legend, lang + ' legend');
            editor.resize(2, 1);
          }
        }
        const all = names(page.document);
        assert.equal(all.length, 20);
        assert.ok(all.every(name => name && name.trim()), lang + ': ' + JSON.stringify(all));
      } finally { page.window.close(); }
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
