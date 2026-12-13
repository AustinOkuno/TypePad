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

test('one list: folders and notes together, newest first, with pins on top', async ({ page }) => {
  await expect(page.locator('.home-section')).toHaveCount(0); // no Recent / Folders / Notes headings
  const names = () => page.locator('.tile .tile-name').allTextContents();
  // Editing a note inside Ideas brings the folder to the front.
  await tile(page, 'Ideas').click();
  await openNote(page, 'App ideas');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' more');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 3000 });
  await page.keyboard.press('Alt+ArrowLeft');
  await page.locator('.crumb-home').click();
  expect((await names())[0]).toBe('Ideas');

  // Pin Welcome: it goes first, and stays pinned through a reload.
  await tile(page, 'Welcome').click({ button: 'right' });
  await page.getByRole('button', { name: 'Pin to top' }).click();
  await expect(page.locator('.tile').first()).toContainText('Welcome');
  await expect(page.locator('.tile').first().locator('.tile-pin')).toBeVisible();
  await page.waitForTimeout(500); // settings save is debounced
  await page.reload();
  await expect(page.locator('.tile').first()).toContainText('Welcome');
});

test('a pin survives renaming its folder', async ({ page }) => {
  await tile(page, 'Ideas').click();
  await tile(page, 'App ideas').click({ button: 'right' });
  await page.getByRole('button', { name: 'Pin to top' }).click();
  await page.locator('.crumb-home').click();
  await tile(page, 'Ideas').click({ button: 'right' });
  await page.getByRole('button', { name: 'Rename…' }).click();
  await page.locator('.dialog input').fill('Projects');
  await page.keyboard.press('Enter');
  await tile(page, 'Projects').click();
  await expect(tile(page, 'App ideas').locator('.tile-pin')).toBeVisible();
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

test('sort by name from the palette puts folders first, A-Z', async ({ page }) => {
  await palette(page, 'sort files by name');
  await expect(page.locator('.tile').first()).toHaveClass(/is-folder/);
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('sort files by');
  await expect(page.locator('.palette .item.sel')).toContainText('Sort files by last edited');
});

test('a new note left blank is not left behind; a titled one is kept', async ({ page }) => {
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.home')).toBeVisible();
  await expect(tile(page, 'Untitled')).toHaveCount(0);

  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await page.keyboard.type('Later');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tile(page, 'Later')).toBeVisible();
});
