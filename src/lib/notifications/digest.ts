import 'server-only';
import { createTranslator } from 'next-intl';
import { prisma } from '@/lib/db/prisma';
import { sendEmail } from '@/lib/mail';
import type enMessages from '../../../messages/en.json';
import { digestPortalOrigin, renderDigestEmail } from './digest-template';

// Daily digest sender (experience-layer.md §1.10 batching). Collects every
// notification still owed an email (`emailPending`), groups by recipient, sends a
// single localized digest, and clears the pending flag. Intended to be invoked by
// a scheduled job (wired in M5 / via cron); exposed here so it can be triggered
// and tested independently. In-app delivery already happened at emit time.

type LocaleCode = 'en' | 'fr';
// Typed so next-intl 4 can resolve translator keys (see notify.ts).
type Messages = typeof enMessages;
const messageCache: Partial<Record<LocaleCode, Messages>> = {};

async function loadMessages(locale: LocaleCode): Promise<Messages> {
  if (!messageCache[locale]) {
    messageCache[locale] = (await import(`../../../messages/${locale}.json`)).default;
  }
  return messageCache[locale]!;
}

function toLocaleCode(locale: string | null | undefined): LocaleCode {
  return (locale ?? '').toUpperCase() === 'FR' ? 'fr' : 'en';
}

export interface DigestResult {
  usersEmailed: number;
  notificationsSent: number;
}

const MAX_PENDING_PER_RUN = 2_000;

export async function sendDailyDigests(): Promise<DigestResult> {
  const pending = await prisma.notification.findMany({
    where: { emailPending: true, emailedAt: null, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    include: {
      user: { select: { id: true, email: true, locale: true } },
      cohort: { select: { name: true } },
    },
    take: MAX_PENDING_PER_RUN,
  });
  if (pending.length === 0) return { usersEmailed: 0, notificationsSent: 0 };
  const portalUrl = digestPortalOrigin(process.env.AUTH_URL, process.env.NODE_ENV === 'production');

  // Group by recipient.
  const byUser = new Map<string, typeof pending>();
  for (const n of pending) {
    const list = byUser.get(n.userId) ?? [];
    list.push(n);
    byUser.set(n.userId, list);
  }

  let usersEmailed = 0;
  let notificationsSent = 0;

  const groups = Array.from(byUser.values());
  const concurrency = 10;
  for (let offset = 0; offset < groups.length; offset += concurrency) {
    const batch = groups.slice(offset, offset + concurrency);
    await Promise.all(
      batch.map(async (items) => {
        const recipient = items[0]!.user;
        const localeCode = toLocaleCode(recipient.locale);
        const messages = await loadMessages(localeCode);
        const t = createTranslator({
          locale: localeCode,
          messages,
          namespace: 'notifications.digest',
        });

        const message = renderDigestEmail(items, {
          portalUrl,
          locale: localeCode,
          copy: {
            subject: t('subject', { count: items.length }),
            heading: t('heading'),
            programme: t('programme'),
            intro: t('intro', { count: items.length }),
            viewUpdate: t('viewUpdate'),
            reviewRequests: t('reviewRequests'),
            openPortal: t('openPortal'),
            preferences: t('preferences'),
            footer: t('footer'),
            supportRequests: (count) => t('supportRequests', { count }),
            supportSummary: (count) => t('supportSummary', { count }),
            updateCount: (count) => t('updateCount', { count }),
          },
        });

        if (recipient.email) {
          await sendEmail({
            to: recipient.email,
            ...message,
          });
          usersEmailed += 1;
        }

        await prisma.notification.updateMany({
          where: { id: { in: items.map((n) => n.id) } },
          data: { emailPending: false, emailedAt: new Date() },
        });
        notificationsSent += items.length;
      }),
    );
  }

  return { usersEmailed, notificationsSent };
}
