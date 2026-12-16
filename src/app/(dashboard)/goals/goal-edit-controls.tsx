'use client';
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
import type { GoalDraftFields } from '@/features/goals/smart';
import { isGoalSubmissionField } from '@/features/goals/submission';
import { GoalForm, type GoalFormControl } from './goal-form';
import { SubmitGoal } from './submit-goal';
import { DeleteGoalDraft } from './delete-goal-draft';

export function GoalEditControls({
  goalId,
  title,
  updatedAt,
  draft,
  initial,
  extended,
}: {
  goalId: string;
  title: string;
  updatedAt: string;
  draft: boolean;
  initial: GoalDraftFields;
  extended: boolean;
}) {
  const t = useTranslations('goals');
  const editor = useRef<HTMLDetailsElement>(null);
  const form = useRef<GoalFormControl>(null);
  const [dirty, setDirty] = useState(false);
  function showFields(fields: string[]) {
    const field = fields.find(isGoalSubmissionField);
    if (!field || !editor.current) return;
    editor.current.open = true;
    form.current?.focusField(field);
  }
  return (
    <div className="space-y-2 border-t pt-3">
      <details ref={editor} className="group/goal-editor">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden
            className="size-4 transition-transform group-open/goal-editor:rotate-90"
          />
          {t('editGoal')}
        </summary>
        <div className="pt-3">
          <GoalForm
            mode="edit"
            goalId={goalId}
            extended={extended}
            initial={initial}
            controlRef={form}
            onDirtyChange={setDirty}
          />
        </div>
      </details>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
        <SubmitGoal
          key={updatedAt}
          goalId={goalId}
          label={t('submitForReview')}
          onValidationError={showFields}
          blocked={dirty}
        />
        {draft ? <DeleteGoalDraft goalId={goalId} title={title} updatedAt={updatedAt} /> : null}
      </div>
    </div>
  );
}
