import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import ts from "typescript";
import {guardInstalledPythonRuntimeStartup} from "../guardInstalledPythonRuntimeStartup";
import {createPythonRuntimeAdapterFoundation, type PythonRuntimeSupervisor} from "../../../../adapters/runtime/python";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {composeDesktopRuntimeTaskFeature} from "../../../desktop/composition/composeDesktopRuntimeTaskFeature";

type InstalledStart = NonNullable<PythonRuntimeSupervisor["startWithoutInstalling"]>;

test("installed-only host guard preserves original receiver, admission identity and zero arguments", async () => {
  const calls: Parameters<InstalledStart>[] = []; let checks = 0;
  const original = {async start(...args: Parameters<InstalledStart>) {
    assert.equal(this, original); calls.push(args);
  }};
  const admission = {assertCurrent() {}, async assertAllowed() {}};
  const guarded = guardInstalledPythonRuntimeStartup(original.start.bind(original), () => {checks++;});
  await guarded(admission); await guarded();
  assert.equal(calls[0]![0], admission); assert.deepEqual(calls, [[admission], []]); assert.equal(checks, 4);
});

test("retired host refuses before original installed-only startup", async () => {
  const retired = new Error("synthetic retired host"); let starts = 0;
  const guarded = guardInstalledPythonRuntimeStartup(async () => {starts++;}, () => {throw retired;});
  await assert.rejects(guarded(), error => error === retired); assert.equal(starts, 0);
});

test("host retirement during startup refuses the original late resolution", {timeout: 2000}, async () => {
  let release!: () => void, entered!: () => void, current = true, starts = 0;
  const waiting = new Promise<void>(resolve => {entered = resolve;}), gate = new Promise<void>(resolve => {release = resolve;});
  const retired = new Error("synthetic retired host");
  const guarded = guardInstalledPythonRuntimeStartup(async () => {starts++; entered(); await gate;}, () => {if (!current) throw retired;});
  const operation = guarded(), refused = assert.rejects(operation, error => error === retired);
  try {await waiting; current = false; release(); await refused; assert.equal(starts, 1);} finally {release();}
});

test("original failure propagates without a new start or a successful post-check", async () => {
  const failed = new Error("synthetic original failure"); let checks = 0, starts = 0;
  const guarded = guardInstalledPythonRuntimeStartup(async () => {starts++; throw failed;}, () => {checks++;});
  await assert.rejects(guarded(), error => error === failed); assert.equal(starts, 1); assert.equal(checks, 1);
});

test("missing installed-only method remains unavailable", async () => {
  let checks = 0;
  const guarded = guardInstalledPythonRuntimeStartup(undefined, () => {checks++;});
  await assert.rejects(guarded(), /Installed-only Python runtime is unavailable/); assert.equal(checks, 1);
});

test("actual Desktop composition preserves withdrawn originating authority before runtime effects", async () => {
  let effects = 0, originatingChecks = 0;
  const foundation = createPythonRuntimeAdapterFoundation({
    client: {baseUrl: "http://127.0.0.1:43111", fetchImplementation: async () => {effects++; throw new Error("No health request is allowed.");}},
    supervisor: {command: "synthetic-not-launched", async verifyRuntimeEnvironment() {effects++; throw new Error("No verification is allowed.");},
      spawnImplementation: () => {effects++; throw new Error("No child is allowed.");}}});
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const options = {pythonRuntimeFoundation: foundation, taskReconciler: reconciler, imageRuntimeTaskRegistry: {}, runtimeReadiness: {}};
  try {
    await composeDesktopRuntimeTaskFeature(options);
    const originalGuard = foundation.supervisor.startWithoutInstalling;
    await composeDesktopRuntimeTaskFeature(options); assert.equal(foundation.supervisor.startWithoutInstalling, originalGuard);
    const withdrawn = new Error("synthetic originating authority withdrawn");
    await assert.rejects(foundation.supervisor.startWithoutInstalling!({assertCurrent() {originatingChecks++; throw withdrawn;},
      async assertAllowed() {originatingChecks++; throw withdrawn;}}), /Original Python startup admission is unavailable/);
    assert.equal(originatingChecks, 1);
    assert.equal(effects, 0);
  } finally {reconciler.stopAccepting(); await foundation.supervisor.stop(); reconciler.stopObservation();}
});

// This proves composition bindings only; public Managed execution is separate.
test("both production hosts preserve the captured installed startup and lifecycle owners", async () => {
  for (const filename of ["modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
    "modules/hosts/server/composition/composeServerHost.ts"]) {
    const source = ts.createSourceFile(filename, await readFile(filename, "utf8"), ts.ScriptTarget.Latest, true);
    const assignments: ts.BinaryExpression[] = [], declarations: ts.VariableDeclaration[] = [], hostBinds: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node)) declarations.push(node);
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "bindHostAdmission") hostBinds.push(node);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) &&
          node.left.name.text === "startWithoutInstalling" && ts.isCallExpression(node.right) && ts.isIdentifier(node.right.expression) &&
          node.right.expression.text === "guardInstalledPythonRuntimeStartup") assignments.push(node);
      ts.forEachChild(node, visit);
    }; visit(source);
    assert.equal(assignments.length, 1); assert.equal(hostBinds.length, 1);
    const assignment = assignments[0]!; assert.ok(ts.isPropertyAccessExpression(assignment.left) && ts.isCallExpression(assignment.right));
    const call = assignment.right; assert.equal(call.arguments.length, 2);
    const captured = call.arguments[0]!, guard = call.arguments[1]!;
    assert.ok(ts.isIdentifier(captured));
    const originals = declarations.filter(row => ts.isIdentifier(row.name) && row.name.text === captured.text);
    assert.equal(originals.length, 1);
    const bound = originals[0]!.initializer;
    assert.ok(bound && ts.isCallExpression(bound) && ts.isPropertyAccessExpression(bound.expression) && bound.expression.name.text === "bind");
    const method = bound.expression.expression;
    assert.ok(ts.isPropertyAccessExpression(method) && method.name.text === "startWithoutInstalling");
    assert.equal(bound.arguments.length, 1);
    assert.equal(bound.arguments[0]!.getText(source), method.expression.getText(source));
    assert.equal(assignment.left.expression.getText(source), method.expression.getText(source));
    const existing = hostBinds[0]!.arguments[0]!;
    assert.ok(ts.isArrowFunction(guard) && ts.isCallExpression(guard.body));
    assert.ok(ts.isArrowFunction(existing) && ts.isCallExpression(existing.body));
    assert.equal(guard.body.expression.getText(source), existing.body.expression.getText(source));
    assert.ok(ts.isPropertyAccessExpression(guard.body.expression) && guard.body.expression.name.text === "assertAccepting");
  }
});
