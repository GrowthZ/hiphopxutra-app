import { BrowserContext, Dialog, expect, Page, test } from '@playwright/test';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { adminAuth, createJudge, event, signInAdmin, waitForDoc } from './emulator';

// The three flows that must work on competition day, in order, sharing one emulator database:
// an admin opens the dashboard (seeds Firestore), a judge scores a prelim, the admin reveals a battle's rounds,
// and the LED follows the admin's scene changes.

test.describe.configure({ mode: 'serial' });

const JUDGES = Array.from({ length: 9 }, (_, i) => `gk-${i + 1}`);

/** The judge app switches between its two scoring screens from the hamburger menu. */
async function openScoring(judge: Page, screen: 'Prelim Pro' | 'Prelim Newbie' | 'Main Battle') {
  await judge.getByRole('button', { name: 'Mở menu' }).click();
  await judge.getByRole('navigation', { name: 'Menu' }).getByRole('button', { name: new RegExp(`^${screen}`) }).click();
}
let adminContext: BrowserContext;
let admin: Page;

test.beforeAll(async ({ browser }) => {
  adminContext = await browser.newContext();
  admin = await adminContext.newPage();
});

test.afterAll(async () => {
  await adminContext.close();
});

test('admin signs in and the dashboard seeds Firestore', async () => {
  await signInAdmin(admin);
  await expect(admin.getByRole('main')).toBeVisible();

  await waitForDoc('meta/current', (m) => Boolean(m?.activeMatchId));
  await expect.poll(async () => (await event.collection('proDancers').count().get()).data().count).toBeGreaterThan(0);
  // Judges and guests read the published copies, which the admin client writes once everything is loaded.
  await expect.poll(async () => (await event.collection('publicDancers').count().get()).data().count).toBeGreaterThan(0);
});

test('judge logs in with GK code + PIN and scores a prelim', async ({ browser }) => {
  await createJudge('gk-1', '123456');
  const context = await browser.newContext();
  const judge = await context.newPage();

  await judge.goto('/giam-khao');
  await judge.getByRole('button', { name: /GK 01/ }).click();
  for (const digit of '123456') await judge.getByRole('button', { name: digit, exact: true }).click();

  await judge.getByRole('button', { name: /Vào bàn chấm điểm/ }).click();
  await openScoring(judge, 'Prelim Pro');
  for (const key of '70') await judge.getByRole('button', { name: key, exact: true }).click();
  await judge.getByRole('button', { name: /Lưu 70 điểm/ }).click();

  // The score lands in the raw (admin-only) dancer doc, written by the judge's own account.
  await expect
    .poll(async () => (await event.collection('proDancers').where('prelimScores.gk-1', '==', 70).count().get()).data().count)
    .toBe(1);

  // Battle vote for the active match, round 1 (goes through the votes rule).
  const { activeMatchId } = await waitForDoc<{ activeMatchId: string }>('meta/current', (m) => Boolean(m?.activeMatchId));
  await openScoring(judge, 'Main Battle');
  // Only the match the operator put on stage: the judge can't pick another one.
  await expect(judge.getByText('Đang đấu')).toBeVisible();
  await expect(judge.getByLabel('Chọn trận')).toHaveCount(0);
  await judge.getByRole('button', { name: /Chọn góc đỏ/ }).click();
  await judge.getByRole('button', { name: /Gửi phiếu: Đỏ/ }).click();
  await waitForDoc<{ r1?: Record<string, string> }>(`votes/${activeMatchId}`, (v) => v?.r1?.['gk-1'] === 'red');
  await expect(judge.getByRole('alert')).toBeHidden(); // no sync error banner

  // Reopening the app keeps the judge signed in and goes straight to scoring (the welcome screen showed once).
  await judge.reload();
  await expect(judge.getByRole('button', { name: 'Mở menu' })).toBeVisible();
  await expect(judge.getByRole('button', { name: /Vào bàn chấm điểm/ })).toBeHidden();
  await context.close();
});

test('prelim panels: a panel B judge scores even SBDs only; panel A cannot touch them', async ({ browser }) => {
  await createJudge('gk-5', '555555');
  const context = await browser.newContext();
  const judge = await context.newPage();
  await judge.goto('/giam-khao');
  await judge.getByRole('button', { name: /GK 05/ }).click();
  for (const digit of '555555') await judge.getByRole('button', { name: digit, exact: true }).click();
  await judge.getByRole('button', { name: /Vào bàn chấm điểm/ }).click();
  await openScoring(judge, 'Prelim Pro');
  await expect(judge.getByText('Bảng B · chẵn')).toBeVisible();
  for (const key of '75') await judge.getByRole('button', { name: key, exact: true }).click();
  await judge.getByRole('button', { name: /Lưu 75 điểm/ }).click();

  await expect
    .poll(async () => {
      const snap = await event.collection('proDancers').where('prelimScores.gk-5', '==', 75).get();
      return snap.docs.map((d) => d.get('sbd') as string);
    })
    .toEqual([expect.stringMatching(/[02468]$/)]);
  await context.close();

  // A panel A judge writing a score for an even (panel B) dancer is refused by firestore.rules.
  await createJudge('gk-2', '222222');
  const { idToken } = await (
    await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'gk-2@giamkhao.sars20.firebaseapp.com', password: '222222', returnSecureToken: true }),
    })
  ).json();
  const even = (await event.collection('proDancers').get()).docs.find((d) => /[02468]$/.test(d.get('sbd')))!;
  const res = await fetch(
    `http://127.0.0.1:8080/v1/${even.ref.path.replace(/^/, 'projects/demo-sars20/databases/(default)/documents/')}?updateMask.fieldPaths=${encodeURIComponent('prelimScores.`gk-2`')}`,
    {
      method: 'PATCH',
      signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { prelimScores: { mapValue: { fields: { 'gk-2': { integerValue: '80' } } } } } }),
    }
  );
  expect(res.status).toBe(403);
});

test('MC logs in with a PIN, sees their panel’s running order, and cannot read the raw scores', async ({ browser }) => {
  await adminAuth.createUser({ email: 'mc-2@mc.sars20.firebaseapp.com', password: '343434' });
  const context = await browser.newContext();
  const mc = await context.newPage();
  await mc.goto('/mc');
  await mc.getByRole('button', { name: /Teddy/ }).click();
  for (const digit of '343434') await mc.getByRole('button', { name: digit, exact: true }).click();

  // The MC picks the panel they call: panel B is the even SBDs.
  await mc.getByRole('tab', { name: /Bảng B/ }).click();
  const order = mc.getByRole('list', { name: 'Thứ tự Bảng B' });
  await expect(order.getByRole('listitem').first().locator('.font-mono')).toHaveText(/[02468]$/);
  await mc.getByRole('tab', { name: /Bảng A/ }).click();
  const orderA = mc.getByRole('list', { name: 'Thứ tự Bảng A' });
  await expect(orderA.getByRole('listitem').first().locator('.font-mono')).toHaveText(/[13579]$/);

  // Reloading keeps the MC signed in, on the tab they chose.
  await mc.reload();
  await expect(mc.getByRole('tab', { name: /Bảng A/ })).toHaveAttribute('aria-selected', 'true');

  // No admin tab publishing (heartbeat gone stale) → the MC is warned; the admin's next beat clears it.
  const noPublisher = mc.getByRole('alert').filter({ hasText: 'Không có máy admin nào đang mở' });
  await expect(noPublisher).toBeHidden();
  await event.collection('presence').doc('publisher').set({ lastSeen: Timestamp.fromMillis(Date.now() - 5 * 60_000) });
  await expect(noPublisher).toBeVisible();
  await expect(noPublisher).toBeHidden({ timeout: 30_000 });
  await context.close();

  // An MC only reads the published copy, like guests: the raw dancer docs stay admin-only.
  const { idToken } = await (
    await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mc-2@mc.sars20.firebaseapp.com', password: '343434', returnSecureToken: true }),
    })
  ).json();
  const raw = await fetch(
    `http://127.0.0.1:8080/v1/projects/demo-sars20/databases/(default)/documents/${event.collection('proDancers').path}`,
    { headers: { Authorization: `Bearer ${idToken}` }, signal: AbortSignal.timeout(10_000) }
  );
  expect(raw.status).toBe(403);
});

test('tie-break: any of the 8 judges scores a flagged dancer, never an unflagged one', async () => {
  const { idToken } = await (
    await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'gk-5@giamkhao.sars20.firebaseapp.com', password: '555555', returnSecureToken: true }),
    })
  ).json();
  const odd = (await event.collection('proDancers').get()).docs.filter((d) => /[13579]$/.test(d.get('sbd')));
  const [flagged, plain] = odd;
  await flagged.ref.update({ tieBreak: true });

  const patch = (path: string) =>
    fetch(
      `http://127.0.0.1:8080/v1/projects/demo-sars20/databases/(default)/documents/${path}?updateMask.fieldPaths=${encodeURIComponent('tieBreakScores.`gk-5`')}`,
      {
        method: 'PATCH',
        signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { tieBreakScores: { mapValue: { fields: { 'gk-5': { integerValue: '66' } } } } } }),
      }
    );
  // gk-5 is panel B, the dancer is panel A: allowed only because the tie-break is open for them.
  expect((await patch(flagged.ref.path)).status).toBe(200);
  expect((await patch(plain.ref.path)).status).toBe(403);
  await flagged.ref.update({ tieBreak: false, tieBreakScores: {} });
});

test('admin reveals every round in one press; a level score opens the tie-break', async () => {
  const { activeMatchId } = await waitForDoc<{ activeMatchId: string }>('meta/current', (m) => Boolean(m?.activeMatchId));
  // The judges' phones: round 1 all red, round 2 all blue (1–1).
  await event
    .collection('votes')
    .doc(activeMatchId)
    .set(
      { r1: Object.fromEntries(JUDGES.map((j) => [j, 'red'])), r2: Object.fromEntries(JUDGES.map((j) => [j, 'blue'])) },
      { merge: true }
    );

  await admin.goto('/admin/battle');
  await expect(admin.getByText('9/9 phiếu')).toHaveCount(2);

  // The winner delay is the LED's setting, saved for every screen.
  await admin.getByLabel('Độ trễ hiện người thắng (giây)').fill('1,2');
  await admin.getByLabel('Độ trễ hiện người thắng (giây)').press('Enter');
  await waitForDoc<{ winnerDelay?: number }>('screens/san-khau-chinh', (s) => s?.winnerDelay === 1.2);

  await admin.getByRole('button', { name: 'Công bố kết quả' }).click();
  const match = await waitForDoc<{ rounds: { isConfirmed: boolean; winner?: string; isTieBreak?: boolean }[]; status: string }>(
    `matches/${activeMatchId}`,
    (m) => Boolean(m?.rounds[0].isConfirmed && m.rounds[1].isConfirmed)
  );
  expect(match.rounds.map((r) => r.winner).slice(0, 2)).toEqual(['red', 'blue']);
  expect(match.rounds.some((r) => r.isTieBreak)).toBe(true);
  expect(match.status).toBe('ongoing');
  await expect(admin.getByRole('button', { name: 'Công bố tie-break' })).toBeVisible();
  // Guests see the real sides only after the announcement (before it they are 'hidden').
  await waitForDoc<{ r1?: Record<string, string> }>(`publicVotes/${activeMatchId}`, (v) => v?.r1?.['gk-1'] === 'red');
});

test('admin runs the battle from a phone: team names in full, bottom tabs, own app manifest', async () => {
  const phone = await adminContext.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto('/admin/battle');
  await expect(phone.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest-admin.webmanifest');

  const names = phone.getByTestId('corner-name');
  await expect(names).toHaveCount(2);
  for (const name of await names.all()) {
    const { shown, needed } = await name.evaluate((e) => ({ shown: e.clientWidth, needed: e.scrollWidth }));
    expect(shown).toBeGreaterThan(80);
    expect(needed).toBeLessThanOrEqual(shown);
  }

  const tabs = phone.getByRole('navigation', { name: 'Điều hành nhanh' });
  await tabs.getByRole('button', { name: 'Ghép đội' }).click();
  await expect(phone).toHaveURL(/\/admin\/boc-tham$/);
  // The save bar sits above the tabs, not under them.
  const save = (await phone.getByRole('button', { name: /^Lưu đội/ }).boundingBox())!;
  expect(save.y + save.height).toBeLessThanOrEqual((await tabs.boundingBox())!.y);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await phone.close();
});

test('judges vote only in the match on stage; past matches are read-only', async ({ browser }) => {
  const { activeMatchId } = await waitForDoc<{ activeMatchId: string }>('meta/current', (m) => Boolean(m?.activeMatchId));
  const [next, later] = (await event.collection('matches').get()).docs.filter((d) => d.id !== activeMatchId).map((d) => d.id);
  await event.collection('meta').doc('current').update({ activeMatchId: next });

  const context = await browser.newContext();
  const judge = await context.newPage();
  await judge.goto('/giam-khao');
  await judge.getByRole('button', { name: /GK 01/ }).click();
  for (const digit of '123456') await judge.getByRole('button', { name: digit, exact: true }).click();
  await judge.getByRole('button', { name: /Vào bàn chấm điểm/ }).click();
  await openScoring(judge, 'Main Battle');

  // Looking back at the earlier match: their red vote and the announced round, nothing to send.
  await judge.getByLabel('Xem lại trận đã chấm').selectOption(activeMatchId);
  await expect(judge.getByText('Đang xem lại · chỉ xem')).toBeVisible();
  await expect(judge.getByRole('button', { name: /Chọn góc đỏ/ })).toBeDisabled();
  await expect(judge.getByRole('button', { name: /Round đã công bố|Chỉ xem/ })).toBeDisabled();
  await judge.getByRole('button', { name: 'Trận đang đấu' }).click();
  await expect(judge.getByText('Đang xem lại · chỉ xem')).toBeHidden();
  await context.close();

  // The rules refuse a vote for any match but the one on stage, even sent around the app.
  const { idToken } = await (
    await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'gk-1@giamkhao.sars20.firebaseapp.com', password: '123456', returnSecureToken: true }),
    })
  ).json();
  const vote = (matchId: string) =>
    fetch(
      `http://127.0.0.1:8080/v1/projects/demo-sars20/databases/(default)/documents/${event.collection('votes').doc(matchId).path}?updateMask.fieldPaths=r1`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { r1: { mapValue: { fields: { 'gk-1': { stringValue: 'blue' } } } } } }),
        signal: AbortSignal.timeout(10_000),
      }
    );
  expect((await vote(later)).status).toBe(403); // not started yet
  expect((await vote(next)).status).toBe(200);

  await event.collection('votes').doc(next).delete();
  await event.collection('meta').doc('current').update({ activeMatchId });
});

test('a judge sends a ballot: the LED shows a green tick at once, the console the colour', async ({ browser }) => {
  const { activeMatchId } = await waitForDoc<{ activeMatchId: string }>('meta/current', (m) => Boolean(m?.activeMatchId));
  const votes = new Set((await event.collection('votes').get()).docs.map((d) => d.id));
  const fresh = (await event.collection('matches').get()).docs.find((d) => !votes.has(d.id) && d.data().status !== 'finished')!.id;
  await event.collection('meta').doc('current').update({ activeMatchId: fresh });
  await event.collection('screens').doc('san-khau-chinh').set({ scene: 'battle', blackout: false }, { merge: true });

  const ledContext = await browser.newContext({ viewport: { width: 1280, height: 768 } });
  const led = await ledContext.newPage();
  await led.goto('/led?khung=vom');
  await expect(led.getByRole('img', { name: 'GK 01: chờ phiếu' }).first()).toBeVisible();
  await admin.goto('/admin/battle');
  await expect(admin.getByText('0/9 phiếu').first()).toBeVisible();

  const judgeContext = await browser.newContext();
  const judge = await judgeContext.newPage();
  await judge.goto('/giam-khao');
  await judge.getByRole('button', { name: /GK 01/ }).click();
  for (const digit of '123456') await judge.getByRole('button', { name: digit, exact: true }).click();
  await judge.getByRole('button', { name: /Vào bàn chấm điểm/ }).click();
  await openScoring(judge, 'Main Battle');
  await judge.getByRole('button', { name: /Chọn góc đỏ/ }).click();
  const sent = Date.now();
  await judge.getByRole('button', { name: /Gửi phiếu: Đỏ/ }).click();

  // The LED: a green tick, never the colour before the reveal. The console: the colour, live.
  await expect(led.getByRole('img', { name: 'GK 01: đã chấm' }).first()).toBeVisible({ timeout: 5_000 });
  console.log(`ballot on the LED after ${Date.now() - sent} ms`);
  await expect(led.getByRole('img', { name: 'GK 01: Đỏ' })).toHaveCount(0);
  await expect(admin.getByText('1/9 phiếu').first()).toBeVisible({ timeout: 5_000 });

  await judgeContext.close();
  await ledContext.close();
  await event.collection('votes').doc(fresh).delete();
  await event.collection('meta').doc('current').update({ activeMatchId });
});

test('LED follows the scene chosen at /admin/led', async ({ browser }) => {
  const context = await browser.newContext();
  const led = await context.newPage();
  await led.goto('/led');

  await admin.goto('/admin/led');
  await admin.getByRole('button', { name: 'Màn chờ (logo)' }).click();
  await expect(led.getByText('Breaking U16', { exact: true })).toBeVisible();

  await admin.getByRole('button', { name: 'Bảng xếp hạng Prelim' }).click();
  await expect(led.getByText('Breaking U16', { exact: true })).toBeHidden();
  await expect(led.getByText(/vòng sơ loại/i).first()).toBeVisible();

  await admin.getByRole('button', { name: 'Blackout' }).click();
  await expect(led.getByText('Breaking U16', { exact: true })).toBeVisible();
  await admin.getByRole('button', { name: 'Bật lại LED' }).click();
  await expect(led.getByText('Breaking U16', { exact: true })).toBeHidden();
  await context.close();
});

test('the arch LED follows every battle control at /admin/led: match, night theme, "Ra sân"', async ({ browser }) => {
  const { activeMatchId } = await waitForDoc<{ activeMatchId: string }>('meta/current', (m) => Boolean(m?.activeMatchId));
  const context = await browser.newContext({ viewport: { width: 1280, height: 768 } });
  const led = await context.newPage();
  await led.goto('/led?khung=vom');

  await admin.goto('/admin/led');
  await admin.getByRole('button', { name: 'Trận Battle' }).click();
  await admin.getByRole('button', { name: 'Ban ngày' }).click();

  // The match picked on the console is the one on the wall.
  const picker = admin.locator('section', { hasText: 'Trận trên LED' }).getByRole('combobox');
  await expect(picker.locator('option').nth(1)).toBeAttached();
  const options = await picker.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const target = options[options.length - 1];
  await picker.selectOption(target);
  const m = (await event.collection('matches').doc(target).get()).data()!;
  await expect(led.getByText(new RegExp(`${m.stageName} · Trận ${String(m.matchNumber).padStart(2, '0')}`))).toBeVisible();

  // Day / night backdrop.
  const night = led.locator('[class*="from-[#120a24]"]');
  await expect(night).toHaveCount(0);
  await admin.getByRole('button', { name: 'Ban đêm' }).click();
  await expect(night).toHaveCount(1);
  await admin.getByRole('button', { name: 'Ban ngày' }).click();
  await expect(night).toHaveCount(0);

  // "Ra sân": both corners slide in again.
  await expect(led.locator('.animate-entrance-left')).toHaveCount(0, { timeout: 5_000 });
  await admin.getByRole('button', { name: 'Ra sân' }).click();
  await expect(led.locator('.animate-entrance-left').first()).toBeVisible();
  await context.close();
  await event.collection('meta').doc('current').update({ activeMatchId }); // back to the match the later tests expect
});

test('admin gives a BTC member a check-in account', async () => {
  await admin.goto('/admin/cai-dat/nguoi-dung');
  await admin.getByLabel('Tên đăng nhập', { exact: true }).fill('checkin1');
  await admin.getByLabel('Mật khẩu', { exact: true }).fill('desk-pass-1');
  await admin.getByRole('button', { name: 'Cấp tài khoản' }).click();
  await expect(admin.getByRole('status')).toContainText('checkin1');
  await waitForDoc<{ role: string }>('admins/checkin1@btc.sars20.firebaseapp.com', (a) => a?.role === 'checkin');
});

test('admin renames a judge, an MC and a BTC member, and edits a dancer', async () => {
  const rename = async (who: string, name: string) => {
    await admin.getByRole('button', { name: `Đổi tên ${who}` }).click();
    await admin.getByLabel(`Tên mới của ${who}`).fill(name);
    await admin.getByRole('button', { name: 'Lưu tên' }).click();
  };

  await admin.goto('/admin/cai-dat/giam-khao');
  await rename('GK 09 Huco', 'Huco Jr');
  await waitForDoc<{ judgeName: string; name: string }>('judges/gk-9', (j) => j?.judgeName === 'Huco Jr' && j.name === 'GK 09 • Huco Jr');
  await rename('MC Caramel', 'Caramel Pop');
  await expect
    .poll(async () => (await getFirestore().doc('config/app').get()).data()?.mcNames?.['mc-1'])
    .toBe('Caramel Pop');

  await admin.goto('/admin/cai-dat/nguoi-dung');
  await rename('checkin1', 'Bàn check-in 1');
  await waitForDoc<{ name: string }>('admins/checkin1@btc.sars20.firebaseapp.com', (a) => a?.name === 'Bàn check-in 1');

  await admin.goto('/admin/thi-sinh');
  await admin.getByRole('button', { name: /^Sửa thông tin / }).first().click();
  const dialog = admin.getByRole('dialog', { name: /Sửa thông tin/ });
  await dialog.getByLabel('Tên thi đấu').fill('bboy  renamed ');
  await dialog.getByLabel('CLB / Đội').fill('Xứ Trà Crew');
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await event.collection('proDancers').where('name', '==', 'BBOY RENAMED').get()).docs[0]?.data().crew)
    .toBe('Xứ Trà Crew');
});

test('"Cập nhật thí sinh" staff fix dancers from a phone, and nothing else', async ({ browser }) => {
  await admin.goto('/admin/cai-dat/nguoi-dung');
  await admin.getByLabel('Tên đăng nhập', { exact: true }).fill('anh1');
  await admin.getByLabel('Mật khẩu', { exact: true }).fill('photo-pass-1');
  await admin.getByText('Cập nhật thí sinh', { exact: true }).first().click();
  await admin.getByRole('button', { name: 'Cấp tài khoản' }).click();
  await waitForDoc<{ role: string }>('admins/anh1@btc.sars20.firebaseapp.com', (a) => a?.role === 'editor');

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await context.newPage();
  await phone.goto('/admin/prelim');
  await phone.getByLabel('Tên đăng nhập').fill('anh1');
  await phone.getByPlaceholder('Mật khẩu').fill('photo-pass-1');
  await phone.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  // Whatever /admin page they open, they get the dancer list only.
  await expect(phone.getByText('Cập nhật thí sinh', { exact: true })).toBeVisible();
  await expect(phone).toHaveURL(/\/admin\/thi-sinh$/);
  await expect(phone.getByRole('button', { name: 'Mở menu' })).toHaveCount(0);

  // Phone cards: fix a dancer's club.
  await phone.getByRole('button', { name: /^Pro 2vs2/ }).click();
  const card = phone.getByRole('list', { name: 'Thí sinh' }).getByRole('listitem').first();
  await card.getByRole('button', { name: /^Sửa thông tin/ }).click();
  await phone.getByRole('dialog').getByLabel('CLB / Đội').fill('Đội Ảnh');
  await phone.getByRole('dialog').getByRole('button', { name: 'Lưu' }).click();
  await expect.poll(async () => (await event.collection('proDancers').where('crew', '==', 'Đội Ảnh').count().get()).data().count).toBe(1);
  await context.close();

  // The rules let them touch details and photos only, never scores.
  const { idToken } = await (
    await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'anh1@btc.sars20.firebaseapp.com', password: 'photo-pass-1', returnSecureToken: true }),
    })
  ).json();
  const dancer = (await event.collection('proDancers').where('crew', '==', 'Đội Ảnh').get()).docs[0].ref;
  const patch = (field: string, value: object) =>
    fetch(
      `http://127.0.0.1:8080/v1/projects/demo-sars20/databases/(default)/documents/${dancer.path}?updateMask.fieldPaths=${field}`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { [field]: value } }),
        signal: AbortSignal.timeout(10_000),
      }
    );
  expect((await patch('prelimScores', { mapValue: { fields: { 'gk-1': { integerValue: '100' } } } })).status).toBe(403);
  expect((await patch('avatarUrl', { stringValue: 'https://example.test/a.webp' })).status).toBe(200);
});

test('check-in staff registers a walk-in and hands out an SBD, nothing else', async ({ browser }) => {
  const context = await browser.newContext();
  const desk = await context.newPage();
  await desk.goto('/admin/battle');
  await desk.getByLabel('Tên đăng nhập').fill('checkin1');
  await desk.getByPlaceholder('Mật khẩu').fill('desk-pass-1');
  await desk.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  // Whatever /admin page they open, check-in staff only get the desk.
  await expect(desk.getByText('Bàn check-in', { exact: true })).toBeVisible();
  await expect(desk.getByRole('button', { name: /Công Bố & Xác Nhận/ })).toBeHidden();

  // Reopening the desk keeps the check-in account signed in.
  await desk.reload();
  await expect(desk.getByText('Bàn check-in', { exact: true })).toBeVisible();
  await expect(desk.getByLabel('Tên đăng nhập')).toBeHidden();

  await desk.getByRole('button', { name: 'Đăng ký tại chỗ' }).click();
  await desk.getByLabel('Tên thi đấu *').fill('Bboy Walk In');
  await desk.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(desk.getByText('Đã check-in BBOY WALK IN')).toBeVisible();

  const snap = await event.collection('newbieDancers').where('name', '==', 'BBOY WALK IN').get();
  expect(snap.size).toBe(1);
  expect(snap.docs[0].get('sbd')).toMatch(/^N\d{3}$/);
  // Check-in also puts the dancer in a prelim panel: A for odd numbers, B for even (default).
  expect(snap.docs[0].get('panel')).toBe(Number(snap.docs[0].get('sbd').slice(1)) % 2 === 1 ? 'A' : 'B');
  await expect(desk.getByText(/Bảng [AB]/).first()).toBeVisible();

  // Both categories, no number yet: the name is tidied (lower-case "s" kept), "bgirl" switches to BGirl, pinned at the top.
  await desk.getByRole('button', { name: 'Đăng ký tại chỗ' }).click();
  await desk.getByLabel('Tên thi đấu *').fill('bgirl  sass - y');
  await expect(desk.getByLabel('BBoy / BGirl')).toHaveValue('female');
  await desk.getByRole('radio', { name: 'Cả 2' }).click();
  await desk.getByLabel('Check-in và cấp SBD luôn').uncheck();
  await desk.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(desk.getByText('Đã đăng ký BGIRL SASS-Y')).toBeVisible();
  await expect(desk.getByRole('dialog')).toBeHidden();
  await expect(desk.getByText('Mới đăng ký tại chỗ')).toBeVisible();
  for (const col of ['newbieDancers', 'proDancers']) {
    const girl = await event.collection(col).where('name', '==', 'BGIRL SASS-Y').get();
    expect(girl.size).toBe(1);
    expect(girl.docs[0].get('gender')).toBe('female');
  }
  await context.close();
});

test('a Newbie dancer signs up for Pro too: one photo serves both, at the desk and in the walk-in form', async ({ browser }) => {
  // The walk-in from the test above already has a photo (taken for Newbie).
  const newbie = (await event.collection('newbieDancers').where('name', '==', 'BBOY WALK IN').get()).docs[0];
  await newbie.ref.update({ avatarUrl: 'https://media.test/walk-in-avatar.webp', halfBodyUrl: 'https://media.test/walk-in-half.webp' });
  await admin.goto('/admin/thi-sinh'); // the admin client is the one that copies photos across

  const context = await browser.newContext();
  const desk = await context.newPage();
  await desk.goto('/checkin');
  await desk.getByLabel('Tên đăng nhập').fill('checkin1');
  await desk.getByPlaceholder('Mật khẩu').fill('desk-pass-1');
  await desk.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(desk.getByText('Bàn check-in', { exact: true })).toBeVisible();

  // From the Newbie list: "+ Đăng ký thêm Pro". Already checked in, so the Pro number comes at once.
  await desk.getByRole('button', { name: 'Tất cả', exact: true }).click();
  const row = desk.getByRole('listitem').filter({ hasText: 'BBOY WALK IN' });
  await row.getByRole('button', { name: '+ Đăng ký thêm Pro' }).click();
  await expect(desk.getByText('Đã đăng ký thêm BBOY WALK IN vào Pro')).toBeVisible();
  await expect(row.getByText('Cũng thi Pro')).toBeVisible();

  const proDoc = async () => (await event.collection('proDancers').where('name', '==', 'BBOY WALK IN').get()).docs[0]?.data();
  await expect.poll(async () => (await proDoc())?.avatarUrl).toBeTruthy();
  const pro = (await proDoc())!;
  expect(pro.sbd).toMatch(/^P\d{3}$/);
  expect(pro.avatarUrl).toBe('https://media.test/walk-in-avatar.webp');
  expect(pro.halfBodyUrl).toBe('https://media.test/walk-in-half.webp');

  // The walk-in form: "Cả 2" for someone already on the Newbie list adds only the Pro entry, no duplicate.
  await desk.getByRole('button', { name: 'Đăng ký tại chỗ' }).click();
  await desk.getByLabel('Tên thi đấu *').fill('Bboy Solo');
  await desk.getByLabel('Check-in và cấp SBD luôn').uncheck();
  await desk.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(desk.getByText('Đã đăng ký BBOY SOLO')).toBeVisible();
  await desk.getByRole('button', { name: 'Đăng ký tại chỗ' }).click();
  await desk.getByLabel('Tên thi đấu *').fill('Bboy Solo');
  await desk.getByRole('radio', { name: 'Cả 2' }).click();
  await desk.getByLabel('Check-in và cấp SBD luôn').uncheck();
  await desk.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(desk.getByRole('dialog')).toBeHidden();
  for (const col of ['newbieDancers', 'proDancers']) {
    expect((await event.collection(col).where('name', '==', 'BBOY SOLO').get()).size).toBe(1);
  }

  // A check-in pressed by mistake is undone: no number, no panel, and the next dancer checked in gets that number.
  desk.on('dialog', (d) => d.accept());
  const newbieByName = async (name: string) =>
    (await event.collection('newbieDancers').where('name', '==', name).get()).docs[0].data();
  await desk.getByRole('button', { name: /^Newbie/ }).click(); // the walk-in above left the desk on Pro
  await desk.getByRole('listitem').filter({ hasText: 'BBOY SOLO' }).getByRole('button', { name: 'Check-in' }).click();
  await expect.poll(async () => (await newbieByName('BBOY SOLO')).sbd).toMatch(/^N\d{3}$/);
  const mistaken = (await newbieByName('BBOY SOLO')).sbd;
  await desk.getByRole('button', { name: 'Huỷ check-in BBOY SOLO' }).click();
  await expect(desk.getByText(`Trả lại số ${mistaken}`)).toBeVisible();
  const undone = await newbieByName('BBOY SOLO');
  expect([undone.sbd, undone.panel, undone.checkedInAt]).toEqual(['', undefined, undefined]);
  await desk.getByRole('listitem').filter({ hasText: 'BGIRL SASS-Y' }).getByRole('button', { name: 'Check-in' }).click();
  await expect.poll(async () => (await newbieByName('BGIRL SASS-Y')).sbd).toBe(mistaken);
  await context.close();
});

// Last: switching to the rehearsal data reloads every open page, including the shared admin one.
test('the live draw is entered by hand, a side withdraws, and the public bracket follows', async ({ browser }) => {
  test.setTimeout(120_000); // three pages: the draw, the bracket console, the public bracket
  const accept = (d: Dialog) => d.accept();
  admin.on('dialog', accept);

  await admin.goto('/admin/boc-tham');
  await expect(admin.getByText('32/32')).toBeVisible(); // the saved teams are in
  await admin.getByRole('button', { name: 'Điền ngẫu nhiên' }).click();
  await expect(admin.getByText('Có thay đổi chưa lưu')).toBeVisible();
  const team1 = [
    await admin.getByLabel('Đội 01 · thí sinh 1').inputValue(),
    await admin.getByLabel('Đội 01 · thí sinh 2').inputValue(),
  ];
  const team2 = [
    await admin.getByLabel('Đội 02 · thí sinh 1').inputValue(),
    await admin.getByLabel('Đội 02 · thí sinh 2').inputValue(),
  ];
  await admin.getByRole('button', { name: 'Lưu đội & tạo nhánh đấu' }).click();
  // Top 16, battle 1: team 1 (red) vs team 2 (blue), in the order entered.
  await waitForDoc<{ sideRed: { dancerIds: string[] }; sideBlue: { dancerIds: string[] } }>(
    'matches/match-pro_2v2-top16-1',
    (m) => m?.sideRed.dancerIds.join() === team1.join() && m.sideBlue.dancerIds.join() === team2.join()
  );

  // Team 2 withdraws: team 1 goes through.
  await admin.goto('/admin/nhanh-dau');
  await admin.getByRole('button', { name: 'Pro 2vs2', exact: true }).click();
  await admin.getByRole('button', { name: 'Sự cố' }).first().click();
  const dialog = admin.getByRole('dialog', { name: /Top 16 · Trận 01/ });
  await dialog.getByRole('button', { name: 'Bỏ cuộc' }).nth(1).click();
  await waitForDoc<{ status: string; winnerSide: string; forfeitSide: string }>(
    'matches/match-pro_2v2-top16-1',
    (m) => m?.status === 'finished' && m.winnerSide === 'red' && m.forfeitSide === 'blue'
  );
  await dialog.getByRole('button', { name: 'Đóng' }).click();
  admin.off('dialog', accept);

  // Anyone can follow it on the public bracket, live.
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const guest = await context.newPage();
  await guest.goto('/ket-qua/so-do');
  await expect(guest.getByRole('tab', { name: 'Kid Pro 2vs2' })).toHaveAttribute('aria-selected', 'true');
  await expect(guest.getByText('Bỏ cuộc')).toBeVisible();
  await expect(guest.getByText('Vô địch')).toBeVisible();
  await context.close();
});

test('rehearsal: sample data in its own tree, switched on for every device, then deleted', async ({ browser }) => {
  const rehearsal = getFirestore().collection('events').doc('rehearsal');
  const realNewbies = (await event.collection('newbieDancers').count().get()).data().count;
  const accept = (d: Dialog) => d.accept();
  admin.on('dialog', accept);

  // The real event's admin fills the rehearsal tree, which has no accounts of its own (firestore.rules borrows them).
  await admin.goto('/admin/cai-dat/tong-duyet');
  await admin.getByLabel('Chỉ thi Newbie').fill('20');
  await admin.getByLabel('Chỉ thi Pro').fill('20');
  await admin.getByLabel('Thi cả 2 hạng mục').fill('14');
  await admin.getByRole('button', { name: 'Tạo dữ liệu mẫu' }).click();
  await expect(admin.getByRole('status')).toContainText('Đã tạo');
  expect((await rehearsal.collection('newbieDancers').count().get()).data().count).toBe(34);
  expect((await rehearsal.collection('proDancers').count().get()).data().count).toBe(34);
  expect((await event.collection('newbieDancers').count().get()).data().count).toBe(realNewbies); // real data untouched

  // Switched on: every device reloads onto the sample data.
  const guest = await (await browser.newContext()).newPage();
  await guest.goto('/ket-qua/prelim');
  await expect(guest.getByText('Dữ liệu tổng duyệt')).toBeHidden();
  await admin.getByRole('button', { name: 'Bật chế độ tổng duyệt' }).click();
  await expect(admin.getByRole('button', { name: /Đang tổng duyệt/ })).toBeVisible();
  await expect(guest.getByText('Dữ liệu tổng duyệt')).toBeVisible();

  // Switched off, then the sample data deleted (accounts kept).
  await admin.getByRole('button', { name: 'Tắt, về giải thật' }).click();
  await expect(admin.getByText('Đang chạy giải thật')).toBeVisible();
  await expect(guest.getByText('Dữ liệu tổng duyệt')).toBeHidden();
  await admin.getByRole('button', { name: 'Xoá dữ liệu mẫu' }).click();
  await expect(admin.getByRole('status')).toContainText('Đã xoá');
  expect((await rehearsal.collection('newbieDancers').count().get()).data().count).toBe(0);
  expect((await event.collection('newbieDancers').count().get()).data().count).toBe(realNewbies);

  // On the real list: the real dancers with their photos, at the battle stage (topped up for the bracket if needed).
  await admin.getByLabel('Dùng danh sách thí sinh thật').check();
  await admin.getByLabel(/^Battle vòng đầu/).check();
  await admin.getByRole('button', { name: 'Tạo dữ liệu mẫu' }).click();
  await expect(admin.getByRole('status')).toContainText('Đã tạo');
  const copied = (await rehearsal.collection('newbieDancers').where('name', '==', 'BBOY WALK IN').get()).docs[0]?.data();
  expect(copied?.avatarUrl).toBe('https://media.test/walk-in-avatar.webp');
  expect((await rehearsal.collection('newbieDancers').count().get()).data().count).toBeGreaterThanOrEqual(realNewbies);
  expect((await rehearsal.collection('matches').count().get()).data().count).toBeGreaterThan(0);
  expect((await event.collection('newbieDancers').count().get()).data().count).toBe(realNewbies); // still only read
  await admin.getByRole('button', { name: 'Xoá dữ liệu mẫu' }).click();
  await expect(admin.getByRole('status')).toContainText('Đã xoá');
  admin.off('dialog', accept);
  await guest.context().close();
});
