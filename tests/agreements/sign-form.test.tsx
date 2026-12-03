import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
const mock = vi.hoisted(() => ({ sign: vi.fn() }));
vi.mock('@/features/agreements/actions', () => ({ signAgreementForm: mock.sign }));
import { SignAgreementForm } from '@/app/(dashboard)/agreements/sign-form';
beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show(name: string | null) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SignAgreementForm
        cohortId="cohort"
        type="MENTORING"
        consentText="I agree to the terms"
        registeredName={name}
      />
    </NextIntlClientProvider>,
  );
}
it('shows the registered name and a specific name error instead of a generic administrator message', async () => {
  mock.sign.mockResolvedValue({
    ok: false,
    error: {
      code: 'VALIDATION',
      message: 'Some fields are invalid.',
      fieldErrors: { typedName: ['Enter your full name as registered: Ada Example.'] },
    },
  });
  show('Ada Example');
  expect(
    screen.getByText('Sign using your registered full name: Ada Example.'),
  ).toBeInTheDocument();
  fireEvent.submit(screen.getByRole('button', { name: 'Sign agreement' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Enter your full name as registered: Ada Example.',
  );
});
it('requires a registered human name before offering signature submission', () => {
  show(null);
  expect(screen.getByRole('button', { name: 'Sign agreement' })).toBeDisabled();
  expect(screen.getByRole('link', { name: 'Update my profile' })).toHaveAttribute(
    'href',
    '/profile',
  );
  expect(mock.sign).not.toHaveBeenCalled();
});
