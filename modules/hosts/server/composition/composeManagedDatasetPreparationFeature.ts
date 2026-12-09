import {composeOrdinaryDatasetPreparation, type ComposeOrdinaryDatasetPreparationOptions} from "../../shared/composition/composeOrdinaryDatasetPreparation";

/** The Managed feature uses the same normal owner. Root-wide activation remains
 * separate; omission preserves the existing ordinary Dataset use case. */
export function composeManagedDatasetPreparationFeature(options: ComposeOrdinaryDatasetPreparationOptions) {
  return composeOrdinaryDatasetPreparation(options);
}
