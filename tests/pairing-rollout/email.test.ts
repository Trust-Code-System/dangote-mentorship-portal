import { describe, expect, it } from 'vitest';
import { renderPairingEmail, type PairingEmailInput } from '@/features/pairing-rollout/email';

const input: PairingEmailInput = {
  recipientName: 'Mentor <script>alert(1)</script>',
  role: 'MENTOR',
  partners: [
    { name: 'Mentee & One', email: 'one@example.com' },
    { name: 'Mentee Two', email: 'two@example.com' },
  ],
  portalUrl: 'https://portal.example.com',
  accessUrl: 'https://portal.example.com/invite/opaque-token',
  expiresInDays: 14,
};
describe('pairing email', () => {
  it('renders all assigned partners, a personal activation link, and matching text fallback', () => {
    const email = renderPairingEmail(input);
    expect(email.html).toContain('Mentee &amp; One');
    expect(email.html).toContain('two@example.com');
    expect(email.html).toContain('/invite/opaque-token');
    expect(email.html).toContain('single-use and expires in 14 days');
    expect(email.text).toContain('After setting your password, you will be signed in.');
    expect(email.text).toContain('Kennedia Consulting');
    expect(email.text).toContain('two@example.com');
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('[Partner');
  });
  it('identifies the assigned mentor for mentees and refuses a foreign access URL', () => {
    expect(renderPairingEmail({ ...input, role: 'MENTEE' }).html).toContain('Assigned Mentor:');
    expect(() =>
      renderPairingEmail({ ...input, accessUrl: 'https://other.example.com/invite/token' }),
    ).toThrow('must belong');
    expect(() => renderPairingEmail({ ...input, portalUrl: 'javascript:alert(1)' })).toThrow();
  });
});
