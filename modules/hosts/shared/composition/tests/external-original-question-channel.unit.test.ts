import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS, HEADLESS_USER_INPUT_VERSION as version, readHeadlessUserInputFormProposal} from "../../../../contracts/headless";
import {HEADLESS_QUESTION_TEMPLATE_IDS} from "../../../../application/services/headless-user-input/headless-question-tool-broker";
import type {HeadlessUserInputOwner} from "../../../../application/ports/headless-user-input";
import {defaultExternalQuestionTemplate} from "../composeExternalHeadlessQuestionChannel";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const proposal = () => ({kind: "form", purpose: "preferences", title: "Choose source licenses",
  explanation: "Choose draft settings. This does not permit collection.", fields: [
    {id: "licenses", kind: "choice", label: "Sources", required: true, choices: [
      {id: "open", label: "Open licenses"}, {id: "all", label: "All labeled licenses"}]}]});
function fixture(getTemplate = async () => ({id: "data-licenses" as const, proposal: proposal()})) {
  const f = hostAutomationFixture(); let current = true;
  const assembly = composeHeadlessHostAutomation({...f.options, assistant: {...f.options.assistant, now: () => 1000}});
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const original = {getTemplate}, channel = root.createRootExternalQuestions(original)!;
  assert.ok(channel); assert.equal(root.createRootExternalQuestions(original), channel);
  assert.equal(root.createRootExternalQuestions({getTemplate}), undefined, "An echoed function cannot replace the original Root binding.");
  const {automationId: _, ...scope} = f.owner;
  const owner: HeadlessUserInputOwner = Object.freeze({...scope, key: {}, sessionId: randomUUID(), turnId: randomUUID(), deadline: 5000,
    isCurrent: () => current});
  const abort = new AbortController(), control = Object.freeze({signal: abort.signal, isCurrent: () => current});
  return {...f, automationOwner: f.owner, assembly, root, channel, owner, control, abort, expire() {current = false; abort.abort();}};
}
test("external template IDs match the original host-defined question vocabulary", () => {
  assert.deepEqual(HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS, HEADLESS_QUESTION_TEMPLATE_IDS);
  for (const id of ["workspace", "data-licenses", "system-details"] as const)
    assert(readHeadlessUserInputFormProposal(defaultExternalQuestionTemplate(id, "Synthetic workspace")?.proposal));
  for (const id of ["sources", "training-settings"] as const) assert.equal(defaultExternalQuestionTemplate(id, "Synthetic workspace"), undefined);
});

test("a known failed template read retires its actual original lease without publishing a question", async t => {
  const f = fixture(async () => {throw Error("Synthetic workspace-policy refusal.");}); t.after(() => f.assembly.stopAdmission());
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control); assert.equal(prepared.kind, "prepared");
  if (prepared.kind !== "prepared") assert.fail(); await tick(); await tick();
  assert.deepEqual(prepared.source.read(), {kind: "unavailable"});
  assert.equal(await f.channel.observeOriginalSettlement(), true); assert.equal((await f.assembly.inspect()).phase, "idle");
  const next = await f.assembly.admission.acquire({...f.automationOwner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});
test("an external question owns the actual shared lease, local wait and private result until retirement", {timeout: 5000}, async t => {
  const f = fixture();
  t.after(() => f.assembly.stopAdmission());
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control);
  assert.equal(prepared.kind, "prepared"); if (prepared.kind !== "prepared") assert.fail();
  await tick(); const state = prepared.source.read(); assert.equal(state.kind, "pending"); if (state.kind !== "pending") assert.fail();
  assert.equal((await f.assembly.inspect()).phase, "issued");
  assert.equal((await f.assembly.admission.acquire({...f.automationOwner, automationId: randomUUID()})).kind, "busy");
  assert.deepEqual(prepared.source.result(), {kind: "pending"});
  const answer = {version, kind: "answer", target: state.question.target, values: [{fieldId: "licenses", value: "all"}]};
  assert.equal(prepared.source.submit(answer).kind, "recorded");
  await tick(); await tick();
  const result = prepared.source.result(); assert.equal(result.kind, "resolved");
  if (result.kind !== "resolved") assert.fail(); assert.deepEqual(result.answer, answer);
  assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal(await f.channel.observeOriginalSettlement(), true);
  assert.equal(prepared.source.submit(answer).kind, "replayed", "Public replay uses the same original question after native retirement.");
  assert.equal(f.state.forwards + f.state.reads + f.state.policies + f.state.reviews, 0, "No provider, credential, privileged action or forward.");
  f.channel.close(); f.assembly.stopAdmission();
});
test("the factory acknowledges only actual shared busy admission and never starts a second template", {timeout: 5000}, async t => {
  let templates = 0; const f = fixture(async () => {templates++; return {id: "data-licenses", proposal: proposal()};});
  t.after(() => f.assembly.stopAdmission());
  const first = await f.channel.factory.prepare(f.owner, "data-licenses", f.control); assert.equal(first.kind, "prepared");
  const other = {...f.owner, key: {}, sessionId: randomUUID(), turnId: randomUUID()};
  assert.deepEqual(await f.channel.factory.prepare(other, "data-licenses", f.control), {kind: "busy"});
  assert.equal(templates, 1);
  assert.equal(first.kind, "prepared"); if (first.kind !== "prepared") assert.fail();
  first.source.withdraw(); await tick(); await tick();
  assert.equal(await f.channel.observeOriginalSettlement(), true, "Actual cancelled wait and original lease have closed.");
  f.assembly.stopAdmission();
});

test("host close joins the entered local question's original retirement without deferred test ticks", {timeout: 5000}, async t => {
  const f = fixture(); t.after(() => f.assembly.stopAdmission());
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control);
  assert.equal(prepared.kind, "prepared"); if (prepared.kind !== "prepared") assert.fail();
  await tick(); assert.equal(prepared.source.read().kind, "pending");
  assert.equal(await f.channel.observeOriginalSettlement(), false, "An open wait remains an immediate observation.");
  f.channel.close();
  assert.equal(await f.channel.observeOriginalSettlement(), true, "Host close must join the actual original call and lease, without ticks after close.");
  assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.deepEqual(prepared.source.result(), {kind: "unavailable"});
  assert.equal(f.state.forwards + f.state.reads + f.state.policies + f.state.reviews, 0);
});
test("template IO stays in original custody when the short response is gone or the owner expires", {timeout: 5000}, async t => {
  let finish!: () => void; const held = new Promise<void>(resolve => {finish = resolve;});
  const f = fixture(async () => {await held; return {id: "data-licenses", proposal: proposal()};});
  t.after(() => {finish(); f.assembly.stopAdmission();});
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control); assert.equal(prepared.kind, "prepared");
  if (prepared.kind !== "prepared") assert.fail(); assert.deepEqual(prepared.source.read(), {kind: "empty"});
  assert.equal(await f.channel.observeOriginalSettlement(), false);
  f.expire(); assert.equal(await f.channel.observeOriginalSettlement(), false);
  f.channel.close(); assert.equal(await f.channel.observeOriginalSettlement(), false, "Host close cannot join or certify unfinished template I/O.");
  assert.equal((await f.assembly.inspect()).phase, "issued", "Abort is not template IO closure.");
  finish(); await tick(); await tick();
  assert.equal(await f.channel.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.deepEqual(prepared.source.result(), {kind: "unavailable"}); f.assembly.stopAdmission();
});
test("a finished local question cannot release another original native participant", {timeout: 5000}, async t => {
  let nativeDone = false, retain!: () => void;
  const f = fixture(async () => {retain(); return {id: "data-licenses", proposal: proposal()};});
  t.after(() => {nativeDone = true; f.assembly.stopAdmission();});
  retain = () => assert.equal(f.assembly.originals.retainOriginalInvocation({async invoke() {assert.fail("No second execution.");},
    async isSettled() {return nativeDone;}}), true);
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control); assert.equal(prepared.kind, "prepared");
  if (prepared.kind !== "prepared") assert.fail(); await tick(); const state = prepared.source.read();
  assert.equal(state.kind, "pending"); if (state.kind !== "pending") assert.fail();
  prepared.source.submit({version, kind: "cancel", target: state.question.target}); await tick(); await tick();
  assert.deepEqual(prepared.source.result(), {kind: "pending"}, "Answer values are not released before genuine lease retirement.");
  assert.equal(await f.channel.observeOriginalSettlement(), false);
  assert.notEqual((await f.assembly.admission.acquire({...f.automationOwner, automationId: randomUUID()})).kind, "admitted");
  await tick(); nativeDone = true; assert.equal(await f.channel.observeOriginalSettlement(), true);
  assert.equal(prepared.source.result().kind, "resolved", "Only the actual original retirement permits the private continuation.");
  assert.equal((await f.assembly.inspect()).phase, "idle"); f.assembly.stopAdmission();
});

test("host close retains an independent original participant until that participant settles", {timeout: 5000}, async t => {
  let nativeDone = false, retain!: () => void;
  const f = fixture(async () => {retain(); return {id: "data-licenses", proposal: proposal()};});
  t.after(() => {nativeDone = true; f.assembly.stopAdmission();});
  retain = () => assert.equal(f.assembly.originals.retainOriginalInvocation({async invoke() {assert.fail("No second invocation.");},
    async isSettled() {return nativeDone;}}), true);
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control);
  assert.equal(prepared.kind, "prepared"); if (prepared.kind !== "prepared") assert.fail();
  await tick(); assert.equal(prepared.source.read().kind, "pending"); f.channel.close();
  assert.equal(await f.channel.observeOriginalSettlement(), false);
  assert.notEqual((await f.assembly.inspect()).phase, "idle");
  assert.deepEqual(prepared.source.result(), {kind: "unavailable"});
  nativeDone = true; assert.equal(await f.channel.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
});

test("a participant cannot be the first observer and wait for its own original completion", {timeout: 5000}, async t => {
  let retain!: () => void, first = true, observed: boolean | undefined, entered!: () => void;
  const entry = new Promise<void>(resolve => {entered = resolve;});
  const f = fixture(async () => {retain(); return {id: "data-licenses", proposal: proposal()};});
  t.after(() => f.assembly.stopAdmission());
  retain = () => assert.equal(f.assembly.originals.retainOriginalInvocation({async invoke() {assert.fail("No second invocation.");},
    async isSettled() {if (first) {first = false; f.channel.close(); observed = await f.channel.observeOriginalSettlement(); entered();} return true;}}), true);
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control);
  assert.equal(prepared.kind, "prepared"); if (prepared.kind !== "prepared") assert.fail();
  await tick(); const state = prepared.source.read(); assert.equal(state.kind, "pending"); if (state.kind !== "pending") assert.fail();
  prepared.source.submit({version, kind: "cancel", target: state.question.target});
  await entry; assert.equal(observed, false, "A same-call observer must refuse rather than self-join.");
  assert.equal(await f.channel.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
});

test("host close refuses a modified template promise without calling its active then", {timeout: 5000}, async t => {
  const f = fixture(() => Object.defineProperty(Promise.resolve({id: "data-licenses" as const, proposal: proposal()}), "then",
    {value() {assert.fail("An active then cannot supply original completion.");}}));
  t.after(() => f.assembly.stopAdmission());
  const prepared = await f.channel.factory.prepare(f.owner, "data-licenses", f.control);
  assert.equal(prepared.kind, "prepared"); f.channel.close();
  assert.equal(await f.channel.observeOriginalSettlement(), false);
  assert.notEqual((await f.assembly.inspect()).phase, "idle");
});
