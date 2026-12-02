import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  cohorts: vi.fn(),
  user: vi.fn(),
  dashboard: vi.fn(),
  risk: vi.fn(),
  timeline: vi.fn(),
}));
vi.mock('@/lib/db/prisma', () => ({ prisma: { cohort: { findMany: m.cohorts } } }));
vi.mock('@/lib/auth/rbac', () => ({
  requireRole: m.user,
  adminCohortFilter: () => ({ cohortId: { in: ['allowed'] } }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/features/dashboard/data', () => ({ getAdminDashboard: m.dashboard }));
vi.mock('@/features/risk/data', () => ({ getCohortRisk: m.risk }));
vi.mock('@/features/matching/timeline', () => ({ getPairsTimeline: m.timeline }));
vi.mock('@/features/risk/risk-panel', () => ({ RiskPanel: () => null }));
vi.mock('@/components/dashboard/admin-summary', () => ({ AdminSummary: () => null }));
vi.mock('@/components/dashboard/engagement-heatmap', () => ({ EngagementHeatmap: () => null }));
vi.mock('@/components/next-action-button', () => ({ NextActionButton: () => null }));
import AdminHomePage from '@/app/(admin)/admin/page';
beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ adminCohortScope: ['allowed'] });
  m.cohorts.mockResolvedValue([{ id: 'allowed', name: 'Allowed stream' }]);
  m.dashboard.mockResolvedValue({
    activePairs: 0,
    unmatchedMentees: 0,
    unmatchedMentors: 0,
    matchRate: 0,
  });
});
it('limits the stream selector and uses that stream for every panel', async () => {
  await AdminHomePage({});
  expect(m.cohorts).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: { in: ['allowed'] }, status: 'ACTIVE', deletedAt: null },
    }),
  );
  for (const read of [m.dashboard, m.risk, m.timeline])
    expect(read).toHaveBeenCalledWith('allowed');
});
it('rejects a requested stream outside the authorised list without reading its data', async () => {
  await expect(
    AdminHomePage({ searchParams: Promise.resolve({ cohort: 'other' }) }),
  ).rejects.toThrow('NOT_FOUND');
  for (const read of [m.dashboard, m.risk, m.timeline]) expect(read).not.toHaveBeenCalled();
});
it('does not fall back to global figures when no active stream is accessible', async () => {
  m.cohorts.mockResolvedValue([]);
  await AdminHomePage({});
  for (const read of [m.dashboard, m.risk, m.timeline]) expect(read).not.toHaveBeenCalled();
});
