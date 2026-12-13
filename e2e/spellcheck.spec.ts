import { test, expect, type Page } from '@playwright/test';

const editor = (page: Page) => page.locator('.ProseMirror');
const text = (page: Page) => page.evaluate(() => (window as any).typepad.editor.state.doc.textContent as string);

async function newNote(page: Page) {
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toHaveValue(/^Untitled/);
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.home .tile').first()).toBeVisible();
});

test('autocorrect fixes typos and Backspace undoes it', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('i dont like teh ');
  expect(await text(page)).toBe("I don't like the ");
  await page.keyboard.press('Backspace');
  expect(await text(page)).toBe("I don't like teh ");
  await page.keyboard.press('Backspace');
  expect(await text(page)).toBe("I don't like teh");
});

test('misspelled words get a red underline and right-click suggestions', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('hello wrld today');
  const bad = page.locator('.spell-error');
  await expect(bad).toHaveCount(1);
  await expect(bad).toHaveText('wrld');
  await expect(bad).toHaveCSS('text-decoration-line', 'underline');

  await bad.click({ button: 'right' });
  const menu = page.locator('.menu');
  await expect(menu.getByRole('button', { name: 'world', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Add to dictionary' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Ignore' })).toBeVisible();
  await menu.getByRole('button', { name: 'world', exact: true }).click();
  expect(await text(page)).toBe('hello world today');
  await expect(bad).toHaveCount(0);
});

test('left-click a red word: a Docs-style card offers the fix, Ignore and more', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('hello wrld today and teh end');
  await page.locator('.spell-error', { hasText: 'wrld' }).click();
  const card = page.locator('.spell-card');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Change to “world”' }).click();
  await expect(card).toBeHidden();
  expect(await text(page)).toBe('hello world today and the end'); // autocorrect fixed "teh" already

  await page.keyboard.press('End');
  await page.keyboard.type(' zorbl ');
  await page.locator('.spell-error', { hasText: 'zorbl' }).click();
  await card.getByRole('button', { name: 'Ignore' }).click();
  await expect(page.locator('.spell-error')).toHaveCount(0);

  // Escape and typing elsewhere close it; "More options" opens the full menu.
  await page.keyboard.press('End');
  await page.keyboard.type('blorft. ');
  await page.locator('.spell-error', { hasText: 'blorft' }).click();
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await page.waitForTimeout(600); // two quick clicks would be a double-click (selects the word)
  await page.locator('.spell-error', { hasText: 'blorft' }).click();
  await card.getByRole('button', { name: 'More options' }).click();
  await expect(page.locator('.menu').getByRole('button', { name: 'Add to dictionary' })).toBeVisible();
});

test('add to dictionary is remembered, ignore is not', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('Okuno zorbl today');
  await expect(page.locator('.spell-error')).toHaveCount(2);

  await page.locator('.spell-error', { hasText: 'Okuno' }).click({ button: 'right' });
  await page.locator('.menu').getByRole('button', { name: 'Add to dictionary' }).click();
  await page.locator('.spell-error', { hasText: 'zorbl' }).click({ button: 'right' });
  await page.locator('.menu').getByRole('button', { name: 'Ignore' }).click();
  await expect(page.locator('.spell-error')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).typepad.settings.customWords)).toEqual(['Okuno']);

  // After a restart the added word is still known; the ignored one is flagged again.
  await page.waitForTimeout(500); // settings save is debounced
  await page.reload();
  await page.locator('.tile', { hasText: 'Welcome' }).click();
  await expect(editor(page)).toBeVisible();
  await page.evaluate(() => (window as any).typepad.editor.commands.setContent('Okuno zorbl today', { contentType: 'markdown' }));
  await expect(page.locator('.spell-error')).toHaveText(['zorbl']);
});

test('the spellcheck setting turns underlines off', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('wrld ');
  await expect(page.locator('.spell-error')).toHaveCount(1);
  await page.evaluate(() => (window as any).typepad.updateSettings({ spellcheck: false }));
  await expect(page.locator('.spell-error')).toHaveCount(0);
  await page.evaluate(() => (window as any).typepad.updateSettings({ spellcheck: true }));
  await expect(page.locator('.spell-error')).toHaveCount(1);
});
