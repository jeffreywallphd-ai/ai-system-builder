import {types} from "node:util";

import {readHeadlessWorkspaceActionIntent, type HeadlessHostIncarnationId, type HeadlessWorkspaceActionDraft} from "../../../contracts/headless";
import {isOrganizationId, type OrganizationRequestContext} from "../../../contracts/organization";
import {hasKnownPassiveCredential} from "../../../contracts/shared";
import {isWorkspaceId, type CreateWorkspaceCommand, type WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../ports/security";
import type {WorkspaceRepository} from "../../ports/workspace";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID} from "../../services/asset-packs/system-packs/system-foundation-pack.constants";
import {normalizeWorkspaceDisplayName} from "./workspace-create-policy";

type WorkspaceActionScope = Pick<OrganizationRequestContext, "organizationId" | "principalId"> & {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
};

const denied = {ok: false, code: "headless.forbidden"} as const;
const invalid = {ok: false, code: "headless.invalid-request"} as const;

/** Prepare owner parameters. Only later host code can approve and apply them. */
export class PrepareHeadlessWorkspaceActionUseCase {
  constructor(private readonly dependencies: {
    readonly getCurrentScope: () => WorkspaceActionScope | undefined;
    readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
    readonly authorization: WorkspaceOperationAuthorizationPort;
  }) {}

  async execute(raw: unknown) {
    const {getCurrentScope, workspaces, authorization} = this.dependencies;
    try {
      if (raw === null || typeof raw !== "object" || types.isProxy(raw)) return invalid;
      const input = Object.getOwnPropertyDescriptor(raw, "input");
      if (!input?.enumerable || !("value" in input) || types.isProxy(input.value)) return invalid;
      const start = getCurrentScope();
      if (!start || !isOrganizationId(start.organizationId) || !isWorkspaceId(start.workspaceId) ||
          typeof start.principalId !== "string" || !start.principalId || start.principalId.length > 160 ||
          hasKnownPassiveCredential(start.principalId)) return denied;
      const {hostIncarnationId, workspaceId, organizationId, principalId} = start;
      const parsed = readHeadlessWorkspaceActionIntent(raw, hostIncarnationId);
      if (!parsed.ok) return parsed;
      const intent = parsed.request.input;
      if (intent.workspaceId !== workspaceId) return denied;
      const current = () => {
        const latest = getCurrentScope();
        return latest?.hostIncarnationId === hostIncarnationId && latest.workspaceId === workspaceId &&
          latest.organizationId === organizationId && latest.principalId === principalId;
      };
      const authorize = async (id: WorkspaceId) => {
        if (!current()) return false;
        const workspace = await workspaces.readWorkspace(id);
        if (!current() || workspace?.workspaceId !== id || workspace.organizationId !== organizationId ||
            workspace.status !== "active") return false;
        await authorization.authorizeWorkspaceOperation({
          workspace, operation: `workspace.${intent.kind}`, requiredScopes: ["workspace:read", "workspace:write"],
        });
        return current();
      };

      if (!await authorize(workspaceId)) return denied;
      if (intent.kind === "select" && intent.targetWorkspaceId !== workspaceId &&
          (!await authorize(intent.targetWorkspaceId) || !await authorize(workspaceId))) return denied;
      if (!current()) return denied;

      const scope = Object.freeze({hostIncarnationId, workspaceId, organizationId, principalId});
      const preparation = {scope, idempotencyKey: intent.idempotencyKey, status: "prepared", approval: "required"} as const;
      const draftHeader = {version: parsed.request.version, operation: "workspaces.apply-action"} as const;
      if (intent.kind === "select") {
        const draft: HeadlessWorkspaceActionDraft = Object.freeze({...draftHeader, input: Object.freeze({...intent, foundation: null})});
        const selected = {...preparation, kind: intent.kind, targetWorkspaceId: intent.targetWorkspaceId, draft};
        return {ok: true, value: Object.freeze(selected)} as const;
      }
      const {displayName} = normalizeWorkspaceDisplayName(intent.displayName);
      if (!displayName) return invalid;
      const command: Pick<CreateWorkspaceCommand, "displayName" | "includeSystemFoundationAssets"> = Object.freeze({
        displayName, includeSystemFoundationAssets: intent.includeSystemFoundationAssets,
      });
      const foundation = intent.includeSystemFoundationAssets
        ? Object.freeze({packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION}) : null;
      const draft: HeadlessWorkspaceActionDraft = Object.freeze({...draftHeader, input: Object.freeze({...intent, displayName, foundation})});
      return {ok: true, value: Object.freeze({...preparation, kind: intent.kind, command, foundation, draft, selectAfterCreate: false})} as const;
    } catch {
      return denied;
    }
  }
}
