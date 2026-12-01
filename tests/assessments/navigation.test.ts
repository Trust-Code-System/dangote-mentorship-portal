import { describe, expect, it, vi } from 'vitest';
import { RoleName } from '@prisma/client';
vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
import { buildAdminNavSections, buildParticipantNavSections } from '@/lib/nav/sections';

describe('quarterly assessment navigation', () => {
  for (const role of [RoleName.MENTOR, RoleName.MENTEE]) {
    it(`hides quarterly assessment for an opted-out ${role.toLowerCase()} while retaining reviews`, async () => {
      const items = (await buildParticipantNavSections([role], 0, 0, false)).flatMap(
        (section) => section.items,
      );
      expect(items.some((item) => item.href === '/assessment')).toBe(false);
      expect(items.some((item) => item.href === '/mid-term-review')).toBe(true);
      expect(items.some((item) => item.href === '/final-review')).toBe(true);
      expect(items.some((item) => item.href === '/monthly-form')).toBe(role === RoleName.MENTEE);
    });
  }
  it('retains quarterly navigation for cohorts that still use assessments', async () => {
    const items = (await buildParticipantNavSections([RoleName.MENTOR], 0, 0, true)).flatMap(
      (section) => section.items,
    );
    expect(items.some((item) => item.href === '/assessment')).toBe(true);
  });
  it('replaces the admin quarterly entry with monthly forms for opted-out streams', async () => {
    const items = (await buildAdminNavSections(0, [RoleName.SUPER_ADMIN], false)).flatMap(
      (section) => section.items,
    );
    expect(items.find((item) => item.href === '/admin/assessments?type=MONTHLY')).toMatchObject({
      label: 'monthlyForm.navLabel',
      icon: 'monthly',
    });
    expect(items.some((item) => item.label === 'assessments.adminTitle')).toBe(false);
  });
});
