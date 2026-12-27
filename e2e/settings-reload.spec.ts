import { expect, Page, test } from '@playwright/test';
import { getFirestore } from 'firebase-admin/firestore';
import './emulator';

// A device that was asleep or offline while an admin saved "Cấu hình giải" must reload onto the new settings when it
// is back: a judge left on the old prelim mode sees an empty scoring list.

const config = () => getFirestore().doc('config/app');
const saveSettings = (qualify: number) => config().set({ rehearsal: false, formatSettings: { live: { qualify } } });
/** The settings this page booted with (chooseEventTree remembers them). */
const bootedWith = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('hiphop_event_settings') ?? '{}').live?.qualify).catch(() => undefined);
const mark = (page: Page) => page.evaluate(() => void ((window as unknown as { stale?: boolean }).stale = true));
const reloaded = (page: Page) => page.evaluate(() => !(window as unknown as { stale?: boolean }).stale).catch(() => false);

test.beforeEach(() => saveSettings(32));
test.afterEach(() => config().delete());

test('a device that was offline during the change reloads when it reconnects', async ({ page, context }) => {
  await page.goto('/giam-khao');
  await expect.poll(() => bootedWith(page)).toBe(32);
  await page.waitForTimeout(1500);
  await mark(page);
  await context.setOffline(true);
  await page.waitForTimeout(1500);
  await saveSettings(16);
  await page.waitForTimeout(1500);
  await context.setOffline(false);
  await expect.poll(() => reloaded(page), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => bootedWith(page)).toBe(16);
});

test('a reload on slow Wi-Fi does not leave the device on the old settings', async ({ page }) => {
  await page.goto('/giam-khao');
  await expect.poll(() => bootedWith(page)).toBe(32);
  await page.waitForTimeout(1500);

  // The change reaches the page, which reloads; from then on Firestore answers only after chooseEventTree() gave up
  // waiting (4 s), so the app starts from what the device remembers.
  let slow = false;
  await page.route(/127\.0\.0\.1:8080/, async (route) => {
    if (slow) await new Promise((r) => setTimeout(r, 6000));
    await route.continue().catch(() => {});
  });
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) slow = true;
  });
  await mark(page);
  await saveSettings(16);
  await expect.poll(() => reloaded(page), { timeout: 30_000 }).toBe(true);
  await expect(page.getByText('Bạn là giám khảo nào?')).toBeVisible();
  slow = false;
  await expect.poll(() => bootedWith(page), { timeout: 30_000 }).toBe(16);
});
