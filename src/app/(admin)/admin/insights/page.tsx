import dynamic from 'next/dynamic';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CohortStatus } from '@prisma/client';
import { getTranslations } from 'next-intl/server';
import { getAdminInsights } from '@/features/admin/insights-data';
import type { ChartLabels } from '@/features/admin/insights-charts';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { prisma } from '@/lib/db/prisma';
import { adminCohortFilter, requireRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';

// Recharts is client-only and relatively heavy — keep it out of the initial
// admin shell graph so other admin navigations don't pay for the chart bundle.
const InsightsCharts = dynamic(
  () => import('@/features/admin/insights-charts').then((m) => m.InsightsCharts),
  {
    loading: () => (
      <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    ),
  },
);

// Admin Insights page (§12, §13) — programme analytics charts. Admin-gated by the
// (admin) area layout. Data is aggregated server-side; the charts render client-
// side (Recharts). Labels are translated here and passed down so the chart stays
// presentation-only.
export default async function AdminInsightsPage({
  searchParams,
}: {
  searchParams?: Promise<{ cohort?: string }>;
}) {
  const user = await requireRole(ADMIN_ROLES);
  const cohorts = await prisma.cohort.findMany({
    where: {
      id: adminCohortFilter(user).cohortId,
      status: CohortStatus.ACTIVE,
      deletedAt: null,
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true },
  });
  const requested = (await searchParams)?.cohort;
  const cohort = requested ? cohorts.find((item) => item.id === requested) : cohorts[0];
  if (requested && !cohort) notFound();
  if (!cohort) {
    const f = await getTranslations('forms');
    return <EmptyState title={f('noActiveCohort')} description={f('noActiveCohortHelp')} />;
  }
  const t = await getTranslations('insights');
  const data = await getAdminInsights(cohort.id);

  const labels: ChartLabels = {
    languageTitle: t('languageTitle'),
    languageSubtitle: t('languageSubtitle'),
    matchingTitle: t('matchingTitle'),
    matchingSubtitle: t('matchingSubtitle'),
    trainingTitle: t('trainingTitle'),
    trainingSubtitle: t('trainingSubtitle'),
    goalsTitle: t('goalsTitle'),
    goalsSubtitle: t('goalsSubtitle'),
    mentors: t('mentors'),
    mentees: t('mentees'),
    matched: t('matched'),
    unmatched: t('unmatched'),
    matchingRole: t('matchingRole'),
    completed: t('completed'),
    pending: t('pending'),
    submitted: t('submitted'),
    approved: t('approved'),
    goalCompleted: t('goalCompleted'),
    empty: t('empty'),
  };

  return (
    <div className="space-y-8">
      <nav aria-label={t('cohortLabel')} className="flex flex-wrap gap-2">
        {cohorts.map((item) => (
          <Link
            key={item.id}
            href={`/admin/insights?cohort=${item.id}`}
            aria-current={item.id === cohort.id ? 'page' : undefined}
            className={`rounded-md border px-3 py-2 text-sm ${item.id === cohort.id ? 'bg-green text-white' : 'bg-surface'}`}
          >
            {item.name}
          </Link>
        ))}
      </nav>
      <header className="space-y-1">
        <h1 className="font-display text-h1 text-ink font-semibold tracking-tight">{t('title')}</h1>
        <p className="text-body text-ink-2">{t('subtitle')}</p>
      </header>

      <InsightsCharts data={data} labels={labels} />
    </div>
  );
}
