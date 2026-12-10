import { test, expect, type Locator } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { signInForAudit } from './helpers/session';

test.describe.serial('goal submission regression', () => {
  test.skip(!process.env.CI, 'Writes only to disposable CI Postgres.');
  let db: PrismaClient;
  let cohortId: string;
  let mentee: { id: string; email: string };
  let mentor: { id: string; email: string };

  test.beforeAll(async () => {
    if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? '')) {
      throw new Error('Goal fixtures require isolated local CI Postgres.');
    }
    db = new PrismaClient();
    const seed = await db.user.findUniqueOrThrow({
      where: { email: process.env.SEED_SUPER_ADMIN_EMAIL! },
    });
    const programme = await db.programme.create({ data: { name: 'CI goal regression' } });
    const cohort = await db.cohort.create({
      data: {
        programmeId: programme.id,
        name: 'Goal regression',
        status: 'DRAFT',
        languages: ['EN'],
      },
    });
    cohortId = cohort.id;
    await db.featureFlag.create({ data: { cohortId, key: 'phase2_goal_setting', enabled: true } });
    for (const roleName of ['MENTEE', 'MENTOR'] as const) {
      const user = await db.user.create({
        data: {
          email: `goal-${roleName.toLowerCase()}-${cohortId}@example.test`,
          name: `Goal ${roleName === 'MENTEE' ? 'Mentee' : 'Mentor'}`,
          passwordHash: seed.passwordHash,
          notificationPreference: { create: { emailEnabled: false, digestEnabled: false } },
        },
      });
      const role = await db.role.findUniqueOrThrow({ where: { name: roleName } });
      await db.userRole.create({ data: { userId: user.id, cohortId, roleId: role.id } });
      const profile = {
        userId: user.id,
        cohortId,
        fullName: user.name!,
        email: user.email,
        department: 'Operations',
        jobTitle: 'Engineer',
        trainingStatus: 'COMPLETED' as const,
      };
      if (roleName === 'MENTEE') {
        mentee = user;
        await db.menteeProfile.create({
          data: { ...profile, careerGoals: 'Improve project delivery' },
        });
      } else {
        mentor = user;
        await db.mentorProfile.create({ data: { ...profile, whyMentor: 'Develop leaders' } });
      }
    }
    await db.match.create({
      data: {
        cohortId,
        menteeId: mentee.id,
        mentorId: mentor.id,
        score: 100,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
      },
    });
  });

  test.afterAll(async () => db?.$disconnect());

  async function completeFollowUp(form: Locator) {
    await expect(form.getByText('Basic information', { exact: true })).toHaveCount(0);
    await expect(form.getByLabel('Mentee name', { exact: true })).toHaveCount(0);
    await form.getByLabel('Coaching and guidance', { exact: true }).check();
    await form
      .getByLabel('What steps will you take to stay committed?')
      .fill('Review the milestones each month.');
    await form.getByRole('radio', { name: 'Monthly', exact: true }).check();
    await form.getByLabel('Next review date', { exact: true }).fill('2027-01-10');
    await form.getByLabel('Mentee sign-off date', { exact: true }).fill('2026-12-10');
    await form
      .getByRole('checkbox', { name: 'I confirm these goals and actions as the mentee.' })
      .check();
  }

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    test(`creates, submits and approves a goal at ${viewport.width}px`, async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(180_000);
      await page.setViewportSize(viewport);
      await signInForAudit(page, mentee.email, process.env.SEED_DEFAULT_PASSWORD!);
      await page.goto('/goals');
      const form = page
        .locator('form')
        .filter({ has: page.locator('input[name="title"]') })
        .first();
      await form.getByRole('button', { name: 'Next step' }).click();
      await expect(form.getByRole('alert')).toContainText(
        'Goal title: Enter at least 3 characters.',
      );
      await expect(form.getByLabel('Goal title')).toBeFocused();
      const title = `Improve project delivery at ${viewport.width}px`;
      await form.getByLabel('Goal title').fill(title);
      await form.getByLabel('Competency to develop').fill('Project management');
      await form.getByRole('button', { name: 'Next step' }).click();
      await form.getByLabel('How success is measured').fill('Complete all planned milestones.');
      await form.getByRole('button', { name: 'Next step' }).click();
      await form.getByLabel('Key actions').fill('Review milestones with my mentor.');
      await form.getByRole('button', { name: 'Next step' }).click();
      await form.getByLabel('Why it matters').fill('Deliver projects on time.');
      await form.getByRole('button', { name: 'Next step' }).click();
      await expect(form.getByRole('button', { name: 'Save goal', exact: true })).toBeEnabled();
      expect(await db.goal.count({ where: { cohortId, menteeId: mentee.id, title } })).toBe(0);
      await form.getByLabel('Target date', { exact: true }).fill('2027-02-01');
      await completeFollowUp(form);
      expect(await db.goal.count({ where: { cohortId, menteeId: mentee.id, title } })).toBe(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('completed-goal.png'), fullPage: true });
      await form.getByRole('button', { name: 'Save goal', exact: true }).click();
      await expect(form.getByRole('status')).toContainText('Goal saved as a draft');
      await expect(form.getByLabel('Goal title')).toHaveValue('');
      const goal = await db.goal.findFirstOrThrow({
        where: { cohortId, menteeId: mentee.id, title },
      });
      expect(goal.settingDetails).toMatchObject({
        menteeName: '',
        mentorName: '',
        accepted: true,
        acceptedByUserId: mentee.id,
      });
      const submit = page
        .locator('form')
        .filter({ has: page.locator(`input[name="goalId"][value="${goal.id}"]`) })
        .filter({ has: page.getByRole('button', { name: 'Submit for mentor review' }) });
      await submit.getByRole('button').click();
      await expect
        .poll(async () => (await db.goal.findUniqueOrThrow({ where: { id: goal.id } })).status, {
          timeout: 15_000,
        })
        .toBe('SUBMITTED');
      const reviewerContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
      try {
        const reviewer = await reviewerContext.newPage();
        await signInForAudit(reviewer, mentor.email, process.env.SEED_DEFAULT_PASSWORD!);
        await reviewer.goto('/goals');
        const review = reviewer
          .locator('form')
          .filter({ has: reviewer.locator(`input[name="goalId"][value="${goal.id}"]`) });
        await review.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect
          .poll(async () => (await db.goal.findUniqueOrThrow({ where: { id: goal.id } })).status, {
            timeout: 15_000,
          })
          .toBe('APPROVED');
      } finally {
        await reviewerContext.close();
      }
    });
  }

  test('an older draft without setting details can be completed and submitted', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const goal = await db.goal.create({
      data: {
        cohortId,
        menteeId: mentee.id,
        title: 'Older goal without follow-up',
        learningActivity: 'Review milestones',
        successMeasure: 'Meet all milestones',
        endDate: new Date('2027-02-01'),
      },
    });
    await signInForAudit(page, mentee.email, process.env.SEED_DEFAULT_PASSWORD!);
    await page.goto('/goals');
    const form = page
      .locator('form')
      .filter({ has: page.locator(`input[name="goalId"][value="${goal.id}"]`) })
      .filter({ has: page.locator('input[name="title"]') });
    await form.locator('..').locator('..').getByText('Edit goal', { exact: true }).click();
    for (let i = 0; i < 4; i++) await form.getByRole('button', { name: 'Next step' }).click();
    await completeFollowUp(form);
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form.getByRole('status')).toContainText('Goal saved as a draft');
    await page
      .locator('form')
      .filter({ has: page.locator(`input[name="goalId"][value="${goal.id}"]`) })
      .getByRole('button', { name: 'Submit for mentor review' })
      .click();
    await expect
      .poll(async () => (await db.goal.findUniqueOrThrow({ where: { id: goal.id } })).status, {
        timeout: 15_000,
      })
      .toBe('SUBMITTED');
  });
});
