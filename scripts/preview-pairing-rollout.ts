import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PAIRED_SHEETS, readPairingWorkbook } from '../src/features/pairing-rollout/workbook';
import { renderPairingEmail } from '../src/features/pairing-rollout/email';
import { INVITE_TTL_DAYS } from '../src/lib/auth/invite';
import { escapeHtml } from '../src/features/newsletters/template';

// Offline only: no database, credentials, invite generation, or mail transport.
const source = process.argv[2];
if (!source)
  throw new Error('Usage: npm run pairings:preview -- <workbook.xlsx> [output-directory]');
const output = resolve(process.argv[3] ?? '.codex-tmp/pairing-review');
await mkdir(output, { recursive: true });
const bytes = await readFile(resolve(source));
const summary = [];
for (const sheet of PAIRED_SHEETS) {
  const workbook = readPairingWorkbook(bytes, sheet, {
    excludeMissingEmails: process.argv.includes('--exclude-missing-emails'),
  });
  const first = workbook.pairs[0];
  const portalUrl = 'https://kennedia.blakmoh.com';
  if (first) {
    for (const role of ['MENTOR', 'MENTEE'] as const) {
      const person = role === 'MENTOR' ? first.mentor : first.mentee;
      const partners =
        role === 'MENTOR'
          ? workbook.pairs
              .filter((p) => p.mentor.email === person.email)
              .map((p) => ({ name: p.mentee.name, email: p.mentee.email }))
          : [{ name: first.mentor.name, email: first.mentor.email }];
      const message = renderPairingEmail({
        recipientName: person.name,
        role,
        partners,
        portalUrl,
        accessUrl: `${portalUrl}/invite/preview-only`,
        expiresInDays: INVITE_TTL_DAYS,
      });
      const name = `${sheet.endsWith('_MT') ? 'mt' : 'gt'}-${role.toLowerCase()}-sample`;
      await writeFile(resolve(output, `${name}.html`), message.html, 'utf8');
      await writeFile(
        resolve(output, `${name}.txt`),
        `Subject: ${message.subject}\n\n${message.text}`,
        'utf8',
      );
    }
  }
  summary.push({
    sheet,
    pairs: workbook.pairs.length,
    mentors: workbook.mentors,
    mentees: workbook.mentees,
    recipients: workbook.mentors + workbook.mentees,
    issues: workbook.issues,
    ignoredSheets: workbook.ignoredSheets,
    excludedPairs: workbook.excludedPairs,
  });
}
await writeFile(resolve(output, 'review-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
const sections = summary
  .map((s) => {
    const track = s.sheet.endsWith('_MT') ? 'mt' : 'gt';
    return `<section><h2>${escapeHtml(s.sheet)}</h2><p>${s.pairs} included pairs · ${s.recipients} intended recipients</p><p><a href="${track}-mentor-sample.html">Review mentor email</a> &nbsp; <a href="${track}-mentee-sample.html">Review mentee email</a></p>${s.excludedPairs.length ? `<h3>Held for follow-up</h3><ul>${s.excludedPairs.map((p) => `<li>Row ${p.sourceRow}, ${escapeHtml(p.pairId)}: ${escapeHtml(p.mentorName)} / ${escapeHtml(p.menteeName)}. ${escapeHtml(p.reason)}</li>`).join('')}</ul>` : ''}${s.issues.length ? `<h3>Resolve before importing</h3><ul>${s.issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join('')}</ul>` : '<p>Included rows have no validation findings.</p>'}</section>`;
  })
  .join('');
await writeFile(
  resolve(output, 'index.html'),
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pairing email review</title><style>body{margin:0;background:#f4f6f8;color:#17251c;font:16px/1.6 Arial,sans-serif}main{max-width:850px;margin:auto;padding:32px 20px}h1{line-height:1.2}section{background:white;border:1px solid #dbe3dd;border-radius:10px;padding:22px;margin:24px 0}h2{font-size:21px;margin-top:0}h3{font-size:16px}a{color:#0b7a12}li{margin:8px 0}.note{color:#536459}</style></head><body><main><p class="note">Dangote Group Mentorship Programme · Phase Two</p><h1>Pairing email review</h1><p>Review the mentor and mentee HTML samples below. Each includes assigned partner details and password setup instructions. Sample access links are inactive.</p><p class="note">No live accounts or invitations were created and no emails were sent. GT_Unpaired_Mentors is excluded.</p>${sections}<p><a href="review-summary.json">View validation details</a></p></main></body></html>`,
  'utf8',
);
console.info(JSON.stringify({ output, summary }, null, 2));
if (summary.some((s) => s.issues.length > 0)) process.exitCode = 1;
