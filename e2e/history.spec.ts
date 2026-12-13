import { test, expect } from '@playwright/test';

test('restore an earlier version of a note, and undo it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.home .tile').first()).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('first draft');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 3000 });
  await page.keyboard.press('Control+a');
  await page.keyboard.type('second take');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 3000 });

  await page.keyboard.press('Control+Alt+Shift+h');
  await expect(page.locator('.history-item')).not.toHaveCount(0);
  await page.locator('.history-item').first().click(); // newest earlier version
  await expect(page.locator('.history-preview')).toContainText('first draft');
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(page.locator('.ProseMirror')).toContainText('first draft');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.ProseMirror')).toContainText('second take');
});
