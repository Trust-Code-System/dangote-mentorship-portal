import { goalSettingDetailsSchema } from './setting-schema';

export const SUBMISSION_FIELDS = {
  title: { label: 'title', step: 0, suffix: 'title' },
  successMeasure: { label: 'successMeasure', step: 1, suffix: 'successMeasure' },
  learningActivity: { label: 'learningActivity', step: 2, suffix: 'learningActivity' },
  endDate: { label: 'endDate', step: 4, suffix: 'endDate' },
  'settingDetails.support': { label: 'support', step: 4, suffix: 'support' },
  'settingDetails.supportOther': { label: 'supportOther', step: 4, suffix: 'support-other' },
  'settingDetails.commitment': { label: 'commitment', step: 4, suffix: 'commitment' },
  'settingDetails.reviewFrequency': {
    label: 'reviewFrequency',
    step: 4,
    suffix: 'review-frequency',
  },
  'settingDetails.nextReviewDate': { label: 'nextReviewDate', step: 4, suffix: 'next-review' },
  'settingDetails.accepted': { label: 'accepted', step: 4, suffix: 'accepted' },
  'settingDetails.signedDate': { label: 'signedDate', step: 4, suffix: 'signed-date' },
  settingDetails: { label: 'settingDetails', step: 4, suffix: 'settingDetails' },
} as const;
export type GoalSubmissionField = keyof typeof SUBMISSION_FIELDS;
export type GoalSubmissionIssue = { field: GoalSubmissionField; reason: 'required' | 'invalid' };
export function isGoalSubmissionField(field: string): field is GoalSubmissionField {
  return Object.hasOwn(SUBMISSION_FIELDS, field);
}

/** Submission readiness is separate from saving an intentionally incomplete draft. */
export function goalSubmissionIssues(goal: {
  title: string;
  successMeasure: string | null;
  learningActivity: string | null;
  endDate: Date | null;
  settingDetails: unknown;
}): GoalSubmissionIssue[] {
  const issues: GoalSubmissionIssue[] = [];
  if (goal.title.trim().length < 3 || goal.title.trim().length > 200)
    issues.push({ field: 'title', reason: 'invalid' });
  for (const field of ['successMeasure', 'learningActivity'] as const)
    if (!goal[field]?.trim()) issues.push({ field, reason: 'required' });
  if (!goal.endDate) issues.push({ field: 'endDate', reason: 'required' });
  else if (Number.isNaN(goal.endDate.getTime()))
    issues.push({ field: 'endDate', reason: 'invalid' });

  const parsed = goalSettingDetailsSchema.safeParse(goal.settingDetails ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = `settingDetails.${String(issue.path[0])}`;
      const field = isGoalSubmissionField(path) ? path : 'settingDetails';
      if (!issues.some((existing) => existing.field === field))
        issues.push({ field, reason: 'invalid' });
    }
    return issues;
  }
  const details = parsed.data;
  const required = {
    support: details.support.length > 0,
    supportOther: !details.support.includes('Other') || !!details.supportOther,
    commitment: !!details.commitment,
    reviewFrequency: !!details.reviewFrequency,
    nextReviewDate: !!details.nextReviewDate,
    accepted: details.accepted,
    signedDate: !!details.signedDate,
  };
  for (const [name, complete] of Object.entries(required)) {
    const field = `settingDetails.${name}`;
    if (!complete && isGoalSubmissionField(field)) issues.push({ field, reason: 'required' });
  }
  return issues;
}
