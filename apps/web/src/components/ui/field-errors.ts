/**
 * Where to say what went wrong. A refusal that is about one field stands under
 * that field and is read out with it; any other one stands above the form.
 */
export function fieldErrors<Code extends string>(
  error: Code | undefined,
  /** Which field each refusal is about. */
  about: Partial<Record<Code, string>>,
  text: (error: Code) => string,
): { form: string | null; at: (field: string) => string | undefined } {
  const field = error === undefined ? undefined : about[error];
  return {
    form: error !== undefined && field === undefined ? text(error) : null,
    at: (name) => (error !== undefined && field === name ? text(error) : undefined),
  };
}
