import assert from "node:assert/strict";
import test from "node:test";
import {createTrustedSystemDeploymentRuntimeAdapter} from "../createTrustedSystemDeploymentRuntimeAdapter";
import type {SystemDeployment, SystemDeploymentRun} from "../../../../contracts/system-deployment";

function deferred() {let resolve!:()=>void; const promise=new Promise<void>(done=>{resolve=done;});return {promise,resolve};}

test("original reference runtime is inert, retains awaited bindings and closes its metadata method independently of a running DTO",async()=>{
  const gate=deferred(); let checks=0,bindings=0;
  const options={deploymentProfiles:["local-desktop" as const],async verifyReferenceRelease(){assert.equal(this,options);checks++;return true;},
    async resolveReleaseBindings(){assert.equal(this,options);bindings++;await gate.promise;return readyBindings();}};
  const runtime=createTrustedSystemDeploymentRuntimeAdapter(options),deployment=deploymentFixture();
  const original=runtime.prepareOriginalSystemRuntimeInvocation?.("start",deployment,runFixture());assert.ok(original);
  assert.equal(checks+bindings,0);assert.equal(await original.isSettled(),false);
  const running=original.invoke();await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(bindings,1);assert.equal(await original.isSettled(),false);
  gate.resolve();assert.equal((await running).status,"running");assert.equal(await original.isSettled(),true);
  const reads=checks+bindings;assert.equal(await original.isSettled(),true);assert.equal(checks+bindings,reads);
  await assert.rejects(original.invoke());
});

test("original reference runtime detaches arguments and preserves source nonentry",async()=>{
  let checks=0;const options={deploymentProfiles:["local-desktop" as const],async verifyReferenceRelease(){checks++;return true;},async resolveReleaseBindings(){return readyBindings();}};
  const runtime=createTrustedSystemDeploymentRuntimeAdapter(options),deployment=deploymentFixture();
  const original=runtime.prepareOriginalSystemRuntimeInvocation?.("start",deployment,runFixture());assert.ok(original);
  Object.assign(deployment,{releaseId:"changed-after-capture"});
  assert.equal((await original.invoke()).status,"running");assert.equal(await original.isSettled(),true);
  const unused=runtime.prepareOriginalSystemRuntimeInvocation?.("health",deployment);assert.ok(unused);
  runtime.health=async()=>{assert.fail("Changed method cannot enter.");};
  await assert.rejects(unused.invoke());assert.equal(await unused.isSettled(),true);assert.equal(checks,1);
});

test("original reference runtime cannot close unknown callback failure or changed source after entry",async()=>{
  const gate=deferred();const options={deploymentProfiles:["local-desktop" as const],async verifyReferenceRelease(){return true;},
    async resolveReleaseBindings(){await gate.promise;return readyBindings();}};
  const runtime=createTrustedSystemDeploymentRuntimeAdapter(options),original=runtime.prepareOriginalSystemRuntimeInvocation?.("start",deploymentFixture(),runFixture());assert.ok(original);
  const run=original.invoke();await new Promise<void>(resolve=>setImmediate(resolve));
  options.verifyReferenceRelease=async()=>false;gate.resolve();await assert.rejects(run);assert.equal(await original.isSettled(),false);
  const failedRuntime=createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles:["local-desktop"],async verifyReferenceRelease(){throw Error("Synthetic failure.");}});
  const failed=failedRuntime.prepareOriginalSystemRuntimeInvocation?.("activate",deploymentFixture());assert.ok(failed);
  await assert.rejects(failed.invoke());assert.equal(await failed.isSettled(),false);
});

test("original reference runtime refuses active arguments without getters and preserves the ordinary default",async()=>{
  let hooks=0;const runtime=createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles:["local-desktop"],async verifyReferenceRelease(){return true;},async resolveReleaseBindings(){return readyBindings();}});
  const active=Object.defineProperty({},"releaseId",{enumerable:true,get(){hooks++;throw Error("No getter.");}}) as SystemDeployment;
  assert.equal(runtime.prepareOriginalSystemRuntimeInvocation?.("health",active),undefined);assert.equal(hooks,0);
  assert.equal((await runtime.start(deploymentFixture(),runFixture())).status,"running");
  for(const operation of ["inspect","activate","deactivate","health"] as const){
    const invocation=runtime.prepareOriginalSystemRuntimeInvocation?.(operation,deploymentFixture());assert.ok(invocation);
    await invocation.invoke();assert.equal(await invocation.isSettled(),true);
  }
  const cancel=runtime.prepareOriginalSystemRuntimeInvocation?.("cancel",deploymentFixture(),runFixture());assert.ok(cancel);await cancel.invoke();assert.equal(await cancel.isSettled(),true);
});

function deploymentFixture() {
  return {
    deploymentId: "deployment-a",
    organizationId: "org-a",
    workspaceId: "workspace-a",
    releaseId: "release-a",
    releaseDigest: `sha256:${"a".repeat(64)}`,
    runtimeProfileId: "builtin.runtime.controlled-chatbot@1.0.0",
    deploymentProfile: "local-desktop",
    hostTargetId: "local-desktop",
    status: "active",
    revision: 2,
    compatibility: {
      compatible: true,
      deploymentProfile: "local-desktop",
      hostApiVersion: "1.0.0",
      runtimeKinds: ["trusted-built-in"],
      trustLevels: ["system-trusted"],
      sandboxRequired: false,
      sandboxQualified: false,
      checkedAt: "2026-07-29T12:00:00.000Z",
      diagnostics: [],
    },
    policy: {
      allowedCapabilities: [],
      allowedSecretReferences: [],
      egress: { mode: "deny-all", allowedOrigins: [] },
      quotas: {
        maximumRunSeconds: 300,
        maximumMemoryMiB: 512,
        maximumOutputBytes: 1_024,
        maximumConcurrentRuns: 1,
      },
    },
    health: {
      status: "ready",
      checkedAt: "2026-07-29T12:00:00.000Z",
      diagnostics: [],
    },
    installedAt: "2026-07-29T12:00:00.000Z",
    installedBy: "person-a",
    updatedAt: "2026-07-29T12:00:00.000Z",
  } as unknown as SystemDeployment;
}

function runFixture() {
  return {
    runId: "run-a",
    deploymentId: "deployment-a",
    organizationId: "org-a",
    workspaceId: "workspace-a",
    releaseId: "release-a",
    status: "running",
    revision: 1,
    cancellationRequested: false,
    requestedCapabilities: [],
    requestedSecretReferences: [],
    requestedEgressOrigins: [],
    diagnostics: [],
    createdAt: "2026-07-29T12:00:00.000Z",
    startedAt: "2026-07-29T12:00:00.000Z",
    requestedBy: "person-a",
  } as unknown as SystemDeploymentRun;
}

function readyBindings(): import("../../../../application/services/system-deployment").SystemDeploymentReleaseBindingResolution {
  return {
    status: "ready" as const,
    resourceBindings: [
      {
        instanceId: "controlled-chatbot.composer",
        bindingKind: "model-record" as const,
        capabilityKind: "text-generation" as const,
        modelRecordId: "model.chat.local",
        modelRevisionDigest: `sha256:${"b".repeat(64)}`,
      },
    ],
    interactionBindings: [
      {
        interactionKind: "conversation-turn" as const,
        composerInstanceId: "controlled-chatbot.composer",
        historyInstanceId: "controlled-chatbot.history-display",
        transcriptMode: "persisted-only" as const,
      },
    ],
  };
}
