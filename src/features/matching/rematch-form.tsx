'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { rematchParticipant } from './rematch-actions';

export function RematchForm({
  profileId,
  current,
  mentors,
  blocked = false,
}: {
  profileId: string;
  current: { id: string; name: string | null } | null;
  mentors: { userId: string; fullName: string }[];
  blocked?: boolean;
}) {
  const t = useTranslations('adminManagement');
  const common = useTranslations('common');
  const router = useRouter();
  const [mentorId, setMentorId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  return (
    <form
      className="workspace-section max-w-2xl space-y-5 p-5 sm:p-7"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setError('');
        startTransition(async () => {
          const result = await rematchParticipant(form);
          if (!result.ok) {
            setError(result.error.message);
            return;
          }
          router.push(`/admin/mentees/${profileId}`);
          router.refresh();
        });
      }}
    >
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="expectedMatchId" value={current?.id ?? ''} />
      <p className="text-body">
        <span className="text-ink-2">{t('currentMentor')}: </span>
        {current?.name ?? t('unassigned')}
      </p>
      <p className="text-small text-ink-2">{t('rematchHint')}</p>
      {blocked && (
        <p role="alert" className="text-risk">
          {t('conflictingPairs')}
        </p>
      )}
      <fieldset disabled={pending || blocked} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="replacement-mentor">{t('newMentor')}</Label>
          <Select
            name="mentorId"
            required
            value={mentorId}
            onValueChange={(value) => {
              setMentorId(value);
              setConfirmed(false);
            }}
            disabled={pending || blocked || mentors.length === 0}
          >
            <SelectTrigger id="replacement-mentor">
              <SelectValue placeholder={t('chooseMentor')} />
            </SelectTrigger>
            <SelectContent>
              {mentors.map((mentor) => (
                <SelectItem key={mentor.userId} value={mentor.userId}>
                  {mentor.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mentors.length === 0 && <p className="text-small text-ink-3">{t('noMentors')}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="rematch-reason">{t('reason')}</Label>
          <Textarea
            name="reason"
            id="rematch-reason"
            required
            minLength={5}
            maxLength={500}
            rows={3}
            aria-describedby="rematch-reason-hint"
            onChange={() => setConfirmed(false)}
          />
          <p id="rematch-reason-hint" className="text-small text-ink-3">
            {t('reasonHint')}
          </p>
        </div>
        <label className="text-small flex items-start gap-3">
          <input
            type="checkbox"
            name="confirmed"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            required
            className="accent-green mt-1 size-4 shrink-0"
          />
          {t('confirmRematch')}
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="text-small text-risk">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending || blocked || !mentorId || !confirmed}>
          {pending ? t('saving') : t('rematch')}
        </Button>
        <Button asChild variant="outline">
          <Link href={`/admin/mentees/${profileId}`}>{common('cancel')}</Link>
        </Button>
      </div>
    </form>
  );
}
