// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {
    auditLog: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    cohort: { findFirst: vi.fn() },
    match: { findMany: vi.fn() },
    invite: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  send: vi.fn(),
  transportId: 'smtp',
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/mail', () => ({
  getMailTransport: () => ({ id: mocks.transportId, send: mocks.send }),
}));
import {
  commitPairingWorkbook,
  loadPairingBatch,
  sendNextPairingEmails,
} from '@/features/pairing-rollout/service';

const mentor = {
  id: 'mentor',
  email: 'mentor@example.com',
  name: 'Mentor',
  isActive: true,
  deletedAt: null,
};
const mentee = (id: string) => ({
  id,
  email: `${id}@example.com`,
  name: id,
  isActive: true,
  deletedAt: null,
});
const deliveries = new Map<string, { id: string; metadata: unknown }>();
beforeEach(() => {
  vi.clearAllMocks();
  deliveries.clear();
  mocks.transportId = 'smtp';
  vi.stubEnv('AUTH_URL', 'https://portal.example.com');
  mocks.db.auditLog.findFirst.mockResolvedValue({
    id: 'batch',
    cohortId: 'cohort',
    metadata: { matchIds: ['match1', 'match2'], sheet: 'New Pairs_GT' },
  });
  mocks.db.cohort.findFirst.mockResolvedValue({ id: 'cohort' });
  mocks.db.match.findMany.mockResolvedValue([
    { id: 'match1', mentor, mentee: mentee('one') },
    { id: 'match2', mentor, mentee: mentee('two') },
  ]);
  mocks.db.auditLog.findMany.mockImplementation(async () => [...deliveries.values()]);
  mocks.db.auditLog.findUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => deliveries.get(where.id) ?? null,
  );
  mocks.db.auditLog.create.mockImplementation(
    async ({ data }: { data: { id: string; metadata: unknown } }) => {
      deliveries.set(data.id, data);
      return data;
    },
  );
  mocks.db.auditLog.update.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: { metadata: unknown } }) => {
      const value = { id: where.id, metadata: data.metadata };
      deliveries.set(where.id, value);
      return value;
    },
  );
  mocks.db.$transaction.mockImplementation(
    async (work: (tx: typeof mocks.db) => Promise<unknown>) => work(mocks.db),
  );
  mocks.send.mockResolvedValue(undefined);
});
describe('pairing import and dispatch', () => {
  it('groups multiple mentees into one mentor invitation and never repeats an attempted delivery', async () => {
    const batch = await loadPairingBatch('batch');
    expect(batch.recipients).toHaveLength(3);
    expect(batch.recipients.find((r) => r.userId === 'mentor')?.partners).toHaveLength(2);
    expect(await sendNextPairingEmails('batch', 'admin')).toEqual({ accepted: 3, failed: 0 });
    const mentorMessage = mocks.send.mock.calls.find(
      ([message]) => message.to === mentor.email,
    )?.[0];
    expect(mentorMessage.html).toContain('one@example.com');
    expect(mentorMessage.html).toContain('two@example.com');
    const tokenHashes = mocks.db.invite.create.mock.calls.map(([arg]) => arg.data.tokenHash);
    expect(new Set(tokenHashes).size).toBe(3);
    expect(tokenHashes.every((h) => /^[a-f0-9]{64}$/.test(h))).toBe(true);
    expect(JSON.stringify([...deliveries.values()])).not.toContain('/invite/');
    await sendNextPairingEmails('batch', 'admin');
    expect(mocks.send).toHaveBeenCalledTimes(3);
  });
  it('reserves before sending and stops on failure without retrying the uncertain recipient', async () => {
    mocks.send.mockImplementationOnce(async () => {
      expect(deliveries.size).toBe(1);
      throw new Error('timeout');
    });
    expect(await sendNextPairingEmails('batch', 'admin')).toEqual({ accepted: 0, failed: 1 });
    expect(
      (await loadPairingBatch('batch')).recipients.filter((r) => r.status === 'failed_or_unknown'),
    ).toHaveLength(1);
    await sendNextPairingEmails('batch', 'admin');
    expect(mocks.send).toHaveBeenCalledTimes(3);
  });
  it('retains the reservation if the provider accepts but saving the result fails', async () => {
    mocks.db.auditLog.update.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(sendNextPairingEmails('batch', 'admin')).rejects.toThrow();
    expect(
      (await loadPairingBatch('batch')).recipients.filter((r) => r.status === 'reserved'),
    ).toHaveLength(1);
    await sendNextPairingEmails('batch', 'admin');
    expect(mocks.send).toHaveBeenCalledTimes(3);
  });
  it('refuses a log provider and changed or disabled pairings before creating invitations', async () => {
    mocks.transportId = 'log';
    await expect(sendNextPairingEmails('batch', 'admin')).rejects.toThrow('real email provider');
    mocks.transportId = 'smtp';
    mocks.db.match.findMany.mockResolvedValueOnce([]);
    await expect(sendNextPairingEmails('batch', 'admin')).rejects.toThrow('changed');
    mocks.db.match.findMany.mockResolvedValueOnce([
      { id: 'match1', mentor: { ...mentor, isActive: false }, mentee: mentee('one') },
      { id: 'match2', mentor, mentee: mentee('two') },
    ]);
    await expect(sendNextPairingEmails('batch', 'admin')).rejects.toThrow('disabled');
    expect(mocks.db.invite.create).not.toHaveBeenCalled();
  });
  it('blocks workbook findings before any import mutation', async () => {
    await expect(
      commitPairingWorkbook({
        actorId: 'admin',
        cohortId: 'cohort',
        fingerprint: 'abc',
        workbook: {
          sheet: 'New Pairs_GT',
          pairs: [],
          issues: ['Missing email'],
          mentors: 0,
          mentees: 0,
          ignoredSheets: [],
          excludedPairs: [],
        },
      }),
    ).rejects.toThrow('Resolve all');
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
  });
  it('returns an existing import without touching its participants or resending', async () => {
    mocks.db.auditLog.findUnique.mockResolvedValueOnce({ id: 'existing' });
    expect(
      await commitPairingWorkbook({
        actorId: 'admin',
        cohortId: 'cohort',
        fingerprint: 'abc',
        workbook: {
          sheet: 'New Pairs_GT',
          pairs: [],
          issues: [],
          mentors: 0,
          mentees: 0,
          ignoredSheets: [],
          excludedPairs: [],
        },
      }),
    ).toMatchObject({ alreadyImported: true });
    expect(mocks.db.auditLog.create).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
