import {types} from "node:util";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import {isPassiveHeadlessQuestionData} from "../../../adapters/transport/shared/headless-user-input-boundary";
import {HEADLESS_USER_INPUT_LIMITS as limits, isHeadlessHostIncarnationId, readHeadlessUserInputFormProposal,
  type HeadlessExternalInputTemplateId, type HeadlessHostIncarnationId, type HeadlessUserInputFormProposal} from "../../../contracts/headless";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {IngestionTaskRecord} from "../../../contracts/ingestion";
import type {HeadlessQuestionToolTemplate} from "../../../application/services/headless-user-input/headless-question-tool-broker";
import type {HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import {originalModelMethod, originalModelServiceMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {defaultExternalQuestionTemplate} from "./composeExternalHeadlessQuestionChannel";

export interface HeadlessQuestionTemplateActor {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly organizationId: OrganizationId;
  readonly principalId: string;
  readonly workspaceId: WorkspaceId;
  isCurrent(): boolean;
}
export interface HeadlessQuestionTemplateScope {
  readonly organizationId: OrganizationId;
  readonly principalId: string;
  readonly workspaceId: WorkspaceId;
}
export interface PreparedHeadlessQuestionTemplate extends HeadlessQuestionToolTemplate {
  readonly proposal: HeadlessUserInputFormProposal;
}
const unavailable = () => new Error("Current question choices are unavailable.");
const scopeKeys = ["hostIncarnationId", "organizationId", "principalId", "workspaceId"] as const;
function field(raw: unknown, key: string, optional = false): unknown {
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw unavailable();
  const descriptor = Object.getOwnPropertyDescriptor(raw, key);
  if (!descriptor && optional) return;
  if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw unavailable();
  return descriptor.value;
}
function rows(raw: unknown, maximum: number): readonly unknown[] {
  if (types.isProxy(raw) || !Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype ||
      raw.length > maximum || Reflect.ownKeys(raw).length !== raw.length + 1) throw unavailable();
  return Array.from({length: raw.length}, (_, index) => field(raw, String(index)));
}
/** Observe a genuine original return before awaiting. Box its fulfillment so an
 * active result is never assimilated by another Promise. Unknown I/O cannot
 * manufacture a completed template read or retire its enclosing native frame. */
async function readOriginalQuestionData<T>(operation: () => Promise<T>): Promise<{readonly value: T}> {
  const pending = operation();
  const observed = observeOriginalHeadlessPromise(pending, value => Object.freeze({value}), () => {throw unavailable();});
  if (!observed) return new Promise<never>(() => {});
  if (Object.getOwnPropertyDescriptor(pending, "then")) {
    void Promise.prototype.then.call(observed, undefined, () => {});
    return new Promise<never>(() => {});
  }
  const boxed = await observed as {readonly value: T};
  return Object.freeze({value: boxed.value});
}
function template(id: HeadlessExternalInputTemplateId, proposal: unknown): PreparedHeadlessQuestionTemplate | undefined {
  const parsed = readHeadlessUserInputFormProposal(proposal);
  return parsed ? Object.freeze({id, proposal: parsed}) : undefined;
}

/** Fence the provider's original Promise and its fulfillment before an async
 * Root wrapper can assimilate an active return. Only detached neutral data can
 * leave this boundary. Unknown original I/O stays pending in the caller. */
export async function readOriginalQuestionTemplate(id: HeadlessExternalInputTemplateId,
  read: () => Promise<HeadlessQuestionToolTemplate | undefined>): Promise<PreparedHeadlessQuestionTemplate | undefined> {
  const result = await readOriginalQuestionData(read);
  if (result.value === undefined) return;
  try {
    if (!isPassiveHeadlessQuestionData(result.value)) return;
    const selected = readStrictPassiveRecord(copyBoundedPassiveData(result.value), ["id", "proposal"]);
    if (Object.keys(selected).length !== 2 || selected.id !== id) return;
    return template(id, selected.proposal);
  } catch {return;}
}

/** Read-only Root composition shared by the app and original external channel.
 * It prepares ordinary choices; it never resolves them into executable commands,
 * changes Settings, starts a runtime, or grants action/disclosure permission. */
export function composeHeadlessQuestionTemplates(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly isCurrent: (scope: HeadlessQuestionTemplateScope) => boolean;
  readonly readSources?: (scope: HeadlessQuestionTemplateScope, limit: number, isCurrent: () => boolean) => Promise<readonly IngestionTaskRecord[]>;
}) {
  if (types.isProxy(options) || !isHeadlessHostIncarnationId(field(options, "hostIncarnationId"))) throw unavailable();
  const host = field(options, "hostIncarnationId"), workspaces = field(options, "workspaces") as typeof options.workspaces,
    authorization = field(options, "authorization") as typeof options.authorization;
  const rootCurrent = originalModelMethod(options, "isCurrent", unavailable);
  const readWorkspace = originalModelServiceMethod(workspaces, "readWorkspace", unavailable);
  const authorize = originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable);
  const readSources = originalModelMethod(options, "readSources", unavailable);
  if (!rootCurrent) throw unavailable();
  const capturedRootCurrent = rootCurrent;
  const fixed = () => field(options, "hostIncarnationId") === host && field(options, "workspaces") === workspaces && field(options, "authorization") === authorization &&
    originalModelMethod(options, "isCurrent", unavailable) === rootCurrent && originalModelMethod(options, "readSources", unavailable) === readSources &&
    originalModelServiceMethod(workspaces, "readWorkspace", unavailable) === readWorkspace &&
    originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable) === authorize;

  async function prepare(owner: HeadlessQuestionTemplateActor, control: HeadlessToolCallContext,
    only?: HeadlessExternalInputTemplateId): Promise<readonly PreparedHeadlessQuestionTemplate[] | undefined> {
    try {
      if (types.isProxy(owner) || types.isProxy(control)) return;
      const captured = Object.fromEntries(scopeKeys.map(key => [key, field(owner, key)]));
      if (captured.hostIncarnationId !== host || !isOrganizationId(captured.organizationId) || !isWorkspaceId(captured.workspaceId) ||
          typeof captured.principalId !== "string" || !captured.principalId || captured.principalId.length > 200) return;
      const scope: HeadlessQuestionTemplateScope = Object.freeze({organizationId: captured.organizationId,
        principalId: captured.principalId, workspaceId: captured.workspaceId});
      const ownerCurrent = originalModelMethod(owner, "isCurrent", unavailable), controlCurrent = originalModelMethod(control, "isCurrent", unavailable);
      if (!ownerCurrent || !controlCurrent) return;
      const same = () => fixed() && scopeKeys.every(key => field(owner, key) === captured[key]) &&
        originalModelMethod(owner, "isCurrent", unavailable) === ownerCurrent && originalModelMethod(control, "isCurrent", unavailable) === controlCurrent;
      const current = () => originalModelPositive(() => same() &&
        originalModelPositive(() => Reflect.apply(ownerCurrent, owner, [])) &&
        originalModelPositive(() => Reflect.apply(controlCurrent, control, [])) &&
        originalModelPositive(() => Reflect.apply(capturedRootCurrent, options, [scope])) && same());
      if (!current()) return;
      const allowedWorkspace = async () => {
        if (!current()) return;
        const workspaceBox = await readOriginalQuestionData(() => Reflect.apply(readWorkspace, workspaces, [scope.workspaceId]));
        if (!current() || !isPassiveHeadlessQuestionData(workspaceBox.value)) return;
        const selected = copyBoundedPassiveData(workspaceBox.value);
        if (Buffer.byteLength(JSON.stringify(selected), "utf8") > limits.requestBytes ||
            field(selected, "workspaceId") !== scope.workspaceId || field(selected, "organizationId") !== scope.organizationId ||
            field(selected, "status") !== "active" || typeof field(selected, "displayName") !== "string") return;
        const allowed = await readOriginalQuestionData(() => Reflect.apply(authorize, authorization, [{workspace: selected, operation: "headless.questions.templates",
          requiredScopes: ["workspace:read", "asset:read"]}])) as {value: unknown};
        return current() && allowed.value === undefined ? selected : undefined;
      };
      const selected = await allowedWorkspace();
      if (!selected || !current()) return;
      const result: PreparedHeadlessQuestionTemplate[] = [];
      let sourceSelected = false;
      for (const id of ["workspace", "data-licenses", "system-details"] as const) {
        if (only && only !== id) continue;
        const value = defaultExternalQuestionTemplate(id, field(selected, "displayName") as string);
        const valid = value && template(id, value.proposal); if (valid) result.push(valid);
      }
      if (!only || only === "training-settings") {
        const valid = template("training-settings", {kind: "form", purpose: "configuration", title: "Choose training preferences",
          explanation: "These are draft preferences. The training preview checks the model and active app limits. Your answer does not start training or approve any action.",
          fields: [
            {id: "max_steps", kind: "number", label: "Maximum training steps", required: true, min: 1, max: 1000, integer: true, default: 8},
            {id: "batch_size", kind: "number", label: "Examples per batch", required: true, min: 1, max: 8, integer: true, default: 1},
            {id: "learning_rate", kind: "number", label: "Learning rate", required: true, min: 0.000001, max: 0.01, integer: false, default: 0.0002},
            {id: "seed", kind: "number", label: "Repeatable random seed", required: true, min: 0, max: 2147483647, integer: true, default: 0},
          ]});
        if (valid) result.push(valid);
      }
      if ((!only || only === "sources") && readSources) {
        try {
        // Same scope as the existing ingestion list use case. No file bytes,
        // output paths, provider URLs or credentials enter these choices.
        const allowedSources = await readOriginalQuestionData(() => Reflect.apply(authorize, authorization, [{workspace: selected, operation: "ingestion.task.list",
          requiredScopes: ["artifact:read"]}])) as {value: unknown};
        if (!current() || allowedSources.value !== undefined) return;
        const sourceBox = await readOriginalQuestionData(() => Reflect.apply(readSources, options, [scope, limits.choices + 1, current]));
        if (!current()) return;
        const choices: {id: string; label: string}[] = [];
        if (sourceBox.value !== undefined) for (const row of rows(sourceBox.value, limits.choices + 1)) {
          if (field(row, "workspaceId") !== scope.workspaceId || field(row, "organizationId", true) !== undefined &&
              field(row, "organizationId") !== scope.organizationId) return;
          if (field(row, "status") !== "succeeded" || field(row, "cleanupPending") !== false) continue;
          const id = field(row, "taskId"), files = field(row, "files");
          if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) ||
              types.isProxy(files) || !Array.isArray(files) || files.length === 0) return;
          const first = field(files, "0"), name = field(first, "fileName");
          if (typeof name !== "string" || name.length < 1 || name.length > 140 || /[\\/]/.test(name)) return;
          choices.push({id, label: `${name} · ${id.slice(-8)}`});
        }
        const visible = choices.slice(0, limits.choices);
        if (visible.length) {
          const valid = template("sources", {kind: "form", purpose: "resource-selection", title: "Choose saved imports",
            explanation: "Choose recent completed imports. The assistant can inspect each import before proposing files. An answer does not approve processing or sharing.",
            fields: [{id: "sources", kind: "multiple-choice", label: "Saved imports", required: true,
              help: "Only the recent imports shown here can be selected. Use Data to find another import.",
              choices: visible, minItems: 1, maxItems: visible.length}]});
          if (valid) {result.push(valid); sourceSelected = true;}
        }
        } catch {
          // A known denied/failed read supplies no source choices. It cannot
          // disable independently authorized static questions. Unknown I/O
          // never reaches this catch: the original read retains its pending state.
          if (only === "sources") return;
        }
      }
      // A delayed inventory cannot publish an earlier permission or workspace
      // snapshot. Source answers will still need fresh original plan admission.
      const fresh = await allowedWorkspace();
      if (!fresh || !current() || ["workspaceId", "organizationId", "displayName", "status"].some(key => field(fresh, key) !== field(selected, key))) return;
      if (sourceSelected) {
        const allowed = await readOriginalQuestionData(() => Reflect.apply(authorize, authorization, [{workspace: fresh, operation: "ingestion.task.list",
          requiredScopes: ["artifact:read"]}])) as {value: unknown};
        if (!current() || allowed.value !== undefined) return;
      }
      return current() ? Object.freeze(result) : undefined;
    } catch {return;}
  }
  return Object.freeze({getTemplates: (owner: HeadlessQuestionTemplateActor, control: HeadlessToolCallContext) => prepare(owner, control),
    async getTemplate(owner: HeadlessQuestionTemplateActor, id: HeadlessExternalInputTemplateId, control: HeadlessToolCallContext) {
      return (await prepare(owner, control, id))?.find(value => value.id === id);
    }});
}
