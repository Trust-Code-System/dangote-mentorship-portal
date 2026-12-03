// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn(), send: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: { notification: { findMany: mocks.findMany, updateMany: mocks.updateMany } },
}));
vi.mock('@/lib/mail', () => ({ sendEmail: mocks.send }));
import { sendDailyDigests } from '@/lib/notifications/digest';
const notice = {
  id: 'one',
  userId: 'admin',
  type: 'support_received',
  title: 'New support request',
  body: 'A participant needs support.',
  link: '/admin/support',
  cohortId: 'cohort',
  cohort: { name: 'Stream' },
  user: { id: 'admin', email: 'admin@example.com', locale: 'EN' },
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('AUTH_URL', 'https://portal.example.com');
  mocks.findMany.mockResolvedValue([notice, { ...notice, id: 'two' }]);
  mocks.send.mockResolvedValue(undefined);
});
describe('daily digest delivery', () => {
  it('sends one branded email and marks both underlying events delivered', async () => {
    await expect(sendDailyDigests()).resolves.toEqual({ usersEmailed: 1, notificationsSent: 2 });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'admin@example.com',
        subject: 'Your mentorship digest (2)',
        html: expect.stringContaining('2 new support requests'),
        text: expect.stringContaining('https://portal.example.com/admin/support'),
      }),
    );
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['one', 'two'] } },
      data: { emailPending: false, emailedAt: expect.any(Date) },
    });
  });
  it('leaves the events pending when sending fails', async () => {
    mocks.send.mockRejectedValue(new Error('Provider unavailable'));
    await expect(sendDailyDigests()).rejects.toThrow('Provider unavailable');
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it('keeps recipients and languages separate', async () => {
    mocks.findMany.mockResolvedValue([
      notice,
      {
        ...notice,
        id: 'fr',
        userId: 'other',
        user: { id: 'other', email: 'other@example.com', locale: 'FR' },
      },
    ]);
    await expect(sendDailyDigests()).resolves.toEqual({ usersEmailed: 2, notificationsSent: 2 });
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'other@example.com',
        subject: 'Votre résumé de mentorat (1)',
        html: expect.stringContaining('1 nouvelle demande d’aide'),
      }),
    );
  });
  it('does nothing when there is no pending mail', async () => {
    mocks.findMany.mockResolvedValue([]);
    await expect(sendDailyDigests()).resolves.toEqual({ usersEmailed: 0, notificationsSent: 0 });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
