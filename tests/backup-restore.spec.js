const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

test('save a memory with a photo, back it up, restore it, and display the photo', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.locator('#summary')).toContainText('0 memories');

  await page.locator('#openSave').click();
  await page.locator('#title').fill('Browser backup test');
  await page.locator('#content').fill('A sample memory with a photo');
  await page.locator('#category').selectOption('General');

  const photoPath = path.join(__dirname, 'fixture.png');
  // A tiny valid PNG fixture is written by the workflow before the test.
  await page.locator('#image').setInputFiles(photoPath);
  await page.locator('#saveForm button[type="submit"]').click();
  await expect(page.locator('.memory')).toContainText('Browser backup test');
  await expect(page.locator('.memory-photos img')).toHaveCount(1);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#backupBtn').click()
  ]);
  const backupPath = path.join(test.info().outputDir, 'backup.json');
  await download.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  expect(backup.format).toBe('everyday-memory-backup');
  expect(backup.version).toBe(2);
  expect(backup.memories).toHaveLength(1);
  expect(backup.memories[0].imagesData).toHaveLength(1);
  expect(backup.memories[0].imagesData[0].data.length).toBeGreaterThan(20);

  // Close the app page first so its IndexedDB connection cannot block deletion.
  const context = page.context();
  await page.close();
  const restorePage = await context.newPage();
  // Use a same-origin page without app scripts so IndexedDB remains accessible.
  await restorePage.goto('http://127.0.0.1:4173/tests/blank.html');
  await restorePage.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase('EverydayMemoryLiveDB');
    req.onsuccess = resolve; req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Database deletion blocked after closing app page'));
  }));
  await restorePage.goto('http://127.0.0.1:4173/');
  await expect(restorePage.locator('#summary')).toContainText('0 memories');

  restorePage.once('dialog', dialog => dialog.accept());
  const chooserPromise = restorePage.waitForEvent('filechooser');
  await restorePage.locator('#restoreBtn').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(backupPath);

  await expect(restorePage.locator('.memory')).toContainText('Browser backup test');
  await expect(restorePage.locator('.memory-photos img')).toHaveCount(1);
  const imageSrc = await restorePage.locator('.memory-photos img').first().getAttribute('src');
  expect(imageSrc).toMatch(/^blob:/);
  await restorePage.locator('.memory').click();
  await expect(restorePage.locator('#detailBody .detail-photos img')).toHaveCount(1);
});

test('restore a legacy backup with multiple photos while preserving existing memories', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');

  // Create an item that must remain untouched by the restore.
  await page.locator('#openSave').click();
  await page.locator('#title').fill('Keep this existing memory');
  await page.locator('#content').fill('This memory must remain after restore.');
  await page.locator('#category').selectOption('General');
  await page.locator('#saveForm button[type="submit"]').click();
  await expect(page.locator('.memory').filter({ hasText: 'Keep this existing memory' })).toHaveCount(1);

  // Build the older alternate backup format, with two photos stored as data URLs.
  const photoPath = path.join(__dirname, 'fixture.png');
  const photoDataUrl = 'data:image/png;base64,' + fs.readFileSync(photoPath).toString('base64');
  const legacyBackup = {
    app: 'Everyday Memory',
    items: [{
      title: 'Restored legacy memory',
      content: 'This came from an older backup.',
      category: 'General',
      created: Date.now(),
      images: [photoDataUrl, photoDataUrl]
    }]
  };
  fs.mkdirSync(test.info().outputDir, { recursive: true });
  const backupPath = path.join(test.info().outputDir, 'legacy-backup.json');
  fs.writeFileSync(backupPath, JSON.stringify(legacyBackup));

  page.once('dialog', dialog => dialog.accept());
  const chooserPromise = page.waitForEvent('filechooser');
  await page.locator('#restoreBtn').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(backupPath);

  await expect(page.locator('.memory').filter({ hasText: 'Keep this existing memory' })).toHaveCount(1);
  await expect(page.locator('.memory').filter({ hasText: 'Restored legacy memory' })).toHaveCount(1);
  const restoredCard = page.locator('.memory').filter({ hasText: 'Restored legacy memory' });
  await expect(restoredCard.locator('.memory-photos img')).toHaveCount(2);
  await restoredCard.click();
  await expect(page.locator('#detailBody .detail-photos img')).toHaveCount(2);
});

test('memories persist after reload and date, search, and category filters work together', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');

  async function saveMemory(title, content, category, eventDate) {
    await page.locator('#openSave').click();
    await page.locator('#title').fill(title);
    await page.locator('#content').fill(content);
    await page.locator('#category').selectOption(category);
    await page.locator('#eventDate').fill(eventDate);
    await page.locator('#saveForm button[type="submit"]').click();
    await expect(page.locator('.memory').filter({ hasText: title })).toHaveCount(1);
  }

  await saveMemory('School football day', 'Bring Leon’s football shirt.', 'School', '2026-12-21');
  await saveMemory('Plumber contact', 'Call the plumber about the kitchen tap.', 'Home services', '2026-12-22');

  // Reload must retain both records and show all memories by default.
  await page.reload();
  await expect(page.locator('.memory')).toHaveCount(2);
  await expect(page.locator('#summary')).toContainText('2 memories for All dates');

  // Selecting a date should show only memories assigned to that event date.
  await page.locator('#filterDate').fill('2026-12-21');
  await expect(page.locator('.memory')).toHaveCount(1);
  await expect(page.locator('.memory').first()).toContainText('School football day');

  // Return to all memories, then verify free-text search.
  await page.locator('#showAll').click();
  await expect(page.locator('.memory')).toHaveCount(2);
  await page.locator('#search').fill('kitchen tap');
  await expect(page.locator('.memory')).toHaveCount(1);
  await expect(page.locator('.memory').first()).toContainText('Plumber contact');

  // Clear search and verify category filtering.
  await page.locator('#search').fill('');
  await page.locator('#categoryChips button[data-cat="School"]').click();
  await expect(page.locator('.memory')).toHaveCount(1);
  await expect(page.locator('.memory').first()).toContainText('School football day');
});


test('restoring the same backup warns that it may create duplicates and keeps existing memories', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');

  const backup = {
    format: 'everyday-memory-backup',
    version: 2,
    memories: [{
      title: 'Duplicate warning test',
      content: 'This record is used to verify the restore warning.',
      category: 'General',
      created: Date.now(),
      imagesData: []
    }]
  };
  fs.mkdirSync(test.info().outputDir, { recursive: true });
  const backupPath = path.join(test.info().outputDir, 'duplicate-warning-backup.json');
  fs.writeFileSync(backupPath, JSON.stringify(backup));

  for (let attempt = 0; attempt < 2; attempt++) {
    page.once('dialog', async dialog => {
      expect(dialog.message()).toContain('Restoring the same backup more than once may create duplicates');
      await dialog.accept();
    });
    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('#restoreBtn').click();
    const chooser = await chooserPromise;
    await chooser.setFiles(backupPath);
    await expect(page.locator('.memory').filter({ hasText: 'Duplicate warning test' })).toHaveCount(attempt + 1);
  }
  await expect(page.locator('#summary')).toContainText('2 memories');
});
