import Link from 'next/link';
import { CohortStatus, RoleName } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireRole } from '@/lib/auth/rbac';
import { PairingRolloutForm } from './rollout-form';

export default async function PairingImportsPage() {
  await requireRole([RoleName.SUPER_ADMIN]);
  const [cohorts, batches] = await Promise.all([
    prisma.cohort.findMany({
      where: { deletedAt: null, status: { in: [CohortStatus.ACTIVE, CohortStatus.DRAFT] } },
      select: { id: true, name: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.auditLog.findMany({
      where: { action: 'pairing.imported', deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true, createdAt: true, cohort: { select: { name: true } }, metadata: true },
    }),
  ]);
  return (
    <section className="space-y-6">
      <Link href="/admin/imports" className="text-primary text-sm underline">
        Back to imports
      </Link>
      <div className="space-y-2">
        <h1 className="font-display text-h1 text-ink font-semibold tracking-tight">
          Import reviewed pairings
        </h1>
        <p className="text-muted-foreground max-w-3xl">
          Preview the assigned pairs, import them into a cohort, then review the invitation emails.
          Import MT and GT separately so you can choose the correct cohort for each.
        </p>
      </div>
      <PairingRolloutForm
        cohorts={cohorts}
        batches={batches.map((b) => ({
          id: b.id,
          label: `${b.cohort?.name ?? 'Cohort'} · ${String((b.metadata as { sheet?: string } | null)?.sheet ?? '')} · ${b.createdAt.toISOString().slice(0, 10)}`,
        }))}
      />
    </section>
  );
}
