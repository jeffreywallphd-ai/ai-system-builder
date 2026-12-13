import {randomUUID} from "node:crypto";
import {isPassiveHeadlessQuestionData} from "../../../adapters/transport/shared/headless-user-input-boundary";
import {createHeadlessExternalQuestionChannel} from "../../../application/services/headless-user-input/headless-external-question-channel";
import type {HeadlessAppQuestionCaller, HeadlessExternalQuestionCaller} from "../../../application/ports/headless-user-input";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import type {OrganizationRequestContext} from "../../../contracts/organization";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {readHeadlessAppUserInputRequest, readHeadlessExternalUserInputRequest,
  type HeadlessHostIncarnationId, type HeadlessAppUserInputRequest, type HeadlessExternalUserInputRequest} from "../../../contracts/headless";
import {defaultExternalQuestionTemplate, type RootExternalHeadlessQuestionOptions,
  type composeExternalHeadlessQuestionChannel} from "../../shared/composition/composeExternalHeadlessQuestionChannel";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {readOriginalQuestionTemplate} from "../../shared/composition/composeHeadlessQuestionTemplates";
import type {ManagedHeadlessAuthoringRegistration} from "./composeManagedHeadlessAuthoring";

type Principal = Pick<OrganizationRequestContext, "organizationId" | "principalId">;
type Request = HeadlessExternalUserInputRequest | HeadlessAppUserInputRequest;
function workspace(request: Request): WorkspaceId {
  const input = request.input;
  return "workspaceId" in input ? input.workspaceId : input.action === "answer" ? input.answer.target.workspaceId : input.target.workspaceId;
}
const denied = Object.freeze({result: Object.freeze({ok: false, code: "headless.forbidden"} as const), canPublish: () => false});
/** Managed Root policy, separate from app-provider credentials, takeover leases
 * and permission decisions. Every request reauthorizes its original tenant. */
export function composeManagedHeadlessUserInput(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly createNative: (options: RootExternalHeadlessQuestionOptions) => ReturnType<typeof composeExternalHeadlessQuestionChannel> | undefined;
  readonly getTemplate?: RootExternalHeadlessQuestionOptions["getTemplate"];
  readonly isOpen: () => boolean;
  readonly now?: () => number;
}) {
  const {hostIncarnationId, workspaces, contexts, authorization, isOpen, now = Date.now} = options;
  const getTemplate = originalModelMethod(options, "getTemplate", () => new Error("Original question templates are unavailable."));
  const sameTemplate = () => originalModelMethod(options, "getTemplate", () => new Error("Original question templates are unavailable.")) === getTemplate;
  let open = true;
  const live = () => open && isOpen() === true;
  const contextMatches = (principal: Principal) => {
    const context = contexts.getCurrentOrganizationContext();
    return live() && context?.organizationId === principal.organizationId && context.principalId === principal.principalId;
  };
  async function allowed(principal: Principal, workspaceId: WorkspaceId, current: () => boolean) {
    if (!contextMatches(principal) || !current() || !isWorkspaceId(workspaceId)) return;
    const record = await workspaces.readWorkspace(workspaceId);
    if (!contextMatches(principal) || !current() || record?.workspaceId !== workspaceId || record.organizationId !== principal.organizationId || record.status !== "active") return;
    await authorization.authorizeWorkspaceOperation({workspace: record, operation: "headless.questions.interact", requiredScopes: ["workspace:read", "asset:read"]});
    return contextMatches(principal) && current() ? record : undefined;
  }
  const native = options.createNative(Object.freeze<RootExternalHeadlessQuestionOptions>({async getTemplate(owner, templateId, control) {
    if (!sameTemplate()) return;
    const selected = await allowed(owner, owner.workspaceId, () => owner.isCurrent() && control.isCurrent());
    if (!selected || !sameTemplate()) return;
    if (!getTemplate) return defaultExternalQuestionTemplate(templateId, selected.displayName);
    const result = await readOriginalQuestionTemplate(templateId,
      () => Reflect.apply(getTemplate, options, [owner, templateId, control]) as ReturnType<RootExternalHeadlessQuestionOptions["getTemplate"]>);
    return sameTemplate() && await allowed(owner, owner.workspaceId, () => owner.isCurrent() && control.isCurrent()) && sameTemplate() ? result : undefined;
  }}));
  if (!native) return;
  const channel = createHeadlessExternalQuestionChannel({hostIncarnationId, factory: native.factory, now, issueId: randomUUID,
    maximumTurnDurationMs: 60_000, isCurrent: live}); // Same existing app-question turn budget.
  return Object.freeze({hostIncarnationId,
    async execute(raw: HeadlessExternalUserInputRequest, registration: ManagedHeadlessAuthoringRegistration, requestCurrent: () => boolean) {
      const request = isPassiveHeadlessQuestionData(raw) ? readHeadlessExternalUserInputRequest(raw) : undefined;
      if (!request || registration.purpose !== "agent") return denied;
      const workspaceId = workspace(request), originalCurrent = registration.isCurrent;
      const current = () => live() && registration.isCurrent === originalCurrent && originalCurrent() === true;
      const actor = Object.freeze<HeadlessExternalQuestionCaller>({hostIncarnationId, organizationId: registration.organizationId,
        principalId: registration.principalId, workspaceId, registeredClientId: registration.registeredClientId,
        isCurrent: current, isRequestCurrent: requestCurrent,
        authorize: async () => !!await allowed(registration, workspaceId, () => current() && requestCurrent())});
      return channel.execute(request, actor);
    },
    async executeApp(raw: HeadlessAppUserInputRequest, document: Principal & {readonly key: object; isCurrent(): boolean}) {
      const request = isPassiveHeadlessQuestionData(raw) ? readHeadlessAppUserInputRequest(raw) : undefined; if (!request) return denied;
      const workspaceId = workspace(request), current = () => contextMatches(document) && document.isCurrent() === true;
      const actor = Object.freeze<HeadlessAppQuestionCaller>({hostIncarnationId, organizationId: document.organizationId,
        principalId: document.principalId, workspaceId, key: document.key, isCurrent: current,
        authorize: async () => !!await allowed(document, workspaceId, current)});
      return channel.executeApp(request, actor);
    },
    close() {if (!open) return; open = false; channel.close(); native.close();},
    observeOriginalSettlement: native.observeOriginalSettlement,
  });
}
