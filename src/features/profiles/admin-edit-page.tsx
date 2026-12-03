import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { loadEditableProfile } from './admin-management';
import { AdminProfileForm } from './admin-profile-form';

export async function AdminEditProfilePage({
  kind,
  id,
}: {
  kind: 'mentor' | 'mentee';
  id: string;
}) {
  const actor = await requireRole(ADMIN_ROLES);
  const profile = await loadEditableProfile(actor, kind, id);
  if (!profile) notFound();
  const t = await getTranslations('adminManagement');
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile)) {
    if (typeof value === 'string' || typeof value === 'number') values[key] = String(value);
  }
  values.updatedAt = profile.updatedAt.toISOString();
  values.userUpdatedAt = profile.user.updatedAt.toISOString();
  return (
    <section className="space-y-6">
      <h1 className="text-h1 font-display font-semibold">
        {t('editTitle', { name: profile.fullName })}
      </h1>
      <AdminProfileForm kind={kind} profileId={id} values={values} />
    </section>
  );
}
