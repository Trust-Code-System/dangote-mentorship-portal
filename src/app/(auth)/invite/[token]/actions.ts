'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { AuthError } from 'next-auth';
import { InviteStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { signIn } from '@/lib/auth/auth';
import { hashPassword } from '@/lib/auth/password';
import { hashInviteToken } from '@/lib/auth/invite';
import { clientIpFromHeaders } from '@/lib/auth/rate-limit';
import { checkRateLimit } from '@/lib/auth/rate-limit-shared';
import { writeAuditLog } from '@/lib/audit/audit';

const acceptSchema = z.object({
  name: z.string().min(1).max(120),
  password: z.string().min(8).max(200),
});

export type AcceptInviteState = { error?: 'invalid' | 'validation' | 'rate_limited' };

// Throttle invite acceptance per IP so the public endpoint can't be used to
// brute-force invite tokens (CLAUDE.md §14).
const ACCEPT_LIMIT = 10;
const ACCEPT_WINDOW_MS = 60_000;

// Public invite acceptance (CLAUDE.md §2: invite links). Activates an
// admin-created account: sets a password, grants the invited role, and links
// the role grant to the invite's cohort.
export async function acceptInvite(
  token: string,
  _prev: AcceptInviteState,
  formData: FormData,
): Promise<AcceptInviteState> {
  const h = await headers();
  const ip = clientIpFromHeaders(h.get('x-forwarded-for'), h.get('x-real-ip'));
  if (!(await checkRateLimit(`invite-accept:${ip}`, ACCEPT_LIMIT, ACCEPT_WINDOW_MS)).ok) {
    return { error: 'rate_limited' };
  }

  const parsed = acceptSchema.safeParse({
    name: formData.get('name'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { error: 'validation' };

  const tokenHash = hashInviteToken(token);
  const invite = await prisma.invite.findUnique({ where: { tokenHash } });

  if (
    !invite ||
    invite.deletedAt ||
    invite.status !== InviteStatus.PENDING ||
    invite.expiresAt < new Date()
  ) {
    return { error: 'invalid' };
  }

  const email = invite.email.toLowerCase();
  const passwordHash = await hashPassword(parsed.data.password);

  const accepted = await prisma.$transaction(async (tx) => {
    const account = await tx.user.findUnique({
      where: { email },
      select: { isActive: true, deletedAt: true },
    });
    if (account && (!account.isActive || account.deletedAt)) return false;
    // Claim the still-pending token atomically before changing credentials. A
    // concurrent acceptance or revocation must not reuse a single-use link.
    const claimed = await tx.invite.updateMany({
      where: {
        id: invite.id,
        status: InviteStatus.PENDING,
        deletedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { status: InviteStatus.ACCEPTED, acceptedAt: new Date() },
    });
    if (claimed.count !== 1) return false;
    const user = await tx.user.upsert({
      where: { email },
      update: { name: parsed.data.name, passwordHash, emailVerified: new Date() },
      create: { email, name: parsed.data.name, passwordHash, emailVerified: new Date() },
    });

    const role = await tx.role.findUniqueOrThrow({ where: { name: invite.roleName } });
    // cohortId is nullable, so the compound unique can't be used for upsert here.
    const existingGrant = await tx.userRole.findFirst({
      where: { userId: user.id, roleId: role.id, cohortId: invite.cohortId },
    });
    if (existingGrant) {
      await tx.userRole.update({ where: { id: existingGrant.id }, data: { deletedAt: null } });
    } else {
      await tx.userRole.create({
        data: { userId: user.id, roleId: role.id, cohortId: invite.cohortId },
      });
    }

    await tx.invite.update({
      where: { id: invite.id },
      data: { status: InviteStatus.ACCEPTED, acceptedByUserId: user.id, acceptedAt: new Date() },
    });

    await writeAuditLog(
      {
        actorId: user.id,
        cohortId: invite.cohortId,
        action: 'invite.accepted',
        entityType: 'Invite',
        entityId: invite.id,
        metadata: { roleName: invite.roleName },
      },
      tx,
    );
    return true;
  });

  if (!accepted) return { error: 'invalid' };

  try {
    await signIn('credentials', {
      email,
      password: parsed.data.password,
      redirectTo: '/dashboard',
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) return { error: 'invalid' };
    throw error;
  }
}
