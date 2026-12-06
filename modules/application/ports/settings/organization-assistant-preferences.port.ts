import type {OrganizationId} from "../../../contracts/organization";
import type {AssistantModelSelection} from "../../../contracts/settings";

export interface OrganizationAssistantPreferencesSnapshot {
  readonly selection?: AssistantModelSelection;
  readonly updatedAt?: string;
}

/** Private metadata only. API keys never enter this repository. */
export interface OrganizationAssistantPreferencesPort {
  readDefault(organizationId: OrganizationId): Promise<OrganizationAssistantPreferencesSnapshot>;
  writeDefault(request: {
    readonly organizationId: OrganizationId;
    readonly selection: AssistantModelSelection | undefined;
    /** The owning transaction must call this synchronously before commit. */
    readonly assertCurrent: () => void;
  }): Promise<OrganizationAssistantPreferencesSnapshot>;
}
