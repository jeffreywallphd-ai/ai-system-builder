import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessToolCallOutcome, HeadlessToolBrokerPort} from "../../../ports/headless-tools";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../../ports/headless-tools";
import {createHeadlessUserInputService, HEADLESS_USER_INPUT_REPLY_CAPACITY} from "../headless-user-input.service";
import {createHeadlessQuestionToolBroker as compose, HEADLESS_QUESTION_TOOL_NAME as name,
  HEADLESS_QUESTION_TOOL_DESCRIPTION, HEADLESS_QUESTION_TEMPLATE_IDS} from "../headless-question-tool-broker";

const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
const request = (templateId = "data-licenses") => ({name, argumentsJson: JSON.stringify({templateId})});
const ordinary = {name: "aisb_host_describe", argumentsJson: "{}"};
function licenses() {return {kind: "form", purpose: "preferences", title: "Choose data licenses",
  explanation: "These preferences prepare a draft and do not approve collection.", fields: [
    {id: "licenses", kind: "choice", label: "Which sources may the draft use?", required: true,
      choices: [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources with license labels"}], default: "open"}]};}
function source() {return {kind: "form", purpose: "resource-selection", title: "Choose a saved source",
  explanation: "This selects a source in the original workspace without starting collection.", fields: [
    {id: "source", kind: "resource", label: "Saved source", required: true, choices: [{id: "notes", label: "Reference notes"}]}]};}
function fixture() {
  const state = {now: 1000, current: true, forwards: 0, ids: 0};
  const service = createHeadlessUserInputService({now: () => state.now, issueId: () => {state.ids++; return randomUUID();}});
  const owner = {key: {}, hostIncarnationId: randomUUID() as HeadlessHostIncarnationId, organizationId: createOrganizationId("question-broker-org"),
    principalId: "operator.synthetic", workspaceId: createWorkspaceId("question-broker-workspace"), registeredClientId: randomUUID(),
    sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000, isCurrent: () => state.current};
  const turn = service.bind(owner)!;
  const broker = createHeadlessToolBroker({guides: {overview: "Use the original scoped app tools. " + "Public guidance. ".repeat(100)},
    forward: async () => {state.forwards++; return {ok: false, code: "headless.forbidden"};}});
  const templates = [{id: "data-licenses" as const, proposal: licenses()}, {id: "sources" as const, proposal: source()}];
  const options = {broker, turn, templates, isCurrent: () => state.current};
  const decorated = compose(options)!; assert.ok(decorated);
  return {state, service, owner, turn, broker, templates, options, decorated};
}
function pending(f: ReturnType<typeof fixture>) {
  const q = f.turn.read(); assert.equal(q.kind, "pending"); if (q.kind !== "pending") throw Error("Expected actual original question."); return q.question;
}
function cancel(f: ReturnType<typeof fixture>) {
  const q = pending(f);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: q.target, kind: "cancel"};
  assert.equal(f.turn.submit(answer).kind, "recorded");
}

test("real original broker and owner create a copied host question with values-free metadata", async () => {
  const f = fixture(), before = f.broker.listTools();
  const listed = f.decorated.listTools()!; assert.deepEqual(listed.slice(0, -1), before);
  assert.equal(listed.at(-1), HEADLESS_QUESTION_TOOL_DESCRIPTION); assert(Object.isFrozen(listed));
  assert.deepEqual(f.broker.listTools(), before); assert.equal(f.state.ids + f.state.forwards, 0);
  f.templates[0].proposal.fields[0].label = "Changed later";
  const result = await f.decorated.call(request(), control()); assert.equal(result.kind, "reply"); if (result.kind !== "reply") return;
  const q = pending(f); assert.equal(q.target.workspaceId, f.owner.workspaceId); assert.equal(q.target.clientId, f.owner.registeredClientId);
  assert.equal(q.target.sessionId, f.owner.sessionId); assert.equal(q.target.turnId, f.owner.turnId); assert.equal(q.expiresAt, f.owner.deadline);
  assert.equal(q.kind, "form"); if (q.kind === "form") assert.equal(q.fields[0].label, "Which sources may the draft use?");
  assert.deepEqual(JSON.parse(result.resultJson), {ok: true, version: HEADLESS_USER_INPUT_VERSION, inputRequired: {templateId: "data-licenses", target: q.target}});
  assert(!/Changed later|Which sources|Reference notes|choices|values|permissions/.test(result.resultJson));
  assert.equal(f.state.ids, 1); assert.equal(f.state.forwards, 0);
});

test("discovery preserves original order, schemas, annotations and long public guides", () => {
  const f = fixture(), names = [name, "aisb_host_describe"], selection = {toolNames: names, guideIds: ["overview" as const]};
  const actual = f.decorated.describe(selection)!; assert.ok(actual);
  assert.deepEqual(actual.tools.map(t => t.name), names); assert.equal(actual.tools[0], HEADLESS_QUESTION_TOOL_DESCRIPTION);
  assert.deepEqual(actual.tools[1], f.broker.listTools()![0]); assert.deepEqual(actual.guides, f.broker.describe({toolNames: [], guideIds: ["overview"]})!.guides);
  const schema = JSON.parse(actual.tools[0].inputSchemaJson);
  assert.deepEqual(schema, {type: "object", properties: {templateId: {type: "string", enum: HEADLESS_QUESTION_TEMPLATE_IDS}}, required: ["templateId"], additionalProperties: false});
  for (const invalid of [{toolNames: [name, name], guideIds: []}, {toolNames: ["unknown"], guideIds: []},
    {toolNames: [name], guideIds: ["unknown"]}, {toolNames: [name], guideIds: [], extra: true}])
    assert.equal(f.decorated.describe(invalid as Parameters<HeadlessToolBrokerPort["describe"]>[0]), undefined);
});

test("closed model selectors cannot supply fields, resources, actors, execution, deadlines or permission", async () => {
  const f = fixture();
  for (const argumentsJson of ["null", "[]", "{", '{}', '{"templateId":"unknown"}', '{"templateId":"workspace"}',
    ...[{fields: []}, {target: f.owner}, {expiresAt: 9000}, {actor: "admin"}, {executor: "shell"}, {permissions: ["all"]}, {approved: true},
      {choices: [{id: "private", label: "Private source"}]}].map(extra => JSON.stringify({templateId: "sources", ...extra})),
    '"' + "x".repeat(8193) + '"']) {
    assert.equal((await f.decorated.call({name, argumentsJson}, control())).kind, "not-dispatched");
  }
  assert.deepEqual(f.turn.read(), {kind: "empty"}); assert.equal(f.state.ids + f.state.forwards, 0);
});

test("one pending question is not replaced, and it prevents further model tool effects", async () => {
  const f = fixture(), first = await f.decorated.call(request(), control()), original = pending(f);
  assert.deepEqual(await f.decorated.call(request(), control()), first);
  assert.deepEqual(await f.decorated.call(request("sources"), control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.deepEqual(await f.decorated.call(ordinary, control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.deepEqual(pending(f), original); assert.equal(f.state.ids, 1); assert.equal(f.state.forwards, 0);
  cancel(f); assert.equal((await f.decorated.call(ordinary, control())).kind, "reply"); assert.equal(f.state.forwards, 1);
  assert.equal((await f.decorated.call(request("sources"), control())).kind, "reply");
  assert.equal(pending(f).target.revision, 2);
});

test("a pre-existing or independently superseded question cannot be adopted by a lookalike request", async () => {
  const f = fixture(); f.turn.publish(licenses()); const original = pending(f);
  assert.deepEqual(await f.decorated.call(request(), control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.deepEqual(pending(f), original); cancel(f);
  await f.decorated.call(request(), control()); f.turn.publish(source()); const newer = pending(f);
  assert.equal((await f.decorated.call(request(), control())).kind, "not-dispatched"); assert.deepEqual(pending(f), newer);
});

test("original calls retain exact outcomes and a held call prevents a simultaneous question", async () => {
  const f = fixture(); let release!: () => void, calls = 0;
  const held = new Promise<void>(resolve => {release = resolve;});
  const original = createHeadlessToolBroker({forward: async () => {calls++; await held; return {ok: false, code: "headless.forbidden"};}});
  const decorated = compose({...f.options, broker: original})!;
  const result = decorated.call(ordinary, control()); await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(await decorated.call(request(), control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.equal(f.state.ids, 0); release();
  assert.deepEqual(await result, {kind: "reply", resultJson: JSON.stringify({ok: false, code: "headless.forbidden"}), isError: true});
  assert.equal(calls, 1); assert.equal((await decorated.call(request(), control())).kind, "reply");
});

test("unknown original dispatch remains fenced without retries or synthetic settlement", async () => {
  const f = fixture(); let calls = 0;
  const original = createHeadlessToolBroker({forward: async () => {calls++; throw Error("Private adapter failure.");}});
  const decorated = compose({...f.options, broker: original})!;
  assert.deepEqual(await decorated.call(ordinary, control()), {kind: "unconfirmed", code: "headless.unavailable"});
  for (const input of [ordinary, request()]) assert.equal((await decorated.call(input, control())).kind, "not-dispatched");
  assert.equal(decorated.listTools(), undefined); assert.equal(calls, 1); assert.equal(f.state.ids, 0);
  assert.equal("reset" in decorated || "stop" in decorated || "isSettled" in decorated, false);
});

test("expiry, withdrawal, cancellation and changed original methods deny new questions", async () => {
  for (const mode of ["expired", "withdrawn", "current", "caller", "cancelled", "replaced"] as const) {
    const f = fixture(), abort = new AbortController(); let allowed = true;
    const options = {...f.options, broker: {...f.broker}}, decorated = compose(options)!;
    if (mode === "expired") f.state.now = f.owner.deadline;
    if (mode === "withdrawn") f.turn.withdraw();
    if (mode === "current") f.state.current = false;
    if (mode === "caller") allowed = false;
    if (mode === "cancelled") abort.abort();
    if (mode === "replaced") options.broker.call = async () => {throw Error("Replacement must not run.");};
    assert.equal((await decorated.call(request(), {signal: abort.signal, isCurrent: () => allowed})).kind, "not-dispatched", mode);
    assert.equal(f.state.ids + f.state.forwards, 0, mode);
  }
});

test("host templates refuse unsafe entry, active objects and unapproved template purposes", () => {
  const f = fixture(); let traps = 0;
  const getter = Object.defineProperty(licenses(), "fields", {enumerable: true, get() {traps++; return [];}});
  const proxy = new Proxy(licenses(), {ownKeys() {traps++; return [];}, getPrototypeOf() {traps++; return Object.prototype;}});
  for (const proposal of [getter, proxy, {...licenses(), title: "Enter a password"}, {...licenses(), expiresAt: 9999},
    {...licenses(), kind: "approval-reference"}, {...licenses(), purpose: "resource-selection"},
    {...licenses(), fields: [{...licenses().fields[0], choices: [{id: "hf_" + "a".repeat(32), label: "Private"}]}]}])
    assert.equal(compose({...f.options, templates: [{id: "data-licenses", proposal}]}), undefined);
  assert.equal(compose({...f.options, templates: [f.templates[0], f.templates[0]]}), undefined);
  const active = Object.defineProperty({...f.options}, "templates", {enumerable: true, get() {traps++; return f.templates;}});
  assert.equal(compose(active), undefined); assert.equal(traps, 0); assert.equal(f.state.ids, 0);
});

test("five full host forms keep their independent existing request budgets", async () => {
  const f = fixture(), purposes = {workspace: "resource-selection", sources: "resource-selection", "data-licenses": "preferences",
    "training-settings": "configuration", "system-details": "configuration"};
  const templates = HEADLESS_QUESTION_TEMPLATE_IDS.map(id => ({id, proposal: {...licenses(), purpose: purposes[id],
    fields: Array.from({length: 8}, (_, index) => ({id: `field${index}`, kind: "choice", label: `Option group ${index}`, required: true,
      choices: Array.from({length: 12}, (_, item) => ({id: `option${item}`, label: `Available choice ${item}`}))}))}}));
  assert(templates.every(template => Buffer.byteLength(JSON.stringify(template.proposal)) < 8192));
  const decorated = compose({...f.options, templates}); assert.ok(decorated);
  for (const template of templates) {assert.equal((await decorated.call(request(template.id), control())).kind, "reply"); cancel(f);}
  assert.equal(f.state.ids, 5);
});

test("active discovery metadata cannot execute accessors or be serialized as data", () => {
  const f = fixture(); let reads = 0;
  const tool = {...f.broker.listTools()![0], annotations: Object.defineProperty({}, "readOnlyHint", {enumerable: true, get() {reads++; return true;}})};
  assert.equal(compose({...f.options, broker: {...f.broker, listTools: () => [tool]}}), undefined);
  const tools = [f.broker.listTools()![0]];
  Object.defineProperty(tools, "0", {enumerable: true, get() {reads++; return tool;}});
  assert.equal(compose({...f.options, broker: {...f.broker, listTools: () => tools}}), undefined);
  const guide = Object.defineProperty({id: "overview"}, "text", {enumerable: true, get() {reads++; return "Private guide";}});
  const decorated = compose({...f.options, broker: {...f.broker, describe: () => ({tools: [], guides: [guide]})} as unknown as HeadlessToolBrokerPort})!;
  assert.equal(decorated.describe({toolNames: [name], guideIds: ["overview"]}), undefined); assert.equal(reads, 0);
});

test("publication uncertainty preserves the actual pending question and refuses a new attempt", async () => {
  const f = fixture(), turn = {...f.turn, publish(proposal: unknown) {f.turn.publish(proposal); throw Error("Lost local acknowledgement.");}};
  const decorated = compose({...f.options, turn})!;
  assert.deepEqual(await decorated.call(request(), control()), {kind: "unconfirmed", code: "headless.unavailable"});
  const original = pending(f);
  assert.equal((await decorated.call(request(), control())).kind, "not-dispatched"); assert.deepEqual(pending(f), original);
  assert.equal(f.state.ids, 1); assert.equal(f.state.forwards, 0);
});

test("unknown, unavailable and partial publication acknowledgements retain the same uncertainty fence", async () => {
  for (const acknowledgement of [{}, {kind: "unknown"}, {kind: "unavailable"}, {kind: "empty"}, {kind: "pending"},
    {kind: "pending", question: undefined}, {kind: "answered"}, {kind: "capacity", question: {}}]) {
    const f = fixture(), turn = {...f.turn, publish(proposal: unknown) {
      f.turn.publish(proposal); return acknowledgement as ReturnType<typeof f.turn.publish>;
    }}, decorated = compose({...f.options, turn})!;
    assert.deepEqual(await decorated.call(request(), control()), {kind: "unconfirmed", code: "headless.unavailable"});
    const question = pending(f);
    assert.equal(decorated.listTools(), undefined);
    // A later answer does not turn an unknown earlier acknowledgement into a
    // new admission or settlement proof for this facade.
    cancel(f);
    for (const input of [ordinary, request(), request("sources")]) assert.equal((await decorated.call(input, control())).kind, "not-dispatched");
    assert.equal(f.state.ids, 1); assert.equal(f.state.forwards, 0);
    assert.equal(f.turn.submit({version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "cancel"}).kind, "replayed");
  }
});

test("original finite inventories fit one extra card; larger or excessive discovery stays unavailable", () => {
  const f = fixture();
  for (const options of [{}, {enableAuthoring: true}, {enableConversation: true}, {enablePresentation: true},
    {enableAuthoring: true, enableConversation: true, enablePresentation: true}, {enablePlanReview: true},
    {managed: true, enablePlanReview: true}, {enablePlanReview: true, enableModelTaskControl: true},
    {managed: true, enablePlanReview: true, enableModelTaskControl: true},
    {managed: true, enableAuthoring: true, enableConversation: true, enableManagedConsent: true, enableManagedDelivery: true}]) {
    const original = createHeadlessToolBroker(options), decorated = compose({...f.options, broker: original})!;
    const tools = decorated.listTools()!; assert.equal(tools.length, original.listTools()!.length + 1);
    assert(tools.length <= 35 && Buffer.byteLength(JSON.stringify(tools)) <= 256 * 1024);
  }
  const original = f.broker.listTools()!, base = original[0];
  const fake = (tools: readonly unknown[]) => ({...f.broker, listTools: () => tools}) as HeadlessToolBrokerPort;
  const tools = Array.from({length: 34}, (_, index) => ({...base, name: `aisb_tool_${String.fromCharCode(97 + index % 26)}${index >= 26 ? "b" : "a"}`}));
  assert.equal(compose({...f.options, broker: fake(tools)})!.listTools()!.length, HEADLESS_TOOL_BROKER_LIMITS.tools);
  assert.equal(compose({...f.options, broker: fake([...tools, {...base, name: "aisb_excess"}])}), undefined);
  assert.equal(compose({...f.options, broker: fake([{...base, inputSchemaJson: "x".repeat(256 * 1024 + 1)}])}), undefined);
  assert.equal(compose({...f.options, broker: fake([base, base])}), undefined);
});

test("original bounded answer history refuses further publication without discarding previous replies", async () => {
  const f = fixture(); let first: ReturnType<typeof pending> | undefined;
  for (let index = 0; index < HEADLESS_USER_INPUT_REPLY_CAPACITY; index++) {
    assert.equal((await f.decorated.call(request(), control())).kind, "reply"); first ??= pending(f); cancel(f);
  }
  assert.equal((await f.decorated.call(request(), control())).kind, "not-dispatched");
  assert.equal(f.turn.submit({version: HEADLESS_USER_INPUT_VERSION, target: first!.target, kind: "cancel"}).kind, "replayed");
  assert.equal(f.state.forwards, 0);
});

test("separate workspace owners cannot alias questions or receive another owner's values", async () => {
  const f = fixture(), other = fixture();
  await f.decorated.call(request(), control()); await other.decorated.call(request(), control());
  const first = pending(f), second = pending(other); assert.notEqual(first.target.requestId, second.target.requestId);
  assert.equal(other.turn.submit({version: HEADLESS_USER_INPUT_VERSION, target: first.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}).kind, "stale");
  assert.equal(other.turn.readAnswer(first.target).kind, "unavailable"); assert.deepEqual(pending(other), second);
  assert.equal(f.state.forwards + other.state.forwards, 0);
});

test("lazy metadata is read only for the requested fixed question and pending replay does not re-read", async () => {
  const f = fixture(); let reads = 0;
  const lazy = compose({...f.options, templates: [], async resolveTemplate(id, active) {
    assert(active.isCurrent()); assert.equal(id, "sources"); reads++; return {id, proposal: source()};
  }})!; assert(lazy);
  assert(lazy.listTools()); assert(lazy.describe({toolNames: [name], guideIds: []})); assert.equal(reads, 0);
  assert.equal((await lazy.call(request("unknown"), control())).kind, "not-dispatched"); assert.equal(reads, 0);
  assert.equal((await lazy.call(request("sources"), control())).kind, "reply"); assert.equal(reads, 1);
  assert.equal((await lazy.call(request("sources"), control())).kind, "reply"); assert.equal(reads, 1);
  assert.equal(pending(f).target.workspaceId, f.owner.workspaceId);
  assert.equal(compose({...f.options, async resolveTemplate() {return undefined;}}), undefined, "Two metadata sources are ambiguous.");
  assert.equal(f.state.forwards, 0); cancel(f);
});

test("an in-flight lazy read holds exclusivity and cannot publish after revocation or resolver substitution", async () => {
  for (const mode of ["revoke", "replace"] as const) {
    const f = fixture(); let finish!: (value: {id: "sources"; proposal: ReturnType<typeof source>}) => void, reads = 0;
    const options = {...f.options, templates: [], resolveTemplate: () => {reads++; return new Promise<{id: "sources"; proposal: ReturnType<typeof source>}>(resolve => {finish = resolve;});}};
    const lazy = compose(options)!; const first = lazy.call(request("sources"), control());
    assert.equal(reads, 1); assert.deepEqual(await lazy.call(request("sources"), control()), {kind: "not-dispatched", code: "headless.busy"});
    if (mode === "revoke") f.state.current = false;
    else options.resolveTemplate = () => {assert.fail("A replaced resolver cannot run.");};
    finish({id: "sources", proposal: source()}); assert.equal((await first).kind, "not-dispatched");
    assert.equal(f.state.ids, 0); assert.equal(f.turn.read().kind, mode === "revoke" ? "unavailable" : "empty");
  }
});

test("known missing or rejected metadata and wrong/active templates publish nothing", async () => {
  for (const mode of ["missing", "rejected", "wrong-id", "active"] as const) {
    const f = fixture(); let traps = 0;
    const lazy = compose({...f.options, templates: [], async resolveTemplate() {
      if (mode === "rejected") throw Error("Synthetic denied metadata.");
      if (mode === "missing") return;
      if (mode === "active") return new Proxy({id: "sources" as const, proposal: source()}, {ownKeys() {traps++; return [];}});
      return {id: "data-licenses", proposal: licenses()};
    }})!;
    assert.equal((await lazy.call(request("sources"), control())).kind, "not-dispatched");
    assert.equal(f.state.ids + f.state.forwards + traps, 0); assert.equal(f.turn.read().kind, "empty");
  }
});

test("foreign or modified metadata promises never invoke then hooks or manufacture settlement", async () => {
  for (const mode of ["foreign", "own-then"] as const) {
    const f = fixture(); let hooks = 0, complete = false;
    const unresolved = mode === "foreign" ? {then() {hooks++;}} : Object.defineProperty(Promise.resolve({id: "sources", proposal: source()}), "then", {value() {hooks++;}});
    const lazy = compose({...f.options, templates: [], resolveTemplate: (() => unresolved) as never})!;
    void lazy.call(request("sources"), control()).then(() => {complete = true;});
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(complete, false); assert.equal(hooks, 0); assert.equal(f.state.ids, 0);
    assert.deepEqual(await lazy.call(request("sources"), control()), {kind: "not-dispatched", code: "headless.busy"});
    f.service.close(); // This pure fixture started no process or native I/O.
  }
});
