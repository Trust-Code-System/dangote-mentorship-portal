// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '../../messages/en.json';
import fr from '../../messages/fr.json';
const m = vi.hoisted(() => ({
  user: vi.fn(),
  guard: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
  flag: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
  pairing: vi.fn(),
  locale: 'en',
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/rbac', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/rbac')),
  requireUser: m.user,
}));
vi.mock('@/features/assessments/guard', () => ({ requirePortalAccess: m.guard }));
vi.mock('@/lib/db/prisma', () => ({
  prisma: { goal: { findUnique: m.find, update: m.update }, featureFlag: { findFirst: m.flag } },
}));
vi.mock('@/lib/audit/audit', () => ({ writeAuditLog: m.audit }));
vi.mock('@/lib/notifications/notify', () => ({ notify: m.notify }));
vi.mock('@/features/goals/data', () => ({ getMenteePairing: m.pairing, isMentorOfGoal: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/features/journey/revalidate', () => ({ revalidateMentorshipProgress: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getLocale: async () => m.locale,
  getTranslations: async () =>
    createTranslator({
      locale: m.locale,
      messages: m.locale === 'fr' ? fr : en,
      namespace: 'goals',
    }),
}));
import { submitGoal } from '@/features/goals/actions';
const id = 'c000000000000000000000001';
const details = {
  support: ['Coaching and guidance'],
  commitment: 'Review milestones',
  reviewFrequency: 'At each mentorship meeting',
  nextReviewDate: '',
  accepted: true,
  signedDate: '2026-12-16',
};
const goal = {
  id,
  cohortId: 'cohort',
  menteeId: 'mentee',
  deletedAt: null,
  status: 'DRAFT',
  title: 'Improve delivery',
  learningActivity: 'Review milestones',
  successMeasure: 'Complete milestones',
  endDate: new Date('2027-02-01'),
  settingDetails: details,
};
function form() {
  const f = new FormData();
  f.set('goalId', id);
  return f;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.locale = 'en';
  m.user.mockResolvedValue({ id: 'mentee', name: 'Test mentee', roles: ['MENTEE'] });
  m.find.mockResolvedValue(goal);
  m.flag.mockResolvedValue({ id: 'flag' });
  m.pairing.mockResolvedValue({ mentorId: 'mentor', cohortId: 'cohort' });
});
it('returns the exact missing field and never submits or notifies for an incomplete goal', async () => {
  const result = await submitGoal(form());
  expect(result).toMatchObject({
    ok: false,
    error: {
      code: 'VALIDATION',
      fieldErrors: { 'settingDetails.nextReviewDate': ['Next review date is required.'] },
    },
  });
  if (!result.ok)
    expect(Object.keys(result.error.fieldErrors!)).toEqual(['settingDetails.nextReviewDate']);
  expect(m.update).not.toHaveBeenCalled();
  expect(m.audit).not.toHaveBeenCalled();
  expect(m.notify).not.toHaveBeenCalled();
});
it('localizes the field-specific error in French', async () => {
  m.locale = 'fr';
  const result = await submitGoal(form());
  expect(result).toMatchObject({
    ok: false,
    error: {
      fieldErrors: {
        'settingDetails.nextReviewDate': ['Le champ « Date du prochain bilan » est obligatoire.'],
      },
    },
  });
});
it.each(['DRAFT', 'REJECTED'])(
  'submits a corrected %s goal and alerts its paired mentor',
  async (status) => {
    m.find.mockResolvedValue({
      ...goal,
      status,
      settingDetails: { ...details, nextReviewDate: '2027-01-10' },
    });
    expect(await submitGoal(form())).toEqual({ ok: true, data: { id } });
    expect(m.update).toHaveBeenCalledWith({
      where: { id },
      data: { status: 'SUBMITTED', stage: 'DRAFTED' },
    });
    expect(m.notify).toHaveBeenCalledOnce();
  },
);
it('preserves the original flow for cohorts without the extended form', async () => {
  m.flag.mockResolvedValue(null);
  expect((await submitGoal(form())).ok).toBe(true);
});
it('does not expose another mentee’s missing fields', async () => {
  m.user.mockResolvedValue({ id: 'other', roles: ['MENTEE'] });
  expect(await submitGoal(form())).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  expect(m.flag).not.toHaveBeenCalled();
  expect(m.update).not.toHaveBeenCalled();
});
