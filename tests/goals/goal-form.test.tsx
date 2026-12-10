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
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(screen.getByRole('status')).toHaveTextContent('Goal saved as a draft');
    if (mode === 'create') {
      await waitFor(() => expect(screen.getByLabelText('Goal title')).toHaveValue(''));
      expect(screen.getByRole('button', { name: /Next step/ })).toBeInTheDocument();
    }
  },
);

function renderForm(initial = { title: '' }) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GoalForm mode="create" initial={initial} />
    </NextIntlClientProvider>,
  );
}

it.each(['', '  ', 'ab', '  a  '])(
  'keeps an invalid title %j on its step and focuses it',
  (title) => {
    renderForm({ title });
    fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Goal title: Enter at least 3 characters.');
    expect(screen.getByLabelText('Goal title')).toHaveFocus();
    expect(mocks.save).not.toHaveBeenCalled();
  },
);

it('retains an overlong response and lets the mentee correct it before continuing', () => {
  renderForm({ title: 'Improve delivery' });
  fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
  const field = screen.getByLabelText('How success is measured');
  fireEvent.change(field, { target: { value: 'x'.repeat(1001) } });
  fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'How success is measured: Use 1000 characters or fewer.',
  );
  expect(field).toHaveValue('x'.repeat(1001));
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: 'Complete every milestone' } });
  fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
  expect(screen.getByLabelText('Learning activity')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows server field errors and returns to the hidden field without losing entered values', async () => {
  mocks.save.mockResolvedValue({
    ok: false,
    error: {
      code: 'VALIDATION',
      message: 'Some fields are invalid.',
      fieldErrors: { title: ['Check this title.'] },
    },
  });
  renderForm({ title: 'Improve delivery' });
  for (let step = 0; step < 4; step++)
    fireEvent.click(screen.getByRole('button', { name: /Next step/ }));
  fireEvent.submit(screen.getByRole('button', { name: 'Save goal' }).closest('form')!);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Goal title: Check this title.'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Goal title: Check this title.' }));
  expect(screen.getByLabelText('Goal title')).toHaveValue('Improve delivery');
  expect(screen.getByLabelText('Goal title')).toHaveFocus();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('prevents invalid hidden fields from reaching the server when submitting with Enter', () => {
  renderForm({ title: ' ' });
  fireEvent.submit(screen.getByLabelText('Goal title').closest('form')!);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Goal title');
});
