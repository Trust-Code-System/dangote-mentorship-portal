'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { RoleName } from '@prisma/client';
import { requireRole, assertCohortAccess } from '@/lib/auth/rbac';
import { ok, fail, mapActionError } from '@/lib/actions/result';
import { INVITE_TTL_DAYS } from '@/lib/auth/invite';
import { PAIRED_SHEETS, readPairingWorkbook } from './workbook';
import { renderPairingEmail } from './email';
import {
  commitPairingWorkbook,
  digest,
  loadPairingBatch,
  PairingConflict,
  pairingPortalUrl,
  sendNextPairingEmails,
} from './service';

const uploadSchema = z.object({ cohortId: z.string().cuid(), sheet: z.enum(PAIRED_SHEETS) });
const batchSchema = z.string().regex(/^pairing-import-[a-f0-9]{64}$/);
const actionError = (error: unknown) =>
  error instanceof PairingConflict
    ? fail({ code: 'CONFLICT', message: error.message })
    : mapActionError(error);

async function readUpload(data: FormData) {
  const actor = await requireRole([RoleName.SUPER_ADMIN]);
  const selection = uploadSchema.parse({
    cohortId: data.get('cohortId'),
    sheet: data.get('sheet'),
  });
  assertCohortAccess(actor, selection.cohortId);
  const file = data.get('file');
  if (
    !(file instanceof File) ||
    !file.name.toLowerCase().endsWith('.xlsx') ||
    file.size < 4 ||
    file.size > 4 * 1024 * 1024
  ) {
    throw new PairingConflict('Choose an .xlsx workbook up to 4 MB.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new PairingConflict('The selected file is not an Excel workbook.');
  let workbook;
  try {
    workbook = readPairingWorkbook(bytes, selection.sheet, {
      excludeMissingEmails: data.get('excludeMissingEmails') === 'on',
    });
  } catch {
    throw new PairingConflict(
      'Unable to read the paired worksheet. Check its name and column headers.',
    );
  }
  return { actor, ...selection, workbook, fingerprint: digest(bytes) };
}

export async function previewPairingImport(data: FormData) {
  try {
    const input = await readUpload(data);
    const portalUrl = pairingPortalUrl();
    const samples = (['MENTOR', 'MENTEE'] as const).flatMap((role) => {
      const first = input.workbook.pairs[0];
      if (!first) return [];
      const person = role === 'MENTOR' ? first.mentor : first.mentee;
      const partners =
        role === 'MENTOR'
          ? input.workbook.pairs
              .filter((p) => p.mentor.email === person.email)
              .map((p) => ({ name: p.mentee.name, email: p.mentee.email }))
          : [{ name: first.mentor.name, email: first.mentor.email }];
      return [
        {
          role,
          ...renderPairingEmail({
            recipientName: person.name,
            role,
            partners,
            portalUrl,
            accessUrl: `${portalUrl}/invite/preview-only`,
            expiresInDays: INVITE_TTL_DAYS,
          }),
        },
      ];
    });
    return ok({
      ...input.workbook,
      cohortId: input.cohortId,
      fingerprint: input.fingerprint,
      samples,
    });
  } catch (error) {
    return actionError(error);
  }
}

export async function importReviewedPairs(data: FormData) {
  try {
    const input = await readUpload(data);
    if (input.fingerprint !== data.get('fingerprint'))
      throw new PairingConflict('The workbook changed. Preview it again before importing.');
    const result = await commitPairingWorkbook({ ...input, actorId: input.actor.id });
    revalidatePath('/admin/imports/pairings');
    revalidatePath('/admin/matching');
    return ok(result);
  } catch (error) {
    return actionError(error);
  }
}

export async function reviewPairingBatch(id: string) {
  try {
    const actor = await requireRole([RoleName.SUPER_ADMIN]);
    const batch = await loadPairingBatch(batchSchema.parse(id));
    assertCohortAccess(actor, batch.cohortId);
    return ok(batch);
  } catch (error) {
    return actionError(error);
  }
}

export async function previewPairingRecipient(id: string, userId: string) {
  try {
    const actor = await requireRole([RoleName.SUPER_ADMIN]);
    const batch = await loadPairingBatch(batchSchema.parse(id));
    assertCohortAccess(actor, batch.cohortId);
    const recipient = batch.recipients.find((r) => r.userId === userId);
    if (!recipient) throw new PairingConflict('Recipient not found in this import.');
    const portalUrl = pairingPortalUrl();
    return ok(
      renderPairingEmail({
        recipientName: recipient.name,
        role: recipient.role,
        partners: recipient.partners,
        portalUrl,
        accessUrl: `${portalUrl}/invite/preview-only`,
        expiresInDays: INVITE_TTL_DAYS,
      }),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function sendPairingBatch(id: string) {
  try {
    const actor = await requireRole([RoleName.SUPER_ADMIN]);
    const batchId = batchSchema.parse(id);
    const batch = await loadPairingBatch(batchId);
    assertCohortAccess(actor, batch.cohortId);
    const result = await sendNextPairingEmails(batchId, actor.id);
    revalidatePath('/admin/imports/pairings');
    revalidatePath('/admin/invites');
    return ok(result);
  } catch (error) {
    return actionError(error);
  }
}
