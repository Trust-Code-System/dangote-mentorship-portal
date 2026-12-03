import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);
export const adminProfileSchema = z.object({
  profileId: z.string().cuid(),
  kind: z.enum(['mentor', 'mentee']),
  updatedAt: z.iso.datetime(),
  userUpdatedAt: z.iso.datetime(),
  fullName: text(120).min(1),
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  phone: text(40),
  department: text(120),
  jobTitle: text(120),
  location: text(120),
  personality: text(120),
  interests: text(1000),
  whyMentor: text(2000),
  yearsExperience: z.union([z.literal(''), z.coerce.number().int().min(0).max(60)]).optional(),
  currentRole: text(120).optional(),
  previousRoles: text(2000).optional(),
  whatCanLearn: text(2000).optional(),
  availability: text(500).optional(),
  currentGrade: text(120).optional(),
  previousPositions: text(2000).optional(),
  careerGoals: text(2000).optional(),
});
export type AdminProfileInput = z.infer<typeof adminProfileSchema>;
