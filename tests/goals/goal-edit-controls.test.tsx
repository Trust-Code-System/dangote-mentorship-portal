import { beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
const m = vi.hoisted(() => ({ submit: vi.fn(), save: vi.fn(), refresh: vi.fn() }));
vi.mock('@/features/goals/actions', () => ({
  submitGoalForm: m.submit,
  saveGoalForm: m.save,
  requestGoalCoach: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock('@/components/use-form-draft', () => ({
  useFormDraft: () => ({ status: 'idle', clear: vi.fn() }),
}));
vi.mock('@/app/(dashboard)/goals/delete-goal-draft', () => ({ DeleteGoalDraft: () => null }));
import { GoalEditControls } from '@/app/(dashboard)/goals/goal-edit-controls';
const id = 'c000000000000000000000001';
const initial = {
  title: 'Improve delivery',
  learningActivity: 'Review milestones',
  successMeasure: 'Complete milestones',
  endDate: '2027-02-01',
  settingDetails: JSON.stringify({
    support: ['Coaching and guidance'],
    commitment: 'Review milestones',
    reviewFrequency: 'At each mentorship meeting',
    accepted: true,
    signedDate: '2026-12-16',
  }),
};
function show() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GoalEditControls
        goalId={id}
        title={initial.title}
        updatedAt="2026-12-16T12:00:00Z"
        draft
        initial={initial}
        extended
      />
    </NextIntlClientProvider>,
  );
}
beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('opens the exact missing field, preserves saved answers and lets the mentee correct and save it', async () => {
  m.submit.mockResolvedValue({
    ok: false,
    error: {
      code: 'VALIDATION',
      message: messages.goals.submission.checkFields,
      fieldErrors: { 'settingDetails.nextReviewDate': ['Next review date is required.'] },
    },
  });
  m.save.mockResolvedValue({ ok: true, data: { id } });
  const view = show();
  fireEvent.click(screen.getByRole('button', { name: 'Submit for mentor review' }));
  await waitFor(() => expect(screen.getByLabelText('Next review date')).toHaveFocus());
  expect(screen.getByLabelText('Next review date').closest('details')?.open).toBe(true);
  expect(screen.getByRole('alert')).toHaveTextContent('Next review date is required.');
  expect(screen.getByRole('alert')).not.toHaveTextContent('Key actions is required.');
  expect(
    screen.getByRole('checkbox', { name: 'I confirm these goals and actions as the mentee.' }),
  ).toBeChecked();
  fireEvent.change(screen.getByLabelText('Next review date'), { target: { value: '2027-01-10' } });
  expect(screen.getByRole('button', { name: 'Submit for mentor review' })).toBeDisabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.submit(screen.getByRole('button', { name: 'Save changes' }).closest('form')!);
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  const data = m.save.mock.calls[0]![1] as FormData;
  expect(data.get('title')).toBe(initial.title);
  expect(data.get('goalId')).toBe(id);
  expect(JSON.parse(data.get('settingDetails') as string)).toMatchObject({
    nextReviewDate: '2027-01-10',
    accepted: true,
    commitment: 'Review milestones',
  });
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Submit for mentor review' })).toBeEnabled(),
  );
  view.rerender(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GoalEditControls
        goalId={id}
        title={initial.title}
        updatedAt="2026-12-16T13:00:00Z"
        draft
        initial={initial}
        extended
      />
    </NextIntlClientProvider>,
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Next review date')).toHaveValue('2027-01-10');
});
it('lets each error link navigate to its own wizard step', async () => {
  m.submit.mockResolvedValue({
    ok: false,
    error: {
      code: 'VALIDATION',
      message: 'Complete these fields.',
      fieldErrors: {
        successMeasure: ['How success is measured is required.'],
        learningActivity: ['Key actions is required.'],
      },
    },
  });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Submit for mentor review' }));
  await waitFor(() => expect(screen.getByLabelText('How success is measured')).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: 'Key actions is required.' }));
  expect(screen.getByLabelText('Key actions — list the steps you will take')).toHaveFocus();
  expect(screen.getByLabelText('Key actions — list the steps you will take')).toHaveValue(
    initial.learningActivity,
  );
});
it('keeps authorization errors separate from editable field errors', async () => {
  m.submit.mockResolvedValue({ ok: false, error: { code: 'FORBIDDEN', message: 'No access' } });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Submit for mentor review' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No access'));
  expect(screen.getByText('Edit goal').closest('details')?.open).toBe(false);
});

it('waits for the editor opening animation before focusing a field below its clipped edge', async () => {
  m.submit.mockResolvedValue({
    ok: false,
    error: {
      code: 'VALIDATION',
      message: 'Complete these fields.',
      fieldErrors: { 'settingDetails.nextReviewDate': ['Next review date is required.'] },
    },
  });
  show();
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const editor = screen.getByText('Edit goal').closest('details')!;
  Object.defineProperty(editor, 'getAnimations', { value: () => [{ finished }] });
  fireEvent.click(screen.getByRole('button', { name: 'Submit for mentor review' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Next review date is required.'),
  );
  const date = await screen.findByLabelText('Next review date');
  expect(date).not.toHaveFocus();
  await act(async () => finish());
  await waitFor(() => expect(screen.getByLabelText('Next review date')).toHaveFocus());
});
