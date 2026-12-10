import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({
  mentorProfile: { count: vi.fn() },
  menteeProfile: { count: vi.fn() },
  goal: { count: vi.fn() },
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: db }));
import { getAdminInsights } from '@/features/admin/insights-data';

beforeEach(() => {
  vi.resetAllMocks();
  for (const model of Object.values(db)) model.count.mockResolvedValue(0);
});

it('partitions current participants using assignments rather than saved profile statuses', async () => {
  db.mentorProfile.count
    .mockResolvedValueOnce(4)
    .mockResolvedValueOnce(0)
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(4)
    .mockResolvedValueOnce(2);
  db.menteeProfile.count
    .mockResolvedValueOnce(5)
    .mockResolvedValueOnce(0)
    .mockResolvedValueOnce(2)
    .mockResolvedValueOnce(5)
    .mockResolvedValueOnce(3);
  const result = await getAdminInsights('stream');
  expect(result).toMatchObject({
    total: 9,
    languages: [
      { language: 'EN', count: 9 },
      { language: 'FR', count: 0 },
    ],
    matching: [
      { group: 'mentors', a: 3, b: 1 },
      { group: 'mentees', a: 3, b: 2 },
    ],
    training: [
      { group: 'mentors', a: 2, b: 2 },
      { group: 'mentees', a: 3, b: 2 },
    ],
  });
});

it('uses the selected cohort and active accounts for every profile metric', async () => {
  await getAdminInsights('selected');
  for (const model of [db.mentorProfile, db.menteeProfile]) {
    for (const [query] of model.count.mock.calls) {
      expect(query.where).toMatchObject({
        cohortId: 'selected',
        deletedAt: null,
        user: { isActive: true, deletedAt: null },
      });
      expect(query.where).not.toHaveProperty('matchingStatus');
    }
  }
  for (const [query] of db.goal.count.mock.calls)
    expect(query.where).toMatchObject({ cohortId: 'selected', deletedAt: null });
});

it('treats approved, accepted and overridden assignments as matched, excluding deleted matches and inactive counterparts', async () => {
  await getAdminInsights('stream');
  const match = {
    cohortId: 'stream',
    deletedAt: null,
    status: { in: ['ADMIN_APPROVED', 'ACCEPTED', 'OVERRIDDEN'] },
  };
  expect(db.mentorProfile.count).toHaveBeenCalledWith({
    where: {
      cohortId: 'stream',
      deletedAt: null,
      user: {
        isActive: true,
        deletedAt: null,
        mentorMatches: { none: { ...match, mentee: { isActive: true, deletedAt: null } } },
      },
    },
  });
  expect(db.menteeProfile.count).toHaveBeenCalledWith({
    where: {
      cohortId: 'stream',
      deletedAt: null,
      user: {
        isActive: true,
        deletedAt: null,
        menteeMatches: { none: { ...match, mentor: { isActive: true, deletedAt: null } } },
      },
    },
  });
});

it('returns zero counts for an empty cohort', async () => {
  const result = await getAdminInsights('empty');
  expect(result.total).toBe(0);
  expect(result.matching).toEqual([
    { group: 'mentors', a: 0, b: 0 },
    { group: 'mentees', a: 0, b: 0 },
  ]);
});
