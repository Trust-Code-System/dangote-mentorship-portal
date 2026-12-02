import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/pairings', () => ({ getMenteePairing: vi.fn(), getMentorPairings: vi.fn() }));
const db = vi.hoisted(() => ({
  user: { count: vi.fn() },
  match: { count: vi.fn() },
  menteeProfile: { count: vi.fn() },
  mentorProfile: { count: vi.fn() },
  goal: { count: vi.fn() },
  meeting: { count: vi.fn() },
  supportRequest: { count: vi.fn() },
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
import { getAdminDashboard } from '@/features/dashboard/data';
beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(db)) model.count.mockResolvedValue(0);
});
it('counts unique people rather than doubling the number of pairs', async () => {
  db.user.count.mockResolvedValue(3); // one mentor and two mentees
  db.match.count.mockResolvedValue(2);
  db.menteeProfile.count.mockResolvedValueOnce(2).mockResolvedValueOnce(0).mockResolvedValueOnce(0);
  const result = await getAdminDashboard('stream');
  expect(result).toMatchObject({ participants: 3, activePairs: 2, matchRate: 100 });
  expect(db.user.count).toHaveBeenCalledWith({
    where: {
      isActive: true,
      deletedAt: null,
      OR: [
        { mentorProfile: { cohortId: 'stream', deletedAt: null } },
        { menteeProfile: { cohortId: 'stream', deletedAt: null } },
      ],
    },
  });
});
it('confines every activity query to the selected cohort and ignores archived people', async () => {
  await getAdminDashboard('authorised-stream');
  for (const [name, model] of Object.entries(db)) {
    if (name === 'user') continue;
    for (const [query] of model.count.mock.calls)
      expect(query.where).toMatchObject({ cohortId: 'authorised-stream', deletedAt: null });
  }
  expect(db.menteeProfile.count.mock.calls[1]![0].where.user).toMatchObject({
    isActive: true,
    deletedAt: null,
    menteeMatches: {
      none: {
        cohortId: 'authorised-stream',
        status: { in: ['ADMIN_APPROVED', 'ACCEPTED', 'OVERRIDDEN'] },
      },
    },
  });
});
it('reports zero coverage when the cohort has no mentees', async () => {
  expect(await getAdminDashboard('empty')).toMatchObject({ participants: 0, matchRate: 0 });
});
