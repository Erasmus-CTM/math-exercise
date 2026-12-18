import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {PARSONS, sources} from './helpers/ctm-libs.mjs';

const adapter = readFileSync(new URL('../_extensions/math-exercise/math-store.js', import.meta.url), 'utf8');
const library = sources(['ui/ctm-layout.js', 'ui/ctm-store.js', 'ui/ctm-export.js', 'ui/ctm-equiv-input.js', ...PARSONS]);

function page(t, kind, saved, source = 'original') {
  const dom = new JSDOM('<main><div id="cell"><div id="question"></div></div></main>', {
    url: 'https://example.org/lesson.html', runScripts: 'outside-only'
  });
  const w = dom.window;
  t.after(() => w.close());
  w.TextEncoder = TextEncoder;
  library.forEach(script => w.eval(script));
  w.eval(adapter);
  const copies = [], changes = [];
  w.CTMCopy = {text(value) { copies.push(value); }};
  w.CTMLocales = {table: () => ({copyAnswerLabel: id => id, lastChecked: () => 'Checked',
    statusCorrect: 'Correct', sourceChanged: 'Changed', showSaved: 'Show saved'})};
  const key = w.CTMStore.key('exercise');
  if (saved) w.localStorage.setItem(key, saved);
  const cell = w.document.getElementById('cell'), question = w.document.getElementById('question');
  cell.dataset.ctmSource = source;
  let answers;
  const onChange = () => answers?.changed();
  function mount(name) {
    const host = w.document.createElement('div');
    host.className = 'math-' + kind;
    question.append(host);
    if (kind === 'equiv') {
      host.dataset.equivName = name;
      return w.EquivInput.create({onChange}).mount(host, {name, lines: ['x=1']});
    }
    host.dataset.parsonsName = name;
    return w.ParsonsInput.create({onChange}).mount(host, {name, items: [{key:'a', text:'First'}, {key:'b', text:'Second'}]});
  }
  const editor = mount('work'), other = kind === 'parsons' ? mount('other') : null;
  w.document.addEventListener('ctm:answer-change', event => changes.push(event.detail));
  answers = w.MathExerciseStore.attach({element: cell, question, id: 'exercise', fields: () => [],
    variant: () => null, variants: () => [], invalidate() {}});
  return {w, cell, editor, other, answers, copies, changes, saved() {
    w.dispatchEvent(new w.Event('pagehide'));
    return w.localStorage.getItem(key);
  }};
}

test('a derivation preserves spaces and blank rows, and clearing restores the given line', t => {
  const first = page(t, 'equiv'), rows = ['x=1', '', '  x = 1  '];
  first.editor.write(rows);
  const saved = first.saved();
  assert.ok(saved);
  const second = page(t, 'equiv', saved);
  assert.deepEqual(Array.from(second.editor.read().rows), rows);
  assert.equal(second.changes.length, 0);
  assert.equal(second.saved(), saved);
  second.cell.querySelector('.math-copy-answer').click();
  assert.equal(second.copies[0], 'work: ' + rows.join('\n'));
  assert.ok(second.w.CTMExport.open().markdown.includes(rows.join('\n')));
  second.w.CTMStore.clearPage();
  assert.deepEqual(Array.from(second.editor.read().rows), ['x=1']);
  assert.equal(second.saved(), null);
  const revised = page(t, 'equiv', saved, 'new');
  assert.deepEqual(Array.from(revised.editor.read().rows), ['x=1']);
  assert.equal(revised.cell.querySelector('.math-saved-answer pre').textContent, rows.join('\n'));
});

test('two proofs keep their own steps, credit and readable text through reload and revision', t => {
  const first = page(t, 'parsons');
  first.editor.write('[[{"used":[[["b","a"]]],"available":[]},1]]');
  first.other.write('[[{"used":[[["a"]]],"available":["b"]},1]]');
  first.answers.result({score: 1, status: 'correct'});
  const saved = first.saved();
  assert.equal(JSON.parse(saved).result.score, 1);
  const second = page(t, 'parsons', saved);
  assert.deepEqual(Array.from(second.editor.read().used[0][0]), ['b', 'a']);
  assert.deepEqual(Array.from(second.other.read().used[0][0]), ['a']);
  assert.equal(second.changes.length, 0);
  assert.equal(second.saved(), saved);
  second.cell.querySelector('.math-copy-answer').click();
  assert.equal(second.copies[0], 'work: Second\nFirst\nother: First');
  second.other.reset();
  assert.equal(JSON.parse(second.saved()).result, undefined);
  second.w.CTMStore.setEnabled(false);
  assert.ok(second.w.CTMExport.open().markdown.includes('Second\nFirst'));
  assert.equal(second.saved(), null);
  second.w.CTMStore.clearCourse();
  assert.equal(second.editor.read().used[0][0].length, 0);
  const revised = page(t, 'parsons', saved, 'new');
  assert.equal(revised.editor.read().used[0][0].length, 0);
  assert.match(revised.cell.querySelector('.math-saved-answer pre').textContent, /Second\nFirst/);
});
