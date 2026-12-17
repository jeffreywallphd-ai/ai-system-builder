import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import test from "node:test";
import ts from "typescript";
import { createComfyUiRuntimeSupervisor } from "../../adapters/runtime/comfyui/createComfyUiRuntimeSupervisor";
import { requireManagedComfyUiInstall, resolveComfyUiAutoInstall } from "./resolveComfyUiAutoInstall";
import { DEFAULT_COMFYUI_REPOSITORY_URL } from "../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";

test("ComfyUI host startup preserves the default and explicit enabled policy", () => {
  assert.equal(resolveComfyUiAutoInstall({}), true);
  assert.equal(resolveComfyUiAutoInstall({ COMFYUI_AUTO_INSTALL: "1" }), true);
  assert.equal(resolveComfyUiAutoInstall({ COMFYUI_AUTO_INSTALL: "0" }), false);
});

test("malformed host policy denies without echoing the supplied value", () => {
  for (const value of ["", " ", " 0", "0 ", "true", "false", "2", "0\n", "private-synthetic-value"]) {
    assert.throws(() => resolveComfyUiAutoInstall({ COMFYUI_AUTO_INSTALL: value }), {
      message: "COMFYUI_AUTO_INSTALL must be 0 or 1 when configured.",
    });
  }
});

test("a composed policy is a scalar snapshot, independent of later environment changes", () => {
  const environment = { COMFYUI_AUTO_INSTALL: "0" };
  const policy = resolveComfyUiAutoInstall(environment);
  environment.COMFYUI_AUTO_INSTALL = "1";
  assert.equal(policy, false);
  assert.equal(resolveComfyUiAutoInstall(environment), true);
});

for (const [file, functionName, argument, allowedPreamble] of [
  ["modules/hosts/desktop/composition/composeDesktopComfyUiImageRuntimeFeature.ts",
    "composeDesktopComfyUiImageRuntimeFeature", "process.env",
    [["unavailable", '() => new Error("Desktop image startup is unavailable.")'],
      ["suppliedSupervisor", 'originalModelMethod(factories, "createSupervisor", unavailable)'],
      ["suppliedInstaller", 'originalModelMethod(factories, "createInstaller", unavailable)'],
      ["suppliedGpu", 'originalModelMethod(factories, "detectGpu", unavailable)'],
      ["hostAccepting", 'originalModelMethod(options, "assertAccepting", unavailable)'],
      ["createSupervisor", "suppliedSupervisor ?? createComfyUiRuntimeSupervisor"],
      ["detectGpu", "suppliedGpu ?? (() => detectNvidiaGpu())"]]],
  ["modules/hosts/server/composition/composeServerHost.ts",
    "composeServerHost", "options.env ?? process.env",
    [["controlledImageEngineInstallation", "captureControlledServerImageEngineInstallation(options)"]]],
] as const) {
  test(`${functionName} snapshots policy before startup wiring and checks managed installation before a no-install start`, () => {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find((node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === functionName);
    assert.ok(declaration?.body);
    const preceding: string[][] = [];
    let policy: ts.VariableDeclaration | undefined;
    for (const statement of declaration.body.statements) {
      assert.ok(ts.isVariableStatement(statement), "Capture the policy before effectful startup wiring.");
      for (const variable of statement.declarationList.declarations) {
        if (variable.name.getText(source) === "comfyUiAutoInstall") {
          policy = variable;
          break;
        }
        assert.ok(variable.initializer);
        preceding.push([variable.name.getText(source), variable.initializer.getText(source)]);
      }
      if (policy) break;
    }
    assert.deepEqual(preceding, allowedPreamble);
    assert.ok(policy?.initializer && ts.isCallExpression(policy.initializer));
    assert.equal(policy.initializer.expression.getText(source), "resolveComfyUiAutoInstall");
    assert.deepEqual(policy.initializer.arguments.map(item => item.getText(source)), [argument]);
    const imports = source.statements.filter(ts.isImportDeclaration);
    assert.ok(imports.some(node => node.moduleSpecifier.getText(source) === '"../../shared/resolveComfyUiAutoInstall"' &&
      node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.some(element => element.name.text === "resolveComfyUiAutoInstall" && !element.propertyName)));

    const managed = functionName === "composeServerHost";
    const supervisorName = managed ? "createComfyUiRuntimeSupervisor" : "createSupervisor";
    const checks: ts.CallExpression[] = [], launches: ts.CallExpression[] = [];
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node)) {
        if (node.expression.getText(source) === "requireManagedComfyUiInstall") checks.push(node);
        if (node.expression.getText(source) === supervisorName) launches.push(node);
      }
      ts.forEachChild(node, visit);
    }
    visit(declaration.body);
    assert.equal(checks.length, 1);
    assert.equal(launches.length, 1);
    const [check] = checks;
    const [launch] = launches;
    const awaitCheck = check.parent;
    assert.ok(ts.isAwaitExpression(awaitCheck) && ts.isExpressionStatement(awaitCheck.parent));
    const checkBlock = awaitCheck.parent.parent;
    assert.ok(ts.isBlock(checkBlock) && ts.isIfStatement(checkBlock.parent));
    const guard = checkBlock.parent;
    assert.equal(guard.expression.getText(source), managed ? "!comfyUiAutoInstall" : "!installedOnly && !comfyUiAutoInstall");
    assert.ok(ts.isBlock(guard.parent));
    if (managed) {
      const callback = guard.parent.parent;
      assert.ok(ts.isMethodDeclaration(callback));
      assert.equal(callback.name.getText(source), "checkOrdinaryStart");
      assert.ok(ts.isObjectLiteralExpression(callback.parent) && ts.isCallExpression(callback.parent.parent));
      assert.equal(callback.parent.parent.expression.getText(source), "composeManagedImageRuntimeStartup");
    } else {
      assert.ok(ts.isArrowFunction(guard.parent.parent));
      const firstFresh = guard.parent.statements.find((statement): statement is ts.IfStatement => ts.isIfStatement(statement) &&
        statement.expression.getText(source) === "!comfyUiSupervisor");
      assert.ok(firstFresh && ts.isBlock(firstFresh.thenStatement));
      assert.ok(guard.getStart(source) < firstFresh.getStart(source) && firstFresh.getStart(source) < launch.getStart(source) && launch.end < firstFresh.end);
      const admitInstaller = checkBlock.statements[0];
      assert.ok(ts.isExpressionStatement(admitInstaller) && ts.isBinaryExpression(admitInstaller.expression));
      assert.equal(admitInstaller.expression.left.getText(source), "configuredInstaller");
      assert.equal(admitInstaller.expression.operatorToken.kind, ts.SyntaxKind.EqualsToken);
      assert.equal(admitInstaller.expression.right.getText(source),
        "(await observed<RuntimeInstallerPort>(() => createConfiguredComfyUiInstaller(resolvedRuntimeDeviceMode))).value");
      const createInstaller = firstFresh.thenStatement.statements[0];
      assert.ok(ts.isVariableStatement(createInstaller));
      const installer = createInstaller.declarationList.declarations[0];
      assert.equal(installer.name.getText(source), "installer");
      assert.ok(installer.initializer && ts.isBinaryExpression(installer.initializer));
      assert.equal(installer.initializer.operatorToken.kind, ts.SyntaxKind.QuestionQuestionToken);
      assert.equal(installer.initializer.left.getText(source), "configuredInstaller");
      assert.equal(installer.initializer.right.getText(source), admitInstaller.expression.right.getText(source));
    }
    assert.deepEqual(check.arguments.map(item => item.getText(source)),
      managed ? ["gitRuntimeInstaller", "comfyUiInstallRoot", "env.COMFYUI_INSTALL_REF"] : ["configuredInstaller", "installRoot", "installSourceRef"]);
    assert.equal(launch.arguments.length, 1);
    const options = launch.arguments[0];
    assert.ok(ts.isObjectLiteralExpression(options));
    assert.ok(options.properties.every(property => !ts.isSpreadAssignment(property)));
    const installers = options.properties.filter(property => property.name?.getText(source) === "installer");
    assert.equal(installers.length, 1);
    assert.ok(ts.isShorthandPropertyAssignment(installers[0]) ||
      (ts.isPropertyAssignment(installers[0]) && installers[0].initializer.getText(source) === "installer"));
    const policies = options.properties.filter(property => property.name?.getText(source) === "autoInstall");
    assert.equal(policies.length, 1);
    assert.ok(ts.isPropertyAssignment(policies[0]));
    assert.equal(policies[0].initializer.getText(source), "comfyUiAutoInstall");
  });
}

test("disabled host policy starts only the owned child and never invokes installation or repair", async () => {
  let installs = 0, repairs = 0, spawns = 0;
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true,
  });
  const supervisor = createComfyUiRuntimeSupervisor({
    workingDirectory: "/synthetic-owned-comfyui", installRoot: "/synthetic-owned-comfyui",
    autoInstall: resolveComfyUiAutoInstall({ COMFYUI_AUTO_INSTALL: "0" }),
    installer: {
      ensureInstalled: async () => { installs++; throw new Error("unexpected install"); },
      repairInstall: async () => { repairs++; throw new Error("unexpected repair"); },
      getInstallStatus: async () => { throw new Error("unexpected install status"); },
    },
    spawnImplementation: (() => {
      spawns++;
      queueMicrotask(() => { child.stderr.write("ModuleNotFoundError: synthetic_dependency"); child.emit("exit", 1, null); });
      return child;
    }) as never,
    fetchImplementation: (async () => { throw new Error("synthetic unavailable"); }) as never,
    healthCheckIntervalMs: 1, startupTimeoutMs: 50,
  });
  await assert.rejects(supervisor.start());
  assert.equal(installs, 0);
  assert.equal(repairs, 0);
  assert.equal(spawns, 1);
  assert.equal(supervisor.isRunning(), false);
});

function installedStatus() {
  return { targetId: "comfyui", status: "installed" as const, installRoot: "/synthetic-owned-comfyui",
    source: { type: "git" as const, repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL, ref: "fixed-test-ref" }, requestedRef: "fixed-test-ref" };
}

test("no-install admission reads only the exact managed target, root and official source", async () => {
  const requests: unknown[] = [];
  let installs = 0, repairs = 0;
  const installer = {
    getInstallStatus: async (request: unknown) => { requests.push(request); return installedStatus(); },
    ensureInstalled: async () => { installs++; throw new Error("unexpected install"); },
    repairInstall: async () => { repairs++; throw new Error("unexpected repair"); },
  };
  await requireManagedComfyUiInstall(installer, "/synthetic-owned-comfyui", " fixed-test-ref ");
  assert.deepEqual(requests, [{ targetId: "comfyui", installRoot: "/synthetic-owned-comfyui",
    source: { type: "git", repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL, ref: "fixed-test-ref" } }]);
  assert.equal(installs, 0);
  assert.equal(repairs, 0);
});

test("missing, unconfirmed or mismatched managed metadata denies without starting or repairing", async () => {
  const base = installedStatus();
  const variants: unknown[] = [
    ...["not-installed", "unknown", "failed", "installing", "repairing"].map(status => ({ ...base, status })),
    { ...base, targetId: "python" }, { ...base, installRoot: "/different-private-root" },
    { ...base, installRoot: undefined }, { ...base, source: undefined },
    { ...base, source: { type: "local", repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL } },
    { ...base, source: { type: "git", repositoryUrl: "https://synthetic.invalid/private" } },
    { ...base, requestedRef: "other-ref" }, { ...base, error: { code: "private", message: "private payload" } },
    undefined, null,
  ];
  let starts = 0;
  for (const status of variants) {
    const installer = { getInstallStatus: async () => status };
    await assert.rejects(async () => {
      await requireManagedComfyUiInstall(installer as never, "/synthetic-owned-comfyui", "fixed-test-ref");
      starts++;
    }, { message: "ComfyUI automatic setup is disabled. A matching managed installation is required before startup." });
  }
  assert.equal(starts, 0);
});

test("status read failures stay fixed and do not disclose provider errors", async () => {
  for (const failure of [new Error("private path and diagnostic"), { get message() { throw new Error("must not read"); } }]) {
    await assert.rejects(requireManagedComfyUiInstall({ getInstallStatus: async () => { throw failure; } }, "/synthetic-owned-comfyui"), {
      message: "ComfyUI automatic setup is disabled. A matching managed installation is required before startup.",
    });
  }
});
