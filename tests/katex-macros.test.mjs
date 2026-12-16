// The KaTeX macros that math-exercise gives every formula it typesets: \mbox (KaTeX has none; STACK writes the text of an
// equivalence comment with it) is \text, and a definition made by one formula (\gdef) does not reach the next.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {loadPage} from './helpers/ai-context.mjs';

const katex = readFileSync(new URL('../node_modules/katex/dist/katex.min.js', import.meta.url), 'utf8');
const autoRender = readFileSync(new URL('../node_modules/katex/dist/contrib/auto-render.min.js', import.meta.url), 'utf8');

function typeset(page, tex) {
  const el = page.document.createElement('div');
  page.document.body.appendChild(el);
  el.textContent = tex;
  page.api.typesetMath(el);
  return el;
}
function pageWithKatex() {
  const page = loadPage('<!doctype html><div id="question"></div>');
  page.window.eval(katex);
  page.window.eval(autoRender);
  page.api.useMathRenderer((el, options) => page.window.renderMathInElement(el, options));
  return page;
}

test('\\mbox is typeset as text, not as an unknown command', () => {
  const page = pageWithKatex();
  try {
    const el = typeset(page, '\\(\\mbox{ factorise the left side }\\)');
    assert.equal(el.querySelectorAll('.katex-error').length, 0);
    assert.equal(el.querySelectorAll('.katex [style*="color"]').length, 0);
    assert.match(el.querySelector('.katex .text').textContent, /factorise\s+the\s+left\s+side/);
    assert.doesNotMatch(el.querySelector('.katex-html').textContent, /\\mbox/);
  } finally { page.window.close(); }
});

test('a \\gdef in one formula does not change the macros of the formulas after it', () => {
  const page = pageWithKatex();
  try {
    typeset(page, '\\(\\gdef\\mbox#1{\\color{red}{X}}\\mbox{a}\\)');
    const el = typeset(page, '\\(\\mbox{ok}\\)');
    assert.equal(el.querySelectorAll('.katex [style*="color"]').length, 0);
    assert.match(el.querySelector('.katex .text').textContent, /ok/);
  } finally { page.window.close(); }
});
