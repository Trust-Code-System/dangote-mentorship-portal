'use client';
import { useActionState, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { submitGoalForm } from '@/features/goals/actions';
import { Button } from '@/components/ui/button';

export function SubmitGoal({
  goalId,
  label,
  onValidationError,
  blocked = false,
}: {
  goalId: string;
  label: string;
  onValidationError?: (fields: string[]) => void;
  blocked?: boolean;
}) {
  const t = useTranslations('goals');
  const [state, action, pending] = useActionState(submitGoalForm, null);
  const handled = useRef<typeof state>(null);
  // Wait for the action's final commit; focusing inside its async callback can
  // race React's form-focus restoration in the real browser.
  useEffect(() => {
    if (pending || blocked || !state || state === handled.current) return;
    handled.current = state;
    if (!state.ok && state.error.code === 'VALIDATION' && state.error.fieldErrors)
      onValidationError?.(Object.keys(state.error.fieldErrors));
  }, [state, pending, blocked, onValidationError]);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="goalId" value={goalId} />
      <Button type="submit" disabled={pending || blocked} className="w-full sm:w-auto">
        {pending ? t('submission.submitting') : label}
      </Button>
      {blocked ? <p className="text-ink-3 text-sm">{t('submission.saveBeforeSubmit')}</p> : null}
      {state && !state.ok && !blocked ? (
        <div className="text-destructive space-y-2 text-sm" role="alert">
          <p>{state.error.message}</p>
          {Object.entries(state.error.fieldErrors ?? {}).map(([field, messages]) => (
            <button
              key={field}
              type="button"
              className="block text-left underline underline-offset-2"
              onClick={() => onValidationError?.([field])}
            >
              {messages.join(' ')}
            </button>
          ))}
          {state.error.fieldErrors ? (
            <p className="text-ink-3">{t('submission.saveBeforeSubmit')}</p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
