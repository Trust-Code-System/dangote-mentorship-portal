// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  tx: {
    $queryRaw: vi.fn(),
    cohort: { findFirst: vi.fn() },
    auditLog: { findUnique: vi.fn(), create: vi.fn() },
    user: { findMany: vi.fn(), createManyAndReturn: vi.fn() },
    role: { findMany: vi.fn() },
    userRole: { findMany: vi.fn(), createMany: vi.fn() },
    mentorProfile: { findMany: vi.fn(), createMany: vi.fn() },
    menteeProfile: { findMany: vi.fn(), createMany: vi.fn() },
    match: {
      findMany: vi.fn(),
      createManyAndReturn: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  transaction: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/prisma', () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock('@/lib/mail', () => ({ getMailTransport: vi.fn() }));
import { commitPairingWorkbook } from '@/features/pairing-rollout/service';
import type { PairingWorkbook } from '@/features/pairing-rollout/workbook';

const person = (name: string) => ({
  sourceId: name,
  name,
  email: `${name}@example.com`,
  department: '',
  location: '',
  jobTitle: '',
});
const workbook: PairingWorkbook = {
  sheet: 'New Pairs_MT',
  pairs: [
    {
      sourceRow: 5,
      pairId: 'MT-1',
      mentor: person('mentor'),
      mentee: person('mentee'),
      score: null,
    },
  ],
  mentors: 1,
  mentees: 1,
  issues: [],
  excludedPairs: [],
  ignoredSheets: ['GT_Unpaired_Mentors'],
};
const input = { workbook, fingerprint: 'hash', cohortId: 'cohort', actorId: 'admin' };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation(async (work: (tx: typeof mocks.tx) => Promise<unknown>) =>
    work(mocks.tx),
  );
  mocks.tx.cohort.findFirst.mockResolvedValue({ id: 'cohort' });
  mocks.tx.auditLog.findUnique.mockResolvedValue(null);
  mocks.tx.user.findMany.mockResolvedValue([]);
  mocks.tx.user.createManyAndReturn.mockResolvedValue([
    { id: 'mentor-id', email: 'mentor@example.com' },
    { id: 'mentee-id', email: 'mentee@example.com' },
  ]);
  mocks.tx.mentorProfile.findMany.mockResolvedValue([]);
  mocks.tx.menteeProfile.findMany.mockResolvedValue([]);
  mocks.tx.userRole.findMany.mockResolvedValue([]);
  mocks.tx.role.findMany.mockResolvedValue([
    { id: 'mentor-role', name: 'MENTOR' },
    { id: 'mentee-role', name: 'MENTEE' },
  ]);
  mocks.tx.match.findMany.mockResolvedValue([]);
  mocks.tx.match.createManyAndReturn.mockResolvedValue([{ id: 'match-id' }]);
});
describe('atomic reviewed pair import', () => {
  it('creates missing accounts/profiles/grants and approved pairs using generated IDs, with a manifest in the same transaction', async () => {
    await commitPairingWorkbook(input);
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: 'Serializable' }),
    );
    expect(mocks.tx.user.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        { email: 'mentor@example.com', name: 'mentor' },
        { email: 'mentee@example.com', name: 'mentee' },
      ],
    });
    expect(mocks.tx.match.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            mentorId: 'mentor-id',
            menteeId: 'mentee-id',
            status: 'ADMIN_APPROVED',
            approvedById: 'admin',
            flags: expect.objectContaining({ scoreProvided: false }),
          }),
        ],
      }),
    );
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'pairing.imported',
          metadata: expect.objectContaining({ matchIds: ['match-id'] }),
        }),
      }),
    );
  });
  it('preserves accepted matches and existing profile responses', async () => {
    mocks.tx.user.findMany.mockResolvedValue([
      { id: 'mentor-id', email: 'mentor@example.com', isActive: true },
      { id: 'mentee-id', email: 'mentee@example.com', isActive: true },
    ]);
    mocks.tx.user.createManyAndReturn.mockResolvedValue([]);
    mocks.tx.mentorProfile.findMany.mockResolvedValue([
      { userId: 'mentor-id', cohortId: 'cohort' },
    ]);
    mocks.tx.menteeProfile.findMany.mockResolvedValue([
      { userId: 'mentee-id', cohortId: 'cohort' },
    ]);
    mocks.tx.match.findMany.mockResolvedValue([
      { id: 'accepted-match', mentorId: 'mentor-id', menteeId: 'mentee-id', status: 'ACCEPTED' },
    ]);
    mocks.tx.match.createManyAndReturn.mockResolvedValue([]);
    await commitPairingWorkbook(input);
    expect(mocks.tx.mentorProfile.createMany).toHaveBeenCalledWith({ data: [] });
    expect(mocks.tx.menteeProfile.createMany).toHaveBeenCalledWith({ data: [] });
    expect(mocks.tx.match.update).not.toHaveBeenCalled();
    expect(mocks.tx.auditLog.create.mock.calls[0]![0].data.metadata.matchIds).toEqual([
      'accepted-match',
    ]);
  });
  it('rejects a conflicting approved partner rather than overwriting it', async () => {
    mocks.tx.match.findMany.mockResolvedValue([
      { id: 'old', mentorId: 'other-mentor', menteeId: 'mentee-id', status: 'ADMIN_APPROVED' },
    ]);
    await expect(commitPairingWorkbook(input)).rejects.toThrow('different approved partner');
    expect(mocks.tx.match.update).not.toHaveBeenCalled();
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('rejects cross-cohort profiles and ambiguous existing account casing before creating users', async () => {
    mocks.tx.mentorProfile.findMany.mockResolvedValueOnce([
      { email: 'mentor@example.com', cohortId: 'another' },
    ]);
    await expect(commitPairingWorkbook(input)).rejects.toThrow('another cohort');
    mocks.tx.user.findMany.mockResolvedValueOnce([
      { id: 'mentor-id', email: 'Mentor@EXAMPLE.com', isActive: true },
    ]);
    await expect(commitPairingWorkbook(input)).rejects.toThrow('lowercase');
    expect(mocks.tx.user.createManyAndReturn).not.toHaveBeenCalled();
  });
});
