import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {basename, dirname, join, resolve} from "node:path";
import {tmpdir} from "node:os";
import test from "node:test";
import {createLocalModelRegistryAdapter} from "../createLocalModelRegistryAdapter";
import {createInMemoryStructuredDocumentStore} from "../../shared";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {ApplyModelValidationResultRequest} from "../../../../application/ports/model";
import {createOrganizationId} from "../../../../contracts/organization";

test("guarded Model writes use original platform policy and the existing organization partition", async () => {
  const root = createInMemoryStructuredDocumentStore(), organizationId = createOrganizationId("org.validation"), documents = root.forOrganization(organizationId);
  await root.writeDocument("policy", "allow", {allowed: true});
  const options = {filePath: "/synthetic/models.json", documents, discovery: {enabled: false},
    validationPlatform: {documents: root, organizationId},
    validationPolicyContext(reader: import("../../shared").DocumentMutationPolicyReader) {
      assert.equal(reader.organizationId, undefined);
      return {workspaces: {async readWorkspace() {return undefined;}}, authorization: {async authorizeWorkspaceOperation() {
        if (!(await reader.readDocument<{allowed: boolean}>("policy", "allow"))!.value.allowed) throw new Error("Stored permission denied");
      }}};
    }};
  const models = createLocalModelRegistryAdapter(options);
  await models.registerDownloadedModel({workspaceId, modelRecordId: "model.1", source: "local", provider: "huggingface", artifactForm: "full-model", displayName: "Synthetic", localPath: "/synthetic/local"});
  const selection = (await models.readModelValidationSelection!(workspaceId, "model.1"))!;
  await models.applyValidationResultIfCurrent!({workspaceId, modelRecordId: "model.1", expectedRevision: selection.revision,
    result: {modelRecordId: "model.1", status: "valid"}, control: {assertCurrent() {}, async assertAllowed(context) {
      assert.ok(context); await context.authorization.authorizeWorkspaceOperation({workspace: {} as never, operation: "synthetic", requiredScopes: []});
    }}});
  assert.equal((await models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, "valid");
  assert.equal(await root.readDocument("model-registry", "models.json"), undefined);
  assert.throws(() => createLocalModelRegistryAdapter({...options, validationPlatform: {...options.validationPlatform, organizationId: createOrganizationId("org.foreign")}}));
});

const workspaceId = createWorkspaceId("workspace.validation"), foreign = createWorkspaceId("workspace.foreign");
const control = Object.freeze({assertCurrent() {}, async assertAllowed() {}});
for (const structured of [false, true]) {
  async function fixture(run: (adapter: ReturnType<typeof createLocalModelRegistryAdapter>, discovery: () => number) => Promise<void>) {
    const parent = resolve(tmpdir()), directory = resolve(await mkdtemp(join(parent, "original-validation-record-")));
    let discovery = 0;
    try {
      const adapter = createLocalModelRegistryAdapter({filePath: join(directory, "models.json"), rootDirectory: directory,
        ...(structured ? {documents: createInMemoryStructuredDocumentStore()} : {}), now: () => "2026-12-07T00:00:00.000Z",
        discovery: {enabled: true, searchRoots() {discovery++; return [];}}});
      for (const workspace of [workspaceId, foreign]) await adapter.registerDownloadedModel({workspaceId: workspace,
        modelRecordId: "model.1", displayName: "Synthetic", source: "local", provider: "huggingface",
        artifactForm: "full-model", localPath: "/synthetic/registered-model", metadata: {keep: "Existing metadata"}});
      await run(adapter, () => discovery);
    } finally {
      assert.equal(dirname(directory), parent); assert.ok(basename(directory).startsWith("original-validation-record-"));
      await rm(directory, {recursive: true, force: true});
    }
  }
  const label = structured ? "structured transaction" : "serialized JSON";
  const result = () => ({modelRecordId: "model.1", status: "valid" as const, reportPath: "validation-report:" + "a".repeat(64),
    validationStrictness: "normal" as const, tensorChecksCompleted: true});

  test(`${label}: recorded selection starts no discovery and exact validation preserves unrelated Model fields`, async () => {
    await fixture(async (adapter, discovery) => {
      const selected = await adapter.readModelValidationSelection!(workspaceId, "model.1"); assert.ok(selected);
      assert.match(selected.revision, /^sha256:[a-f0-9]{64}$/); assert.equal(discovery(), 0);
      assert.equal(await adapter.readModelValidationSelection!(workspaceId, "missing"), undefined);
      const applied = await adapter.applyValidationResultIfCurrent!({workspaceId, modelRecordId: "model.1", expectedRevision: selected.revision, control, result: result()});
      assert.equal(applied.model.validationStatus, "valid"); assert.equal(applied.model.lifecycleStatus, "validated");
      assert.equal(applied.model.localPath, selected.model.localPath); assert.equal(applied.model.displayName, "Synthetic");
      assert.equal(applied.model.metadata?.keep, "Existing metadata"); assert.equal(discovery(), 0);
      assert.notEqual((await adapter.readModelValidationSelection!(workspaceId, "model.1"))!.revision, selected.revision);
    });
  });

  test(`${label}: same-timestamp edits and foreign workspace revisions refuse stale validation without writes`, async () => {
    await fixture(async adapter => {
      await adapter.updateModelRecord({workspaceId, modelRecordId: "model.1", patch: {displayName: "Initial saved edit"}});
      const selected = (await adapter.readModelValidationSelection!(workspaceId, "model.1"))!;
      await adapter.updateModelRecord({workspaceId, modelRecordId: "model.1", patch: {displayName: "Edited before validation"}});
      const changed = (await adapter.readModelValidationSelection!(workspaceId, "model.1"))!;
      assert.equal(changed.model.updatedAt, selected.model.updatedAt); assert.notEqual(changed.revision, selected.revision);
      await assert.rejects(adapter.applyValidationResultIfCurrent!({workspaceId, modelRecordId: "model.1", expectedRevision: selected.revision, control, result: result()}));
      assert.deepEqual(await adapter.readModelValidationSelection!(workspaceId, "model.1"), changed);
      const other = (await adapter.readModelValidationSelection!(foreign, "model.1"))!;
      await assert.rejects(adapter.applyValidationResultIfCurrent!({workspaceId: foreign, modelRecordId: "model.1", expectedRevision: changed.revision, control, result: result()}));
      assert.deepEqual(await adapter.readModelValidationSelection!(foreign, "model.1"), other);
    });
  });

  test(`${label}: competing validation results cannot both replace the same original revision`, async () => {
    await fixture(async adapter => {
      const selected = (await adapter.readModelValidationSelection!(workspaceId, "model.1"))!;
      const request = {workspaceId, modelRecordId: "model.1", expectedRevision: selected.revision, control, result: result()};
      const results = await Promise.allSettled([adapter.applyValidationResultIfCurrent!(request),
        adapter.applyValidationResultIfCurrent!({...request, result: {...result(), status: "invalid"}})]);
      assert.equal(results.filter(value => value.status === "fulfilled").length, 1);
      assert.equal(results.filter(value => value.status === "rejected").length, 1);
    });
  });

  test(`${label}: input mutation after admission cannot change the selected workspace or validation`, async () => {
    await fixture(async adapter => {
      const selected = (await adapter.readModelValidationSelection!(workspaceId, "model.1"))!;
      const originalForeign = await adapter.readModelValidationSelection!(foreign, "model.1");
      const request: ApplyModelValidationResultRequest = {workspaceId, modelRecordId: "model.1", expectedRevision: selected.revision, control, result: result()};
      const pending = adapter.applyValidationResultIfCurrent!(request);
      (request as {workspaceId: string}).workspaceId = foreign; request.result.status = "invalid";
      assert.equal((await pending).model.validationStatus, "valid");
      assert.deepEqual(await adapter.readModelValidationSelection!(foreign, "model.1"), originalForeign);
    });
  });

  test(`${label}: malformed results, extra fields, proxies and array accessors cannot write or execute input`, async () => {
    await fixture(async adapter => {
      const before = (await adapter.readModelValidationSelection!(workspaceId, "model.1"))!;
      const request = {workspaceId, modelRecordId: "model.1", expectedRevision: before.revision, control, result: result()};
      let getters = 0;
      const active: string[] = []; Object.defineProperty(active, "0", {enumerable: true, get() {getters++; return "Forbidden";}});
      const proxy = new Proxy({}, {getPrototypeOf() {getters++; throw new Error("Forbidden proxy trap");}});
      for (const bad of [{...request, result: {...result(), reportPath: "/private/ungranted"}},
        {...request, result: {...result(), warnings: active}}, {...request, result: proxy},
        {...request, result: {...result(), shardCount: NaN}}, {...request, result: {...result(), modelRecordId: "different"}},
        {...request, writer: () => {}}, {...request, result: {...result(), modelPath: "/private/ungranted"}}]) {
        await assert.rejects(adapter.applyValidationResultIfCurrent!(bad as ApplyModelValidationResultRequest));
      }
      assert.equal(getters, 0); assert.deepEqual(await adapter.readModelValidationSelection!(workspaceId, "model.1"), before);
    });
  });
}
