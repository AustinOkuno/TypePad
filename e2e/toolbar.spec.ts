import { test, expect, type Page } from '@playwright/test';
import { markdown, newNote, start } from './helpers';

const press = (page: Page, title: string) => page.locator(`.toolbar [title^="${title}"]`).dispatchEvent('mousedown');
async function pick(page: Page, cls: string, label: string) {
  await page.locator(`.toolbar .${cls}`).dispatchEvent('mousedown');
  await page.locator('.tb-pop .tb-item', { hasText: new RegExp(`^${label}$`) }).dispatchEvent('mousedown');
}

test.beforeEach(async ({ page }) => {
  await start(page);
  await newNote(page);
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
});

test('the title sits top-left next to the back arrow, not on the page', async ({ page }) => {
  await expect(page.locator('.topbar .title-input')).toHaveValue('Plan');
  await expect(page.locator('.page .title-input')).toHaveCount(0);
});

test('bold, lists and Normal text / headings from the toolbar', async ({ page }) => {
  await page.keyboard.type('Big idea');
  await pick(page, 'tb-style', 'Heading 2');
  await expect(page.locator('.ProseMirror h2')).toHaveText('Big idea');
  await expect(page.locator('.tb-style')).toHaveAttribute('data-value', '2');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await press(page, 'Bulleted list');
  await press(page, 'Bold');
  await page.keyboard.type('first');
  await expect(page.locator('.toolbar [title^="Bold"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await markdown(page)).trim()).toBe('## Big idea\n\n- **first**');
});

test('colour, highlight, size and font are saved and come back after reopening', async ({ page }) => {
  await page.keyboard.type('hello world');
  await page.keyboard.press('Shift+Home');
  await press(page, 'Text color');
  await page.locator('.tb-pop .tb-swatch').first().dispatchEvent('mousedown');
  await press(page, 'Increase font size');
  await press(page, 'Increase font size');
  await expect(page.locator('.tb-size')).toHaveValue('18');
  await pick(page, 'tb-font', 'Georgia');
  await press(page, 'Highlight color');
  await page.locator('.tb-pop .tb-swatch').first().dispatchEvent('mousedown');
  const md = await markdown(page);
  expect(md).toContain('<span style=');
  expect(md).toContain('<mark');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 3000 });

  await page.keyboard.press('Alt+ArrowLeft');
  await page.locator('.tile', { hasText: 'Plan' }).click();
  const span = page.locator('.ProseMirror span[style*="font-size"]');
  await expect(span).toHaveCSS('font-size', '18px');
  await expect(span).toHaveCSS('font-family', /Georgia/);
  await expect(page.locator('.ProseMirror mark')).toHaveText('hello world');
});

test('align and line spacing, by toolbar and Docs shortcuts', async ({ page }) => {
  await page.keyboard.type('middle');
  await page.keyboard.press('Control+Shift+e');
  await expect(page.locator('.ProseMirror p').first()).toHaveCSS('text-align', 'center');
  await press(page, 'Align');
  await page.locator('.tb-pop [title^="Right align"]').dispatchEvent('mousedown');
  await expect(page.locator('.ProseMirror p').first()).toHaveCSS('text-align', 'right');
  await press(page, 'Line spacing');
  await page.locator('.tb-pop .tb-item', { hasText: 'Double' }).dispatchEvent('mousedown');
  expect(await markdown(page)).toContain('line-height: 2.4');
});

test('zoom box and Ctrl+= / Ctrl+0 zoom the page, not the text size', async ({ page }) => {
  await pick(page, 'tb-zoom', '150%');
  await expect(page.locator('.page')).toHaveCSS('zoom', '1.5');
  await page.keyboard.press('Control+0');
  await expect(page.locator('.tb-zoom')).toHaveText('100%');
  await page.keyboard.press('Control+=');
  await expect(page.locator('.tb-zoom')).toHaveText('125%');
});

test('More menu: strikethrough and clear formatting', async ({ page }) => {
  await page.keyboard.type('gone');
  await page.keyboard.press('Shift+Home');
  await press(page, 'More');
  await page.locator('.tb-pop .tb-item', { hasText: 'Strikethrough' }).dispatchEvent('mousedown');
  expect((await markdown(page)).trim()).toBe('~~gone~~');
  await press(page, 'More');
  await page.locator('.tb-pop .tb-item', { hasText: 'Clear formatting' }).dispatchEvent('mousedown');
  expect((await markdown(page)).trim()).toBe('gone');
});
