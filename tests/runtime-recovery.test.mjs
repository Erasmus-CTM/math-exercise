import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPage } from './helpers/ai-context.mjs';
import { ANY_CHECK } from './helpers/ctm-checkers.mjs';

for (const failure of ['startup', 'package']) {
  test('a ' + failure + ' failure offers a retry without blaming the answer', async t => {
    const p = loadPage('<div id="cell" class="math-exercise-cell" data-label="test" data-mode="equivalent" data-context-mode="none"><div class="math-exercise-question"></div><button class="math-check-btn">Check</button><button class="math-legend-btn">Help</button><div class="math-legend-panel" style="display:none"></div><div class="math-feedback-area"></div></div>', {lang:'en'});
    t.after(() => p.dom.window.close());
    const cell = p.document.querySelector('#cell');
    const rendered = p.api.renderTaskText('Compute 2 + 2: _[4]', 'cell', '', 'col', 'equivalent');
    p.api.setQuestionContent(cell.querySelector('.math-exercise-question'), rendered);
    cell.dataset.fields = JSON.stringify(rendered.fieldIds);
    let available = false, checks = 0, starts = 0;
    function requireConnection() {
      if (!available) throw Object.assign(new Error('HTTP 503'), {code:'python-runtime-unavailable'});
    }
    p.window.CTMWorker.start = async () => {
      starts++;
      if (failure === 'startup') requireConnection();
      return {
        loadPackage: async () => requireConnection(),
        globals: {set() {}}, terminate() {},
        runPythonAsync: async code => {
          if (code.includes(ANY_CHECK)) {
            checks++;
            return JSON.stringify({status:'correct', score:1});
          }
        }
      };
    };
    p.api.setupCell(cell);
    const input = cell.querySelector('.math-input');
    input.value = '4';
    const button = cell.querySelector('.math-check-btn');
    async function check() {
      button.click();
      for (let i = 0; i < 200 && button.disabled; i++) await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(button.disabled, false);
    }
    await check();
    assert.match(cell.querySelector('.math-fb-err').textContent, /Python could not be loaded.*press Check again/);
    assert.equal(checks, 0);
    assert.equal(input.value, '4');
    available = true;
    await check();
    assert.match(cell.querySelector('.math-fb-ok').textContent, /Correct/);
    assert.equal(checks, 1);
    assert.equal(starts, failure === 'package' ? 1 : 2);
  });
}
