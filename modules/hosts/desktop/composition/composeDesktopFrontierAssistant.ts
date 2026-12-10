/** Compatibility name for the Desktop Root. The same bounded original-document
 * owner is shared by supported app hosts; it grants no external-client access. */
export {composeInAppAssistantDocuments as composeDesktopFrontierAssistant,
  type InAppAssistantDocument as DesktopAssistantDocument} from "../../shared/composition/composeInAppAssistantDocuments";
