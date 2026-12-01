// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    invite: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    role: { findUniqueOrThrow: vi.fn() },
    userRole: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
  signIn: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-auth', () => ({ AuthError: class extends Error {} }));
vi.mock('@/lib/db/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/auth/auth', () => ({ signIn: mocks.signIn }));
vi.mock('@/lib/auth/password', () => ({ hashPassword: async () => 'password-hash' }));
vi.mock('@/lib/auth/rate-limit-shared', () => ({ checkRateLimit: async () => ({ ok: true }) }));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: mocks.audit }));
import { acceptInvite } from '@/app/(auth)/invite/[token]/actions';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.invite.findUnique.mockResolvedValue({
    id: 'invite',
    email: 'person@example.com',
    roleName: 'MENTEE',
    cohortId: 'cohort',
    status: 'PENDING',
    deletedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
  });
  mocks.db.user.findUnique.mockResolvedValue({ isActive: true, deletedAt: null });
  mocks.db.invite.updateMany.mockResolvedValue({ count: 1 });
  mocks.db.user.upsert.mockResolvedValue({ id: 'user' });
  mocks.db.role.findUniqueOrThrow.mockResolvedValue({ id: 'role' });
  mocks.db.userRole.findFirst.mockResolvedValue(null);
  mocks.db.$transaction.mockImplementation(
    async (work: (tx: typeof mocks.db) => Promise<unknown>) => work(mocks.db),
  );
});
const form = () => {
  const data = new FormData();
  data.set('name', 'Participant');
  data.set('password', 'NewPassword!123');
  return data;
};
describe('pairing invitation activation', () => {
  it('does not change credentials when another request already consumed or revoked the token', async () => {
    mocks.db.invite.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await acceptInvite('token', {}, form())).toEqual({ error: 'invalid' });
    expect(mocks.db.user.upsert).not.toHaveBeenCalled();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
  it('does not reactivate a disabled account using an outstanding invite', async () => {
    mocks.db.user.findUnique.mockResolvedValueOnce({ isActive: false, deletedAt: null });
    expect(await acceptInvite('token', {}, form())).toEqual({ error: 'invalid' });
    expect(mocks.db.invite.updateMany).not.toHaveBeenCalled();
    expect(mocks.db.user.upsert).not.toHaveBeenCalled();
  });
  it('claims a pending unexpired token before setting the password and signing in', async () => {
    expect(await acceptInvite('token', {}, form())).toEqual({});
    expect(mocks.db.invite.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PENDING',
          deletedAt: null,
          expiresAt: { gt: expect.any(Date) },
        }),
      }),
    );
    expect(mocks.db.invite.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.db.user.upsert.mock.invocationCallOrder[0]!,
    );
    expect(mocks.signIn).toHaveBeenCalledWith(
      'credentials',
      expect.objectContaining({ email: 'person@example.com', redirectTo: '/dashboard' }),
    );
  });
});
