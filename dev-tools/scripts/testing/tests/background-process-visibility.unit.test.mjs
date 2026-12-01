import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import test from "node:test";
import ts from "typescript";

const files = [
  "dev-tools/scripts/testing/agent-support-guard.test.mjs",
  "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
  "dev-tools/scripts/testing/run-dataset-preparation-e2e.mjs",
  "dev-tools/scripts/testing/run-model-training-e2e.mjs",
  "dev-tools/scripts/testing/run-python-ai-tests.mjs",
  "dev-tools/scripts/testing/run-test-suite.mjs",
  "dev-tools/scripts/testing/tests/contributor-helpers.unit.test.ts",
  "dev-tools/scripts/testing/tests/non-browser-test-runner-core.unit.test.ts",
  "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
  "dev-tools/scripts/testing/tests/background-process-visibility.unit.test.mjs",
];

test("every original background test launcher explicitly hides its console", () => {
  let calls = 0;
  for (const name of files) {
    const source = ts.createSourceFile(name, readFileSync(name, "utf8"), ts.ScriptTarget.Latest, true);
    const imports = new Set();
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) || node.moduleSpecifier.text !== "node:child_process") continue;
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) for (const item of bindings.elements) imports.add(item.name.text);
    }
    function visit(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && imports.has(node.expression.text)) {
        const options = node.arguments.findLast(argument => ts.isObjectLiteralExpression(argument));
        assert.ok(options, `${name}: explicit launch options required`);
        const hidden = options.properties.find(property => property.name?.getText(source) === "windowsHide");
        assert.ok(hidden && ts.isPropertyAssignment(hidden) && hidden.initializer.kind === ts.SyntaxKind.TrueKeyword, name);
        calls++;
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.ok(calls >= 11, "The complete original launch inventory must remain covered.");
});

test("hidden Node execution preserves argument boundaries, output and failure status", () => {
  const result = spawnSync(process.execPath, ["-e",
    "console.log(JSON.stringify(process.argv.slice(1)));console.error('synthetic failure');process.exitCode=7;",
    "one two", "literal;$value"], {windowsHide: true, encoding: "utf8", timeout: 10_000, maxBuffer: 8192});
  assert.equal(result.error, undefined);
  assert.equal(result.status, 7);
  assert.deepEqual(JSON.parse(result.stdout), ["one two", "literal;$value"]);
  assert.equal(result.stderr.trim(), "synthetic failure");
});

test("the standard Node suite executes the Python visibility and nested-launch regressions", () => {
  const python = process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
  const result = spawnSync(python, ["-B", "-m", "unittest", "dev-tools/helpers/tests/test_background_process_visibility.py"],
    {windowsHide: true, encoding: "utf8", timeout: 30_000, maxBuffer: 64 * 1024});
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /Ran 6 tests/);
});
