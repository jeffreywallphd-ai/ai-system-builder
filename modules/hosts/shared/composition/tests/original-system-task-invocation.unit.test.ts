import assert from "node:assert/strict";
import test from "node:test";
import {prepareOriginalSystemTaskInvocation, type OriginalSystemTaskCapture} from "../originalSystemTaskInvocation";

function gate<T=void>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}

test("original System invocation is inert and one-use; background work outlives its reply",async()=>{
  const background=gate(),calls={invoke:0,current:0};
  const source={async invoke(capture:OriginalSystemTaskCapture){assert.equal(this,source);calls.invoke++;assert.equal(capture.track(background.promise),true);return {kind:"queued"};},
    isCurrent(){assert.equal(this,source);calls.current++;return true;}};
  const original=prepareOriginalSystemTaskInvocation(source);assert.ok(original);
  assert.equal(await original.isSettled(),false);assert.deepEqual(calls,{invoke:0,current:0});
  assert.deepEqual(await original.invoke(),{kind:"queued"});assert.equal(await original.isSettled(),false);
  await assert.rejects(original.invoke());assert.equal(calls.invoke,1);
  background.resolve();await background.promise;assert.equal(await original.isSettled(),true);
  const before={...calls};assert.equal(await original.isSettled(),true);assert.deepEqual(calls,before);
});

test("original System foreground stays held when its native child has finished",async()=>{
  const foreground=gate();let physical=true,cache=0;
  const child={async invoke(){return {};},async isSettled(){cache++;return physical;}};
  const original=prepareOriginalSystemTaskInvocation({async invoke(capture){assert.equal(capture.retain(child),true);await foreground.promise;return {};},isCurrent:()=>true});assert.ok(original);
  const running=original.invoke();assert.equal(await original.isSettled(),false);assert.equal(cache,0);
  foreground.resolve();await running;physical=false;assert.equal(await original.isSettled(),false);
  physical=true;assert.equal(await original.isSettled(),true);
});

test("original System cleanup uncertainty remains held after its background Promise closes",async()=>{
  const background=gate();let owned!:OriginalSystemTaskCapture;
  const original=prepareOriginalSystemTaskInvocation({async invoke(capture){owned=capture;assert.equal(capture.track(background.promise),true);return {};},isCurrent:()=>true});assert.ok(original);
  await original.invoke();owned.uncertain();background.resolve();await background.promise;
  assert.equal(await original.isSettled(),false);assert.equal(await original.isSettled(),false);
});

test("original System native observation is cache-only and malformed facts stay unknown",async()=>{
  let effects=0;
  const child={async invoke(){effects++;return {};},async isSettled(){return "yes" as never;}};
  const original=prepareOriginalSystemTaskInvocation({async invoke(capture){assert.equal(capture.retain(child),true);return {};},isCurrent:()=>true});assert.ok(original);
  await original.invoke();assert.equal(await original.isSettled(),false);assert.equal(effects,0);
});

test("original System changed source proves only its own nonentry",async()=>{
  let calls=0;const source={async invoke(){calls++;return {};},isCurrent:()=>true};
  const original=prepareOriginalSystemTaskInvocation(source);assert.ok(original);
  source.invoke=async()=>{assert.fail("No changed source.");};await assert.rejects(original.invoke());
  assert.equal(calls,0);assert.equal(await original.isSettled(),true);
});

test("original System registration refuses active fields without running hooks",()=>{
  let hooks=0;
  assert.equal(prepareOriginalSystemTaskInvocation({get invoke(): (capture: import("../originalSystemTaskInvocation").OriginalSystemTaskCapture) => Promise<unknown> {hooks++;throw new Error("No getter.");},isCurrent:()=>true}),undefined);
  assert.equal(hooks,0);
});

test("original System unsupported background Promise cannot run constructor hooks or close uncertainty",async()=>{
  let hooks=0;const background=Promise.resolve();
  Object.defineProperty(background,"constructor",{get(){hooks++;throw new Error("No constructor.");}});
  const original=prepareOriginalSystemTaskInvocation({async invoke(capture){assert.equal(capture.track(background),false);return {};},isCurrent:()=>true});assert.ok(original);
  await original.invoke();assert.equal(await original.isSettled(),false);assert.equal(hooks,0);
});

test("original System fixed native cache cannot be replaced to manufacture closure",async()=>{
  const child={async invoke(){return {};},async isSettled(){return false;}};
  const original=prepareOriginalSystemTaskInvocation({async invoke(capture){assert.equal(capture.retain(child),true);return {};},isCurrent:()=>true});assert.ok(original);
  await original.invoke();const cache=child.isSettled;child.isSettled=async()=>true;
  assert.equal(await original.isSettled(),false);child.isSettled=cache;assert.equal(await original.isSettled(),false);
});
