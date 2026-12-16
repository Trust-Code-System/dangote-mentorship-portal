'use client';
import { useActionState, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { SupportRequestStatus } from '@prisma/client';
import {
  respondToSupportRequestForm,
  replyToSupportRequestForm,
  type SupportActionState,
} from './actions';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function SupportReplyForm({
  requestId,
  status,
  admin = false,
}: {
  requestId: string;
  status: SupportRequestStatus;
  admin?: boolean;
}) {
  const t = useTranslations('support');
  const tc = useTranslations('common');
  const router = useRouter();
  const [text, setText] = useState('');
  const clientId = useRef('');
  const closed = status === 'RESOLVED';
  const [state, action, pending] = useActionState<SupportActionState, FormData>(
    async (previous, form) => {
      clientId.current ||= crypto.randomUUID();
      form.set('clientId', clientId.current);
      try {
        const result = await (admin ? respondToSupportRequestForm : replyToSupportRequestForm)(
          previous,
          form,
        );
        if (result?.ok) {
          setText('');
          clientId.current = '';
          router.refresh();
        }
        return result;
      } catch {
        return { ok: false, error: { code: 'UNKNOWN', message: tc('errorBody') } };
      }
    },
    null,
  );
  if (closed && !admin) return <p className="text-ink-3 text-sm">{t('ticketClosed')}</p>;
  return (
    <form action={action} className="space-y-3 border-t pt-3">
      <input type="hidden" name="requestId" value={requestId} />
      {admin ? <input type="hidden" name="expectedStatus" value={status} /> : null}
      {closed ? (
        <p className="text-ink-3 text-sm">{t('reopenHint')}</p>
      ) : (
        <div className="space-y-1">
          <Label htmlFor={`reply-${requestId}`}>{t('replyLabel')}</Label>
          <Textarea
            id={`reply-${requestId}`}
            name={admin ? 'adminResponse' : 'message'}
            value={text}
            onChange={(event) => setText(event.target.value)}
            required={!admin}
            maxLength={4000}
            disabled={pending}
            placeholder={t('replyHint')}
          />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {admin ? (
          <div className="space-y-1">
            <Label htmlFor={`status-${requestId}`}>{tc('status')}</Label>
            <Select key={status} name="status" defaultValue={status} disabled={pending}>
              <SelectTrigger id={`status-${requestId}`} className="w-auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['OPEN', 'IN_PROGRESS', 'RESOLVED'] as const).map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`status.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : admin ? t('saveReplyStatus') : t('sendReply')}
        </Button>
      </div>
      {state && !state.ok ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error.message}
        </p>
      ) : null}
      {state?.ok ? (
        <p role="status" className="text-green-strong text-sm">
          {t('replySaved')}
        </p>
      ) : null}
    </form>
  );
}
