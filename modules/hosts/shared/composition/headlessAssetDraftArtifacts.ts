import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";

export type HeadlessAssetArtifactScope = Pick<HeadlessOperationScope, "organizationId" | "workspaceId">;
export type OwnedHeadlessAssetArtifactFactory = (owner: StructuredDocumentStore,
  scope: Readonly<HeadlessAssetArtifactScope>) => AssetImplementationArtifactPort;
export interface CapturedHeadlessAssetArtifacts {readonly forOwner: OwnedHeadlessAssetArtifactFactory;}

function port(value: unknown): AssetImplementationArtifactPort | undefined {
  const putImmutable = capture<AssetImplementationArtifactPort["putImmutable"]>(value, "putImmutable"),
    readVerified = capture<AssetImplementationArtifactPort["readVerified"]>(value, "readVerified");
  return putImmutable && readVerified ? Object.freeze({putImmutable, readVerified}) : undefined;
}

/** Trusted private host configuration only. An explicitly configured bad factory
 * must not silently borrow a valid ambient/static metadata store. */
export function captureHeadlessAssetArtifactConfiguration(options: unknown): CapturedHeadlessAssetArtifacts | undefined {
  if (!options || typeof options !== "object" || types.isProxy(options)) return;
  if (Object.getOwnPropertyDescriptor(options, "assetDraftArtifactsForOwner")) {
    const factory = capture<OwnedHeadlessAssetArtifactFactory>(options, "assetDraftArtifactsForOwner");
    if (!factory) return;
    return Object.freeze({forOwner(owner: StructuredDocumentStore, scope: HeadlessAssetArtifactScope) {
      const selected = port(factory(owner, Object.freeze({organizationId: scope.organizationId, workspaceId: scope.workspaceId})));
      if (!selected) throw new Error("Owned Asset artifacts are unavailable.");
      return selected;
    }});
  }
  const field = Object.getOwnPropertyDescriptor(options, "assetDraftArtifacts");
  const selected = field && "value" in field ? port(field.value) : undefined;
  return selected ? Object.freeze({forOwner: () => selected}) : undefined;
}

/** Preserve existing internal static-port callers while capturing source and
 * returned method receivers before any permission continuation. */
export function captureHeadlessAssetArtifactSource(value: AssetImplementationArtifactPort | CapturedHeadlessAssetArtifacts): CapturedHeadlessAssetArtifacts {
  const factory = capture<OwnedHeadlessAssetArtifactFactory>(value, "forOwner");
  if (!types.isProxy(value) && Object.getOwnPropertyDescriptor(value, "forOwner") && !factory)
    throw new Error("Owned Asset artifacts are unavailable.");
  if (factory) return Object.freeze({forOwner(owner: StructuredDocumentStore, scope: HeadlessAssetArtifactScope) {
    const selected = port(factory(owner, Object.freeze({organizationId: scope.organizationId, workspaceId: scope.workspaceId})));
    if (!selected) throw new Error("Owned Asset artifacts are unavailable.");
    return selected;
  }});
  const selected = port(value);
  if (!selected) throw new Error("Original Asset artifacts are unavailable.");
  return Object.freeze({forOwner: () => selected});
}
