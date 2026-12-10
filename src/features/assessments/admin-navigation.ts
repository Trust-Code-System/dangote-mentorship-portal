import 'server-only';
import { cache } from 'react';
import { CohortStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { adminCohortFilter, type SessionUser } from '@/lib/auth/rbac';
import { quarterlyAssessmentsEnabled } from './policy';

/** Use the same active, authorised cohort as the admin assessments page. */
export const adminQuarterlyAssessmentsEnabled = cache(async (user: SessionUser) => {
  const cohort = await prisma.cohort.findFirst({
    where: { deletedAt: null, status: CohortStatus.ACTIVE, id: adminCohortFilter(user).cohortId },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return !cohort || quarterlyAssessmentsEnabled(cohort.id);
});
