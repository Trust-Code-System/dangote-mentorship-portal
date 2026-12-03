'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { updateParticipantProfile } from './admin-actions';

export function AdminProfileForm({
  kind,
  profileId,
  values,
}: {
  kind: 'mentor' | 'mentee';
  profileId: string;
  values: Record<string, string>;
}) {
  const t = useTranslations('profile');
  const d = useTranslations('profileDetail');
  const a = useTranslations('adminManagement');
  const common = useTranslations('common');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const back = `/admin/${kind}s/${profileId}`;
  const fields = [
    { name: 'fullName', label: t('name'), required: true },
    { name: 'email', label: t('email'), type: 'email', required: true },
    { name: 'phone', label: t('phone'), type: 'tel' },
    { name: 'department', label: t('department') },
    { name: 'jobTitle', label: t('jobTitle') },
    { name: 'location', label: t('location') },
    { name: 'personality', label: t('personality') },
    ...(kind === 'mentor'
      ? [
          { name: 'yearsExperience', label: t('yearsExperience'), type: 'number' },
          { name: 'currentRole', label: d('currentRole') },
          { name: 'availability', label: t('availability') },
        ]
      : [{ name: 'currentGrade', label: t('currentGrade') }]),
  ];
  const longFields = [
    { name: 'whyMentor', label: kind === 'mentor' ? d('whyMentor') : d('whyMentee') },
    { name: 'interests', label: t('interests'), max: 1000 },
    ...(kind === 'mentor'
      ? [
          { name: 'previousRoles', label: d('previousRoles') },
          { name: 'whatCanLearn', label: d('whatCanLearn') },
        ]
      : [
          { name: 'previousPositions', label: d('previousPositions') },
          { name: 'careerGoals', label: d('careerGoals') },
        ]),
  ];
  return (
    <form
      className="workspace-section max-w-4xl space-y-6 p-5 sm:p-7"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setError('');
        startTransition(async () => {
          const result = await updateParticipantProfile(form);
          if (!result.ok) {
            setError(result.error.message);
            return;
          }
          router.push(back);
          router.refresh();
        });
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="updatedAt" value={values.updatedAt} />
      <input type="hidden" name="userUpdatedAt" value={values.userUpdatedAt} />
      <p className="text-small text-ink-2">{a('editHint')}</p>
      <fieldset disabled={pending} className="grid gap-5 sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.name} className="min-w-0 space-y-2">
            <Label htmlFor={`admin-${field.name}`}>{field.label}</Label>
            <Input
              id={`admin-${field.name}`}
              name={field.name}
              defaultValue={values[field.name] ?? ''}
              type={field.type ?? 'text'}
              required={field.required}
              min={field.type === 'number' ? 0 : undefined}
              max={field.type === 'number' ? 60 : undefined}
              maxLength={
                field.name === 'email'
                  ? 254
                  : field.name === 'phone'
                    ? 40
                    : field.name === 'availability'
                      ? 500
                      : 120
              }
              aria-describedby={field.name === 'email' ? 'admin-email-hint' : undefined}
            />
            {field.name === 'email' && (
              <p id="admin-email-hint" className="text-small text-ink-3">
                {a('emailHint')}
              </p>
            )}
          </div>
        ))}
        {longFields.map((field) => (
          <div key={field.name} className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor={`admin-${field.name}`}>{field.label}</Label>
            <Textarea
              id={`admin-${field.name}`}
              name={field.name}
              defaultValue={values[field.name] ?? ''}
              maxLength={'max' in field ? field.max : 2000}
              rows={3}
            />
          </div>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-risk text-small">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? a('saving') : common('save')}
        </Button>
        <Button variant="outline" asChild>
          <Link href={back}>{common('cancel')}</Link>
        </Button>
      </div>
    </form>
  );
}
