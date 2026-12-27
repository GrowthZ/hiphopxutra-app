import { expect, Page, test } from '@playwright/test';
import { createJudge } from './emulator';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const mark = (page: Page) => page.evaluate(() => void ((window as unknown as { old?: boolean }).old = true));
const reloaded = (page: Page) => page.evaluate(() => !(window as unknown as { old?: boolean }).old).catch(() => false);

/** One finger from (x, y) down by `distance`, through the browser's real touch input. */
async function pull(page: Page, x: number, y: number, distance: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (distance * i) / 10 }] });
    await page.waitForTimeout(20);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('pulling down reloads the judge app; a short pull, the keypad and the menu do not', async ({ page }) => {
  await createJudge('gk-3', '333333');
  await page.goto('/giam-khao');
  await page.getByRole('button', { name: /GK 03/ }).click();
  for (const digit of '333333') await page.getByRole('button', { name: digit, exact: true }).click();
  await page.getByRole('button', { name: /Vào bàn chấm điểm/ }).click();
  const menu = page.getByRole('button', { name: 'Mở menu' });
  await expect(menu).toBeVisible();
  await mark(page);

  await pull(page, 150, 30, 80);
  const key = (await page.getByRole('button', { name: '2', exact: true }).boundingBox())!;
  await pull(page, key.x + 20, key.y + 10, 200);
  await menu.click();
  await pull(page, 250, 300, 300);
  await page.waitForTimeout(1000);
  expect(await reloaded(page)).toBe(false);
  await page.getByRole('button', { name: 'Đóng menu' }).click();

  await pull(page, 150, 30, 250);
  await expect.poll(() => reloaded(page)).toBe(true);
  await expect(menu).toBeVisible(); // still signed in, straight back to scoring
});

test('a guest page reloads only when pulled from its top', async ({ page }) => {
  await page.goto('/ket-qua/prelim');
  await expect(page.locator('#root > *').first()).toBeVisible();
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px';
    window.scrollTo(0, 600);
  });
  await mark(page);
  await pull(page, 195, 300, 250);
  await page.waitForTimeout(1000);
  expect(await reloaded(page)).toBe(false);

  await page.evaluate(() => window.scrollTo(0, 0));
  await pull(page, 195, 200, 250);
  await expect.poll(() => reloaded(page)).toBe(true);
});
