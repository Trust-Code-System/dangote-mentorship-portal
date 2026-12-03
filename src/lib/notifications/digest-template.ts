import { escapeHtml } from '@/features/newsletters/template';

export interface DigestNotification {
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  cohortId: string | null;
  cohort?: { name: string } | null;
}

export interface DigestCopy {
  subject: string;
  heading: string;
  programme: string;
  intro: string;
  viewUpdate: string;
  reviewRequests: string;
  openPortal: string;
  preferences: string;
  footer: string;
  supportRequests(count: number): string;
  supportSummary(count: number): string;
  updateCount(count: number): string;
}

/** A configured origin keeps every email link on the correct portal. */
export function digestPortalOrigin(configured: string | undefined, production = false): string {
  if (!configured && production) throw new Error('Configure AUTH_URL before sending digests.');
  const url = new URL(configured || 'http://localhost:3000');
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    (production && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('Configure AUTH_URL with the public portal origin.');
  return url.origin;
}

/** Notification destinations never redirect an email recipient to another site. */
export function digestLink(link: string | null, origin: string): string {
  const fallback = new URL('/notifications', origin).href;
  if (!link) return fallback;
  try {
    const url = new URL(link, origin);
    if (url.origin === origin && !url.username && !url.password) return url.href;
  } catch {
    /* Invalid destinations use the notification inbox. */
  }
  return fallback;
}

export function groupDigestNotifications(items: DigestNotification[], origin: string) {
  const groups = new Map<string, DigestNotification & { count: number; url: string }>();
  for (const item of items) {
    const url = digestLink(item.link, origin);
    // Similar alerts share a card, but updates for different records or cohorts
    // keep their own destination and context. Every underlying event is counted.
    const key = JSON.stringify([item.type, item.title, item.body, item.cohortId, url]);
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { ...item, count: 1, url });
  }
  return [...groups.values()];
}

/** Table layout and inline styles support Gmail mobile and Outlook alike. */
export function renderDigestEmail(
  items: DigestNotification[],
  input: {
    portalUrl: string;
    locale: 'en' | 'fr';
    copy: DigestCopy;
  },
) {
  const origin = digestPortalOrigin(input.portalUrl);
  const groups = groupDigestNotifications(items, origin);
  const { copy } = input;
  const e = escapeHtml;
  const inbox = new URL('/notifications', origin).href;
  const preferences = new URL('/notifications', origin).href;
  const entries = groups.map((group) => ({
    ...group,
    heading: group.type === 'support_received' ? copy.supportRequests(group.count) : group.title,
    description:
      group.type === 'support_received' && group.count > 1
        ? copy.supportSummary(group.count)
        : group.body,
    action: group.type === 'support_received' ? copy.reviewRequests : copy.viewUpdate,
  }));
  const text = [
    copy.programme,
    copy.heading,
    copy.intro,
    '',
    ...entries.map((group) =>
      [
        `${group.heading}${group.count > 1 && group.type !== 'support_received' ? ` (${copy.updateCount(group.count)})` : ''}`,
        group.cohort?.name,
        group.description,
        `${group.action}: ${group.url}`,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    '',
    `${copy.openPortal}: ${inbox}`,
    `${copy.preferences}: ${preferences}`,
    copy.footer,
  ].join('\n\n');
  const rows = entries
    .map(
      (
        group,
      ) => `<tr><td style="padding:20px 24px;border-top:1px solid #e5e7eb;overflow-wrap:anywhere;word-break:break-word">
    ${group.cohort?.name ? `<p style="margin:0 0 6px;color:#5f6873;font-size:13px;line-height:20px">${e(group.cohort.name)}</p>` : ''}
    <h2 style="margin:0 0 8px;color:#1c2024;font-size:18px;line-height:26px">${e(group.heading)}</h2>
    ${group.count > 1 && group.type !== 'support_received' ? `<p style="margin:0 0 8px;color:#1f5b46;font-size:14px;font-weight:bold">${e(copy.updateCount(group.count))}</p>` : ''}
    ${group.description ? `<p style="margin:0 0 16px;color:#46515c;font-size:16px;line-height:25px;white-space:pre-line">${e(group.description)}</p>` : ''}
    <a href="${e(group.url)}" style="display:inline-block;padding:12px 18px;background:#eaf3ed;color:#174333;border-radius:6px;text-decoration:none;font-size:16px;line-height:20px;font-weight:bold">${e(group.action)}</a>
  </td></tr>`,
    )
    .join('');
  const html = `<!DOCTYPE html><html lang="${input.locale}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(copy.subject)}</title></head>
  <body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1c2024;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden">${e(copy.intro)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden">
  <tr><td style="padding:24px;background:#1f5b46;color:#ffffff">
    <img src="${e(new URL('/brand/dangote-logo.png', origin).href)}" alt="Dangote" width="90" style="display:block;width:90px;max-width:100%;height:auto;margin:0 0 16px">
    <p style="margin:0 0 8px;font-size:13px;line-height:20px;color:#ffffff">${e(copy.programme)}</p>
    <h1 style="margin:0;color:#ffffff;font-size:24px;line-height:32px">${e(copy.heading)}</h1>
  </td></tr>
  <tr><td style="padding:24px;font-size:16px;line-height:25px;color:#46515c">${e(copy.intro)}</td></tr>
  ${rows}
  <tr><td style="padding:24px;border-top:1px solid #e5e7eb">
    <a href="${e(inbox)}" style="display:inline-block;background:#1f5b46;color:#ffffff;padding:12px 20px;border-radius:6px;font-size:16px;line-height:20px;font-weight:bold;text-decoration:none">${e(copy.openPortal)}</a>
    <p style="margin:20px 0 8px;font-size:13px;line-height:20px;color:#5f6873">${e(copy.footer)}</p>
    <a href="${e(preferences)}" style="font-size:13px;line-height:20px;color:#1f5b46;text-decoration:underline">${e(copy.preferences)}</a>
  </td></tr></table></td></tr></table></body></html>`;
  return { subject: copy.subject, text, html };
}
