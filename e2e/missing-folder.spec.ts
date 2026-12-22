import { test, expect } from '@playwright/test';

test('a notes folder moved in the file manager is asked about, not shown as empty', async ({ page }) => {
  await page.addInitScript(() => {
    const store = { files: { 'Plan.md': { content: 'x', modified: 1 } }, dirs: [], settings: { zoom: 100 }, dirMissing: true };
    localStorage.setItem('typepad.memory.v1', JSON.stringify(store));
  });
  await page.goto('/');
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

test('a folder that had notes and is now empty is asked about too', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home .tile').first()).toBeVisible();
  // TypePad remembers this folder had notes.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('typepad.memory.v1') ?? '{}').settings?.notesSeen)).toBe('(browser storage)');
  await page.evaluate(() => {
    const key = 'typepad.memory.v1';
    const store = JSON.parse(localStorage.getItem(key)!);
    store.files = {};
    store.dirs = [];
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.reload();
  const dlg = page.getByRole('dialog', { name: 'Notes folder not found' });
  await expect(dlg).toContainText('that folder is empty now');
});

test('moving the folder away while TypePad is open asks on the next focus, and nothing is saved there', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home .tile').first()).toBeVisible();
  await page.evaluate(async () => {
    const app = (window as any).typepad;
    app.backend.store.dirMissing = true;
    window.dispatchEvent(new Event('focus'));
  });
  const dlg = page.getByRole('dialog', { name: 'Notes folder not found' });
  await expect(dlg).toContainText('isn’t there anymore');
  const err = await page.evaluate(() => (window as any).typepad.backend.writeNote('x.md', 'x').then(() => 'saved', (e: Error) => e.message));
  expect(err).toContain('missing');
});
