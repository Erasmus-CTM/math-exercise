// When the checker answers that the exercise cannot decide (its key cannot be read to the decimal places asked for), the
// student is told to tell the teacher, not that the input could not be processed. A real input error keeps the generic text.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPage } from './helpers/ai-context.mjs';

const TEXTS = {
  en: [/cannot check answers at this precision/, /Please tell your teacher/],
  de: [/kann Antworten mit dieser Genauigkeit nicht prüfen/, /Lehrkraft/],
  nb: [/kan ikke sjekke svar med denne nøyaktigheten/, /læreren/],
};
const GENERIC = /could not be processed|konnte nicht verarbeitet|kunne ikke behandles/;

async function checked(lang, message) {
  const p = loadPage('<div id="cell" class="math-exercise-cell" data-label="test" data-context-mode="none" data-mode="numeric"><div class="math-exercise-question"></div><button class="math-check-btn">Check</button><button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>', {lang});
  const cell = p.document.querySelector('#cell');
  const rendered = p.api.renderTaskText('Compute: _[5.39]', 'cell', '', 'col', 'numeric');
  p.api.setQuestionContent(cell.querySelector('.math-exercise-question'), rendered);
  cell.dataset.fields = JSON.stringify(rendered.fieldIds);
  p.window.mainPyodide = {loadPackage: async () => {}, globals: {set() {}},
    runPythonAsync: async () => JSON.stringify({status: 'error', message})};
  p.api.setupCell(cell);
  cell.querySelector('.math-input').value = '5.39';
  cell.querySelector('.math-check-btn').click();
  for (let i = 0; i < 200 && !cell.querySelector('.math-fb-err'); i++) await new Promise(r => setTimeout(r, 5));
  const text = cell.querySelector('.math-fb-err').textContent;
  p.dom.window.close();
  return text;
}

for (const lang of Object.keys(TEXTS)) {
  test(`${lang}: an unreadable key tells the student to tell the teacher`, async () => {
    for (const message of ['This answer cannot be checked: the number cannot be read to the decimal places asked for.', 'the key could not be evaluated']) {
      const text = await checked(lang, message);
      for (const part of TEXTS[lang]) assert.match(text, part);
      assert.doesNotMatch(text, GENERIC);
    }
  });
  test(`${lang}: a real input error keeps the generic text`, async () => {
    assert.match(await checked(lang, 'the answer could not be evaluated'), GENERIC);
    assert.match(await checked(lang, 'Cannot parse 7+'), GENERIC);
  });
}
