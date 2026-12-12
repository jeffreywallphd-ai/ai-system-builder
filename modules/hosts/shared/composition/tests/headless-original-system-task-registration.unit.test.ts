import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessPlanStepRequest} from "../../../../contracts/headless";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {publicSystemBuildFixture} from "./headless-system-build-public.fixture";
import {publicSystemTestFixture} from "./headless-system-test-public.fixture";
import {systemOperationHostFixture} from "./headless-system-operation-host.fixture";
import {composeHeadlessSystemBuildExecution} from "../headlessSystemBuildExecution";
import {guidedBuildFixture} from "./headless-system-build-execution.fixture";
import {captureOriginalSystemRuntime, prepareOriginalSystemTaskInvocation} from "../originalSystemTaskInvocation";
import {createTrustedSystemDeploymentRuntimeAdapter} from "../../../../adapters/runtime/system-deployment";
import {approvedSystemOperationFixture} from "./headless-approved-system-operations.fixture";
import {composeApprovedHeadlessSystemOperations} from "../headlessApprovedSystemOperations";
import {systemTestExecutionFixture} from "./headless-system-test-execution.fixture";
import {composeHeadlessSystemTestExecution} from "../headlessSystemTestExecution";

async function participants(kind: "Desktop" | "Managed", retained: HeadlessAutomationInvocation<unknown>[]) {
  assert.equal(retained.length, 2, `${kind} retains the original foreground and native participants.`);
  const native = retained.at(-1)!;
  assert.notEqual(retained[0], native);
  assert.equal(await retained[0].isSettled(), true, "Only the foreground method has closed.");
  return {native, async allSettled() {
    return (await Promise.all(retained.map(value => value.isSettled()))).every(value => value === true);
  }};
}

async function reached(pending: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error("Original synthetic task did not reach its held I/O.")), 20_000);
  })]);} finally {if (timer) clearTimeout(timer);}
}

for(const kind of ["Desktop","Managed"] as const) {
  test(`${kind} registers the original queued build before effects and retains it after caller withdrawal`,async t=>{
    const f=await publicSystemBuildFixture(t,kind,"Core"), retained:HeadlessAutomationInvocation<unknown>[]=[];
    const capture={retainOriginalInvocation(invocation:HeadlessAutomationInvocation<unknown>){assert.equal(this,capture);assert.equal(f.publicState.factories,0);retained.push(invocation);return true;}};
    const configuration={...f.configuration,originalModelInvocationCapture:capture};
    const desktop=composeDesktopHeadlessPlanReview({...configuration,identity:f.identity,isOpen:f.current});
    const managed=composeManagedHeadlessPlanReview({...configuration,contexts:f.contexts,placement:f.placement});
    try {
      assert.ok((await f.submit()).ok);assert.ok((await f.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
      const status=await f.status();assert.ok(status.ok);f.state.pauseArtifacts=true;
      const request:HeadlessPlanStepRequest={version,operation:"plan.run-step" as const,input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,fingerprint:f.fingerprint,approvalRevision:status.value.revision,step:1}};
      const reply=kind==="Desktop"?await desktop.runStep?.(request,f.grant,async()=>f.grant):await managed.runStep?.(request,f.registration,f.current);
      assert.ok(reply?.result.ok,JSON.stringify(reply?.result));await reached(f.artifactReached);
      const original = await participants(kind, retained);
      assert.equal(await original.native.isSettled(),false);assert.equal(await original.allSettled(),false);
      f.publicState.live=false;desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();
      assert.equal(await original.native.isSettled(),false);assert.equal(await original.allSettled(),false);f.release();
      await Promise.all([desktop.waitForSystemBuildIdle(),managed.waitForSystemBuildIdle()]);
      assert.equal(await original.native.isSettled(),true);assert.equal(await original.allSettled(),true);
      await assert.rejects(original.native.invoke());
    } finally {f.release();desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();await Promise.all([desktop.waitForSystemBuildIdle(),managed.waitForSystemBuildIdle()]);await f.cleanup();}
  });
  test(`${kind} selected registration refusal starts no ordinary build fallback`,async t=>{
    const f=await publicSystemBuildFixture(t,kind,"Core");let registrations=0;
    const configuration={...f.configuration,originalModelInvocationCapture:{retainOriginalInvocation(){registrations++;return false;}}};
    const desktop=composeDesktopHeadlessPlanReview({...configuration,identity:f.identity,isOpen:f.current});
    const managed=composeManagedHeadlessPlanReview({...configuration,contexts:f.contexts,placement:f.placement});
    try {
      assert.ok((await f.submit()).ok);assert.ok((await f.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
      const status=await f.status();assert.ok(status.ok);
      const request:HeadlessPlanStepRequest={version,operation:"plan.run-step" as const,input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,fingerprint:f.fingerprint,approvalRevision:status.value.revision,step:1}};
      const reply=kind==="Desktop"?await desktop.runStep?.(request,f.grant,async()=>f.grant):await managed.runStep?.(request,f.registration,f.current);
      assert.equal(reply?.result.ok,false);assert.equal(registrations,1);assert.equal(f.publicState.factories,0);assert.equal(f.state.writes,0);
    } finally {desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();await f.cleanup();}
  });
  test(`${kind} foreground admission cannot bypass rejected native build registration`, async t => {
    const f = await publicSystemBuildFixture(t, kind, "Core"), attempted: HeadlessAutomationInvocation<unknown>[] = [];
    const configuration = {...f.configuration,
      originalModelInvocationCapture: {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
        assert.equal(f.publicState.factories, 0); attempted.push(invocation); return attempted.length === 1;
      }}};
    const desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity, isOpen: f.current});
    const managed = composeManagedHeadlessPlanReview({...configuration, contexts: f.contexts, placement: f.placement});
    try {
      assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
      const status = await f.status(); assert.ok(status.ok);
      const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId: f.host,
        workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision: status.value.revision, step: 1}};
      const reply = kind === "Desktop" ? await desktop.runStep!(request, f.grant, async () => f.grant)
        : await managed.runStep!(request, f.registration, f.current);
      assert.equal(reply.result.ok, false);
      const originals = await participants(kind, attempted);
      assert.equal(await originals.native.isSettled(), false); assert.equal(await originals.allSettled(), false);
      assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
    } finally {
      desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission();
      await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();
    }
  });
  test(`${kind} registers the actual eight-case test owner through final evidence and cleanup`,async t=>{
    const f=await publicSystemTestFixture(t,kind,"Core"),retained:HeadlessAutomationInvocation<unknown>[]=[];
    const configuration={...f.configuration,originalModelInvocationCapture:{retainOriginalInvocation(invocation:HeadlessAutomationInvocation<unknown>){assert.equal(f.publicState.factories,0);retained.push(invocation);return true;}}};
    const desktop=composeDesktopHeadlessPlanReview({...configuration,identity:f.identity,isOpen:f.current});
    const managed=composeManagedHeadlessPlanReview({...configuration,contexts:f.contexts,placement:f.placement});
    try {
      assert.ok((await f.submit()).ok);assert.ok((await f.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
      const status=await f.status();assert.ok(status.ok);f.publicState.holdManifest=true;
      const request:HeadlessPlanStepRequest={version,operation:"plan.run-step" as const,input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,fingerprint:f.fingerprint,approvalRevision:status.value.revision,step:1}};
      const reply=kind==="Desktop"?await desktop.runStep?.(request,f.grant,async()=>f.grant):await managed.runStep?.(request,f.registration,f.current);
      assert.ok(reply?.result.ok,JSON.stringify(reply?.result));await reached(f.atManifest);
      const original = await participants(kind, retained);
      assert.equal(await original.native.isSettled(),false);assert.equal(await original.allSettled(),false);
      f.publicState.live=false;desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();
      assert.equal(await original.native.isSettled(),false);assert.equal(await original.allSettled(),false);
      f.releaseManifest();await Promise.all([desktop.waitForSystemBuildIdle(),managed.waitForSystemBuildIdle()]);
      assert.equal(await original.native.isSettled(),true);assert.equal(await original.allSettled(),true);
    } finally {f.releaseManifest();desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();await Promise.all([desktop.waitForSystemBuildIdle(),managed.waitForSystemBuildIdle()]);await f.cleanup();}
  });
  test(`${kind} registers original lifecycle work and rejects an unqualified native factory`,async t=>{
    const f=await systemOperationHostFixture(t,kind,"Core"),retained:HeadlessAutomationInvocation<unknown>[]=[];
    const configuration={...f.configuration,originalModelInvocationCapture:{retainOriginalInvocation(invocation:HeadlessAutomationInvocation<unknown>){retained.push(invocation);return true;}}};
    const desktop=composeDesktopHeadlessPlanReview({...configuration,identity:f.identity,isOpen:f.hostCurrent});
    const managed=composeManagedHeadlessPlanReview({...configuration,contexts:f.contexts,placement:f.placement});
    try {
      const plan=await f.review("install");assert.ok((await plan.submit()).ok);assert.ok((await plan.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
      const status=await plan.status();assert.ok(status.ok);const request=plan.step(status.value.revision),before=f.operationState.calls.length;
      const reply=kind==="Desktop"?await desktop.runStep?.(request,f.grant,async()=>f.grant):await managed.runStep?.(request,f.registration,f.operationCurrent);
      assert.equal(reply?.result.ok,false);const original = await participants(kind, retained);
      assert.equal(await original.native.isSettled(),false,"Unknown native factory cannot manufacture closure from a denied reply.");
      assert.equal(await original.allSettled(),false);
      assert.equal(f.operationState.calls.length,before,"No selected raw runtime fallback.");
    } finally {desktop.closeSystemBuildAdmission();managed.closeSystemBuildAdmission();await Promise.all([desktop.waitForSystemBuildIdle(),managed.waitForSystemBuildIdle()]);await f.cleanup();}
  });
}

test("actual original build background closure is independent of the foreground acknowledgment",async t=>{
  const f=await guidedBuildFixture(t,"Desktop","Core"),execution=composeHeadlessSystemBuildExecution(f.options);f.state.pauseArtifacts=true;
  const original=prepareOriginalSystemTaskInvocation({isCurrent:()=>true,invoke:capture=>execution.runApproved(f.effect,()=>true,capture)});assert.ok(original);
  try {
    assert.equal((await original.invoke()).kind,"started");await f.artifactReached;assert.equal(await original.isSettled(),false);
    f.release();await execution.waitForIdle();assert.equal(await original.isSettled(),true);
  } finally {f.release();await execution.waitForIdle();await f.cleanup();}
});

test("three internal runtime captures preserve original private capability, receiver and method fences",async()=>{
  const original=createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles:["local-desktop"]}),one=captureOriginalSystemRuntime(original),two=captureOriginalSystemRuntime(one),three=captureOriginalSystemRuntime(two);
  const invocation=three.prepareOriginalSystemRuntimeInvocation?.("cancel",{} as never,{} as never);assert.ok(invocation);
  assert.equal(await invocation.isSettled(),false);await invocation.invoke();assert.equal(await invocation.isSettled(),true);
  original.cancel=async()=>{assert.fail("Changed original cannot enter.");};
  assert.equal(three.prepareOriginalSystemRuntimeInvocation?.("cancel",{} as never,{} as never),undefined);
});

test("actual approved lifecycle retains and closes its original concrete runtime methods",async t=>{
  const f=await approvedSystemOperationFixture(t,"Core"),runtime=createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles:[f.profile.deploymentProfile]}),
    operations=composeApprovedHeadlessSystemOperations({...f.configuration,execution:{...f.configuration.execution,runtime}});
  const original=prepareOriginalSystemTaskInvocation({isCurrent:()=>true,invoke:capture=>operations.run(f.query,f.current,capture)});assert.ok(original);
  try {
    assert.ok((await f.submit()).ok);assert.ok((await f.decide({kind:"approve",mode:"whole-plan"})).ok);
    const reply=await original.invoke();assert.equal(reply.result.kind,"completed",JSON.stringify(reply.result));
    assert.equal(await original.isSettled(),true);assert.equal(await reply.publishIfCurrent?.(()=>true),true);
  } finally {operations.closeAdmission();await operations.waitForIdle();await f.cleanup();}
});

test("known reference-test source failure closes only after its actual cases and confirmed cleanup",async t=>{
  const f=await systemTestExecutionFixture(t);let reads=0;
  const documents={...f.build.documents,async readDocument<T>(namespace:string,key:string){
    const record=await f.build.documents.readDocument<T>(namespace,key);
    if(namespace==="system-build/builds" && ++reads===2 && record){
      const value=record.value as {revision:number};return {...record,value:{...value,revision:value.revision+1} as T};
    }return record;
  }};
  const service=composeHeadlessSystemTestExecution({...f.ownerOptions,hostIncarnationId:f.host,
    async authorizeTask(owner:Parameters<typeof f.policy>[0]){return f.policy(owner);},async getBuild(){return {...f.build,documents};}});
  try {
    const query=await f.approve(),original=prepareOriginalSystemTaskInvocation({isCurrent:()=>true,
      invoke:capture=>service.runApproved(query,f.current,undefined,capture)});assert.ok(original);
    const reply=await original.invoke();assert.equal(reply.kind,"started");if(reply.kind!=="started")assert.fail("Original test required.");
    await service.waitForIdle();
    const recorded=await service.readTask({version,operation:"systems.test-task",input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,
      selection:{kind:"task",taskId:reply.reference.taskId}}},f.testTarget.scope,f.current);
    assert.equal(recorded?.cleanup,"confirmed");assert.equal(recorded?.state,"failed");assert.equal(recorded?.diagnostic,"build-recheck");
    assert.equal(recorded?.report?.counts.passed,8);assert.equal(await original.isSettled(),true);
  } finally {service.closeAdmission();await service.waitForIdle();await f.cleanup();}
});

for(const action of ["read","cancel"] as const) for(const withdraw of [false,true])
test(`original ${action} control survives background completion${withdraw?" and caller withdrawal":""}`,async t=>{
  const f=await systemTestExecutionFixture(t),manifest=Promise.withResolvers<void>(),releaseManifest=Promise.withResolvers<void>(),
    atControl=Promise.withResolvers<void>(),releaseControl=Promise.withResolvers<void>(),backgroundClosed=Promise.withResolvers<void>();
  let holdNext=false,controlDone=false,controlCurrent=true,backgroundRegistered=false;
  const documents: import("../../../../adapters/persistence/shared").StructuredDocumentStore={...f.platform,async runInOwnedTransaction(work,beforeCommit){
    const hold=holdNext;holdNext=false;const result=await f.platform.runInOwnedTransaction!(work,beforeCommit);
    if(hold){atControl.resolve();await releaseControl.promise;}return result;
  }};
  const build={...f.build,artifacts:{...f.build.artifacts,async readVerified<T>(...args:Parameters<typeof f.build.artifacts.readVerified<T>>){
    if(args[1].kind==="manifest"){manifest.resolve();await releaseManifest.promise;}return f.build.artifacts.readVerified<T>(...args);
  }}};
  const service=composeHeadlessSystemTestExecution({...f.ownerOptions,documents,hostIncarnationId:f.host,
    async authorizeTask(owner){return f.policy(owner);},async getBuild(){return build;}});
  let control:Promise<unknown>|undefined;
  try{
    const query=await f.approve(),original=prepareOriginalSystemTaskInvocation({isCurrent:()=>true,invoke:capture=>
      service.runApproved(query,f.current,undefined,{...capture,track(pending){
        if(!backgroundRegistered){backgroundRegistered=true;assert.ok(pending instanceof Promise);void pending.then(()=>backgroundClosed.resolve());}
        return capture.track(pending);
      }})});assert.ok(original);
    const started=await original.invoke();assert.equal(started.kind,"started");if(started.kind!=="started")assert.fail("Original test required.");
    await manifest.promise;holdNext=true;
    control=(action==="read"?service.readTask({version,operation:"systems.test-task",input:{hostIncarnationId:f.host,
      workspaceId:f.scope.workspaceId,selection:{kind:"task",taskId:started.reference.taskId}}},f.testTarget.scope,()=>controlCurrent):
      service.cancelTask({version,operation:"systems.cancel-test",input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,
        fingerprint:query.target.fingerprint,approvalRevision:query.approvalRevision,step:query.step,taskId:started.reference.taskId}},
      f.testTarget.scope,()=>controlCurrent)).then(value=>{controlDone=true;return value;});
    await atControl.promise;if(withdraw)controlCurrent=false;
    releaseManifest.resolve();await backgroundClosed.promise;
    assert.equal(controlDone,false);assert.equal(await original.isSettled(),false,"Original control still owns its return frame.");
    let idle=false;const drain=service.waitForIdle().then(()=>{idle=true;});await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(idle,false);
    releaseControl.resolve();const result=await control;await drain;
    if(withdraw)assert.equal(result,undefined);else assert.ok(result);
    assert.equal(await original.isSettled(),true);
  }finally{releaseControl.resolve();releaseManifest.resolve();await control;service.closeAdmission();await service.waitForIdle();await f.cleanup();}
});

test("another client cannot attach a saved task identifier to the original live owner",async t=>{
  const f=await systemTestExecutionFixture(t),atManifest=Promise.withResolvers<void>(),releaseManifest=Promise.withResolvers<void>(),
    atControl=Promise.withResolvers<void>(),releaseControl=Promise.withResolvers<void>(),backgroundClosed=Promise.withResolvers<void>();
  let holdNext=false,backgroundRegistered=false,controlDone=false;
  const documents: import("../../../../adapters/persistence/shared").StructuredDocumentStore={...f.platform,async runInOwnedTransaction(work,beforeCommit){
    const hold=holdNext;holdNext=false;const result=await f.platform.runInOwnedTransaction!(work,beforeCommit);
    if(hold){atControl.resolve();await releaseControl.promise;}return result;
  }};
  const service=composeHeadlessSystemTestExecution({...f.ownerOptions,documents,hostIncarnationId:f.host,
    async authorizeTask(owner){return f.policy(owner);},async getBuild(){return {...f.build,artifacts:{...f.build.artifacts,
      async readVerified<T>(...args:Parameters<typeof f.build.artifacts.readVerified<T>>){
        if(args[1].kind==="manifest"){atManifest.resolve();await releaseManifest.promise;}return f.build.artifacts.readVerified<T>(...args);
      }}};}});
  let control:Promise<unknown>|undefined;
  try{
    const query=await f.approve(),original=prepareOriginalSystemTaskInvocation({isCurrent:()=>true,invoke:capture=>
      service.runApproved(query,f.current,undefined,{...capture,track(pending){
        if(!backgroundRegistered){backgroundRegistered=true;assert.ok(pending instanceof Promise);void pending.then(()=>backgroundClosed.resolve());}
        return capture.track(pending);
      }})});assert.ok(original);
    const started=await original.invoke();assert.equal(started.kind,"started");if(started.kind!=="started")assert.fail("Original test required.");
    await atManifest.promise;holdNext=true;
    control=service.cancelTask({version,operation:"systems.cancel-test",input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,
      fingerprint:query.target.fingerprint,approvalRevision:query.approvalRevision,step:query.step,taskId:started.reference.taskId}},
      {...f.testTarget.scope,registeredClientId:randomUUID()},f.current).then(value=>{controlDone=true;return value;});
    await atControl.promise;releaseManifest.resolve();await backgroundClosed.promise;
    assert.equal(controlDone,false);assert.equal(await original.isSettled(),true,"A foreign metadata request never adopts this lease.");
    releaseControl.resolve();assert.equal(await control,undefined);
  }finally{releaseControl.resolve();releaseManifest.resolve();await control;service.closeAdmission();await service.waitForIdle();await f.cleanup();}
});
