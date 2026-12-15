import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.home .tile').first()).toBeVisible();
});

test('sync is hidden until set up in Settings, then shows status in the top bar', async ({ page }) => {
  const badge = page.locator('.home-bar .sync-state');
  await expect(badge).toBeHidden();

  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByRole('heading', { name: 'Sync' })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Sync now' })).toHaveAttribute('aria-disabled', 'true');
  await settings.getByLabel('Git remote URL').fill('git@github.com:me/notes.git');
  await settings.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(settings.locator('.sync-line')).toHaveText(/^Synced/);
  await expect(settings.getByRole('button', { name: 'Save' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  await expect(badge).toHaveText('Synced');
  await expect(badge).toHaveAttribute('title', /git@github.com:me\/notes.git/);

  // Stays on after a restart, and syncs on start.
  await page.reload();
  await expect(badge).toHaveText('Synced');

  // Palette command and shortcut.
  await page.keyboard.press('Control+Alt+s');
  await expect(page.locator('.toast')).toContainText('Synced');
});

test('offline is shown quietly, not as an error', async ({ page }) => {
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Git remote URL').fill('https://offline.example/notes.git');
  await settings.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(settings.locator('.sync-line')).toContainText('Offline');
  await page.keyboard.press('Escape');
  await expect(page.locator('.home-bar .sync-state')).toHaveText('Offline');
});

test('sync help explains git and Syncthing', async ({ page }) => {
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('sync help');
  await page.keyboard.press('Enter');
  await expect(page.locator('.sync-help')).toContainText('Syncthing');
  await expect(page.locator('.sync-help')).toContainText('conflict');
});

test('changes from the other device load in, and text typed during a sync is never lost', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.getByLabel('Git remote URL').fill('git@github.com:me/notes.git');
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(page.locator('.sync-line')).toHaveText(/^Synced/);
  await page.keyboard.press('Escape');
  await page.locator('.tile', { hasText: 'Welcome' }).click();

  // The other device rewrote the open note; nothing typed here: reload in place.
  await page.evaluate(() => {
    const app = (window as any).typepad;
    app.backend.syncNow = async () => {
      await app.backend.writeNote('Welcome.md', '# From laptop\n');
      return { committed: false, changed: ['Welcome.md'], conflicts: [], pushed: false };
    };
  });
  await page.keyboard.press('Control+Alt+s');
  await expect(page.locator('.ProseMirror h1')).toHaveText('From laptop');

  // Typed while the sync ran: keep typing here, park the other text beside it.
  await page.evaluate(() => {
    const app = (window as any).typepad;
    app.backend.syncNow = async () => {
      await app.backend.writeNote('Welcome.md', '# From desktop\n');
      app.editor.commands.insertContentAt(app.editor.state.doc.content.size, '<p>typed meanwhile</p>');
      return { committed: false, changed: ['Welcome.md'], conflicts: [], pushed: false };
    };
  });
  await page.keyboard.press('Control+Alt+s');
  await expect(page.locator('.ProseMirror')).toContainText('typed meanwhile');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.tile', { hasText: 'Welcome (conflict' })).toBeVisible();
  const copy = await page.evaluate(async () => {
    const app = (window as any).typepad;
    const tree = await app.backend.listTree();
    const name = tree.find((e: any) => e.name.startsWith('Welcome (conflict')).path;
    return app.backend.readNote(name);
  });
  expect(copy).toBe('# From desktop\n');
});

test('without a sync URL the top bar says "Local only", never "Synced"', async ({ page }) => {
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(settings.locator('.sync-line')).toHaveText(/^Local only/);
  await page.keyboard.press('Escape');
  const badge = page.locator('.home-bar .sync-state');
  await expect(badge).toHaveText('Local only');
  await expect(badge).toHaveAttribute('title', /No sync URL/);
});
