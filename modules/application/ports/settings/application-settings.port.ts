import type {
  ApplicationSettingDefinition,
  ApplicationSettingValue,
} from "../../../contracts/settings";
import type {
  ClearApplicationSettingRequest,
  ReadApplicationSettingsRequest,
  UpdateApplicationSettingRequest,
} from "../../../contracts/settings";

/** Captured by an operation before its first await; never an authorization grant. */
export interface ApplicationSettingsContext {
  assertCurrent(): void;
}

export interface ApplicationSettingsPort {
  /** Managed composition may bind one request identity across the whole operation. */
  captureContext?(): ApplicationSettingsContext;
  listDefinitions(): Promise<ApplicationSettingDefinition[]>;
  readValues(request: ReadApplicationSettingsRequest): Promise<ApplicationSettingValue[]>;
  updateValue(request: UpdateApplicationSettingRequest): Promise<ApplicationSettingValue>;
  clearValue(request: ClearApplicationSettingRequest): Promise<ApplicationSettingValue>;
}
