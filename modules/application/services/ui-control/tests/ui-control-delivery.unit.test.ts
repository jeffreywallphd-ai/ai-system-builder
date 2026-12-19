import assert from "node:assert/strict";
import { test } from "node:test";
import { readUiControlLeaseTarget, readUiPresentationContext, readUiPresentationSubmission,
  UI_PRESENTATION_LIMITS, type UiPresentationSubmission } from "../../../../contracts/headless";
import { createUiControlDelivery } from "../ui-control-delivery.service";
import {normalizeAssetId} from "../../../../contracts/asset";

const id = (index: number) => `e38b2781-e605-4de3-83e1-${String(index).padStart(12, "0")}`;
const target = readUiControlLeaseTarget({
  hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3), workspaceId: "example",
  requestId: id(4), attemptId: id(5), leaseId: id(6), generation: 1,
})!;
const command = (index: number): UiPresentationSubmission => ({
  target, commandId: id(10 + index),
  intent: { action: "open-system", systemId: "example", revisionId: `revision.${index}` },
});

test("nested Asset and Context intents cannot mutate the queue through a delivery or peek", () => {
  const intents: UiPresentationSubmission["intent"][] = [
    {action: "show-asset", assetTarget: {kind: "catalog", definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("asset.report"), version: "1.0.0"}}},
    {action: "show-context-artifact", reference: {workspaceId: target.workspaceId,
      contextId: id(30), taskId: id(31), kind: "rag-database", artifactDigest: `sha256:${"a".repeat(64)}`}},
  ];
  for (const intent of intents) {
    const saved = structuredClone(intent), delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true});
    const submission = {...command(1), intent};
    assert.equal(delivery.submit(submission).status, "accepted");
    for (const mark of [false, true]) {
      const result = delivery.next(target, 1, mark); assert.equal(result.status, "delivered");
      if (result.status !== "delivered") assert.fail("Missing exact command.");
      if (result.command.intent.action === "show-asset" && "definitionRef" in result.command.intent.assetTarget)
        Object.assign(result.command.intent.assetTarget.definitionRef, {version: "9.0.0"});
      else if (result.command.intent.action === "show-context-artifact")
        Object.assign(result.command.intent.reference, {artifactDigest: `sha256:${"b".repeat(64)}`});
      const next = delivery.next(target, 1, false); assert.equal(next.status, "delivered");
      if (next.status === "delivered") assert.deepEqual(next.command.intent, saved);
      assert.equal(delivery.readSubmission({...submission, intent: saved})?.status, "duplicate");
    }
    assert.equal(delivery.acknowledge(target, 1, submission.commandId, "applied")?.status, "applied");
  }
});

test("places each exact ID once, serializes delivery and preserves original terminal outcomes", () => {
  const delivery = createUiControlDelivery({ target, now: () => 1, isCurrent: () => true });
  const first = command(1);
  const second = command(2);
  assert.deepEqual(delivery.submit(first), { status: "accepted", receipt: { sequence: 1, commandId: first.commandId, status: "accepted" } });
  assert.equal(delivery.submit(second).status, "accepted");
  assert.equal(delivery.submit({ ...second, commandId: first.commandId }).status, "conflict");
  assert.deepEqual(delivery.next(target, 2), { status: "gap", sequence: 1 });
  assert.equal(delivery.acknowledge(target, 1, first.commandId, "applied"), undefined);
  assert.equal(delivery.next(target, 1).status, "delivered");
  assert.equal(delivery.acknowledge(target, 1, second.commandId, "applied"), undefined);
  assert.equal(delivery.acknowledge(target, 1, first.commandId, "applied")?.status, "applied");
  assert.equal(delivery.acknowledge(target, 1, first.commandId, "discarded")?.status, "applied");
  assert.deepEqual(delivery.submit(first), { status: "duplicate", receipt: { commandId: first.commandId, sequence: 1, status: "applied" } });
  assert.equal(delivery.next(target, 1).status, "terminal");
  assert.equal(delivery.next(target, 2).status, "delivered");
  assert.equal(delivery.next({ ...target, generation: 2 }, 2).status, "denied");
});

test("bounds queue and receipts and expiry advances only completed positions", () => {
  let now = 0;
  let live = true;
  const delivery = createUiControlDelivery({ target, now: () => now, isCurrent: () => live });
  const { queued, commandMs, receipts } = UI_PRESENTATION_LIMITS;
  for (let sequence = 1; sequence <= queued; sequence++) assert.equal(delivery.submit(command(sequence)).status, "accepted");
  assert.equal(delivery.submit(command(queued + 1)).status, "busy");
  assert.equal(delivery.next(target, 1).status, "delivered");
  now = commandMs;
  assert.deepEqual(delivery.next(target, 1), { status: "terminal",
    receipt: { commandId: command(1).commandId, sequence: 1, status: "unconfirmed" } });
  assert.equal(delivery.acknowledge(target, 1, command(1).commandId, "applied")?.status, "applied");
  assert.equal(delivery.acknowledge(target, 1, command(1).commandId, "discarded")?.status, "applied");
  assert.equal(delivery.next(target, queued).status, "terminal");
  for (let sequence = queued + 1; sequence <= receipts; sequence++) {
    assert.equal(delivery.submit(command(sequence)).status, "accepted");
    assert.equal(delivery.next(target, sequence).status, "delivered");
    assert.equal(delivery.acknowledge(target, sequence, command(sequence).commandId, "applied")?.status, "applied");
  }
  assert.equal(delivery.submit(command(receipts + 1)).status, "busy");
  assert.equal(delivery.submit(command(1)).status, "duplicate");
  live = false;
  assert.equal(delivery.next(target, receipts).status, "denied");
  live = true;
  assert.equal(delivery.next(target, receipts).status, "denied");
});

test("context stores only an exact detached projection and retires it with the lease", () => {
  let live = true;
  const delivery = createUiControlDelivery({ target, now: () => 1, isCurrent: () => live });
  const selection = { action: "show-run", runId: "run.1" };
  const context = { view: "run", ready: true, dirtyNavigationBlocked: false, selection };
  assert.equal(delivery.publishContext({ ...target, generation: 2 }, context), false);
  assert.equal(delivery.publishContext(target, { ...context, form: ["fixture"] }), false);
  assert.equal(delivery.publishContext(target, { ...context, view: "system" }), false);
  assert.equal(delivery.publishContext(target, { ...context, ready: false }), false);
  assert.equal(delivery.publishContext(target, context), true);
  selection.runId = "other";
  assert.deepEqual(delivery.readContext(target), { ...context, selection: { action: "show-run", runId: "run.1" } });
  live = false;
  assert.equal(delivery.readContext(target), undefined);
  live = true;
  assert.equal(delivery.publishContext(target, context), false);
  assert.equal(delivery.readContext(target), undefined);
});

test("the shared delivery byte ceiling denies an oversized command before changing its queue", t => {
  assert.equal(UI_PRESENTATION_LIMITS.commandBytes, 8 * 1024);
  const candidate = command(1);
  const canonical = readUiPresentationSubmission(candidate);
  assert.ok(canonical);
  const serialized = JSON.stringify(canonical);
  const originalEncode = TextEncoder.prototype.encode;
  let measuredBytes = UI_PRESENTATION_LIMITS.commandBytes + 1;
  // The public schema already bounds each field. Exercise the shared byte
  // check separately by varying the measured length of one canonical value.
  const encode = t.mock.method(TextEncoder.prototype, "encode", function(this: TextEncoder, input?: string) {
    return input === serialized ? new Uint8Array(measuredBytes) : originalEncode.call(this, input);
  });
  const audit: unknown[] = [];
  const delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true,
    audit: (...event) => audit.push(event)});
  assert.deepEqual(delivery.submit(candidate), {status: "denied"});
  assert.equal(delivery.readSubmission(candidate), undefined);
  assert.deepEqual(delivery.next(target, 1), {status: "empty"});
  assert.deepEqual(audit, []);
  measuredBytes = UI_PRESENTATION_LIMITS.commandBytes;
  assert.deepEqual(delivery.submit(candidate), {status: "accepted",
    receipt: {sequence: 1, commandId: candidate.commandId, status: "accepted"}});
  assert.equal(delivery.next(target, 1).status, "delivered");
  assert.equal(delivery.acknowledge(target, 1, candidate.commandId, "applied")?.status, "applied");
  assert.deepEqual(audit, [["delivered", candidate.commandId, 1], ["applied", candidate.commandId, 1]]);
  assert.equal(encode.mock.calls.filter(row => row.arguments[0] === serialized).length, 2);
});

test("the shared context byte ceiling denies a replacement without changing saved context", t => {
  assert.equal(UI_PRESENTATION_LIMITS.contextBytes, 4 * 1024);
  const initial = {view: "run", ready: true, dirtyNavigationBlocked: false,
    selection: {action: "show-run", runId: "run.1"}};
  const replacement = {...initial, selection: {action: "show-run", runId: "run.2"}};
  const canonical = readUiPresentationContext(replacement);
  assert.ok(canonical);
  const serialized = JSON.stringify(canonical);
  const originalEncode = TextEncoder.prototype.encode;
  let measuredBytes = UI_PRESENTATION_LIMITS.contextBytes + 1;
  const encode = t.mock.method(TextEncoder.prototype, "encode", function(this: TextEncoder, input?: string) {
    return input === serialized ? new Uint8Array(measuredBytes) : originalEncode.call(this, input);
  });
  const delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true});
  assert.equal(delivery.publishContext(target, initial), true);
  assert.equal(delivery.publishContext(target, replacement), false);
  assert.deepEqual(delivery.readContext(target), initial);
  measuredBytes = UI_PRESENTATION_LIMITS.contextBytes;
  assert.equal(delivery.publishContext(target, replacement), true);
  assert.deepEqual(delivery.readContext(target), replacement);
  assert.equal(encode.mock.calls.filter(row => row.arguments[0] === serialized).length, 2);
});

test("private read proof requires actual delivery at the exact first unfinished position", () => {
  const delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true});
  const first = command(1), second = command(2);
  delivery.submit(first); delivery.submit(second);
  assert.equal(delivery.captureDelivered(target, 1, first.commandId), undefined);
  assert.equal(delivery.next(target, 1, false).status, "delivered");
  assert.equal(delivery.captureDelivered(target, 1, first.commandId), undefined, "a metadata peek grants no private read");
  delivery.next(target, 1);
  for (const sequence of [0, -1, 1.5, NaN, Infinity, 2, UI_PRESENTATION_LIMITS.receipts + 1])
    assert.equal(delivery.captureDelivered(target, sequence, sequence === 2 ? second.commandId : first.commandId), undefined);
  for (const commandId of ["", "foreign", second.commandId]) assert.equal(delivery.captureDelivered(target, 1, commandId), undefined);
  const proof = delivery.captureDelivered(target, 1, first.commandId);
  assert.ok(proof); assert.equal(proof.isCurrent(), true);
  assert.deepEqual(proof.command, {...first, sequence: 1, remainingMs: UI_PRESENTATION_LIMITS.commandMs});
  const duplicate = delivery.readSubmission(first); assert.equal(duplicate?.status, "duplicate");
  assert.ok(duplicate?.status === "duplicate"); assert.equal(duplicate.receipt.status, "delivered");
  delivery.acknowledge(target, 1, first.commandId, "applied");
  assert.equal(proof.isCurrent(), false);
  assert.equal(delivery.captureDelivered(target, 1, first.commandId), undefined);
  assert.equal(delivery.captureDelivered(target, 2, second.commandId), undefined);
  delivery.next(target, 2);
  assert.ok(delivery.captureDelivered(target, 2, second.commandId)?.isCurrent());
});

test("private read proof freezes nested command identity without changing the queued intent", () => {
  const intent: UiPresentationSubmission["intent"] = {action: "show-asset", assetTarget: {kind: "catalog",
    definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("asset.report"), version: "1.0.0"}}};
  const delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true});
  const saved = {...command(1), intent}; delivery.submit(saved); delivery.next(target, 1);
  const proof = delivery.captureDelivered(target, 1, saved.commandId); assert.ok(proof);
  assert.ok(Object.isFrozen(proof) && Object.isFrozen(proof.command) && Object.isFrozen(proof.command.target));
  assert.ok(proof.command.intent.action === "show-asset" && "definitionRef" in proof.command.intent.assetTarget);
  assert.ok(Object.isFrozen(proof.command.intent) && Object.isFrozen(proof.command.intent.assetTarget) &&
    Object.isFrozen(proof.command.intent.assetTarget.definitionRef));
  const definitionRef = proof.command.intent.assetTarget.definitionRef;
  assert.throws(() => Object.assign(definitionRef, {version: "9.0.0"}), TypeError);
  assert.equal(delivery.readSubmission(saved)?.status, "duplicate");
  assert.equal(proof.isCurrent(), true);
});

test("every foreign lease identity and a changed capture target deny private read proof", () => {
  const delivery = createUiControlDelivery({target, now: () => 1, isCurrent: () => true});
  const saved = command(1); delivery.submit(saved); delivery.next(target, 1);
  for (const field of Object.keys(target) as (keyof typeof target)[]) {
    const other = {...target, [field]: field === "generation" ? 2 : field === "workspaceId" ? "foreign" : id(50)};
    assert.equal(delivery.captureDelivered(other, 1, saved.commandId), undefined, field);
  }
  const mutable = {...target}, proof = delivery.captureDelivered(mutable, 1, saved.commandId); assert.ok(proof);
  mutable.generation = 2; assert.equal(proof.isCurrent(), false);
  assert.ok(delivery.captureDelivered(target, 1, saved.commandId)?.isCurrent(), "a foreign read cannot retire the genuine lease");
});

test("expiry, terminal outcomes, rejection, queue close and lease retirement invalidate an existing private read proof", () => {
  const retirements = ["expiry", "applied", "rejected", "discarded", "undeliverable", "close", "lease"] as const;
  for (const kind of retirements) {
    let now = 0, live = true;
    const delivery = createUiControlDelivery({target, now: () => now, isCurrent: () => live}), saved = command(1);
    delivery.submit(saved); delivery.next(target, 1);
    const proof = delivery.captureDelivered(target, 1, saved.commandId); assert.ok(proof); assert.equal(proof.isCurrent(), true);
    if (kind === "expiry") now = UI_PRESENTATION_LIMITS.commandMs;
    else if (kind === "close") delivery.close();
    else if (kind === "lease") live = false;
    else if (kind === "undeliverable") delivery.rejectUndeliverable(target, 1, saved.commandId);
    else delivery.acknowledge(target, 1, saved.commandId, kind);
    assert.equal(proof.isCurrent(), false, kind);
    assert.equal(delivery.captureDelivered(target, 1, saved.commandId), undefined, kind);
    if (kind === "lease") {live = true; assert.equal(proof.isCurrent(), false, "retired leases cannot revive");}
  }
});

test("unreadable private read fences and clocks deny rather than throwing", () => {
  let broken = false;
  const delivery = createUiControlDelivery({target, now: () => {if (broken) throw new Error("private"); return 1;},
    isCurrent: () => {if (broken) throw new Error("private"); return true;}});
  const saved = command(1); delivery.submit(saved); delivery.next(target, 1);
  const proof = delivery.captureDelivered(target, 1, saved.commandId); assert.ok(proof);
  broken = true;
  assert.equal(proof.isCurrent(), false);
  assert.equal(delivery.captureDelivered(target, 1, saved.commandId), undefined);
});
