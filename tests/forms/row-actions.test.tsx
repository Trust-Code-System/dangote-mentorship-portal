import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
const actions = vi.hoisted(() => ({ toggle: vi.fn(), archive: vi.fn() }));
vi.mock('@/features/forms/form-actions', () => ({
  toggleFormDefinitionActiveForm: actions.toggle,
  archiveFormDefinitionForm: actions.archive,
}));
import { FormRowActions } from '@/app/(admin)/admin/forms/form-row-actions';
beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <FormRowActions id="form" isActive={false} />
    </NextIntlClientProvider>,
  );
}
it('shows activation failures returned by the server', async () => {
  actions.toggle.mockResolvedValue({
    ok: false,
    error: { code: 'FORBIDDEN', message: 'You cannot publish in this cohort.' },
  });
  show();
  fireEvent.submit(screen.getByRole('button', { name: 'Activate' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('You cannot publish in this cohort.');
});
it('shows archive failures instead of silently leaving the row unchanged', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  actions.archive.mockResolvedValue({
    ok: false,
    error: { code: 'NOT_FOUND', message: 'Form not found.' },
  });
  show();
  fireEvent.submit(screen.getByRole('button', { name: 'Archive' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Form not found.');
  vi.restoreAllMocks();
});
