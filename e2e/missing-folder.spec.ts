import { test, expect } from '@playwright/test';

test('a notes folder moved in the file manager is asked about, not shown as empty', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home .tile').first()).toBeVisible();
  await page.evaluate(() => {
    const key = 'typepad.memory.v1';
    const store = JSON.parse(localStorage.getItem(key) ?? '{}');
    store.dirMissing = true;
    store.settings = { ...store.settings, zoom: 100 };
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.reload();
  const dlg = page.getByRole('dialog', { name: 'Notes folder not found' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Your notes are fine');
  await expect(dlg.getByRole('button', { name: 'Find my notes folder…' })).toBeFocused();
  await dlg.getByRole('button', { name: 'Start a new empty folder' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.home')).toBeVisible();
});

test('first run never asks', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('typepad.memory.v1', JSON.stringify({ files: {}, dirs: [], settings: {}, dirMissing: true })));
  await page.reload();
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Notes folder not found' })).toHaveCount(0);
});
