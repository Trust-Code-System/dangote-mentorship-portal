import 'server-only';
import { GoalStatus, Language, MatchStatus, TrainingStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

// Read model for the admin Insights page (§12 — language distribution, matched vs
// unmatched, training completion, goal pipeline). Pure aggregate counts over the
// live profile/goal tables; the charts that render these live client-side.

export interface LanguageSlice {
  language: Language;
  count: number;
}

export interface GroupedPair {
  /** "Mentors" / "Mentees" — the x-axis category. */
  group: 'mentors' | 'mentees';
  a: number; // matched / completed
  b: number; // unmatched / pending
}

export interface GoalStageCount {
  stage: 'submitted' | 'approved' | 'completed';
  count: number;
}

export interface AdminInsights {
  languages: LanguageSlice[];
  matching: GroupedPair[];
  training: GroupedPair[];
  goals: GoalStageCount[];
  total: number;
}

export async function getAdminInsights(cohortId: string): Promise<AdminInsights> {
  const activeUser = { isActive: true, deletedAt: null };
  const profileWhere = { cohortId, deletedAt: null, user: activeUser };
  // An approved assignment already occupies a matching slot. Count profiles,
  // not match rows, so a mentor with several mentees is counted only once.
  const committedMatch = {
    cohortId,
    deletedAt: null,
    status: { in: [MatchStatus.ADMIN_APPROVED, MatchStatus.ACCEPTED, MatchStatus.OVERRIDDEN] },
  };
  const goalWhere = { cohortId, deletedAt: null };
  const [
    mentorEn,
    mentorFr,
    menteeEn,
    menteeFr,
    mentorUnmatched,
    mentorTotal,
    menteeUnmatched,
    menteeTotal,
    mentorTrained,
    menteeTrained,
    goalsSubmitted,
    goalsApproved,
    goalsCompleted,
  ] = await Promise.all([
    prisma.mentorProfile.count({ where: { ...profileWhere, preferredLanguage: Language.EN } }),
    prisma.mentorProfile.count({ where: { ...profileWhere, preferredLanguage: Language.FR } }),
    prisma.menteeProfile.count({ where: { ...profileWhere, preferredLanguage: Language.EN } }),
    prisma.menteeProfile.count({ where: { ...profileWhere, preferredLanguage: Language.FR } }),
    prisma.mentorProfile.count({
      where: {
        ...profileWhere,
        user: { ...activeUser, mentorMatches: { none: { ...committedMatch, mentee: activeUser } } },
      },
    }),
    prisma.mentorProfile.count({ where: profileWhere }),
    prisma.menteeProfile.count({
      where: {
        ...profileWhere,
        user: { ...activeUser, menteeMatches: { none: { ...committedMatch, mentor: activeUser } } },
      },
    }),
    prisma.menteeProfile.count({ where: profileWhere }),
    prisma.mentorProfile.count({
      where: { ...profileWhere, trainingStatus: TrainingStatus.COMPLETED },
    }),
    prisma.menteeProfile.count({
      where: { ...profileWhere, trainingStatus: TrainingStatus.COMPLETED },
    }),
    prisma.goal.count({ where: { ...goalWhere, status: GoalStatus.SUBMITTED } }),
    prisma.goal.count({ where: { ...goalWhere, status: GoalStatus.APPROVED } }),
    prisma.goal.count({ where: { ...goalWhere, status: GoalStatus.COMPLETED } }),
  ]);

  return {
    languages: [
      { language: Language.EN, count: mentorEn + menteeEn },
      { language: Language.FR, count: mentorFr + menteeFr },
    ],
    matching: [
      { group: 'mentors', a: mentorTotal - mentorUnmatched, b: mentorUnmatched },
      { group: 'mentees', a: menteeTotal - menteeUnmatched, b: menteeUnmatched },
    ],
    training: [
      { group: 'mentors', a: mentorTrained, b: mentorTotal - mentorTrained },
      { group: 'mentees', a: menteeTrained, b: menteeTotal - menteeTrained },
    ],
    goals: [
      { stage: 'submitted', count: goalsSubmitted },
      { stage: 'approved', count: goalsApproved },
      { stage: 'completed', count: goalsCompleted },
    ],
    total: mentorTotal + menteeTotal,
  };
}
