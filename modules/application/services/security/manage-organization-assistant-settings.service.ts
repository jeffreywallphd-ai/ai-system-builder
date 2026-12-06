import {
  ASSISTANT_DEFAULT_MODEL_SETTING, ASSISTANT_SETTING_DEFINITIONS, normalizeApplicationSettingKey,
  normalizeAssistantModelSelection, type ApplicationSettingDefinition, type ApplicationSettingValue,
  type ReadApplicationSettingsRequest, type UpdateApplicationSettingRequest, type ClearApplicationSettingRequest,
} from "../../../contracts/settings";
import {createSecurityApplicationError} from "../../../contracts/security";
import type {OrganizationRequestContextProviderPort} from "../../ports/organization";
import type {ApplicationSettingsPort, OrganizationAssistantPreferencesPort} from "../../ports/settings";
import type {AuthorizeOperationService} from "./authorize-operation.service";
import {AuthorizeApplicationSettingMutationService} from "./authorize-application-setting-mutation.service";

const assistant = (key: string) => normalizeApplicationSettingKey(key).startsWith("assistant.");
const denied = () => createSecurityApplicationError("security.forbidden", "Settings request is no longer current.");

/** Original Settings with an organization-owned assistant metadata partition. */
export class ManageOrganizationAssistantSettingsService implements ApplicationSettingsPort {
  private readonly legacy: ApplicationSettingsPort;
  private readonly preferences: OrganizationAssistantPreferencesPort;
  private readonly context: OrganizationRequestContextProviderPort["getCurrentOrganizationContext"];
  private readonly authorize: Pick<AuthorizeOperationService, "execute">["execute"];
  private readonly mutation: AuthorizeApplicationSettingMutationService;

  public constructor(dependencies: {
    readonly legacy: ApplicationSettingsPort;
    readonly preferences: OrganizationAssistantPreferencesPort;
    readonly organizationContext: OrganizationRequestContextProviderPort;
    readonly authorizer: Pick<AuthorizeOperationService, "execute">;
  }) {
    const {legacy, preferences} = dependencies;
    this.legacy = Object.freeze({listDefinitions: legacy.listDefinitions.bind(legacy), readValues: legacy.readValues.bind(legacy),
      updateValue: legacy.updateValue.bind(legacy), clearValue: legacy.clearValue.bind(legacy),
      ...(legacy.captureContext ? {captureContext: legacy.captureContext.bind(legacy)} : {})});
    this.preferences = Object.freeze({readDefault: preferences.readDefault.bind(preferences), writeDefault: preferences.writeDefault.bind(preferences)});
    this.context = dependencies.organizationContext.getCurrentOrganizationContext.bind(dependencies.organizationContext);
    this.authorize = dependencies.authorizer.execute.bind(dependencies.authorizer);
    this.mutation = new AuthorizeApplicationSettingMutationService({organizationContext: {getCurrentOrganizationContext: this.context},
      authorizer: {execute: this.authorize}});
  }

  private owner() {
    const original = this.context();
    if (!original) throw denied();
    const expected = Object.freeze({...original}), legacy = this.legacy.captureContext?.();
    const assertCurrent = () => {
      legacy?.assertCurrent();
      const next = this.context();
      if (!next || next.organizationId !== expected.organizationId || next.principalId !== expected.principalId
        || next.requestId !== expected.requestId || next.correlationId !== expected.correlationId) throw denied();
    };
    return {expected, assertCurrent};
  }

  public captureContext() {const {assertCurrent} = this.owner(); return Object.freeze({assertCurrent});}

  public async listDefinitions(): Promise<ApplicationSettingDefinition[]> {
    return [...(await this.legacy.listDefinitions()).filter(definition => !assistant(definition.key)), ...ASSISTANT_SETTING_DEFINITIONS];
  }

  public async readValues(request: ReadApplicationSettingsRequest = {}): Promise<ApplicationSettingValue[]> {
    const selected = ASSISTANT_SETTING_DEFINITIONS.filter(definition => (!request.category || request.category === definition.category)
      && (!request.keys?.length || request.keys.some(key => normalizeApplicationSettingKey(key) === definition.key)));
    const owner = selected.length ? this.owner() : undefined;
    const legacy = (await this.legacy.readValues(request)).filter(value => !assistant(value.key));
    owner?.assertCurrent();
    if (!owner) return legacy;
    const {expected, assertCurrent} = owner;
    await this.authorize({authContext: {authenticated: true, authMethod: "external", principal: {
      principalId: expected.principalId, kind: "user", roles: [], scopes: []}},
      organizationId: expected.organizationId, requestId: expected.requestId, correlationId: expected.correlationId,
      operation: "application-setting.read", requiredScopes: ["settings:read"],
      resource: {kind: "application-setting", id: ASSISTANT_DEFAULT_MODEL_SETTING, organizationId: expected.organizationId, requiresOrganizationOwnership: true}});
    assertCurrent();
    const snapshot = selected.some(definition => definition.key === ASSISTANT_DEFAULT_MODEL_SETTING)
      ? await this.preferences.readDefault(expected.organizationId) : {};
    assertCurrent();
    const selection = snapshot.selection === undefined ? undefined : normalizeAssistantModelSelection(snapshot.selection);
    if (snapshot.selection !== undefined && !selection) throw new Error("Organization assistant preferences are unavailable.");
    return [...legacy, ...selected.map(definition => definition.key === ASSISTANT_DEFAULT_MODEL_SETTING
      ? {key: definition.key, configured: selection !== undefined, value: selection, updatedAt: snapshot.updatedAt}
      : {key: definition.key, configured: false, value: undefined})];
  }

  public async updateValue(request: UpdateApplicationSettingRequest): Promise<ApplicationSettingValue> {
    if (!assistant(request.key)) return this.legacy.updateValue(request);
    const key = normalizeApplicationSettingKey(request.key), value = normalizeAssistantModelSelection(request.value);
    if (key !== ASSISTANT_DEFAULT_MODEL_SETTING || !value) throw new Error("Choose an API provider and its exact model ID.");
    const {expected, assertCurrent} = this.owner();
    await this.mutation.authorizeSettingMutation({key, operation: "update"});
    assertCurrent();
    const saved = await this.preferences.writeDefault({organizationId: expected.organizationId, selection: value, assertCurrent});
    assertCurrent();
    if (saved.selection?.provider !== value.provider || saved.selection.modelId !== value.modelId) throw new Error("Organization assistant preferences are unavailable.");
    return {key, configured: true, value, updatedAt: saved.updatedAt};
  }

  public async clearValue(request: ClearApplicationSettingRequest): Promise<ApplicationSettingValue> {
    if (!assistant(request.key)) return this.legacy.clearValue(request);
    const key = normalizeApplicationSettingKey(request.key);
    if (key !== ASSISTANT_DEFAULT_MODEL_SETTING) throw new Error("Secret settings require protected credential storage.");
    const {expected, assertCurrent} = this.owner();
    await this.mutation.authorizeSettingMutation({key, operation: "clear"});
    assertCurrent();
    const saved = await this.preferences.writeDefault({organizationId: expected.organizationId, selection: undefined, assertCurrent});
    assertCurrent();
    if (saved.selection !== undefined) throw new Error("Organization assistant preferences are unavailable.");
    return {key, configured: false, updatedAt: saved.updatedAt};
  }
}
