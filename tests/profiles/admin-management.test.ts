// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/auth/rbac';
import type { AdminProfileInput } from '@/features/profiles/admin-schema';

const mocks = vi.hoisted(() => ({
  db: {
    mentorProfile: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    menteeProfile: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    user: { findFirst: vi.fn(), update: vi.fn() },
    passwordResetToken: { updateMany: vi.fn() },
    invite: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: mocks.db }));
import { saveAdminProfile } from '@/features/profiles/admin-management';

const profileId = 'c000000000000000000000001';
const userId = 'c000000000000000000000002';
const stamp = new Date('2026-12-03T10:00:00Z');
const actor: SessionUser = {
  id: 'admin',
  email: 'admin@example.com',
  name: 'Admin',
  image: null,
  roles: ['SUPER_ADMIN'],
  adminCohortScope: ['cohort'],
  locale: 'EN',
};
const profile = { id: profileId, userId, cohortId: 'cohort', updatedAt: stamp, deletedAt: null };
const user = {
  id: userId,
  email: 'old@example.com',
  updatedAt: stamp,
  userRoles: [],
  mentorProfile: null,
  menteeProfile: profile,
};
const input: AdminProfileInput = {
  profileId,
  kind: 'mentee',
  updatedAt: stamp.toISOString(),
  userUpdatedAt: stamp.toISOString(),
  fullName: 'Participant',
  email: 'correct@example.com',
  phone: '',
  department: 'Operations',
  jobTitle: 'Engineer',
  location: 'Lagos',
  personality: '',
  interests: '',
  whyMentor: '',
  careerGoals: 'Lead a team',
  currentGrade: '',
  previousPositions: '',
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.$transaction.mockImplementation(async (work) => work(mocks.db));
  mocks.db.menteeProfile.findFirst.mockImplementation(async (args) =>
    args.select ? null : profile,
  );
  mocks.db.mentorProfile.findFirst.mockResolvedValue(null);
  mocks.db.user.findFirst.mockImplementation(async (args) => (args.select ? null : user));
});
describe('admin participant editing', () => {
  it('updates account and profile identity together, revokes stale links and audits within a serializable transaction', async () => {
    await expect(saveAdminProfile(actor, input)).resolves.toEqual({ id: profileId });
    expect(mocks.db.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { name: 'Participant', email: 'correct@example.com', emailVerified: null },
    });
    expect(mocks.db.menteeProfile.updateMany).toHaveBeenCalledWith({
      where: { userId },
      data: { fullName: 'Participant', email: 'correct@example.com' },
    });
    expect(mocks.db.menteeProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ department: 'Operations', careerGoals: 'Lead a team' }),
      }),
    );
    expect(mocks.db.passwordResetToken.updateMany).toHaveBeenCalled();
    expect(mocks.db.invite.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'REVOKED' } }),
    );
    expect(mocks.db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'profile.admin_updated',
          actorId: 'admin',
          cohortId: 'cohort',
        }),
      }),
    );
    expect(mocks.db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
      timeout: 15_000,
    });
    expect(JSON.stringify(mocks.db.user.update.mock.calls)).not.toContain('password');
  });
  it('does not invalidate links for a contact-only change', async () => {
    await saveAdminProfile(actor, { ...input, email: user.email });
    expect(mocks.db.passwordResetToken.updateMany).not.toHaveBeenCalled();
    expect(mocks.db.invite.updateMany).not.toHaveBeenCalled();
  });
  it('rejects participants and admins outside the cohort before any write', async () => {
    await expect(saveAdminProfile({ ...actor, roles: ['MENTOR'] }, input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      saveAdminProfile({ ...actor, adminCohortScope: ['other'] }, input),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.db.user.update).not.toHaveBeenCalled();
  });
  it('checks other participant profile scopes before changing a shared account', async () => {
    mocks.db.user.findFirst.mockResolvedValue({
      ...user,
      mentorProfile: { cohortId: 'other', deletedAt: null },
    });
    await expect(saveAdminProfile(actor, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.db.user.update).not.toHaveBeenCalled();
  });
  it('prevents another admin account being taken over through participant editing', async () => {
    mocks.db.user.findFirst.mockResolvedValue({
      ...user,
      userRoles: [{ role: { name: 'SUPER_ADMIN' } }],
    });
    await expect(saveAdminProfile(actor, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.db.user.update).not.toHaveBeenCalled();
  });
  it.each(['updatedAt', 'userUpdatedAt'] as const)(
    'rejects a stale %s rather than overwriting another edit',
    async (field) => {
      await expect(
        saveAdminProfile(actor, { ...input, [field]: '2026-12-02T10:00:00.000Z' }),
      ).rejects.toThrow('Reload');
      expect(mocks.db.user.update).not.toHaveBeenCalled();
    },
  );
  it('rejects a duplicate email reserved by a different profile', async () => {
    mocks.db.mentorProfile.findFirst.mockResolvedValue({ id: 'other' });
    await expect(saveAdminProfile(actor, input)).rejects.toThrow('another participant');
    expect(mocks.db.user.update).not.toHaveBeenCalled();
  });
  it('whitelists editable fields and cannot change roles or active status', async () => {
    await saveAdminProfile(actor, {
      ...input,
      roles: ['SUPER_ADMIN'],
      isActive: false,
    } as AdminProfileInput);
    const mutation = mocks.db.user.update.mock.calls[0]![0].data;
    expect(mutation).not.toHaveProperty('roles');
    expect(mutation).not.toHaveProperty('isActive');
  });
});
