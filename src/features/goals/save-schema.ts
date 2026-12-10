import { z } from 'zod';
import { goalSettingDetailsSchema } from './setting-schema';

const optionalText = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).optional().or(z.literal(''));
const optionalDate = z.union([z.literal(''), z.iso.date('Enter a valid date.')]).optional();

// Shared by the wizard and server action so hidden steps cannot fail silently.
export const goalSaveSchema = z.object({
  goalId: z.string().cuid().optional(),
  title: z
    .string()
    .trim()
    .min(3, 'Enter at least 3 characters.')
    .max(200, 'Use 200 characters or fewer.'),
  competency: optionalText(120),
  whyMatters: optionalText(2000),
  currentLevel: optionalText(500),
  desiredLevel: optionalText(500),
  learningActivity: optionalText(2000),
  successMeasure: optionalText(1000),
  startDate: optionalDate,
  endDate: optionalDate,
  settingDetails: z
    .string()
    .max(20000)
    .optional()
    .transform((raw, ctx) => {
      if (!raw) return undefined;
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Check the goal-setting details.' });
        return z.NEVER;
      }
      const result = goalSettingDetailsSchema.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
        }
        return z.NEVER;
      }
      return result.data;
    }),
});
