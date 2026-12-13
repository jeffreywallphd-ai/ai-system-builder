import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {MANAGED_QUESTION_FACTS, MANAGED_QUESTION_WORKFLOW_ARGUMENTS, managedQuestionReport,
  readManagedQuestionClientSettings, connectManagedQuestionClient} from "../visual-composer/managed-question-workflow-profile";
import {questionWorkflowFailure} from "../visual-composer/headless-question-workflow-codec";

const runRoot = path.resolve("artifacts/qualification/visual-composer/d/managed-" + "a".repeat(32));
const settings = () => ({origin: "https://127.0.0.1:23456", credential: "synthetic-fixture-bearer",
  organizationId: createOrganizationId("question-fixture"), workspaceId: createWorkspaceId("question-fixture"),
  runRoot, caFile: path.join(runRoot, "tls/local-dev-ca.pem"), mode: "author" as const});
test("Managed profile is one fixed current-source journey without filters or retries", () => {
  assert.deepEqual(MANAGED_QUESTION_WORKFLOW_ARGUMENTS, ["--import", "tsx", "dev-tools/scripts/qualification/visual-composer/managed-question-workflow.ts"]);
  assert(Object.isFrozen(MANAGED_QUESTION_WORKFLOW_ARGUMENTS));
});
test("only the original loopback fixture and its exact local CA can configure the private test client", () => {
  assert.deepEqual(readManagedQuestionClientSettings(settings()), settings());
  for (const change of [{origin: "http://127.0.0.1:23456"}, {origin: "https://example.com:23456"},
    {origin: "https://127.0.0.1:23456/"}, {origin: "https://user:private@127.0.0.1:23456"},
    {origin: "https://127.0.0.1:23456/other"}, {origin: "invalid"}, {credential: "private\nheader"},
    {credential: "private\0header"}, {credential: "x".repeat(8193)}, {caFile: path.join(runRoot, "other.pem")},
    {runRoot: path.resolve("artifacts/qualification/visual-composer/d/unknown")}, {workspaceId: ""},
    {organizationId: ""}, {mode: "arbitrary"}, {extra: "private"}])
    assert.throws(() => readManagedQuestionClientSettings({...settings(), ...change}));
  assert.equal(readManagedQuestionClientSettings({...settings(), mode: "plan-review"}).mode, "plan-review");
});
test("active settings execute no hooks and cannot start filesystem or process work", async () => {
  let hooks = 0;
  const active = Object.defineProperty(settings(), "credential", {get() {hooks++; return "private";}});
  const proxy = new Proxy(settings(), {getOwnPropertyDescriptor() {hooks++; throw Error("private");}});
  for (const value of [active, proxy, Object.create(settings()), {...settings(), mode: "unsupported"}]) {
    assert.throws(() => readManagedQuestionClientSettings(value));
    await assert.rejects(connectManagedQuestionClient(value as never));
  }
  assert.equal(hooks, 0);
});
test("Managed success requires every original host and cleanup fact on a bounded source", () => {
  const facts = Object.fromEntries(MANAGED_QUESTION_FACTS.map(key => [key, true]));
  const report = managedQuestionReport("source." + "a".repeat(64), "finished", true, facts);
  assert.equal(report.passed, true); assert(Buffer.byteLength(JSON.stringify(report)) <= 4096);
  for (const key of MANAGED_QUESTION_FACTS) assert.throws(() => managedQuestionReport(report.source!, "finished", true, {...facts, [key]: false}));
  assert.throws(() => managedQuestionReport(undefined, "finished", true, facts));
  assert.throws(() => managedQuestionReport(report.source!, "private\npath", false, {}));
  assert.throws(() => managedQuestionReport(report.source!, "finished", true, {...facts, rawAnswer: "private"} as never));
});
test("failed startup stays unqualified and diagnostics contain no raw error or private file path", () => {
  const error = Object.defineProperty(new Error("private message"), "stack", {value: "Error: private\n at managed-question-workflow.ts:24:6"});
  const failure = questionWorkflowFailure(error); assert.deepEqual(failure, {kind: "execution-error", line: 24});
  const report = managedQuestionReport(undefined, "startup", false, {}, failure);
  assert.equal(report.source, null); assert.equal(report.passed, false);
  assert(!JSON.stringify(report).includes("private"));
  assert.throws(() => managedQuestionReport("source." + "a".repeat(64), "failure", false, {}, {...failure, code: "private", toolCode: null}));
});
