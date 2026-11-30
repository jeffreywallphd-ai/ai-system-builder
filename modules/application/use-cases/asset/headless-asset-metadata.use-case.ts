import {types} from "node:util";
import type {OrganizationId} from "../../../contracts/organization";
import type {ApplicationRequestContext} from "../../ports/application-request-context";
import type {AssetRegistryDefinitionReadPort} from "../../ports/asset/asset-registry-read.port";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {
  HEADLESS_ASSET_METADATA_LIMIT, readHeadlessAssetMetadataRequest, readHeadlessAssetInventory,
  readHeadlessAssetRecord, type HeadlessAssetDefinitionReference,
} from "../../../contracts/headless/headless-asset-metadata";
import type {HeadlessHostIncarnationId} from "../../../contracts/headless/headless-protocol";

const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const notFound = {ok: false, code: "headless.not-found"} as const;
function invalid(): never {throw new Error("Asset metadata is unavailable.");}
function ownData(value: unknown, name: string): unknown {
  if (types.isProxy(value) || !value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid();
  const descriptor = Object.getOwnPropertyDescriptor(value, name);
  if (descriptor && (!descriptor.enumerable || !("value" in descriptor))) invalid();
  if (types.isProxy(descriptor?.value)) invalid();
  return descriptor?.value;
}
type Projector = (value: unknown) => unknown;
function scalar(value: unknown): unknown {
  if (value !== null && typeof value === "object" || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") invalid();
  return value;
}
/** Ignore private fields without reflecting their descriptors or evaluating them. */
function selected(value: unknown, names: readonly string[], nested: Readonly<Record<string, Projector>> = {}) {
  const out: Record<string, unknown> = {};
  for (const name of names) {
    const item = ownData(value, name);
    if (item !== undefined) out[name] = nested[name] ? nested[name](item) : scalar(item);
  }
  return out;
}
function array(value: unknown, project: Projector, maximum = 128): unknown[] {
  if (types.isProxy(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length > maximum || Reflect.ownKeys(value).length !== value.length + 1) invalid();
  const out: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor?.enumerable || !("value" in descriptor) || types.isProxy(descriptor.value)) invalid();
    out.push(project(descriptor.value));
  }
  return out;
}
const reference = (value: unknown) => selected(value, ["kind", "id", "version"]);
function preparedRequest(value: unknown) {
  if (types.isProxy(value)) invalid();
  const outer = readStrictPassiveRecord(value, ["version", "operation", "input"]);
  if (typeof outer.version !== "string" || typeof outer.operation !== "string" || types.isProxy(outer.input)) invalid();
  const input = readStrictPassiveRecord(outer.input, ["hostIncarnationId", "workspaceId", "limit", "cursor", "searchText", "definitionRef"]);
  for (const [key, item] of Object.entries(input)) {
    if (key === "definitionRef") {
      if (types.isProxy(item)) invalid();
      input[key] = readStrictPassiveRecord(item, ["kind", "id", "version"]);
      if (Object.values(input[key] as object).some(value => value !== null && typeof value === "object" || typeof value === "function")) invalid();
    } else scalar(item);
  }
  return {version: outer.version, operation: outer.operation, input};
}
/** Node ingress for hosts too: reject active local values before portable codecs. */
export function captureHeadlessAssetMetadataRequest(request: unknown, host: HeadlessHostIncarnationId) {
  try {return readHeadlessAssetMetadataRequest(preparedRequest(request), host);}
  catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
function source(value: unknown, workspaceId: string, provenance?: unknown) {
  const out = selected(value, ["sourceKind", "sourcePackId", "sourcePackVersion"]);
  const library = ownData(value, "effectiveSourceSummary");
  if (library !== undefined) {
    if (ownData(library, "targetWorkspaceId") !== workspaceId) invalid();
    Object.assign(out, selected(library, ["effectiveSourceKind", "relationshipKind"]));
  }
  const customization = ownData(value, "assetAuthoringEffectiveSourceSummary");
  if (customization !== undefined) {
    if (ownData(customization, "targetWorkspaceId") !== workspaceId) invalid();
    const kind = ownData(customization, "effectiveSourceKind");
    if (kind !== undefined) out.customizationKind = scalar(kind);
    const base = ownData(customization, "baseAssetReference");
    if (base !== undefined) out.baseDefinitionRef = reference(base);
  }
  if (provenance !== undefined) out.provenanceKind = scalar(ownData(provenance, "sourceKind"));
  return out;
}
function card(value: unknown, workspaceId: string) {
  const out = selected(value, ["definitionRef", "assetType", "assetFamily", "displayName", "summary", "lifecycleStatus"], {definitionRef: reference});
  const ref = out.definitionRef as Record<string, unknown> | undefined;
  if (!ref || ownData(value, "definitionId") !== ref.id || ownData(value, "version") !== ref.version) invalid();
  out.source = source(value, workspaceId); return out;
}
function definition(value: unknown, workspaceId: string, target: HeadlessAssetDefinitionReference) {
  const raw = ownData(value, "definition");
  if (ownData(raw, "definitionId") !== target.id || ownData(raw, "version") !== target.version) return;
  const out = selected(raw, ["assetType", "assetFamily", "displayName", "lifecycleStatus"]);
  out.definitionRef = {...target};
  // Full descriptions can contain author prompts or provider locators. The
  // catalog's explicitly descriptive summary is exposed only on card reads.
  out.source = source(value, workspaceId, ownData(raw, "provenance"));
  for (const name of ["requirementRefs", "portRefs", "compositionRuleRefs"]) {
    const refs = ownData(raw, name);
    if (refs !== undefined) out[name] = array(refs, reference);
  }
  const schema = ownData(raw, "configurationSchema");
  if (schema !== undefined) out.configurationSchema = selected(schema, ["schemaId", "schemaVersion", "strict", "requiredFieldIds", "fields"], {
    requiredFieldIds: value => array(value, scalar),
    fields: value => array(value, value => selected(value, ["fieldId", "valueKind", "label", "description", "required"])),
  });
  out.ports = ownData(raw, "ports") === undefined ? [] : array(ownData(raw, "ports"), value => selected(value,
    ["portId", "direction", "displayName", "description", "contract", "cardinality"], {
      contract: value => selected(value, ["contractId", "contractKind", "dataKind", "assetType", "assetFamily", "resourceKind", "runtimeCapabilityId", "schemaRef"], {schemaRef: reference}),
      cardinality: value => selected(value, ["preset", "minConnections", "maxConnections", "allowMultiple", "required"]),
    }));
  out.requirements = ownData(raw, "requirements") === undefined ? [] : array(ownData(raw, "requirements"), value => selected(value,
    ["requirementId", "requirementKind", "required", "runtimeCapabilityId", "hostKind", "permissionKind", "safetyStatus", "ref", "summary"], {ref: reference}));
  out.dependencies = ownData(raw, "dependencies") === undefined ? [] : array(ownData(raw, "dependencies"), value => selected(value,
    ["dependencyId", "dependencyKind", "required", "ref", "assetType", "assetFamily", "runtimeCapabilityId", "description"], {ref: reference}));
  out.slots = ownData(raw, "slots") === undefined ? [] : array(ownData(raw, "slots"), value => selected(value,
    ["slotId", "displayName", "description", "cardinality", "acceptedAssetTypes", "acceptedAssetFamilies", "acceptedDefinitionRefs"], {
      cardinality: value => selected(value, ["minItems", "maxItems"]),
      acceptedAssetTypes: value => array(value, scalar), acceptedAssetFamilies: value => array(value, scalar),
      acceptedDefinitionRefs: value => array(value, reference),
    }), 24);
  return out;
}

/** Workspace-effective reads only. This owner has no repository or write port. */
export class ReadHeadlessAssetMetadataUseCase {
  constructor(private readonly dependencies: {readonly organizationId: OrganizationId;
    readonly registry: AssetRegistryDefinitionReadPort; readonly workspaceAccess: WorkspaceAssetAccessPort}) {}

  async execute(request: unknown, authority: {readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly context: ApplicationRequestContext; readonly stillAllowed: () => Promise<boolean>; readonly isCurrent: () => boolean}) {
    const parsed = captureHeadlessAssetMetadataRequest(request, authority.hostIncarnationId);
    if (!parsed.ok) return parsed;
    const {operation, input} = parsed.request;
    const context = authority.context;
    const organizationId = context.organizationId, principalId = context.principalId, workspaceId = context.workspaceId;
    if (!principalId || organizationId !== this.dependencies.organizationId || workspaceId !== input.workspaceId) return forbidden;
    const policy = authority.stillAllowed, isCurrent = authority.isCurrent;
    const host = authority.hostIncarnationId;
    let access: WorkspaceAssetAccessPort["authorize"];
    let list: AssetRegistryDefinitionReadPort["listDefinitionCards"] | undefined;
    let read: AssetRegistryDefinitionReadPort["readDefinitionDetail"] | undefined;
    try {
      access = this.dependencies.workspaceAccess.authorize.bind(this.dependencies.workspaceAccess);
      if (operation === "assets.list") list = this.dependencies.registry.listDefinitionCards.bind(this.dependencies.registry);
      else read = this.dependencies.registry.readDefinitionDetail.bind(this.dependencies.registry);
    } catch {return unavailable;}
    const current = () => {
      if (authority.context !== context || authority.hostIncarnationId !== host || context.organizationId !== organizationId || context.principalId !== principalId || context.workspaceId !== workspaceId) return false;
      const result: unknown = isCurrent();
      if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      return result === true && authority.context === context && authority.hostIncarnationId === host && context.organizationId === organizationId && context.principalId === principalId && context.workspaceId === workspaceId;
    };
    const allowed = async () => {
      if (!current() || await policy() !== true || !current()) return false;
      await access(input.workspaceId, `headless.${operation}`, "asset:read");
      return current() && await policy() === true && current();
    };
    try {
      if (!await allowed() || !current()) return forbidden;
      if (operation === "assets.read") {
        if (!read) return unavailable;
        const raw = await read(input.definitionRef, {workspaceId: input.workspaceId, includeValidation: false,
          includeAiContext: false, includeConfigurationSchema: true, includePorts: true, includeRequirements: true,
          includeResourceBackings: false, includeMetadata: false});
        if (!await allowed() || !current()) return forbidden;
        if (raw === undefined) return notFound;
        const asset = definition(raw, input.workspaceId, input.definitionRef);
        if (!asset) return notFound;
        const value = readHeadlessAssetRecord({workspaceId: input.workspaceId, asset, availability: "workspace-effective",
          executionReadiness: "not-checked", detailScope: "planning-summary", configurationValues: "not-included"}, input);
        if (!await allowed() || !current()) return forbidden;
        return value ? {ok: true, operation, value} as const : unavailable;
      }
      if (!list) return unavailable;
      const raw = await list({workspaceId: input.workspaceId, limit: input.limit ?? HEADLESS_ASSET_METADATA_LIMIT,
        includeMetadata: false, ...(input.cursor === undefined ? {} : {cursor: input.cursor}),
        ...(input.searchText === undefined ? {} : {searchText: input.searchText})});
      if (!await allowed() || !current()) return forbidden;
      const assets = array(ownData(raw, "items"), value => card(value, input.workspaceId), input.limit ?? HEADLESS_ASSET_METADATA_LIMIT);
      const nextCursor = scalar(ownData(raw, "nextCursor"));
      const value = readHeadlessAssetInventory({workspaceId: input.workspaceId, assets,
        ...(nextCursor === undefined ? {} : {nextCursor}), availability: "workspace-effective", executionReadiness: "not-checked"}, input);
      if (!await allowed() || !current()) return forbidden;
      return value ? {ok: true, operation, value} as const : unavailable;
    } catch {return unavailable;}
  }
}
