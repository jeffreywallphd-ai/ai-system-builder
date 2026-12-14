import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

/** Descriptive image facts from a separate output review. A digest or index
 * does not prove actual file bytes, original task ownership or permission. */
export interface HeadlessImageImportSelection {
  readonly index: number;
  readonly mediaType: "image/png";
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly sha256: string;
}

/** Standalone intent only. Generation consent never authorizes this operation.
 * Public plan/tool admission and original approval/execution stay separate. */
export interface HeadlessModelImageImportPlanRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "models.import-images";
  readonly input: {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly workspaceId: WorkspaceId;
    readonly idempotencyKey: string;
    readonly name: string;
    readonly taskId: string;
    readonly reviewDigest: string;
    readonly images: readonly HeadlessImageImportSelection[];
  };
}

const invalid = {ok: false, code: "headless.invalid-request"} as const;
const fields = ["hostIncarnationId", "workspaceId", "idempotencyKey", "name", "taskId", "reviewDigest", "images"];
const imageFields = ["index", "mediaType", "width", "height", "byteLength", "sha256"];
const integer = (raw: unknown, low: number, high: number): raw is number =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= low && raw <= high;

/** Trusted own configuration only; neither generation support nor request data
 * supplies this independent capability. Node ingress rejects proxies first. */
export function hasHeadlessImageImportPlanCapability(raw: unknown): boolean {
  try {
    if (!raw || typeof raw !== "object") return false;
    const field = Object.getOwnPropertyDescriptor(raw, "allowModelImageImport");
    return Boolean(field && "value" in field && field.enumerable && field.value === true);
  } catch {return false;}
}

export function readHeadlessModelImageImportPlanRequest(raw: unknown, currentHost: HeadlessHostIncarnationId) {
  try {
    const outer = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (Object.keys(outer).length !== 3 || outer.version !== HEADLESS_CONTRACT_VERSION || outer.operation !== "models.import-images") return invalid;
    const input = readStrictPassiveRecord(outer.input, fields);
    if (Object.keys(input).length !== fields.length || !isHeadlessHostIncarnationId(currentHost) ||
        !isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId) ||
        !isHeadlessHostIncarnationId(input.idempotencyKey) || !isHeadlessHostIncarnationId(input.taskId) ||
        typeof input.name !== "string" || input.name !== input.name.trim() ||
        !/^[\p{L}\p{N}][\p{L}\p{N} ._()'-]{0,159}$/u.test(input.name) || hasKnownPassiveCredential(input.name) || /\bbearer\s+\S+/i.test(input.name) ||
        typeof input.reviewDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(input.reviewDigest) ||
        !Array.isArray(input.images) || input.images.length < 1 || input.images.length > 8) return invalid;
    let previous = -1;
    const images: Readonly<HeadlessImageImportSelection>[] = [];
    for (const item of input.images) {
      const row = readStrictPassiveRecord(item, imageFields);
      if (Object.keys(row).length !== imageFields.length || !integer(row.index, 0, 7) || row.index <= previous ||
          row.mediaType !== "image/png" || !integer(row.width, 64, 4096) || !integer(row.height, 64, 4096) ||
          !integer(row.byteLength, 57, 512 * 1024 * 1024) || typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256)) return invalid;
      previous = row.index;
      images.push(Object.freeze({index: row.index === 0 ? 0 : row.index, mediaType: "image/png", width: row.width, height: row.height,
        byteLength: row.byteLength, sha256: row.sha256}));
    }
    if (input.hostIncarnationId !== currentHost) return {ok: false, code: "headless.host-changed"} as const;
    const request = Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "models.import-images",
      input: Object.freeze({hostIncarnationId: currentHost, workspaceId: input.workspaceId, idempotencyKey: input.idempotencyKey,
        name: input.name, taskId: input.taskId, reviewDigest: input.reviewDigest, images: Object.freeze(images)})}) satisfies HeadlessModelImageImportPlanRequest;
    return {ok: true, request} as const;
  } catch {return invalid;}
}

/** Project already decoded data for later approval integration. Callers must
 * decode at their boundary. This description grants no approval or file proof. */
export function projectHeadlessModelImageImportPlanStep({operation,
  input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}: HeadlessModelImageImportPlanRequest) {
  return Object.freeze({operation, input: Object.freeze(input), effect: "import-reviewed-local-images" as const,
    externalProviderCalls: 0 as const, modelCalls: 0 as const, loadsModel: false as const,
    writesImageAssets: true as const, createsNewImages: true as const, keepsGeneratedFiles: true as const,
    importApprovalRequired: true as const, originalBytes: "not-checked" as const,
    taskLineage: "not-checked" as const, nativeCustody: "not-checked" as const});
}
