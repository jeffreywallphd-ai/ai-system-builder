// @vitest-environment node
import {createHash, randomUUID} from "node:crypto";
import {expect, test, vi} from "vitest";
import {HEADLESS_SYSTEM_TEST_PROFILE, parseHeadlessBuildPlanProposal, type HeadlessHostIncarnationId, MANAGED_BROWSER_ASSET_CONTENTS_PATH, MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES,
  MANAGED_BROWSER_SYSTEM_CONTENTS_PATH,
  MANAGED_BROWSER_PLAN_APPROVAL_PATH, MANAGED_BROWSER_PLAN_CHAT_PATH} from "../../../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../../../modules/contracts/workspace";
import {createManagedBrowserConsentClient} from "../api/managedBrowserConsentClient";

for (const chat of [false, true]) test(`Managed standalone release ${chat ? "chat" : "popup"} preserves the exact source, permissions and document proof`, async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.release-browser"), sha = (c: string) => `sha256:${c.repeat(64)}`;
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation: "systems.approve-release", systemId: "system.intake", revisionId: "revision.intake",
    buildId: "build.intake", buildRevision: 1, lockDigest: sha("1"), idempotencyKey: randomUUID(), releaseId: `system-release:${"2".repeat(64)}`, releaseDigest: sha("2"),
    artifactSetDigest: sha("3"), preparationDigest: "a".repeat(64), resources: [], destination: {kind: "workspace-release", workspaceId},
    compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"}, requiredScopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"],
    summary: {outputCount: 1, evidenceCount: 1, resourceCount: 0, assurance: "repeatable"}, recordedTest: null}]}, hostIncarnationId, {allowLocalFileSave: false, allowSystemReleases: true});
  if (!parsed.ok) throw Error("Invalid synthetic release consent.");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const view = {selection, viewId: randomUUID(), preview: parsed.preview, state: {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60000, status: "pending", approvedSteps: 0}};
  const tampered = structuredClone(view); Object.assign(tampered.preview.steps[0]!.input, {artifactSetDigest: sha("4")});
  const transport = vi.fn<typeof fetch>(); for (const body of [tampered, {...view, private: "PRIVATE"}, view]) transport.mockResolvedValueOnce(Response.json(body));
  const client = createManagedBrowserConsentClient("org.synthetic", transport), tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)}, signal = new AbortController().signal;
  expect(await client.openPlanApproval(tab, selection, signal, chat)).toBeUndefined(); expect(await client.openPlanApproval(tab, selection, signal, chat)).toBeUndefined();
  expect(await client.openPlanApproval(tab, selection, signal, chat)).toEqual(view);
  for (const [route, options] of transport.mock.calls) {expect(route).toBe(chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH);
    expect(options).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"}); expect(new Headers(options?.headers).get("x-aisb-headless-document")).toBe(tab.proof);}
});

for (const chat of [false, true]) test(`Managed fixed System-test ${chat ? "chat" : "popup"} preserves exact v21 approval`, async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.system-test-browser");
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation: "systems.test-build", idempotencyKey: randomUUID(),
    systemId: "system.synthetic", revisionId: "revision.synthetic", buildId: "build.synthetic", lockDigest: "sha256:" + "a".repeat(64),
    manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id}]}, hostIncarnationId,
    {allowLocalFileSave: false, allowSystemTests: true});
  if (!parsed.ok) throw Error("Invalid synthetic System-test proposal.");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
    selection = {workspaceId, registeredClientId: randomUUID(), fingerprint}, viewId = randomUUID(),
    state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0},
    view = {selection, viewId, preview: parsed.preview, state};
  const changed = structuredClone(view); Object.assign(changed.preview.steps[0]!.input, {manifestDigest: "sha256:" + "c".repeat(64)});
  const transport = vi.fn<typeof fetch>(), client = createManagedBrowserConsentClient("synthetic-org", transport),
    tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)}, signal = new AbortController().signal;
  for (const body of [changed, {...view, source: "PRIVATE"}, view]) transport.mockResolvedValueOnce(Response.json(body));
  expect(await client.openPlanApproval(tab, selection, signal, chat)).toBeUndefined();
  expect(await client.openPlanApproval(tab, selection, signal, chat)).toBeUndefined();
  const opened = await client.openPlanApproval(tab, selection, signal, chat); expect(opened).toEqual(view); expect(opened?.preview.version).toBe("aisb-build-plan-preview-v21");
  transport.mockResolvedValueOnce(Response.json({fingerprint, revision: 2, stepCount: 1, expiresAt: state.expiresAt,
    status: "approved", approvedSteps: 1, mode: "each-change"}));
  expect((await client.decidePlanApproval(tab, {selection, viewId, expectedRevision: 1, decision: {kind: "approve", mode: "each-change", step: 1}},
    state, signal, chat))?.status).toBe("approved");
  for (const [route, options] of transport.mock.calls) {
    expect(route).toBe(chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH);
    expect(options).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
    expect(new Headers(options?.headers).get("x-aisb-headless-document")).toBe(tab.proof);
  }
});

for (const [label, method, operation, path] of [
  ["Asset", "readAssetContents", "asset-contents", MANAGED_BROWSER_ASSET_CONTENTS_PATH],
  ["System", "readSystemContents", "system-contents", MANAGED_BROWSER_SYSTEM_CONTENTS_PATH],
] as const) test(`private ${label} client keeps document proof, complete bounded source and ordinary response limits`, async () => {
  const tab = {target: {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, workspaceId: createWorkspaceId("workspace.saved"),
    windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  const input = {target: {...tab.target, requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1}, sequence: 1, commandId: randomUUID()};
  const transport = vi.fn<typeof fetch>();
  const client = createManagedBrowserConsentClient("org.synthetic", transport), signal = new AbortController().signal;
  const source = {source: "x".repeat(8_000)};
  transport.mockResolvedValueOnce(Response.json(source));
  expect(await client[method](tab, input, signal)).toEqual(source);
  expect(transport.mock.calls[0]?.[0]).toBe(path);
  expect(transport.mock.calls[0]?.[1]).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
  expect(new Headers(transport.mock.calls[0]?.[1]?.headers).get("x-aisb-headless-document")).toBe(tab.proof);
  expect(JSON.parse(String(transport.mock.calls[0]?.[1]?.body))).toEqual({operation, document: tab.target, input});
  for (const invalid of [{...input, target: {...input.target, windowId: randomUUID()}}, {...input, extra: true}, {...input, systemId: "system.caller"}]) {
    expect(await client[method](tab, invalid, signal)).toBeUndefined();
  }
  expect(transport).toHaveBeenCalledTimes(1);
  transport.mockResolvedValueOnce(Response.json({status: "ready", extra: "x".repeat(8_000)}));
  expect(await client.observe(tab, signal)).toBeUndefined();
  const overhead = new TextEncoder().encode(JSON.stringify({source: ""})).length;
  const exact = {source: "x".repeat(MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES - overhead)};
  transport.mockResolvedValueOnce(Response.json(exact));
  expect(await client[method](tab, input, signal)).toEqual(exact);
  transport.mockResolvedValueOnce(Response.json({source: exact.source + "x"}));
  expect(await client[method](tab, input, signal)).toBeUndefined();
  transport.mockResolvedValueOnce(new Response("{}", {headers: {"content-type": "text/html"}}));
  expect(await client[method](tab, input, signal)).toBeUndefined();
  const abort = new AbortController();
  transport.mockImplementationOnce(async () => {abort.abort(); return Response.json(source);});
  expect(await client[method](tab, input, abort.signal)).toBeUndefined();
});

for (const chat of [false, true]) for (const save of [false, true]) test(`Managed ${chat ? "chat" : "popup"} keeps ${save ? "Save" : "training limits"} exact`, async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.training-browser");
  const policy = {schema: "headless-training-resource-policy-v1", memoryBytes: 1024 ** 3, maximumModelBytes: 8 * 1024 ** 2,
    maximumResultBytes: 8 * 1024 ** 2, maximumDurationSeconds: 60, minimumFreeDiskBytes: 512 * 1024 ** 2,
    policyDigest: "sha256:" + "a".repeat(64)};
  const step = save ? {operation: "models.save-training", idempotencyKey: randomUUID(), name: "Saved adapter",
    taskId: randomUUID(), candidateDigest: "sha256:" + "b".repeat(64)} : {operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic training",
    model: {modelRecordId: "model.saved", updatedAt: "2026-11-28T00:00:00.000Z"}, resourcePolicy: policy,
    dataset: {datasetId: "dataset.saved", versionId: "version.saved", versionDigest: "sha256:" + "c".repeat(64)},
    training: {trainingTask: "llm-instruction", method: "lora", commonParameters: {maxSteps: 1}, validation: {enabled: false}}};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [step]}, hostIncarnationId,
    {allowLocalFileSave: false, allowModelTraining: true, allowModelTrainingSave: true});
  if (!parsed.ok) throw Error("Invalid synthetic approval fixture.");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint}, viewId = randomUUID();
  const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  const view = {selection, viewId, preview: parsed.preview, state};
  const tampered = structuredClone(view);
  if (save) Object.assign(tampered.preview.steps[0]!.input, {candidateDigest: "sha256:" + "d".repeat(64)});
  else Object.assign(tampered.preview.steps[0]!.input, {resourcePolicy: {...policy, memoryBytes: 2 * 1024 ** 3}});
  const transport = vi.fn<typeof fetch>();
  for (const body of [tampered, view, {fingerprint, revision: 2, stepCount: 1, expiresAt: state.expiresAt,
    status: "approved", approvedSteps: 1, mode: "whole-plan"}]) transport.mockResolvedValueOnce(new Response(JSON.stringify(body),
      {headers: {"Content-Type": "application/json"}}));
  const client = createManagedBrowserConsentClient("synthetic-org", transport);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  const signal = new AbortController().signal;
  expect(await client.openPlanApproval(tab, selection, signal, chat)).toBeUndefined();
  const opened = await client.openPlanApproval(tab, selection, signal, chat); expect(opened).toEqual(view);
  expect(opened?.preview.version).toBe(save ? "aisb-build-plan-preview-v14" : "aisb-build-plan-preview-v15");
  const decision = await client.decidePlanApproval(tab, {selection, viewId, expectedRevision: 1,
    decision: {kind: "approve", mode: "whole-plan"}}, view.state, signal, chat);
  expect(decision?.status).toBe("approved");
  for (const [route, options] of transport.mock.calls) {
    expect(route).toBe(chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH);
    expect(options).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
  }
});


for (const chat of [false, true]) test(`Managed custom draft ${chat ? "chat" : "popup"} uses exact v17 consent`, async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.draft-browser");
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation: "assets.change-draft",
    idempotencyKey: randomUUID(), sourceFingerprint: "sha256:" + "a".repeat(64), change: {kind: "edit-derived",
      customizationId: "customization.report", expectedRevision: 2, semanticPatch: {description: "Replacement semantic patch"}}}]}, hostIncarnationId,
    {allowLocalFileSave: false, allowAssetDraftChanges: true});
  if (!parsed.ok) throw Error("Invalid synthetic draft consent.");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  const view = {selection, viewId: randomUUID(), preview: parsed.preview, state};
  const tampered = structuredClone(view); Object.assign(tampered.preview.steps[0]!.input, {sourceFingerprint: "sha256:" + "b".repeat(64)});
  const transport = vi.fn<typeof fetch>();
  for (const body of [tampered, view]) transport.mockResolvedValueOnce(Response.json(body));
  const client = createManagedBrowserConsentClient("org.synthetic", transport);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  expect(await client.openPlanApproval(tab, selection, new AbortController().signal, chat)).toBeUndefined();
  expect(await client.openPlanApproval(tab, selection, new AbortController().signal, chat)).toEqual(view);
  for (const [route, options] of transport.mock.calls) {
    expect(route).toBe(chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH);
    expect(options).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
  }
});

for (const chat of [false, true]) test(`Managed custom asset transitions ${chat ? "chat" : "popup"} uses exact v18 consent`, async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.draft-browser");
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation: "assets.transition-draft",
    idempotencyKey: randomUUID(), sourceFingerprint: "sha256:" + "a".repeat(64), change: {kind: "review-derived",
      customizationId: "customization.report", expectedRevision: 2}}]}, hostIncarnationId,
    {allowLocalFileSave: false, allowAssetDraftTransitions: true});
  if (!parsed.ok) throw Error("Invalid synthetic draft consent.");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  const view = {selection, viewId: randomUUID(), preview: parsed.preview, state};
  const tampered = structuredClone(view); Object.assign(tampered.preview.steps[0]!.input, {sourceFingerprint: "sha256:" + "b".repeat(64)});
  const transport = vi.fn<typeof fetch>();
  for (const body of [tampered, view]) transport.mockResolvedValueOnce(Response.json(body));
  const client = createManagedBrowserConsentClient("org.synthetic", transport);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  expect(await client.openPlanApproval(tab, selection, new AbortController().signal, chat)).toBeUndefined();
  expect(await client.openPlanApproval(tab, selection, new AbortController().signal, chat)).toEqual(view);
  for (const [route, options] of transport.mock.calls) {
    expect(route).toBe(chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH);
    expect(options).toMatchObject({credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
  }
});
