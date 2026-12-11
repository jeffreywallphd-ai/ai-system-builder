import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeIngestionTaskId, normalizeIngestionTaskFileId} from "../../../../contracts/ingestion";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId,
  readHeadlessLocalFileImportResult, readHeadlessProviderFileImportResult} from "../../../../contracts/headless";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {composeInAppHeadlessForward} from "../composeInAppHeadlessForward";
import {composeOriginalModelInvocationScope, captureOriginalTrainingInvocationRegistration} from "../originalModelInvocationScope";
import {composeOriginalHeadlessLocalFilePreviewLifetime, composeOriginalHeadlessProviderFilePreviewLifetime} from "../composeOriginalHeadlessReadLifetime";

const unavailable = {result: {ok: false as const, code: "headless.unavailable" as const}};
async function reached(pending: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Original preview did not reach its held phase.")), 20_000);
  })]);} finally {if (timer) clearTimeout(timer);}
}

for (const family of ["local", "provider"] as const) {
  const wrap = family === "local" ? composeOriginalHeadlessLocalFilePreviewLifetime : composeOriginalHeadlessProviderFilePreviewLifetime;
  test(`${family} preview leaves its unselected original source and publication hook unchanged`, async () => {
    const hook = async (publish: () => boolean) => publish();
    const output = {...unavailable, publishIfCurrent: hook};
    const source = async () => output;
    const original = wrap(undefined, source); assert.equal(original, source);
    assert.equal(await original(), output); assert.equal((await original()).publishIfCurrent, hook);
  });
  test(`${family} preview refuses uncertain registration before original I/O`, async () => {
    for (const kind of ["declined", "promise", "throw"] as const) {
      let reads = 0;
      const registration = (() => {if (kind === "throw") throw new Error("Synthetic private detail.");
        return kind === "declined" ? false : Promise.resolve(true);}) as never;
      assert.deepEqual(await wrap(registration, async () => {reads++; return unavailable;})(), unavailable);
      assert.equal(reads, 0);
    }
  });
  test(`${family} preview closes only after its exact original Promise and preserves the original hook`, async () => {
    const finish = Promise.withResolvers<void>(); let participant: HeadlessAutomationInvocation<unknown> | undefined;
    const hook = async (publish: () => boolean) => publish();
    const result = {...unavailable, publishIfCurrent: hook};
    const original = wrap(value => {participant = value; return true;}, async () => {await finish.promise; return result;});
    const pending = original(); assert.ok(participant); assert.equal(await participant.isSettled(), false);
    finish.resolve(); assert.equal(await pending, result); assert.equal(await participant.isSettled(), true);
    assert.equal((await pending).publishIfCurrent, hook);
  });

  for (const withdraw of [false, true])
  test(`${family} finite preview retains publication and separate native custody${withdraw ? " after withdrawal" : ""}`, async () => {
    const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
    const organizationId = createOrganizationId("preview-lifetime"), workspaceId = createWorkspaceId("workspace.preview-lifetime");
    const input = {hostIncarnationId: host, workspaceId, taskId: normalizeIngestionTaskId("task.preview-lifetime"),
      fileId: normalizeIngestionTaskFileId("file.preview-lifetime"), taskRevision: 1};
    const localResult = readHeadlessLocalFileImportResult({ok: true, value: {workspaceId, taskId: input.taskId, fileId: input.fileId,
      taskRevision: 1, mediaType: "text/plain", fileBytes: 1, checkpointExpiresAt: Date.now() + 60_000,
      effect: "save-local-source", externalProviderCalls: 0}}, input); assert.ok(localResult.ok);
    const providerResult = readHeadlessProviderFileImportResult({ok: true, value: {workspaceId, taskId: input.taskId, fileId: input.fileId,
      taskRevision: 1, provider: "huggingface", providerRevision: "a".repeat(40), mediaType: "application/vnd.apache.parquet",
      selectionExpiresAt: Date.now() + 60_000, approvalRequired: true, externalProviderCalls: 0}}, input); assert.ok(providerResult.ok);
    let current = true, nativeClosed = false, reads = 0, publications = 0;
    const entered = Promise.withResolvers<void>(), finishRead = Promise.withResolvers<void>(),
      publishing = Promise.withResolvers<void>(), finishPublish = Promise.withResolvers<void>();
    const caller: InAppAssistantCaller = {key: {}, hostIncarnationId: host, organizationId, workspaceId, principalId: "synthetic-owner",
      registeredClientId: randomUUID(), isCurrent: () => current, async authorize() {return current;}};
    let dispatch!: Parameters<typeof createHeadlessToolBroker>[0]["forward"];
    const broker = createHeadlessToolBroker({managed: false, enablePlanReview: true,
      async forward(...args) {assert.ok(dispatch); return dispatch(...args);}});
    const originals = composeOriginalModelInvocationScope(broker);
    const registration = captureOriginalTrainingInvocationRegistration({originalModelInvocationCapture: originals});
    const hook = async (publish: () => boolean) => {
      publishing.resolve(); await finishPublish.promise;
      if (!current) return false; publications++; return publish();
    };
    const source = async () => {reads++; assert.equal(originals.retainOriginalModel({isSettled: () => nativeClosed}), true);
      entered.resolve(); await finishRead.promise;};
    const forward = composeInAppHeadlessForward({read: async () => ({ok: false, code: "headless.forbidden"}),
      async resolveGrant() {return {organizationId, principalId: caller.principalId, registeredClientId: caller.registeredClientId,
        workspaceIds: [workspaceId], operations: [], planReview: true, isCurrent: () => current};},
      dataPreview: {hostIncarnationId: host,
        execute: composeOriginalHeadlessLocalFilePreviewLifetime(registration, async () => {await source(); return {result: localResult, publishIfCurrent: hook};}),
        executeProvider: composeOriginalHeadlessProviderFilePreviewLifetime(registration, async () => {await source(); return {result: providerResult, publishIfCurrent: hook};}),
      }});
    dispatch = (request, signal) => forward(caller, request, signal);
    const toolName = family === "local" ? "aisb_preview_selected_local_file" : "aisb_preview_selected_provider_file";
    assert.ok(broker.listTools()?.some(tool => tool.name === toolName));
    const invocation = originals.tools.prepare({name: toolName, argumentsJson: JSON.stringify(input)},
      {signal: new AbortController().signal, isCurrent: () => current}); assert.ok(invocation);
    const pending = invocation.invoke();
    try {
      await reached(entered.promise); assert.equal(reads, 1); assert.equal(await invocation.isSettled(), false);
      finishRead.resolve(); await reached(publishing.promise);
      assert.equal(await invocation.isSettled(), false, "Read completion cannot close the still-pending original publication.");
      if (withdraw) current = false;
      finishPublish.resolve(); const result = await pending;
      assert.equal(publications, withdraw ? 0 : 1);
      if (!withdraw) {assert.equal(result.kind, "reply"); if (result.kind === "reply") assert.equal(result.isError, false);}
      assert.equal(await invocation.isSettled(), false, "Published metadata cannot retire a separate native task.");
      nativeClosed = true; assert.equal(await invocation.isSettled(), true);
    } finally {finishRead.resolve(); finishPublish.resolve(); await pending;}
  });
}
