import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { CohortStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { adminCohortFilter, requireRole } from '@/lib/auth/rbac';
import { notFound } from 'next/navigation';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDefinitionEditor } from '../form-definition-editor';

export default async function NewFormPage({
  searchParams,
}: {
  searchParams?: Promise<{ cohort?: string }>;
}) {
  const user = await requireRole(ADMIN_ROLES);
  const t = await getTranslations('forms');

  const cohorts = await prisma.cohort.findMany({
    where: {
      id: adminCohortFilter(user).cohortId,
      deletedAt: null,
      status: { in: [CohortStatus.ACTIVE, CohortStatus.DRAFT] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, languages: true },
  });
  const requested = (await searchParams)?.cohort;
  if (requested && !cohorts.some((c) => c.id === requested)) notFound();

  if (cohorts.length === 0) {
    return (
      <section className="space-y-6">
        <h1 className="font-display text-h1 text-ink font-semibold tracking-tight">
          {t('newForm')}
        </h1>
        <EmptyState title={t('noActiveCohort')} description={t('noActiveCohortHelp')} />
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link href="/admin/forms" className="text-small text-ink-2 hover:text-ink">
          ← {t('title')}
        </Link>
        <h1 className="font-display text-h1 text-ink font-semibold tracking-tight">
          {t('newForm')}
        </h1>
        <p className="text-small text-ink-2">{t('builderHelp')}</p>
      </div>
      <FormDefinitionEditor cohorts={cohorts} defaultCohortId={requested} />
    </section>
  );
}
