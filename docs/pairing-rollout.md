# Reviewed pairing imports

Open **Admin → Imports → Import assigned pairings** (`/admin/imports/pairings`) as a Super Admin.

1. Choose the destination cohort explicitly and select either `New Pairs_MT` or `New Pairs_GT`. Import each track separately. Only active/draft cohorts are available. The other paired tab and `GT_Unpaired_Mentors` are excluded from that import.
2. Upload the reviewed `.xlsx` (up to 4 MB) and preview. MT title rows and both sets of column headings are supported. Review every pair, destination, exclusion, and email sample. A blank HR decision is permitted for the supplied final reviewed workbook; an explicit Change/Query decision blocks import.
3. Resolve missing/invalid emails, conflicting identities, duplicate mentees, formulas in identity columns, or other findings. The optional **Hold pairs with a missing email** selection excludes the entire affected pair and lists it for follow-up. It never invents an email. Keep the original workbook and fix it when the verified address becomes available.
4. Approve the reviewed pairings and import. This creates missing users, role grants, profiles, and admin-approved matches in one transaction. It sends no email. Existing profiles, passwords, and accepted matches are preserved. Existing profile ownership in another cohort, disabled/archived users or grants, rejected pair history, and conflicting approved partners block the entire import.
5. Review invitations using the current account details. Select a recipient to preview the actual message with an inactive sample link. Approve the recipients/content, then send the next group of up to five. Repeat to continue. A mentor with multiple mentees receives one email listing all partners in that import. Resume an import from this page after a reload.

Each live email has a random, personal, single-use invitation link, valid for 14 days. Only its hash is stored. The recipient chooses their password and is signed in automatically; later visits use their registered email/password. Invitations are rejected if their account has since been disabled. Token acceptance uses an atomic pending-token claim to prevent concurrent reuse.

`AUTH_URL` must be the public portal origin (HTTPS in production). Configure `MAIL_PROVIDER` and its credentials using the existing mail transport settings. The log and misconfigured providers cannot send pairing invitations. Each send has one recipient, with no CC/BCC list.

Attempts are reserved durably before the email provider call. The reservation key is based on the cohort, recipient, role, and sorted match IDs, so reimporting the same pairs does not send duplicates. Provider acceptance is separate from inbox receipt. Failed/unknown attempts and stale reservations remain visible and are never automatically retried. Dispatch stops on the first provider error. Check provider logs and the invitation audit before any manual recovery; create a replacement invitation through the existing invite administration only after checking the outcome. The system does not automatically revoke a possibly delivered invitation.

The manifest and delivery status use existing audit records (`pairing.imported`, `pairing.email_attempted`); no database migration is required. Raw invitation tokens and message bodies are not written to those records. If a new partner is added in a later import, that represents a new recipient/partner set and can generate another email.

## Offline review

No database or mail provider is needed to validate the source and render HTML/plain-text samples:

```powershell
npm run pairings:preview -- 'C:\path\matching.xlsx' 'C:\path\review-output'
# Explicitly hold incomplete pairs, with exclusions recorded in the summary:
npm run pairings:preview -- 'C:\path\matching.xlsx' 'C:\path\review-output' --exclude-missing-emails
```

The command writes MT/GT mentor and mentee samples plus `review-summary.json`. These contain personal data from the workbook; keep the output outside version control. Sample access URLs are inactive. The command never loads database credentials or sends messages.

Before production use, verify the import against a staging database with the intended destination cohorts, then test invitation activation and delivery with an explicitly approved test account. Offline/unit checks cannot verify the live database or mailbox. Deploying this change and importing/sending production data are separate operations.
