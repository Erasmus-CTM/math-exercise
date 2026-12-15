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

// --- AI feedback (copy mode: no provider is called, the page shows the prompt it would send)

// The page may reload once while its service worker takes control: wait for it before the page's scripts are used from the test.
async function settlePage(page) {
  await page.waitForLoadState('load');
  await page.waitForTimeout(2000);
  await page.waitForLoadState('load');
  await expect(page.locator('.ctm-parsons-item').first()).toBeVisible();
}

// The user message of the prompt that copy mode shows, parsed.
async function copiedRequest(page, cell) {
  await page.evaluate(() => window.AIFeedback.saveConfig({...window.AIFeedback.loadConfig(), mode: 'copy'}));
  await cell.locator('.math-feedback-btn').click();
  const prompt = cell.locator('.ai-feedback-prompt');
  await expect(prompt).toBeVisible();
  const text = await prompt.textContent();
  return JSON.parse(text.slice(text.indexOf('\nUSER\n') + 6).trim());
}
const answerOf = request => request.responses[0].value;

test('Feedback after Check sends the arranged steps, and says nothing about internal keys', async ({page}) => {
  const cell = await open(page, 'parsons-odd-square');
  for (const key of ['b', 'a']) await place(page, cell, key);
  await grade(cell);
  await expect(cell.locator('.math-feedback-area .math-fb-partial, .math-feedback-area .math-fb-wrong')).toBeVisible();
  const request = await copiedRequest(page, cell);
  const answer = answerOf(request);
  expect(answer).toContain('Placed, in order:\n1. Then \\(n = 2k\\) for some integer \\(k\\).\n2. Assume \\(n\\) is even.');
  expect(answer).toContain('Not used: So \\(n^2 = 2(2k^2)\\) is even.; Then \\(n = 2k+1\\).');
  expect(request.task).toContain('Put the steps in order.');
  expect(request.task).toContain('Then \\(n = 2k+1\\).');   // the distractor is in the task text as well
  expect(request.evidence.map(item => item.label)).toContain('Private check assessment');   // Check ran: its result is used, not a new grade
  await expect(cell.locator('.math-feedback-area')).not.toContainText('enter an answer');
});

test('Feedback without Check sends the arrangement of a matching input; with nothing placed it asks for an answer', async ({page}) => {
  const cell = await open(page, 'parsons-matching');
  await settlePage(page);
  await page.evaluate(() => window.AIFeedback.saveConfig({...window.AIFeedback.loadConfig(), mode: 'copy'}));
  await cell.locator('.math-feedback-btn').click();
  await expect(cell.locator('.ai-feedback-output')).toContainText(/enter an answer first/i);
  await expect(cell.locator('.ai-feedback-prompt')).toHaveCount(0);
  await place(page, cell, 'f1');
  const request = await copiedRequest(page, cell);
  const answer = answerOf(request);
  expect(answer).toMatch(/Row 1 - Function: .* \| Derivative: /);
  expect(answer).toContain('\\(x^2\\)');
  expect(answer).toContain('(empty)');
  expect(answer).toContain('Not used: \\(\\sin x\\); \\(2x\\); \\(\\cos x\\)');
  expect(request.task).toContain('Match each function with its derivative.');
  for (const text of ['\\(\\sin x\\)', '\\(2x\\)', '\\(\\cos x\\)']) expect(request.task).toContain(text);
});

// The layout button, fully visible in every mode: inside its widget, not covered by anything, with its label showing.
const flipProbe = page => page.evaluate(() => [...document.querySelectorAll('.ctm-parsons')].map(widget => {
  const button = widget.querySelector('.ctm-parsons-flip');
  button.scrollIntoView({block: 'center'});
  const box = button.getBoundingClientRect(), outer = widget.getBoundingClientRect(), label = button.querySelector('.ctm-parsons-flip-text').getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + 6, box.top + 6), hit2 = document.elementFromPoint(box.right - 6, box.bottom - 6);
  const inside = r => r.left >= outer.left && r.right <= outer.right && r.top >= outer.top && r.bottom <= outer.bottom;
  return {mode: widget.dataset.mode, shown: box.width > 0, inside: inside(box), label: label.width > 0 && inside(label) && button.querySelector('.ctm-parsons-flip-text').textContent.trim() !== '',
    covered: !(button.contains(hit) && button.contains(hit2))};
}));

test('the layout button is fully visible, with its label, in every mode and after it is used', async ({page}) => {
  await page.goto('/parsons-examples.html', {waitUntil: 'domcontentloaded'});
  await settlePage(page);
  for (const round of [0, 1]) {
    const probes = await flipProbe(page);
    expect(probes.map(probe => probe.mode).sort()).toEqual(['grid', 'group', 'proof', 'proof', 'proof']);
    for (const probe of probes) expect(probe, JSON.stringify(probe)).toMatchObject({shown: true, inside: true, label: true, covered: false});
    if (round === 0) for (const flip of await page.locator('.ctm-parsons-flip').all()) { await flip.scrollIntoViewIfNeeded(); await flip.click(); }
  }
});

test('every button the drag-and-drop input shows has a visible name', async ({page}) => {
  await page.goto('/parsons-examples.html', {waitUntil: 'domcontentloaded'});
  await settlePage(page);
  const cells = page.locator('.math-exercise-cell[data-mode="parsons"]');
  expect(await cells.count()).toBeGreaterThanOrEqual(5);
  for (const width of [1100, 700, 390]) {
    await page.setViewportSize({width, height: 1500});
    await page.waitForTimeout(300);
    const buttons = await page.locator('.ctm-parsons-toolbar button').evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      const text = [...node.childNodes].filter(child => !(child.nodeType === 1 && child.getAttribute('aria-hidden') === 'true')).map(child => child.textContent).join('').trim();
      return {shown: box.width > 0 && box.height > 0, text, label: node.getAttribute('aria-label') || '', cls: node.className};
    }));
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const button of buttons) if (button.shown) expect(button.text || button.label, `a ${button.cls} button without a name at ${width}px`).not.toBe('');
  }
});
