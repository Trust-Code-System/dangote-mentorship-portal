import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '../../messages/en.json';
import fr from '../../messages/fr.json';
import {
  digestLink,
  digestPortalOrigin,
  groupDigestNotifications,
  renderDigestEmail,
  type DigestNotification,
} from '@/lib/notifications/digest-template';

const origin = 'https://portal.example.com';
const support: DigestNotification = {
  type: 'support_received',
  title: 'New support request',
  body: 'A participant has requested private support. Review it in the queue.',
  link: '/admin/support',
  cohortId: 'cohort',
  cohort: { name: '2026/2027 Stream' },
};
function render(items: DigestNotification[], locale: 'en' | 'fr' = 'en') {
  const t = createTranslator({
    locale,
    messages: locale === 'en' ? en : fr,
    namespace: 'notifications.digest',
  });
  return renderDigestEmail(items, {
    portalUrl: origin,
    locale,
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
}
describe('digest email presentation', () => {
  it('summarizes separate identical-looking support events without discarding their count', () => {
    const result = render([support, { ...support }]);
    expect(groupDigestNotifications([support, support], origin)).toHaveLength(1);
    expect(result.subject).toBe('Your mentorship digest (2)');
    expect(result.html).toContain('2 new support requests');
    expect(result.html.match(/>Review support requests<\/a>/g)).toHaveLength(1);
    expect(result.text).toContain(
      'Review support requests: https://portal.example.com/admin/support',
    );
    expect(result.html).toContain('font-size:16px');
    expect(result.html).toContain('max-width:600px');
  });
  it('preserves distinct destinations and cohorts instead of collapsing different records', () => {
    expect(
      groupDigestNotifications(
        [
          support,
          { ...support, link: '/admin/support#different' },
          { ...support, cohortId: 'other' },
        ],
        origin,
      ),
    ).toHaveLength(3);
  });
  it('keeps different notification types and bodies separate', () => {
    expect(
      groupDigestNotifications(
        [
          support,
          { ...support, type: 'goal_submitted' },
          { ...support, body: 'A different update' },
        ],
        origin,
      ),
    ).toHaveLength(3);
  });
  it('escapes notification and cohort text and rejects unsafe destinations', () => {
    const result = render([
      {
        ...support,
        type: 'goal_submitted',
        title: '<script>bad()</script>',
        body: '<img src=x onerror=bad()>',
        link: 'javascript:alert(1)',
        cohort: { name: 'A & B <team>' },
      },
    ]);
    expect(result.html).not.toContain('<script>');
    expect(result.html).not.toContain('<img src=x');
    expect(result.html).toContain('&lt;script&gt;');
    expect(result.html).toContain('A &amp; B &lt;team&gt;');
    expect(result.html).not.toContain('javascript:');
    expect(result.text).toContain(`${origin}/notifications`);
  });
  it('renders French plural headings and a usable plain-text alternative', () => {
    const result = render([support, support], 'fr');
    expect(result.html).toContain('<html lang="fr">');
    expect(result.html).toContain('2 nouvelles demandes d’aide');
    expect(result.text).toContain('Consulter les demandes d’aide');
    expect(result.text).toContain(`${origin}/notifications`);
  });
});
describe('digest destinations', () => {
  it('keeps valid same-site paths, fragments, and absolute links', () => {
    expect(digestLink('/sessions#meeting', origin)).toBe(`${origin}/sessions#meeting`);
    expect(digestLink(`${origin}/goals?a=1&b=2`, origin)).toBe(`${origin}/goals?a=1&b=2`);
  });
  it.each([
    null,
    'https://other.example.com/path',
    '//other.example.com',
    'data:text/html,hello',
    'https://user:password@portal.example.com/a',
  ])('uses the inbox for unsafe or missing link %s', (link) => {
    expect(digestLink(link, origin)).toBe(`${origin}/notifications`);
  });
  it.each([
    undefined,
    'http://portal.example.com',
    'https://user:password@portal.example.com',
    'https://portal.example.com/path',
  ])('rejects an invalid production origin %s', (configured) => {
    expect(() => digestPortalOrigin(configured, true)).toThrow();
  });
  it('supports the configured production origin and local development', () => {
    expect(digestPortalOrigin(origin, true)).toBe(origin);
    expect(digestPortalOrigin(undefined)).toBe('http://localhost:3000');
  });
});
