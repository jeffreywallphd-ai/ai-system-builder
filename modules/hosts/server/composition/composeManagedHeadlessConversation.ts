import type { composeHeadlessConversationExternalEntry } from "../../shared/composition/composeHeadlessConversationExternalEntry";
import {composeHeadlessConversationRegistration, type OriginalHeadlessConversationRegistration,
  type OriginalHeadlessConversationSubmit} from "../../shared/composition/headlessConversationInvocation";
import type { PythonRuntimePort } from "../../../application/ports/runtime";
import {types} from "node:util";
import {captureOriginalConversationTaskRequest} from "../../../adapters/runtime/python/client/originalConversationTaskSession";
import { createStructuredOrganizationRepositories } from "../../../adapters/persistence/organization";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import { createStructuredHeadlessTurnReservation } from "../../../adapters/persistence/system-builder/createStructuredHeadlessTurnReservation";
import { createLocalWorkspaceRepository } from "../../../adapters/persistence/workspace";
import { createLocalExecutionPlanRepositoryAdapter } from "../../../adapters/persistence/execution-plans";
import { createLocalDelegatedConversationTurnAdmission } from "../../../adapters/persistence/conversations/createLocalDelegatedConversationTurnAdmission";
import type { ConversationSessionRepositoryPort } from "../../../application/ports/conversations";
import type { DelegatedConversationTurnAdmissionPort } from "../../../application/ports/conversations/delegated-conversation-turn-admission.port";
import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { HeadlessMessageKeyStorePort } from "../../../application/ports/security";
import { AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy } from "../../../application/services/security";
import type { DelegatedConversationTurnFence } from "../../../application/use-cases/conversations/submit-conversation-turn.use-case";
import { HeadlessApprovedConversationDispatchUseCase } from "../../../application/use-cases/system-run-workflow/headless-approved-conversation-dispatch.use-case";
import type { HeadlessWorkflowMetadataUseCase } from "../../../application/use-cases/system-run-workflow/headless-workflow-metadata.use-case";
import type { TenantPlacementConfig } from "../../../contracts/config";
import { normalizeConversationSessionId } from "../../../contracts/conversations";
import { normalizeExecutionPlanId } from "../../../contracts/execution-plans";
import { HEADLESS_CONTRACT_VERSION, HEADLESS_APPROVED_TURN_OPERATION, isHeadlessHostIncarnationId,
  parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,
  type HeadlessApprovedTurnInput, type HeadlessApprovedTurnResult, type HeadlessHostIncarnationId } from "../../../contracts/headless";
import { isOrganizationId, type OrganizationId, type OrganizationRole } from "../../../contracts/organization";
import { readStrictPassiveRecord } from "../../../contracts/shared";
import type { WorkspaceId } from "../../../contracts/workspace";
import type { ManagedHeadlessAuthoringRegistration } from "./composeManagedHeadlessAuthoring";
import { isHeadlessReadCurrent } from "../../shared/composition/headlessReadCurrent";

const PROFILE = "builtin.workflow.conversation@1.0.0";
const fields = ["workspaceId", "planId", "planRevision", "snapshotRevision", "sessionId", "key", "text"] as const;
const observeScopes = ["workspace:read", "asset:read", "runtime:read", "model:read"] as const;
const dispatchScopes = [...observeScopes, "asset:write"] as const;
const forbidden = { ok: false, code: "headless.forbidden" } as const;
const unavailable = { ok: false, code: "headless.unavailable" } as const;
const unconfirmed = { ok: false, code: "headless.operation-unconfirmed" } as const;
type Actor = { readonly organizationId: OrganizationId; readonly principalId: string; readonly registeredClientId: string };
type OriginalConversation = {
  readonly sessions: Pick<ConversationSessionRepositoryPort, "getConversationSessionById">;
  readonly submit: OriginalHeadlessConversationSubmit;
};

/** Trusted deployment opt-in; existing client registrations alone grant no send capability. */
export function resolveManagedConversationEnablement(value: unknown, registered: boolean): true | undefined {
  if (value === undefined || value === "0") return undefined;
  if (value !== "1") throw new Error("Managed headless conversations require an explicit bounded switch.");
  if (!registered) throw new Error("Managed headless conversations require verified Managed client registrations.");
  return true;
}

/** The Root supplies original organization-pinned application services, never a second chat engine. */
export function composeManagedHeadlessConversation(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly platform: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly placement: TenantPlacementConfig;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly keys: HeadlessMessageKeyStorePort;
  readonly getWorkflowMetadata: () => Pick<HeadlessWorkflowMetadataUseCase, "prepare"> | undefined;
  readonly readRole: (actor: Pick<Actor, "organizationId" | "principalId">) => Promise<OrganizationRole | undefined>;
  readonly openOriginalServices: (options: {
    readonly actor: Actor; readonly documents: StructuredDocumentStore;
    readonly delegatedTurnAdmission: DelegatedConversationTurnAdmissionPort;
    readonly target: Readonly<Pick<HeadlessApprovedTurnInput, "workspaceId" | "planId" | "planRevision" | "snapshotRevision" | "sessionId">>;
    readonly isCurrent: () => boolean;
    readonly stillAllowed: () => Promise<boolean>;
  }) => OriginalConversation;
  readonly isHostCurrent: () => boolean;
  readonly rootConversation?: ReturnType<typeof composeHeadlessConversationExternalEntry> & {waitForOperations(): Promise<void>};
  readonly retainOriginalInvocation?: OriginalHeadlessConversationRegistration["retainOriginalInvocation"];
}) {
  const { hostIncarnationId, platform, rootDirectory, placement } = dependencies;
  if (platform.organizationId !== undefined || !platform.runInOwnedTransaction)
    throw new Error("Managed conversations require the original platform transaction owner.");
  const contexts = dependencies.contexts.getCurrentOrganizationContext.bind(dependencies.contexts);
  const getKey = dependencies.keys.getOrCreate.bind(dependencies.keys);
  const getWorkflowMetadata = dependencies.getWorkflowMetadata.bind(dependencies);
  const readRole = dependencies.readRole.bind(dependencies);
  const openOriginalServices = dependencies.openOriginalServices.bind(dependencies);
  const isHostCurrent = dependencies.isHostCurrent.bind(dependencies);
  const rootConversation = dependencies.rootConversation;
  if (rootConversation && !dependencies.retainOriginalInvocation) throw new Error("Missing original conversation registration.");
  const runRoot = rootConversation?.run.bind(rootConversation);
  const bindOriginalSubmit = composeHeadlessConversationRegistration(dependencies);
  const tasks = new Set<Promise<void>>();
  let open = true;
  const accepting = () => open && isHeadlessReadCurrent(isHostCurrent);

  async function authorize(owner: StructuredDocumentStore, actor: Actor, workspaceId: WorkspaceId, mode: "observe" | "dispatch") {
    if (!accepting()) return false;
    try {
      const documents = owner.forOrganization(actor.organizationId);
      const workspace = await createLocalWorkspaceRepository({ rootDirectory, documents }).readWorkspace(workspaceId);
      if (!workspace || workspace.workspaceId !== workspaceId || workspace.organizationId !== actor.organizationId || workspace.status !== "active") return false;
      const policy = createOrganizationAuthorizationPolicy({ ...createStructuredOrganizationRepositories(owner), tenantPlacement: placement });
      const authorization = new AuthorizeWorkspaceOperationService({
        organizationContext: { getCurrentOrganizationContext: () => ({ organizationId: actor.organizationId, principalId: actor.principalId }) },
        authorizer: { async execute(input) {
          if (!(await policy.authorize(input)).allowed) throw new Error("Conversation access is unavailable.");
        } },
      });
      await authorization.authorizeWorkspaceOperation({ workspace, operation: `headless.conversation.${mode}`,
        requiredScopes: mode === "dispatch" ? dispatchScopes : observeScopes });
      return accepting();
    } catch { return false; }
  }
  const reservations = createStructuredHeadlessTurnReservation({ documents: platform,
    authorize: (owner, scope, mode) => authorize(owner, scope, scope.workspaceId, mode) });

  function admission(registration: ManagedHeadlessAuthoringRegistration, requestCurrent: () => boolean) {
    const { organizationId, principalId, registeredClientId, purpose } = registration;
    if (purpose !== "agent" || !isOrganizationId(organizationId) || !isHeadlessHostIncarnationId(registeredClientId)) return undefined;
    let registrationCurrent: () => boolean;
    let initialContext: ReturnType<typeof contexts>;
    try {
      registrationCurrent = registration.isCurrent.bind(registration);
      initialContext = contexts();
    } catch { return undefined; }
    if (initialContext?.organizationId !== organizationId || initialContext.principalId !== principalId) return undefined;
    const request = Object.freeze({ ...initialContext });
    const sameRequest = () => {
      const context = contexts();
      return context?.organizationId === request.organizationId && context.principalId === request.principalId &&
        context.requestId === request.requestId && context.correlationId === request.correlationId;
    };
    const actor = Object.freeze({ organizationId, principalId, registeredClientId });
    let retired = false;
    let linked = false;
    const current = () => {
      if (retired) return false;
      try {
        if (!accepting() || registration.purpose !== purpose || registration.organizationId !== organizationId ||
            registration.principalId !== principalId || registration.registeredClientId !== registeredClientId) retired = true;
        // A durable original turn retains its business owner. Token/HTTP expiry
        // still guards admission and outward replies, not the accepted task's custody.
        if (!linked) {
          if (!isHeadlessReadCurrent(requestCurrent) || !isHeadlessReadCurrent(registrationCurrent) || !sameRequest())
            retired = true;
        }
      } catch { retired = true; }
      return !retired;
    };
    return { actor, current, isLinked: () => linked, link() { if (current()) linked = true; return linked; },
      canPublish() { try { return current() && isHeadlessReadCurrent(requestCurrent) && isHeadlessReadCurrent(registrationCurrent) && sameRequest(); } catch { return false; } } };
  }

  return {
    async canPrepare(workspaceId: WorkspaceId, registration: ManagedHeadlessAuthoringRegistration, requestCurrent: () => boolean) {
      const access = admission(registration, requestCurrent);
      if (!access?.current() || !await authorize(platform, access.actor, workspaceId, "dispatch") || !access.current()) return false;
      try {
        const key = await getKey(access.actor.organizationId);
        return access.current() && key !== undefined && await key.isCurrent() === true && access.current();
      } catch { return false; }
    },
    async execute(raw: unknown, registration: ManagedHeadlessAuthoringRegistration, requestCurrent: () => boolean): Promise<HeadlessApprovedTurnResult> {
      const access = admission(registration, requestCurrent);
      if (!access?.current()) return forbidden;
      let parsed: ReturnType<typeof parseHeadlessApprovedTurnRequest>;
      try { parsed = parseHeadlessApprovedTurnRequest({ version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_APPROVED_TURN_OPERATION,
        input: { ...readStrictPassiveRecord(raw, fields), hostIncarnationId } }, hostIncarnationId); }
      catch { return { ok: false, code: "headless.invalid-request" }; }
      if (!parsed.ok) return parsed;
      const { hostIncarnationId: _host, ...target } = parsed.request.input;
      const input = Object.freeze(target);
      const { actor, current } = access;
      const { workspaceId, planId, planRevision, snapshotRevision, sessionId } = input;
      try {
        if (!await authorize(platform, actor, workspaceId, "observe") || !current()) return forbidden;
        const lease = await getKey(actor.organizationId);
        if (!current()) return forbidden;
        if (!lease) return unavailable;
        const fingerprint = lease.fingerprint.bind(lease), keyCurrent = lease.isCurrent.bind(lease);
        const live = async (mode: "observe" | "dispatch") => current() &&
          (access.isLinked() || await keyCurrent() === true) && await authorize(platform, actor, workspaceId, mode) && current();
        const documents = platform.forOrganization(actor.organizationId);
        const delegatedTurnAdmission = createLocalDelegatedConversationTurnAdmission({ rootDir: rootDirectory, documents,
          platform: { documents: platform, async authorize(owner, id, originalPlanId, revision) {
            if (id !== workspaceId || originalPlanId !== planId || revision !== planRevision || !current() ||
                (!access.isLinked() && await keyCurrent() !== true) || !await authorize(owner, actor, id, "dispatch")) return false;
            const plan = await createLocalExecutionPlanRepositoryAdapter({ rootDir: rootDirectory, documents: owner.forOrganization(actor.organizationId) })
              .getExecutionPlanById(id, normalizeExecutionPlanId(planId));
            return plan?.id === planId && plan.workspaceId === id && plan.updatedAt === planRevision &&
              plan.status === "ready-for-review" && !plan.archivedAt && current();
          } },
        });
        if (!await live("observe")) return forbidden;
        const original = openOriginalServices(Object.freeze({ actor, documents, delegatedTurnAdmission,
          target: Object.freeze({ workspaceId, planId, planRevision, snapshotRevision, sessionId }),
          isCurrent: current, stillAllowed: () => live("dispatch") }));
        const readSessionMethod = original.sessions.getConversationSessionById.bind(original.sessions);
        const submit = bindOriginalSubmit(original.submit);
        const readSession = async () => {
          const value = await readSessionMethod(workspaceId, normalizeConversationSessionId(sessionId));
          return value?.workspaceId === workspaceId && value.id === sessionId && value.sourceExecutionPlanId === planId ? value : undefined;
        };
        const prepared = async () => {
          if (!await live("dispatch")) return false;
          const role = await readRole(actor);
          const workflows = getWorkflowMetadata();
          if (!role || !workflows || !current()) return false;
          const prepare = workflows.prepare.bind(workflows);
          const allowed = async (id: WorkspaceId) => id === workspaceId && await live("dispatch") && await readRole(actor) === role && current();
          const result = await prepare(workspaceId, {
            profileId: PROFILE, source: { kind: "reviewed-execution-plan", sourceId: planId, sourceRevision: planRevision },
          }, { context: { actorId: actor.principalId, organizationId: actor.organizationId, authenticated: true, roles: [role] },
            canRead: allowed, canDiscoverApprovedTurns: allowed });
          return result.ok && result.value.profile.availability === "available" && result.value.snapshotRevision === snapshotRevision &&
            result.value.approvedSessionIds?.includes(sessionId) === true && await allowed(workspaceId);
        };
        const validate: DelegatedConversationTurnFence["validate"] = async check => {
          if (check.workspaceId !== workspaceId || check.sessionId !== sessionId || check.planId !== planId ||
              check.planRevision !== planRevision || check.snapshotRevision !== snapshotRevision || !await live("dispatch")) return false;
          if (check.phase === "before-record") return prepared();
          const session = await readSession();
          return Boolean(access.isLinked() && check.turnId && session?.turnIds.some(id => id === check.turnId) &&
            session.executionApprovalId === check.approvalId && session.runtimeReferenceId === check.runtimeReferenceId && await live("dispatch"));
        };
        let originalScheduled = false;
        const dispatch = new HeadlessApprovedConversationDispatchUseCase({ reservations, fingerprint,
          submit: (command, delegated) => submit(command, { planId, planRevision, snapshotRevision, validate, isCurrent: current,
            async onAdmitted(reference) {
              const result = readHeadlessApprovedTurnResult({ ok: true, value: reference });
              const session = result.ok ? await readSession() : undefined;
              if (!result.ok || !session?.turnIds.some(id => id === result.value.turnId) || !await live("dispatch") || !access.link()) return false;
              return await delegated.onAdmitted?.(result.value) === true;
            } }),
          runOwned(work) {
            if (!current() || tasks.size >= 1) return false;
            const task = Promise.resolve().then(work).catch(() => {});
            tasks.add(task);
            originalScheduled = true;
            void task.then(() => { tasks.delete(task); });
            return true;
          },
        });
        const scope = Object.freeze({ ...actor, workspaceId });
        const grant = Object.freeze({ scope, isCurrent: current,
          canObserve: async () => await live("observe") && Boolean(await readSession()) && await live("observe"), canDispatch: prepared });
        const reply = (result: Awaited<ReturnType<typeof dispatch.execute>>): HeadlessApprovedTurnResult => {
          if (!access.canPublish()) return forbidden;
          switch (result.kind) {
            case "observed": return { ok: true, value: result.reference };
            case "conflict": return { ok: false, code: "headless.idempotency-conflict" };
            case "expired": return { ok: false, code: "headless.idempotency-expired" };
            case "capacity": return { ok: false, code: "headless.operation-capacity" };
            case "denied": return forbidden;
            case "invalid": return { ok: false, code: "headless.invalid-request" };
            default: return unconfirmed;
          }
        };
        if (!runRoot) return reply(await dispatch.execute(input, grant));
        const existing = await dispatch.observeExisting(input, grant);
        if (existing.kind !== "absent") return reply(existing);
        if (!await prepared() || !access.canPublish()) return forbidden;
        const request = Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_APPROVED_TURN_OPERATION,
          input: Object.freeze({...input, hostIncarnationId})});
        const result = await runRoot(request, Object.freeze({...scope, isCurrent: current}), access.canPublish,
          async proveNoOriginalWork => {
            const result = await dispatch.execute(input, grant);
            if (!originalScheduled && result.kind !== "unconfirmed" && result.kind !== "absent") proveNoOriginalWork();
            return reply(result);
          });
        if (result.ok && !await grant.canObserve()) return forbidden;
        return access.canPublish() ? result : forbidden;
      } catch { return unconfirmed; }
    },
    stopAdmission() { open = false; rootConversation?.closeAdmission(); },
    async drain() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([Promise.all([...tasks, rootConversation?.waitForOperations()]).then(async () => {
          if (rootConversation && !await rootConversation.observeOriginalSettlement())
            throw new Error("Original Managed conversation native settlement remains pending.");
        }), new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("Original Managed conversation settlement remains pending.")), 5_000);
        })]);
      } finally { clearTimeout(timer); }
    },
  };
}


/** Preserve the original installed runtime; fence effects in their own caller
 * continuation, not only inside an awaited permission helper. */
export function createManagedConversationRuntime(options: {
  readonly originalRuntime: PythonRuntimePort;
  readonly startInstalledWorker: () => Promise<void>;
  readonly isHostCurrent: () => boolean;
  readonly isCurrent: () => boolean;
  readonly stillAllowed: () => Promise<boolean>;
  readonly organizationId: OrganizationId;
  readonly workspaceId: WorkspaceId;
  readonly sessionId: string;
}): PythonRuntimePort {
  const { organizationId, workspaceId, sessionId } = options;
  const runtime = options.originalRuntime;
  if (types.isProxy(runtime)) throw new Error("Original conversation runtime scope is unavailable.");
  const start = runtime.startTask.bind(runtime), health = runtime.getHealthStatus.bind(runtime);
  const startWorker = options.startInstalledWorker.bind(options);
  const host = options.isHostCurrent.bind(options), request = options.isCurrent.bind(options);
  const policy = options.stillAllowed.bind(options);
  const current = () => isHeadlessReadCurrent(host) && isHeadlessReadCurrent(request);
  const allowed = async () => current() && await policy() === true && current();
  const unavailable = () => new Error("Original conversation runtime scope is unavailable.");
  const preparedProperty = types.isProxy(runtime) ? undefined : Object.getOwnPropertyDescriptor(runtime, "prepareConversationTask");
  if (types.isProxy(runtime) || preparedProperty && (!("value" in preparedProperty) || preparedProperty.value !== undefined &&
      (typeof preparedProperty.value !== "function" || types.isProxy(preparedProperty.value))) ||
      !preparedProperty && "prepareConversationTask" in runtime) throw unavailable();
  const prepare = preparedProperty?.value?.bind(runtime) as PythonRuntimePort["prepareConversationTask"];
  // Refuse unrelated active fields before spread could invoke a getter.
  const contextProperty = Object.getOwnPropertyDescriptor(runtime, "prepareContextTask");
  if (contextProperty && !("value" in contextProperty)) throw unavailable();
  const validationProperty = Object.getOwnPropertyDescriptor(runtime, "prepareValidationTask");
  if (validationProperty && !("value" in validationProperty)) throw unavailable();
  const downloadProperty = Object.getOwnPropertyDescriptor(runtime, "prepareModelDownloadTask");
  if (downloadProperty && !("value" in downloadProperty)) throw unavailable();
  return { ...runtime,
    prepareModelDownloadTask: undefined,
    prepareContextTask: undefined,
    prepareValidationTask: undefined,
    prepareConversationTask: prepare ? async (input, admission) => {
      // Never inherit a spread preparation method that bypasses this scope.
      const captured = captureOriginalConversationTaskRequest(input), metadata = captured.metadata!;
      if (metadata.workspaceId !== workspaceId || metadata.conversationSessionId !== sessionId || metadata.operation !== "conversation.turn.invoke" ||
          metadata.organizationId !== undefined && metadata.organizationId !== organizationId ||
          !admission || typeof admission !== "object" || types.isProxy(admission)) throw unavailable();
      const fields = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
      if (Object.keys(fields).length !== 2 || typeof fields.assertCurrent !== "function" || typeof fields.assertAllowed !== "function" ||
          types.isProxy(fields.assertCurrent) || types.isProxy(fields.assertAllowed)) throw unavailable();
      const callerCurrent = fields.assertCurrent.bind(admission), callerAllowed = fields.assertAllowed.bind(admission);
      const scoped = Object.freeze({
        assertCurrent() {
          if (!current()) throw unavailable();
          const latest = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
          if (latest.assertCurrent !== fields.assertCurrent || latest.assertAllowed !== fields.assertAllowed) throw unavailable();
          const value: unknown = callerCurrent();
          if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
          if (value !== undefined || !current()) throw unavailable();
        },
        async assertAllowed() {
          scoped.assertCurrent(); if (!await allowed() || !current()) throw unavailable();
          if (await callerAllowed() !== undefined) throw unavailable();
          scoped.assertCurrent();
        },
      });
      await scoped.assertAllowed(); scoped.assertCurrent();
      await startWorker();
      await scoped.assertAllowed(); scoped.assertCurrent();
      const original = await prepare({...captured, metadata: {...metadata, organizationId}}, scoped);
      try {await scoped.assertAllowed(); scoped.assertCurrent();}
      catch {
        // Preparation starts no model. Close only this original unissued
        // capability; malformed or uncertain producers grant no cleanup proof.
        try {
          if (original && !types.isProxy(original)) {
            const unused = Object.getOwnPropertyDescriptor(original, "releaseUnused");
            if (unused && "value" in unused && typeof unused.value === "function" && !types.isProxy(unused.value)) {
              const value: unknown = Reflect.apply(unused.value, original, []);
              if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
            }
          }
        } catch { /* Original preparation remains retained when closure is unknown. */ }
        throw unavailable();
      }
      if (!original) return undefined; // Explicit old capability absence, no proof.
      if (types.isProxy(original)) throw unavailable();
      const methods = readStrictPassiveRecord(original, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
      if (Object.keys(methods).length !== 6 || Object.values(methods).some(value => typeof value !== "function" || types.isProxy(value))) throw unavailable();
      const bind = (key: string) => (...args: unknown[]) => Reflect.apply(methods[key] as Function, original, args);
      const originalStart = bind("start"), read = bind("read"), cancel = bind("cancel"), cache = bind("isSettled"),
        refresh = bind("refreshSettlement"), unused = bind("releaseUnused");
      return Object.freeze({
        async start() {await scoped.assertAllowed(); scoped.assertCurrent(); return originalStart();},
        read: async () => read(), cancel: async () => cancel(),
        isSettled: () => {
          const value = cache(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {}); return value === true;
        },
        refreshSettlement: async () => await refresh() === true,
        releaseUnused: () => {
          const value = unused(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {}); return value === true;
        },
      });
    } : undefined,
    async getHealthStatus() {
      if (!await allowed() || !current()) throw unavailable();
      await startWorker();
      if (!await allowed() || !current()) throw unavailable();
      return health();
    },
    async startTask(request) {
      const metadata = { ...request.metadata };
      if (request.taskType !== "conversation-text-generation" || metadata.workspaceId !== workspaceId ||
          metadata.conversationSessionId !== sessionId || metadata.operation !== "conversation.turn.invoke" ||
          (metadata.organizationId !== undefined && metadata.organizationId !== organizationId)) throw unavailable();
      const captured = { ...request, metadata: { ...metadata, organizationId } };
      if (!await allowed() || !current()) throw unavailable();
      // Original ACK ownership survives a later withdrawal; never replace it.
      return start(captured);
    },
  };
}
