import { beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
import french from '../../messages/fr.json';

const m = vi.hoisted(() => ({ remove: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock('@/features/goals/actions', () => ({ deleteGoalDraft: m.remove }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock('@/components/ui/use-toast', () => ({ toast: m.toast }));
import { DeleteGoalDraft } from '@/app/(dashboard)/goals/delete-goal-draft';

const goalId = 'cmxhaykzh002flb08ruw2rn4p';
function show() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeleteGoalDraft
        goalId={goalId}
        title="Improve project delivery"
        updatedAt="2026-12-10T00:00:00.000Z"
      />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }));
}
beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('opens a branded confirmation with the goal title, irreversible warning and safe initial focus', async () => {
  show();
  expect(screen.getByRole('alertdialog', { name: 'Delete this draft?' })).toHaveTextContent(
    'Improve project delivery',
  );
  expect(screen.getByRole('alertdialog')).toHaveTextContent('This cannot be undone.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
  expect(m.remove).not.toHaveBeenCalled();
});

it('cancels without sending a deletion and returns focus to the trigger', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete draft' })).toHaveFocus());
  expect(m.remove).not.toHaveBeenCalled();
});

it('sends the confirmed goal identifier, closes the dialog and announces a successful deletion', async () => {
  m.remove.mockResolvedValue({ ok: true, data: { id: goalId } });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Permanently delete draft' }));
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
  const submitted = m.remove.mock.calls[0]![0] as FormData;
  expect(submitted.get('goalId')).toBe(goalId);
  expect(submitted.get('confirmed')).toBe('true');
  expect(submitted.get('expectedUpdatedAt')).toBe('2026-12-10T00:00:00.000Z');
  expect(m.toast).toHaveBeenCalledWith({ title: 'Draft permanently deleted.' });
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

it('keeps the confirmation open after a server conflict and supports retry', async () => {
  m.remove
    .mockResolvedValueOnce({
      ok: false,
      error: { code: 'CONFLICT', message: 'Only draft goals can be deleted.' },
    })
    .mockResolvedValueOnce({ ok: true, data: { id: goalId } });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Permanently delete draft' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Only draft goals can be deleted.'),
  );
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  expect(m.refresh).not.toHaveBeenCalled();
  const retry = await screen.findByRole('button', {
    name: 'Permanently delete draft',
  });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
});

it('prevents duplicate deletion and dismissal while the request is pending', async () => {
  let finish!: (value: unknown) => void;
  m.remove.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  show();
  const confirm = screen.getByRole('button', { name: 'Permanently delete draft' });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled());
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  expect(m.remove).toHaveBeenCalledOnce();
  await act(async () => {
    finish({ ok: true, data: { id: goalId } });
  });
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
});

it('handles a connection failure without losing the confirmation or claiming deletion', async () => {
  m.remove.mockRejectedValue(new Error('Connection failed'));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Permanently delete draft' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The draft could not be deleted. Please try again.',
    ),
  );
  expect(m.refresh).not.toHaveBeenCalled();
  expect(m.toast).not.toHaveBeenCalled();
});

it('shows the confirmation in French', () => {
  render(
    <NextIntlClientProvider locale="fr" messages={french}>
      <DeleteGoalDraft
        goalId={goalId}
        title="Livrer le projet"
        updatedAt="2026-12-10T00:00:00.000Z"
      />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer le brouillon' }));
  expect(screen.getByRole('alertdialog', { name: 'Supprimer ce brouillon ?' })).toHaveTextContent(
    'Livrer le projet',
  );
  expect(screen.getByRole('alertdialog')).toHaveTextContent('irréversible');
});
