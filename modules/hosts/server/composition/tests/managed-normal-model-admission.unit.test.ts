import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeManagedNormalModelAdmission} from "../composeManagedNormalModelAdmission";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";

function fixture() {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const organizationId = createOrganizationId("org.server-normal");
  let open = true, reads = 0, acquired = 0;
  let actor: {organizationId: typeof organizationId; principalId: string} | undefined = {organizationId, principalId: "synthetic.operator"};
  const contexts = {getCurrentOrganizationContext() {reads++; return actor;}};
  const documents = createInMemoryStructuredDocumentStore();
  const port = {async acquire(_owner: HeadlessAutomationOwner) {assert.equal(this, port); acquired++; return {kind: "busy" as const};}};
  const options = {persistence: {documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(documents, contexts)},
    organizationAuthorizer: {async execute() {}},
    organizationContextProvider: contexts, originalModelDownloads: {placement: {mode: "dedicated" as const, organizationId}},
    ordinaryModelAutomationAdmission: {admission: port, hostIncarnationId: host, registeredClientId: "synthetic.server"}};
  const binding = composeManagedNormalModelAdmission(options, () => open); assert(binding);
  return {binding, options, contexts, actor(value: typeof actor) {actor = value;}, close() {open = false;},
    reads: () => reads, acquired: () => acquired, owner: {} as HeadlessAutomationOwner, port};
}

test("Managed Root capture reads no ambient actor and uses the original service receiver", async () => {
  const f = fixture(); assert.equal(f.reads(), 0);
  assert.equal(f.binding.profile.getAuthoritativeContext()?.principalId, "synthetic.operator");
  await f.binding.profile.admission.acquire(f.owner); assert.equal(f.acquired(), 1);
  f.actor(undefined); await f.binding.observe(); assert.equal(f.reads(), 1, "Physical retirement has no request-actor dependency.");
  assert.throws(() => f.binding.profile.getAuthoritativeContext());
});

test("construction selection is fixed and changed context/store/placement cannot authorize entry", async () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => {f.options.organizationContextProvider = {...f.contexts};},
    (f: ReturnType<typeof fixture>) => {f.options.organizationAuthorizer = {...f.options.organizationAuthorizer};},
    (f: ReturnType<typeof fixture>) => {f.options.persistence.documents = createInMemoryStructuredDocumentStore();},
    (f: ReturnType<typeof fixture>) => {f.options.originalModelDownloads = {...f.options.originalModelDownloads};},
    (f: ReturnType<typeof fixture>) => {f.options.originalModelDownloads.placement = {...f.options.originalModelDownloads.placement};},
    (f: ReturnType<typeof fixture>) => {Object.defineProperty(f.contexts, "getCurrentOrganizationContext", {get() {throw new Error("Do not invoke replacement accessors.");}});},
    (f: ReturnType<typeof fixture>) => {f.close();},
  ]) {
    const f = fixture(); change(f);
    assert.equal(f.binding.profile.getAuthoritativeContext(), undefined);
    assert.equal((await f.binding.profile.admission.acquire(f.owner)).kind, "unavailable"); assert.equal(f.acquired(), 0);
  }
  const f = fixture(); f.options.ordinaryModelAutomationAdmission = {...f.options.ordinaryModelAutomationAdmission,
    admission: {async acquire() {throw new Error("Must not redirect the captured service.");}}};
  assert.equal((await f.binding.profile.admission.acquire(f.owner)).kind, "busy"); assert.equal(f.acquired(), 1);
});

test("Root selection rejects incomplete, mixed, accessor and proxy profiles before actor capture", () => {
  const f = fixture();
  for (const altered of [{persistence: undefined}, {organizationContextProvider: undefined}, {organizationAuthorizer: undefined}, {originalModelDownloads: undefined},
    {ordinaryImageGenerationAdmission: {}}, {ordinaryDatasetPreparationAdmission: {}},
    {ordinaryModelAutomationAdmission: {...f.options.ordinaryModelAutomationAdmission, extra: true}},
    {ordinaryModelAutomationAdmission: new Proxy(f.options.ordinaryModelAutomationAdmission, {})}])
    assert.throws(() => composeManagedNormalModelAdmission({...f.options, ...altered} as never, () => true));
  let called = false;
  assert.throws(() => composeManagedNormalModelAdmission(Object.defineProperty({}, "ordinaryModelAutomationAdmission", {get() {called = true;}}), () => true));
  assert.equal(called, false); assert.equal(f.reads(), 0);
  assert.equal(composeManagedNormalModelAdmission({}, () => true), undefined);
});

test("request capture rejects cross-organization or unrecognized actor data", () => {
  const f = fixture(); f.actor({organizationId: createOrganizationId("org.other"), principalId: "synthetic.operator"});
  assert.throws(() => f.binding.profile.getAuthoritativeContext());
  f.actor({organizationId: f.options.originalModelDownloads.placement.organizationId, principalId: ""});
  assert.throws(() => f.binding.profile.getAuthoritativeContext());
});

test("observer retirement retains original receiver and each registration, including idle-to-active changes", async () => {
  const f = fixture(); let first = false, second = true, calls = 0;
  const a = {async settled() {assert.equal(this, a); calls++; return first;}};
  const b = {async settled() {assert.equal(this, b); calls++; return second;}};
  f.binding.retain(a, ["settled"]); f.binding.retain(a, ["settled"]); f.binding.retain(b, ["settled"]);
  assert.equal(await f.binding.observe(), false); assert.equal(calls, 2);
  first = true; assert.equal(await f.binding.observe(), true);
  second = false; assert.equal(await f.binding.observe(), false, "An earlier true observation is not a cached lifetime pass.");
  assert.equal((await f.binding.profile.admission.acquire(f.owner)).kind, "busy", "Original service still arbitrates current active work.");
});

test("changed observer identity, non-native/Boolean results and held registration changes cannot qualify", async () => {
  for (const result of [true, {then(resolve: (value: boolean) => void) {resolve(true);}}, Promise.resolve("true"),
    Object.assign(Promise.resolve(true), {then: Promise.prototype.then})]) {
    const f = fixture(); f.binding.retain({settled() {return result;}}, ["settled"]);
    await assert.rejects(f.binding.observe()); assert.equal(f.acquired(), 0);
  }
  const f = fixture(); let resolve!: (value: boolean) => void;
  const owner = {settled: () => new Promise<boolean>(done => {resolve = done;})}; f.binding.retain(owner, ["settled"]);
  const waiting = f.binding.observe(); f.binding.retain({async settled() {return true;}}, ["settled"]); resolve(true);
  await assert.rejects(waiting);
  owner.settled = async () => true; await assert.rejects(f.binding.observe());
});

test("observer budget preserves old owners and capture rechecks currentness after a held observation", async () => {
  const f = fixture(); for (let i = 0; i < 256; i++) f.binding.retain({async settled() {return true;}}, ["settled"]);
  assert.throws(() => f.binding.retain({async settled() {return true;}}, ["settled"]));
  assert.equal(await f.binding.observe(), true);
  const g = fixture(); let resolve!: (value: boolean) => void;
  g.binding.retain({settled: () => new Promise<boolean>(done => {resolve = done;})}, ["settled"]);
  const pending = g.binding.profile.admission.acquire(g.owner); g.close(); resolve(true);
  assert.equal((await pending).kind, "unavailable"); assert.equal(g.acquired(), 0);
});
