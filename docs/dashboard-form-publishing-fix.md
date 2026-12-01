# Dashboard and form publishing repair — 1 December 2026

## Application changes

The admin overview now selects an authorised active cohort and uses that same cohort for totals, matching coverage, engagement and risk. Participants are distinct active people with current profiles, rather than two slots per accepted match. Approved workbook assignments count towards matching coverage without automatically accepting them on a participant's behalf.

The Forms Builder displays publishing and archive failures, explains how to publish each review, and preserves the selected cohort when creating or saving a form. An unchecked Active checkbox stays off; string `false` is no longer treated as true. Activation validates stored questions and the cohort's language requirements, and mutations invalidate participant form pages too.

The 2026/2027 setup now includes its quarterly-assessment opt-out and deactivates existing quarterly windows. Other cohorts keep their own policies.

## Production data operation

The owner explicitly approved importing the 260 usable pairs from the supplied `Mentor_Mentee Matching_November 24.2026 final reviewed updated.xlsx`: 31 MT and 229 GT, with 260 mentors and 260 mentees. GTP-225 is excluded because its mentee email is missing; `GT_Unpaired_Mentors` is excluded entirely. A conflicting 256-pair count in the supplied conversation was resolved by the owner's approval to use the 260 usable workbook pairs.

Both sheets were imported through the existing audited pairing service into the active 2026/2027 stream. Matches remain ADMIN_APPROVED; participant acceptance is not fabricated. No invitation or email-sending function was called.

Remaining test enrolments, sample matches, goals, sessions, agreements and drafts were soft-archived under audit record `demo-enrolments-cleanup-2026-12-01` (`production.demo_enrolments_archived`). The remaining Demo Mentor account was deactivated and soft-archived. The two stakeholder accounts, global administrator access and existing response history were preserved. The audit contains affected row IDs and the archive timestamp for recovery; restore only those rows whose deletion timestamp still matches that operation.

The two empty historical demo cohorts were archived and their 24 remaining active/gating assessment windows disabled under audit record `demo-cohorts-archive-2026-12-01`. Their previous cohort/window settings are retained in that audit. The real 2026/2027 stream remains active.

Read-only verification against production with the corrected dashboard code returned 520 participants, 260 assigned pairs, 100% matching coverage, and no unmatched mentors or mentees. All four role-specific mid-term/final forms and the monthly mentee form are active with valid schemas. Quarterly assessments are disabled for this stream. All activity totals are real; no sample activity was added to populate charts.

## Release

Local validation: all 814 unit/component tests, TypeScript and the production build passed. ESLint reports no errors and one pre-existing navigation warning in `src/app/global-error.tsx`. The local build completed without a configured runtime database, so its prerender log contains a handled missing-database notice; production settings and totals were checked separately using read-only queries. A CI-only browser regression covers activating/deactivating a review and the corresponding participant screen.

Production database operations are complete. Application changes require the normal protected GitHub pull request workflow and independent approval before merge/deployment. The existing production deployment continues to use the previous dashboard calculation until that release.
