import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
import { goalSettingReady } from '@/features/goals/setting-schema';

const mocks = vi.hoisted(() => ({ save: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/features/goals/actions', () => ({
  saveGoalForm: mocks.save,
  requestGoalCoach: vi.fn(),
}));
vi.mock('@/components/use-form-draft', () => ({
  useFormDraft: () => ({ status: 'idle', clear: vi.fn() }),
}));
import { GoalForm } from '@/app/(dashboard)/goals/goal-form';

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each(['create', 'edit'] as const)(
  'saves a %s goal with no basic information fields and keeps it ready for review',
  async (mode) => {
    mocks.save.mockResolvedValue({ ok: true, data: { id: 'goal' } });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <GoalForm
          mode={mode}
          goalId={mode === 'edit' ? 'goal' : undefined}
          extended
          initial={{
            title: 'Improve project delivery',
            learningActivity: 'Review milestones',
            successMeasure: 'Complete all milestones',
            endDate: '2027-01-31',
            settingDetails: JSON.stringify({
              support: ['Coaching and guidance'],
              commitment: 'Review every month',
              reviewFrequency: 'Monthly',
              nextReviewDate: '2027-01-10',
              signedDate: '2026-12-09',
              accepted: false,
            }),
          }}
        />
      </NextIntlClientProvider>,
    );
    for (let step = 0; step < 4; step++)
      fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
    expect(screen.queryByText('Basic information')).not.toBeInTheDocument();
    for (const label of [
      'Mentee name',
      'Mentor name',
      'Batch',
      'Department / unit',
      'Date of goal-setting session',
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.getByLabelText('Start date')).toBeInTheDocument();
    expect(screen.getByLabelText('Target date')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'I confirm these goals and actions as the mentee.' }),
    );
    fireEvent.submit(
      screen
        .getByRole('button', { name: mode === 'create' ? 'Save goal' : 'Save changes' })
        .closest('form')!,
    );
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    const submitted = mocks.save.mock.calls[0]![1] as FormData;
    const details = JSON.parse(submitted.get('settingDetails') as string);
    expect(goalSettingReady(details)).toBe(true);
    expect(details).toMatchObject({
      menteeName: '',
      mentorName: '',
      batch: '',
      department: '',
      sessionDate: '',
    });
  },
);
