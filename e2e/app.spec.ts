import { test, expect, type Page } from '@playwright/test';
import { markdown, newNote, openNote, start, tile } from './helpers';

const editor = (page: Page) => page.locator('.ProseMirror');

test.beforeEach(async ({ page }) => {
  await start(page);
});

test('opens on the files screen in dark mode, and a click opens a note full screen', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await openNote(page, 'Welcome');
  await expect(page.locator('.home')).toBeHidden();
  await expect(editor(page)).toBeVisible();
  await expect(page.locator('.back-label')).toHaveText('Notes');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.home')).toBeVisible();
  await expect(tile(page, 'Welcome')).toBeFocused();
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
  await page.locator('.back-btn').click();
  await expect(tile(page, 'Plans')).toBeVisible();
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
  await expect(tile(page, 'Keep me')).toContainText('remember this'); // preview on the tile
  await openNote(page, 'Keep me');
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

test('search all notes from the files screen, and quick open', async ({ page }) => {
  await page.keyboard.type('stays out'); // typing on the files screen goes to search
  await expect(page.locator('.home-search input')).toBeFocused();
  await expect(page.locator('.result')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.title-input')).toHaveValue('App ideas');
  await expect(page.locator('.back-label')).toHaveText('Ideas');
  await page.keyboard.press('Control+o');
  await page.keyboard.type('welc');
  await page.keyboard.press('Enter');
  await expect(page.locator('.title-input')).toHaveValue('Welcome');
});

test('ships its own DejaVu Sans Mono for systems without it (Windows)', async ({ page }) => {
  const faces = await page.evaluate(async () => (await document.fonts.load('16px "DejaVu Mono"')).length);
  expect(faces).toBeGreaterThan(0);
});
