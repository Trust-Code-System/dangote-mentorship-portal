// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({
  user: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  prior: vi.fn(),
  create: vi.fn(),
  legacy: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
  notifyMany: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/rbac', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/rbac')),
  requireUser: m.user,
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    $transaction: async (fn: (client: unknown) => unknown) =>
      fn({
        supportRequest: { findUnique: m.find, updateMany: m.update },
        supportMessage: { findUnique: m.prior, create: m.create, upsert: m.legacy },
      }),
  },
}));
vi.mock('@/lib/notifications/notify', () => ({ notify: m.notify, notifyMany: m.notifyMany }));
vi.mock('@/features/support/data', () => ({
  getAdminUserIds: async () => ['admin'],
  getRequesterCohortId: vi.fn(),
}));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: m.audit }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import { respondToSupportRequest, replyToSupportRequest } from '@/features/support/actions';
const id = 'c000000000000000000000001';
const request = {
  id,
  cohortId: 'cohort',
  requesterId: 'participant',
  reason: 'OTHER',
  status: 'OPEN',
  adminResponse: 'Previous response',
  handledById: 'former-admin',
  updatedAt: new Date('2026-12-11T12:00:00Z'),
  deletedAt: null,
  resolvedAt: null,
};
function form(body = 'A new response', status = 'OPEN') {
  const f = new FormData();
  for (const [key, value] of Object.entries({
    requestId: id,
    clientId: '7e48b83d-8fb9-4fb3-80fa-e29ba6ac9968',
    expectedStatus: 'OPEN',
    status,
    adminResponse: body,
    message: body,
  }))
    f.set(key, value);
  return f;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: 'admin', roles: ['SUPER_ADMIN'], adminCohortScope: 'ALL' });
  m.find.mockResolvedValue(request);
  m.update.mockResolvedValue({ count: 1 });
  m.prior.mockResolvedValue(null);
});
it('appends an admin reply without overwriting history and audits before notifying', async () => {
  expect((await respondToSupportRequest(form())).ok).toBe(true);
  expect(m.create.mock.calls[0]![0].data).toMatchObject({
    requestId: id,
    authorId: 'admin',
    isAdmin: true,
    body: 'A new response',
  });
  expect(m.update.mock.calls[0]![0].data).not.toHaveProperty('adminResponse');
  expect(m.legacy.mock.calls[0]![0].create).toMatchObject({
    body: 'Previous response',
    authorId: 'former-admin',
    legacy: true,
    createdAt: request.updatedAt,
  });
  expect(m.audit).toHaveBeenCalledOnce();
  expect(JSON.stringify(m.audit.mock.calls)).not.toContain('A new response');
  expect(m.notify).toHaveBeenCalledOnce();
});
it.each(['OPEN', 'IN_PROGRESS'])('allows requester replies while %s', async (status) => {
  m.user.mockResolvedValue({ id: 'participant', roles: ['MENTEE'] });
  m.find.mockResolvedValue({ ...request, status });
  expect((await replyToSupportRequest(form())).ok).toBe(true);
  expect(m.create.mock.calls[0]![0].data.isAdmin).toBe(false);
  expect(m.notifyMany).toHaveBeenCalledOnce();
});
it('blocks unrelated participants before mutation', async () => {
  m.user.mockResolvedValue({ id: 'other', roles: ['MENTEE'] });
  expect(await replyToSupportRequest(form())).toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' },
  });
  expect(m.update).not.toHaveBeenCalled();
});
it('enforces administrator cohort scope', async () => {
  m.user.mockResolvedValue({ id: 'admin', roles: ['SUPER_ADMIN'], adminCohortScope: ['other'] });
  expect(await respondToSupportRequest(form())).toMatchObject({
    ok: false,
    error: { code: 'FORBIDDEN' },
  });
  expect(m.update).not.toHaveBeenCalled();
});
it.each([null, { ...request, deletedAt: new Date() }])(
  'blocks missing or archived tickets',
  async (record) => {
    m.find.mockResolvedValue(record);
    expect((await respondToSupportRequest(form())).ok).toBe(false);
    expect(m.create).not.toHaveBeenCalled();
  },
);
it('blocks owner replies after closure', async () => {
  m.user.mockResolvedValue({ id: 'participant', roles: ['MENTEE'] });
  m.find.mockResolvedValue({ ...request, status: 'RESOLVED' });
  expect((await replyToSupportRequest(form())).ok).toBe(false);
  expect(m.update).not.toHaveBeenCalled();
});
it('blocks stale admin forms from accidentally reopening a closed ticket', async () => {
  m.find.mockResolvedValue({ ...request, status: 'RESOLVED' });
  expect((await respondToSupportRequest(form(''))).ok).toBe(false);
  expect(m.update).not.toHaveBeenCalled();
});
it('allows explicit reopening with no reply, then a subsequent reply', async () => {
  m.find.mockResolvedValue({ ...request, status: 'RESOLVED' });
  const f = form('');
  f.set('expectedStatus', 'RESOLVED');
  expect((await respondToSupportRequest(f)).ok).toBe(true);
  expect(m.update.mock.calls[0]![0].data).toMatchObject({ status: 'OPEN', resolvedAt: null });
  expect(m.create).not.toHaveBeenCalled();
});
it('saves a final response and closes atomically', async () => {
  expect((await respondToSupportRequest(form('Resolved now', 'RESOLVED'))).ok).toBe(true);
  expect(m.update.mock.calls[0]![0].data).toMatchObject({
    status: 'RESOLVED',
    resolvedAt: expect.any(Date),
  });
  expect(m.create).toHaveBeenCalledOnce();
});
it('does not duplicate a previously successful reply or notification', async () => {
  m.prior.mockResolvedValue({ authorId: 'admin', body: 'A new response' });
  expect((await respondToSupportRequest(form())).ok).toBe(true);
  expect(m.create).not.toHaveBeenCalled();
  expect(m.notify).not.toHaveBeenCalled();
});
it('refuses reuse of a reply token with different content', async () => {
  m.prior.mockResolvedValue({ authorId: 'admin', body: 'Different' });
  expect((await respondToSupportRequest(form())).ok).toBe(false);
  expect(m.update).not.toHaveBeenCalled();
});
it('appends nothing when concurrent closure wins', async () => {
  m.update.mockResolvedValue({ count: 0 });
  expect((await respondToSupportRequest(form())).ok).toBe(false);
  expect(m.create).not.toHaveBeenCalled();
  expect(m.audit).not.toHaveBeenCalled();
  expect(m.notify).not.toHaveBeenCalled();
});
it('does not repeat an unchanged status-only update', async () => {
  expect((await respondToSupportRequest(form(''))).ok).toBe(true);
  expect(m.update).not.toHaveBeenCalled();
});
it.each(['', '   ', 'x'.repeat(4001)])('validates participant reply content', async (body) => {
  expect((await replyToSupportRequest(form(body))).ok).toBe(false);
  expect(m.update).not.toHaveBeenCalled();
});
it('does not notify if the transaction audit fails', async () => {
  m.audit.mockRejectedValue(new Error('Audit failed'));
  expect((await respondToSupportRequest(form())).ok).toBe(false);
  expect(m.notify).not.toHaveBeenCalled();
});
