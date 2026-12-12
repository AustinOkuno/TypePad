import { test, expect, type Page } from '@playwright/test';

const editor = (page: Page) => page.locator('.ProseMirror');
/** Ctrl+N creates the file asynchronously; wait until the title is ready like a person would. */
async function newNote(page: Page) {
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await expect(page.locator('.title-input')).toHaveValue(/^Untitled/);
}
const markdown = (page: Page) => page.evaluate(() => (window as any).typepad.editor.getMarkdown() as string);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(editor(page)).toBeVisible();
});

test('opens the welcome note in dark mode by default', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.title-input')).toHaveValue('Welcome');
  await expect(page.locator('.tree-row.active')).toContainText('Welcome');
});

test('smart typing turns markdown shortcuts into lists, headings and checkboxes', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('Plans');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Heading');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- apples');
  await page.keyboard.press('Enter');
  await page.keyboard.type('pears');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. first');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] call mum');
  expect((await markdown(page)).trim()).toBe('# Heading\n\n- apples\n- pears\n\n1. first\n\n- [ ] call mum');
  await expect(page.locator('.tree-row.active')).toContainText('Plans');
});

test('Google Docs shortcuts: bold, italic, lists', async ({ page }) => {
  await newNote(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('bold');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' ');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('it');
  await page.keyboard.press('Control+i');
  await page.keyboard.press('Control+Shift+8');
  expect((await markdown(page)).trim()).toBe('- **bold** *it*');
  await page.keyboard.press('Control+Shift+8');
  await page.keyboard.press('Control+Shift+7');
  expect((await markdown(page)).trim()).toBe('1. **bold** *it*');
});

test('autosaves and survives a reload', async ({ page }) => {
  await newNote(page);
  await page.keyboard.type('Keep me');
  await page.keyboard.press('Enter');
  await page.keyboard.type('remember this');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 3000 });
  await page.reload();
  await expect(page.locator('.title-input')).toHaveValue('Keep me');
  await expect(editor(page)).toContainText('remember this');
});

test('find and replace', async ({ page }) => {
  await newNote(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('cat hat cat');
  await page.keyboard.press('Control+h');
  await page.locator('.findbar input[aria-label="Find"]').fill('cat');
  await expect(page.locator('.findbar .count')).toHaveText('1 of 2');
  await page.locator('.findbar input[aria-label="Replace with"]').fill('dog');
  await page.getByRole('button', { name: 'All' }).click();
  expect((await markdown(page)).trim()).toBe('dog hat dog');
});

test('command palette runs commands', async ({ page }) => {
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('theme light');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('folders, search and quick open', async ({ page }) => {
  await page.locator('.tree-row.dir', { hasText: 'Ideas' }).click();
  await page.locator('.tree-row', { hasText: 'App ideas' }).click();
  await expect(page.locator('.crumbs')).toHaveText('Ideas');
  await page.locator('.search input').fill('stays out');
  await expect(page.locator('.hit')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+o');
  await page.keyboard.type('welc');
  await page.keyboard.press('Enter');
  await expect(page.locator('.title-input')).toHaveValue('Welcome');
});

test('ships its own DejaVu Sans Mono for systems without it (Windows)', async ({ page }) => {
  const faces = await page.evaluate(async () => (await document.fonts.load('16px "DejaVu Mono"')).length);
  expect(faces).toBeGreaterThan(0);
});
