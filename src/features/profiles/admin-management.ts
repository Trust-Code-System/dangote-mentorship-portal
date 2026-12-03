import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { assertCohortAccess, ForbiddenError, hasAnyRole, type SessionUser } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { writeAuditLog } from '@/lib/audit/audit';
import { adminProfileSchema, type AdminProfileInput } from './admin-schema';

export class ParticipantConflictError extends Error {}

export async function loadEditableProfile(
  actor: SessionUser,
  kind: 'mentor' | 'mentee',
  id: string,
) {
  if (!hasAnyRole(actor, ADMIN_ROLES)) throw new ForbiddenError();
  const where = { id, deletedAt: null, user: { isActive: true, deletedAt: null } };
  const include = { user: { select: { updatedAt: true } } };
  const profile =
    kind === 'mentor'
      ? await prisma.mentorProfile.findFirst({ where, include })
      : await prisma.menteeProfile.findFirst({ where, include });
  if (profile) assertCohortAccess(actor, profile.cohortId);
  return profile;
}

/** Keep account identity and both participant profiles in sync in one audited write. */
export async function saveAdminProfile(actor: SessionUser, input: AdminProfileInput) {
  if (!hasAnyRole(actor, ADMIN_ROLES)) throw new ForbiddenError();
  const data = adminProfileSchema.parse(input);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const profile =
          data.kind === 'mentor'
            ? await tx.mentorProfile.findFirst({ where: { id: data.profileId, deletedAt: null } })
            : await tx.menteeProfile.findFirst({ where: { id: data.profileId, deletedAt: null } });
        if (!profile)
          throw new ParticipantConflictError('This participant profile is no longer available.');
        assertCohortAccess(actor, profile.cohortId);
        const user = await tx.user.findFirst({
          where: { id: profile.userId, isActive: true, deletedAt: null },
          include: {
            userRoles: { where: { deletedAt: null }, select: { role: { select: { name: true } } } },
            mentorProfile: true,
            menteeProfile: true,
          },
        });
        if (!user)
          throw new ParticipantConflictError('This participant account is no longer available.');
        // Participant management cannot take over another administrator's login.
        if (
          user.id !== actor.id &&
          user.userRoles.some((grant) => ADMIN_ROLES.includes(grant.role.name))
        ) {
          throw new ForbiddenError('Administrator accounts must be managed separately.');
        }
        for (const related of [user.mentorProfile, user.menteeProfile]) {
          if (related && !related.deletedAt) assertCohortAccess(actor, related.cohortId);
        }
        if (
          profile.updatedAt.toISOString() !== data.updatedAt ||
          user.updatedAt.toISOString() !== data.userUpdatedAt
        ) {
          throw new ParticipantConflictError('This profile changed. Reload it before saving.');
        }
        const duplicate = await tx.user.findFirst({
          where: { email: { equals: data.email, mode: 'insensitive' }, id: { not: user.id } },
          select: { id: true },
        });
        const profileDuplicate = await Promise.all([
          tx.mentorProfile.findFirst({
            where: { email: { equals: data.email, mode: 'insensitive' }, userId: { not: user.id } },
            select: { id: true },
          }),
          tx.menteeProfile.findFirst({
            where: { email: { equals: data.email, mode: 'insensitive' }, userId: { not: user.id } },
            select: { id: true },
          }),
        ]);
        if (duplicate || profileDuplicate.some(Boolean))
          throw new ParticipantConflictError('That email belongs to another participant.');
        const identity = { fullName: data.fullName, email: data.email };
        await tx.user.update({
          where: { id: user.id },
          data: {
            name: data.fullName,
            email: data.email,
            ...(data.email !== user.email ? { emailVerified: null } : {}),
          },
        });
        await tx.mentorProfile.updateMany({ where: { userId: user.id }, data: identity });
        await tx.menteeProfile.updateMany({ where: { userId: user.id }, data: identity });
        const shared = {
          phone: data.phone || null,
          department: data.department || null,
          jobTitle: data.jobTitle || null,
          location: data.location || null,
          personality: data.personality || null,
          interests: data.interests || null,
          whyMentor: data.whyMentor || null,
        };
        if (data.kind === 'mentor') {
          await tx.mentorProfile.update({
            where: { id: profile.id },
            data: {
              ...shared,
              yearsExperience: data.yearsExperience === '' ? null : data.yearsExperience,
              currentRole: data.currentRole || null,
              previousRoles: data.previousRoles || null,
              whatCanLearn: data.whatCanLearn || null,
              availability: data.availability || null,
            },
          });
        } else {
          await tx.menteeProfile.update({
            where: { id: profile.id },
            data: {
              ...shared,
              currentGrade: data.currentGrade || null,
              previousPositions: data.previousPositions || null,
              careerGoals: data.careerGoals || null,
            },
          });
        }
        if (data.email !== user.email) {
          // Old reset links must not remain usable after correcting the login address.
          await tx.passwordResetToken.updateMany({
            where: { userId: user.id, usedAt: null, deletedAt: null },
            data: { deletedAt: new Date() },
          });
          await tx.invite.updateMany({
            where: {
              email: { equals: user.email, mode: 'insensitive' },
              status: 'PENDING',
              deletedAt: null,
            },
            data: { status: 'REVOKED' },
          });
        }
        await writeAuditLog(
          {
            actorId: actor.id,
            cohortId: profile.cohortId,
            action: 'profile.admin_updated',
            entityType: data.kind === 'mentor' ? 'MentorProfile' : 'MenteeProfile',
            entityId: profile.id,
            metadata: {
              userId: user.id,
              emailChanged: data.email !== user.email,
              fields: Object.keys(data).filter(
                (key) => !['kind', 'profileId', 'updatedAt', 'userUpdatedAt'].includes(key),
              ),
            },
          },
          tx,
        );
        return { id: profile.id };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034'].includes(error.code)
    ) {
      throw new ParticipantConflictError(
        'This account changed or the email is already in use. Reload before saving.',
      );
    }
    throw error;
  }
}
