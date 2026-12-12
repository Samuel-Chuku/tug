/** True when the user said no in their wallet and nothing else went wrong. A program error is never a cancel. */
export const cancelled = (e: unknown): boolean => {
  const text = `${(e as { message?: string })?.message ?? e}`;
  return !/Error Code: \w+/.test(text) && /reject|denied|cancel/i.test(text);
};
