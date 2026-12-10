// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  guard: vi.fn(),
  transaction: vi.fn(),
  find: vi.fn(),
  remove: vi.fn(),
  clearDraft: vi.fn(),
  audit: vi.fn(),
  revalidate: vi.fn(),
  progress: vi.fn(),
  report: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/rbac', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/rbac')),
  requireUser: m.user,
}));
vi.mock('@/features/assessments/guard', () => ({ requirePortalAccess: m.guard }));
vi.mock('@/lib/db/prisma', () => ({ prisma: { $transaction: m.transaction } }));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: m.audit }));
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }));
vi.mock('@/features/journey/revalidate', () => ({ revalidateMentorshipProgress: m.progress }));
vi.mock('@/lib/observability/report', () => ({ reportError: m.report }));

import { deleteGoalDraft } from '@/features/goals/actions';
import { ForbiddenError, UnauthenticatedError } from '@/lib/auth/rbac';

const goalId = 'cmxhaykzh002flb08ruw2rn4p';
const goal = {
  id: goalId,
  cohortId: 'cohort',
  menteeId: 'mentee',
  status: 'DRAFT',
  deletedAt: null,
  updatedAt: new Date('2026-12-10T00:00:00.000Z'),
  _count: { evidenceFiles: 0 },
};
const tx = {
  goal: { findUnique: m.find, deleteMany: m.remove },
  formDraft: { deleteMany: m.clearDraft },
};
function form(confirmed = true) {
  const data = new FormData();
  data.set('goalId', goalId);
  data.set('expectedUpdatedAt', goal.updatedAt.toISOString());
  if (confirmed) data.set('confirmed', 'true');
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: 'mentee', roles: ['MENTEE'] });
  m.transaction.mockImplementation(async (fn: (client: typeof tx) => unknown) => fn(tx));
  m.find.mockResolvedValue(goal);
  m.remove.mockResolvedValue({ count: 1 });
  m.clearDraft.mockResolvedValue({ count: 1 });
});

it('permanently deletes only the owned draft, clears only its saved edits and audits in the transaction', async () => {
  expect(await deleteGoalDraft(form())).toEqual({ ok: true, data: { id: goalId } });
  expect(m.remove).toHaveBeenCalledWith({
    where: {
      id: goalId,
      menteeId: 'mentee',
      status: 'DRAFT',
      deletedAt: null,
      updatedAt: goal.updatedAt,
      evidenceFiles: { none: {} },
    },
  });
  expect(m.clearDraft).toHaveBeenCalledWith({
    where: { userId: 'mentee', formKey: `goal:${goalId}` },
  });
  expect(m.audit).toHaveBeenCalledWith(
    {
      actorId: 'mentee',
      cohortId: 'cohort',
      action: 'goal.draft_deleted',
      entityType: 'Goal',
      entityId: goalId,
      metadata: { permanent: true },
    },
    tx,
  );
  expect(m.revalidate).toHaveBeenCalledWith('/goals');
  expect(m.progress).toHaveBeenCalledOnce();
});

it('requires authentication before looking up any goal', async () => {
  m.user.mockRejectedValue(new UnauthenticatedError());
  expect(await deleteGoalDraft(form())).toMatchObject({
    ok: false,
    error: { code: 'UNAUTHENTICATED' },
  });
  expect(m.transaction).not.toHaveBeenCalled();
});

it.each([['MENTOR'], ['SUPER_ADMIN'], []])(
  'rejects callers without a mentee role (%j)',
  async (...roles) => {
    m.user.mockResolvedValue({ id: 'mentee', roles });
    expect(await deleteGoalDraft(form())).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(m.transaction).not.toHaveBeenCalled();
  },
);

it('keeps assessment access enforcement on the server', async () => {
  m.guard.mockRejectedValue(new ForbiddenError('Assessment required.'));
  expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  expect(m.transaction).not.toHaveBeenCalled();
});

it('requires explicit confirmation', async () => {
  expect(await deleteGoalDraft(form(false))).toMatchObject({
    ok: false,
    error: { code: 'VALIDATION' },
  });
  expect(m.transaction).not.toHaveBeenCalled();
});

it('validates the goal identifier', async () => {
  const data = form();
  data.set('goalId', 'invalid');
  expect(await deleteGoalDraft(data)).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  expect(m.transaction).not.toHaveBeenCalled();
});

it.each([null, { ...goal, menteeId: 'someone-else' }, { ...goal, deletedAt: new Date() }])(
  'does not expose or delete missing, foreign or archived drafts',
  async (record) => {
    m.find.mockResolvedValue(record);
    expect(await deleteGoalDraft(form())).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  },
);

it.each(['SUBMITTED', 'APPROVED', 'REJECTED', 'COMPLETED', 'ARCHIVED'])(
  'protects a goal with status %s',
  async (status) => {
    m.find.mockResolvedValue({ ...goal, status });
    expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.clearDraft).not.toHaveBeenCalled();
  },
);

it('protects legacy uploaded evidence from orphaning', async () => {
  m.find.mockResolvedValue({ ...goal, _count: { evidenceFiles: 1 } });
  expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  expect(m.remove).not.toHaveBeenCalled();
});

it('does not clear edits, audit or refresh if the goal was submitted concurrently', async () => {
  m.remove.mockResolvedValue({ count: 0 });
  expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  expect(m.clearDraft).not.toHaveBeenCalled();
  expect(m.audit).not.toHaveBeenCalled();
  expect(m.revalidate).not.toHaveBeenCalled();
});

it('protects newer edits when an old confirmation dialog is used', async () => {
  m.find.mockResolvedValue({ ...goal, updatedAt: new Date('2026-12-10T00:00:01.000Z') });
  expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.clearDraft).not.toHaveBeenCalled();
});

it('does not report success or revalidate if the transactional audit fails', async () => {
  m.audit.mockRejectedValue(new Error('Audit unavailable'));
  expect(await deleteGoalDraft(form())).toMatchObject({ ok: false, error: { code: 'UNKNOWN' } });
  expect(m.revalidate).not.toHaveBeenCalled();
  expect(m.report).toHaveBeenCalledOnce();
});
