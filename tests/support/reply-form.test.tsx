import { beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../messages/en.json';
import french from '../../messages/fr.json';
const m = vi.hoisted(() => ({ respond: vi.fn(), reply: vi.fn(), refresh: vi.fn() }));
vi.mock('@/features/support/actions', () => ({
  respondToSupportRequestForm: m.respond,
  replyToSupportRequestForm: m.reply,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }));
import { SupportReplyForm } from '@/features/support/reply-form';
const id = 'c000000000000000000000001';
function show(admin = false, status: 'OPEN' | 'RESOLVED' = 'OPEN', locale = 'en') {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? french : messages}>
      <SupportReplyForm requestId={id} status={status} admin={admin} />
    </NextIntlClientProvider>,
  );
}
function send(text = 'Please help with my goal') {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.submit(screen.getByRole('textbox').closest('form')!);
}
beforeEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it.each([false, true])(
  'clears successful reply and allows the next response (admin=%s)',
  async (admin) => {
    const action = admin ? m.respond : m.reply;
    action.mockResolvedValue({ ok: true, data: { id } });
    show(admin);
    send();
    await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
    expect(screen.getByRole('textbox')).toHaveValue('');
    const first = action.mock.calls[0]![1] as FormData;
    expect(first.get('requestId')).toBe(id);
    expect(first.get(admin ? 'adminResponse' : 'message')).toBe('Please help with my goal');
    expect(first.get('clientId')).toMatch(/^[a-f\d-]{36}$/);
    send('A second reply');
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect((action.mock.calls[1]![1] as FormData).get('clientId')).not.toBe(first.get('clientId'));
  },
);
it('retains the draft and retry token on failure', async () => {
  m.reply
    .mockResolvedValueOnce({ ok: false, error: { code: 'CONFLICT', message: 'Ticket changed' } })
    .mockResolvedValueOnce({ ok: true, data: { id } });
  show();
  send();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ticket changed'));
  expect(screen.getByRole('textbox')).toHaveValue('Please help with my goal');
  const first = m.reply.mock.calls[0]![1] as FormData;
  fireEvent.submit(screen.getByRole('textbox').closest('form')!);
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce());
  expect((m.reply.mock.calls[1]![1] as FormData).get('clientId')).toBe(first.get('clientId'));
});
it('retains the draft after a network failure', async () => {
  m.reply.mockRejectedValue(new Error('Disconnected'));
  show();
  send();
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(screen.getByRole('textbox')).toHaveValue('Please help with my goal');
  expect(m.refresh).not.toHaveBeenCalled();
});
it('disables the composer while a reply is being saved', async () => {
  let finish!: (value: unknown) => void;
  m.reply.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  show();
  send();
  await waitFor(() => expect(screen.getByRole('textbox')).toBeDisabled());
  expect(screen.getByRole('button')).toBeDisabled();
  await act(async () => finish({ ok: true, data: { id } }));
  expect(screen.getByRole('textbox')).toBeEnabled();
});
it('blocks requester composition on closed tickets while admins can reopen', () => {
  show(false, 'RESOLVED');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  cleanup();
  show(true, 'RESOLVED');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox')).toBeInTheDocument();
});
it('renders the French reply controls', () => {
  show(false, 'OPEN', 'fr');
  expect(screen.getByLabelText(french.support.replyLabel)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: french.support.sendReply })).toBeInTheDocument();
});
