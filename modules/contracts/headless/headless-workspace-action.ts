import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

interface WorkspaceActionTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly idempotencyKey: string;
}

export type HeadlessWorkspaceActionIntent = {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "workspaces.prepare-action";
  readonly input: WorkspaceActionTarget & (
    | {readonly kind: "create"; readonly displayName: string; readonly includeSystemFoundationAssets: boolean}
    | {readonly kind: "select"; readonly targetWorkspaceId: WorkspaceId}
  );
};

/** Decode a passive proposal after the entry adapter screens active wrappers. */
export function readHeadlessWorkspaceActionIntent(raw: unknown, currentHost: HeadlessHostIncarnationId) {
  const invalid = {ok: false, code: "headless.invalid-request"} as const;
  try {
    const envelope = readStrictPassiveRecord(raw, ["version", "operation", "input"]);
    if (typeof envelope.version !== "string" || !isHeadlessHostIncarnationId(currentHost) ||
        envelope.operation !== "workspaces.prepare-action") return invalid;
    if (envelope.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    const fields = ["hostIncarnationId", "workspaceId", "idempotencyKey", "kind"];
    const input = readStrictPassiveRecord(envelope.input, [...fields, "displayName", "includeSystemFoundationAssets", "targetWorkspaceId"]);
    const {hostIncarnationId, workspaceId, idempotencyKey, kind} = input;
    if (!isHeadlessHostIncarnationId(hostIncarnationId) || !isWorkspaceId(workspaceId) ||
        hasKnownPassiveCredential(workspaceId) || !isHeadlessHostIncarnationId(idempotencyKey)) return invalid;
    if (hostIncarnationId !== currentHost) return {ok: false, code: "headless.host-changed"} as const;
    const selected = {hostIncarnationId, workspaceId, idempotencyKey};
    let action: HeadlessWorkspaceActionIntent["input"];
    if (kind === "create") {
      const {displayName, includeSystemFoundationAssets} = readStrictPassiveRecord(input, [...fields, "displayName", "includeSystemFoundationAssets"]);
      if (typeof displayName !== "string" || displayName.length > 512 ||
          hasKnownPassiveCredential(displayName) || typeof includeSystemFoundationAssets !== "boolean") return invalid;
      action = {...selected, kind, displayName, includeSystemFoundationAssets};
    } else if (kind === "select") {
      const {targetWorkspaceId} = readStrictPassiveRecord(input, [...fields, "targetWorkspaceId"]);
      if (!isWorkspaceId(targetWorkspaceId) || hasKnownPassiveCredential(targetWorkspaceId)) return invalid;
      action = {...selected, kind, targetWorkspaceId};
    } else {
      return invalid;
    }
    const request: HeadlessWorkspaceActionIntent = {
      version: HEADLESS_CONTRACT_VERSION, operation: "workspaces.prepare-action", input: Object.freeze(action),
    };
    return {ok: true, request: Object.freeze(request)} as const;
  } catch {
    return invalid;
  }
}
