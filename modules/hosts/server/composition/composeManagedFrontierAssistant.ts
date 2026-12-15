import {createHash, randomBytes} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {isDesktopHeadlessClientId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {createFrontierAssistantFailure} from "../../../contracts/frontier-assistant";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {InAppAssistantCaller, InAppAssistantHostPort, InAppAssistantSourceFactory} from "../../../application/ports/frontier-assistant";
import {IN_APP_ASSISTANT_SESSION_CAPACITY} from "../../../application/services/frontier-assistant/in-app-assistant.service";
import {originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {FrontierAssistantApiDocumentControl} from "../../../adapters/transport/api-express/frontier-assistant/registerFrontierAssistantApiRoutes";
import type {ManagedHeadlessBrowserIdentity} from "../security/resolveManagedHeadlessClientPolicy";
import {composeInAppAssistantDocuments} from "../../shared/composition/composeInAppAssistantDocuments";
import {hasFrozenOwnDataValues} from "../../shared/composition/frozenSourceRecord";

const unavailable = () => new Error("Managed assistant ownership is unavailable.");
const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
function positive(run: () => unknown) {
  try {const value = run();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}
interface Browser {
  readonly organizationId: OrganizationId;
  readonly principalId: string;
  readonly clientId: string;
  readonly binding: object;
  current(): boolean;
  same(other: Browser): boolean;
}
function browser(raw: ManagedHeadlessBrowserIdentity): Browser {
  if (types.isProxy(raw)) throw unavailable();
  const keys = ["purpose", "organizationId", "principalId", "registeredClientId", "credentialBinding", "isCurrent"] as const;
  const fields = readStrictPassiveRecord(raw, keys), binding = fields.credentialBinding;
  if (Object.keys(fields).length !== keys.length || fields.purpose !== "browser" || !isOrganizationId(fields.organizationId) ||
      typeof fields.principalId !== "string" || !fields.principalId || fields.principalId.length > 200 || /[\u0000-\u001f\u007f]/.test(fields.principalId) ||
      !isDesktopHeadlessClientId(fields.registeredClientId) || !binding || typeof binding !== "object" || types.isProxy(binding)) throw unavailable();
  const current = originalModelMethod(raw, "isCurrent", unavailable),
    sameCredential = originalModelMethod(binding as {sameCredential(other: object): boolean}, "sameCredential", unavailable);
  if (!current || !sameCredential) throw unavailable();
  const fixedSlots = hasFrozenOwnDataValues(raw, fields), fixedBinding = hasFrozenOwnDataValues(binding, {sameCredential});
  const fixed = () => {
    if (!fixedSlots) {const latest = readStrictPassiveRecord(raw, keys);
      if (Object.keys(latest).length !== keys.length || !keys.every(key => latest[key] === fields[key])) return false;}
    // A frozen browser record does not prove its credential child's identity.
    return fixedBinding || originalModelMethod(binding as {sameCredential(other: object): boolean}, "sameCredential", unavailable) === sameCredential;};
  return Object.freeze({organizationId: fields.organizationId, principalId: fields.principalId, clientId: fields.registeredClientId, binding,
    current: () => positive(() => fixed() && Reflect.apply(current, raw, []) === true && fixed()),
    same(other: Browser) {
      return positive(() => fixed() && other.current() && other.organizationId === fields.organizationId &&
        other.principalId === fields.principalId && other.clientId === fields.registeredClientId &&
        Reflect.apply(sameCredential, binding, [other.binding]) === true && other.current() && fixed());
    }});
}
function delivery(raw: FrontierAssistantApiDocumentControl) {
  if (types.isProxy(raw)) throw unavailable();
  const keys = ["kind", "proof", "isCurrent", "publishProof"] as const, fields = readStrictPassiveRecord(raw, keys);
  if (Object.keys(fields).length !== keys.length || !["open", "read", "submit", "stop", "decide", "task"].includes(fields.kind as string) ||
      fields.proof !== undefined && (typeof fields.proof !== "string" || !proofPattern.test(fields.proof))) throw unavailable();
  const current = originalModelMethod(raw, "isCurrent", unavailable), publish = originalModelMethod(raw, "publishProof", unavailable);
  if (!current || !publish) throw unavailable();
  const fixedSlots = hasFrozenOwnDataValues(raw, fields);
  const fixed = () => {if (fixedSlots) return true; const latest = readStrictPassiveRecord(raw, keys);
    return Object.keys(latest).length === keys.length && keys.every(key => latest[key] === fields[key]);};
  return Object.freeze({kind: fields.kind, proof: fields.proof as string | undefined,
    current: () => positive(() => fixed() && Reflect.apply(current, raw, []) === true && fixed()),
    publish(proof: string) {return positive(() => fixed() && Reflect.apply(publish, raw, [proof]) === true && fixed());}});
}

type Delivery = ReturnType<typeof delivery>;
type Owner = ReturnType<typeof composeInAppAssistantDocuments>;
interface Entry {
  readonly browser: Browser;
  readonly workspaceId: WorkspaceId;
  readonly key: string;
  readonly proof: string;
  readonly owner: Owner;
  readonly document: Parameters<Owner["resolveCaller"]>[0];
  retired: boolean;
  pending: boolean;
  protocolStopped: boolean;
}

/** Root-private browser document custody. Verified browser identities are supplied
 * by the original issuer/client policy; headers and public IDs never mint one.
 * Ephemeral proof is deliberately absent from chat/tool bodies and persistence. */
export function composeManagedFrontierAssistant(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly factory: InAppAssistantSourceFactory;
  readonly isOpen: () => boolean;
}) {
  const {hostIncarnationId, workspaces, authorization, factory, isOpen} = options;
  const readWorkspace = originalModelServiceMethod(workspaces, "readWorkspace", unavailable),
    authorizeWorkspace = originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable);
  if (!readWorkspace || !authorizeWorkspace) throw unavailable();
  const entries = new Map<string, Entry>(), callers = new WeakMap<object, {entry: Entry; original: InAppAssistantCaller; frame: Delivery}>(), sourceIdentities = new WeakSet<object>();
  const decisions = new AsyncLocalStorage<{entry: Entry; frame: Delivery}>();
  let closed = false, accepting = true, generation = 0, observing = false;
  const fixed = () => options.hostIncarnationId === hostIncarnationId && options.workspaces === workspaces &&
    options.authorization === authorization && options.factory === factory && options.isOpen === isOpen &&
    originalModelServiceMethod(workspaces, "readWorkspace", unavailable) === readWorkspace &&
    originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable) === authorizeWorkspace;
  const live = () => positive(() => !closed && fixed() && Reflect.apply(isOpen, options, []) === true && fixed());
  const owned = (entry: Entry) => live() && !entry.retired && entries.get(entry.key) === entry && entry.browser.current();
  async function sweep(canReclaimStopped?: () => Promise<boolean>) {
    for (const entry of [...entries.values()]) {
      if (!entry.retired && !owned(entry)) {entry.retired = true; generation++; entry.owner.port.close();}
      const epoch = generation;
      if ((entry.retired || canReclaimStopped && entry.protocolStopped) && !entry.pending &&
          await entry.owner.port.observeOriginalSettlement() === true && epoch === generation && entries.get(entry.key) === entry) {
        if (!entry.retired && (!canReclaimStopped || !await canReclaimStopped() || epoch !== generation ||
            !entry.protocolStopped || entry.pending || entries.get(entry.key) !== entry)) continue;
        entry.owner.port.close(); entries.delete(entry.key); generation++;
      }
    }
  }
  const port = Object.freeze<InAppAssistantHostPort>({
    async execute(request, caller) {
      const binding = callers.get(caller), entry = binding?.entry;
      if (!binding || !entry || !owned(entry) || request.payload.workspaceId !== entry.workspaceId ||
          !accepting && !["read", "stop", "task"].includes(request.payload.kind)) return createFrontierAssistantFailure("assistant.unavailable", request);
      if (request.payload.kind === "decide" && (binding.frame.kind !== "decide" || !binding.frame.current()))
        return createFrontierAssistantFailure("assistant.unavailable", request);
      generation++;
      const result = await decisions.run(binding, () => entry.owner.port.execute(request, binding.original));
      if (request.payload.kind === "stop" && result.ok) entry.protocolStopped = true;
      else if (request.payload.kind === "open" && result.ok && result.value.phase === "idle") entry.protocolStopped = false;
      return result;
    },
    stopAdmission() {accepting = false; for (const entry of entries.values()) entry.owner.port.stopAdmission();},
    close() {if (closed) return; closed = true; accepting = false; generation++;
      for (const entry of entries.values()) {entry.retired = true; entry.owner.port.close();}},
    async observeOriginalSettlement() {
      if (observing) return false; observing = true;
      const original = generation;
      try {
        for (const entry of [...entries.values()]) if (entry.pending || !await entry.owner.port.observeOriginalSettlement() || original !== generation) return false;
        return original === generation;
      } finally {observing = false;}
    },
  });
  return Object.freeze({port,
    captureOwners(workspaceId: WorkspaceId) {
      return [...entries.values()].filter(entry => entry.workspaceId === workspaceId && owned(entry)).flatMap(entry => entry.owner.captureOwners(workspaceId));
    },
    containsProtectedContent(text: string) {return [...entries.values()].some(entry => text.includes(entry.proof));},
    async resolveCaller(rawBrowser: ManagedHeadlessBrowserIdentity, workspaceId: WorkspaceId,
      rawDelivery: FrontierAssistantApiDocumentControl): Promise<InAppAssistantCaller | undefined> {
      let identity: Browser, frame: Delivery;
      try {identity = browser(rawBrowser); frame = delivery(rawDelivery);} catch {return;}
      if (!accepting || !live() || !identity.current() || !frame.current() || !isWorkspaceId(workspaceId)) return;
      let entry: Entry | undefined, fresh = false;
      try {
        // Invalid/missing/foreign status proofs cannot erase another original
        // document. Only a fresh Open reclaims known-closed stopped slots.
        await sweep(frame.kind === "open" && frame.proof === undefined ? async () => {
          const current = () => accepting && live() && identity.current() && frame.current();
          try {
            if (!current()) return false;
            const workspace = await Reflect.apply(readWorkspace, workspaces, [workspaceId]);
            if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== identity.organizationId || workspace.status !== "active") return false;
            await Reflect.apply(authorizeWorkspace, authorization, [{workspace, operation: "assistant.open",
              requiredScopes: ["workspace:read", "provider-credential:use"]}]);
            return current();
          } catch {return false;}
        } : undefined);
        if (!accepting || !live() || !identity.current() || !frame.current()) return;
        if (frame.proof !== undefined) {
          entry = entries.get(digest(frame.proof));
          if (!entry || entry.workspaceId !== workspaceId || !entry.browser.same(identity) || !owned(entry) || entry.pending) return;
        } else {
          if (frame.kind !== "open" || entries.size >= IN_APP_ASSISTANT_SESSION_CAPACITY) return;
          const proof = randomBytes(32).toString("base64url"), key = digest(proof);
          if (entries.has(key)) return;
          let created!: Entry;
          const document = Object.freeze({key: Object.freeze({}), isCurrent: () => owned(created),
            canDecide: () => {const active = decisions.getStore(); return owned(created) && active?.entry === created &&
              active.frame.kind === "decide" && active.frame.current();}});
          const owner = composeInAppAssistantDocuments({hostIncarnationId, identity, workspaces, authorization, factory,
            isOpen: () => live(), sourceIdentities});
          entry = created = {browser: identity, workspaceId, key, proof, owner, document, retired: false, pending: false, protocolStopped: false};
          entries.set(key, entry); generation++; fresh = true;
        }
        entry.pending = true;
        const caller = await entry.owner.resolveCaller(entry.document, workspaceId);
        if (!caller || !owned(entry) || !identity.current() || !frame.current() || !entry.browser.same(identity)) return;
        if (fresh && !frame.publish(entry.proof)) return;
        const binding = {entry, original: caller, frame};
        // Per-delivery facade, never a new business owner. The original ledger and
        // source retain the same caller; only decision currentness is request local.
        const exposed = Object.freeze<InAppAssistantCaller>({...caller,
          isCurrent: () => caller.isCurrent(),
          authorize: action => decisions.run(binding, () => action === "decide" && (frame.kind !== "decide" || !frame.current())
            ? Promise.resolve(false) : caller.authorize(action)),
        });
        callers.set(exposed, binding); fresh = false; return exposed;
      } catch {return;}
      finally {
        if (entry) {
          entry.pending = false;
          if (fresh) {
            entry.retired = true; entry.owner.port.close();
          }
        }
      }
    },
  });
}
