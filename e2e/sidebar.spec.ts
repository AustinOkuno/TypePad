import { test, expect, type Page } from '@playwright/test';

const sidebarRows = (page: Page) => page.locator('.tree > *');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.ProseMirror')).toBeVisible();
});

async function palette(page: Page, text: string) {
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('pin a note to the top from the right-click menu, and it survives a rename', async ({ page }) => {
  await page.locator('.tree-row.dir', { hasText: 'Ideas' }).click();
  await page.locator('.tree-row', { hasText: 'App ideas' }).click({ button: 'right' });
  await page.getByRole('button', { name: 'Pin to top' }).click();
  await expect(sidebarRows(page).first()).toHaveText('Pinned');
  await expect(sidebarRows(page).nth(1)).toContainText('App ideas');
  await expect(sidebarRows(page).nth(1)).toContainText('Ideas'); // shows its folder

  await page.locator('.tree-row.dir', { hasText: 'Ideas' }).click({ button: 'right' });
  await page.getByRole('button', { name: 'Rename…' }).click();
  await page.locator('.dialog input').fill('Projects');
  await page.keyboard.press('Enter');
  await expect(sidebarRows(page).nth(1)).toContainText('Projects');

  await page.reload();
  await expect(sidebarRows(page).first()).toHaveText('Pinned');
});

test("today's note is created once in Daily/ with a date heading", async ({ page }) => {
  await palette(page, "today's note");
  await expect(page.locator('.crumbs')).toHaveText('Daily');
  await expect(page.locator('.title-input')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('.ProseMirror h1')).toHaveCount(1);
  await page.keyboard.type('jotting');
  await palette(page, 'welcome');
  await palette(page, "today's note");
  await expect(page.locator('.ProseMirror')).toContainText('jotting');
});

test('sort by last edited from the palette', async ({ page }) => {
  await palette(page, 'sort notes by last edited');
  // Ideas folder holds the newer note in the seed? Folders always come first.
  await expect(page.locator('.tree-row').first()).toContainText('Ideas');
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('sort notes by');
  await expect(page.locator('.palette .item.sel')).toContainText('Sort notes by name');
});
