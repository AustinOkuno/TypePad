import { test, expect } from '@playwright/test';
import { openNote, palette, start, tile } from './helpers';

test.beforeEach(async ({ page }) => {
  await start(page);
});

test('make a folder, go into it, and make a note inside', async ({ page }) => {
  await page.keyboard.press('Control+Shift+n');
  await page.locator('.dialog input').fill('Recipes');
  await page.keyboard.press('Enter');
  await tile(page, 'Recipes').click();
  await expect(page.locator('.crumb.current')).toHaveText('Recipes');
  await expect(page.locator('.home-empty')).toBeVisible();
  await page.getByRole('button', { name: 'New note' }).first().click();
  await expect(page.locator('.title-input')).toBeFocused();
  await page.keyboard.type('Pancakes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('flour, eggs, milk');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.crumb.current')).toHaveText('Recipes');
  await expect(tile(page, 'Pancakes')).toContainText('flour, eggs, milk');
  // Up a level: the folder counts its note.
  await page.keyboard.press('Backspace');
  await expect(tile(page, 'Recipes')).toContainText('1 item');
});

test('drag a note onto a folder, then back out via the breadcrumb', async ({ page }) => {
  await tile(page, 'Welcome').dragTo(tile(page, 'Ideas'));
  await expect(tile(page, 'Welcome')).toHaveCount(0);
  await tile(page, 'Ideas').click();
  await expect(tile(page, 'Welcome')).toBeVisible();
  await tile(page, 'Welcome').dragTo(page.locator('.crumb-home'));
  await expect(tile(page, 'Welcome')).toHaveCount(0);
  await page.locator('.crumb-home').click();
  await expect(tile(page, 'Welcome')).toBeVisible();
});

test('pin a note from the right-click menu, and it survives a folder rename', async ({ page }) => {
  await tile(page, 'Ideas').click();
  await tile(page, 'App ideas').click({ button: 'right' });
  await page.getByRole('button', { name: 'Pin to top' }).click();
  await page.locator('.crumb-home').click();
  const pinned = page.locator('.home-section', { hasText: 'Pinned' });
  await expect(pinned).toBeVisible();
  await expect(tile(page, 'App ideas')).toContainText('Ideas'); // shows its folder

  await tile(page, 'Ideas').click({ button: 'right' });
  await page.getByRole('button', { name: 'Rename…' }).click();
  await page.locator('.dialog input').fill('Projects');
  await page.keyboard.press('Enter');
  await expect(tile(page, 'App ideas')).toContainText('Projects');

  await page.reload();
  await expect(pinned).toBeVisible();
});

test('arrow keys move between tiles, Enter opens, and Back returns to the same tile', async ({ page }) => {
  await page.locator('.home-body').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.tile').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const name = (await page.locator('.tile:focus .tile-name').textContent())!;
  await page.keyboard.press('Enter');
  await expect(page.locator('.title-input')).toHaveValue(name);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tile(page, name)).toBeFocused();
});

test('list layout is one click away and remembered', async ({ page }) => {
  await page.getByRole('button', { name: 'Show as list' }).click();
  await expect(page.locator('.home')).toHaveClass(/list-layout/);
  await page.waitForTimeout(500); // settings save is debounced
  await page.reload();
  await expect(page.locator('.home')).toHaveClass(/list-layout/);
});

test('the top bar has no command palette button; Ctrl+Shift+P still opens it', async ({ page }) => {
  await expect(page.getByRole('button', { name: /Command palette/ })).toHaveCount(0);
  await page.keyboard.press('Control+Shift+p');
  await expect(page.locator('.palette')).toBeVisible();
});

test('trash a note with Delete, and Undo brings it back', async ({ page }) => {
  await tile(page, 'Welcome').focus();
  await page.keyboard.press('Delete');
  await expect(tile(page, 'Welcome')).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(tile(page, 'Welcome')).toBeVisible();
});

test("today's note is created once in Daily/ with a date heading", async ({ page }) => {
  await palette(page, "today's note");
  await expect(page.locator('.back-label')).toHaveText('Daily');
  await expect(page.locator('.title-input')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('.ProseMirror h1')).toHaveCount(1);
  await page.keyboard.type('jotting');
  await palette(page, 'welcome');
  await palette(page, "today's note");
  await expect(page.locator('.ProseMirror')).toContainText('jotting');
});

test('sort by last edited from the palette', async ({ page }) => {
  await openNote(page, 'Welcome');
  await page.keyboard.press('End');
  await page.keyboard.type(' edited');
  await page.keyboard.press('Alt+ArrowLeft');
  await palette(page, 'sort notes by last edited');
  await expect(page.locator('.tile.is-note').first()).toContainText('Welcome');
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('sort notes by');
  await expect(page.locator('.palette .item.sel')).toContainText('Sort notes by name');
});
