import { expect, it } from 'vitest';
import { goalSubmissionIssues } from '@/features/goals/submission';
const details = {
  support: ['Coaching and guidance'],
  commitment: 'Review each meeting',
  reviewFrequency: 'At each mentorship meeting',
  nextReviewDate: '2027-01-10',
  accepted: true,
  signedDate: '2026-12-16',
};
const goal = {
  title: 'Improve delivery',
  learningActivity: 'Review milestones',
  successMeasure: 'Complete milestones',
  endDate: new Date('2027-02-01'),
  settingDetails: details,
};
it('identifies only the missing next review date in an otherwise completed goal', () => {
  expect(
    goalSubmissionIssues({ ...goal, settingDetails: { ...details, nextReviewDate: '' } }),
  ).toEqual([{ field: 'settingDetails.nextReviewDate', reason: 'required' }]);
  expect(goalSubmissionIssues(goal)).toEqual([]);
});
it('reports each missing requirement without treating a saved draft as signed', () => {
  const issues = goalSubmissionIssues({
    ...goal,
    learningActivity: '  ',
    successMeasure: '',
    endDate: null,
    settingDetails: {},
  });
  expect(issues.map((x) => x.field)).toEqual([
    'successMeasure',
    'learningActivity',
    'endDate',
    'settingDetails.support',
    'settingDetails.commitment',
    'settingDetails.reviewFrequency',
    'settingDetails.nextReviewDate',
    'settingDetails.accepted',
    'settingDetails.signedDate',
  ]);
});
it('points at an invalid follow-up date instead of hiding it under a generic error', () => {
  expect(
    goalSubmissionIssues({ ...goal, settingDetails: { ...details, nextReviewDate: '2026-02-30' } }),
  ).toEqual([{ field: 'settingDetails.nextReviewDate', reason: 'invalid' }]);
});
it('requires the other-support explanation only when Other is selected', () => {
  expect(
    goalSubmissionIssues({ ...goal, settingDetails: { ...details, support: ['Other'] } }),
  ).toEqual([{ field: 'settingDetails.supportOther', reason: 'required' }]);
});
it('retains explicit confirmation and sign-off requirements', () => {
  expect(
    goalSubmissionIssues({
      ...goal,
      settingDetails: { ...details, accepted: false, signedDate: '' },
    }).map((x) => x.field),
  ).toEqual(['settingDetails.accepted', 'settingDetails.signedDate']);
});
