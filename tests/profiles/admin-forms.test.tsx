import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  rematch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock('@/features/profiles/admin-actions', () => ({ updateParticipantProfile: mocks.save }));
vi.mock('@/features/matching/rematch-actions', () => ({ rematchParticipant: mocks.rematch }));
import { AdminProfileForm } from '@/features/profiles/admin-profile-form';
import { RematchForm } from '@/features/matching/rematch-form';
beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
function showRematch() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RematchForm
        profileId="profile"
        current={{ id: 'current', name: 'Current mentor' }}
        mentors={[
          { userId: 'one', fullName: 'First mentor' },
          { userId: 'two', fullName: 'Second mentor' },
        ]}
      />
    </NextIntlClientProvider>,
  );
}
async function choose(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'New mentor' }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}
describe('admin management forms', () => {
  it('submits the versioned profile and reports a conflict without losing the correction', async () => {
    mocks.save.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', message: 'That email belongs to another participant.' },
    });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AdminProfileForm
          kind="mentee"
          profileId="profile"
          values={{
            fullName: 'Person',
            email: 'old@example.com',
            updatedAt: 'profile-version',
            userUpdatedAt: 'account-version',
          }}
        />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), {
      target: { value: 'correct@example.com' },
    });
    fireEvent.submit(screen.getByRole('button', { name: 'Save' }).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That email belongs to another participant.',
    );
    const form = mocks.save.mock.calls[0]![0] as FormData;
    expect(Object.fromEntries(form)).toMatchObject({
      profileId: 'profile',
      kind: 'mentee',
      updatedAt: 'profile-version',
      userUpdatedAt: 'account-version',
      email: 'correct@example.com',
    });
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue('correct@example.com');
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it('requires confirmation again when the replacement mentor changes', async () => {
    showRematch();
    const button = screen.getByRole('button', { name: 'Rematch' });
    expect(button).toBeDisabled();
    await choose('First mentor');
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason for rematching' }), {
      target: { value: 'Requested a different mentor' },
    });
    const confirm = screen.getByRole('checkbox');
    fireEvent.click(confirm);
    expect(button).toBeEnabled();
    await choose('Second mentor');
    expect(confirm).not.toBeChecked();
    expect(button).toBeDisabled();
    expect(mocks.rematch).not.toHaveBeenCalled();
  });
  it('submits the reviewed mentor, expected pairing and reason and shows server-side capacity errors', async () => {
    mocks.rematch.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', message: 'This mentor has reached their mentee capacity.' },
    });
    showRematch();
    await choose('First mentor');
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason for rematching' }), {
      target: { value: 'Requested a different mentor' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Rematch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('mentee capacity');
    expect(Object.fromEntries(mocks.rematch.mock.calls[0]![0] as FormData)).toMatchObject({
      mentorId: 'one',
      expectedMatchId: 'current',
      confirmed: 'on',
      reason: 'Requested a different mentor',
    });
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
