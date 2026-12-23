import { expect, test, type Page } from '@playwright/test';
import { markdown, newNote, start, tile } from './helpers';

/** Paste a real 300x200 PNG the way a screenshot arrives. */
const pastePicture = (page: Page, html = '') =>
  page.evaluate(async (html) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [300, 200];
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#4a90d9';
    ctx.fillRect(0, 0, 300, 200);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!)));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    if (html) data.setData('text/html', html);
    document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, html);

const picture = (page: Page) => page.locator('.ProseMirror .picture img');
const width = (page: Page) => picture(page).first().evaluate((i: HTMLImageElement) => i.naturalWidth);

async function noteWithPicture(page: Page, title: string) {
  await newNote(page);
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.keyboard.type('Look: ');
  await pastePicture(page);
  await expect.poll(() => width(page)).toBe(300);
}

test('a pasted picture shows, is saved as a file, and is there after a restart', async ({ page }) => {
  await start(page);
  await noteWithPicture(page, 'Trip');
  await page.keyboard.type(' nice');
  expect((await markdown(page)).trim()).toMatch(/^Look: !\[\]\(images\/image-[\w-]+\.png\) nice$/);
  await expect(page.locator('.save-state')).toHaveText('Saved');

  await page.reload();
  await expect(tile(page, 'images')).toHaveCount(0);
  await expect(tile(page, 'Trip')).toContainText('Look: Picture nice');
  await tile(page, 'Trip').click();
  await expect.poll(() => width(page)).toBe(300);
});

test('a note with only a picture is not thrown away as blank', async ({ page }) => {
  await start(page);
  await newNote(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await pastePicture(page, '<img src="https://example.com/a.png">');
  await expect.poll(() => width(page)).toBe(300);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tile(page, 'Untitled')).toBeVisible();
});

test('moving a note to a folder keeps its picture', async ({ page }) => {
  await start(page);
  await noteWithPicture(page, 'Trip');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tile(page, 'Trip')).toBeVisible();
  await page.evaluate(() => (window as any).typepad.move('Trip.md', 'Ideas'));
  await tile(page, 'Ideas').click();
  await tile(page, 'Trip').click();
  await expect.poll(() => width(page)).toBe(300);
  expect(await markdown(page)).toContain('](../images/image-');
});

test('a failed save says so and leaves no dead picture', async ({ page }) => {
  await start(page);
  await newNote(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await page.evaluate(() => {
    (window as any).typepad.backend.writeImage = async () => {
      throw new Error('disk full');
    };
  });
  await pastePicture(page);
  await expect(page.locator('.toast')).toContainText("Couldn't save the picture");
  await expect(page.locator('.ProseMirror .picture')).toHaveCount(0);
});

test('a missing picture is named, not blank', async ({ page }) => {
  await start(page);
  await newNote(page);
  await page.keyboard.press('Enter');
  await page.evaluate(() => (window as any).typepad.editor.commands.setContent('![](images/gone.png)', { contentType: 'markdown' }));
  await expect(page.locator('.picture.missing')).toHaveText('Picture not found: gone.png');
  expect((await markdown(page)).trim()).toBe('![](images/gone.png)');
});
