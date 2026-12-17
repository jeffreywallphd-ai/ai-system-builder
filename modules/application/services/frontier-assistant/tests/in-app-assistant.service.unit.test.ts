import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type AssistantOwnedTask, type FrontierAssistantCommand, type FrontierAssistantResponse, type FrontierAssistantPublicApproval} from "../../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantPreparedSource, InAppAssistantSourceFactory,
  FrontierAssistantReplyControl} from "../../../ports/frontier-assistant";
import {createInAppAssistantService} from "../in-app-assistant.service";

function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
const flush = async () => {await new Promise<void>(done => setImmediate(done));};
type FactoryControl = Parameters<InAppAssistantSourceFactory["prepare"]>[1];
function fixture(config: {approval?: boolean; prepare?: (source: InAppAssistantPreparedSource) => unknown;
  mutate?: (source: InAppAssistantPreparedSource) => void;
  reply?: (turn: {turnId: string; text: string}, active: FrontierAssistantReplyControl, control: FactoryControl) => unknown} = {}) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("app-service-workspace");
  const state = {current: true, allowed: true, physical: true, sourceCurrent: true, publicAllowed: true, decisionAllowed: true,
    prepares: 0, submits: 0, effects: 0, stops: 0, checks: 0, decisions: 0, proofs: 0, approved: false,
    authorizeWait: async () => {}, replyWait: async () => {}, text: "Synthetic public answer."};
  const owner: InAppAssistantCaller = {key: {}, hostIncarnationId: host, organizationId: createOrganizationId("app-service-org"),
    principalId: "synthetic.operator", workspaceId, registeredClientId: "app.synthetic", isCurrent: () => state.current,
    async authorize() {await state.authorizeWait(); return state.allowed;}};
  let lastSource: InAppAssistantPreparedSource | undefined, originalControl: FactoryControl | undefined;
  const factory: InAppAssistantSourceFactory = {prepare(_owner, control) {
    state.prepares++; originalControl = control; let pending = 0;
    const source: InAppAssistantPreparedSource = {selection: {provider: "openai", modelId: "fixture-model"},
      submit(turn, active) {
        state.submits++;
        if (config.reply) return config.reply(turn, active, control) as never;
        return (async () => {
          pending++;
          try {
            if (!state.sourceCurrent || !active.isCurrent()) return {kind: "not-dispatched", code: "assistant.unavailable"} as const;
            if (config.approval) {
              const approval: FrontierAssistantPublicApproval = {fingerprint: "a".repeat(64), revision: 1, step: 1, inputKind: "user", inputBytes: 1,
                permissions: {provider: "openai", modelId: "fixture-model", workspaceId, messages: true, toolNames: ["aisb_host_describe"],
                  maximumProviderCalls: 2, maximumAllocatedOutputTokens: 128, maximumInputBytes: 32768,
                  maximumTurnDurationMs: 5000, expiresAt: 1800000000000}};
              await control.onApproval(approval, turn.turnId);
              if (!state.approved || !active.isCurrent()) return {kind: "not-dispatched", code: "assistant.unavailable"} as const;
            }
            state.effects++; await state.replyWait();
            return {kind: "message", text: state.text} as const;
          } finally {pending--;}
        })();
      },
      async observeOriginalSettlement() {state.proofs++; return state.physical && pending === 0;},
      stop() {state.stops++;},
      isPublicText(text) {state.checks++; return state.publicAllowed && !text.includes("synthetic-private-key");},
      async decide(_selection, current) {state.decisions++;
        if (!current() || !state.decisionAllowed) return {kind: "not-dispatched"};
        state.approved = true; return {kind: "decided"};},
    };
    config.mutate?.(source); lastSource = source;
    return (config.prepare ? config.prepare(source) : Promise.resolve({kind: "prepared", source})) as never;
  }};
  const service = createInAppAssistantService({hostIncarnationId: host, factory, issueId: randomUUID});
  const request = (command: Omit<FrontierAssistantCommand, "version" | "workspaceId"> | Record<string, unknown>) =>
    createFrontierAssistantRequest({version, workspaceId, ...command} as FrontierAssistantCommand, randomUUID());
  const execute = (command: Parameters<typeof request>[0], who = owner) => service.execute(request(command), who);
  return {state, owner, service, factory, execute, request, get source() {assert.ok(lastSource); return lastSource;},
    get control() {assert.ok(originalControl); return originalControl;}, async open() {
      const result = await execute({kind: "open"}); assert(result.ok); return result.value.sessionId;
    }};
}
function value(result: FrontierAssistantResponse) {assert(result.ok); return result.value;}
function code(result: FrontierAssistantResponse) {assert(!result.ok); return result.error.details!.assistantCode;}

const ownedTask = (): AssistantOwnedTask => ({id: randomUUID(), revision: 1, family: "model-training", state: "running", percent: 10,
  sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable",
  review: null, plan: {fingerprint: "a".repeat(64), step: 1}});

test("same-owner task controls survive protocol Stop without replay, new preparation or physical claims", async () => {
  let task = ownedTask(), reads = 0, controls = 0;
  const f = fixture({mutate(source) {
    source.readTasks = async active => {assert(active.isCurrent()); assert(!active.signal?.aborted); reads++;
      return {kind: "observed", tasks: [task]};};
    source.controlTask = async (selection, active) => {
      assert(active.isCurrent()); assert(!active.signal?.aborted); assert.equal(selection.taskId, task.id); controls++;
      task = {...task, revision: 2, canStop: false, stopState: "requested"}; return {kind: "observed", tasks: [task]};
    };
  }});
  const sessionId = await f.open(); f.state.physical = false;
  assert.equal(value(await f.execute({kind: "read", sessionId})).tasks?.[0].percent, 10);
  await f.execute({kind: "stop", sessionId}); assert.equal(f.control.isCurrent(), false);
  const result = value(await f.execute({kind: "task", sessionId,
    control: {taskId: task.id, expectedTaskRevision: 1, action: "stop"}}));
  assert.equal(result.phase, "closed"); assert.equal(result.tasks?.[0].stopState, "requested");
  assert.equal(result.tasks?.[0].settlement, "not-confirmed"); assert.equal(await f.service.observeOriginalSettlement(), false);
  assert.equal(f.state.prepares, 1); assert.equal(f.state.submits + f.state.effects, 0); assert.equal(controls, 1);
  assert.equal(value(await f.execute({kind: "read", sessionId})).tasks?.[0].id, task.id); assert.equal(reads, 2);
  assert.equal(code(await f.execute({kind: "task", sessionId,
    control: {taskId: task.id, expectedTaskRevision: 2, action: "stop"}})), "assistant.unavailable");
  assert.equal(controls, 1, "An acknowledged Stop is not silently repeated."); f.service.close();
});

test("unknown, stale and foreign task selections refuse before original control entry", async () => {
  const task = ownedTask(); let calls = 0;
  const f = fixture({mutate(source) {
    source.readTasks = async () => ({kind: "observed", tasks: [task]});
    source.controlTask = async () => {calls++; return {kind: "observed", tasks: [task]};};
  }});
  const sessionId = await f.open(); await f.execute({kind: "read", sessionId});
  for (const control of [{taskId: randomUUID(), expectedTaskRevision: 1, action: "stop"},
    {taskId: task.id, expectedTaskRevision: 2, action: "read"}]) {
    assert.equal(code(await f.execute({kind: "task", sessionId, control})), "assistant.unavailable");
  }
  const command = {kind: "task", sessionId, control: {taskId: task.id, expectedTaskRevision: 1, action: "stop"}};
  assert.equal(code(await f.execute(command, {...f.owner, key: {}})), "assistant.unavailable");
  f.state.allowed = false; assert.equal(code(await f.execute(command)), "assistant.unavailable");
  assert.equal(calls, 0); f.service.close();
});

test("only the task observed in this reply can publish its progress and result facts", async () => {
  const first = ownedTask();
  const second = {...ownedTask(), state: "succeeded" as const, canStop: false, percent: 100,
    review: {verification: "recorded-at-completion" as const, facts: [{label: "epochs" as const, value: 2}]}};
  let reads = 0, controls = 0;
  const f = fixture({mutate(source) {
    source.readTasks = async () => {reads++; return {kind: "observed", tasks: [first, second]};};
    source.controlTask = async selection => {
      controls++;
      assert.equal(selection.taskId, first.id);
      return {kind: "observed", tasks: [first, second]};
    };
  }});
  const sessionId = await f.open();
  const before = value(await f.execute({kind: "read", sessionId}));
  assert.equal(before.tasks?.[1].review?.facts[0].value, 2);
  const selected = value(await f.execute({kind: "task", sessionId, control: {taskId: first.id, expectedTaskRevision: first.revision, action: "read"}}));
  assert.equal(selected.tasks?.[0].percent, 10);
  assert.deepEqual([selected.tasks?.[1].id, selected.tasks?.[1].sourceStatus, selected.tasks?.[1].percent, selected.tasks?.[1].review],
    [second.id, "unavailable", null, null]);
  const open = value(await f.execute({kind: "open"}));
  assert.equal(open.sessionId, sessionId);
  assert.ok(open.revision > selected.revision);
  assert.deepEqual(open.tasks?.map(task => task.percent), [null, null]);
  const chat = value(await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Continue this chat."}));
  assert.deepEqual(chat.tasks?.map(task => task.sourceStatus), ["unavailable", "unavailable"]);
  assert.deepEqual(chat.tasks?.map(task => task.review), [null, null]);
  assert.deepEqual([reads, controls], [1, 1]);
  const fresh = value(await f.execute({kind: "read", sessionId}));
  assert.ok(fresh.revision > chat.revision);
  assert.equal(fresh.tasks?.[1].review?.facts[0].value, 2);
  f.service.close();
});

test("held task IO stays fenced and suppresses new data after owner withdrawal", async () => {
  const task = ownedTask(), gate = deferred(); let reads = 0;
  const f = fixture({mutate(source) {
    source.readTasks = async () => {reads++; await gate.promise; return {kind: "observed", tasks: [task]};};
    source.controlTask = async () => {assert.fail("No parallel task effect is authorized.");};
  }});
  const sessionId = await f.open(); const pending = f.execute({kind: "read", sessionId}); await flush();
  assert.equal(await f.service.observeOriginalSettlement(), false); assert.equal(f.state.proofs, 0);
  assert.equal(code(await f.execute({kind: "read", sessionId})), "assistant.busy");
  f.state.current = false; gate.resolve();
  const refused = await pending; assert.equal(code(refused), "assistant.unavailable");
  assert.equal(JSON.stringify(refused).includes(task.id), false); assert.equal(reads, 1); f.service.close();
});

test("partial or replaced task capabilities never gain original-source authority", async () => {
  let substitutions = 0;
  const partial = fixture({mutate(source) {source.readTasks = async () => {substitutions++; return {kind: "observed", tasks: []};};}});
  assert.equal(code(await partial.execute({kind: "open"})), "assistant.unavailable");
  assert.equal(substitutions, 0); assert.equal(await partial.service.observeOriginalSettlement(), false); partial.service.close();
  const f = fixture({mutate(source) {
    source.readTasks = async () => ({kind: "observed", tasks: []});
    source.controlTask = async () => ({kind: "not-dispatched"});
  }});
  const sessionId = await f.open();
  f.source.readTasks = async () => {substitutions++; return {kind: "observed", tasks: [ownedTask()]};};
  assert.equal(code(await f.execute({kind: "read", sessionId})), "assistant.unavailable");
  assert.equal(substitutions, 0); assert.equal(await f.service.observeOriginalSettlement(), false); f.service.close();
});

test("a nested active native-task projection is refused without evaluating hooks or certifying cleanup", async () => {
  let hooks = 0;
  const active = new Proxy(ownedTask(), {getPrototypeOf() {hooks++; throw new Error("Private source detail.");},
    ownKeys() {hooks++; throw new Error("Private source detail.");}});
  const f = fixture({mutate(source) {
    source.readTasks = async () => ({kind: "observed", tasks: [active]});
    source.controlTask = async () => ({kind: "not-dispatched"});
  }});
  const sessionId = await f.open(); const refused = await f.execute({kind: "read", sessionId});
  assert.equal(code(refused), "assistant.unavailable"); assert.equal(hooks, 0);
  assert.equal(JSON.stringify(refused).includes("Private source detail"), false);
  assert.equal(await f.service.observeOriginalSettlement(), false); f.service.close();
});

test("opening and reading bind an inert original source; copied replies are correlated", async () => {
  const f = fixture(), sessionId = await f.open();
  assert.equal(f.state.prepares, 1); assert.equal(f.state.effects + f.state.submits + f.state.checks, 0);
  assert.equal(value(await f.execute({kind: "open"})).sessionId, sessionId);
  assert.equal(value(await f.execute({kind: "read", sessionId})).phase, "idle");
  assert.equal(f.state.prepares, 1); assert.equal(f.state.proofs, 0, "Display reads do not invent or request physical cleanup.");
  f.service.close(); assert.equal(f.state.stops, 1); assert.equal(await f.service.observeOriginalSettlement(), true);
});

test("repeated or lost turn replies do not dispatch twice and conflicting text is refused", async () => {
  const f = fixture(), gate = deferred(), sessionId = await f.open(), turnId = randomUUID();
  f.state.replyWait = () => gate.promise;
  const command = {kind: "submit", sessionId, turnId, text: "Inspect."};
  assert.equal(value(await f.execute(command)).turn?.phase, "running");
  assert.equal(value(await f.execute(command)).turn?.turnId, turnId);
  assert.equal(code(await f.execute({...command, text: "Different action."})), "assistant.invalid-request");
  assert.equal(code(await f.execute({...command, turnId: randomUUID()})), "assistant.busy");
  assert.equal(f.state.submits, 1); assert.equal(f.state.effects, 1);
  gate.resolve(); await flush();
  const result = value(await f.execute(command)); assert.equal(result.phase, "idle"); assert.equal(result.turn?.text, f.state.text);
  assert.equal(f.state.submits, 1); assert.equal(f.state.checks, 1);
  f.state.publicAllowed = false;
  assert.equal(value(await f.execute({kind: "read", sessionId})).turn?.text, f.state.text, "Already copied public output needs current business authority, not another key lookup.");
  assert.equal(f.state.checks, 1); f.service.close();
});

test("another app owner or changed authority cannot act on or read the original session", async () => {
  const f = fixture(), sessionId = await f.open();
  for (const changed of [{key: {}}, {principalId: "other.operator"}, {registeredClientId: "other.client"},
    {organizationId: createOrganizationId("other-org")}, {workspaceId: createWorkspaceId("other-workspace")}]) {
    const who = {...f.owner, ...changed};
    assert.equal(code(await f.execute({kind: "read", sessionId}, who)), "assistant.unavailable");
    assert.equal(code(await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Do not execute."}, who)), "assistant.unavailable");
  }
  f.state.allowed = false; assert.equal(code(await f.execute({kind: "read", sessionId})), "assistant.unavailable");
  f.state.allowed = true; f.state.current = false;
  assert.equal(code(await f.execute({kind: "read", sessionId})), "assistant.unavailable");
  assert.equal(f.state.submits + f.state.effects, 0); f.service.close();
  assert.equal(await f.service.observeOriginalSettlement(), true, "Original physical observation survives business withdrawal.");
});

test("authority withdrawal while its policy read waits cannot prepare or disclose a source", async () => {
  const f = fixture(), gate = deferred(), entered = deferred();
  f.state.authorizeWait = async () => {entered.resolve(); await gate.promise;};
  const opening = f.execute({kind: "open"}); await entered.promise; f.state.current = false; gate.resolve();
  assert.equal(code(await opening), "assistant.unavailable"); assert.equal(f.state.prepares, 0);
});

test("Stop is original, idempotent and independent of pending delivery and physical closure", async () => {
  const f = fixture(), gate = deferred(), sessionId = await f.open(); f.state.physical = false; f.state.replyWait = () => gate.promise;
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Run."});
  assert.equal(value(await f.execute({kind: "stop", sessionId})).phase, "unconfirmed");
  await f.execute({kind: "stop", sessionId}); assert.equal(f.state.stops, 1);
  assert.equal(await f.service.observeOriginalSettlement(), false);
  gate.resolve(); await flush();
  assert.equal(value(await f.execute({kind: "read", sessionId})).phase, "unconfirmed");
  assert.equal(await f.service.observeOriginalSettlement(), false);
  f.state.physical = true; f.state.current = false;
  assert.equal(await f.service.observeOriginalSettlement(), true); assert.equal(f.state.effects, 1);
});

test("source protection runs before publication and no private answer escapes", async () => {
  const f = fixture(), sessionId = await f.open(); f.state.text = "Do not publish synthetic-private-key.";
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Inspect."}); await flush();
  const result = await f.execute({kind: "read", sessionId});
  assert.equal(value(result).phase, "unconfirmed"); assert.equal(JSON.stringify(result).includes("synthetic-private-key"), false);
  assert.equal(f.state.checks, 1); assert.equal(f.state.effects, 1); f.service.close();
});

test("pending approval belongs to the exact turn and original decision owner", async () => {
  const f = fixture({approval: true}), sessionId = await f.open(), turnId = randomUUID();
  await f.execute({kind: "submit", sessionId, turnId, text: "Inspect."}); await flush();
  const pending = value(await f.execute({kind: "read", sessionId})); assert.equal(pending.phase, "approval-required");
  assert.equal(f.state.effects, 0); assert.equal(pending.turn?.turnId, turnId); assert.ok(pending.approval);
  const decide = {kind: "decide", sessionId, fingerprint: pending.approval.fingerprint, expectedRevision: pending.approval.revision,
    decision: {kind: "approve", mode: "whole-plan"}};
  assert.equal(code(await f.execute({...decide, fingerprint: "b".repeat(64)})), "assistant.unavailable");
  assert.equal(f.state.decisions, 0);
  f.state.decisionAllowed = false; assert.equal(code(await f.execute(decide)), "assistant.unavailable");
  assert.equal(f.state.effects, 0); f.state.decisionAllowed = true;
  await f.execute(decide); await flush(); assert.equal(f.state.approved, true); assert.equal(f.state.effects, 1);
  assert.equal(value(await f.execute({kind: "read", sessionId})).turn?.phase, "completed"); f.service.close();
});

test("a stale-turn approval cannot attach to a later or unrelated turn", async () => {
  const f = fixture({reply: async (_turn, _active, control) => {
    await control.onApproval({} as never, randomUUID()); return {kind: "message", text: "Never public."};
  }}), sessionId = await f.open();
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Inspect."}); await flush();
  assert.equal(code(await f.execute({kind: "read", sessionId})), "assistant.unavailable");
  assert.equal(f.state.effects, 0); assert.equal(await f.service.observeOriginalSettlement(), false); f.service.close();
});

test("unsupported preparation leaves the original slot unknown and never retries or executes hooks", async () => {
  for (const kind of ["sync", "thenable", "extra", "getter"] as const) {
    let hooks = 0;
    const f = fixture({prepare(source) {
      if (kind === "sync") return {kind: "prepared", source};
      if (kind === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; return undefined;}});
      if (kind === "extra") return Promise.resolve({kind: "prepared", source, unknown: true});
      return Promise.resolve(Object.defineProperty({source}, "kind", {enumerable: true, get() {hooks++; return "prepared";}}));
    }});
    assert.equal(code(await f.execute({kind: "open"})), "assistant.unavailable", kind);
    assert.equal(code(await f.execute({kind: "open"})), "assistant.unavailable", kind);
    assert.equal(f.state.prepares, 1, kind); assert.equal(f.state.effects + hooks, 0, kind);
    assert.equal(await f.service.observeOriginalSettlement(), false); f.service.close();
  }
});

test("changed original methods cannot publish, be called as substitutes or provide cleanup", async () => {
  const f = fixture(), sessionId = await f.open(); let substitutions = 0;
  f.source.submit = async () => {substitutions++; return {kind: "message", text: "Untrusted."};};
  assert.equal(code(await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Inspect."})), "assistant.unavailable");
  assert.equal(substitutions + f.state.effects, 0); assert.equal(await f.service.observeOriginalSettlement(), false); f.service.close();
});

test("a factory cannot lend an already prepared source to another app owner", async () => {
  let first: InAppAssistantPreparedSource | undefined;
  const f = fixture({prepare(source) {first ??= source; return Promise.resolve({kind: "prepared", source: first});}});
  const sessionId = await f.open(), other = {...f.owner, key: {}, principalId: "other.operator", registeredClientId: "other.app"};
  assert.equal(code(await f.execute({kind: "open"}, other)), "assistant.unavailable");
  assert.equal(f.state.stops + f.state.effects, 0, "Refusing an alias cannot stop or execute its real owner's source.");
  assert.equal(value(await f.execute({kind: "read", sessionId})).sessionId, sessionId); f.service.close();
});

test("a fresh open follows known original Stop and closure; old session IDs never resume", async () => {
  const f = fixture(), old = await f.open();
  await f.execute({kind: "stop", sessionId: old});
  const next = await f.open(); assert.notEqual(next, old); assert.equal(f.state.prepares, 2);
  assert.equal(code(await f.execute({kind: "submit", sessionId: old, turnId: randomUUID(), text: "Do not replay."})), "assistant.unavailable");
  assert.equal(f.state.effects, 0); f.service.close();
});

test("an unsupported submit result cannot be reused as completion or repeated automatically", async () => {
  let hooks = 0;
  const f = fixture({reply: () => Object.defineProperty({}, "then", {get() {hooks++; return undefined;}})}), sessionId = await f.open();
  const command = {kind: "submit", sessionId, turnId: randomUUID(), text: "Inspect."};
  await f.execute(command); await flush();
  assert.equal(code(await f.execute(command)), "assistant.unavailable");
  assert.equal(await f.service.observeOriginalSettlement(), false);
  assert.equal(f.state.submits, 1); assert.equal(f.state.effects + hooks + f.state.proofs, 0); f.service.close();
});

test("owner accessors refuse without evaluation and shutdown stops new admission", async () => {
  const f = fixture(); let hooks = 0;
  const active = Object.defineProperty({...f.owner}, "isCurrent", {enumerable: true, get() {hooks++; return () => true;}});
  assert.equal(code(await f.execute({kind: "open"}, active)), "assistant.unavailable"); assert.equal(hooks, 0);
  f.service.stopAdmission(); assert.equal(code(await f.execute({kind: "open"})), "assistant.unavailable");
  assert.equal(f.state.prepares, 0); assert.equal(await f.service.observeOriginalSettlement(), true);
});
