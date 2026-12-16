import { getLocale, getTranslations } from 'next-intl/server';
import type { SupportRequestView } from './queue';

export async function SupportConversation({ request }: { request: SupportRequestView }) {
  const t = await getTranslations('support');
  const locale = await getLocale();
  const format = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
    timeZoneName: 'short',
  });
  const entries = [
    ...(request.message
      ? [
          {
            id: `${request.id}-initial`,
            body: request.message,
            isAdmin: false,
            legacy: false,
            createdAt: request.createdAt,
            author: { name: request.requesterName },
          },
        ]
      : []),
    ...(request.replies ?? []),
  ];
  return (
    <section aria-label={t('conversation')} className="space-y-3">
      <h3 className="font-medium">{t('conversation')}</h3>
      <ol className="space-y-3">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className={`rounded-lg border p-3 ${entry.isAdmin ? 'bg-green-soft/30' : 'bg-surface'}`}
          >
            <div className="text-ink-3 mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium">
                {entry.isAdmin
                  ? t('teamAuthor', { name: entry.author?.name ?? t('programmeTeam') })
                  : (request.requesterName ?? t('requesterAuthor'))}
              </span>
              <time dateTime={entry.createdAt.toISOString()}>{format.format(entry.createdAt)}</time>
            </div>
            {entry.legacy ? <p className="text-ink-3 mb-1 text-xs">{t('legacyResponse')}</p> : null}
            <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{entry.body}</p>
          </li>
        ))}
      </ol>
      {!entries.length ? <p className="text-ink-3 text-sm">{t('noMessage')}</p> : null}
    </section>
  );
}
