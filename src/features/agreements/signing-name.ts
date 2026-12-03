export const agreementPersonSelect = {
  id: true,
  name: true,
  email: true,
  mentorProfile: { select: { fullName: true } },
  menteeProfile: { select: { fullName: true } },
} as const;

type SigningPerson = {
  name: string | null;
  email: string;
  mentorProfile?: { fullName: string } | null;
  menteeProfile?: { fullName: string } | null;
};

/** Imported email placeholders are not a person's registered signing name. */
export function registeredSigningName(
  person: SigningPerson,
  role: 'mentor' | 'mentee',
): string | null {
  const profile = role === 'mentor' ? person.mentorProfile : person.menteeProfile;
  for (const candidate of [person.name, profile?.fullName]) {
    const name = candidate?.trim().replace(/\s+/g, ' ');
    if (
      name &&
      name.length >= 2 &&
      !name.includes('@') &&
      name.toLowerCase() !== person.email.toLowerCase()
    )
      return name;
  }
  return null;
}
