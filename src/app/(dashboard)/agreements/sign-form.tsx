'use client';

import { useActionState, useId } from 'react';
import { useTranslations } from 'next-intl';
import type { AgreementType } from '@prisma/client';
import { signAgreementForm, type SignAgreementState } from '@/features/agreements/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Link from 'next/link';

// E-sign form: a typed-name signature + an explicit consent checkbox. The
// consent text is the agreement's own wording, passed in already localized to
// the signer's language (CLAUDE.md §16) so there is one source of truth.
export function SignAgreementForm({
  cohortId,
  type,
  consentText,
  registeredName,
}: {
  cohortId: string;
  type: AgreementType;
  consentText: string;
  registeredName: string | null;
}) {
  const t = useTranslations('agreements');
  const tc = useTranslations('common');
  const nameId = useId();
  const consentId = useId();
  const hintId = useId();
  const errorId = useId();
  const [state, action, pending] = useActionState<SignAgreementState, FormData>(
    signAgreementForm,
    null,
  );
  const nameError = state && !state.ok ? state.error.fieldErrors?.typedName?.[0] : undefined;

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="cohortId" value={cohortId} />
      <input type="hidden" name="type" value={type} />

      <div className="space-y-1">
        <Label htmlFor={nameId}>{t('typedNameLabel')}</Label>
        <Input
          id={nameId}
          name="typedName"
          required
          minLength={2}
          maxLength={120}
          autoComplete="name"
          disabled={!registeredName || pending}
          aria-invalid={Boolean(nameError)}
          aria-describedby={`${hintId}${nameError ? ` ${errorId}` : ''}`}
        />
        <p id={hintId} className="text-small text-ink-2">
          {registeredName
            ? t('registeredNameHint', { name: registeredName })
            : t('missingNameHint')}
        </p>
        {!registeredName && (
          <Link href="/profile" className="workspace-link">
            {t('updateProfile')}
          </Link>
        )}
      </div>

      <div className="flex items-start gap-2">
        <input
          id={consentId}
          name="consent"
          type="checkbox"
          required
          value="on"
          disabled={!registeredName || pending}
          className="border-input mt-1 h-4 w-4 rounded"
        />
        <Label htmlFor={consentId} className="text-sm leading-snug font-normal">
          {consentText}
        </Label>
      </div>

      {state && !state.ok ? (
        <p id={errorId} role="alert" className="text-destructive text-sm">
          {state.error.code === 'CONFLICT'
            ? t('conflict')
            : state.error.code === 'FORBIDDEN'
              ? t('forbidden')
              : state.error.code === 'VALIDATION'
                ? (nameError ?? state.error.message)
                : tc('errorBody')}
        </p>
      ) : null}

      <Button type="submit" disabled={pending || !registeredName}>
        {pending ? t('signing') : t('sign')}
      </Button>
    </form>
  );
}
