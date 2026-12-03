import { describe, expect, it } from 'vitest';
import { registeredSigningName } from '@/features/agreements/signing-name';
describe('registered signing identity', () => {
  it('uses the account name when a participant has provided a real name', () => {
    expect(
      registeredSigningName(
        {
          name: '  Ada   Example ',
          email: 'ada@example.com',
          mentorProfile: { fullName: 'Old name' },
        },
        'mentor',
      ),
    ).toBe('Ada Example');
  });
  it('falls back to the role profile when the imported account name is an email', () => {
    expect(
      registeredSigningName(
        {
          name: 'ada@example.com',
          email: 'ada@example.com',
          mentorProfile: { fullName: 'Ada Example' },
        },
        'mentor',
      ),
    ).toBe('Ada Example');
  });
  it('does not substitute another role’s profile or accept an email as a signature identity', () => {
    expect(
      registeredSigningName(
        {
          name: 'ada@example.com',
          email: 'ada@example.com',
          menteeProfile: { fullName: 'Wrong role' },
        },
        'mentor',
      ),
    ).toBeNull();
    expect(
      registeredSigningName(
        {
          name: null,
          email: 'ada@example.com',
          mentorProfile: { fullName: 'ada@example.com' },
        },
        'mentor',
      ),
    ).toBeNull();
  });
});
