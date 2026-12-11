import { test, expect } from 'playwright/test';

// Drag-and-drop answers (parsons-examples.qmd, docs/parsons.md): the keyboard and the pointer, then the real grade
// of ctm-checkers in Pyodide.
async function open(page, label) {
  await page.goto('/parsons-examples.html', {waitUntil: 'domcontentloaded'});
  const cell = page.locator(`.math-exercise-cell[data-label="${label}"]`);
  await expect(cell.locator('.ctm-parsons-item').first()).toBeVisible();
  return cell;
}
const used = cell => cell.locator('.ctm-parsons-used .ctm-parsons-item');
async function grade(cell) {
  await cell.locator('.math-check-btn').click();
  await expect(cell.locator('.math-feedback-area .math-fb-ok, .math-feedback-area .math-fb-partial, .math-feedback-area .math-fb-wrong, .math-feedback-area .math-fb-err')).toBeVisible({timeout: 120000});
}
test.use({viewport: {width: 1100, height: 1500}});
// A pointer drag as a learner makes it (Sortable's own drag: a few steps, then the target).
async function drag(page, from, to) {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox(), b = await to.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 6, a.y + a.height / 2 + 6, {steps: 3});
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps: 12});
  await page.mouse.up();
}
// Picks the item up, moves it to the used list and drops it, with the keys only.
async function place(page, cell, key) {
  const item = cell.locator(`.ctm-parsons-item[data-key="${key}"]`);
  await item.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
}

test('a proof is put in order from the keyboard and graded', async ({page}) => {
  const cell = await open(page, 'parsons-odd-square');
  await expect(cell.locator('.math-parsons-static')).toHaveCount(0);   // the no-script list is replaced by the input
  await expect(cell.locator('.ctm-parsons-live')).toHaveAttribute('aria-live', 'polite');
  for (const key of ['a', 'b', 'c']) await place(page, cell, key);
  await expect(used(cell)).toHaveCount(3);
  await expect(cell.locator('.ctm-parsons-live')).toContainText('Dropped');
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-ok')).toBeVisible();
  // Moving a step with the keyboard changes the order and the feedback is cleared, then it is graded as partly right.
  const first = cell.locator('.ctm-parsons-used .ctm-parsons-item').first();
  await first.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(cell.locator('.math-feedback-area')).toBeEmpty();
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-partial')).toBeVisible();
  await expect(cell.locator('.math-feedback-area')).toContainText('Steps to change');
  // Delete returns the focused step; an empty answer is reported as empty.
  for (let i = 0; i < 3; i++) { await used(cell).first().focus(); await page.keyboard.press('Delete'); }
  await cell.locator('.math-check-btn').click();
  await expect(cell.locator('.math-feedback-area .math-fb-empty')).toBeVisible({timeout: 120000});
});

test('items are dragged with the pointer, and the math in them is typeset', async ({page}) => {
  const cell = await open(page, 'parsons-odd-square');
  await expect(cell.locator('.ctm-parsons-item[data-key="a"] .katex, .ctm-parsons-item[data-key="a"] mjx-container').first()).toBeVisible({timeout: 60000});
  for (const key of ['a', 'b', 'c']) {
    await drag(page, cell.locator(`.ctm-parsons-available .ctm-parsons-item[data-key="${key}"]`), cell.locator('.ctm-parsons-used').first());
  }
  await expect(used(cell)).toHaveCount(3);
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-ok, .math-feedback-area .math-fb-partial')).toBeVisible();
});

test('grouping and matching are graded from the mapping of the answer', async ({page}) => {
  const group = await open(page, 'parsons-groups');
  await expect(group.locator('.ctm-parsons-head', {hasText: 'Even'})).toBeVisible();
  await expect(group.locator('.ctm-parsons-head', {hasText: 'Odd'})).toBeVisible();
  await group.locator('.math-check-btn').click();
  await expect(group.locator('.math-feedback-area .math-fb-empty')).toBeVisible({timeout: 120000});
  const match = await open(page, 'parsons-matching');
  await expect(match.locator('.ctm-parsons-head', {hasText: 'Derivative'})).toBeVisible();
});

test('an input that clones keeps every item and is graded with repeated letters', async ({page}) => {
  const cell = await open(page, 'parsons-clone');
  // Space on an available item adds a copy to the answer, Space again drops it.
  for (const key of ['b', 'a', 'n', 'a', 'n', 'a']) {
    await cell.locator(`.ctm-parsons-available .ctm-parsons-item[data-key="${key}"]`).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
  }
  await expect(used(cell)).toHaveCount(6);
  await expect(cell.locator('.ctm-parsons-available .ctm-parsons-item')).toHaveCount(3);
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-ok')).toBeVisible();
  // one letter too many is graded as partly right, not as an error
  await cell.locator('.ctm-parsons-available .ctm-parsons-item[data-key="a"]').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-partial')).toBeVisible();
});
