import {types} from "node:util";
import {normalizeAssetStudioAssetDraftId, normalizeAssetStudioAssetDraftRecord, type AssetStudioAssetDraftRecord, type AssetStudioAssetDraftView,
  type AssetStudioResult, type ReadAssetStudioAssetDraftQuery} from "../../../contracts/asset-studio";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetStudioAssetDraftRepositoryPort} from "../../ports/asset-studio";
import type {AssetImplementationArtifactPort} from "../../ports/asset-implementation";
import {captureStudioDraftRead} from "../../services/asset-studio/capture-studio-requests";
import {studioFailure, studioSuccess} from "./asset-studio-result";
import {readStudioDraftResources} from "./read-studio-resources";

/** Original saved records and verified bytes only. No installer or writer ports. */
export class ReadSavedStudioDraftUseCase {
  constructor(private readonly dependencies: {
    readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly drafts: Pick<AssetStudioAssetDraftRepositoryPort, "read">;
    readonly artifacts: Pick<AssetImplementationArtifactPort, "readVerified">;
  }) {}

  async execute(raw: ReadAssetStudioAssetDraftQuery): Promise<AssetStudioResult<AssetStudioAssetDraftView>> {
    try {
      if (types.isProxy(raw)) throw new Error("Invalid saved Studio query.");
      const fields = readStrictPassiveRecord(raw, ["workspaceId", "draftId"]);
      if (Object.keys(fields).length !== 2 || !isWorkspaceId(fields.workspaceId) || typeof fields.draftId !== "string" ||
          normalizeAssetStudioAssetDraftId(fields.draftId) !== fields.draftId) throw new Error("Invalid saved Studio query.");
      const query = Object.freeze(captureStudioDraftRead(fields as unknown as ReadAssetStudioAssetDraftQuery));
      const {workspaceAccess, drafts, artifacts} = this.dependencies;
      const authorize = workspaceAccess.authorize, read = drafts.read, readVerified = artifacts.readVerified;
      const current = () => this.dependencies.workspaceAccess === workspaceAccess && this.dependencies.drafts === drafts &&
        this.dependencies.artifacts === artifacts && workspaceAccess.authorize === authorize && drafts.read === read && artifacts.readVerified === readVerified;
      const allowed = async () => {
        if (!current()) throw new Error("Saved Studio read retired.");
        await authorize.call(workspaceAccess, query.workspaceId, "asset-studio.asset-draft.read", "asset:read");
        if (!current()) throw new Error("Saved Studio read retired.");
      };
      const saved = async (): Promise<AssetStudioAssetDraftRecord | undefined> => {
        await allowed();
        // Original repositories return private structured records. Detach before
        // a policy continuation can change a borrowed result.
        const value = structuredClone(await read.call(drafts, query.workspaceId, query.draftId));
        if (!current()) throw new Error("Saved Studio read retired.");
        await allowed();
        if (value === undefined) return;
        const record = normalizeAssetStudioAssetDraftRecord(value);
        if (record.workspaceId !== query.workspaceId || record.draftId !== query.draftId) throw new Error("Saved Studio scope changed.");
        return record;
      };
      const record = await saved();
      if (!record) return studioFailure("asset-studio.asset-draft.not-found", "Studio asset draft was not found.");
      const resources = await readStudioDraftResources(record, {readVerified: readVerified.bind(artifacts)});
      await allowed();
      const again = await saved();
      if (JSON.stringify(again) !== JSON.stringify(record)) throw new Error("Saved Studio revision changed.");
      return studioSuccess({record, resources});
    } catch {
      return studioFailure("asset-studio.asset-draft.unavailable", "Studio asset draft resources could not be verified.");
    }
  }
}
