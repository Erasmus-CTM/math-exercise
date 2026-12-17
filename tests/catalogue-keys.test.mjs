// Every text of ctm-libs' message catalogue that math-exercise.js uses (L.<name>) exists in the real catalogue, in every language.
// The unit tests that stub the catalogue cannot find a text that is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { LOCALE, runInContext } from './helpers/ctm-libs.mjs';

const source = readFileSync(new URL('../_extensions/math-exercise/math-exercise.js', import.meta.url), 'utf8');
const used = [...new Set([...source.matchAll(/\bL\.([A-Za-z]\w*)/g)].map(match => match[1]))];
// A text that the page falls back from when an older ctm-libs lacks it (see say() in math-exercise.js).
const optional = new Set(['resSummary', 'resNotChecked', 'errNotCheckable']);

test('the catalogue has every text that math-exercise.js uses', () => {
  const context = {window: {}, console};
  context.globalThis = context;
  vm.createContext(context);
  runInContext(context, LOCALE);
  for (const lang of ['en', 'de', 'nb']) {
    const table = context.CTMLocales.table('math-exercise', lang);
    const missing = used.filter(key => !(key in table) && table[key] === undefined);
    assert.deepEqual(missing, [], lang + ': texts used but not in the catalogue');
  }
  assert.ok(used.length > 20);
});

test('the texts with a fallback are in the catalogue too', () => {
  const context = {window: {}, console};
  context.globalThis = context;
  vm.createContext(context);
  runInContext(context, LOCALE);
  const table = context.CTMLocales.table('math-exercise', 'en');
  for (const key of optional) assert.notEqual(table[key], undefined, key);
});
