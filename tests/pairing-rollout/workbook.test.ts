import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readPairingWorkbook } from '@/features/pairing-rollout/workbook';

const headers = [
  'Pair ID',
  'Mentor ID',
  'Mentor name',
  'Mentor email',
  'Mentee ID',
  'Mentee name',
  'Mentee email',
  'Match score (0-100)',
];
const row = [
  'GTP-1',
  'MO-1',
  'Mentor One',
  'Mentor@EXAMPLE.com',
  'ME-1',
  'Mentee One',
  'Mentee@example.com',
  80,
];
function bytes(rows: unknown[][], titleRows = false) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ...(titleRows ? [['Workbook title'], ['Notes'], []] : []),
      headers,
      ...rows,
    ]),
    'New Pairs_GT',
  );
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([['Email'], ['never-import@example.com']]),
    'GT_Unpaired_Mentors',
  );
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}
describe('reviewed pairing workbook', () => {
  it('locates headers below titles, normalizes emails, and excludes other tabs', () => {
    const parsed = readPairingWorkbook(bytes([row], true), 'New Pairs_GT');
    expect(parsed.pairs[0]).toMatchObject({
      sourceRow: 5,
      mentor: { email: 'mentor@example.com' },
      score: 80,
    });
    expect(parsed.issues).toEqual([]);
    expect(parsed.ignoredSheets).toEqual(['GT_Unpaired_Mentors']);
  });
  it('supports MT header spellings and absent scores without inventing a score', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        ['Title'],
        ['Notes'],
        [],
        ['Pair #', ...headers.slice(1, 7)],
        row.slice(0, 7),
      ]),
      'New Pairs_MT',
    );
    const parsed = readPairingWorkbook(
      XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
      'New Pairs_MT',
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.pairs[0]?.score).toBeNull();
  });
  it('allows one mentor to have several mentees and blocks duplicate mentees', () => {
    const second = ['GTP-2', ...row.slice(1, 4), 'ME-2', 'Mentee Two', 'two@example.com', 75];
    const parsed = readPairingWorkbook(bytes([row, second]), 'New Pairs_GT');
    expect([parsed.mentors, parsed.mentees, parsed.issues.length]).toEqual([1, 2, 0]);
    expect(readPairingWorkbook(bytes([row, [...row]]), 'New Pairs_GT').issues.join(' ')).toContain(
      'more than one pair',
    );
  });
  it('blocks missing emails by default, and holds the entire pair only when explicitly selected', () => {
    const missing = [...row];
    missing[6] = '';
    expect(readPairingWorkbook(bytes([missing]), 'New Pairs_GT').issues.join(' ')).toContain(
      'Invalid mentee email',
    );
    const held = readPairingWorkbook(
      bytes([missing, ['GTP-2', ...row.slice(1, 4), 'ME-2', 'Mentee Two', 'two@example.com', 75]]),
      'New Pairs_GT',
      { excludeMissingEmails: true },
    );
    expect(held.issues).toEqual([]);
    expect(held.pairs).toHaveLength(1);
    expect(held.excludedPairs[0]).toMatchObject({ sourceRow: 2, pairId: 'GTP-1' });
  });
  it('rejects identity conflicts, self-pairing, and malformed scores', () => {
    const conflicting = [
      'GTP-2',
      'MO-OTHER',
      'Different Person',
      row[3],
      'ME-2',
      'Mentee Two',
      'two@example.com',
      'NaN',
    ];
    expect(readPairingWorkbook(bytes([row, conflicting]), 'New Pairs_GT').issues.join(' ')).toMatch(
      /Conflicting identity.*Match score/s,
    );
    const self = [...row];
    self[6] = row[3]!;
    expect(readPairingWorkbook(bytes([self]), 'New Pairs_GT').issues.join(' ')).toContain(
      'themselves',
    );
  });
  it('never falls back to the unpaired worksheet or evaluates formulas', () => {
    expect(() => readPairingWorkbook(bytes([row]), 'GT_Unpaired_Mentors' as never)).toThrow(
      'supported',
    );
    const book = XLSX.read(bytes([row]));
    book.Sheets['New Pairs_GT']!['D2']!.f = '"mentor@example.com"';
    expect(
      readPairingWorkbook(
        XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
        'New Pairs_GT',
      ).issues.join(' '),
    ).toContain('is a formula');
  });
  it('holds unresolved HR decisions for review', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([
        [...headers, 'HR decision (Approve / Change / Query)'],
        [...row, 'Query'],
      ]),
      'New Pairs_GT',
    );
    expect(
      readPairingWorkbook(
        XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
        'New Pairs_GT',
      ).issues.join(' '),
    ).toContain('HR decision');
  });
});
