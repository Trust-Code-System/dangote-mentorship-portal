import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { loadRematchContext } from '@/features/matching/rematch';
import { RematchForm } from '@/features/matching/rematch-form';
export default async function RematchPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole(ADMIN_ROLES);
  const context = await loadRematchContext(actor, (await params).id);
  if (!context) notFound();
  const t = await getTranslations('adminManagement');
  const current = context.matches[0];
  return (
    <section className="space-y-6">
      <h1 className="font-display text-h1 font-semibold">
        {t('rematchTitle', { name: context.mentee.fullName })}
      </h1>
      <RematchForm
        profileId={context.mentee.id}
        current={current ? { id: current.id, name: current.mentor.name } : null}
        mentors={context.mentors}
        blocked={context.matches.length > 1}
      />
    </section>
  );
}
