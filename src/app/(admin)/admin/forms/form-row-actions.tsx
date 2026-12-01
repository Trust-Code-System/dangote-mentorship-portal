'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  archiveFormDefinitionForm,
  toggleFormDefinitionActiveForm,
  type FormDefinitionFormState,
} from '@/features/forms/form-actions';
import { Button } from '@/components/ui/button';

export function FormRowActions({ id, isActive }: { id: string; isActive: boolean }) {
  const t = useTranslations('forms');
  const tc = useTranslations('common');
  const [toggleState, toggleAction, togglePending] = useActionState<
    FormDefinitionFormState,
    FormData
  >(toggleFormDefinitionActiveForm, null);
  const [archiveState, archiveAction, archivePending] = useActionState<
    FormDefinitionFormState,
    FormData
  >(archiveFormDefinitionForm, null);
  const pending = togglePending || archivePending;

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={`/admin/forms/${id}/preview`}>Preview</Link>
      </Button>
      <Button asChild variant="ghost" size="sm">
        <Link href={`/admin/forms/${id}/edit`}>{tc('edit')}</Link>
      </Button>

      <form action={toggleAction}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {togglePending ? tc('loading') : isActive ? t('deactivate') : t('activate')}
        </Button>
        {toggleState && !toggleState.ok ? (
          <p role="alert" className="text-small text-risk mt-2 max-w-sm">
            {toggleState.error.message}
          </p>
        ) : null}
        {toggleState?.ok ? (
          <p role="status" className="text-small text-green-strong mt-2 max-w-sm">
            {isActive ? t('publishedHelp') : t('unpublishedHelp')}
          </p>
        ) : null}
      </form>

      <form
        action={archiveAction}
        onSubmit={(e) => {
          if (!window.confirm(t('confirmArchive'))) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="ghost" size="sm" disabled={pending}>
          {tc('archive')}
        </Button>
        {archiveState && !archiveState.ok ? (
          <p role="alert" className="text-small text-risk mt-2 max-w-sm">
            {archiveState.error.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}
