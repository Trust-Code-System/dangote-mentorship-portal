import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ cohorts: vi.fn(), user: vi.fn(), insights: vi.fn() }));
vi.mock('@/lib/db/prisma', () => ({ prisma: { cohort: { findMany: m.cohorts } } }));
vi.mock('@/lib/auth/rbac', () => ({
  requireRole: m.user,
  adminCohortFilter: () => ({ cohortId: { in: ['allowed', 'other-allowed'] } }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/features/admin/insights-data', () => ({ getAdminInsights: m.insights }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
import AdminInsightsPage from '@/app/(admin)/admin/insights/page';
beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ roles: ['SUPER_ADMIN'] });
  m.cohorts.mockResolvedValue([
    { id: 'allowed', name: 'Current stream' },
    { id: 'other-allowed', name: 'Other stream' },
  ]);
});
it('defaults to the newest accessible active cohort and authenticates the read', async () => {
  await AdminInsightsPage({});
  expect(m.user).toHaveBeenCalledWith(['SUPER_ADMIN']);
  expect(m.cohorts).toHaveBeenCalledWith({
    where: { id: { in: ['allowed', 'other-allowed'] }, status: 'ACTIVE', deletedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true },
  });
  expect(m.insights).toHaveBeenCalledWith('allowed');
});
it('reads only the explicitly selected accessible cohort', async () => {
  await AdminInsightsPage({ searchParams: Promise.resolve({ cohort: 'other-allowed' }) });
  expect(m.insights).toHaveBeenCalledOnce();
  expect(m.insights).toHaveBeenCalledWith('other-allowed');
});
it('rejects an inaccessible, unknown or inactive cohort without querying its metrics', async () => {
  await expect(
    AdminInsightsPage({ searchParams: Promise.resolve({ cohort: 'forbidden' }) }),
  ).rejects.toThrow('NOT_FOUND');
  expect(m.insights).not.toHaveBeenCalled();
});
it('shows the empty state without falling back to global data', async () => {
  m.cohorts.mockResolvedValue([]);
  await AdminInsightsPage({});
  expect(m.insights).not.toHaveBeenCalled();
});
it('does not query cohorts or metrics when authentication fails', async () => {
  m.user.mockRejectedValue(new Error('Forbidden'));
  await expect(AdminInsightsPage({})).rejects.toThrow('Forbidden');
  expect(m.cohorts).not.toHaveBeenCalled();
  expect(m.insights).not.toHaveBeenCalled();
});
