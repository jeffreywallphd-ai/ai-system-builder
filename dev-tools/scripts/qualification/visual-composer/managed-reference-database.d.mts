/** Types for the existing fixed, local, no-pull database operator. */
export const IMAGE: string;
export type DatabaseOperator = (arguments_: string[]) => string;
export interface DatabaseReferenceIdentity {
  readonly id: string;
  readonly name: string;
  readonly image: string;
  readonly container: string;
  readonly port: number;
}
export function docker(arguments_: string[]): string;
export function assertRestrictedDatabase(inspection: unknown, fixture: DatabaseReferenceIdentity): void;
export function acquireDatabase(root: string, options?: {execute?: DatabaseOperator; pause?: () => Promise<void>}):
  Promise<{status: "ready"; database_reference: string}>;
export function stopDatabase(root: string, reference: string, options?: {execute?: DatabaseOperator}):
  {status: "stopped"; database_reference: string};
