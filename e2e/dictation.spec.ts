import { test, expect, type Page } from '@playwright/test';

// The browser build has no real mic or whisper; a scripted fake stands in
// (src/dictation/fake.ts). Rust capture/transcription is covered by cargo test.
async function setup(page: Page, fake: object | null) {
  await page.goto('/');
  await page.evaluate((f) => {
    localStorage.clear();
    if (f) localStorage.setItem('typepad.fakeDictation', JSON.stringify(f));
  }, fake);
  await page.reload();
  await expect(page.locator('.home .tile').first()).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Note:');
}
const markdown = (page: Page) => page.evaluate(() => (window as any).typepad.editor.getMarkdown() as string);
const indicator = (page: Page) => page.locator('.dictation-indicator');

test('first use downloads the model with a progress bar, then Ctrl+Shift+D dictates at the cursor', async ({ page }) => {
  await setup(page, { mic: true, modelReady: false, text: 'hello from my voice', downloadMs: 1500 });
  await page.keyboard.press('Control+Shift+D');
  const dialog = page.locator('.dictation-dialog');
  await expect(dialog).toContainText('one-time 148 MB download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  await expect(dialog.locator('progress')).toBeVisible();
  await expect(dialog).toContainText(/MB of 148 MB/);
  await expect(dialog).toBeHidden();
  await expect(indicator(page)).toBeVisible();
  await expect(indicator(page)).toContainText('Listening 0:0');
  await expect(indicator(page)).toBeInViewport();
  await page.keyboard.press('Control+Shift+D');
  await expect(indicator(page)).toBeHidden();
  await expect.poll(() => markdown(page)).toContain('Note: hello from my voice');
  // The model is kept: the second time goes straight to listening.
  await page.keyboard.press('Control+Shift+D');
  await expect(indicator(page)).toContainText('Listening');
  await expect(page.locator('.dictation-dialog')).toHaveCount(0);
  await indicator(page).click();
  await expect.poll(() => markdown(page)).toContain('Note: hello from my voice hello from my voice');
});

test('palette command starts dictation; Escape cancels it', async ({ page }) => {
  await setup(page, { mic: true, modelReady: true, text: 'should not appear' });
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('dictate');
  await page.keyboard.press('Enter');
  await expect(indicator(page)).toContainText('Listening');
  await page.keyboard.press('Escape');
  await expect(indicator(page)).toBeHidden();
  await expect(page.locator('.toast')).toContainText('Dictation cancelled');
  expect(await markdown(page)).not.toContain('should not appear');
});

test('no microphone: a friendly message, nothing breaks', async ({ page }) => {
  await setup(page, { mic: false, modelReady: true });
  await page.keyboard.press('Control+Shift+D');
  await expect(page.locator('.toast')).toContainText('No microphone found');
  await expect(indicator(page)).toBeHidden();
  await page.keyboard.type(' still typing');
  expect((await markdown(page)).trim()).toBe('Note: still typing');
});

test('declining the model download leaves things as they were', async ({ page }) => {
  await setup(page, { mic: true, modelReady: false });
  await page.keyboard.press('Control+Shift+D');
  await page.locator('.dictation-dialog').getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('.overlay')).toHaveCount(0);
  await expect(indicator(page)).toBeHidden();
});

test('in a plain browser, dictation explains it needs the desktop app', async ({ page }) => {
  await setup(page, null);
  await page.keyboard.press('Control+Shift+D');
  await expect(page.locator('.toast')).toContainText('desktop app');
});
