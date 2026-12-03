// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  findMatch: vi.fn(),
  findAgreement: vi.fn(),
  createAgreement: vi.fn(),
  updateAgreement: vi.fn(),
  put: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/rbac', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/rbac')),
  requireUser: mocks.requireUser,
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    match: { findFirst: mocks.findMatch },
    agreement: {
      findFirst: mocks.findAgreement,
      create: mocks.createAgreement,
      update: mocks.updateAgreement,
    },
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: vi.fn() }));
vi.mock('@/lib/notifications/notify', () => ({ notify: mocks.notify }));
vi.mock('@/lib/storage', () => ({ getStorageProvider: () => ({ put: mocks.put }) }));
vi.mock('@/features/agreements/pdf', () => ({
  renderAgreementPdf: async () => new Uint8Array([1, 2, 3]),
}));
import { signAgreement } from '@/features/agreements/actions';
const cohortId = 'c000000000000000000000001';
const mentor = {
  id: 'mentor',
  name: 'ada@example.com',
  email: 'ada@example.com',
  mentorProfile: { fullName: 'Ada Example' },
};
function form(name = 'Ada Example', consent = true) {
  const f = new FormData();
  f.set('cohortId', cohortId);
  f.set('type', 'MENTORING');
  f.set('typedName', name);
  if (consent) f.set('consent', 'on');
  return f;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireUser.mockResolvedValue({ id: 'mentor' });
  mocks.findMatch.mockResolvedValue({
    cohortId,
    mentorId: 'mentor',
    menteeId: 'mentee',
    mentor,
    mentee: { id: 'mentee', name: 'Mentee', email: 'mentee@example.com' },
  });
  mocks.findAgreement.mockResolvedValue(null);
  mocks.createAgreement.mockResolvedValue({ id: 'agreement' });
});
describe('agreement signature validation', () => {
  it('accepts the verified profile name for an imported email placeholder and snapshots the deliberate typed signature', async () => {
    await expect(signAgreement(form())).resolves.toEqual({ ok: true, data: { id: 'agreement' } });
    expect(mocks.createAgreement).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          signedById: 'mentor',
          terms: expect.objectContaining({ signerName: 'Ada Example' }),
        }),
      }),
    );
    expect(mocks.findMatch).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ cohortId, status: 'ACCEPTED' }) }),
    );
  });
  it('still rejects an unrelated name without recording a signature', async () => {
    const result = await signAgreement(form('Someone Else'));
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'VALIDATION',
        fieldErrors: { typedName: [expect.stringContaining('Ada Example')] },
      },
    });
    expect(mocks.createAgreement).not.toHaveBeenCalled();
  });
  it('requires the participant’s explicit consent', async () => {
    await expect(signAgreement(form('Ada Example', false))).resolves.toMatchObject({
      ok: false,
      error: { code: 'VALIDATION' },
    });
    expect(mocks.createAgreement).not.toHaveBeenCalled();
  });
  it('cannot sign without an accepted pairing', async () => {
    mocks.findMatch.mockResolvedValue(null);
    await expect(signAgreement(form())).resolves.toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(mocks.createAgreement).not.toHaveBeenCalled();
  });
});
