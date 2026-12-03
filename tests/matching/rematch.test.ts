// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/auth/rbac';
const mocks = vi.hoisted(() => ({
  db: {
    mentorProfile: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    menteeProfile: { findFirst: vi.fn(), update: vi.fn() },
    match: { findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: mocks.db }));
import { replaceParticipantMatch } from '@/features/matching/rematch';
const actor: SessionUser = {
  id: 'admin',
  email: 'admin@example.com',
  image: null,
  roles: ['SUPER_ADMIN'],
  adminCohortScope: ['cohort'],
  locale: 'EN',
};
const profileId = 'c000000000000000000000001';
const oldId = 'c000000000000000000000002';
const mentorId = 'c000000000000000000000003';
const input = {
  profileId,
  mentorId,
  expectedMatchId: oldId,
  confirmed: 'on' as const,
  reason: 'Participant requested a new mentor',
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.$transaction.mockImplementation(async (work) => work(mocks.db));
  mocks.db.menteeProfile.findFirst.mockResolvedValue({
    id: profileId,
    userId: 'mentee',
    cohortId: 'cohort',
    preferredLanguage: 'EN',
  });
  mocks.db.mentorProfile.findFirst.mockResolvedValue({
    id: 'mentor-profile',
    userId: mentorId,
    preferredLanguage: 'EN',
    maxMentees: 2,
  });
  mocks.db.match.findMany.mockResolvedValue([
    { id: oldId, mentorId: 'old-mentor', status: 'ACCEPTED' },
  ]);
  mocks.db.match.count.mockResolvedValue(0);
  mocks.db.match.upsert.mockResolvedValue({ id: 'new-match' });
});
describe('admin rematching', () => {
  it('retires the previous pairing before assigning a new one awaiting acceptance, preserving history and auditing the reason', async () => {
    const result = await replaceParticipantMatch(actor, input);
    expect(result).toMatchObject({ mentorId, menteeId: 'mentee', cohortId: 'cohort' });
    expect(mocks.db.match.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { deletedAt: expect.any(Date) } }),
    );
    expect(mocks.db.match.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: 'OVERRIDDEN',
          acceptedAt: null,
          menteeCertificateApprovedAt: null,
        }),
      }),
    );
    expect(mocks.db.mentorProfile.updateMany).toHaveBeenCalledWith({
      where: { cohortId: 'cohort', userId: 'old-mentor' },
      data: { matchingStatus: 'UNMATCHED' },
    });
    expect(mocks.db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'match.rematched',
          metadata: expect.objectContaining({ previousMatchId: oldId, reason: input.reason }),
        }),
      }),
    );
    expect(mocks.db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
      timeout: 15_000,
    });
  });
  it('rejects non-admins and cross-cohort writes', async () => {
    await expect(
      replaceParticipantMatch({ ...actor, roles: ['MENTEE'] }, input),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      replaceParticipantMatch({ ...actor, adminCohortScope: [] }, input),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.db.match.upsert).not.toHaveBeenCalled();
  });
  it('rejects a stale pairing rather than replacing a newer assignment', async () => {
    await expect(replaceParticipantMatch(actor, { ...input, expectedMatchId: '' })).rejects.toThrow(
      'Reload',
    );
    expect(mocks.db.match.updateMany).not.toHaveBeenCalled();
  });
  it('rejects cross-language replacements', async () => {
    mocks.db.mentorProfile.findFirst.mockResolvedValue({
      userId: mentorId,
      preferredLanguage: 'FR',
    });
    await expect(replaceParticipantMatch(actor, input)).rejects.toThrow('same programme language');
    expect(mocks.db.match.updateMany).not.toHaveBeenCalled();
  });
  it('rejects full mentors without retiring the current pair', async () => {
    mocks.db.match.count.mockResolvedValue(2);
    await expect(replaceParticipantMatch(actor, input)).rejects.toThrow('capacity');
    expect(mocks.db.match.updateMany).not.toHaveBeenCalled();
  });
  it('requires an explicit confirmation and a useful reason', async () => {
    await expect(
      replaceParticipantMatch(actor, { ...input, confirmed: '' } as unknown as typeof input),
    ).rejects.toThrow();
    await expect(replaceParticipantMatch(actor, { ...input, reason: '' })).rejects.toThrow();
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });
  it('can assign an unmatched mentee but rejects a missing or inactive mentor', async () => {
    mocks.db.match.findMany.mockResolvedValue([]);
    await expect(
      replaceParticipantMatch(actor, { ...input, expectedMatchId: '' }),
    ).resolves.toMatchObject({ id: 'new-match' });
    mocks.db.mentorProfile.findFirst.mockResolvedValue(null);
    await expect(replaceParticipantMatch(actor, input)).rejects.toThrow('active mentor');
  });
});
