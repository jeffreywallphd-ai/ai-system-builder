import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { UI_PRESENTATION_LIMITS, viewForUiPresentationIntent, type HeadlessHostIncarnationId } from "../../../../contracts/headless";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { createManagedBrowserPresentation } from "../createManagedBrowserPresentation";

const target = {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, windowId: randomUUID(), uiIncarnationId: randomUUID(),
  workspaceId: createWorkspaceId("fixture-workspace"), requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1};
const intent = {action:"open-system", systemId:"fixture.system", revisionId:"revision-1"} as const;
const current = () => true;

for (const selected of [
  {action: "show-dataset-version", datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: `sha256:${"a".repeat(64)}`},
  {action: "show-context-task", taskId: "ca353bdd-7793-44c6-8c36-c470be8c537c"},
  {action: "show-context-query", taskId: "ca353bdd-7793-44c6-8c36-c470be8c537c"},
  {action: "show-context-artifact", reference: {workspaceId: target.workspaceId, contextId: "ca353bdd-7793-44c6-8c36-c470be8c537d",
    taskId: "ca353bdd-7793-44c6-8c36-c470be8c537c", kind: "rag-database", artifactDigest: `sha256:${"a".repeat(64)}`}},
] as const) test(`${selected.action} delivery retains strict context/replay and retires display/context`, async () => {
  const owner = createManagedBrowserPresentation({now: () => 1_000});
  let live = true;
  const alive = () => live;
  const intent = selected;
  const command = {target, commandId: randomUUID(), intent};
  try {
    assert.equal((await owner.submit(command, alive, alive, async () => true)).status, "accepted");
    assert.equal((await owner.pull({target, sequence: 1}, alive, async () => ({title: "Saved dataset version"}))).status, "command");
    assert.equal(owner.acknowledge({target, receipt: {commandId: command.commandId, sequence: 1, status: "applied"}}, alive), true);
    const snapshot = {view: viewForUiPresentationIntent(intent), ready: true, dirtyNavigationBlocked: false, selection: intent};
    const waiting = owner.readFreshContext(target, alive), challenge = owner.contextChallenge(target, alive);
    assert.ok(challenge);
    assert.equal(owner.publishContext({target, challenge, context: snapshot}, alive), true);
    assert.deepEqual((await waiting)?.snapshot, snapshot);
    assert.equal((await owner.submit(command, alive, alive, async () => true)).status, "duplicate");
    live = false; owner.retireLease(target);
    assert.equal(owner.publishContext({target, challenge, context: snapshot}, alive), false);
    assert.equal((await owner.pull({target, sequence: 1}, alive, async () => ({title: "Unexpected"}))).status, "unavailable");
    assert.equal((await owner.submit({...command, commandId: randomUUID()}, alive, alive, async () => true)).status, "denied");
  } finally {owner.close();}
});

test("bounded delivery keeps one ordered position, reports outcomes and rejects a held pull after retirement", async () => {
  const owner = createManagedBrowserPresentation({now:() => 1_000});
  const command = {target, commandId:randomUUID(), intent};
  let requestIsCurrent = true;
  const held = Promise.withResolvers<{title:string}>();
  try {
    const submitted = await owner.submit(command, current, current, async () => true);
    assert.deepEqual(submitted, {status:"accepted", receipt:{commandId:command.commandId, sequence:1,status:"accepted"}});
    assert.equal((await owner.submit(command, current, current, async () => true)).status, "duplicate");
    assert.equal((await owner.submit({...command,intent:{...intent, revisionId:"revision-2"}}, current, current, async () => true)).status, "conflict");
    for (let sequence = 2; sequence <= UI_PRESENTATION_LIMITS.queued; sequence++) {
      assert.equal((await owner.submit({...command, commandId:randomUUID()}, current, current, async () => true)).status, "accepted");
    }
    assert.equal((await owner.submit({...command, commandId:randomUUID()}, current, current, async () => true)).status, "busy");
    assert.deepEqual(await owner.pull({target,sequence:2}, current, async () => ({title:"Saved"})), {status:"unavailable"});
    const inFlight = owner.pull({target,sequence:1}, () => requestIsCurrent, () => held.promise);
    let duplicateReads = 0;
    assert.deepEqual(await owner.pull({target,sequence:1}, current, async () => {
      duplicateReads++;
      return {title:"Unexpected duplicate read"};
    }), {status:"unavailable"});
    assert.equal(duplicateReads, 0);
    requestIsCurrent = false;
    held.resolve({title:"Saved"});
    assert.deepEqual(await inFlight, {status:"unavailable"});
    assert.equal(owner.acknowledge({target, receipt:{commandId:command.commandId, sequence:1,status:"applied"}},current), false);
    const delivered = await owner.pull({target,sequence:1}, current, async () => ({title:"Saved"}));
    assert.ok(delivered.status === "command" && delivered.command.commandId === command.commandId);
    const receipt = {commandId:command.commandId, sequence:1,status:"applied"};
    assert.equal(owner.acknowledge({target:{...target,generation:2}, receipt},current), false);
    assert.equal(owner.acknowledge({target, receipt},current), true);
    assert.deepEqual(await owner.pull({target,sequence:1}, current, async () => ({title:"Saved"})), {status:"terminal",receipt});
  } finally {owner.close();}
});

test("context must answer the current exact challenge once and is discarded after revoke or expiry", async () => {
  let clock = 1_000;
  let live = true;
  const alive = () => live;
  const owner = createManagedBrowserPresentation({now:() => clock});
  const context = {view:"system", ready:true, dirtyNavigationBlocked:false, selection:intent};
  try {
    const request = owner.readFreshContext(target, alive);
    const challenge = owner.contextChallenge(target, current);
    assert.ok(challenge);
    assert.equal(owner.publishContext({target, challenge:randomUUID(), context}, current), false);
    assert.equal(owner.publishContext({target:{...target,generation:2}, challenge, context}, current), false);
    assert.equal(owner.publishContext({target, challenge, context:{...context, rawText:"ignored"}}, current), false);
    assert.equal(owner.publishContext({target, challenge, context}, current), true);
    assert.equal(owner.publishContext({target, challenge, context}, current), false);
    assert.deepEqual(await request, {snapshot:context,deadline:1_750});
    const second = owner.readFreshContext(target, alive);
    const secondChallenge = owner.contextChallenge(target, alive);
    assert.ok(secondChallenge);
    live = false;
    owner.retireLease(target);
    assert.equal(owner.publishContext({target, challenge:secondChallenge, context}, current), false);
    assert.equal(await second, undefined);
    live = true;
    const third = owner.readFreshContext(target, alive);
    const thirdChallenge = owner.contextChallenge(target, alive);
    clock += 750;
    assert.equal(owner.publishContext({target, challenge:thirdChallenge, context}, current), false);
    owner.retireLease(target);
    assert.equal(await third, undefined);
    const last = owner.readFreshContext(target, alive);
    const lastChallenge = owner.contextChallenge(target, current);
    assert.ok(lastChallenge);
    live = false;
    assert.equal(owner.publishContext({target, challenge:lastChallenge, context}, current), false);
    assert.equal(owner.contextChallenge(target, current), undefined);
    assert.equal(await last, undefined);
  } finally {owner.close();}
});

test("keeps resource policy reads within the fixed limit while requests are held", async () => {
  const owner = createManagedBrowserPresentation({now:() => 1_000});
  const release = Promise.withResolvers<boolean>();
  let calls = 0;
  const submit = () => owner.submit({target, commandId:randomUUID(),intent}, current, current, () => {
    calls++;
    return release.promise;
  });
  const pending = Array.from({length:16}, submit);
  try {
    assert.equal(calls,16);
    assert.deepEqual(await submit(),{status:"busy"});
    assert.equal(calls,16);
    release.resolve(true);
    assert.ok((await Promise.all(pending)).every(result=>result.status === "accepted"));
    assert.equal((await submit()).status,"accepted");
    assert.equal(calls,17);
  } finally {release.resolve(false); owner.close();}
});

for (const [label, method, selected] of [
  ["Asset", "readAssetContents", {action: "show-asset", assetTarget: {kind: "studio-draft", draftId: "draft.saved", expectedRevision: 1}}],
  ["System", "readSystemContents", intent],
  ["component", "readSystemContents", {action: "select-component", systemId: "fixture.system", revisionId: "revision-1", instanceId: "component.saved"}],
  ["validation", "readSystemContents", {action: "show-validation", systemId: "fixture.system", revisionId: "revision-1"}],
] as const) test(`private contents require delivered ${label} proof, exclude concurrent pulls and retire publication`, async () => {
  const owner = createManagedBrowserPresentation({now: () => 1_000});
  const commandId = randomUUID(), input = {target, sequence: 1, commandId};
  const release = Promise.withResolvers<string>();
  let calls = 0;
  const resolve = async () => {calls++; return release.promise;};
  try {
    assert.equal(await owner[method](input, current, resolve), undefined);
    await owner.submit({target, commandId, intent: selected}, current, current, async () => true);
    assert.equal(await owner[method](input, current, resolve), undefined);
    assert.equal((await owner.pull({target, sequence: 1}, current, async () => ({title: "Saved"}))).status, "command");
    const other = method === "readAssetContents" ? "readSystemContents" : "readAssetContents";
    assert.equal(await owner[other](input, current, resolve), undefined); assert.equal(calls, 0);
    const waiting = owner[method](input, current, resolve);
    assert.equal(await owner[method](input, current, resolve), undefined);
    let pulls = 0;
    assert.deepEqual(await owner.pull({target, sequence: 1}, current, async () => {pulls++; return {title: "Saved"};}), {status: "unavailable"});
    assert.equal(pulls, 0); assert.equal(calls, 1);
    release.resolve("complete private contents");
    const read = await waiting; assert.equal(read?.result, "complete private contents"); assert.ok(read?.canPublish());
    assert.equal(owner.acknowledge({target, receipt: {commandId, sequence: 1, status: "applied"}}, current), true);
    assert.equal(read?.canPublish(), false);
    assert.equal(await owner[method](input, current, resolve), undefined);
  } finally {release.resolve("retired"); owner.close();}
});

test("private Asset and System contents share the same total policy-read allowance", async () => {
  const owner = createManagedBrowserPresentation({now: () => 1_000}), held = Promise.withResolvers<string>();
  const pending: ReturnType<typeof owner.readSystemContents<string>>[] = [];
  try {
    for (let index = 0; index < 16; index++) {
      const system = index % 2 === 0, targetForRead = {...target, leaseId: randomUUID()}, commandId = randomUUID();
      const selected = system ? intent : {action: "show-asset", assetTarget: {kind: "studio-draft", draftId: "draft.saved", expectedRevision: 1}} as const;
      assert.equal((await owner.submit({target: targetForRead, commandId, intent: selected}, current, current, async () => true)).status, "accepted");
      assert.equal((await owner.pull({target: targetForRead, sequence: 1}, current, async () => ({title: "Saved"}))).status, "command");
      pending.push(owner[system ? "readSystemContents" : "readAssetContents"]({target: targetForRead, sequence: 1, commandId}, current, () => held.promise));
    }
    assert.deepEqual(await owner.submit({target, commandId: randomUUID(), intent}, current, current, async () => true), {status: "busy"});
    held.resolve("saved"); assert.ok((await Promise.all(pending)).every(value => value?.canPublish()));
  } finally {held.resolve("retired"); await Promise.all(pending); owner.close();}
});

test("private reads share the fixed policy capacity and retain slots until held reads settle", async () => {
  const owner = createManagedBrowserPresentation({now: () => 1_000});
  const release = Promise.withResolvers<string>();
  const inputs = Array.from({length: 16}, () => ({target: {...target, leaseId: randomUUID()}, sequence: 1, commandId: randomUUID()}));
  try {
    for (const input of inputs) {
      await owner.submit({target: input.target, commandId: input.commandId, intent: {action: "show-asset", assetTarget: {
        kind: "studio-draft", draftId: "draft.saved", expectedRevision: 1}}}, current, current, async () => true);
      assert.equal((await owner.pull({target: input.target, sequence: input.sequence}, current, async () => ({title: "Saved"}))).status, "command");
    }
    const pending = inputs.map(input => owner.readAssetContents(input, current, async () => release.promise));
    assert.deepEqual(await owner.submit({target, commandId: randomUUID(), intent}, current, current, async () => true), {status: "busy"});
    owner.retireLease(inputs[0]!.target);
    assert.deepEqual(await owner.submit({target, commandId: randomUUID(), intent}, current, current, async () => true), {status: "busy"});
    release.resolve("saved");
    const results = await Promise.all(pending);
    assert.equal(results[0], undefined); assert.ok(results.slice(1).every(value => value?.canPublish()));
    assert.equal((await owner.submit({target, commandId: randomUUID(), intent}, current, current, async () => true)).status, "accepted");
  } finally {release.resolve("retired"); owner.close();}
});
