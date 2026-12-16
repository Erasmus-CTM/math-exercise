import { test, expect, devices } from 'playwright/test';

// Equivalence reasoning cells (equiv-examples.qmd, docs/equiv.md): an argument is written line by line and graded by STACK's own equivalence
// tests in the Maxima runtime that ctm-stack serves. The runtime comes from the page's own server, only when a cell is checked, and Python is
// not started for such a page.
const PAGE = '/equiv-examples.html';
const ORIGIN = 'http://127.0.0.1:4173';
const RUNTIME = /\/(runtime-v4\/|equiv-worker\.js|equiv-language\.json)/;

function watch(page) {
  const seen = {outside: [], runtime: [], pyodide: [], errors: []};
  page.on('request', request => {
    const url = request.url();
    if (!url.startsWith(ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) seen.outside.push(url);
    if (RUNTIME.test(url)) seen.runtime.push(url);
    if (/pyodide/i.test(url) && !/\.(css|png)$/.test(url) && !/quarto-contrib\/ctm-(runtime|worker)/.test(url)) seen.pyodide.push(url);
  });
  page.on('pageerror', error => seen.errors.push(String(error)));
  return seen;
}
async function open(page, label) {
  await page.goto(PAGE, {waitUntil: 'domcontentloaded'});
  const cell = page.locator(`.math-exercise-cell[data-label="${label}"]`);
  await expect(cell.locator('.ctm-equiv-input').first()).toBeVisible();
  return cell;
}
// The learner's keystrokes: the first line is selected and replaced, Enter starts each next line.
async function write(page, cell, lines) {
  const rows = cell.locator('.ctm-equiv-input');
  while (await rows.count() > 1) await cell.locator('.ctm-equiv-remove').last().click();
  const first = cell.locator('.ctm-equiv-input').first();
  await first.click();
  await page.keyboard.press('ControlOrMeta+A');
  for (let i = 0; i < lines.length; i++) {
    await page.keyboard.type(lines[i], {delay: 2});
    if (i < lines.length - 1) await page.keyboard.press('Enter');
  }
}
const feedback = cell => cell.locator('.math-feedback-area');
async function check(cell) {
  await cell.locator('.math-check-btn').click();
  await expect(feedback(cell).locator('.math-fb-ok, .math-fb-wrong, .math-fb-err, .math-fb-empty')).toBeVisible({timeout: 150000});
}
test.use({viewport: {width: 1100, height: 1500}});

test('a correct chain of equivalent steps has full marks, and a rewritten step is marked', async ({page}) => {
  const seen = watch(page);
  const cell = await open(page, 'equiv-chain');
  await expect(cell.locator('.math-equiv-static')).toHaveCount(0);    // the no-script list is replaced by the input
  expect(await cell.locator('.ctm-equiv-input').first().inputValue()).toBe('x^2-5*x+6=0');
  // nothing of the runtime is requested before the first check, and Python is not started at all
  await page.waitForTimeout(1500);
  expect(seen.runtime).toEqual([]);
  await write(page, cell, ['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=2 or x=3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
  await expect(cell.locator('.math-equiv')).toHaveClass(/math-input-ok/);
  await expect(cell.locator('.ctm-equiv-row[data-state="valid"]')).toHaveCount(3);
  expect(seen.runtime.length).toBeGreaterThan(10);
  expect(seen.pyodide).toEqual([]);
  expect(seen.errors).toEqual([]);
  // editing a line clears the verdict
  await cell.locator('.ctm-equiv-input').last().click();
  await page.keyboard.type(' ');
  await expect(feedback(cell)).toBeEmpty();
  await expect(cell.locator('.math-equiv')).not.toHaveClass(/math-input-ok/);
});

test('a step that does not follow is marked down, with the argument and the line where it breaks', async ({page}) => {
  const cell = await open(page, 'equiv-wrong-step');
  await write(page, cell, ['x^2=4', 'x=2']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-wrong')).toBeVisible();
  await expect(feedback(cell)).toContainText('Some steps do not follow');
  const argument = feedback(cell).locator('.math-equiv-argument');
  await expect(argument).toBeVisible();
  await expect(argument.locator('.math-equiv-argument-title')).toHaveText('Your argument, line by line');
  // the argument is typeset TeX, or (where the page's math renderer is not reachable) plain TeX text, and never markup
  expect(await argument.locator('script, img, iframe, a').count()).toBe(0);
  await expect(cell.locator('.math-equiv')).toHaveClass(/math-input-wrong/);
  // the full chain is correct
  await write(page, cell, ['x^2=4', 'x=2 or x=-2']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
});

test('the first line, comments between the steps, and positive variables', async ({page}) => {
  const first = await open(page, 'equiv-firstline');
  await write(page, first, ['x^2-4=0', '(x-2)*(x+2)=0', 'x=2 or x=-2']);
  await check(first);
  await expect(feedback(first).locator('.math-fb-ok')).toBeVisible();
  await write(page, first, ['(x-2)*(x+2)=0', 'x=2 or x=-2']);
  await check(first);
  await expect(feedback(first).locator('.math-fb-err, .math-fb-wrong')).toBeVisible();

  const comments = page.locator('.math-exercise-cell[data-label="equiv-comments"]');
  await write(page, comments, ['x^2-9=0', '"factorise the left side"', '(x-3)*(x+3)=0', 'x=3 or x=-3']);
  await check(comments);
  await expect(feedback(comments).locator('.math-fb-ok')).toBeVisible();
  await expect(comments.locator('.ctm-equiv-row[data-state="comment"]')).toHaveCount(1);

  const positive = page.locator('.math-exercise-cell[data-label="equiv-assume-pos"]');
  await write(page, positive, ['x^2=9', 'x=3']);
  await check(positive);
  await expect(feedback(positive).locator('.math-fb-ok')).toBeVisible();
  // the option of one cell is not left for the next: without assume_pos the same step is not an equivalence
  await write(page, page.locator('.math-exercise-cell[data-label="equiv-wrong-step"]'), ['x^2=9', 'x=3']);
  await check(page.locator('.math-exercise-cell[data-label="equiv-wrong-step"]'));
  await expect(feedback(page.locator('.math-exercise-cell[data-label="equiv-wrong-step"]')).locator('.math-fb-wrong, .math-fb-err')).toBeVisible();
});

test('a comment between the steps is typeset as text: no red \mbox', async ({page}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const cell = await open(page, 'equiv-comments');
  await write(page, cell, ['x^2-9=0', '"factorise the left side"', '(x-3)*(x+3)=0', 'x=3 or x=-3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
  const row = cell.locator('.ctm-equiv-row[data-state="comment"]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('factorise the left side');
  // KaTeX has no \mbox: without the macro it shows the command in red (an inline colour, not .katex-error) and the letters as squashed italics
  await expect(cell.locator('.katex-error')).toHaveCount(0);
  await expect(row.locator('.katex [style*="color"]')).toHaveCount(0);
  await expect(row.locator('.katex .text')).toContainText('factorise the left side');
  expect(await row.innerText()).not.toContain('\\mbox');
  expect(errors).toEqual([]);
});

test('lines that are not input are refused with a message on the line, and no program is run', async ({page}) => {
  const seen = watch(page);
  const cell = await open(page, 'equiv-chain');
  await write(page, cell, ['x^2-5*x+6=0', ':lisp (sb-ext:quit)', 'x=2 or x=3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-err')).toBeVisible();
  await expect(cell.locator('.ctm-equiv-row[data-state="invalid"]')).toHaveCount(1);
  await expect(cell.locator('.math-equiv')).toHaveClass(/math-input-err/);
  // a mixed argument (an equation after an expression) is refused too
  const mixed = await open(page, 'equiv-mixed');
  await write(page, mixed, ['x^2+2*x+1', 'x=1']);
  await check(mixed);
  await expect(feedback(mixed).locator('.math-fb-err')).toBeVisible();
  expect(seen.errors).toEqual([]);
});

const LABELS = ['equiv-chain', 'equiv-firstline', 'equiv-comments', 'equiv-assume-pos', 'equiv-wrong-step', 'equiv-mixed', 'equiv-anystart'];
async function model(page, label) {
  const raw = await page.locator(`.math-exercise-cell[data-label="${label}"]`).getAttribute('data-equiv');
  return JSON.parse(raw).inputs[0].answer;
}

test('the model answer of every cell of the page is full marks against itself, in the real runtime', async ({page}) => {
  await open(page, LABELS[0]);       // waits for the first input: the page may reload once for the service worker that makes it cross-origin isolated
  let found = [];
  await expect(async () => {            // the first load may reload once (the service worker): ask again
    found = await page.locator('.math-exercise-cell[data-equiv]').evaluateAll(list => list.map(n => n.dataset.label));
    expect(found).toEqual(LABELS);      // a new example is added to the list above, which keeps this test honest
  }).toPass({timeout: 30000});
  for (const label of found) {
    const cell = await open(page, label);
    await write(page, cell, await model(page, label));
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), label).toBeVisible();
  }
});

test('an argument is more than its result: one line, or a first line that is not the exercise\'s, is not full marks in any example', async ({page}) => {
  for (const label of LABELS) {
    const cell = await open(page, label);
    const lines = (await model(page, label)).filter(line => !line.startsWith('"'));
    for (const only of [lines[0], lines[lines.length - 1]]) {
      await write(page, cell, [only]);
      await check(cell);
      await expect(feedback(cell).locator('.math-fb-ok'), `${label}: ${only}`).toHaveCount(0);
      await expect(cell.locator('.math-equiv'), `${label}: ${only}`).not.toHaveClass(/math-input-ok/);
    }
  }
  // a one-line answer that starts right says why: the argument needs two lines
  const cell = await open(page, 'equiv-chain');
  await write(page, cell, ['x^2-5*x+6=0']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-wrong')).toBeVisible();
  await expect(feedback(cell)).toContainText('at least two lines');
});

// The audit of 2026-12-12 (F02): the first line of a correct argument is equivalent to its last, so the given line written again, or rewritten once without
// solving anything, had full marks when the last line was only checked by equivalence. Wrong and trivial answers are graded in the real runtime, in every cell.
// The second review (M1): the result written twice, or padded with lines that repeat the line before them, had full marks when the cell let an argument start
// anywhere (firstline=false) or asked for few lines. A line that has the form of the line before it is not a step: in every example the given line written again,
// the result written twice and three times, and the argument without its last line are not full marks, each with the message that says why.
// One test for each cell (a check is a few seconds of Maxima).
const REPEATS = /only repeats a line before it/, NOT_THE_END = /does not end with the result/, WRONG_FIRST_LINE = /Some lines could not be read/;
for (const label of LABELS) {
  test(`${label}: a trivial, repeated or unfinished argument is not full marks`, async ({page}) => {
    const cell = await open(page, label);
    const lines = (await model(page, label)).filter(line => !line.startsWith('"'));
    const last = lines[lines.length - 1];
    const wrong = {
      'the first line written again': [[lines[0], lines[0]], REPEATS],
      'the first line three times': [[lines[0], lines[0], lines[0]], REPEATS],
      // where the first line is the model answer's the argument is refused on its first line; where it may start anywhere the lines that repeat do not count
      'the result written twice': [[last, last], label === 'equiv-anystart' ? REPEATS : WRONG_FIRST_LINE],
      'the result written three times': [[last, last, last], label === 'equiv-anystart' ? REPEATS : WRONG_FIRST_LINE],
      'every line but the last': lines.slice(0, -1).length >= 2 ? [lines.slice(0, -1), NOT_THE_END] : null,
    };
    for (const [what, entry] of Object.entries(wrong)) {
      if (!entry) continue;
      const [answer, message] = entry;
      await write(page, cell, answer);
      await check(cell);
      await expect(feedback(cell).locator('.math-fb-ok'), `${label}: ${what}`).toHaveCount(0);
      await expect(cell.locator('.math-equiv'), `${label}: ${what}`).not.toHaveClass(/math-input-ok/);
      await expect(feedback(cell), `${label}: ${what}`).toContainText(message);
    }
  });
}

test('an argument that starts with the result is not full marks where it may start anywhere, and a legitimate argument still is', async ({page}) => {
  const cell = await open(page, 'equiv-anystart');
  // the result, a restatement of the exercise, the result again: every step follows, no line repeats the one before, and the argument does not start anywhere
  for (const answer of [['x=3 or x=-3', 'x^2=9', 'x=3 or x=-3'], ['x=-3 or x=3', 'x^2=9', 'x=3 or x=-3']]) {
    await write(page, cell, answer);
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), answer.join(' / ')).toHaveCount(0);
    await expect(feedback(cell), answer.join(' / ')).toContainText('starts with the result');
  }
  // the result with its parts in another order is the result written again; padded with the reordered result it does not make two lines
  await write(page, cell, ['x=3 or x=-3', 'x=-3 or x=3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toHaveCount(0);
  await expect(feedback(cell)).toContainText(/only repeats a line before it/);
  for (const answer of [['x^2=9', 'x=3 or x=-3'], ['x^2-9=0', 'x=3 or x=-3'], ['x^2=9', '(x-3)*(x+3)=0', 'x=-3 or x=3']]) {
    await write(page, cell, answer);
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), answer.join(' / ')).toBeVisible();
  }
});

test('the plus/minus written out and the parts of an or in another order are the same last line', async ({page}) => {
  const cell = await open(page, 'equiv-chain');   // the model answer ends with `x=2 or x=3`
  for (const answer of [['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=3 or x=2'], ['x^2-5*x+6=0', 'x=3 or x=2']]) {
    await write(page, cell, answer);
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), answer.join(' / ')).toBeVisible();
  }
  const square = await open(page, 'equiv-firstline');   // ends with `x=2 or x=-2`
  for (const answer of [['x^2-4=0', '(x-2)*(x+2)=0', 'x=+-2'], ['x^2-4=0', 'x=-2 or x=2']]) {
    await write(page, square, answer);
    await check(square);
    await expect(feedback(square).locator('.math-fb-ok'), answer.join(' / ')).toBeVisible();
  }
});

test('the arguments of the audit are not full marks, a wrong end is not, and the same end written in another order is', async ({page}) => {
  const cell = await open(page, 'equiv-chain');
  for (const answer of [['x^2-5*x+6=0', 'x^2-5*x+6=0'], ['x^2-5*x+6=0', '0=x^2-5*x+6'], ['x^2-5*x+6=0', 'x^2=5*x-6'], ['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=2 or x=4']]) {
    await write(page, cell, answer);
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), answer.join(' / ')).toHaveCount(0);
    await expect(feedback(cell).locator('.math-fb-wrong')).toBeVisible();
  }
  for (const answer of [['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=3 or x=2'], ['x^2-5*x+6=0', 'x=3 or x=2']]) {
    await write(page, cell, answer);
    await check(cell);
    await expect(feedback(cell).locator('.math-fb-ok'), answer.join(' / ')).toBeVisible();
  }
});

test('an expression chain shows its check mark, and a domain is shown with the brackets of the page (not the markers of STACK)', async ({page}) => {
  const chain = await open(page, 'equiv-mixed');
  await write(page, chain, ['x^2+2*x+1', '= (x+1)^2']);
  await check(chain);
  await expect(feedback(chain).locator('.math-fb-ok')).toBeVisible();
  await expect(chain.locator('.ctm-equiv-row').nth(1).locator('.ctm-equiv-symbol')).toContainText('checkmark');
  const cell = await open(page, 'equiv-anystart');
  await write(page, cell, ['1/x=1', 'x=1']);
  await check(cell);
  await expect(cell.locator('.ctm-equiv-row').first().locator('.ctm-equiv-domain')).toContainText('not');
  await write(page, cell, ['sqrt(x)=2', 'x=4']);
  await check(cell);
  const domain = await cell.locator('.ctm-equiv-row').first().locator('.ctm-equiv-domain').textContent();
  expect(domain).toContain('\\left[');
  expect(await cell.textContent()).not.toMatch(/!(LEFT|RIGHT)(SQ|R)!/);
});

test('a text in quotes inside an expression is refused with a message, and the next check still works', async ({page}) => {
  const seen = watch(page);
  const cell = await open(page, 'equiv-anystart');
  await write(page, cell, ['x^2=9', 'x+"ab"=0']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-err')).toBeVisible();
  await expect(feedback(cell)).not.toContainText('could not run');
  await expect(cell.locator('.ctm-equiv-row[data-state="invalid"] .ctm-equiv-message')).toContainText('comment');
  await write(page, cell, ['x^2=9', 'x=3 or x=-3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test('a refusal that echoes TeX of the learner is plain text; a wrong step has its arrow and no tick', async ({page}) => {
  const cell = await open(page, 'equiv-chain');
  await write(page, cell, ['x^2-5*x+6=0', 'x+y z\\(q\\)=0']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-err')).toBeVisible();
  const message = cell.locator('.ctm-equiv-row[data-state="invalid"] .ctm-equiv-message').first();
  await expect(message).toBeVisible();
  expect(await message.locator('.katex, mjx-container, math').count()).toBe(0);
  expect(await message.textContent()).toContain('\\(q\\)');
  const wrong = await open(page, 'equiv-wrong-step');
  await write(page, wrong, ['x^2=4', 'x=2']);
  await check(wrong);
  const row = wrong.locator('.ctm-equiv-row[data-step="wrong"]');
  await expect(row).toHaveCount(1);
  expect(await row.locator('.ctm-equiv-mark').evaluate(node => getComputedStyle(node).visibility)).toBe('hidden');
  await expect(row.locator('.ctm-equiv-symbol')).toContainText('Leftarrow');
});

test('an empty answer is reported as empty', async ({page}) => {
  const cell = await open(page, 'equiv-chain');
  await cell.locator('.ctm-equiv-input').first().fill('');
  await cell.locator('.math-check-btn').click();
  await expect(feedback(cell).locator('.math-fb-empty')).toBeVisible();
});

test('the page works with every request to another origin refused', async ({page, context}) => {
  const attempted = [];
  await context.route(url => !url.href.startsWith(ORIGIN) && !url.href.startsWith('data:') && !url.href.startsWith('blob:'), route => {
    attempted.push(route.request().url());
    return route.abort();
  });
  const seen = watch(page);
  const cell = await open(page, 'equiv-chain');
  await write(page, cell, ['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=2 or x=3']);
  await check(cell);
  await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
  // only the page's own typesetting (the course site's math renderer) asked for another origin; the runtime and Python never did
  for (const url of attempted) expect(url).toMatch(/mathjax|katex|polyfill|fonts\.(googleapis|gstatic)/i);
  expect(seen.runtime.every(url => url.startsWith(ORIGIN))).toBe(true);
  expect(seen.pyodide).toEqual([]);
});

test('a page without an equiv cell never requests the runtime', async ({page}) => {
  const seen = watch(page);
  await page.goto('/parsons-examples.html', {waitUntil: 'domcontentloaded'});
  await expect(page.locator('.ctm-parsons-item').first()).toBeVisible();
  await page.waitForTimeout(2000);
  expect(seen.runtime).toEqual([]);
  const html = await page.content();
  expect(html).not.toContain('equiv-client.js');
  expect(html).not.toContain('ctm-stack-equiv');
});

for (const [name, device] of [['Pixel 7', 'Pixel 7'], ['iPhone 13', 'iPhone 13']]) {
  test.describe(name, () => {
    const descriptor = {...devices[device]};
    delete descriptor.defaultBrowserType;
    test.use(descriptor);
    test('phone: the argument is written, checked and shown without sideways scrolling', async ({page}) => {
      const cell = await open(page, 'equiv-chain');
      const small = await cell.locator('.ctm-equiv-input, .ctm-equiv-button').evaluateAll(list => list.filter(n => {
        const box = n.getBoundingClientRect(), style = getComputedStyle(n);
        return parseFloat(style.fontSize) < 16 || box.height < 43.5;
      }).map(n => n.className));
      expect(small).toEqual([]);
      await write(page, cell, ['x^2-5*x+6=0', '(x-2)*(x-3)=0', 'x=2 or x=3']);
      await check(cell);
      await expect(feedback(cell).locator('.math-fb-ok')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
      // Copy and Remove are icon buttons on the row of the box, 44px, with their words as names
      const row = cell.locator('.ctm-equiv-row').nth(1);
      const geometry = await row.evaluate(node => {
        const box = node.querySelector('.ctm-equiv-input').getBoundingClientRect(), box2 = ['.ctm-equiv-copy', '.ctm-equiv-remove'].map(s => node.querySelector(s));
        return box2.map(b => { const r = b.getBoundingClientRect(); return {dy: Math.abs((r.top + r.height / 2) - (box.top + box.height / 2)), width: r.width, height: r.height, name: b.getAttribute('aria-label')}; });
      });
      for (const button of geometry) { expect(button.dy).toBeLessThan(3); expect(button.width).toBeGreaterThanOrEqual(43.5); expect(button.height).toBeGreaterThanOrEqual(43.5); expect(button.name).toBeTruthy(); }
      await cell.screenshot({path: process.env.EQUIV_SHOTS ? `${process.env.EQUIV_SHOTS}/math-exercise-v2-cell-${name.replace(' ', '-').toLowerCase()}.png` : undefined});
      const wrong = await open(page, 'equiv-wrong-step');
      await write(page, wrong, ['x^2=4', 'x=2']);
      await check(wrong);
      await expect(feedback(wrong).locator('.math-equiv-argument')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    });
  });
}
