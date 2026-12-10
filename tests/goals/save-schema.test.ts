import { expect, it } from 'vitest';
import { goalSaveSchema } from '@/features/goals/save-schema';

it('accepts an unsigned partial draft without the removed basic information', () => {
  expect(goalSaveSchema.parse({ title: '  Improve delivery  ' })).toEqual({
    title: 'Improve delivery',
  });
  expect(
    goalSaveSchema.safeParse({ title: 'Improve delivery', settingDetails: '{}' }).success,
  ).toBe(true);
});

it.each(['2026-02-30', 'yesterday', '2026-13-01'])(
  'rejects the invalid deadline %s instead of silently losing it',
  (endDate) => {
    expect(goalSaveSchema.safeParse({ title: 'Improve delivery', endDate }).success).toBe(false);
  },
);

it('retains the nested field and its reason when goal-setting details are invalid', () => {
  const result = goalSaveSchema.safeParse({
    title: 'Improve delivery',
    settingDetails: JSON.stringify({ nextReviewDate: '2026-02-30' }),
  });
  expect(result.success).toBe(false);
  if (!result.success)
    expect(result.error.issues[0]?.path).toEqual(['settingDetails', 'nextReviewDate']);
});
