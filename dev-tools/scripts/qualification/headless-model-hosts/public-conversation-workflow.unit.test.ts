import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {exercisePublicConversationWorkflow, PUBLIC_CONVERSATION_TEST_TEXT,
  type PublicConversationWorkflowOptions} from "./public-conversation-workflow";

const target = {hostIncarnationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" as HeadlessHostIncarnationId,
  workspaceId: createWorkspaceId("workspace.public-text"), planId: "plan.public", planRevision: "revision.public",
  sessionId: "session.public", key: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"};
function fixture() {
  const calls: {name: string; input: Record<string, unknown>}[] = [];
  let time = 0, index = 0;
  const handle = {turnId: "turn.public", runId: "run.public"};
  const prepared = {ok: true, operation: "workflows.prepare", value: {
    profile: {profileId: "builtin.workflow.conversation@1.0.0", title: "Controlled conversation",
      source: {kind: "reviewed-execution-plan", sourceId: target.planId, sourceRevision: target.planRevision},
      availability: "available", blockers: []}, snapshotRevision: "snapshot.public", actions: [],
    approvedSessionIds: [target.sessionId]}};
  const status = (turnStatus: string, runStatus: string) => ({ok: true, operation: "conversation-tasks.read",
    value: {sessionId: target.sessionId, turnId: handle.turnId, turnStatus, run: {runId: handle.runId, status: runStatus}}});
  const statuses: unknown[] = [status("generating", "running"), status("succeeded", "succeeded")];
  const options: PublicConversationWorkflowOptions = {...target,
    clock: {now: () => time, async pause(ms) {time += ms;}},
    async call(name, input) {
      calls.push({name, input: {...input}});
      if (name === "aisb_prepare_workflow") return prepared;
      if (name === "aisb_send_approved_turn") return input.text === PUBLIC_CONVERSATION_TEST_TEXT
        ? {ok: true, value: handle} : {ok: false, code: "headless.idempotency-conflict"};
      assert.equal(name, "aisb_read_conversation_task");
      return statuses[Math.min(index++, statuses.length - 1)];
    }};
  return {options, calls, handle, prepared, statuses, status, setTime(value: number) {time = value;}};
}

test("one public turn retains exact identity across running status, conflict and both replays", async () => {
  const f = fixture(), observed: unknown[] = [];
  const result = await exercisePublicConversationWorkflow({...f.options, async onStatus(value) {
    assert.ok(Object.isFrozen(value) && Object.isFrozen(value.run)); observed.push(value);
  }});
  assert.deepEqual(result, {...f.handle, observations: 2, exactReplayChecks: 2, changedRequestDenied: true, modelQualityTested: false});
  assert.ok(Object.isFrozen(result)); assert.equal(observed.length, 2);
  assert.equal(f.calls.filter(row => row.name === "aisb_send_approved_turn").length, 4);
  assert.ok(f.calls.every(row => row.input.hostIncarnationId === target.hostIncarnationId && row.input.workspaceId === target.workspaceId));
  assert.doesNotMatch(JSON.stringify(result), /Give a short reply|snapshotRevision|responseText/);
});

test("an invalid captured target causes no tool call", async () => {
  const f = fixture();
  await assert.rejects(exercisePublicConversationWorkflow({...f.options, key: "invalid"}), /target is invalid/);
  assert.equal(f.calls.length, 0);
});

test("an unapproved session or changed preparation source cannot dispatch a turn", async () => {
  for (const kind of ["session", "source", "availability"] as const) {
    const f = fixture();
    if (kind === "session") f.prepared.value.approvedSessionIds = [];
    if (kind === "source") f.prepared.value.profile.source.sourceId = "another-plan";
    if (kind === "availability") f.prepared.value.profile.availability = "blocked";
    await assert.rejects(exercisePublicConversationWorkflow(f.options));
    assert.equal(f.calls.length, 1);
  }
});

test("accepted replies cannot smuggle output or change the saved turn during replay", async () => {
  for (const kind of ["malformed", "replay"] as const) {
    const f = fixture(), original = f.options.call; let sends = 0;
    const call = async (name: string, input: Record<string, unknown>) => {
      if (name === "aisb_send_approved_turn" && ++sends === (kind === "malformed" ? 1 : 2))
        return {ok: true, value: {turnId: "changed-turn", runId: f.handle.runId,
          ...(kind === "malformed" ? {responseText: "Private output must not be reported"} : {})}};
      return original(name, input);
    };
    await assert.rejects(exercisePublicConversationWorkflow({...f.options, call}), error => {
      assert.ok(error instanceof Error); assert.doesNotMatch(error.message, /Private output/); return true;
    });
    assert.equal(f.calls.filter(row => row.name === "aisb_read_conversation_task").length, 0);
  }
});

test("changed input must be denied before status polling", async () => {
  const f = fixture(), original = f.options.call;
  await assert.rejects(exercisePublicConversationWorkflow({...f.options, async call(name, input) {
    return name === "aisb_send_approved_turn" && input.text !== PUBLIC_CONVERSATION_TEST_TEXT
      ? {ok: true, value: f.handle} : original(name, input);
  }}), /changed request reused/);
  assert.equal(f.calls.filter(row => row.name === "aisb_read_conversation_task").length, 0);
});

test("wrong session, turn, run or unavailable status never qualifies a different result", async () => {
  for (const kind of ["session", "turn", "run", "unavailable"] as const) {
    const f = fixture(), raw = f.status("succeeded", "succeeded");
    if (kind === "session") raw.value.sessionId = "other-session";
    if (kind === "turn") raw.value.turnId = "other-turn";
    if (kind === "run") raw.value.run.runId = "other-run";
    f.statuses.splice(0, f.statuses.length, kind === "unavailable" ? {ok: false, code: "headless.forbidden"} : raw);
    await assert.rejects(exercisePublicConversationWorkflow(f.options));
  }
});

test("explicit failed or cancelled original turns or runs fail immediately", async () => {
  for (const [turn, run] of [["failed", "failed"], ["cancelled", "cancelled"], ["succeeded", "failed"], ["generating", "cancelled"]]) {
    const f = fixture(); f.statuses.splice(0, f.statuses.length, f.status(turn, run));
    await assert.rejects(exercisePublicConversationWorkflow(f.options));
    assert.equal(f.calls.filter(row => row.name === "aisb_read_conversation_task").length, 1);
  }
});

test("separate turn and run writes can settle in either observation order", async () => {
  for (const [turn, run] of [["succeeded", "running"], ["generating", "succeeded"]]) {
    const f = fixture();
    f.statuses.splice(0, f.statuses.length, f.status(turn, run), f.status("succeeded", "succeeded"));
    const result = await exercisePublicConversationWorkflow(f.options);
    assert.equal(result.observations, 2); assert.equal(result.runId, f.handle.runId);
  }
});

test("a persistent same-owner settlement disagreement times out without qualifying success", async () => {
  for (const [turn, run] of [["succeeded", "running"], ["generating", "succeeded"]]) {
    const f = fixture(); f.statuses.splice(0, f.statuses.length, f.status(turn, run));
    await assert.rejects(exercisePublicConversationWorkflow({...f.options,
      clock: {now: f.options.clock!.now, async pause() {f.setTime(120_000);}},
    }), /budget/);
    assert.equal(f.calls.filter(row => row.name === "aisb_read_conversation_task").length, 1);
    assert.equal(f.calls.filter(row => row.name === "aisb_send_approved_turn").length, 3);
  }
});

test("polling honors a fixed time budget instead of retrying the original turn", async () => {
  const f = fixture(); f.statuses.splice(0, f.statuses.length, f.status("generating", "running"));
  await assert.rejects(exercisePublicConversationWorkflow({...f.options,
    clock: {now: f.options.clock!.now, async pause() {f.setTime(120_000);}},
  }), /budget/);
  assert.equal(f.calls.filter(row => row.name === "aisb_read_conversation_task").length, 1);
  assert.equal(f.calls.filter(row => row.name === "aisb_send_approved_turn").length, 3);
});

test("selection is captured before preparation waits", async () => {
  const f = fixture(), input = {...f.options}, original = input.call;
  input.call = async (name, args) => {
    const result = await original(name, args);
    if (name === "aisb_prepare_workflow") {input.planId = "changed-plan"; input.sessionId = "changed-session";}
    return result;
  };
  await exercisePublicConversationWorkflow(input);
  const send = f.calls.find(row => row.name === "aisb_send_approved_turn")!;
  assert.equal(send.input.planId, target.planId); assert.equal(send.input.sessionId, target.sessionId);
});

test("a caller cannot rewrite the preparation or status decoder target through its arguments", async () => {
  for (const kind of ["source", "session", "turn"] as const) {
    const f = fixture(), original = f.options.call;
    await assert.rejects(exercisePublicConversationWorkflow({...f.options, async call(name, args) {
      if (name === "aisb_prepare_workflow" && kind === "source") {
        const source = args.source as Record<string, unknown>;
        assert.ok(Object.isFrozen(args) && Object.isFrozen(source));
        assert.equal(Reflect.set(source, "sourceId", "other-plan"), false);
        f.prepared.value.profile.source.sourceId = "other-plan";
      }
      if (name === "aisb_read_conversation_task" && kind !== "source") {
        assert.ok(Object.isFrozen(args));
        assert.equal(Reflect.set(args, kind === "session" ? "sessionId" : "turnId", "other"), false);
        const changed = f.status("succeeded", "succeeded");
        if (kind === "session") changed.value.sessionId = "other";
        else changed.value.turnId = "other";
        return changed;
      }
      return original(name, args);
    }}));
  }
});
