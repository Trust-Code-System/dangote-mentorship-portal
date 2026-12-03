// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  notify: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/rbac', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/rbac')),
  requireUser: mocks.user,
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: { supportRequest: { findUnique: mocks.find, update: mocks.update } },
}));
vi.mock('@/lib/notifications/notify', () => ({ notify: mocks.notify, notifyMany: vi.fn() }));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: mocks.audit }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import { respondToSupportRequest } from '@/features/support/actions';
const id = 'c000000000000000000000001';
function form(status = 'RESOLVED', response = '') {
  const f = new FormData();
  f.set('requestId', id);
  f.set('status', status);
  f.set('adminResponse', response);
  return f;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: 'admin', roles: ['SUPER_ADMIN'], adminCohortScope: 'ALL' });
  mocks.find.mockResolvedValue({
    id,
    cohortId: 'cohort',
    requesterId: 'participant',
    status: 'RESOLVED',
    adminResponse: 'Restored',
    deletedAt: null,
    resolvedAt: new Date(),
  });
  mocks.update.mockResolvedValue({ id });
});
describe('support response updates', () => {
  it('does not alert or write again when saving the same status and response', async () => {
    expect((await respondToSupportRequest(form('RESOLVED', 'Restored'))).ok).toBe(true);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it('retains an existing response when an unchanged form submits an empty response', async () => {
    expect((await respondToSupportRequest(form())).ok).toBe(true);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it('records a real change and alerts the requester once', async () => {
    expect((await respondToSupportRequest(form('RESOLVED', 'Updated instructions'))).ok).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          adminResponse: 'Updated instructions',
          status: 'RESOLVED',
        }),
      }),
    );
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
  it('rejects updates outside a programme admin cohort scope before mutation', async () => {
    mocks.user.mockResolvedValue({
      id: 'admin',
      roles: ['PROGRAMME_ADMIN'],
      adminCohortScope: ['other'],
    });
    const result = await respondToSupportRequest(form('OPEN'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FORBIDDEN');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
