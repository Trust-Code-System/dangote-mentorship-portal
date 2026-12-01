import { getTranslations } from 'next-intl/server';
import type { AdminDashboard } from '@/features/dashboard/data';
import { MetricBand } from './metric-band';

export async function AdminSummary({ data }: { data: AdminDashboard }) {
  const t = await getTranslations('admin');
  return (
    <MetricBand
      items={[
        { href: '/admin/matching', label: t('tileParticipants'), value: data.participants },
        {
          href: '/admin/mentees',
          label: t('tileUnmatched'),
          value: data.unmatchedMentees + data.unmatchedMentors,
        },
        { href: '/admin/support', label: t('tileOpenSupport'), value: data.openSupport },
        {
          href: '/admin/insights',
          label: t('tileMatchRate'),
          value: `${data.matchRate}%`,
          progress: data.matchRate,
        },
      ]}
    />
  );
}
