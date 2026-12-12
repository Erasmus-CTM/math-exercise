import { test, expect, devices } from 'playwright/test';

// Equivalence reasoning cells (equiv-examples.qmd, docs/equiv.md): an argument is written line by line and graded by STACK's own equivalence
// tests in the Maxima runtime that ctm-stack serves. The runtime comes from the page's own server, only when a cell is checked, and Python is
// not started for such a page.
const PAGE = '/equiv-examples.html';
const ORIGIN = 'http://127.0.0.1:4173';
const RUNTIME = /\/(runtime-v3\/|equiv-worker\.js|equiv-language\.json)/;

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
      const wrong = await open(page, 'equiv-wrong-step');
      await write(page, wrong, ['x^2=4', 'x=2']);
      await check(wrong);
      await expect(feedback(wrong).locator('.math-equiv-argument')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    });
  });
}
