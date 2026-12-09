import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {CONTEXT_RAG_DATABASE_MEDIA_TYPE} from "../../../../contracts/context-management";
import type {ContextArtifactRuntimePort, OriginalContextArtifactInvocation} from "../../../ports/context-management";
import type {ContextBrowserUseCasesDependencies} from "../context-browser.use-cases";
import {ContextBrowserUseCases} from "../context-browser.use-cases";
import {OriginalContextBrowserInvocations} from "../original-context-browser-invocation";

const workspaceId = createWorkspaceId("workspace.original-browser"), organizationId = createOrganizationId("org.original-browser");
const sourceId = "artifact.source", ragId = "artifact.rag", at = "2026-12-08T00:00:00.000Z";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};

function fixture() {
  const source = new TextEncoder().encode("Verify each release."), rag = new TextEncoder().encode("Synthetic archive");
  let physical = false, mode: "normal" | "declined" | "throws" | "malformed" | "async-factory" | "thenable-invoke" = "normal";
  let cache: (() => unknown) | undefined, hooks: ((stage: string) => void | Promise<void>) | undefined;
  let factories = 0, calls = 0, observations = 0, generic = 0, metadata = 0, activeHooks = 0;
  const requests: Array<{stage: string; context: unknown}> = [], inputs: any[] = [];
  const records = [
    {workspaceId, storageKey: sourceId, artifactFamily: "structured-text", mediaType: "text/markdown", sourceKind: "upload",
      sizeBytes: source.length, originalName: "source.md", checksum: {algorithm: "sha256", value: hash(source)}},
    {workspaceId, storageKey: ragId, artifactFamily: "binary", mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, sourceKind: "generated",
      sizeBytes: rag.length, originalName: "Knowledge.lancedb.zip", createdAt: at, checksum: {algorithm: "sha256", value: hash(rag)}},
  ];
  const manifest = {schemaVersion: "1", kind: "rag-database", name: "Knowledge", mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, createdAt: at,
    sources: [{artifactId: sourceId, digest: "sha256:" + hash(source), mediaType: "text/markdown", sizeBytes: source.length,
      chunkCount: 1, chunkingMode: "extracted"}], manualEntries: [], chunking: {strategy: "section", chunkCharacters: 512, overlapCharacters: 0},
    embedding: {provider: "transformers", modelId: "fixture/model", dimensions: 3}};
  const make = <T>(kind: string, input: any): OriginalContextArtifactInvocation<T> | undefined => {
    factories++; inputs.push(input);
    if (mode === "declined") return;
    if (mode === "throws") throw new Error("Synthetic private provider failure.");
    if (mode === "async-factory") return Promise.reject(new Error("Synthetic invalid async factory.")) as never;
    if (mode === "malformed") return {invoke: async () => undefined, isSettled: 5} as never;
    const result = kind === "source" ? {artifactId: input.artifactId, digest: input.digest, mediaType: input.mediaType,
      sizeBytes: input.content.length, ready: true, sourceKind: "document", format: "markdown", textFields: [], alreadyChunked: false, chunkCount: 1}
      : kind === "artifact" ? {manifest, chunkCount: 1, packageEntries: ["manifest.json"], topics: []} : [];
    const cap = {async invoke() {assert.equal(this, cap); calls++; await hooks?.("native"); return result as T;},
      isSettled() {assert.equal(this, cap); observations++; return (cache ? cache() : physical) as boolean;}};
    if (mode === "thenable-invoke") Object.defineProperty(cap, "invoke", {value: () => ({get then() {activeHooks++; throw new Error("No thenable assimilation.");}})});
    return cap;
  };
  const deny = async (): Promise<never> => {generic++; throw new Error("No raw runtime bypass.");};
  const runtime: ContextArtifactRuntimePort = {inspectSource: deny, inspectArtifact: deny, query: deny,
    prepareOriginalSourceInspection: input => make("source", input), prepareOriginalArtifactInspection: input => make("artifact", input),
    prepareOriginalQuery: input => make("query", input)};
  const dependencies: ContextBrowserUseCasesDependencies = {
    catalog: {async readArtifactCatalogRecord(request, context) {
      metadata++; requests.push({stage: "catalog", context}); await hooks?.("catalog");
      const record = records.find(record => record.storageKey === request.storageKey && record.workspaceId === request.workspaceId);
      return record ? {ok: true, value: {record: record as never}} : {ok: false, error: {code: "not-found", message: "Missing."}};
    }, async browseArtifactCatalogRecords() {return {ok: true, value: {records: records as never}};},
    async deleteArtifactCatalogRecord() {throw new Error("No deletion.");}},
    storageBindings: {async readArtifactStorageBindings() {return {ok: false, error: {code: "not-found", message: "Missing."}};}},
    storage: {async retrieveArtifact(request, context) {
      metadata++; requests.push({stage: "storage", context}); await hooks?.("storage");
      const record = records.find(record => record.storageKey === request.key);
      if (!record) return {ok: false, error: {code: "not-found", message: "Missing."}};
      return {ok: true, value: {descriptor: {key: request.key, mediaType: record.mediaType, sizeBytes: record.sizeBytes},
        content: (request.key === sourceId ? source : rag) as never}};
    }}, runtime,
    generation: {async start() {throw new Error("No generation in these fixed methods.");}},
    deleteArtifact: {async execute() {throw new Error("No deletion.");}},
    workspaceRepository: {async readWorkspace(id) {metadata++; await hooks?.("workspace"); return id === workspaceId
      ? {workspaceId, organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at} : undefined;}},
    workspaceAuthorization: {async authorizeWorkspaceOperation() {await hooks?.("policy");}},
  };
  const context = {workspaceId, organizationId, principalId: "principal.original", requestId: "request.original"};
  return {factory: new OriginalContextBrowserInvocations(dependencies), dependencies, runtime, context, requests, inputs,
    finish() {physical = true;}, mode(value: typeof mode) {mode = value;}, cache(value: typeof cache) {cache = value;},
    hook(value: typeof hooks) {hooks = value;}, activeHooks: () => activeHooks, facts: () => ({factories, calls, observations, generic, metadata})};
}

test("original browser query preparation performs no I/O and captures full request/context before waits", async () => {
  const f = fixture(), request = {artifactId: ragId, query: "Q".repeat(4000), maximumResults: 2, embeddingDevice: "cpu" as const};
  const invocation = f.factory.prepareQuery(request, f.context); assert.ok(invocation);
  assert.deepEqual(f.facts(), {factories: 0, calls: 0, observations: 0, generic: 0, metadata: 0});
  assert.equal(await invocation.isSettled(), false);
  request.query = "Changed"; request.artifactId = sourceId; f.context.principalId = "changed"; f.context.requestId = "changed";
  const result = await invocation.invoke(); assert.ok(result.ok); assert.equal(result.value.artifactId, ragId);
  assert.equal(f.inputs[0].query.length, 4000); assert.equal(f.inputs[0].maximumResults, 2);
  assert.ok(f.requests.every(request => (request.context as any).principalId === "principal.original"));
  await assert.rejects(invocation.invoke()); assert.equal(f.facts().calls, 1); assert.equal(f.facts().generic, 0);
  assert.equal(await invocation.isSettled(), false); f.finish(); assert.equal(await invocation.isSettled(), true);
});

test("original source and archive methods retain the exact fixed native source", async () => {
  for (const kind of ["source", "artifact"] as const) {
    const f = fixture(), chunking = {strategy: "fixed-length" as const, chunkCharacters: 256, overlapCharacters: 32};
    const invocation = kind === "source" ? f.factory.prepareSourceInspection({artifactId: sourceId, chunking}, f.context)
      : f.factory.prepareArtifactDetail(ragId, f.context);
    assert.ok(invocation); chunking.chunkCharacters = 999; assert.equal(f.facts().metadata, 0);
    const result = await invocation.invoke(); assert.ok(result.ok); assert.equal(f.facts().factories, 1); assert.equal(f.facts().calls, 1);
    if (kind === "source") assert.equal(f.inputs[0].chunking.chunkCharacters, 256);
    assert.equal(await invocation.isSettled(), false); f.finish(); assert.equal(await invocation.isSettled(), true);
  }
});

test("held authorization, metadata and native response frames cannot release the original operation", async () => {
  for (const stage of ["policy", "storage", "native"] as const) {
    const f = fixture(), entered = deferred(), held = deferred(); let selected = false;
    f.hook(async point => {if (point === stage && !selected) {selected = true; entered.release(); await held.promise;}});
    const invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
    const pending = invocation.invoke(); await entered.promise;
    try {f.finish(); assert.equal(await invocation.isSettled(), false);} finally {held.release();}
    assert.ok((await pending).ok); assert.equal(await invocation.isSettled(), true);
  }
});

test("archive detail retains its application frame through freshness reads after native completion", async () => {
  const f = fixture(), entered = deferred(), held = deferred(); let selected = false;
  f.finish(); f.hook(async stage => {if (stage === "storage" && f.facts().calls === 1 && !selected) {
    selected = true; entered.release(); await held.promise;
  }});
  const invocation = f.factory.prepareArtifactDetail(ragId, f.context)!, pending = invocation.invoke();
  await entered.promise;
  try {assert.equal(await invocation.isSettled(), false);} finally {held.release();}
  assert.ok((await pending).ok); assert.equal(await invocation.isSettled(), true);
});

test("missing artifact and explicit native non-entry retire only after the application frame closes", async () => {
  const missing = fixture(), metadata = missing.factory.prepareQuery({artifactId: "missing", query: "Question"}, missing.context)!;
  assert.equal((await metadata.invoke()).ok, false); assert.equal(await metadata.isSettled(), true); assert.equal(missing.facts().factories, 0);
  const declined = fixture(); declined.mode("declined");
  const invocation = declined.factory.prepareQuery({artifactId: ragId, query: "Question"}, declined.context)!;
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), true);
  assert.equal(declined.facts().calls + declined.facts().generic, 0);
});

test("unknown factory, malformed capability and invalid invocation remain unconfirmed", async () => {
  for (const mode of ["throws", "malformed", "async-factory", "thenable-invoke"] as const) {
    const f = fixture(); f.mode(mode); f.finish();
    const invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
    const result = await invocation.invoke(); assert.equal(result.ok, false); assert.equal(await invocation.isSettled(), false);
    assert.equal(f.facts().generic, 0); assert.equal(f.activeHooks(), 0);
  }
});

test("malformed cached facts never execute then/constructor hooks or become completion", async () => {
  for (const kind of ["thenable", "promise"] as const) {
    const f = fixture(); let hooks = 0;
    f.cache(() => kind === "thenable" ? {get then() {hooks++; throw new Error("No then hook.");}}
      : Object.defineProperty(Promise.resolve(true), "constructor", {get() {hooks++; return Promise;}}));
    const invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
    assert.ok((await invocation.invoke()).ok); assert.equal(await invocation.isSettled(), false); assert.equal(hooks, 0);
    f.finish(); assert.equal(await invocation.isSettled(), false);
  }
});

test("original dependency and native method substitution refuses effects", async () => {
  const f = fixture(), invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
  f.runtime.prepareOriginalQuery = () => {assert.fail("Replacement must not run.");};
  await assert.rejects(invocation.invoke(), /Original Context browser/); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.facts().metadata + f.facts().calls, 0);
});

test("active input and unrelated dependency getters are not evaluated during preparation", () => {
  const f = fixture(); let hooks = 0;
  Object.defineProperty(f.dependencies, "unrelated", {enumerable: true, get() {hooks++; throw new Error("No unrelated lookup.");}});
  assert.ok(f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context));
  const active = {artifactId: ragId, get query() {hooks++; return "Hidden";}};
  assert.equal(f.factory.prepareQuery(active, f.context), undefined);
  assert.equal(f.factory.prepareQuery({artifactId: ragId, query: "Q".repeat(4001)}, f.context), undefined);
  assert.equal(hooks, 0); assert.equal(f.facts().metadata, 0);
});

test("the cached observer performs no policy, storage or native execution I/O", async () => {
  const f = fixture(), invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
  assert.ok((await invocation.invoke()).ok); const before = f.facts();
  for (let index = 0; index < 3; index++) assert.equal(await invocation.isSettled(), false);
  const after = f.facts(); assert.equal(after.observations - before.observations, 3);
  assert.deepEqual({...after, observations: 0}, {...before, observations: 0});
  f.finish(); assert.equal(await invocation.isSettled(), true);
});

test("ordinary browser behavior and its separate owner remain available beside original calls", async () => {
  const f = fixture(); let ordinaryCalls = 0;
  f.runtime.query = async () => {ordinaryCalls++; return [];};
  const browser = new ContextBrowserUseCases(f.dependencies);
  const invocation = f.factory.prepareQuery({artifactId: ragId, query: "Question"}, f.context)!;
  assert.ok((await invocation.invoke()).ok);
  assert.ok((await browser.query({artifactId: ragId, query: "Question"}, f.context)).ok);
  assert.equal(ordinaryCalls, 1); assert.equal(f.facts().calls, 1);
});
