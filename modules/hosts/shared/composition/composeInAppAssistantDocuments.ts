import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {createFrontierAssistantFailure} from "../../../contracts/frontier-assistant";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {InAppAssistantCaller, InAppAssistantHostPort, InAppAssistantSourceFactory} from "../../../application/ports/frontier-assistant";
import {createInAppAssistantService, IN_APP_ASSISTANT_SESSION_CAPACITY} from "../../../application/services/frontier-assistant/in-app-assistant.service";
import {originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {hasFrozenOwnDataValues} from "./frozenSourceRecord";

/** Main-process capability for one original app document. Focus is deliberately
 * separate: a background chat remains current; human decisions need canDecide. */
export interface InAppAssistantDocument {
  readonly key: object;
  isCurrent(): boolean;
  canDecide(): boolean;
}
const unavailable = () => new Error("App assistant ownership is unavailable.");
function positive(run: () => unknown) {
  try {const value = run();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}
function document(raw: InAppAssistantDocument) {
  if (types.isProxy(raw)) throw unavailable();
  const fields = readStrictPassiveRecord(raw, ["key", "isCurrent", "canDecide"]);
  if (Object.keys(fields).length !== 3 || !fields.key || typeof fields.key !== "object" || types.isProxy(fields.key) ||
      typeof fields.isCurrent !== "function" || types.isProxy(fields.isCurrent) ||
      typeof fields.canDecide !== "function" || types.isProxy(fields.canDecide)) throw unavailable();
  const fixedSlots = hasFrozenOwnDataValues(raw, fields);
  const same = () => {if (fixedSlots) return true; const latest = readStrictPassiveRecord(raw, ["key", "isCurrent", "canDecide"]);
    return Object.keys(latest).length === 3 && latest.key === fields.key && latest.isCurrent === fields.isCurrent && latest.canDecide === fields.canDecide;};
  return Object.freeze({key: fields.key,
    current: () => positive(() => same() && positive(() => Reflect.apply(fields.isCurrent as Function, raw, [])) && same()),
    human: () => positive(() => same() && positive(() => Reflect.apply(fields.canDecide as Function, raw, [])) && same())});
}
type Document = ReturnType<typeof document>;
interface Slot {
  readonly document: Document;
  readonly workspaceId: WorkspaceId;
  readonly caller: InAppAssistantCaller;
  readonly service: InAppAssistantHostPort;
  retired: boolean;
  closeFault: boolean;
  protocolStopped: boolean;
}

/** Original Root composition only. One private owner per child ledger keeps the
 * existing eight-session host bound across current and retained documents.
 * New document IDs never adopt an old source or establish its physical closure. */
export function composeInAppAssistantDocuments(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly identity: Pick<LocalIdentityProfile, "organizationId" | "principalId">;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly factory: InAppAssistantSourceFactory;
  readonly isOpen: () => boolean;
  /** One Root can share source identity across bounded actor/document owners. */
  readonly sourceIdentities?: WeakSet<object>;
}) {
  const {hostIncarnationId, identity, workspaces, authorization, factory, isOpen} = options;
  const organizationId = identity.organizationId, principalId = identity.principalId;
  const read = originalModelServiceMethod(workspaces, "readWorkspace", unavailable),
    authorize = originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable),
    prepare = originalModelMethod(factory, "prepare", unavailable);
  if (!isHeadlessHostIncarnationId(hostIncarnationId) || !read || !authorize || !prepare) throw unavailable();
  // This proves method slots only. Callback outcomes and mutable/class-backed
  // methods remain fresh, including after every original await or callback.
  const fixedRead = hasFrozenOwnDataValues(workspaces, {readWorkspace:read}),
    fixedAuthorize = hasFrozenOwnDataValues(authorization, {authorizeWorkspaceOperation:authorize}),
    fixedPrepare = hasFrozenOwnDataValues(factory, {prepare});
  const slots = new Set<Slot>(), callers = new WeakMap<object, Slot>(), pending = new Set<object>();
  const sourceIdentities = options.sourceIdentities, seenSources = sourceIdentities ?? new WeakSet<object>();
  const hasSource = WeakSet.prototype.has, addSource = WeakSet.prototype.add;
  Reflect.apply(hasSource, seenSources, [Object.freeze({})]); // Require original WeakSet storage, not a lookalike/proxy.
  let accepting = true, closed = false, generation = 0, observing = false;
  const requests = new Set<Promise<void>>();
  let requestFault = false, draining = false;
  // This original completion is retained before the trusted action can enter
  // authorization or any callback. It proves only that request's IO closure.
  const entered = <T>(action: () => Promise<T>): Promise<T> => {
    let finish!: () => void;
    const completion = new Promise<void>(resolve => {finish = resolve;});
    requests.add(completion);
    return (async () => {
      try {return await action();}
      catch (error) {requestFault = true; throw error;}
      finally {requests.delete(completion); finish();}
    })();
  };
  const fixed = () => options.hostIncarnationId === hostIncarnationId && options.identity === identity &&
    identity.organizationId === organizationId && identity.principalId === principalId && options.workspaces === workspaces &&
    options.authorization === authorization && options.factory === factory && options.isOpen === isOpen && options.sourceIdentities === sourceIdentities &&
    (fixedRead || originalModelServiceMethod(workspaces, "readWorkspace", unavailable) === read) &&
    (fixedAuthorize || originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable) === authorize) &&
    (fixedPrepare || originalModelMethod(factory, "prepare", unavailable) === prepare);
  const live = () => positive(() => !closed && fixed() && positive(isOpen) && fixed());
  const ownerCurrent = (slot: Slot) => live() && slots.has(slot) && !slot.retired && slot.document.current();
  const ownedFactory = Object.freeze<InAppAssistantSourceFactory>({async prepare(caller, control) {
    const slot = callers.get(caller);
    if (!slot || !ownerCurrent(slot)) return {kind: "not-dispatched", code: "assistant.unavailable"};
    const raw: unknown = Reflect.apply(prepare!, factory, [caller, control]);
    const observed = observeOriginalHeadlessPromise(raw, value => Object.freeze({value}), () => {throw unavailable();});
    if (!observed) throw unavailable();
    if (Object.getOwnPropertyDescriptor(raw, "then")) {void Promise.prototype.then.call(observed, undefined, () => {}); throw unavailable();}
    const box = await observed as {value: unknown};
    if (types.isProxy(box.value)) throw unavailable();
    const row = readStrictPassiveRecord(box.value, ["kind", "source", "code"]);
    if (row.kind === "prepared" && Object.keys(row).length === 2 && row.source && typeof row.source === "object" && !types.isProxy(row.source)) {
      // Child ledgers have separate lifetimes. This original host-wide fence
      // prevents one cached capability from becoming another document's source.
      if (Reflect.apply(hasSource, seenSources, [row.source])) throw unavailable();
      Reflect.apply(addSource, seenSources, [row.source]);
    } else if (row.kind !== "not-dispatched" || Object.keys(row).length !== 2 || typeof row.code !== "string") throw unavailable();
    // Let the original child capture/close a valid new source after withdrawal.
    // Never Stop a source already owned by a different document.
    return Object.freeze(row) as unknown as Awaited<ReturnType<InAppAssistantSourceFactory["prepare"]>>;
  }});
  async function permitted(doc: Document, workspaceId: WorkspaceId, action: Parameters<InAppAssistantCaller["authorize"]>[0]) {
    const current = () => live() && doc.current();
    try {
      if (!current() || action === "decide" && !doc.human()) return false;
      const workspace = await Reflect.apply(read!, workspaces, [workspaceId]);
      if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== organizationId || workspace.status !== "active") return false;
      await Reflect.apply(authorize!, authorization, [{workspace, operation: `assistant.${action}`,
        requiredScopes: ["workspace:read", "provider-credential:use"]}]);
      return current() && (action !== "decide" || doc.human());
    } catch {return false;}
  }
  async function retireUnavailableDocuments(presentedDocumentKey: object, canReclaimStopped: () => Promise<boolean>) {
    for (const slot of [...slots]) {
      if (!slot.retired && (!live() || !slot.document.current())) {
        slot.retired = true; generation++;
        try {slot.service.close();} catch {slot.closeFault = true;}
      }
      // Only the original child ledger can attest closure. No returned task
      // status, absent document or new source ID supplies this observation.
      const epoch = generation;
      if ((slot.retired || slot.protocolStopped && slot.document.key !== presentedDocumentKey) && !slot.closeFault &&
          await slot.service.observeOriginalSettlement() === true && epoch === generation && slots.has(slot)) {
        // Physical closure alone cannot authorize a denied new document to
        // invalidate a still-live owner's history. Recheck policy after the
        // physical wait, then fence every intervening request/new session.
        if (!slot.retired && (!await canReclaimStopped() || epoch !== generation || !slot.protocolStopped ||
            slot.document.key === presentedDocumentKey || !slots.has(slot) || slot.closeFault)) continue;
        // Preserve the presented original live document for result/status reads.
        // A new document can reclaim a stopped, positively settled old slot;
        // absent/unknown physical proof still preserves the original owner.
        if (!slot.retired) {try {slot.service.close();} catch {slot.closeFault = true;}}
        if (slot.closeFault) continue;
        slots.delete(slot); callers.delete(slot.caller); generation++;
      }
    }
  }
  const port = Object.freeze<InAppAssistantHostPort>({
    async execute(request, caller) {
      if (closed) return createFrontierAssistantFailure("assistant.unavailable", request);
      return entered(async () => {
      const slot = callers.get(caller);
      if (!slot || !ownerCurrent(slot) || request.payload.workspaceId !== slot.workspaceId ||
          !accepting && !["read", "stop", "task"].includes(request.payload.kind))
        return createFrontierAssistantFailure("assistant.unavailable", request);
      generation++;
      const result = await slot.service.execute(request, slot.caller);
      if (result.ok && request.payload.kind === "stop") slot.protocolStopped = true;
      else if (result.ok && request.payload.kind === "open" && result.value.phase === "idle") slot.protocolStopped = false;
      return result;
      });
    },
    stopAdmission() {accepting = false; for (const slot of slots) slot.service.stopAdmission();},
    close() {if (closed) return; accepting = false; closed = true; generation++;
      for (const slot of slots) {slot.retired = true; try {slot.service.close();} catch {slot.closeFault = true;}}},
    async observeOriginalSettlement() {
      if (observing || pending.size) return false; observing = true;
      const originalGeneration = generation, originalSlots = [...slots];
      try {
        for (const slot of originalSlots) if (slot.closeFault || !await slot.service.observeOriginalSettlement() ||
            originalGeneration !== generation || pending.size) return false;
        return originalGeneration === generation && !pending.size;
      } finally {observing = false;}
    },
  });
  return Object.freeze({port,
    /** Host-only shutdown IO drain. Normal live observations remain snapshots.
     * Closing fences new entry; timeout retains every original pending call.
     * Completion never substitutes for the subsequent physical observation. */
    async drainOriginalRequests() {
      if (!closed || draining || requestFault) throw unavailable();
      draining = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.all([...requests]),
          new Promise<never>((_resolve, reject) => {timer = setTimeout(() => reject(unavailable()), 5_000);}),
        ]);
        if (requestFault || requests.size) throw unavailable();
      } finally {clearTimeout(timer); draining = false;}
    },
    /** Root-only snapshots, never serialized or minted from a client ID. The
     * original approval store still rechecks stored resource policy. */
    captureOwners(workspaceId: WorkspaceId) {
      return [...slots].filter(slot => slot.workspaceId === workspaceId && ownerCurrent(slot)).map(slot =>
        Object.freeze({caller: slot.caller, canDecide: () => ownerCurrent(slot) && slot.document.human()}));
    },
    async resolveCaller(raw: InAppAssistantDocument, workspaceId: WorkspaceId): Promise<InAppAssistantCaller | undefined> {
      if (closed) return;
      return entered(async () => {
      let doc: Document;
      try {doc = document(raw);} catch {return;}
      if (!isWorkspaceId(workspaceId) || pending.has(doc.key) || pending.size >= IN_APP_ASSISTANT_SESSION_CAPACITY) return;
      // Reserve before callbacks or policy awaits can reenter this resolver.
      pending.add(doc.key);
      try {
        if (!accepting || !live() || !doc.current()) return;
        await retireUnavailableDocuments(doc.key, async () => accepting && live() && doc.current() &&
          await permitted(doc, workspaceId, "open") && accepting && live() && doc.current());
        if (!accepting || !await permitted(doc, workspaceId, "open") || !doc.current()) return;
        if (!accepting || !live() || !doc.current()) return;
        const existing = [...slots].find(slot => slot.document.key === doc.key && slot.workspaceId === workspaceId);
        if (existing) return ownerCurrent(existing) ? existing.caller : undefined;
        if (slots.size >= IN_APP_ASSISTANT_SESSION_CAPACITY) return;
        let slot!: Slot;
        const caller = Object.freeze<InAppAssistantCaller>({key: Object.freeze({}), hostIncarnationId, organizationId, principalId,
          workspaceId, registeredClientId: randomUUID(), isCurrent: () => live() && slot.document.current(),
          authorize: async action => (action === "read" ? live() && slot.document.current() : ownerCurrent(slot)) &&
            await permitted(slot.document, workspaceId, action) && (action === "read" ? live() && slot.document.current() : ownerCurrent(slot))});
        const service = createInAppAssistantService({hostIncarnationId, factory: ownedFactory, issueId: randomUUID});
        slot = {document: doc, workspaceId, caller, service, retired: false, closeFault: false, protocolStopped: false};
        slots.add(slot); callers.set(caller, slot); generation++;
        return caller;
      } catch {return;}
      finally {pending.delete(doc.key);}
      });
    },
  });
}
