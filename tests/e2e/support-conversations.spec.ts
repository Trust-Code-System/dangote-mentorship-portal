import { test, expect, type Locator } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { signInForAudit } from './helpers/session';

test.describe.serial('Support ticket conversations', () => {
  test.skip(!process.env.CI, 'Writes only to disposable CI Postgres.');
  let db: PrismaClient;
  let cohortId: string;
  let owner: { id: string; email: string };
  const userIds: string[] = [];
  test.beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      throw new Error('Support fixtures require isolated local Postgres.');
    db = new PrismaClient();
    const seed = await db.user.findUniqueOrThrow({
      where: { email: process.env.SEED_SUPER_ADMIN_EMAIL! },
    });
    const programme = await db.programme.create({ data: { name: 'CI Support regression' } });
    const cohort = await db.cohort.create({
      data: { programmeId: programme.id, name: 'CI Support regression', status: 'DRAFT' },
    });
    cohortId = cohort.id;
    const role = await db.role.findUniqueOrThrow({ where: { name: 'MENTEE' } });
    owner = await db.user.create({
      data: {
        email: `support-${cohort.id}@example.test`,
        name: 'Support requester',
        passwordHash: seed.passwordHash,
        userRoles: { create: { roleId: role.id, cohortId } },
        menteeProfile: {
          create: {
            cohortId,
            fullName: 'Support requester',
            email: `support-${cohort.id}@example.test`,
          },
        },
        notificationPreference: { create: { emailEnabled: false, digestEnabled: false } },
      },
    });
    userIds.push(owner.id);
  });
  test.afterAll(async () => {
    if (!db) return;
    await db.supportRequest.updateMany({ where: { cohortId }, data: { deletedAt: new Date() } });
    await db.user.updateMany({
      where: { id: { in: userIds } },
      data: { isActive: false, deletedAt: new Date(), passwordHash: null },
    });
    await db.cohort.updateMany({
      where: { id: cohortId },
      data: { status: 'ARCHIVED', deletedAt: new Date() },
    });
    await db.$disconnect();
  });

  async function send(card: Locator, body: string, admin = false) {
    await card.getByLabel('Your reply', { exact: true }).fill(body);
    await card
      .getByRole('button', {
        name: admin ? 'Send reply / update status' : 'Send reply',
        exact: true,
      })
      .click();
    await expect(card.getByRole('status')).toContainText('has been saved');
    await expect(card.getByLabel('Your reply', { exact: true })).toHaveValue('');
    await expect(card.getByRole('region', { name: 'Conversation', exact: true })).toContainText(
      body,
    );
  }

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    test(`replies, preserves history, closes and reopens at ${viewport.width}px`, async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(150_000);
      await page.setViewportSize(viewport);
      const marker = `CI support conversation ${viewport.width}`;
      const request = await db.supportRequest.create({
        data: {
          requesterId: owner.id,
          cohortId,
          reason: 'OTHER',
          message: marker,
          // A late legacy write must be visible and anchored before the first new reply.
          adminResponse: 'Legacy team response',
          handledById: (
            await db.user.findUniqueOrThrow({
              where: { email: process.env.SEED_SUPER_ADMIN_EMAIL! },
            })
          ).id,
        },
      });
      const adminContext = await browser.newContext({ viewport });
      const adminPage = await adminContext.newPage();
      try {
        await signInForAudit(page, owner.email, process.env.SEED_DEFAULT_PASSWORD!);
        await page.goto('/support');
        const card = page.locator('.shadow-elevation').filter({ hasText: marker });
        await expect(card.getByText('Legacy team response', { exact: true })).toBeVisible();
        await send(card, 'Requester follow-up one');
        await send(card, 'Requester follow-up two');

        await signInForAudit(
          adminPage,
          process.env.SEED_SUPER_ADMIN_EMAIL!,
          process.env.SEED_DEFAULT_PASSWORD!,
        );
        await adminPage.goto('/admin/support');
        const adminCard = adminPage.locator('.shadow-elevation').filter({ hasText: marker });
        await send(adminCard, 'Team response one', true);
        await adminCard.getByRole('combobox').click();
        await adminPage.getByRole('option', { name: 'In progress', exact: true }).click();
        await send(adminCard, 'Team response two', true);
        await page.reload();
        await send(card, 'Requester while in progress');
        await adminPage.reload();
        const expected = [
          marker,
          'Legacy team response',
          'Requester follow-up one',
          'Requester follow-up two',
          'Team response one',
          'Team response two',
          'Requester while in progress',
        ];
        await expect(
          adminCard.getByRole('region', { name: 'Conversation' }).locator('li > p:last-child'),
        ).toHaveText(expected);
        // A stale owner composer may not append after an administrator closes.
        await card.getByLabel('Your reply', { exact: true }).fill('Too late');
        await adminCard.getByRole('combobox').click();
        await adminPage.getByRole('option', { name: 'Resolved', exact: true }).click();
        await adminCard
          .getByRole('button', { name: 'Send reply / update status', exact: true })
          .click();
        await expect(adminCard.getByLabel('Your reply', { exact: true })).toHaveCount(0);
        await card.getByRole('button', { name: 'Send reply', exact: true }).click();
        await expect(card.getByRole('alert')).toContainText('closed');
        await expect(card.getByLabel('Your reply', { exact: true })).toHaveValue('Too late');
        expect(
          await db.supportMessage.count({ where: { requestId: request.id, body: 'Too late' } }),
        ).toBe(0);
        await page.reload();
        await expect(card.getByLabel('Your reply', { exact: true })).toHaveCount(0);
        await adminCard.getByRole('combobox').click();
        await adminPage.getByRole('option', { name: 'Open', exact: true }).click();
        await adminCard
          .getByRole('button', { name: 'Send reply / update status', exact: true })
          .click();
        await expect(adminCard.getByLabel('Your reply', { exact: true })).toBeVisible();
        await page.reload();
        await send(card, 'Requester after reopening');
        await page.reload();
        await expect(
          card.getByRole('region', { name: 'Conversation' }).locator('li > p:last-child'),
        ).toHaveText([...expected, 'Requester after reopening']);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        expect(
          await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await card.screenshot({
          path: testInfo.outputPath('support-thread.png'),
          animations: 'disabled',
        });
        await adminPage.reload();
        await adminCard.screenshot({
          path: testInfo.outputPath('admin-support-thread.png'),
          animations: 'disabled',
        });
        expect(
          (await db.supportRequest.findUniqueOrThrow({ where: { id: request.id } })).adminResponse,
        ).toBe('Legacy team response');
        expect(
          await db.supportMessage.count({ where: { requestId: request.id, legacy: true } }),
        ).toBe(1);
      } finally {
        await adminContext.close();
      }
    });
  }
});
