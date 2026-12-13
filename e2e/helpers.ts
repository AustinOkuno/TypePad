import { expect, type Page } from '@playwright/test';

/** Fresh start: empty storage, app on the files screen. */
export async function start(page: Page, before?: () => void) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  if (before) await page.evaluate(before);
  await page.reload();
  await expect(page.locator('.home .tile').first()).toBeVisible();
}

/** Ctrl+N creates the file asynchronously; wait until the title is ready like a person would. */
export async function newNote(page: Page) {
  await page.keyboard.press('Control+n');
  await expect(page.locator('.title-input')).toBeFocused();
  await expect(page.locator('.title-input')).toHaveValue(/^Untitled/);
}

const exact = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
export const tile = (page: Page, name: string) => page.locator('.home .tile', { has: page.locator('.tile-name', { hasText: exact(name) }) });

export async function openNote(page: Page, name: string) {
  await tile(page, name).first().click();
  await expect(page.locator('.title-input')).toHaveValue(name);
}

export async function palette(page: Page, text: string) {
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

export const markdown = (page: Page) => page.evaluate(() => (window as any).typepad.editor.getMarkdown() as string);
