import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  actor: vi.fn(),
  access: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  languages: vi.fn(),
  audit: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }));
vi.mock('@/lib/auth/rbac', () => ({
  requireRole: m.actor,
  assertCohortAccess: m.access,
  ForbiddenError: class extends Error {},
  UnauthenticatedError: class extends Error {},
}));
vi.mock('@/lib/observability/report', () => ({ reportError: vi.fn() }));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: m.audit }));
vi.mock('@/features/cohorts/language-data', () => ({
  getCohortLanguages: m.languages,
  asLanguageSource: (languages: string[]) => ({ languages }),
}));
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    cohort: { findFirst: vi.fn(async () => ({ id: 'cohort' })) },
    formDefinition: { findFirst: m.find, create: m.create, update: m.update },
  },
}));
import {
  createFormDefinition,
  updateFormDefinition,
  toggleFormDefinitionActive,
} from '@/features/forms/actions';
const id = 'cmwform000000000000000001';
const cohortId = 'cmwcohort00000000000000001';
const schema = {
  fields: [
    { id: 'q_one', labelEn: 'How is it going?', labelFr: '', type: 'short_text', required: true },
  ],
};
function form(values: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [key, value] of Object.entries({
    id,
    cohortId,
    type: 'MIDTERM',
    roleName: 'MENTEE',
    title: 'Mentee review',
    schema: JSON.stringify(schema),
    ...values,
  }))
    fd.set(key, value);
  return fd;
}
beforeEach(() => {
  vi.clearAllMocks();
  m.actor.mockResolvedValue({ id: 'admin' });
  m.languages.mockResolvedValue(['EN']);
  m.find.mockResolvedValue({ id, cohortId, isActive: false, schema });
  m.create.mockResolvedValue({ id });
  m.update.mockResolvedValue({ id });
});
it('publishes a valid review and invalidates participant pages as well as the catalogue', async () => {
  expect(await toggleFormDefinitionActive(form())).toEqual({
    ok: true,
    data: { id, isActive: true },
  });
  expect(m.access).toHaveBeenCalledWith({ id: 'admin' }, cohortId);
  expect(m.update).toHaveBeenCalledWith({ where: { id }, data: { isActive: true } });
  for (const path of [
    '/admin/forms',
    '/mid-term-review',
    '/final-review',
    '/monthly-form',
    '/assessment',
  ])
    expect(m.revalidate).toHaveBeenCalledWith(path);
});
it('refuses to publish invalid stored questions instead of serving an empty form', async () => {
  m.find.mockResolvedValue({ id, cohortId, isActive: false, schema: { fields: [] } });
  expect(await toggleFormDefinitionActive(form())).toMatchObject({
    ok: false,
    error: { code: 'VALIDATION' },
  });
  expect(m.update).not.toHaveBeenCalled();
});
it('enforces the cohort language requirement when activating a saved form', async () => {
  m.languages.mockResolvedValue(['EN', 'FR']);
  expect(await toggleFormDefinitionActive(form())).toMatchObject({
    ok: false,
    error: { code: 'VALIDATION' },
  });
  expect(m.update).not.toHaveBeenCalled();
});
it('allows unpublishing even when old questions are invalid', async () => {
  m.find.mockResolvedValue({ id, cohortId, isActive: true, schema: {} });
  expect(await toggleFormDefinitionActive(form())).toMatchObject({
    ok: true,
    data: { isActive: false },
  });
});
it('keeps an unchecked active checkbox off on creation and update', async () => {
  expect(await createFormDefinition(form())).toMatchObject({ ok: true });
  expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ isActive: false }) });
  expect(await updateFormDefinition(form())).toMatchObject({ ok: true });
  expect(m.update).toHaveBeenCalledWith({
    where: { id },
    data: expect.objectContaining({ isActive: false }),
  });
});
it('does not coerce the literal string false to true', async () => {
  expect(await createFormDefinition(form({ isActive: 'false' }))).toMatchObject({ ok: true });
  expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ isActive: false }) });
});
