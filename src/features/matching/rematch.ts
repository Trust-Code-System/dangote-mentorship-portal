import 'server-only';
import { MatchStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db/prisma';
import { assertCohortAccess, ForbiddenError, hasAnyRole, type SessionUser } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { writeAuditLog } from '@/lib/audit/audit';
import { COMMITTED_STATUSES } from './data';
import { ParticipantConflictError } from '@/features/profiles/admin-management';

export const rematchSchema = z.object({
  profileId: z.string().cuid(),
  mentorId: z.string().cuid(),
  expectedMatchId: z.union([z.literal(''), z.string().cuid()]),
  reason: z.string().trim().min(5).max(500),
  confirmed: z.literal('on'),
});

export async function loadRematchContext(actor: SessionUser, profileId: string) {
  if (!hasAnyRole(actor, ADMIN_ROLES)) throw new ForbiddenError();
  const mentee = await prisma.menteeProfile.findFirst({
    where: {
      id: profileId,
      deletedAt: null,
      user: { isActive: true, deletedAt: null },
      cohort: { deletedAt: null, status: 'ACTIVE' },
    },
    select: { id: true, userId: true, cohortId: true, fullName: true, preferredLanguage: true },
  });
  if (!mentee) return null;
  assertCohortAccess(actor, mentee.cohortId);
  const [matches, mentors, loads] = await Promise.all([
    prisma.match.findMany({
      where: {
        cohortId: mentee.cohortId,
        menteeId: mentee.userId,
        deletedAt: null,
        status: { in: COMMITTED_STATUSES },
      },
      select: { id: true, mentorId: true, mentor: { select: { name: true } } },
    }),
    prisma.mentorProfile.findMany({
      where: {
        cohortId: mentee.cohortId,
        deletedAt: null,
        preferredLanguage: mentee.preferredLanguage,
        user: { isActive: true, deletedAt: null },
      },
      select: { userId: true, fullName: true, maxMentees: true },
      orderBy: { fullName: 'asc' },
    }),
    prisma.match.groupBy({
      by: ['mentorId'],
      where: { cohortId: mentee.cohortId, deletedAt: null, status: { in: COMMITTED_STATUSES } },
      _count: true,
    }),
  ]);
  const counts = new Map(loads.map((row) => [row.mentorId, row._count]));
  return {
    mentee,
    matches,
    mentors: mentors.filter(
      (m) =>
        m.userId !== mentee.userId &&
        !matches.some((pair) => pair.mentorId === m.userId) &&
        (counts.get(m.userId) ?? 0) < m.maxMentees,
    ),
  };
}

export async function replaceParticipantMatch(
  actor: SessionUser,
  input: z.infer<typeof rematchSchema>,
) {
  if (!hasAnyRole(actor, ADMIN_ROLES)) throw new ForbiddenError();
  const data = rematchSchema.parse(input);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const mentee = await tx.menteeProfile.findFirst({
          where: {
            id: data.profileId,
            deletedAt: null,
            user: { isActive: true, deletedAt: null },
            cohort: { status: 'ACTIVE', deletedAt: null },
          },
        });
        if (!mentee)
          throw new ParticipantConflictError(
            'The mentee is no longer available in an active cohort.',
          );
        assertCohortAccess(actor, mentee.cohortId);
        const mentor = await tx.mentorProfile.findFirst({
          where: {
            userId: data.mentorId,
            cohortId: mentee.cohortId,
            deletedAt: null,
            user: { isActive: true, deletedAt: null },
          },
        });
        if (!mentor || mentor.userId === mentee.userId)
          throw new ParticipantConflictError('Choose an active mentor in this cohort.');
        if (mentor.preferredLanguage !== mentee.preferredLanguage)
          throw new ParticipantConflictError(
            'Mentor and mentee must use the same programme language.',
          );
        const current = await tx.match.findMany({
          where: {
            cohortId: mentee.cohortId,
            menteeId: mentee.userId,
            status: { in: COMMITTED_STATUSES },
            deletedAt: null,
          },
        });
        if (current.length > 1 || (current[0]?.id ?? '') !== data.expectedMatchId) {
          throw new ParticipantConflictError('This pairing changed. Reload it before rematching.');
        }
        if (current[0]?.mentorId === mentor.userId)
          throw new ParticipantConflictError('This mentor is already assigned.');
        const load = await tx.match.count({
          where: {
            cohortId: mentee.cohortId,
            mentorId: mentor.userId,
            status: { in: COMMITTED_STATUSES },
            deletedAt: null,
          },
        });
        if (load >= mentor.maxMentees)
          throw new ParticipantConflictError('This mentor has reached their mentee capacity.');
        const now = new Date();
        // Retire the former pair and suggestions, preserving all records and their history.
        await tx.match.updateMany({
          where: {
            cohortId: mentee.cohortId,
            menteeId: mentee.userId,
            deletedAt: null,
            status: { in: [...COMMITTED_STATUSES, MatchStatus.SUGGESTED] },
          },
          data: { deletedAt: now },
        });
        const assignment = {
          status: MatchStatus.OVERRIDDEN,
          approvedById: actor.id,
          acceptedAt: null,
          deletedAt: null,
          score: 0,
          aiRationale: null,
          flags: Prisma.DbNull,
          menteeCertificateApprovedAt: null,
          menteeCertificateApprovedById: null,
          icebreakerJson: Prisma.DbNull,
          icebreakerGeneratedAt: null,
        };
        const match = await tx.match.upsert({
          where: {
            cohortId_mentorId_menteeId: {
              cohortId: mentee.cohortId,
              mentorId: mentor.userId,
              menteeId: mentee.userId,
            },
          },
          create: {
            cohortId: mentee.cohortId,
            mentorId: mentor.userId,
            menteeId: mentee.userId,
            ...assignment,
          },
          update: assignment,
        });
        await tx.menteeProfile.update({
          where: { id: mentee.id },
          data: { matchingStatus: 'MATCHED' },
        });
        await tx.mentorProfile.update({
          where: { id: mentor.id },
          data: { matchingStatus: 'MATCHED' },
        });
        const previousMentor = current[0]?.mentorId;
        if (previousMentor) {
          const remaining = await tx.match.count({
            where: {
              cohortId: mentee.cohortId,
              mentorId: previousMentor,
              deletedAt: null,
              status: { in: COMMITTED_STATUSES },
            },
          });
          await tx.mentorProfile.updateMany({
            where: { cohortId: mentee.cohortId, userId: previousMentor },
            data: { matchingStatus: remaining ? 'MATCHED' : 'UNMATCHED' },
          });
        }
        await writeAuditLog(
          {
            actorId: actor.id,
            cohortId: mentee.cohortId,
            action: 'match.rematched',
            entityType: 'Match',
            entityId: match.id,
            metadata: {
              previousMatchId: current[0]?.id ?? null,
              previousMentorId: previousMentor ?? null,
              mentorId: mentor.userId,
              menteeId: mentee.userId,
              reason: data.reason,
            },
          },
          tx,
        );
        return {
          id: match.id,
          mentorId: mentor.userId,
          menteeId: mentee.userId,
          cohortId: mentee.cohortId,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034'].includes(error.code)
    )
      throw new ParticipantConflictError(
        'Another administrator changed this pairing. Reload before rematching.',
      );
    throw error;
  }
}
