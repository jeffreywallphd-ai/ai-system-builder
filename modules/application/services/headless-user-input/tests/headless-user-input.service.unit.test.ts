import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId, type HeadlessUserInputTarget} from "../../../../contracts/headless";
import type {HeadlessUserInputOwner} from "../../../ports/headless-user-input";
import {createHeadlessUserInputService, HEADLESS_USER_INPUT_OWNER_CAPACITY, HEADLESS_USER_INPUT_REPLY_CAPACITY} from "../headless-user-input.service";

const uuid = (n: number) => `${n.toString(16).padStart(8, "0")}-2222-4222-8222-222222222222`;
function fixture() {
  const state = {now: 1000, id: 100, current: true, currentHook: undefined as (() => boolean) | undefined,
    clockHook: undefined as (() => number) | undefined, idHook: undefined as (() => string) | undefined};
  const options = {now: () => state.clockHook ? state.clockHook() : state.now,
    issueId: () => state.idHook ? state.idHook() : uuid(state.id++)};
  const owner: HeadlessUserInputOwner = {key: {}, hostIncarnationId: uuid(1) as HeadlessHostIncarnationId,
    organizationId: createOrganizationId("questions-org"), principalId: "person.synthetic", workspaceId: createWorkspaceId("questions-workspace"),
    registeredClientId: uuid(2), sessionId: uuid(3), turnId: uuid(4), deadline: 4000,
    isCurrent: () => state.currentHook ? state.currentHook() : state.current};
  const service = createHeadlessUserInputService(options);
  return {state, options, owner, service};
}
const form = () => ({kind: "form", purpose: "preferences", title: "Choose data sources",
  explanation: "These choices prepare a draft and do not approve collection.", fields: [
    {id: "license", kind: "choice", required: true, label: "Which sources should be included?",
      choices: [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources, with license labels"}], default: "open"},
  ]});

test("one private observer coalesces real mutations and carries no answer data", async () => {
  const f = fixture(), port = f.service.bind(f.owner)!; let notifications = 0, argumentsSeen = -1;
  const dispose = port.observeChanges!(function(...args: unknown[]) {notifications++; argumentsSeen = args.length;}); assert.ok(dispose);
  assert.equal(port.observeChanges!(() => {throw Error("A second observer must not run.");}), undefined);
  port.publish(form()); const pending = port.publish({...form(), title: "Choose revised sources"}); assert.equal(pending.kind, "pending");
  if (pending.kind !== "pending") return;
  port.submit({version: HEADLESS_USER_INPUT_VERSION, target: pending.question.target, kind: "cancel"}); port.read();
  assert.equal(notifications, 0, "Never invoke a listener within the mutation frame.");
  await Promise.resolve(); assert.equal(notifications, 1); assert.equal(argumentsSeen, 0);
  dispose(); dispose(); port.publish(form()); await Promise.resolve(); assert.equal(notifications, 1);
  const next = port.observeChanges!(() => {notifications++; assert.deepEqual(port.read(), {kind: "unavailable"});}); assert.ok(next);
  f.service.close(); await Promise.resolve(); assert.equal(notifications, 2); next();
});

test("observation disposal, bad listeners and retirement cannot leak queued callbacks", async () => {
  const f = fixture(), port = f.service.bind(f.owner)!; let calls = 0, traps = 0;
  assert.equal(port.observeChanges!(async () => {calls++;}), undefined);
  assert.equal(port.observeChanges!(new Proxy(() => {}, {apply() {traps++;}})), undefined);
  const dispose = port.observeChanges!(() => {calls++;}); assert.ok(dispose);
  port.publish(form()); dispose(); await Promise.resolve(); assert.equal(calls + traps, 0);
  const throwing = port.observeChanges!(() => {calls++; throw Error("Private observer failure.");}); assert.ok(throwing);
  port.publish(form()); await Promise.resolve(); assert.equal(calls, 1);
  const latest = port.observeChanges!(() => {calls++;}); assert.ok(latest); throwing();
  f.state.now = f.owner.deadline; assert.deepEqual(port.read(), {kind: "unavailable"});
  await Promise.resolve(); assert.equal(calls, 2); latest();
  assert.equal(port.observeChanges!(() => {calls++;}), undefined);
  port.read(); await Promise.resolve(); assert.equal(calls, 2);
});

test("original trusted binding publishes, safely reads and supersedes one bounded question", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); assert.equal(f.service.bind(f.owner), port);
  assert.deepEqual(port.read(), {kind: "empty"}); assert.ok(Object.isFrozen(port));
  const raw = form(), first = port.publish(raw); assert.equal(first.kind, "pending"); if (first.kind !== "pending") return;
  assert.equal(first.question.target.clientId, f.owner.registeredClientId); assert.equal(first.question.target.sessionId, f.owner.sessionId);
  assert.equal(first.question.target.turnId, f.owner.turnId); assert.equal(first.question.expiresAt, f.owner.deadline);
  assert.equal(first.question.target.revision, 1); assert.equal(first.question.target.requestId, uuid(100));
  raw.fields[0].label = "Changed"; const read = port.read(); assert.equal(read.kind, "pending"); if (read.kind !== "pending") return;
  assert.notStrictEqual(first.question, read.question); assert.ok(Object.isFrozen(read.question));
  assert.equal(read.question.kind, "form"); if (read.question.kind === "form") assert.equal(read.question.fields[0].label, "Which sources should be included?");
  const second = port.publish({...form(), title: "Choose the revised sources"}); assert.equal(second.kind, "pending");
  if (second.kind === "pending") {assert.equal(second.question.target.revision, 2); assert.equal(second.question.target.requestId, uuid(101));}
  assert.deepEqual(port.read(), second);
});

test("model proposals cannot choose identity, revision, expiry, actors or approval decisions", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const original = port.publish(form()); assert.equal(original.kind, "pending");
  for (const extra of [{target: {}}, {version: "aisb-user-input-v1"}, {expiresAt: 9000}, {revision: 9}, {actor: "admin"},
    {permissions: ["all"]}, {approved: true}, {kind: "approve"}, {title: "Enter a password"}, {fields: []}]) {
    assert.deepEqual(port.publish({...form(), ...extra}), {kind: "unavailable"});
    assert.deepEqual(port.read(), original, "Failed replacement must preserve the original question.");
  }
  const ref = port.publish({kind: "approval-reference", title: "Review requested permissions",
    explanation: "Use the original approval control.", reference: {kind: "plan-review", fingerprint: "a".repeat(64), revision: 1}});
  assert.equal(ref.kind, "pending"); assert.equal("answer" in port, false); assert.equal("approve" in port, false);
});

test("lookalike identities or private keys cannot take over a current original turn", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); const original = port.publish(form());
  assert.equal(f.service.bind({...f.owner}), undefined, "Same key from a copied owner is not the original capability.");
  assert.equal(f.service.bind({...f.owner, key: {}}), undefined, "A new key cannot alias an active original turn.");
  assert.equal(f.service.bind({...f.owner, workspaceId: createWorkspaceId("other-workspace")}), undefined);
  assert.deepEqual(port.read(), original);
  const other = f.service.bind({...f.owner, key: {}, turnId: uuid(20)}); assert.ok(other);
  assert.deepEqual(other.read(), {kind: "empty"}); assert.deepEqual(port.read(), original);
});

test("expired, withdrawn and closed presentation never resumes or settles backend work", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); port.publish(form());
  f.state.now = f.owner.deadline; assert.deepEqual(port.read(), {kind: "unavailable"});
  assert.deepEqual(port.publish(form()), {kind: "unavailable"}); assert.equal(f.service.bind(f.owner), undefined);
  const g = fixture(), second = g.service.bind(g.owner); assert.ok(second); second.publish(form()); second.withdraw(); second.withdraw();
  assert.deepEqual(second.read(), {kind: "unavailable"}); assert.equal(g.service.bind(g.owner), undefined);
  const h = fixture(), third = h.service.bind(h.owner); assert.ok(third); third.publish(form()); h.service.close(); h.service.close();
  assert.deepEqual(third.read(), {kind: "unavailable"}); assert.equal(h.service.bind({...h.owner, key: {}}), undefined);
  assert.deepEqual(Object.keys(third).sort(), ["observeChanges", "publish", "read", "readAnswer", "submit", "withdraw"]);
});

test("current identity, plan fields and captured methods remain exact after binding", () => {
  for (const change of [{workspaceId: createWorkspaceId("changed")}, {organizationId: createOrganizationId("changed")},
    {principalId: "other"}, {registeredClientId: uuid(99)}, {sessionId: uuid(99)}, {turnId: uuid(99)}, {deadline: 9000},
    {isCurrent: () => true}, {key: {}}]) {
    const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); port.publish(form()); Object.assign(f.owner, change);
    assert.deepEqual(port.read(), {kind: "unavailable"});
  }
  const f = fixture(), plan = {fingerprint: "a".repeat(64), revision: 1, step: 1};
  const owner = {...f.owner, plan}, port = f.service.bind(owner); assert.ok(port); assert.equal(port.publish(form()).kind, "pending");
  plan.revision++; assert.deepEqual(port.read(), {kind: "unavailable"});
  const g = fixture(), second = g.service.bind(g.owner); assert.ok(second); second.publish(form()); g.state.current = false;
  assert.deepEqual(second.read(), {kind: "unavailable"}); g.state.current = true; assert.equal(g.service.bind(g.owner), undefined);
});

test("private slot capacity refuses extra owners and reclaims only retired question state", () => {
  const f = fixture(), ports = [];
  for (let n = 0; n < HEADLESS_USER_INPUT_OWNER_CAPACITY; n++) {
    const port = f.service.bind({...f.owner, key: {}, turnId: uuid(20 + n)}); assert.ok(port); ports.push(port);
  }
  assert.equal(f.service.bind({...f.owner, key: {}, turnId: uuid(50)}), undefined);
  ports[0].withdraw(); assert.ok(f.service.bind({...f.owner, key: {}, turnId: uuid(50)}));
  assert.deepEqual(ports[0].read(), {kind: "unavailable"});
});

test("invalid clocks, source replacement, invalid IDs and duplicate current IDs fail closed", () => {
  for (const value of [NaN, Infinity, -1, 0.5, 999]) {
    const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); port.publish(form()); f.state.now = value;
    assert.deepEqual(port.read(), {kind: "unavailable"});
  }
  for (const hook of [() => "invalid", () => {throw new Error("Synthetic private failure");}]) {
    const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); const original = port.publish(form());
    f.state.idHook = hook; assert.deepEqual(port.publish(form()), {kind: "unavailable"}); assert.deepEqual(port.read(), original);
  }
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); const first = port.publish(form());
  f.state.idHook = () => uuid(100); assert.deepEqual(port.publish(form()), {kind: "unavailable"}); assert.deepEqual(port.read(), first);
  f.options.now = () => 1000; assert.deepEqual(port.read(), {kind: "unavailable"});
});

test("reentrant callbacks cannot replace or publish beyond withdrawn or closed owners", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  f.state.idHook = () => {assert.deepEqual(port.publish(form()), {kind: "unavailable"}); port.withdraw(); return uuid(100);};
  assert.deepEqual(port.publish(form()), {kind: "unavailable"}); assert.deepEqual(port.read(), {kind: "unavailable"});
  const g = fixture(); let calls = 0;
  g.state.clockHook = () => {if (++calls === 2) g.service.close(); return 1000;};
  assert.equal(g.service.bind(g.owner), undefined); assert.equal(g.service.bind({...g.owner, key: {}}), undefined);
  const h = fixture(), third = h.service.bind(h.owner); assert.ok(third); third.publish(form());
  h.state.currentHook = () => {h.service.close(); return true;}; assert.deepEqual(third.read(), {kind: "unavailable"});
});

test("business withdrawal during the final clock callback withholds read and publication", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); assert.equal(port.publish(form()).kind, "pending");
  let calls = 0;
  f.state.clockHook = () => {if (++calls === 3) f.state.current = false; return 1000;};
  assert.deepEqual(port.read(), {kind: "unavailable"}); assert.equal(calls, 3);
  const g = fixture(), other = g.service.bind(g.owner); assert.ok(other); calls = 0;
  g.state.clockHook = () => {if (++calls === 3) g.state.current = false; return 1000;};
  assert.deepEqual(other.publish(form()), {kind: "unavailable"}); assert.equal(calls, 3);
  g.state.current = true; g.state.clockHook = undefined;
  assert.deepEqual(other.read(), {kind: "empty"}, "No question was committed after business withdrawal.");
});

test("nested proxies, getters, cycles and hostile owner shapes invoke no traps or private text", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port); let reads = 0;
  const proxied = new Proxy(form().fields[0], {getPrototypeOf() {reads++; throw new Error("Synthetic private failure");}});
  const getter = Object.defineProperty(form(), "title", {enumerable: true, get() {reads++; return "Title";}});
  const cyclic: Record<string, unknown> = form(); cyclic.cycle = cyclic;
  for (const raw of [{...form(), fields: [proxied]}, getter, cyclic, {...form(), title: "x".repeat(20000)},
    Object.assign(Object.create({inherited: true}), form())]) assert.deepEqual(port.publish(raw), {kind: "unavailable"});
  const ownerGetter = Object.defineProperty({...f.owner, key: {}}, "principalId", {enumerable: true, get() {reads++; return "person";}});
  assert.equal(f.service.bind(ownerGetter), undefined);
  assert.equal(f.service.bind(new Proxy(f.owner, {getPrototypeOf() {reads++; return Object.prototype;}})), undefined);
  assert.equal(reads, 0);
});

test("constructor and original callbacks reject unknown, throwing and asynchronous source facts", () => {
  assert.throws(() => createHeadlessUserInputService({now: 1000, issueId: () => uuid(10)} as never));
  const f = fixture(); let reads = 0;
  const getter = Object.defineProperty({...f.options}, "now", {enumerable: true, get() {reads++; return () => 1000;}});
  assert.throws(() => createHeadlessUserInputService(getter)); assert.equal(reads, 0);
  const port = f.service.bind(f.owner); assert.ok(port); port.publish(form());
  f.state.currentHook = () => {throw new Error("Synthetic private failure");};
  assert.deepEqual(port.read(), {kind: "unavailable"});
  const g = fixture(); g.state.currentHook = (() => Promise.resolve(true)) as unknown as () => boolean;
  assert.equal(g.service.bind(g.owner), undefined);
  const h = fixture(); h.state.clockHook = () => {throw new Error("Synthetic private failure");};
  assert.equal(h.service.bind(h.owner), undefined);
});

const response = (target: HeadlessUserInputTarget, value = "all") => ({version: HEADLESS_USER_INPUT_VERSION,
  target, kind: "answer", values: [{fieldId: "license", value}]});

test("current original answers are recorded once with private immutable results and inert acknowledgements", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const shown = port.publish(form()); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
  assert.deepEqual(port.readAnswer(shown.question.target), {kind: "pending"});
  const raw = response(shown.question.target), first = port.submit(raw);
  assert.deepEqual(first, {kind: "recorded", target: shown.question.target, status: "answered"});
  assert.ok(Object.isFrozen(first)); assert.equal("values" in first, false); assert.equal("permissions" in first, false);
  assert.equal(port.read().kind, "answered");
  raw.values[0].value = "open";
  const stored = port.readAnswer(shown.question.target); assert.equal(stored.kind, "resolved"); if (stored.kind !== "resolved") return;
  assert.deepEqual(stored.answer, response(shown.question.target)); assert.ok(Object.isFrozen(stored.answer));
  if (stored.answer.kind === "answer") assert.ok(Object.isFrozen(stored.answer.values) && stored.answer.values.every(Object.isFrozen));
  assert.deepEqual(port.submit(response(shown.question.target)), {kind: "replayed", target: shown.question.target, status: "answered"});
  assert.deepEqual(port.submit(response(shown.question.target, "open")), {kind: "conflict"});
  assert.deepEqual(port.readAnswer(shown.question.target), stored);
});

test("stale pending responses refuse while exact historical retries cannot replace a newer question", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const first = port.publish(form()); assert.equal(first.kind, "pending"); if (first.kind !== "pending") return;
  const second = port.publish({...form(), title: "Choose the revised sources"}); assert.equal(second.kind, "pending"); if (second.kind !== "pending") return;
  assert.deepEqual(port.submit(response(first.question.target)), {kind: "stale"});
  assert.deepEqual(port.readAnswer(first.question.target), {kind: "unavailable"});
  assert.equal(port.submit(response(second.question.target)).kind, "recorded");
  const third = port.publish({...form(), title: "Choose the final sources"}); assert.equal(third.kind, "pending");
  assert.equal(port.submit(response(second.question.target)).kind, "replayed");
  assert.deepEqual(port.read(), third);
  assert.equal(port.submit(response(second.question.target, "open")).kind, "conflict"); assert.deepEqual(port.read(), third);
});

test("complete original target, required values and current actor precede any answer record", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const shown = port.publish(form()); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
  const original = response(shown.question.target);
  for (const extra of [{values: []}, {values: [{fieldId: "license", value: "unknown"}]},
    {values: [{fieldId: "license", value: "all"}, {fieldId: "license", value: "all"}]},
    {approved: true}, {actor: "admin"}, {decision: "approve"}, {kind: "approve"}])
    assert.equal(port.submit({...original, ...extra}).kind, "invalid");
  for (const change of [{hostIncarnationId: uuid(99)}, {workspaceId: createWorkspaceId("other")},
    {clientId: uuid(99)}, {sessionId: uuid(99)}, {turnId: uuid(99)}, {requestId: uuid(99)}, {revision: 2},
    {plan: {fingerprint: "a".repeat(64), revision: 1, step: 1}}, {actor: "admin"}]) {
    const changedTarget: Record<string, unknown> = {...shown.question.target, ...change};
    assert.ok(["invalid", "stale"].includes(port.submit({...original, target: changedTarget}).kind));
    assert.deepEqual(port.readAnswer(changedTarget), {kind: "unavailable"});
  }
  assert.equal(port.read().kind, "pending"); assert.deepEqual(port.readAnswer(shown.question.target), {kind: "pending"});
  Object.assign(f.owner, {principalId: "changed"});
  assert.deepEqual(port.submit(original), {kind: "unavailable"}); assert.deepEqual(port.readAnswer(shown.question.target), {kind: "unavailable"});
});

test("cancelling a form or approval-reference question records no permission or backend Stop", () => {
  for (const input of [form(), {kind: "approval-reference", title: "Review requested permissions",
    explanation: "Use the original approval control.", reference: {kind: "plan-review", fingerprint: "b".repeat(64), revision: 2}}]) {
    const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
    const shown = port.publish(input); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
    if (shown.question.kind === "approval-reference") assert.equal(port.submit(response(shown.question.target)).kind, "invalid");
    const cancel = {version: HEADLESS_USER_INPUT_VERSION, target: shown.question.target, kind: "cancel"};
    assert.deepEqual(port.submit(cancel), {kind: "recorded", target: shown.question.target, status: "cancelled"});
    assert.deepEqual(port.submit(cancel), {kind: "replayed", target: shown.question.target, status: "cancelled"});
    assert.equal(port.read().kind, "cancelled");
    assert.deepEqual(port.readAnswer(shown.question.target), {kind: "resolved", answer: cancel});
    assert.equal(port.submit(response(shown.question.target)).kind, shown.question.kind === "form" ? "conflict" : "invalid");
    assert.equal("stop" in port, false); assert.equal("approve" in port, false); assert.equal("revoke" in port, false);
  }
});

test("bounded reply history refuses further publication without evicting exact replay or old private results", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const targets: HeadlessUserInputTarget[] = [];
  for (let n = 0; n < HEADLESS_USER_INPUT_REPLY_CAPACITY; n++) {
    const shown = port.publish(form()); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
    targets.push(shown.question.target); assert.equal(port.submit(response(shown.question.target)).kind, "recorded");
  }
  assert.deepEqual(port.publish(form()), {kind: "capacity"});
  for (const target of [targets[0], targets[targets.length - 1]]) {
    assert.equal(port.submit(response(target)).kind, "replayed"); assert.equal(port.readAnswer(target).kind, "resolved");
  }
  port.withdraw(); assert.deepEqual(port.readAnswer(targets[0]), {kind: "unavailable"});
});

test("expired or withdrawn original context prevents submission, replay and private result disclosure", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const shown = port.publish(form()); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
  assert.equal(port.submit(response(shown.question.target)).kind, "recorded"); f.state.now = 4000;
  assert.deepEqual(port.submit(response(shown.question.target)), {kind: "unavailable"});
  assert.deepEqual(port.readAnswer(shown.question.target), {kind: "unavailable"});
  const g = fixture(), other = g.service.bind(g.owner); assert.ok(other);
  const second = other.publish(form()); assert.equal(second.kind, "pending"); if (second.kind !== "pending") return;
  g.state.currentHook = () => {g.service.close(); return true;};
  assert.deepEqual(other.submit(response(second.question.target)), {kind: "unavailable"});
  assert.deepEqual(other.readAnswer(second.question.target), {kind: "unavailable"});
});

test("answer ingress denies nested proxy/getter payloads without invoking traps or replacing pending data", () => {
  const f = fixture(), port = f.service.bind(f.owner); assert.ok(port);
  const shown = port.publish(form()); assert.equal(shown.kind, "pending"); if (shown.kind !== "pending") return;
  let reads = 0;
  const proxied = new Proxy(response(shown.question.target).values[0], {getPrototypeOf() {reads++; throw new Error("Synthetic private failure");}});
  const getter = Object.defineProperty(response(shown.question.target), "values", {enumerable: true, get() {reads++; return [];}});
  for (const value of [getter, {...response(shown.question.target), values: [proxied]},
    {...response(shown.question.target), values: [{fieldId: "license", value: "x".repeat(20000)}]}])
    assert.deepEqual(port.submit(value), {kind: "invalid"});
  assert.equal(reads, 0); assert.deepEqual(port.read(), shown);
});
