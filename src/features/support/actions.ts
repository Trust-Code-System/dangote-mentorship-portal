'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { SupportRequestReason, SupportRequestStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireUser, hasAnyRole, assertCohortAccess } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { writeAuditLog } from '@/lib/audit/audit';
import { notify, notifyMany } from '@/lib/notifications/notify';
import { mapActionError, ok, fail, type ActionResult } from '@/lib/actions/result';
import { getRequesterCohortId, getAdminUserIds } from './data';

// Private support requests (experience-layer.md §1.13). Any participant can raise
// one from their dashboard; it routes to the admin queue. Requester identity is
// always recorded for the programme team — "anonymous" means hidden from other
// participants, not from admins. Fully audited.

function emptyToNull(value: string | undefined | null): string | null {
  return value && value.trim() ? value.trim() : null;
}

// ── Submit (any authenticated participant) ──────────────────────────────────

const submitSchema = z.object({
  reason: z.nativeEnum(SupportRequestReason),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
});

export async function submitSupportRequest(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const data = submitSchema.parse({
      reason: formData.get('reason'),
      message: formData.get('message') ?? '',
    });

    const cohortId = await getRequesterCohortId(user.id);
    if (!cohortId) {
      return fail({ code: 'FORBIDDEN', message: 'You are not part of an active cohort yet.' });
    }

    const request = await prisma.supportRequest.create({
      data: {
        cohortId,
        requesterId: user.id,
        reason: data.reason,
        message: emptyToNull(data.message),
        status: SupportRequestStatus.OPEN,
      },
    });
    // Audit carries the reason/status only — never the free-text message body.
    await writeAuditLog({
      actorId: user.id,
      cohortId,
      action: 'support_request.created',
      entityType: 'SupportRequest',
      entityId: request.id,
      metadata: { reason: data.reason },
    });

    // Alert the programme team that a request is waiting (§1.10).
    const adminIds = await getAdminUserIds();
    await notifyMany(adminIds, {
      type: 'support_received',
      params: { reason: data.reason },
      link: '/admin/support',
      cohortId,
    });

    revalidatePath('/support');
    revalidatePath('/admin/support');
    return ok({ id: request.id });
  } catch (error) {
    return mapActionError(error);
  }
}

// ── Respond (admins only) ───────────────────────────────────────────────────

const respondSchema = z.object({
  requestId: z.string().cuid(),
  status: z.nativeEnum(SupportRequestStatus),
  adminResponse: z.string().trim().max(4000).optional().or(z.literal('')),
  clientId: z.string().uuid(),
  expectedStatus: z.nativeEnum(SupportRequestStatus),
});

export async function respondToSupportRequest(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    if (!hasAnyRole(user, ADMIN_ROLES)) {
      return fail({
        code: 'FORBIDDEN',
        message: 'Only the programme team can handle support requests.',
      });
    }
    const data = respondSchema.parse({
      requestId: formData.get('requestId'),
      status: formData.get('status'),
      adminResponse: formData.get('adminResponse') ?? '',
      clientId: formData.get('clientId'),
      expectedStatus: formData.get('expectedStatus'),
    });

    const result = await updateConversation(
      user,
      data.requestId,
      emptyToNull(data.adminResponse),
      data.clientId,
      data.status,
      data.expectedStatus,
    );
    if (!result.ok) return result;
    const { request, changed } = result.data;
    if (!changed) return ok({ id: request.id });

    // Let the requester know the team responded (§1.10).
    await notify({
      userId: request.requesterId,
      type: 'support_responded',
      link: '/support',
      cohortId: request.cohortId,
    });

    revalidatePath('/admin/support');
    revalidatePath('/support');
    return ok({ id: request.id });
  } catch (error) {
    return mapActionError(error);
  }
}

async function updateConversation(
  user: Awaited<ReturnType<typeof requireUser>>,
  requestId: string,
  body: string | null,
  clientId: string,
  status?: SupportRequestStatus,
  expectedStatus?: SupportRequestStatus,
) {
  const admin = hasAnyRole(user, ADMIN_ROLES);
  return prisma.$transaction(async (tx) => {
    const request = await tx.supportRequest.findUnique({ where: { id: requestId } });
    if (!request || request.deletedAt || (!admin && request.requesterId !== user.id)) {
      return fail({ code: 'NOT_FOUND', message: 'Support request not found.' });
    }
    if (admin) assertCohortAccess(user, request.cohortId);
    const prior = await tx.supportMessage.findUnique({
      where: { requestId_clientId: { requestId, clientId } },
    });
    if (prior) {
      if (prior.authorId !== user.id || prior.body !== body)
        return fail({
          code: 'CONFLICT',
          message: 'This reply changed. Please reload and try again.',
        });
      return ok({ request, changed: false });
    }
    if (admin && expectedStatus && request.status !== expectedStatus) {
      return fail({
        code: 'CONFLICT',
        message: 'This ticket changed. Reload the page and try again.',
      });
    }
    if (body && request.status === SupportRequestStatus.RESOLVED) {
      return fail({
        code: 'CONFLICT',
        message: 'This ticket is closed. The programme team must reopen it before further replies.',
      });
    }
    const next = admin && status ? status : request.status;
    if (!body && next === request.status) return ok({ request, changed: false });
    // The conditional parent update serializes replies with closure/reopening.
    // If another action changed the status, append nothing and preserve the draft.
    const updated = await tx.supportRequest.updateMany({
      where: { id: request.id, deletedAt: null, status: request.status },
      data: {
        status: next,
        updatedAt: new Date(),
        ...(admin
          ? {
              handledById: user.id,
              resolvedAt:
                next === SupportRequestStatus.RESOLVED ? (request.resolvedAt ?? new Date()) : null,
            }
          : {}),
      },
    });
    if (updated.count !== 1)
      return fail({
        code: 'CONFLICT',
        message: 'This ticket changed. Reload the page and try again.',
      });
    // A concurrent retry may have waited on the parent row above.
    const duplicate = await tx.supportMessage.findUnique({
      where: { requestId_clientId: { requestId, clientId } },
    });
    if (duplicate) {
      if (duplicate.authorId !== user.id || duplicate.body !== body)
        throw new Error('Concurrent support reply token conflict');
      return ok({ request, changed: false });
    }
    // Preserve a legacy response written after the migration (for example by
    // an older instance during a rolling deploy), before changing its timestamp.
    if (request.adminResponse?.trim())
      await tx.supportMessage.upsert({
        where: { requestId_clientId: { requestId, clientId: 'legacy' } },
        update: {},
        create: {
          requestId,
          clientId: 'legacy',
          authorId: request.handledById,
          isAdmin: true,
          legacy: true,
          body: request.adminResponse,
          createdAt: request.updatedAt,
        },
      });
    if (body)
      await tx.supportMessage.create({
        data: {
          requestId,
          authorId: user.id,
          isAdmin: admin,
          body,
          clientId,
          createdAt: new Date(),
        },
      });
    await writeAuditLog(
      {
        actorId: user.id,
        cohortId: request.cohortId,
        action: body ? 'support_request.replied' : 'support_request.updated',
        entityType: 'SupportRequest',
        entityId: request.id,
        metadata: { status: next, role: admin ? 'team' : 'requester' },
      },
      tx,
    );
    return ok({ request, changed: true });
  });
}

const replySchema = z.object({
  requestId: z.string().cuid(),
  message: z.string().trim().min(1).max(4000),
  clientId: z.string().uuid(),
});

export async function replyToSupportRequest(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const data = replySchema.parse(Object.fromEntries(formData));
    const result = await updateConversation(user, data.requestId, data.message, data.clientId);
    if (!result.ok) return result;
    if (result.data.changed) {
      const { request } = result.data;
      if (hasAnyRole(user, ADMIN_ROLES)) {
        await notify({
          userId: request.requesterId,
          type: 'support_responded',
          link: '/support',
          cohortId: request.cohortId,
        });
      } else {
        await notifyMany(await getAdminUserIds(), {
          type: 'support_received',
          params: { reason: request.reason },
          link: '/admin/support',
          cohortId: request.cohortId,
        });
      }
      revalidatePath('/support');
      revalidatePath('/admin/support');
    }
    return ok({ id: data.requestId });
  } catch (error) {
    return mapActionError(error);
  }
}

export async function replyToSupportRequestForm(
  _prev: SupportActionState,
  formData: FormData,
): Promise<SupportActionState> {
  return replyToSupportRequest(formData);
}

// ── useActionState wrappers ─────────────────────────────────────────────────

export type SupportActionState = ActionResult<{ id: string }> | null;

export async function submitSupportRequestForm(
  _prev: SupportActionState,
  formData: FormData,
): Promise<SupportActionState> {
  return submitSupportRequest(formData);
}
export async function respondToSupportRequestForm(
  _prev: SupportActionState,
  formData: FormData,
): Promise<SupportActionState> {
  return respondToSupportRequest(formData);
}
