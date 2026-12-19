import ts from "typescript";

const metricPattern =
  /^(?:\W+)?\s*(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+(.+)$/;

const supportedTestSuites = new Set([
  "standard",
  "e2e",
  "ai",
  "standardande2e",
  "all",
]);
const endToEndTestFilePattern = /\.(?:e2e|integration)\.test\.[cm]?[jt]sx?$/i;
const endToEndTestMarkerPattern = /^\s*\/\/\s*@test-duration\s+long\s*$/m;
const aiTestMarkerPattern = /^\s*\/\/\s*@test-suite\s+ai\s*$/m;
const nonBrowserAssetSourcePattern = /\.(?:png|svg)$/i;
// These existing fixtures need CommonJS globals or read original source files.
// Discovery and suite ownership remain authoritative; unknown paths stay on the
// generated lane. Keep this exact allowlist private to the classifier.
const originalSourceTestPaths = new Set([
  "apps/desktop/src/renderer/tests/app-lazy-pages.ui.test.tsx",
  "apps/thin-client/src/features/system-builder/api/thinClientSystemPublishedFormClient.unit.test.ts",
  "modules/adapters/model/local/tests/windows-model-file-identity.native.integration.test.ts",
  "modules/adapters/runtime/python/tests/windows-training-result-store.unit.test.mjs",
  "modules/adapters/runtime/python/tests/windows-training-result-store.native.integration.test.mjs",
  "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-system-build-preparation.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-system-design-preparation.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-system-test-forwarder.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-workspace-actions.unit.test.ts",
  "dev-tools/scripts/qualification/tests/asset-authoring-journey-oracles.unit.test.ts",
  "dev-tools/scripts/qualification/tests/form-composer-host-definitions.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/managed-assets-restart-loader.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/manual-context-host-journey.unit.test.ts",
  "dev-tools/scripts/qualification/tests/model-training-oracles.unit.test.ts",
  "dev-tools/scripts/qualification/tests/provided-dataset-host-launch-plan.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/saved-row-review-host-journey.unit.test.ts",
  "dev-tools/scripts/qualification/tests/settings-host-launch-plan.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/source-context-host-journey.unit.test.ts",
  "dev-tools/scripts/qualification/tests/training-host-launch-plan.unit.test.mjs",
  "dev-tools/scripts/qualification/visual-composer/tests/composer-protocol-evidence.unit.test.ts",
  "modules/contracts/runtime/python-runtime-startup-diagnostics.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-download/public-model-download-inputs.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/managed-owned-training-feature.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/managed-postgres-feature.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/native-controller-ack-diagnostic.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-capability-map.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/headless-capability-discovery.unit.test.mts",
  "dev-tools/scripts/qualification/tests/headless-portfolio-policy.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/training-portfolio-admission.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/training-portfolio-evidence.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-context-default-port.unit.test.mjs",
  "dev-tools/scripts/qualification/tests/headless-model-window-profile.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-headless-model-window.unit.test.ts",
  "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
  "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
  "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
  "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-asset-composition-public-reads.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-asset-public-reads.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts",
  "modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts",
  "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.unit.test.ts",
  "dev-tools/scripts/qualification/headless-model-hosts/training-portfolio-provider.unit.test.ts",
  "dev-tools/scripts/qualification/tests/asset-portfolio-provider.unit.test.ts",
  "dev-tools/scripts/qualification/tests/desktop-question-workflow-profile.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-context-portfolio.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-image-host-profile.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-image-inputs.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-managed-image-profile.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-pretrained-system-fixture.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-system-portfolio.unit.test.ts",
  "dev-tools/scripts/qualification/tests/headless-system-workflow-journey.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-headless-system-workflow.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-headless-context.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-image-host-lifecycle.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-pretrained-system-fixture.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-pretrained-system-workflow.unit.test.ts",
  "dev-tools/scripts/qualification/tests/managed-system-continuity-journey.unit.test.ts",
]);

export const isSourceBoundNonBrowserTest = (sourcePath) =>
  typeof sourcePath === "string" && originalSourceTestPaths.has(sourcePath);

export const isVitestOwnedTestSource = (sourceText) => {
  if (typeof sourceText !== "string") return false;
  const source = ts.createSourceFile(
    "test.tsx",
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let found = false;
  const visit = (node) => {
    if (
      ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) ||
        (ts.isExportDeclaration(node) && !node.isTypeOnly)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "vitest"
    )
      found = true;
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === "vitest"
    )
      found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

export const isNonBrowserAssetSource = (sourcePath) =>
  typeof sourcePath === "string" &&
  nonBrowserAssetSourcePattern.test(sourcePath);

export const createNonBrowserAssetModule = (sourcePath) => {
  if (!isNonBrowserAssetSource(sourcePath)) {
    throw new Error("Unsupported non-browser test asset source.");
  }
  const fileName = sourcePath.split(/[\\/]/).at(-1);
  return `export default ${JSON.stringify(fileName)};\n`;
};

export const classifyTestFileSuite = (sourcePath, sourceText = "") => {
  if (aiTestMarkerPattern.test(sourceText)) {
    return "ai";
  }
  return endToEndTestFilePattern.test(sourcePath) ||
    endToEndTestMarkerPattern.test(sourceText)
    ? "e2e"
    : "standard";
};

export const shouldIncludeTestFileForSuite = ({
  sourcePath,
  sourceText,
  suite,
}) =>
  suite === "all" ||
  (suite === "standardande2e" &&
    classifyTestFileSuite(sourcePath, sourceText) !== "ai") ||
  classifyTestFileSuite(sourcePath, sourceText) === suite;

export const parseTestSuiteArgument = (args, fallback = "all") => {
  const explicitArgument = args.find((argument) =>
    argument.startsWith("--suite="),
  );
  const suite = explicitArgument
    ? explicitArgument.slice("--suite=".length)
    : fallback;
  if (supportedTestSuites.has(suite) === false) {
    throw new Error(
      "Unsupported test suite. Expected standard, e2e, ai, standardande2e, or all.",
    );
  }
  return suite;
};

export const createTestTimingTracker = ({ limit = 20 } = {}) => {
  const fileDurations = new Map();
  const testDurations = [];

  return {
    record({ file, name, nesting, durationMs, status }) {
      if (
        typeof file !== "string" ||
        !Number.isFinite(durationMs) ||
        durationMs < 0
      ) {
        return;
      }
      const normalizedNesting = Number.isFinite(nesting) ? nesting : 0;
      testDurations.push({
        file,
        name,
        durationMs,
        nesting: normalizedNesting,
        status,
      });
      if (normalizedNesting === 0) {
        fileDurations.set(file, (fileDurations.get(file) ?? 0) + durationMs);
      }
    },
    snapshot() {
      const slowestFiles = [...fileDurations.entries()]
        .map(([file, durationMs]) => ({ file, durationMs }))
        .sort((left, right) => right.durationMs - left.durationMs)
        .slice(0, limit);
      const slowestTests = [...testDurations]
        .sort((left, right) => right.durationMs - left.durationMs)
        .slice(0, limit);
      return { slowestFiles, slowestTests };
    },
  };
};

export const buildNonBrowserNodeTestRunOptions = ({ files, cwd, originalSource = false }) => ({
  cwd,
  files: [...files],
  isolation: "process",
  concurrency: 4,
  ...(originalSource ? {
    // A source checkout can share dependencies through a junction. Resolve
    // actual package locations so a renderer and its components share React.
    execArgv: ["--no-preserve-symlinks", "--no-preserve-symlinks-main", "--import", "tsx"],
  } : {}),
});

export const createNonBrowserSummary = () => ({
  counts: { cancelled: 0, passed: 0, failed: 0, skipped: 0, suites: 0, tests: 0, todo: 0, topLevel: 0 },
  durationMs: 0,
  success: false,
});

export const mergeNonBrowserSummary = (target, lane) => {
  for (const key of Object.keys(target.counts)) target.counts[key] += lane.counts[key];
  target.durationMs += lane.durationMs;
};

const formatSerializedError = (error) => {
  if (!error || typeof error !== "object") {
    return "Unknown error";
  }

  if (typeof error.stack === "string" && error.stack.trim().length > 0) {
    return error.stack.trim();
  }

  const name =
    typeof error.name === "string" && error.name.length > 0
      ? error.name
      : "Error";
  const message =
    typeof error.message === "string" && error.message.length > 0
      ? error.message
      : "No error message was provided.";
  return `${name}: ${message}`;
};

export const formatNonBrowserFailureSummary = ({
  failures = [],
  startupError = null,
} = {}) => {
  const lines = [];

  if (startupError) {
    lines.push("Non-browser test runner startup failed:");
    lines.push(formatSerializedError(startupError));
  }

  if (failures.length > 0) {
    lines.push(`Non-browser test failures (${failures.length}):`);
    for (const failure of failures) {
      const name =
        typeof failure?.name === "string" && failure.name.length > 0
          ? failure.name
          : "Unnamed test";
      const file =
        typeof failure?.file === "string" && failure.file.length > 0
          ? failure.file
          : "";
      const position = [failure?.line, failure?.column]
        .filter(Number.isFinite)
        .join(":");
      const location = file ? `${file}${position ? `:${position}` : ""}` : "";
      lines.push(`- ${name}${location ? ` (${location})` : ""}`);
      lines.push(formatSerializedError(failure?.details?.error));
    }
  }

  return lines.join("\n");
};

export const applyDiagnosticSummaryMetric = (summary, diagnosticMessage) => {
  const message =
    typeof diagnosticMessage === "string" ? diagnosticMessage.trim() : "";
  const match = metricPattern.exec(message);

  if (!match) {
    return false;
  }

  const [, metricName, rawValue] = match;
  const numericValue = Number(rawValue);

  switch (metricName) {
    case "tests":
      summary.counts.tests = numericValue;
      return true;
    case "suites":
      summary.counts.suites = numericValue;
      return true;
    case "pass":
      summary.counts.passed = numericValue;
      return true;
    case "fail":
      summary.counts.failed = numericValue;
      return true;
    case "cancelled":
      summary.counts.cancelled = numericValue;
      return true;
    case "skipped":
      summary.counts.skipped = numericValue;
      return true;
    case "todo":
      summary.counts.todo = numericValue;
      return true;
    case "duration_ms":
      summary.durationMs = numericValue;
      return true;
    default:
      return false;
  }
};

export const isSuccessfulNonBrowserRun = ({
  summary,
  failures,
  discoveredCount,
  delegatedEmpty = false,
}) =>
  failures.length === 0 &&
  summary.counts.failed === 0 &&
  summary.counts.cancelled === 0 &&
  (discoveredCount > 0 ? summary.counts.passed > 0 : delegatedEmpty === true);
