'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { mapActionError, ok, fail } from '@/lib/actions/result';
import { revalidateMentorshipProgress } from '@/features/journey/revalidate';
import { adminProfileSchema } from './admin-schema';
import { ParticipantConflictError, saveAdminProfile } from './admin-management';

export async function updateParticipantProfile(form: FormData) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const data = adminProfileSchema.parse(Object.fromEntries(form));
    const result = await saveAdminProfile(actor, data);
    for (const path of [
      '/admin',
      '/admin/mentors',
      '/admin/mentees',
      '/admin/matching',
      '/profile',
    ])
      revalidatePath(path);
    revalidatePath(`/admin/${data.kind}s/${data.profileId}`);
    revalidateMentorshipProgress();
    return ok(result);
  } catch (error) {
    if (error instanceof ParticipantConflictError)
      return fail({ code: 'CONFLICT', message: error.message });
    return mapActionError(error);
  }
}
