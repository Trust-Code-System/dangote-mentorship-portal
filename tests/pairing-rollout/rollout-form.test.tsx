import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';

const actions = vi.hoisted(() => ({
  previewPairingImport: vi.fn(),
  importReviewedPairs: vi.fn(),
  reviewPairingBatch: vi.fn(),
  previewPairingRecipient: vi.fn(),
  sendPairingBatch: vi.fn(),
}));
vi.mock('@/features/pairing-rollout/actions', () => actions);
import { PairingRolloutForm } from '@/app/(admin)/admin/imports/pairings/rollout-form';

const preview = {
  sheet: 'New Pairs_MT',
  cohortId: 'cohort-one',
  fingerprint: 'hash',
  mentors: 1,
  mentees: 1,
  ignoredSheets: ['GT_Unpaired_Mentors'],
  issues: [] as string[],
  excludedPairs: [],
  pairs: [
    {
      pairId: 'MT-1',
      sourceRow: 5,
      mentor: { name: 'Mentor', email: 'mentor@example.com' },
      mentee: { name: 'Mentee', email: 'mentee@example.com' },
    },
  ],
  samples: [{ role: 'MENTOR', subject: 'Pairing', html: '<p>Sample</p>' }],
};
const props = {
  cohorts: [
    { id: 'cohort-one', name: 'First cohort' },
    { id: 'cohort-two', name: 'Second cohort' },
  ],
  batches: [{ id: 'batch', label: 'Previous import' }],
};
const recipient = {
  userId: 'person',
  name: 'Mentor',
  email: 'mentor@example.com',
  role: 'MENTOR',
  partners: [{ name: 'Mentee', email: 'mentee@example.com' }],
  matchIds: ['match'],
  deliveryId: 'delivery',
  status: 'pending',
};
beforeEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.clearAllMocks();
  actions.previewPairingImport.mockResolvedValue({ ok: true, data: preview });
  actions.importReviewedPairs.mockResolvedValue({
    ok: true,
    data: { batchId: 'batch', alreadyImported: false },
  });
  actions.reviewPairingBatch.mockResolvedValue({ ok: true, data: { recipients: [recipient] } });
  actions.previewPairingRecipient.mockResolvedValue({
    ok: true,
    data: { subject: 'Current pairing', html: '<p>Current sample</p>' },
  });
  actions.sendPairingBatch.mockResolvedValue({ ok: true, data: { accepted: 1, failed: 0 } });
});
async function choose(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}
async function upload() {
  await choose('Destination cohort', 'First cohort');
  fireEvent.change(screen.getByLabelText(/Matching workbook/), {
    target: { files: [new File(['workbook'], 'pairs.xlsx')] },
  });
  fireEvent.submit(
    screen.getByRole('button', { name: 'Preview pairs and emails' }).closest('form')!,
  );
  await screen.findByRole('region', { name: 'Workbook review' });
}
describe('pairing rollout review', () => {
  it('previews without importing or sending and requires pairing review before import', async () => {
    render(<PairingRolloutForm {...props} />);
    await upload();
    const submitted = actions.previewPairingImport.mock.calls[0]![0] as FormData;
    expect(submitted.get('cohortId')).toBe('cohort-one');
    expect(submitted.get('sheet')).toBe('New Pairs_MT');
    expect(actions.importReviewedPairs).not.toHaveBeenCalled();
    expect(actions.sendPairingBatch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Import reviewed pairs' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I reviewed the destination/));
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed pairs' }));
    await waitFor(() => expect(actions.importReviewedPairs).toHaveBeenCalledTimes(1));
    expect(actions.importReviewedPairs.mock.calls[0]![0].get('fingerprint')).toBe('hash');
    expect(actions.sendPairingBatch).not.toHaveBeenCalled();
  });
  it('blocks findings and invalidates the preview when the destination changes', async () => {
    actions.previewPairingImport.mockResolvedValueOnce({
      ok: true,
      data: { ...preview, issues: ['Missing email in row 5'] },
    });
    render(<PairingRolloutForm {...props} />);
    await upload();
    fireEvent.click(screen.getByLabelText(/I reviewed the destination/));
    expect(screen.getByRole('button', { name: 'Import reviewed pairs' })).toBeDisabled();
    await choose('Destination cohort', 'Second cohort');
    expect(screen.queryByRole('region', { name: 'Workbook review' })).not.toBeInTheDocument();
  });
  it('requires a current recipient preview and explicit send selection before dispatch', async () => {
    render(<PairingRolloutForm {...props} />);
    await choose('Resume a previous import', 'Previous import');
    const send = await screen.findByRole('button', { name: 'Send next 1 invitation emails' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I approve these recipient details/));
    expect(send).toBeDisabled();
    await choose('Preview an invitation using current account details', 'Mentor (mentor)');
    await screen.findByTitle('Selected recipient email preview');
    fireEvent.click(screen.getByLabelText(/I approve these recipient details/));
    fireEvent.click(send);
    await waitFor(() => expect(actions.sendPairingBatch).toHaveBeenCalledWith('batch'));
  });
});
