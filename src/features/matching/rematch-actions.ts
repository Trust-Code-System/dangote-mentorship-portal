'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { fail, mapActionError, ok } from '@/lib/actions/result';
import { notifyMany } from '@/lib/notifications/notify';
import { revalidateMentorshipProgress } from '@/features/journey/revalidate';
import { ParticipantConflictError } from '@/features/profiles/admin-management';
import { rematchSchema, replaceParticipantMatch } from './rematch';

export async function rematchParticipant(form: FormData) {
  try {
    const actor = await requireRole(ADMIN_ROLES);
    const data = rematchSchema.parse(Object.fromEntries(form));
    const match = await replaceParticipantMatch(actor, data);
    await notifyMany([match.mentorId, match.menteeId], {
      type: 'match_ready',
      link: '/dashboard',
      cohortId: match.cohortId,
    });
    for (const path of ['/admin', '/admin/matching', '/admin/mentors', '/admin/mentees'])
      revalidatePath(path);
    revalidatePath('/admin/mentors/[id]', 'page');
    revalidatePath('/admin/mentees/[id]', 'page');
    revalidateMentorshipProgress();
    return ok({ id: match.id });
  } catch (error) {
    if (error instanceof ParticipantConflictError)
      return fail({ code: 'CONFLICT', message: error.message });
    return mapActionError(error);
  }
}
