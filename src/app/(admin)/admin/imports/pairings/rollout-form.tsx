'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  previewPairingImport,
  previewPairingRecipient,
  importReviewedPairs,
  reviewPairingBatch,
  sendPairingBatch,
} from '@/features/pairing-rollout/actions';
import type { PairingRecipient } from '@/features/pairing-rollout/service';

type PreviewResult = Awaited<ReturnType<typeof previewPairingImport>>;
type Preview = Extract<PreviewResult, { ok: true }>['data'];
const deliveryLabel = {
  pending: 'Not attempted',
  reserved: 'Reserved — verify outcome',
  provider_accepted: 'Accepted by provider',
  failed_or_unknown: 'Failed or unknown — review required',
};

export function PairingRolloutForm({
  cohorts,
  batches,
}: {
  cohorts: Array<{ id: string; name: string }>;
  batches: Array<{ id: string; label: string }>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [batchId, setBatchId] = useState('');
  const [cohortId, setCohortId] = useState('');
  const [sheet, setSheet] = useState('New Pairs_MT');
  const [recipientId, setRecipientId] = useState('');
  const [recipients, setRecipients] = useState<PairingRecipient[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [approved, setApproved] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [recipientSample, setRecipientSample] = useState<{ subject: string; html: string } | null>(
    null,
  );

  function invalidatePreview() {
    setPreview(null);
    setApproved(false);
    setRecipients(null);
    setConfirmed(false);
    setRecipientSample(null);
    setRecipientId('');
  }

  async function work(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch {
      setError(
        'The request could not be completed. Review the current status before trying again.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function refreshBatch(id: string) {
    const result = await reviewPairingBatch(id);
    if (!result.ok) {
      setRecipients(null);
      setError(result.error.message);
      return;
    }
    setBatchId(id);
    setRecipients(result.data.recipients);
  }
  async function previewFile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await work(async () => {
      setPreview(null);
      setRecipients(null);
      setApproved(false);
      setConfirmed(false);
      setRecipientSample(null);
      const result = await previewPairingImport(data);
      if (!result.ok) return setError(result.error.message);
      setPreview(result.data);
    });
  }
  async function importPairs() {
    if (!form.current || !preview || !approved) return;
    const data = new FormData(form.current);
    data.set('fingerprint', preview.fingerprint);
    await work(async () => {
      const result = await importReviewedPairs(data);
      if (!result.ok) return setError(result.error.message);
      setNotice(
        result.data.alreadyImported
          ? 'This workbook was already imported. The existing email status is shown below.'
          : 'Pairings imported. No emails have been sent.',
      );
      setRecipientSample(null);
      setConfirmed(false);
      await refreshBatch(result.data.batchId);
    });
  }
  async function sendNext() {
    if (!batchId || !confirmed) return;
    await work(async () => {
      const result = await sendPairingBatch(batchId);
      if (!result.ok) setError(result.error.message);
      else
        setNotice(
          `${result.data.accepted} email(s) accepted by the provider. ${result.data.failed} failed or had an unknown outcome.`,
        );
      await refreshBatch(batchId);
    });
  }
  const pending = recipients?.filter((r) => r.status === 'pending').length ?? 0;
  return (
    <div className="space-y-6">
      <form
        ref={form}
        onSubmit={(e) => void previewFile(e)}
        onChange={invalidatePreview}
        className="space-y-4 rounded-lg border p-5"
      >
        <h2 className="text-lg font-semibold">1. Preview the workbook</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="pairing-cohort">Destination cohort</Label>
            <Select
              disabled={busy}
              required
              name="cohortId"
              value={cohortId}
              onValueChange={(value) => {
                setCohortId(value);
                invalidatePreview();
              }}
            >
              <SelectTrigger id="pairing-cohort">
                <SelectValue placeholder="Choose a cohort" />
              </SelectTrigger>
              <SelectContent>
                {cohorts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pairing-sheet">Paired worksheet</Label>
            <Select
              disabled={busy}
              name="sheet"
              value={sheet}
              onValueChange={(value) => {
                setSheet(value);
                invalidatePreview();
              }}
            >
              <SelectTrigger id="pairing-sheet">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="New Pairs_MT">New Pairs_MT</SelectItem>
                <SelectItem value="New Pairs_GT">New Pairs_GT</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="pairing-file">Matching workbook (.xlsx, up to 4 MB)</Label>
          <Input
            disabled={busy}
            required
            type="file"
            name="file"
            id="pairing-file"
            accept=".xlsx"
          />
        </div>
        <p className="text-muted-foreground text-sm">
          Only the selected paired worksheet is imported. GT_Unpaired_Mentors is excluded.
        </p>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="excludeMissingEmails"
            disabled={busy}
            className="mt-1 size-4"
          />
          Hold pairs with a missing email for follow-up. Show excluded pairs in the review.
        </label>
        <Button type="submit" disabled={busy || cohorts.length === 0}>
          {busy ? 'Working…' : 'Preview pairs and emails'}
        </Button>
      </form>
      {error && (
        <p
          role="alert"
          className="border-destructive text-destructive rounded-md border p-4 text-sm"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md border p-4 text-sm">
          {notice}
        </p>
      )}
      {preview && (
        <section className="space-y-4 rounded-lg border p-5" aria-label="Workbook review">
          <h2 className="text-lg font-semibold">2. Review and import</h2>
          <p>
            {preview.pairs.length} pairs · {preview.mentors} mentors · {preview.mentees} mentees ·{' '}
            {preview.mentors + preview.mentees} invitation emails
          </p>
          <p className="text-muted-foreground text-sm">
            Destination: {cohorts.find((c) => c.id === preview.cohortId)?.name}. Worksheet:{' '}
            {preview.sheet}. Other worksheets excluded: {preview.ignoredSheets.join(', ') || 'none'}
            .
          </p>
          {preview.excludedPairs.length > 0 && (
            <div className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {preview.excludedPairs.length} pair(s) held for follow-up; these participants will
                not be imported or emailed from these rows.
              </p>
              <ul className="mt-2 list-disc pl-5">
                {preview.excludedPairs.map((p) => (
                  <li key={p.sourceRow}>
                    Row {p.sourceRow}, {p.pairId}: {p.mentorName} / {p.menteeName}. {p.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {preview.issues.length > 0 && (
            <div role="alert" className="text-destructive space-y-2 text-sm">
              <p>Resolve these findings in the workbook, then preview again:</p>
              <ul className="list-disc space-y-1 pl-5">
                {preview.issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Reviewed workbook pairs</caption>
              <thead>
                <tr className="border-b">
                  <th className="p-2">Pair / row</th>
                  <th className="p-2">Mentor</th>
                  <th className="p-2">Mentee</th>
                </tr>
              </thead>
              <tbody>
                {preview.pairs.map((p, i) => (
                  <tr className="border-b" key={i}>
                    <td className="p-2">
                      {p.pairId} / {p.sourceRow}
                    </td>
                    <td className="p-2">
                      {p.mentor.name}
                      <br />
                      <span className="text-muted-foreground break-all">{p.mentor.email}</span>
                    </td>
                    <td className="p-2">
                      {p.mentee.name}
                      <br />
                      <span className="text-muted-foreground break-all">{p.mentee.email}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-muted-foreground text-sm">
            Email samples use an inactive preview link. Personal, single-use links are created when
            sending.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            {preview.samples.map((sample) => (
              <details key={sample.role} className="rounded-md border p-3">
                <summary className="cursor-pointer font-medium">
                  {sample.role === 'MENTOR' ? 'Mentor' : 'Mentee'} HTML email sample
                </summary>
                <p className="my-3 text-sm">Subject: {sample.subject}</p>
                <iframe
                  title={`${sample.role} email preview`}
                  sandbox=""
                  srcDoc={sample.html}
                  className="h-[650px] w-full rounded-md border bg-white"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([sample.html], { type: 'text/html;charset=utf-8' }),
                    );
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${sample.role.toLowerCase()}-pairing-sample.html`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  Download HTML sample
                </Button>
              </details>
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={approved}
              disabled={busy}
              onChange={(e) => setApproved(e.target.checked)}
              className="mt-1 size-4"
            />
            I reviewed the destination cohort and pairings. Import these as admin-approved matches.
          </label>
          <Button
            disabled={busy || !approved || preview.issues.length > 0}
            onClick={() => void importPairs()}
          >
            Import reviewed pairs
          </Button>
        </section>
      )}
      <section className="space-y-4 rounded-lg border p-5">
        <h2 className="text-lg font-semibold">3. Review invitations</h2>
        {batches.length > 0 && (
          <div className="space-y-2">
            <Label htmlFor="pairing-batch">Resume a previous import</Label>
            <Select
              disabled={busy}
              value={batches.some((b) => b.id === batchId) ? batchId : ''}
              onValueChange={(id) => {
                setConfirmed(false);
                setRecipientSample(null);
                setRecipientId('');
                setRecipients(null);
                setBatchId(id);
                if (id) void work(() => refreshBatch(id));
              }}
            >
              <SelectTrigger id="pairing-batch">
                <SelectValue placeholder="Choose an import" />
              </SelectTrigger>
              <SelectContent>
                {batches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {!recipients ? (
          <p className="text-muted-foreground text-sm">
            Import a reviewed worksheet or select a previous import to review recipient status.
          </p>
        ) : (
          <>
            <p>
              {recipients.length} recipients · {pending} emails not attempted.
            </p>
            <p className="text-muted-foreground text-sm">
              Provider acceptance does not confirm inbox delivery. Reserved, failed, and unknown
              attempts require manual review and are not retried automatically.
            </p>
            <div className="space-y-2">
              <Label htmlFor="pairing-email-recipient">
                Preview an invitation using current account details
              </Label>
              <Select
                disabled={busy}
                value={recipientId}
                onValueChange={(userId) => {
                  setRecipientId(userId);
                  setRecipientSample(null);
                  setConfirmed(false);
                  if (userId)
                    void work(async () => {
                      const result = await previewPairingRecipient(batchId, userId);
                      if (result.ok) setRecipientSample(result.data);
                      else setError(result.error.message);
                    });
                }}
              >
                <SelectTrigger id="pairing-email-recipient">
                  <SelectValue placeholder="Choose a recipient to preview" />
                </SelectTrigger>
                <SelectContent>
                  {recipients.map((r) => (
                    <SelectItem key={r.userId} value={r.userId}>
                      {r.name} ({r.role.toLowerCase()})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {recipientSample && (
              <details open className="rounded-md border p-3">
                <summary className="font-medium">Invitation sample</summary>
                <p className="my-3 text-sm">Subject: {recipientSample.subject}</p>
                <iframe
                  title="Selected recipient email preview"
                  sandbox=""
                  srcDoc={recipientSample.html}
                  className="h-[650px] w-full rounded-md border bg-white"
                />
              </details>
            )}
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Pairing invitation recipients</caption>
                <thead>
                  <tr className="border-b">
                    <th className="p-2">Recipient</th>
                    <th className="p-2">Role / partners</th>
                    <th className="p-2">Email status</th>
                  </tr>
                </thead>
                <tbody>
                  {recipients.map((r) => (
                    <tr key={r.userId} className="border-b">
                      <td className="p-2">
                        {r.name}
                        <br />
                        <span className="text-muted-foreground break-all">{r.email}</span>
                      </td>
                      <td className="p-2">
                        {r.role === 'MENTOR' ? 'Mentor' : 'Mentee'}
                        <br />
                        {r.partners.map((p) => p.name).join(', ')}
                      </td>
                      <td className="p-2">{deliveryLabel[r.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-1 size-4"
              />
              I approve these recipient details and email content for sending.
            </label>
            <Button
              disabled={busy || !confirmed || !recipientSample || pending === 0}
              onClick={() => void sendNext()}
            >
              Send next {Math.min(5, pending)} invitation emails
            </Button>
          </>
        )}
      </section>
    </div>
  );
}
