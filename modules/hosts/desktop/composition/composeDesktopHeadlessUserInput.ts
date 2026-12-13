import {randomUUID} from "node:crypto";
import {isPassiveHeadlessQuestionData} from "../../../adapters/transport/shared/headless-user-input-boundary";
import {createHeadlessExternalQuestionChannel} from "../../../application/services/headless-user-input/headless-external-question-channel";
import type {HeadlessAppQuestionCaller, HeadlessExternalQuestionCaller} from "../../../application/ports/headless-user-input";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {readHeadlessAppUserInputRequest, readHeadlessExternalUserInputRequest,
  type HeadlessHostIncarnationId, type HeadlessAppUserInputRequest, type HeadlessExternalUserInputRequest} from "../../../contracts/headless";
import type {DesktopHeadlessAuthoringWireGrant} from "../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import {defaultExternalQuestionTemplate, type RootExternalHeadlessQuestionOptions,
  type composeExternalHeadlessQuestionChannel} from "../../shared/composition/composeExternalHeadlessQuestionChannel";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {readOriginalQuestionTemplate} from "../../shared/composition/composeHeadlessQuestionTemplates";

type Request = HeadlessExternalUserInputRequest | HeadlessAppUserInputRequest;
function workspace(request: Request): WorkspaceId {
  const input = request.input;
  return "workspaceId" in input ? input.workspaceId : input.action === "answer" ? input.answer.target.workspaceId : input.target.workspaceId;
}
const denied = Object.freeze({result: Object.freeze({ok: false, code: "headless.forbidden"} as const), canPublish: () => false});
/** Actual local Root identity and workspace policy. No provider key, pairing
 * decision, window focus or privileged approval is required for ordinary input. */
export function composeDesktopHeadlessUserInput(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly identity: LocalIdentityProfile;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly createNative: (options: RootExternalHeadlessQuestionOptions) => ReturnType<typeof composeExternalHeadlessQuestionChannel> | undefined;
  readonly getTemplate?: RootExternalHeadlessQuestionOptions["getTemplate"];
  readonly isOpen: () => boolean;
  readonly now?: () => number;
}) {
  const {hostIncarnationId, identity, workspaces, authorization, isOpen, now = Date.now} = options;
  const getTemplate = originalModelMethod(options, "getTemplate", () => new Error("Original question templates are unavailable."));
  const sameTemplate = () => originalModelMethod(options, "getTemplate", () => new Error("Original question templates are unavailable.")) === getTemplate;
  let open = true;
  const live = () => open && isOpen() === true;
  async function allowed(workspaceId: WorkspaceId, current: () => boolean) {
    if (!live() || !current() || !isWorkspaceId(workspaceId)) return;
    const record = await workspaces.readWorkspace(workspaceId);
    if (!live() || !current() || record?.workspaceId !== workspaceId || record.organizationId !== identity.organizationId || record.status !== "active") return;
    await authorization.authorizeWorkspaceOperation({workspace: record, operation: "headless.questions.interact", requiredScopes: ["workspace:read", "asset:read"]});
    return live() && current() ? record : undefined;
  }
  const native = options.createNative(Object.freeze<RootExternalHeadlessQuestionOptions>({async getTemplate(owner, templateId, control) {
    if (!sameTemplate() || owner.organizationId !== identity.organizationId || owner.principalId !== identity.principalId) return;
    const selected = await allowed(owner.workspaceId, () => owner.isCurrent() && control.isCurrent());
    if (!selected || !sameTemplate()) return;
    if (!getTemplate) return defaultExternalQuestionTemplate(templateId, selected.displayName);
    const result = await readOriginalQuestionTemplate(templateId,
      () => Reflect.apply(getTemplate, options, [owner, templateId, control]) as ReturnType<RootExternalHeadlessQuestionOptions["getTemplate"]>);
    return sameTemplate() && await allowed(owner.workspaceId, () => owner.isCurrent() && control.isCurrent()) && sameTemplate() ? result : undefined;
  }}));
  if (!native) return;
  const channel = createHeadlessExternalQuestionChannel({hostIncarnationId, factory: native.factory, now, issueId: randomUUID,
    maximumTurnDurationMs: 60_000, isCurrent: live}); // Existing app-question turn budget.
  return Object.freeze({hostIncarnationId,
    async execute(raw: HeadlessExternalUserInputRequest, grant: DesktopHeadlessAuthoringWireGrant, requestCurrent: () => boolean) {
      const request = isPassiveHeadlessQuestionData(raw) ? readHeadlessExternalUserInputRequest(raw) : undefined;
      if (!request || grant.organizationId !== identity.organizationId || grant.principalId !== identity.principalId || !grant.isCurrent) return denied;
      const workspaceId = workspace(request), originalCurrent = grant.isCurrent;
      const current = () => live() && grant.isCurrent === originalCurrent && originalCurrent() === true && grant.workspaceIds.includes(workspaceId);
      const actor = Object.freeze<HeadlessExternalQuestionCaller>({hostIncarnationId, organizationId: identity.organizationId,
        principalId: identity.principalId, workspaceId, registeredClientId: grant.registeredClientId,
        isCurrent: current, isRequestCurrent: requestCurrent, authorize: async () => !!await allowed(workspaceId, current)});
      return channel.execute(request, actor);
    },
    async executeApp(raw: HeadlessAppUserInputRequest, document: {readonly key: object; isCurrent(): boolean}) {
      const request = isPassiveHeadlessQuestionData(raw) ? readHeadlessAppUserInputRequest(raw) : undefined; if (!request) return denied;
      const workspaceId = workspace(request), current = () => live() && document.isCurrent() === true;
      const actor = Object.freeze<HeadlessAppQuestionCaller>({hostIncarnationId, organizationId: identity.organizationId,
        principalId: identity.principalId, workspaceId, key: document.key, isCurrent: current,
        authorize: async () => !!await allowed(workspaceId, current)});
      return channel.executeApp(request, actor);
    },
    close() {if (!open) return; open = false; channel.close(); native.close();},
    observeOriginalSettlement: native.observeOriginalSettlement,
  });
}
