import { test, expect } from '@playwright/test';
import { PrismaClient, type MatchStatus, type MatchingStatus } from '@prisma/client';
import { signInForAudit } from './helpers/session';

test.describe.serial('Insights reflects current assignments', () => {
  test.skip(!process.env.CI, 'Writes only to disposable CI Postgres.');
  let db: PrismaClient;
  let programmeId: string;
  let cohortId: string;
  let otherCohortId: string;
  let scopedEmail: string;
  const userIds: string[] = [];
  let sequence = 0;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      throw new Error('Insights fixtures require isolated local Postgres.');
    db = new PrismaClient();
    const programme = await db.programme.create({ data: { name: 'CI Insights regression' } });
    programmeId = programme.id;
    const cohort = await db.cohort.create({
      data: { programmeId, name: 'CI Insights current stream', status: 'ACTIVE' },
    });
    cohortId = cohort.id;
    const other = await db.cohort.create({
      data: { programmeId, name: 'CI Insights other stream', status: 'ACTIVE' },
    });
    otherCohortId = other.id;

    async function participant(
      role: 'mentor' | 'mentee',
      options: {
        cohort?: string;
        active?: boolean;
        deletedUser?: boolean;
        deletedProfile?: boolean;
        stored?: MatchingStatus;
      } = {},
    ) {
      const email = `insights-${++sequence}-${cohortId}@example.test`;
      const user = await db.user.create({
        data: {
          email,
          name: `Insights ${role} ${sequence}`,
          isActive: options.active ?? true,
          deletedAt: options.deletedUser ? new Date() : null,
        },
      });
      userIds.push(user.id);
      const data = {
        userId: user.id,
        cohortId: options.cohort ?? cohortId,
        fullName: user.name!,
        email,
        matchingStatus: options.stored ?? ('UNMATCHED' as MatchingStatus),
        deletedAt: options.deletedProfile ? new Date() : null,
      };
      if (role === 'mentor') await db.mentorProfile.create({ data });
      else await db.menteeProfile.create({ data });
      return user.id;
    }
    async function pair(
      mentorId: string,
      menteeId: string,
      status: MatchStatus,
      deleted = false,
      stream = cohortId,
    ) {
      await db.match.create({
        data: {
          cohortId: stream,
          mentorId,
          menteeId,
          score: 100,
          status,
          deletedAt: deleted ? new Date() : null,
        },
      });
    }

    // Stale UNMATCHED profiles must count as assigned; two mentees do not
    // count their shared mentor twice.
    const approvedMentor = await participant('mentor');
    const mentee = await participant('mentee');
    await pair(approvedMentor, mentee, 'ADMIN_APPROVED');
    await pair(approvedMentor, await participant('mentee'), 'ACCEPTED');
    await pair(await participant('mentor'), await participant('mentee'), 'OVERRIDDEN');

    // Stale MATCHED profiles must not hide rejected, suggested or archived pairs.
    for (const status of ['REJECTED', 'SUGGESTED', 'ADMIN_APPROVED'] as const) {
      await pair(
        await participant('mentor', { stored: 'MATCHED' }),
        await participant('mentee', { stored: 'MATCHED' }),
        status,
        status === 'ADMIN_APPROVED',
      );
    }
    await pair(
      await participant('mentor'),
      await participant('mentee', { active: false }),
      'ACCEPTED',
    );
    await pair(
      await participant('mentor', { deletedUser: true }),
      await participant('mentee'),
      'ACCEPTED',
    );
    await participant('mentor', { active: false });
    await participant('mentee', { deletedUser: true });
    await participant('mentor', { deletedProfile: true });
    await participant('mentee', { deletedProfile: true });

    const otherMentor = await participant('mentor', { cohort: otherCohortId });
    const otherMentee = await participant('mentee', { cohort: otherCohortId });
    await pair(otherMentor, otherMentee, 'ACCEPTED', false, otherCohortId);
    await pair(await participant('mentor'), otherMentee, 'ADMIN_APPROVED', false, otherCohortId);
    await pair(otherMentor, await participant('mentee'), 'ACCEPTED', false, otherCohortId);

    // Goal metrics must follow the same stream as the matching chart.
    for (const status of ['SUBMITTED', 'APPROVED', 'COMPLETED'] as const)
      await db.goal.create({
        data: { cohortId, menteeId: mentee, title: `Insights ${status}`, status },
      });
    const seed = await db.user.findUniqueOrThrow({
      where: { email: process.env.SEED_SUPER_ADMIN_EMAIL! },
    });
    const role = await db.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
    const scoped = await db.user.create({
      data: {
        email: `insights-scoped-${cohortId}@example.test`,
        name: 'Insights scoped administrator',
        passwordHash: seed.passwordHash,
        userRoles: { create: { roleId: role.id, cohortId } },
      },
    });
    userIds.push(scoped.id);
    scopedEmail = scoped.email;
  });

  test.afterAll(async () => {
    if (!db) return;
    const now = new Date();
    try {
      await db.$transaction([
        db.match.updateMany({
          where: { cohortId: { in: [cohortId, otherCohortId] } },
          data: { deletedAt: now },
        }),
        db.goal.updateMany({
          where: { cohortId: { in: [cohortId, otherCohortId] } },
          data: { deletedAt: now },
        }),
        db.mentorProfile.updateMany({
          where: { userId: { in: userIds } },
          data: { deletedAt: now },
        }),
        db.menteeProfile.updateMany({
          where: { userId: { in: userIds } },
          data: { deletedAt: now },
        }),
        db.userRole.updateMany({ where: { userId: { in: userIds } }, data: { deletedAt: now } }),
        db.user.updateMany({
          where: { id: { in: userIds } },
          data: { isActive: false, deletedAt: now, passwordHash: null },
        }),
        db.cohort.updateMany({
          where: { id: { in: [cohortId, otherCohortId] } },
          data: { deletedAt: now, status: 'ARCHIVED' },
        }),
        db.programme.updateMany({
          where: { id: programmeId },
          data: { deletedAt: now, status: 'ARCHIVED' },
        }),
      ]);
    } finally {
      await db.$disconnect();
    }
  });

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    test(`counts current assignments once per person at ${viewport.width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await signInForAudit(
        page,
        process.env.SEED_SUPER_ADMIN_EMAIL!,
        process.env.SEED_DEFAULT_PASSWORD!,
      );
      await page.goto(`/admin/insights?cohort=${cohortId}`);
      const table = page.getByRole('table', { name: 'Matching status', exact: true });
      await expect(table.getByRole('row', { name: 'Mentors 2 5', exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await expect(table.getByRole('row', { name: 'Mentees 3 5', exact: true })).toBeVisible();
      const chart = table.locator('..');
      await expect
        .poll(async () =>
          Number(
            await chart.locator('svg.recharts-surface[role="application"]').getAttribute('width'),
          ),
        )
        .toBeGreaterThan(200);
      if (viewport.width === 1440) {
        await chart.locator('.recharts-bar-rectangle').first().hover();
        const tooltip = chart.locator('.recharts-tooltip-wrapper');
        await expect(tooltip.getByText('2', { exact: true })).toBeVisible();
        await expect(tooltip.getByText('5', { exact: true })).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await chart.screenshot({
        path: testInfo.outputPath('insights-matching.png'),
        animations: 'disabled',
      });
      await page
        .getByRole('navigation', { name: 'Programme stream' })
        .getByRole('link', { name: 'CI Insights other stream', exact: true })
        .click();
      await expect(table.getByRole('row', { name: 'Mentors 1 0', exact: true })).toBeVisible();
      await expect(table.getByRole('row', { name: 'Mentees 1 0', exact: true })).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'CI Insights other stream', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
    });
  }

  test('does not expose other cohorts or metrics to a cohort-scoped administrator', async ({
    page,
  }) => {
    await signInForAudit(page, scopedEmail, process.env.SEED_DEFAULT_PASSWORD!);
    await page.goto(`/admin/insights?cohort=${cohortId}`);
    await expect(
      page
        .getByRole('table', { name: 'Matching status', exact: true })
        .getByRole('row', { name: 'Mentors 2 5', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'CI Insights other stream', exact: true }),
    ).toHaveCount(0);
    await page.goto(`/admin/insights?cohort=${otherCohortId}`);
    await expect(page.getByRole('heading', { name: '404', exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Matching status', exact: true })).toHaveCount(0);
  });
});
