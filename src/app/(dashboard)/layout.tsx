import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Language, RoleName } from '@prisma/client';
import { getCurrentUser, hasAnyRole } from '@/lib/auth/rbac';
import { ADMIN_ROLES } from '@/lib/auth/roles';
import { isMaintenanceMode } from '@/features/settings/maintenance';
import { getAssessmentGate, resolveParticipantCohortId } from '@/features/assessments/data';
import { quarterlyAssessmentsEnabled } from '@/features/assessments/policy';
import { adminQuarterlyAssessmentsEnabled } from '@/features/assessments/admin-navigation';
import { isAllowedWhileLocked } from '@/features/assessments/gate';
import { AssessmentGateBanner } from '@/features/assessments/gate-banner';
import { AppShell, type AppShellLabels } from '@/components/shell/app-shell';
import { buildAdminNavSections, buildParticipantNavSections } from '@/lib/nav/sections';
import { QuickActions, type QuickActionItem } from '@/components/quick-actions';
import { getViewerCohortLanguages } from '@/features/cohorts/language-data';
import type { AppLocale } from '@/i18n/config';
import { CohortLocaleGuard } from '@/components/cohort-locale-guard';
import { confidentialReviewCohorts } from '@/features/reviews/confidential';

// Quick Actions (§1.9) shown across the authenticated participant area. Items are
// filtered to what the user's role can actually do, shortest-path first.
function quickActionsFor(roles: RoleName[]): QuickActionItem[] {
  const items: QuickActionItem[] = [];
  const isMentor = roles.includes(RoleName.MENTOR);
  const isMentee = roles.includes(RoleName.MENTEE);

  if (isMentor || isMentee) {
    items.push({ labelKey: 'scheduleMeeting', href: '/meetings' });
  }
  if (isMentee) {
    items.push({ labelKey: 'addSessionLog', href: '/sessions' });
  }
  if (isMentee) {
    items.push({ labelKey: 'submitGoal', href: '/goals' });
  }
  if (isMentor || isMentee) {
    items.push({ labelKey: 'addReflection', href: isMentor ? '/sessions' : '/journal' });
    items.push({ labelKey: 'requestSupport', href: '/support' });
  }
  return items;
}

function initialsOf(name?: string | null, email?: string): string {
  const source = (name ?? email ?? '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const [a, b] = parts;
  if (a && b) return (a.charAt(0) + b.charAt(0)).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function roleLabelOf(role: RoleName): string {
  return role
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // Defense in depth: proxy already gates this group, but never trust the
  // edge alone (CLAUDE.md §3). Auth + maintenance stay on the critical path;
  // unread badges load in the client shell so navigations are not blocked on
  // notification/message counts.
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  if (!hasAnyRole(user, ADMIN_ROLES) && (await isMaintenanceMode())) {
    redirect('/maintenance');
  }

  // Quarterly assessment gate: a mentee whose assessment is overdue past its
  // grace window loses the portal until they submit it. Mutations are guarded
  // separately (features/assessments/guard.ts) so this is not the only line of
  // defence. Admins and mentors are never gated.
  const gate = await getAssessmentGate(user);
  if (gate.locked) {
    const pathname = (await headers()).get('x-pathname') ?? '';
    if (!isAllowedWhileLocked(pathname)) redirect('/assessment');
  }

  const isAdmin = hasAnyRole(user, ADMIN_ROLES);
  const [tNav, tShell, tCommon, viewerLanguages] = await Promise.all([
    getTranslations('nav'),
    getTranslations('shell'),
    getTranslations('common'),
    isAdmin ? Promise.resolve([Language.EN, Language.FR]) : getViewerCohortLanguages(user.id),
  ]);
  const availableLocales = viewerLanguages.map<AppLocale>((language) =>
    language === Language.FR ? 'fr' : 'en',
  );

  const participantCohort = isAdmin ? null : await resolveParticipantCohortId(user.id);
  const quarterlyEnabled = participantCohort
    ? await quarterlyAssessmentsEnabled(participantCohort)
    : true;
  // Badges start at 0; AppShell hydrates real counts via fetchShellBadges().
  const sections = isAdmin
    ? await buildAdminNavSections(0, user.roles, await adminQuarterlyAssessmentsEnabled(user))
    : await buildParticipantNavSections(user.roles, 0, 0, quarterlyEnabled);
  if ((await confidentialReviewCohorts(user.id)).length) {
    sections.push({
      label: 'Programme coordination',
      items: [
        { href: '/programme-concerns', label: 'Confidential review follow-up', icon: 'support' },
      ],
    });
  }

  const labels: AppShellLabels = {
    brand: tCommon('appShortName'),
    search: tShell('search'),
    notifications: tNav('notifications'),
    notificationsTitle: tNav('notifications'),
    seeAll: tShell('seeAllNotifications'),
    noNotifications: tShell('noNotifications'),
    signOut: tCommon('signOut'),
    openMenu: tShell('openMenu'),
    closeMenu: tShell('closeMenu'),
    collapse: tShell('collapse'),
    expand: tShell('expand'),
    more: tShell('more'),
    updating: tShell('updating'),
    navigating: tShell('navigating'),
  };

  return (
    <AppShell
      sections={sections}
      unread={0}
      loadBadges
      user={{
        name: user.name ?? user.email,
        roleLabel: user.roles.map(roleLabelOf).join(' · '),
        initials: initialsOf(user.name, user.email),
        imageUrl: user.image ? `/api/avatar/${user.id}` : null,
      }}
      labels={labels}
    >
      <CohortLocaleGuard availableLocales={availableLocales} />
      <AssessmentGateBanner gate={gate} />
      {children}
      <QuickActions items={quickActionsFor(user.roles)} />
    </AppShell>
  );
}
