import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeAssetCustomizationId, normalizeAssetDerivedCustomizationDraftRecord,
  normalizeAssetCustomizationSourceOverlay, type AssetDerivedCustomizationDraftView,
  type AssetDerivedCustomizationDraftRecord, type ReadAssetDerivedCustomizationDraftViewQuery} from "../../../contracts/asset-authoring";
import {ASSET_STUDIO_LIMITS, type AssetStudioSemanticDefinitionInput} from "../../../contracts/asset-studio";
import {normalizeAssetImplementationBackingResourceBundle} from "../../../contracts/asset-implementation";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetDerivedCustomizationRepositoryPort} from "../../ports/asset-authoring";
import type {AssetImplementationArtifactPort} from "../../ports/asset-implementation";
import type {AssetDerivedCustomizationTargetCatalogService} from "../../services/asset";
import {isPinnedBaseCurrent, materializeDerivedDefinition, materializeDerivedSourceFiles,
  sameReference} from "../../services/asset/materialize-derived-customization";

function fail(): never {throw new Error("Saved customization contents are unavailable.");}

/** Inspect descriptors before cloning private app data. The original record,
 * target and source codecs own their respective limits. This is not a new
 * preallocation guarantee or a connector-metadata size policy. */
function capturePrivate(value: unknown): unknown {
  const ancestors = new Set<object>();
  const visit = (item: unknown): void => {
    if (types.isProxy(item)) fail();
    if (typeof item === "string") return;
    if (item === null || item === undefined || typeof item === "boolean") return;
    if (typeof item === "number") {if (!Number.isFinite(item)) fail(); return;}
    if (typeof item !== "object") fail();
    const array = Array.isArray(item), proto = Object.getPrototypeOf(item);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail();
    if (ancestors.has(item)) fail(); ancestors.add(item);
    try {
      const keys = Reflect.ownKeys(item);
      for (const key of keys) {
        if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key)) fail();
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable && !(array && key === "length")) fail();
        visit(descriptor.value);
      }
    } finally {ancestors.delete(item);}
  };
  visit(value); return structuredClone(value);
}

function original(receiver: unknown, key: string) {
  const lookup = () => {
    let owner = receiver, depth = 0;
    while (owner && typeof owner === "object" && owner !== Object.prototype && ++depth < 8) {
      if (types.isProxy(owner)) fail();
      const descriptor = Object.getOwnPropertyDescriptor(owner, key);
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value)) fail();
        return descriptor.value as (...args: unknown[]) => unknown;
      }
      owner = Object.getPrototypeOf(owner);
    }
    return fail();
  };
  const fn = lookup();
  return {same: () => lookup() === fn, call: (...args: unknown[]) => Reflect.apply(fn, receiver, args)};
}

function freeze(value: unknown): void {
  if (value && typeof value === "object") {for (const child of Object.values(value)) freeze(child); Object.freeze(value);}
}

/** Reads only original saved data. No writer, publication, snapshot, installer
 * or implementation-execution dependency can be supplied to this reader. */
export class ReadAssetDerivedCustomizationDraftViewUseCase {
  constructor(private readonly d: {
    readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly customizations: Pick<AssetDerivedCustomizationRepositoryPort, "read">;
    readonly targets: Pick<AssetDerivedCustomizationTargetCatalogService, "read">;
    readonly artifacts: Pick<AssetImplementationArtifactPort, "readVerified">;
  }) {}

  async execute(raw: ReadAssetDerivedCustomizationDraftViewQuery): Promise<AssetDerivedCustomizationDraftView | undefined> {
    try {
      if (types.isProxy(this.d)) return;
      const dependencies = readStrictPassiveRecord(this.d, ["workspaceAccess", "customizations", "targets", "artifacts"]);
      const query = readStrictPassiveRecord(capturePrivate(raw), ["workspaceId", "customizationId", "expectedRevision"]);
      if (Object.keys(query).length !== 3 || !isWorkspaceId(query.workspaceId) || typeof query.customizationId !== "string" ||
          normalizeAssetCustomizationId(query.customizationId) !== query.customizationId ||
          !Number.isSafeInteger(query.expectedRevision) || (query.expectedRevision as number) < 1) return;
      const {workspaceId, customizationId, expectedRevision} = query;
      const owners = [dependencies.workspaceAccess, dependencies.customizations, dependencies.targets, dependencies.artifacts] as const;
      const authorize = original(owners[0], "authorize"), read = original(owners[1], "read"),
        target = original(owners[2], "read"), artifact = original(owners[3], "readVerified");
      const current = () => {
        if (types.isProxy(this.d)) return false;
        const next = readStrictPassiveRecord(this.d, ["workspaceAccess", "customizations", "targets", "artifacts"]);
        return owners[0] === next.workspaceAccess && owners[1] === next.customizations && owners[2] === next.targets &&
          owners[3] === next.artifacts && [authorize, read, target, artifact].every(method => method.same());
      };
      const pending = (value: unknown): Promise<unknown> => {
        if (types.isProxy(value) || !types.isPromise(value)) fail(); return value;
      };
      const allowed = async () => {
        if (!current()) fail();
        const result = await pending(authorize.call(workspaceId, "asset-authoring.customization.read", "asset:read"));
        if (result !== undefined || !current()) fail();
      };
      await allowed();
      const savedRecord = async () => normalizeAssetDerivedCustomizationDraftRecord(
        capturePrivate(await pending(read.call(workspaceId, customizationId))) as AssetDerivedCustomizationDraftRecord);
      const record = await savedRecord();
      if (record.workspaceId !== workspaceId || record.customizationId !== customizationId || record.revision !== expectedRevision) return;
      freeze(record);
      await allowed();
      const selection = {workspaceId, definitionRef: record.base.definitionRef, implementationReleaseId: record.base.implementationReleaseId};
      freeze(selection);
      const base = capturePrivate(await pending(target.call(selection))) as Awaited<ReturnType<AssetDerivedCustomizationTargetCatalogService["read"]>>;
      if (!isPinnedBaseCurrent(record, base) || base.workspaceId !== workspaceId ||
          !sameReference(base.definitionRef, record.base.definitionRef) || base.implementationReleaseId !== record.base.implementationReleaseId ||
          base.definition.definitionId !== record.base.definitionRef.id || base.definition.version !== record.base.definitionRef.version) return;
      freeze(base);
      await allowed();
      let changes: ReturnType<typeof normalizeAssetCustomizationSourceOverlay>["changes"] = [];
      if (record.sourceOverlay) {
        // UTF-8 JSON escaping and metadata stay bounded by the existing source limits.
        if (record.sourceOverlay.artifact.sizeBytes > 8 * ASSET_STUDIO_LIMITS.maxTotalSourceCharacters) return;
        const rawBytes = await pending(artifact.call(workspaceId, record.sourceOverlay.artifact));
        if (types.isProxy(rawBytes) || !(rawBytes instanceof Uint8Array) || rawBytes.byteLength !== record.sourceOverlay.artifact.sizeBytes) return;
        const bytes = new Uint8Array(rawBytes);
        changes = normalizeAssetCustomizationSourceOverlay(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes))).changes;
        await allowed();
      }
      // Keep actual saved status in record. Publication-candidate status/provenance
      // fields are deliberately absent from the interactive semantic projection.
      const candidate = materializeDerivedDefinition(record, base.definition);
      const semantic: AssetStudioSemanticDefinitionInput = {
        assetType: candidate.assetType, assetFamily: candidate.assetFamily,
        displayName: candidate.displayName, description: candidate.description,
        configurationSchema: candidate.configurationSchema, defaultConfiguration: candidate.defaultConfiguration,
        configurationExamples: candidate.configurationExamples, aiContext: candidate.aiContext,
        requirements: candidate.requirements, requirementRefs: candidate.requirementRefs,
        portRefs: candidate.portRefs, ports: candidate.ports, compositionRuleRefs: candidate.compositionRuleRefs,
        compositionRules: candidate.compositionRules, dependencies: candidate.dependencies, metadata: candidate.metadata,
      };
      // Derived patches retain their original per-field structural allowance.
      // Studio's separate whole-definition cap does not govern a saved derived view.
      const semanticDefinition = capturePrivate(semantic) as AssetStudioSemanticDefinitionInput;
      const resources = normalizeAssetImplementationBackingResourceBundle({formatVersion: "1.0",
        files: materializeDerivedSourceFiles(base.backingResources, changes)}).files;
      const latest = await savedRecord();
      await allowed();
      if (JSON.stringify(latest) !== JSON.stringify(record)) return;
      const currentBase = capturePrivate(await pending(target.call(selection)));
      await allowed();
      if (JSON.stringify(currentBase) !== JSON.stringify(base)) return;
      const view: AssetDerivedCustomizationDraftView = {record, base, semanticDefinition, resources,
        effects: "none", generatedDefinition: "not-regenerated"};
      freeze(view);
      return current() ? view : undefined;
    } catch {return undefined;}
  }
}
