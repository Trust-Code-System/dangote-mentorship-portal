'use client';

import {
  useActionState,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useTransition,
  type Ref,
} from 'react';
import { isGoalSubmissionField, SUBMISSION_FIELDS } from '@/features/goals/submission';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { saveGoalForm, requestGoalCoach, type GoalActionState } from '@/features/goals/actions';
import type { CoachResult } from '@/features/goals/coach';
import type { GoalDraftFields, SmartDimension } from '@/features/goals/smart';
import { goalSaveSchema } from '@/features/goals/save-schema';
import type { ActionError } from '@/lib/actions/result';
import { useFormDraft } from '@/components/use-form-draft';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { GoalSettingFields } from './goal-setting-fields';

// SMART step rail (Stitch "Create SMART Goal" header). The five dimensions light
// up green as the matching fields are filled, so it's a real progress indicator —
// not a decorative stepper.
const SMART_STEPS: { key: SmartDimension; field: keyof Values | (keyof Values)[] }[] = [
  { key: 'specific', field: ['title', 'competency'] },
  { key: 'measurable', field: 'successMeasure' },
  { key: 'achievable', field: 'learningActivity' },
  { key: 'relevant', field: 'whyMatters' },
  { key: 'timeBound', field: 'endDate' },
];

function SmartRail({
  values,
  labelFor,
}: {
  values: Values;
  labelFor: (d: SmartDimension) => string;
}) {
  const done = (f: keyof Values | (keyof Values)[]) =>
    (Array.isArray(f) ? f : [f]).every((k) => values[k].trim().length > 0);
  const filledCount = SMART_STEPS.filter((s) => done(s.field)).length;
  const currentIndex = SMART_STEPS.findIndex((s) => !done(s.field));

  // In a narrow card (the "Set a new goal" column) five uppercase labels cannot
  // sit side by side without running together, so below the @lg container width
  // only the current step's label is shown, centred under the rail. At @lg and
  // up every step carries its own label in its own column.
  const captionIndex = currentIndex === -1 ? SMART_STEPS.length - 1 : currentIndex;
  const captionStep = SMART_STEPS[captionIndex]!;

  return (
    <div className="@container relative py-2">
      <div className="bg-surface-2 absolute top-[1.35rem] right-4 left-4 h-0.5" aria-hidden />
      <div
        className="bg-green absolute top-[1.35rem] left-4 h-0.5 rounded-full transition-[width] duration-500"
        style={{
          width: `calc((100% - 2rem) * ${Math.min(1, filledCount / (SMART_STEPS.length - 1))})`,
        }}
        aria-hidden
      />
      <ol className="relative flex justify-between">
        {SMART_STEPS.map((s, i) => {
          const isDone = done(s.field);
          const isCurrent = i === currentIndex;
          return (
            <li key={s.key} className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  'bg-surface text-small flex size-8 items-center justify-center rounded-full border-2 font-bold transition-colors',
                  isDone
                    ? 'border-green bg-green text-white'
                    : isCurrent
                      ? 'border-green text-green'
                      : 'border-border text-ink-3',
                )}
              >
                {isDone ? <Check className="size-4" /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-micro sr-only text-center tracking-wide uppercase @lg:not-sr-only @lg:px-1',
                  isDone || isCurrent ? 'text-green-strong font-bold' : 'text-ink-3',
                )}
              >
                {labelFor(s.key)}
              </span>
            </li>
          );
        })}
      </ol>
      <p
        aria-hidden
        className="text-micro text-green-strong mt-2 text-center font-bold tracking-wide uppercase @lg:hidden"
      >
        {labelFor(captionStep.key)}
      </p>
    </div>
  );
}

type Values = Required<{ [K in keyof GoalDraftFields]: string }>;

const FIELD_STEPS: Record<keyof Values, number> = {
  title: 0,
  competency: 0,
  successMeasure: 1,
  learningActivity: 2,
  currentLevel: 2,
  desiredLevel: 2,
  whyMatters: 3,
  startDate: 4,
  endDate: 4,
  settingDetails: 4,
};

const EMPTY: Values = {
  title: '',
  competency: '',
  whyMatters: '',
  currentLevel: '',
  desiredLevel: '',
  learningActivity: '',
  successMeasure: '',
  startDate: '',
  endDate: '',
  settingDetails: '',
};

export type GoalFormControl = { focusField: (field: string) => void };

// Mentee goal form (CLAUDE.md §7). Autosaves a draft so work is never lost
// (experience-layer.md §1.11), and offers the Goal Coach (§9.2) as an editable
// suggestion — the mentee always stays in control of what is saved.
export function GoalForm({
  mode,
  goalId,
  cohortId,
  initial,
  enableDraft = false,
  extended = false,
  preview = false,
  controlRef,
  onDirtyChange,
}: {
  mode: 'create' | 'edit';
  goalId?: string;
  cohortId?: string;
  initial?: GoalDraftFields;
  enableDraft?: boolean;
  extended?: boolean;
  preview?: boolean;
  controlRef?: Ref<GoalFormControl>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useTranslations('goals');
  const tc = useTranslations('common');
  const td = useTranslations('drafts');
  const router = useRouter();

  const [values, setValues] = useState<Values>({ ...EMPTY, ...normalize(initial) });
  const [activeStep, setActiveStep] = useState(0);
  const [validationError, setValidationError] = useState<ActionError | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ field: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submittedValues = useRef<Values | null>(null);
  const [state, action, pending] = useActionState<GoalActionState, FormData>(saveGoalForm, null);
  const error = validationError ?? (state && !state.ok ? state.error : null);
  const formKey = mode === 'edit' && goalId ? `goal:${goalId}` : 'goal:new';

  useEffect(() => {
    if (!focusTarget) return;
    const suffix = isGoalSubmissionField(focusTarget.field)
      ? SUBMISSION_FIELDS[focusTarget.field].suffix
      : focusTarget.field;
    const field = document.getElementById(`${formKey}-${suffix}`);
    if (!field || !formRef.current?.contains(field)) {
      formRef.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
      return;
    }
    let cancelled = false;
    const details = field.closest('details');
    const focus = () => {
      if (!cancelled && field.isConnected && (!details || details.open)) field.focus();
    };
    // The shell animates details-content with overflow clipping. A field deep
    // in the mobile form cannot receive focus until that opening completes.
    const animations = details?.getAnimations?.({ subtree: true }) ?? [];
    if (animations.length)
      void Promise.allSettled(animations.map((animation) => animation.finished)).then(focus);
    else focus();
    return () => {
      cancelled = true;
    };
  }, [activeStep, focusTarget, formKey]);

  const { status: draftStatus, clear } = useFormDraft({
    formKey,
    values,
    cohortId,
    enabled: enableDraft && !preview,
  });

  const [coachPending, startCoach] = useTransition();
  const [coach, setCoach] = useState<CoachResult | null>(null);

  // On a successful save, clear the draft and refresh server data so the new or
  // updated goal appears in the list.
  useEffect(() => {
    if (!state?.ok) return;
    onDirtyChange?.(
      submittedValues.current !== null &&
        Object.keys(EMPTY).some(
          (key) => values[key as keyof Values] !== submittedValues.current?.[key as keyof Values],
        ),
    );
    if (enableDraft) void clear();
    router.refresh();
    if (mode !== 'create') return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setValues({ ...EMPTY });
        setActiveStep(0);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  function set<K extends keyof Values>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setValidationError(null);
    onDirtyChange?.(true);
  }

  function goToField(field: string) {
    if (isGoalSubmissionField(field)) setActiveStep(SUBMISSION_FIELDS[field].step);
    else if (field in FIELD_STEPS) setActiveStep(FIELD_STEPS[field as keyof Values]);
    else return;
    setFocusTarget({ field });
  }

  useImperativeHandle(controlRef, () => ({ focusField: goToField }));

  function validate(step?: number) {
    const result = goalSaveSchema.safeParse(values);
    if (result.success) {
      setValidationError(null);
      return true;
    }
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join('.');
      const fieldStep = isGoalSubmissionField(field)
        ? SUBMISSION_FIELDS[field].step
        : FIELD_STEPS[issue.path[0] as keyof Values];
      if (step === undefined || fieldStep === step) (fieldErrors[field] ??= []).push(issue.message);
    }
    const firstField = Object.keys(fieldErrors)[0];
    if (!firstField) return true;
    setValidationError({ code: 'VALIDATION', message: t('checkFields'), fieldErrors });
    goToField(firstField);
    return false;
  }

  function runCoach() {
    if (preview) return;
    setCoach(null);
    startCoach(async () => {
      const res = await requestGoalCoach(values);
      if (res.ok) setCoach(res.data);
    });
  }

  function applySuggestion() {
    const s = coach?.suggestion;
    if (!s) return;
    onDirtyChange?.(true);
    setValues((v) => ({
      ...v,
      title: s.title || v.title,
      successMeasure: s.successMeasure || v.successMeasure,
      learningActivity: s.learningActivity || v.learningActivity,
    }));
  }

  return (
    <form
      ref={formRef}
      action={preview ? undefined : action}
      noValidate
      onSubmit={(event) => {
        if (preview || !validate()) event.preventDefault();
        else submittedValues.current = values;
      }}
      className="space-y-5"
    >
      {goalId ? <input type="hidden" name="goalId" value={goalId} /> : null}
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      {/* SMART step rail — lights up as fields are completed */}
      <SmartRail values={values} labelFor={(d) => t(`smart.${d}`)} />

      {enableDraft && draftStatus === 'saved' ? (
        <p className="text-ink-3 text-xs">{td('saved')}</p>
      ) : null}

      {activeStep === 0 ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor={`${formKey}-title`}>{t('titleField')}</Label>
            <Input
              id={`${formKey}-title`}
              required
              minLength={3}
              maxLength={200}
              value={values.title}
              onChange={(e) => set('title', e.target.value)}
            />
          </div>
          <Field
            id={`${formKey}-competency`}
            label={t('competency')}
            name="competencyVisible"
            value={values.competency}
            onChange={(v) => set('competency', v)}
          />
        </div>
      ) : null}
      {activeStep === 1 ? (
        <TextField
          id={`${formKey}-successMeasure`}
          label={t('successMeasure')}
          name="successMeasureVisible"
          value={values.successMeasure}
          onChange={(v) => set('successMeasure', v)}
        />
      ) : null}
      {activeStep === 2 ? (
        <div className="space-y-4">
          <TextField
            id={`${formKey}-learningActivity`}
            label={extended ? 'Key actions — list the steps you will take' : t('learningActivity')}
            name="learningActivityVisible"
            value={values.learningActivity}
            onChange={(v) => set('learningActivity', v)}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={`${formKey}-currentLevel`}
              label={t('currentLevel')}
              name="currentLevelVisible"
              value={values.currentLevel}
              onChange={(v) => set('currentLevel', v)}
            />
            <Field
              id={`${formKey}-desiredLevel`}
              label={t('desiredLevel')}
              name="desiredLevelVisible"
              value={values.desiredLevel}
              onChange={(v) => set('desiredLevel', v)}
            />
          </div>
        </div>
      ) : null}
      {activeStep === 3 ? (
        <TextField
          id={`${formKey}-whyMatters`}
          label={t('whyMatters')}
          name="whyMattersVisible"
          value={values.whyMatters}
          onChange={(v) => set('whyMatters', v)}
        />
      ) : null}
      {activeStep === 4 ? (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={`${formKey}-startDate`}
              label={t('startDate')}
              name="startDateVisible"
              type="date"
              value={values.startDate}
              onChange={(v) => set('startDate', v)}
            />
            <Field
              id={`${formKey}-endDate`}
              label={t('endDate')}
              name="endDateVisible"
              type="date"
              value={values.endDate}
              onChange={(v) => set('endDate', v)}
            />
          </div>
          {extended ? (
            <GoalSettingFields
              prefix={formKey}
              value={values.settingDetails}
              onChange={(value) => set('settingDetails', value)}
            />
          ) : null}
        </div>
      ) : null}

      {/* Goal Coach — advisory; suggestion is editable before anything saves.
          Indigo AI container (Stitch "AI Suggested Metrics"). */}
      {activeStep === 1 ? (
        <div className="border-info/40 bg-info/[0.07] space-y-2 rounded-md border border-dashed p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-h3 text-info flex items-center gap-2">
              <span className="bg-info/15 inline-flex size-6 items-center justify-center rounded-full">
                <Sparkles className="size-3.5" />
              </span>
              {t('coachTitle')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={runCoach}
              disabled={preview || coachPending || !values.title.trim()}
            >
              {coachPending ? t('coaching') : t('askCoach')}
            </Button>
          </div>
          <p className="text-small text-ink-2">{t('coachIntro')}</p>

          {coach ? (
            <div className="text-small space-y-2">
              <p className="text-ink">
                {t('smartScore')}:{' '}
                <span className="text-info font-bold">{coach.assessment.score}%</span>
              </p>
              {coach.assessment.missing.length > 0 ? (
                <p className="text-ink-2">
                  {t('coachMissing')}:{' '}
                  {coach.assessment.missing.map((d: SmartDimension) => t(`smart.${d}`)).join(', ')}
                </p>
              ) : null}

              {coach.suggestion ? (
                <div className="border-info/20 bg-surface space-y-1 rounded-md border p-3">
                  {coach.suggestion.rationale ? (
                    <p className="text-small text-ink-2 italic">{coach.suggestion.rationale}</p>
                  ) : null}
                  {coach.suggestion.title ? (
                    <p className="text-ink">
                      <strong>{t('titleField')}:</strong> {coach.suggestion.title}
                    </p>
                  ) : null}
                  {coach.suggestion.successMeasure ? (
                    <p className="text-ink">
                      <strong>{t('successMeasure')}:</strong> {coach.suggestion.successMeasure}
                    </p>
                  ) : null}
                  {coach.suggestion.learningActivity ? (
                    <p className="text-ink">
                      <strong>{t('learningActivity')}:</strong> {coach.suggestion.learningActivity}
                    </p>
                  ) : null}
                  <Button type="button" size="sm" variant="secondary" onClick={applySuggestion}>
                    {t('applySuggestion')}
                  </Button>
                </div>
              ) : (
                <p className="text-small text-ink-2">
                  {coach.aiEnabled ? t('coachNoSuggestion') : t('coachUnavailable')}
                </p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="text-destructive space-y-2 text-sm" role="alert" tabIndex={-1}>
          <p>
            {error.code === 'VALIDATION' && error.fieldErrors ? t('checkFields') : error.message}
          </p>
          {Object.entries(error.fieldErrors ?? {}).map(([field, messages]) => (
            <button
              key={field}
              type="button"
              className="block text-left underline underline-offset-2"
              onClick={() => goToField(field)}
            >
              {isGoalSubmissionField(field)
                ? t(`submission.fields.${SUBMISSION_FIELDS[field].label}`)
                : field in FIELD_STEPS
                  ? t(
                      field === 'title'
                        ? 'titleField'
                        : (field as Exclude<keyof Values, 'title' | 'settingDetails'>),
                    )
                  : t('settingDetails')}
              : {messages.join(' ')}
            </button>
          ))}
        </div>
      ) : null}

      {state?.ok ? (
        <p role="status" className="text-green-strong text-sm">
          {t('savedDraft')}
        </p>
      ) : null}

      {mode === 'edit' && extended ? (
        <p className="text-ink-3 text-sm">{t('submission.saveBeforeSubmit')}</p>
      ) : null}

      <div className="border-border flex items-center justify-between border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          disabled={pending || activeStep === 0}
          onClick={() => setActiveStep((s) => Math.max(0, s - 1))}
        >
          Back
        </Button>
        {activeStep < SMART_STEPS.length - 1 ? (
          <Button
            key="next-step"
            type="button"
            onClick={(event) => {
              event.preventDefault();
              if (preview || validate(activeStep))
                setActiveStep((s) => Math.min(SMART_STEPS.length - 1, s + 1));
            }}
          >
            Next step <ArrowRight className="ml-2 size-4" />
          </Button>
        ) : (
          <Button key="save-goal" type="submit" disabled={pending || preview}>
            {pending ? tc('loading') : mode === 'create' ? t('createGoal') : t('save')}
          </Button>
        )}
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  name,
  value,
  onChange,
  type = 'text',
}: {
  id: string;
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function TextField({
  id,
  label,
  name,
  value,
  onChange,
}: {
  id: string;
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} name={name} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function normalize(initial?: GoalDraftFields): Partial<Values> {
  if (!initial) return {};
  const out: Partial<Values> = {};
  for (const [k, v] of Object.entries(initial)) {
    if (v != null) out[k as keyof Values] = String(v);
  }
  return out;
}
