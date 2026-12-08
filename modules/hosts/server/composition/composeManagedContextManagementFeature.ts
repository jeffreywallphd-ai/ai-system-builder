import {composeOrdinaryContextGeneration,
  type ComposeOrdinaryContextGenerationOptions} from "../../shared/composition/composeOrdinaryContextGeneration";

/** Reusable Managed composition; production Root keeps admission unselected
 * until its separate all-producer activation task has qualified. */
export function composeManagedContextManagementFeature(options: ComposeOrdinaryContextGenerationOptions) {
  return composeOrdinaryContextGeneration(options);
}
