/** The seed password has no default anywhere in the repository; the runner must supply it. */
export function seedPassword(): string {
  const value = process.env.SEED_DEFAULT_PASSWORD?.trim();
  if (!value) {
    throw new Error('SEED_DEFAULT_PASSWORD must be set to run the E2E tests. It has no default.');
  }
  return value;
}
