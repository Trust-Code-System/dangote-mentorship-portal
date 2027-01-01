import { seedPassword } from './helpers/seed-password';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { signInForAudit } from './helpers/session';

test('publishing and unpublishing a review changes the participant screen', async ({
  page,
  browser,
}) => {
  test.skip(!process.env.CI, 'Creates fixtures only in isolated CI Postgres.');
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? ''))
    throw new Error('Publishing fixtures require isolated CI Postgres.');
  const db = new PrismaClient();
  const participantContext = await browser.newContext({ baseURL: 'http://localhost:3001' });
  let cohortId: string | undefined;
  try {
    const programme = await db.programme.findFirstOrThrow({ where: { deletedAt: null } });
    const cohort = await db.cohort.create({
      data: {
        programmeId: programme.id,
        name: 'CI publishing stream',
        status: 'ACTIVE',
        languages: ['EN'],
      },
    });
    cohortId = cohort.id;
    const password = randomUUID();
    const mentor = await db.user.create({
      data: { email: `publishing-mentor-${cohort.id}@example.test`, name: 'Publishing mentor' },
    });
    const mentee = await db.user.create({
      data: {
        email: `publishing-mentee-${cohort.id}@example.test`,
        name: 'Publishing mentee',
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    const role = await db.role.findUniqueOrThrow({ where: { name: 'MENTEE' } });
    await db.userRole.create({ data: { userId: mentee.id, roleId: role.id, cohortId } });
    await db.menteeProfile.create({
      data: { userId: mentee.id, cohortId, email: mentee.email, fullName: mentee.name! },
    });
    await db.match.create({
      data: {
        cohortId,
        mentorId: mentor.id,
        menteeId: mentee.id,
        score: 100,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
      },
    });
    const form = await db.formDefinition.create({
      data: {
        cohortId,
        type: 'MIDTERM',
        roleName: 'MENTEE',
        title: 'Publishing regression review',
        isActive: false,
        schema: {
          fields: [
            {
              id: 'q_progress',
              type: 'short_text',
              labelEn: 'What progress have you made?',
              labelFr: '',
              required: true,
            },
          ],
        },
      },
    });
    const participant = await participantContext.newPage();
    await signInForAudit(participant, mentee.email, password);
    await participant.goto('/mid-term-review');
    await expect(
      participant.getByText("Your review isn't open yet", { exact: true }),
    ).toBeVisible();
    await signInForAudit(page, 'admin@dangote.com', seedPassword());
    await page.goto(`/admin/forms?cohort=${cohortId}`);
    await page.getByRole('button', { name: 'Activate', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Deactivate', exact: true })).toBeVisible();
    expect((await db.formDefinition.findUniqueOrThrow({ where: { id: form.id } })).isActive).toBe(
      true,
    );
    await participant.reload();
    await expect(participant.getByLabel('What progress have you made?')).toBeVisible();
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();
    await participant.reload();
    await expect(
      participant.getByText("Your review isn't open yet", { exact: true }),
    ).toBeVisible();
  } finally {
    if (cohortId) await db.cohort.update({ where: { id: cohortId }, data: { status: 'DRAFT' } });
    await participantContext.close();
    await db.$disconnect();
  }
});
