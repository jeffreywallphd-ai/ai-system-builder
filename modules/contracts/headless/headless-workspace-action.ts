import {isAssetPackId, isAssetPackVersion, type AssetPackId, type AssetPackVersion} from "../asset";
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

export interface HeadlessWorkspaceFoundationReference {
  readonly packId: AssetPackId;
  readonly packVersion: AssetPackVersion;
}

export function readHeadlessWorkspaceFoundationReference(raw: unknown): HeadlessWorkspaceFoundationReference | undefined {
  try {
    const {packId, packVersion} = readStrictPassiveRecord(raw, ["packId", "packVersion"]);
    if (typeof packId !== "string" || packId.length > 96 || packId !== packId.trim() ||
        !isAssetPackId(packId) || hasKnownPassiveCredential(packId) ||
        typeof packVersion !== "string" || packVersion.length > 96 || packVersion !== packVersion.trim() ||
        !isAssetPackVersion(packVersion) || hasKnownPassiveCredential(packVersion)) return;
    return Object.freeze({packId, packVersion});
  } catch {return undefined;}
}

/** Prepared parameters shown for approval. This record itself grants no effect. */
export interface HeadlessWorkspaceActionDraft {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "workspaces.apply-action";
  readonly input: HeadlessWorkspaceActionIntent["input"] & {readonly foundation: HeadlessWorkspaceFoundationReference | null};
}

export interface HeadlessWorkspaceActionReference {
  readonly kind: HeadlessWorkspaceActionIntent["input"]["kind"];
  readonly workspaceId: WorkspaceId;
}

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

/** Read the structural draft before the original owner checks the name and Foundation policy. */
export function readHeadlessWorkspaceActionDraft(raw: unknown, hostIncarnationId: HeadlessHostIncarnationId) {
  const invalid = {ok: false, code: "headless.invalid-request"} as const;
  try {
    const envelope = readStrictPassiveRecord(raw, ["version", "operation", "input"]);
    if (envelope.operation !== "workspaces.apply-action") return invalid;
    const {foundation: rawFoundation, ...action} = readStrictPassiveRecord(envelope.input,
      ["hostIncarnationId", "workspaceId", "idempotencyKey", "kind", "displayName", "includeSystemFoundationAssets",
        "targetWorkspaceId", "foundation"]);
    const parsed = readHeadlessWorkspaceActionIntent({version: envelope.version, operation: "workspaces.prepare-action", input: action}, hostIncarnationId);
    if (!parsed.ok) return parsed;
    const intent = parsed.request.input;
    if (intent.kind === "create" && (!intent.displayName || intent.displayName !== intent.displayName.trim())) return invalid;
    let foundation: HeadlessWorkspaceFoundationReference | null = null;
    if (intent.kind === "create" && intent.includeSystemFoundationAssets) {
      const observed = readHeadlessWorkspaceFoundationReference(rawFoundation);
      if (!observed) return invalid;
      foundation = observed;
    } else if (rawFoundation !== null) {
      return invalid;
    }
    const request: HeadlessWorkspaceActionDraft = {version: HEADLESS_CONTRACT_VERSION, operation: "workspaces.apply-action",
      input: Object.freeze({...intent, foundation})};
    return {ok: true, request: Object.freeze(request)} as const;
  } catch {
    return invalid;
  }
}

export function readHeadlessWorkspaceActionReference(raw: unknown, request: HeadlessWorkspaceActionDraft): HeadlessWorkspaceActionReference | undefined {
  try {
    const {kind, workspaceId} = readStrictPassiveRecord(raw, ["kind", "workspaceId"]);
    const action = request.input;
    if (kind !== action.kind || !isWorkspaceId(workspaceId) || hasKnownPassiveCredential(workspaceId) ||
        (action.kind === "select" ? workspaceId !== action.targetWorkspaceId : workspaceId === action.workspaceId))
      return undefined;
    return Object.freeze({kind: action.kind, workspaceId});
  } catch {
    return undefined;
  }
}
