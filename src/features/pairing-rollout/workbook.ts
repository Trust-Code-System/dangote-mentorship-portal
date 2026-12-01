import * as XLSX from 'xlsx';
import { z } from 'zod';

export const PAIRED_SHEETS = ['New Pairs_MT', 'New Pairs_GT'] as const;
export type PairedSheet = (typeof PAIRED_SHEETS)[number];
export interface PairPerson {
  sourceId: string;
  name: string;
  email: string;
  department: string;
  jobTitle: string;
  location: string;
}
export interface WorkbookPair {
  sourceRow: number;
  pairId: string;
  mentor: PairPerson;
  mentee: PairPerson;
  score: number | null;
}
export interface PairingWorkbook {
  sheet: PairedSheet;
  pairs: WorkbookPair[];
  issues: string[];
  ignoredSheets: string[];
  mentors: number;
  mentees: number;
  excludedPairs: Array<{
    sourceRow: number;
    pairId: string;
    mentorName: string;
    menteeName: string;
    reason: string;
  }>;
}

const header = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const cell = (value: unknown) => String(value ?? '').trim();

/** Only the two reviewed paired tabs are eligible; never fall back to the first tab. */
export function readPairingWorkbook(
  bytes: Uint8Array,
  sheet: PairedSheet,
  options: { excludeMissingEmails?: boolean } = {},
): PairingWorkbook {
  if (!PAIRED_SHEETS.includes(sheet)) throw new Error('Choose a supported paired worksheet.');
  const workbook = XLSX.read(bytes, { type: 'array', cellFormula: true });
  const selected = workbook.Sheets[sheet];
  if (!selected) throw new Error(`The workbook has no ${sheet} worksheet.`);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(selected, { header: 1, defval: '', raw: false });
  const headerIndex = rows.findIndex(
    (row) =>
      row.some((v) => header(v) === 'mentor email') &&
      row.some((v) => header(v) === 'mentee email'),
  );
  if (headerIndex < 0) throw new Error('Mentor Email and Mentee Email headers were not found.');
  const headers = (rows[headerIndex] ?? []).map(header);
  for (const required of [
    'mentor id',
    'mentor name',
    'mentor email',
    'mentee id',
    'mentee name',
    'mentee email',
  ]) {
    if (headers.filter((h) => h === required).length !== 1)
      throw new Error(`Expected exactly one ${required} column.`);
  }
  const issues: string[] = [];
  const pairs: WorkbookPair[] = [];
  const excludedPairs: PairingWorkbook['excludedPairs'] = [];
  const people = new Map<string, { role: string; sourceId: string; name: string }>();
  const sourceIds = new Map<string, string>();
  const mentees = new Set<string>();
  const pairIds = new Set<string>();
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const row = rows[index] ?? [];
    if (row.every((value) => !cell(value))) continue;
    const get = (...names: string[]) => {
      const column = names.map((name) => headers.indexOf(name)).find((i) => i >= 0);
      return column === undefined ? '' : cell(row[column]);
    };
    const sourceRow = index + 1;
    const problem = (message: string) => issues.push(`Row ${sourceRow}: ${message}`);
    // Do not treat HR comments or workbook instructions as executable policy.
    const decision = get('hr decision (approve / change / query)').toLowerCase();
    if (decision && decision !== 'approve')
      problem(`HR decision is "${decision}"; resolve it before importing.`);
    const person = (role: 'mentor' | 'mentee'): PairPerson => ({
      sourceId: get(`${role} id`),
      name: get(`${role} name`),
      email: get(`${role} email`).toLowerCase(),
      department: get(`${role} department`, `${role} dept (b2)`),
      jobTitle: get(`${role} position`),
      location: get(`${role} location`),
    });
    const mentor = person('mentor');
    const mentee = person('mentee');
    if (options.excludeMissingEmails && (!mentor.email || !mentee.email)) {
      excludedPairs.push({
        sourceRow,
        pairId: get('pair id', 'pair #'),
        mentorName: mentor.name,
        menteeName: mentee.name,
        reason: 'Missing participant email; held for follow-up.',
      });
      continue;
    }
    for (const [role, p] of [
      ['mentor', mentor],
      ['mentee', mentee],
    ] as const) {
      if (!p.name || p.name.length > 160) problem(`Provide a ${role} name of 1–160 characters.`);
      if (!p.sourceId || p.sourceId.length > 120)
        problem(`Provide a ${role} ID of 1–120 characters.`);
      if (p.email.length > 320 || !z.email().safeParse(p.email).success)
        problem(`Invalid ${role} email: ${p.email || '(blank)'}.`);
      const prior = people.get(p.email);
      if (
        prior &&
        (prior.role !== role ||
          prior.sourceId !== p.sourceId ||
          header(prior.name) !== header(p.name))
      ) {
        problem(`Conflicting identity or role for ${p.email}.`);
      }
      const priorEmail = sourceIds.get(`${role}:${p.sourceId}`);
      if (priorEmail && priorEmail !== p.email)
        problem(`${p.sourceId} is associated with multiple email addresses.`);
      people.set(p.email, { role, sourceId: p.sourceId, name: p.name });
      sourceIds.set(`${role}:${p.sourceId}`, p.email);
    }
    if (mentor.email === mentee.email) problem('A participant cannot be paired with themselves.');
    if (mentees.has(mentee.email)) problem(`Mentee ${mentee.email} appears in more than one pair.`);
    mentees.add(mentee.email);
    const pairId = get('pair id', 'pair #');
    if (!pairId || pairIds.has(pairId)) problem('Pair ID is missing or duplicated.');
    pairIds.add(pairId);
    const rawScore = get('match score (0-100)');
    const score = rawScore ? Number(rawScore) : null;
    if (score !== null && (!Number.isFinite(score) || score < 0 || score > 100))
      problem('Match score must be between 0 and 100.');
    // Formula-derived identities require review of an actual value export.
    for (const name of [
      'mentor id',
      'mentor name',
      'mentor email',
      'mentee id',
      'mentee name',
      'mentee email',
    ]) {
      const address = XLSX.utils.encode_cell({ r: index, c: headers.indexOf(name) });
      if (selected[address]?.f) problem(`${name} is a formula; replace it with a reviewed value.`);
    }
    pairs.push({ sourceRow, pairId, mentor, mentee, score });
  }
  if (!pairs.length) issues.push('The selected worksheet contains no pairs.');
  if (pairs.length > 1000) issues.push('Import at most 1,000 pairs at a time.');
  return {
    sheet,
    pairs,
    issues,
    ignoredSheets: workbook.SheetNames.filter((name) => name !== sheet),
    mentors: new Set(pairs.map((p) => p.mentor.email)).size,
    mentees: mentees.size,
    excludedPairs,
  };
}
