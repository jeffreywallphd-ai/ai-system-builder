const messages = Object.freeze({
  "qualification.managed-http-timeout": "Managed request timed out.",
  "qualification.managed-response-bound": "Managed response exceeds bound.",
  "qualification.managed-response-json": "Managed response is not JSON.",
} as const);
export type ManagedReferenceHttpFailureCode = keyof typeof messages;
const failures = new WeakMap<object, ManagedReferenceHttpFailureCode>();

/** Diagnostic identity only, never an authority or automatic retry grant. */
export function createManagedReferenceHttpFailure(code: ManagedReferenceHttpFailureCode): Error {
  if (typeof code !== "string" || !Object.hasOwn(messages, code)) throw new Error("The request diagnostic code is unavailable.");
  const error = new Error(messages[code]);
  failures.set(error, code);
  return error;
}

/** Never inspect a throwable, including its prototype, message or properties. */
export function readManagedReferenceHttpFailure(error: unknown): ManagedReferenceHttpFailureCode | undefined {
  return error !== null && typeof error === "object" ? failures.get(error) : undefined;
}
