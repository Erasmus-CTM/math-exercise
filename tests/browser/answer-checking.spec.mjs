import { test, expect } from 'playwright/test';

// How an answer is checked, saved and announced (answer-checking-tests.qmd): the score on the screen and the
// saved score are one grade, Enter and Ctrl+Enter check as documented, and each check gives one short spoken result.
const PAGE = '/answer-checking-tests.html';
async function open(page, label) {
  await page.goto(PAGE, {waitUntil: 'domcontentloaded'});
  const cell = page.locator(`.math-exercise-cell[data-label="${label}"]`);
  await cell.locator('.math-exercise-toggle').click();
  await expect(cell.locator('.math-input').first()).toBeVisible();
  return cell;
}
const done = cell => cell.locator('.math-feedback-area .math-fb-ok, .math-feedback-area .math-fb-partial, .math-feedback-area .math-fb-wrong, .math-feedback-area .math-fb-err, .math-feedback-area .math-fb-empty').first();
async function check(cell) {
  await cell.locator('.math-check-btn').click();
  await expect(done(cell)).toBeVisible({timeout: 150000});
}
// The saved record of one exercise, as the shared store keeps it in the browser.
const saved = (page, label) => page.evaluate(label => {
  const key = Object.keys(localStorage).find(name => name.endsWith('|' + label));
  return key ? JSON.parse(localStorage[key]) : null;
}, label);
test.use({viewport: {width: 1100, height: 1500}});

test('a blank field earns zero, and the saved score is the score on the screen, also after a reload', async ({page}) => {
  const cell = await open(page, 'two-fields-partial');
  await cell.locator('.math-input').nth(0).fill('5');
  await check(cell);
  await expect(cell.locator('.math-fb-score')).toContainText(/50\s*%/);
  await expect(cell.locator('.math-feedback-area')).toContainText('Please enter an answer');
  await expect.poll(async () => (await saved(page, 'two-fields-partial'))?.result?.score).toBe(0.5);
  const record = await saved(page, 'two-fields-partial');
  expect(record.result.status).toBe('partial');
  await page.reload({waitUntil: 'domcontentloaded'});
  const again = page.locator('.math-exercise-cell[data-label="two-fields-partial"]');
  await again.locator('.math-exercise-toggle').click();
  await expect(again.locator('.math-input').nth(0)).toHaveValue('5');
  await expect(again.locator('.math-input').nth(1)).toHaveValue('');
  await expect(again.locator('.math-saved-result')).toContainText(/50\s*%/);
  expect((await saved(page, 'two-fields-partial')).result.score).toBe(0.5);
});

test('a field that cannot be read earns zero, shows its message, and the saved score is the score on the screen', async ({page}) => {
  const cell = await open(page, 'two-fields-partial');
  await cell.locator('.math-input').nth(0).fill('5');
  await cell.locator('.math-input').nth(1).fill('7+');
  await check(cell);
  await expect(cell.locator('.math-fb-score')).toContainText(/50\s*%/);
  await expect(cell.locator('.math-fb-err')).toHaveCount(1);
  await expect(cell.locator('.math-exercise-status')).toHaveText('1 of 2 correct. Overall score: 50%.');
  await expect.poll(async () => (await saved(page, 'two-fields-partial'))?.result?.score).toBe(0.5);
  expect((await saved(page, 'two-fields-partial')).result.status).toBe('partial');
});

// Typing slips the checker refuses before it reads them (not just the ones it reports): the field earns zero, says
// so, and the other fields are graded and saved, also after a reload.
for (const slip of ['(', 'x=', 'sin(', '@']) {
  test(`a refused text "${slip}" in one field earns zero, the other field keeps its share, saved and after a reload`, async ({page}) => {
    const cell = await open(page, 'two-fields-partial');
    await cell.locator('.math-input').nth(0).fill('5');
    await cell.locator('.math-input').nth(1).fill(slip);
    await check(cell);
    await expect(cell.locator('.math-fb-score')).toContainText(/50\s*%/);
    await expect(cell.locator('.math-fb-ok')).toHaveCount(1);
    await expect(cell.locator('.math-fb-err')).toHaveCount(1);
    await expect(cell.locator('.math-exercise-status')).toHaveText('1 of 2 correct. Overall score: 50%.');
    await expect.poll(async () => (await saved(page, 'two-fields-partial'))?.result?.score).toBe(0.5);
    expect((await saved(page, 'two-fields-partial')).result.status).toBe('partial');
    await page.reload({waitUntil: 'domcontentloaded'});
    const again = page.locator('.math-exercise-cell[data-label="two-fields-partial"]');
    await again.locator('.math-exercise-toggle').click();
    await expect(again.locator('.math-input').nth(1)).toHaveValue(slip);
    await expect(again.locator('.math-saved-result')).toContainText(/50\s*%/);
    expect((await saved(page, 'two-fields-partial')).result.score).toBe(0.5);
  });
}

test('a page with no answer at all is not saved as an attempt', async ({page}) => {
  const cell = await open(page, 'two-fields-partial');
  await cell.locator('.math-check-btn').click();
  await expect(cell.locator('.math-feedback-area .math-fb-empty').first()).toBeVisible({timeout: 150000});
  await expect(cell.locator('.math-exercise-status')).toHaveText('Please enter an answer.');
  expect((await saved(page, 'two-fields-partial'))?.result).toBeUndefined();
});

test('Enter checks a one-line field', async ({page}) => {
  const cell = await open(page, 'one-line');
  expect(await cell.locator('.math-input').evaluate(el => el.tagName)).toBe('INPUT');
  await cell.locator('.math-input').fill('5');
  await cell.locator('.math-input').press('Enter');
  await expect(cell.locator('.math-fb-ok')).toBeVisible({timeout: 150000});
});

test('Ctrl+Enter also checks a one-line field, once', async ({page}) => {
  const cell = await open(page, 'one-line');
  await cell.locator('.math-check-btn').evaluate(button => {
    window.__checks = 0;
    button.addEventListener('click', () => { window.__checks++; });
  });
  await cell.locator('.math-input').fill('5');
  await cell.locator('.math-input').press('Control+Enter');
  await expect(cell.locator('.math-fb-ok')).toBeVisible({timeout: 150000});
  expect(await page.evaluate(() => window.__checks)).toBe(1);
});

test('in a two-line field Enter adds a line, and Ctrl+Enter or Cmd+Enter checks', async ({page}) => {
  const cell = await open(page, 'two-line');
  const field = cell.locator('.math-input');
  expect(await field.evaluate(el => el.tagName)).toBe('TEXTAREA');
  await field.click();
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('5\n');
  await expect(cell.locator('.math-feedback-area .math-fb-ok, .math-feedback-area .math-fb-checking, .math-feedback-area .math-fb-wrong')).toHaveCount(0);
  await page.keyboard.press('Control+Enter');
  await expect(cell.locator('.math-fb-ok')).toBeVisible({timeout: 150000});
  await field.fill('6');
  await page.keyboard.press('Meta+Enter');
  await expect(cell.locator('.math-fb-wrong')).toBeVisible({timeout: 150000});
  await expect(field).toHaveValue('6');
});

test('each check gives one short result to a polite live region', async ({page}) => {
  const cell = await open(page, 'two-fields-partial');
  const region = cell.locator('.math-exercise-status');
  await expect(region).toHaveAttribute('role', 'status');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await expect(region).toHaveAttribute('aria-atomic', 'true');
  expect(await cell.locator('.math-feedback-area').getAttribute('aria-live')).toBeNull();
  // Every text the region takes, in order.
  await region.evaluate(el => {
    window.__spoken = [];
    new MutationObserver(() => { if (el.textContent) window.__spoken.push(el.textContent); })
      .observe(el, {childList: true, characterData: true, subtree: true});
  });
  const spoken = () => page.evaluate(() => window.__spoken);
  await cell.locator('.math-input').nth(0).fill('5');
  await check(cell);
  await expect(region).toHaveText('1 of 2 correct. Overall score: 50%.');
  expect(await spoken()).toEqual(['1 of 2 correct. Overall score: 50%.']);
  // Typing again clears the old result; a new check gives one new text.
  await cell.locator('.math-input').nth(1).fill('7');
  await expect(region).toHaveText('');
  await check(cell);
  await expect(region).toHaveText('2 of 2 correct. Overall score: 100%.');
  expect(await spoken()).toEqual(['1 of 2 correct. Overall score: 50%.', '2 of 2 correct. Overall score: 100%.']);
});

test('a single answer says correct or not correct, once', async ({page}) => {
  const cell = await open(page, 'one-line');
  const region = cell.locator('.math-exercise-status');
  await cell.locator('.math-input').fill('4');
  await check(cell);
  await expect(region).toHaveText('Not correct – try again.');
  await cell.locator('.math-input').fill('5');
  await check(cell);
  await expect(region).toHaveText('Correct!');
});
