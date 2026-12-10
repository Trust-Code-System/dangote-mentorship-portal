import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ find: vi.fn(), filter: vi.fn(), policy: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: { cohort: { findFirst: m.find } } }));
vi.mock('@/lib/auth/rbac', () => ({ adminCohortFilter: m.filter }));
vi.mock('@/features/assessments/policy', () => ({ quarterlyAssessmentsEnabled: m.policy }));
import { adminQuarterlyAssessmentsEnabled } from '@/features/assessments/admin-navigation';
import type { SessionUser } from '@/lib/auth/rbac';
const user = {} as SessionUser;
beforeEach(() => {
  vi.resetAllMocks();
  m.filter.mockReturnValue({ cohortId: { in: ['allowed'] } });
  m.find.mockResolvedValue({ id: 'allowed' });
  m.policy.mockResolvedValue(false);
});
it('maps the administrator cohort scope to Cohort.id rather than an invalid cohortId field', async () => {
  expect(await adminQuarterlyAssessmentsEnabled(user)).toBe(false);
  expect(m.find).toHaveBeenCalledWith({
    where: { deletedAt: null, status: 'ACTIVE', id: { in: ['allowed'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  expect(m.policy).toHaveBeenCalledWith('allowed');
});
it('does not widen an empty administrator scope to global data', async () => {
  m.filter.mockReturnValue({ cohortId: { in: [] } });
  m.find.mockResolvedValue(null);
  expect(await adminQuarterlyAssessmentsEnabled(user)).toBe(true);
  expect(m.find.mock.calls[0]![0].where.id).toEqual({ in: [] });
  expect(m.policy).not.toHaveBeenCalled();
});
