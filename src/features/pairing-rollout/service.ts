import 'server-only';
import { createHash } from 'node:crypto';
import { CohortStatus, MatchStatus, Prisma, RoleName } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { generateInviteToken, inviteExpiry, INVITE_TTL_DAYS } from '@/lib/auth/invite';
import { getMailTransport } from '@/lib/mail';
import { renderPairingEmail } from './email';
import type { PairingWorkbook, PairPerson } from './workbook';

export class PairingConflict extends Error {}
export const digest = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const committed: MatchStatus[] = [
  MatchStatus.ADMIN_APPROVED,
  MatchStatus.ACCEPTED,
  MatchStatus.OVERRIDDEN,
];

function batchMetadata(value: Prisma.JsonValue | null) {
  // Stored audit metadata must not become an arbitrary query.
  const data = value as { matchIds?: unknown; sheet?: unknown } | null;
  if (
    !data ||
    !Array.isArray(data.matchIds) ||
    !data.matchIds.length ||
    data.matchIds.length > 1000 ||
    !data.matchIds.every((id) => typeof id === 'string')
  ) {
    throw new PairingConflict('This pairing import has no valid match manifest.');
  }
  return { matchIds: data.matchIds as string[], sheet: String(data.sheet ?? '') };
}

/** All-or-nothing import. The cohort lock also serializes this workflow's concurrent imports. */
export async function commitPairingWorkbook(input: {
  workbook: PairingWorkbook;
  fingerprint: string;
  cohortId: string;
  actorId: string;
}) {
  const { workbook, cohortId, actorId } = input;
  if (workbook.issues.length)
    throw new PairingConflict('Resolve all workbook findings before importing.');
  const batchId = `pairing-import-${digest(`${cohortId}:${workbook.sheet}:${input.fingerprint}:${workbook.excludedPairs.map((p) => p.sourceRow).join(',')}`)}`;
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${cohortId}))::text`;
      const cohort = await tx.cohort.findFirst({
        where: {
          id: cohortId,
          deletedAt: null,
          status: { in: [CohortStatus.ACTIVE, CohortStatus.DRAFT] },
        },
      });
      if (!cohort) throw new PairingConflict('Choose an active or draft cohort.');
      if (await tx.auditLog.findUnique({ where: { id: batchId } }))
        return { batchId, alreadyImported: true };
      const participants = new Map<string, { person: PairPerson; role: 'MENTOR' | 'MENTEE' }>();
      for (const pair of workbook.pairs) {
        participants.set(pair.mentor.email, { person: pair.mentor, role: 'MENTOR' });
        participants.set(pair.mentee.email, { person: pair.mentee, role: 'MENTEE' });
      }
      const users = await tx.user.findMany({
        where: { email: { in: [...participants.keys()], mode: 'insensitive' } },
      });
      const userIds = users.map((u) => u.id);
      const [mentorProfiles, menteeProfiles, grants, roles, existingMatches] = await Promise.all([
        tx.mentorProfile.findMany({ where: { userId: { in: userIds } } }),
        tx.menteeProfile.findMany({ where: { userId: { in: userIds } } }),
        tx.userRole.findMany({ where: { userId: { in: userIds }, cohortId } }),
        tx.role.findMany({
          where: { name: { in: [RoleName.MENTOR, RoleName.MENTEE] }, deletedAt: null },
        }),
        tx.match.findMany({ where: { cohortId, menteeId: { in: userIds } } }),
      ]);
      if (roles.length !== 2)
        throw new PairingConflict('Mentor and mentee roles must be configured first.');
      const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
      if (byEmail.size !== users.length)
        throw new PairingConflict('Duplicate case-insensitive accounts must be resolved first.');
      for (const user of users) {
        if (user.deletedAt || !user.isActive)
          throw new PairingConflict(`Account ${user.email} is disabled or archived.`);
        if (user.email !== user.email.toLowerCase())
          throw new PairingConflict(
            `Normalize the existing account email ${user.email} to lowercase before importing, so activation uses the same account.`,
          );
      }
      for (const profile of [...mentorProfiles, ...menteeProfiles]) {
        if (profile.deletedAt || profile.cohortId !== cohortId) {
          throw new PairingConflict(
            `An existing profile for ${profile.email} is archived or belongs to another cohort. Resolve it before importing.`,
          );
        }
      }
      const newUsers = await tx.user.createManyAndReturn({
        data: [...participants.values()]
          .filter(({ person }) => !byEmail.has(person.email))
          .map(({ person }) => ({ email: person.email, name: person.name })),
      });
      const ids = new Map([...users, ...newUsers].map((u) => [u.email.toLowerCase(), u.id]));
      const roleIds = new Map(roles.map((role) => [role.name, role.id]));
      const newGrants = [...participants].flatMap(([email, { role }]) => {
        const userId = ids.get(email)!;
        const roleId = roleIds.get(role)!;
        const existing = grants.find((g) => g.userId === userId && g.roleId === roleId);
        if (existing?.deletedAt)
          throw new PairingConflict(`The ${role.toLowerCase()} role for ${email} is archived.`);
        return existing ? [] : [{ userId, roleId, cohortId }];
      });
      await tx.userRole.createMany({ data: newGrants });
      const profileData = (p: PairPerson) => ({
        userId: ids.get(p.email)!,
        cohortId,
        fullName: p.name,
        email: p.email,
        department: p.department || null,
        jobTitle: p.jobTitle || null,
        location: p.location || null,
      });
      const mentorLoad = new Map<string, number>();
      for (const p of workbook.pairs)
        mentorLoad.set(p.mentor.email, (mentorLoad.get(p.mentor.email) ?? 0) + 1);
      await tx.mentorProfile.createMany({
        data: [...participants.values()]
          .filter(
            ({ role, person }) =>
              role === 'MENTOR' && !mentorProfiles.some((p) => p.userId === ids.get(person.email)),
          )
          .map(({ person }) => ({
            ...profileData(person),
            maxMentees: Math.max(2, mentorLoad.get(person.email) ?? 0),
          })),
      });
      await tx.menteeProfile.createMany({
        data: [...participants.values()]
          .filter(
            ({ role, person }) =>
              role === 'MENTEE' && !menteeProfiles.some((p) => p.userId === ids.get(person.email)),
          )
          .map(({ person }) => profileData(person)),
      });
      const matchIds: string[] = [];
      const newMatches: Prisma.MatchCreateManyInput[] = [];
      for (const p of workbook.pairs) {
        const mentorId = ids.get(p.mentor.email)!;
        const menteeId = ids.get(p.mentee.email)!;
        const active = existingMatches.filter(
          (m) => m.menteeId === menteeId && !m.deletedAt && committed.includes(m.status),
        );
        if (active.some((m) => m.mentorId !== mentorId))
          throw new PairingConflict(`${p.mentee.email} already has a different approved partner.`);
        const exact = existingMatches.find(
          (m) => m.mentorId === mentorId && m.menteeId === menteeId,
        );
        if (exact && (exact.deletedAt || exact.status === MatchStatus.REJECTED))
          throw new PairingConflict(
            `Pair ${p.pairId} has archived or rejected history. Review it manually.`,
          );
        if (exact) matchIds.push(exact.id);
        const flags = {
          source: 'reviewed_workbook',
          sheet: workbook.sheet,
          row: p.sourceRow,
          pairId: p.pairId,
          scoreProvided: p.score !== null,
        };
        if (exact?.status === MatchStatus.SUGGESTED) {
          await tx.match.update({
            where: { id: exact.id },
            data: {
              status: MatchStatus.ADMIN_APPROVED,
              approvedById: actorId,
              flags,
              score: p.score ?? 0,
            },
          });
        } else if (!exact) {
          newMatches.push({
            cohortId,
            mentorId,
            menteeId,
            score: p.score ?? 0,
            status: MatchStatus.ADMIN_APPROVED,
            approvedById: actorId,
            flags,
          });
        }
      }
      const createdMatches = await tx.match.createManyAndReturn({
        data: newMatches,
        select: { id: true },
      });
      matchIds.push(...createdMatches.map((m) => m.id));
      await tx.match.updateMany({
        where: {
          cohortId,
          menteeId: { in: workbook.pairs.map((p) => ids.get(p.mentee.email)!) },
          status: MatchStatus.SUGGESTED,
          id: { notIn: matchIds },
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });
      // Do not overwrite existing profile responses, credentials, or accepted-pair history.
      await tx.auditLog.create({
        data: {
          id: batchId,
          actorId,
          cohortId,
          action: 'pairing.imported',
          entityType: 'PairingBatch',
          entityId: batchId,
          metadata: {
            sheet: workbook.sheet,
            fingerprint: input.fingerprint,
            pairs: matchIds.length,
            mentors: workbook.mentors,
            mentees: workbook.mentees,
            matchIds,
            excludedRows: workbook.excludedPairs.map((p) => ({
              row: p.sourceRow,
              pairId: p.pairId,
              reason: p.reason,
            })),
          },
        },
      });
      return { batchId, alreadyImported: false };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 },
  );
}

export interface PairingRecipient {
  userId: string;
  name: string;
  email: string;
  role: 'MENTOR' | 'MENTEE';
  partners: Array<{ name: string; email: string }>;
  matchIds: string[];
  deliveryId: string;
  status: 'pending' | 'reserved' | 'provider_accepted' | 'failed_or_unknown';
}

export async function loadPairingBatch(batchId: string) {
  const batch = await prisma.auditLog.findFirst({
    where: { id: batchId, action: 'pairing.imported', deletedAt: null },
  });
  if (!batch?.cohortId) throw new PairingConflict('Pairing import not found.');
  const metadata = batchMetadata(batch.metadata);
  const cohort = await prisma.cohort.findFirst({
    where: {
      id: batch.cohortId,
      deletedAt: null,
      status: { in: [CohortStatus.ACTIVE, CohortStatus.DRAFT] },
    },
  });
  if (!cohort) throw new PairingConflict('This cohort is no longer active or draft.');
  const matches = await prisma.match.findMany({
    where: {
      id: { in: metadata.matchIds },
      cohortId: batch.cohortId,
      deletedAt: null,
      status: { in: committed },
    },
    include: { mentor: true, mentee: true },
  });
  if (matches.length !== metadata.matchIds.length)
    throw new PairingConflict('The imported pairings have changed. Review them before sending.');
  const recipients = new Map<string, PairingRecipient>();
  for (const match of matches) {
    for (const [role, user, partner] of [
      ['MENTOR', match.mentor, match.mentee],
      ['MENTEE', match.mentee, match.mentor],
    ] as const) {
      if (!user.isActive || user.deletedAt || !partner.isActive || partner.deletedAt)
        throw new PairingConflict(
          'A paired account is disabled or archived. Review before sending.',
        );
      const existing = recipients.get(user.id);
      if (existing && existing.role !== role)
        throw new PairingConflict('A participant has conflicting roles in this import.');
      const recipient = existing ?? {
        userId: user.id,
        name: user.name ?? user.email,
        email: user.email,
        role,
        partners: [],
        matchIds: [],
        deliveryId: '',
        status: 'pending',
      };
      recipient.partners.push({ name: partner.name ?? partner.email, email: partner.email });
      recipient.matchIds.push(match.id);
      recipients.set(user.id, recipient);
    }
  }
  const result = [...recipients.values()].sort(
    (a, b) => a.role.localeCompare(b.role) || a.email.localeCompare(b.email),
  );
  for (const r of result) {
    r.matchIds.sort();
    r.partners.sort((a, b) => a.email.localeCompare(b.email));
    r.deliveryId = `pairing-mail-${digest(`${batch.cohortId}:${r.userId}:${r.role}:${r.matchIds.join(',')}`)}`;
  }
  const deliveries = await prisma.auditLog.findMany({
    where: { id: { in: result.map((r) => r.deliveryId) } },
    select: { id: true, metadata: true },
  });
  for (const r of result) {
    const record = deliveries.find((d) => d.id === r.deliveryId);
    if (record) {
      const status = (record.metadata as { status?: string } | null)?.status;
      r.status =
        status === 'provider_accepted' || status === 'failed_or_unknown' ? status : 'reserved';
    }
  }
  return { cohortId: batch.cohortId, sheet: metadata.sheet, recipients: result };
}

export function pairingPortalUrl() {
  const url = new URL(process.env.AUTH_URL ?? 'http://localhost:3000');
  if (
    (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new PairingConflict('Configure AUTH_URL with the public HTTPS portal origin.');
  }
  if (process.env.NODE_ENV === 'production' && !process.env.AUTH_URL)
    throw new PairingConflict('Configure AUTH_URL before sending.');
  return url.origin;
}

/** Reserve before provider I/O. Unknown outcomes are visible and never automatically retried. */
export async function sendNextPairingEmails(batchId: string, actorId: string) {
  const transport = getMailTransport();
  if (!['smtp', 'resend', 'microsoft-graph'].includes(transport.id))
    throw new PairingConflict(
      'Configure a real email provider before sending pairing invitations.',
    );
  const portalUrl = pairingPortalUrl();
  const batch = await loadPairingBatch(batchId);
  let accepted = 0;
  let failed = 0;
  for (const recipient of batch.recipients.filter((r) => r.status === 'pending').slice(0, 5)) {
    const reserved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${recipient.deliveryId}))::text`;
      if (await tx.auditLog.findUnique({ where: { id: recipient.deliveryId } })) return null;
      const { token, tokenHash } = generateInviteToken();
      await tx.invite.create({
        data: {
          cohortId: batch.cohortId,
          email: recipient.email.toLowerCase(),
          roleName: recipient.role,
          tokenHash,
          expiresAt: inviteExpiry(),
          invitedById: actorId,
        },
      });
      await tx.auditLog.create({
        data: {
          id: recipient.deliveryId,
          actorId,
          cohortId: batch.cohortId,
          action: 'pairing.email_attempted',
          entityType: 'PairingBatch',
          entityId: batchId,
          metadata: { userId: recipient.userId, status: 'reserved', attempts: 1 },
        },
      });
      return token;
    });
    if (!reserved) continue;
    const message = renderPairingEmail({
      recipientName: recipient.name,
      role: recipient.role,
      partners: recipient.partners,
      portalUrl,
      accessUrl: `${portalUrl}/invite/${reserved}`,
      expiresInDays: INVITE_TTL_DAYS,
    });
    try {
      await transport.send({ to: recipient.email, ...message });
    } catch {
      await prisma.auditLog.update({
        where: { id: recipient.deliveryId },
        data: { metadata: { userId: recipient.userId, status: 'failed_or_unknown', attempts: 1 } },
      });
      failed++;
      break; // A provider outage must not consume the entire recipient list.
    }
    // Keep provider acceptance separate from inbox delivery. If recording fails,
    // the reservation survives, preventing a repeat of a possibly delivered email.
    await prisma.auditLog.update({
      where: { id: recipient.deliveryId },
      data: { metadata: { userId: recipient.userId, status: 'provider_accepted', attempts: 1 } },
    });
    accepted++;
  }
  return { accepted, failed };
}
