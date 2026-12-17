import assert from "node:assert/strict";
import type {spawn} from "node:child_process";
import {EventEmitter} from "node:events";
import path from "node:path";
import {describe, it, mock} from "node:test";
import {createPythonRuntimeHttpClient} from "../../../../modules/adapters/runtime/python";
import {composeManagedTrainingQualificationFetch, observeManagedTrainingController, readManagedTrainingRuntimeSelection, trackManagedTrainingController}
  from "../visual-composer/managed-training-portfolio-controller";

const root = path.resolve(".");
const id = "a".repeat(32);
const workerRoot = path.join(root, "out", "ai-system-builder-win32-x64", "resources", "worker");
const python = path.join(root, "fixture", "python.exe");
const args = ["-I", "-S", "-B", "-u", path.join(workerRoot, "native", "windows_original_worker_launch.py")];
const environment = {
  MANAGED_REFERENCE_TRAINING_PORTFOLIO: "1", NODE_ENV: "test", DEPLOYMENT_SHAPE: "campus-server",
  AI_SYSTEM_BUILDER_SECURITY_MODE: "oidc-bearer", MANAGED_REFERENCE_SERVE_BUILT_BROWSER: "1",
  AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION: "1",
  AI_SYSTEM_BUILDER_DEDICATED_ORGANIZATION_ID: "qualification." + id,
  HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", PIP_NO_INDEX: "1",
  PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: "48231", PYTHON_RUNTIME_BASE_URL: "http://127.0.0.1:48231",
  PYTHON_RUNTIME_COMMAND: python, PYTHON_RUNTIME_ARGS: "main.py", PYTHON_RUNTIME_WORKER_DIR: workerRoot,
  SERVER_RUNTIME_ROOT: path.join(root, "artifacts", "qualification", "visual-composer", "d", "managed-" + id, "runtime"),
};

describe("Managed Tiny training controller observation", () => {
  it("admits only the dedicated offline runtime selection", () => {
    assert.equal(readManagedTrainingRuntimeSelection(root, {}), undefined);
    const selection = readManagedTrainingRuntimeSelection(root, environment);
    assert.equal(selection?.python, python);
    assert.equal(selection?.workerRoot, workerRoot);
    for (const change of [{NODE_ENV: "production"}, {HF_HUB_OFFLINE: "0"}, {MANAGED_REFERENCE_PROVIDED_DATASETS: "1"},
      {MANAGED_REFERENCE_IMAGE_WORKFLOW: "1"}, {PYTHON_RUNTIME_ARGS: "controlled-worker.mjs"},
      {PYTHON_RUNTIME_HOST: "0.0.0.0"}, {SERVER_RUNTIME_ROOT: root}, {AI_SYSTEM_BUILDER_DEDICATED_ORGANIZATION_ID: "another-organization"}]) {
      assert.throws(() => readManagedTrainingRuntimeSelection(root, {...environment, ...change}));
    }
  });

  it("forwards the exact spawn and observes the one original controller", () => {
    const tracker = trackManagedTrainingController(), child = new EventEmitter();
    const original = mock.fn(() => child);
    const wrapped = observeManagedTrainingController(original as unknown as typeof spawn, {python, workerRoot}, tracker.receive);
    assert.equal(wrapped(python, ["main.py"], {cwd: workerRoot}), child);
    assert.equal(tracker.read(), "not-started");
    const options = {cwd: workerRoot, windowsHide: true};
    assert.equal(wrapped(python, args, options), child);
    assert.deepEqual(original.mock.calls.at(-1)?.arguments, [python, args, options]);
    assert.equal(tracker.read(), "opened");
    child.emit("close", 0, null);
    assert.equal(tracker.read(), "closed");
    wrapped(python, args, options);
    assert.equal(tracker.read(), "unconfirmed");
  });

  it("keeps failed and out-of-order outcomes unqualified", () => {
    for (const [code, signal] of [[1, null], [null, "SIGTERM"]] as const) {
      const tracker = trackManagedTrainingController(), child = new EventEmitter();
      const wrapped = observeManagedTrainingController((() => child) as unknown as typeof spawn, {python, workerRoot}, tracker.receive);
      wrapped(python, args, {cwd: workerRoot});
      assert.equal(tracker.read(), "opened");
      child.emit("close", code, signal);
      assert.equal(tracker.read(), "unconfirmed");
    }
    const tracker = trackManagedTrainingController();
    tracker.receive({type: "not-the-training-controller", stage: "closed"});
    assert.equal(tracker.read(), "not-started");
    tracker.receive({type: "managed-training-portfolio-controller", stage: "closed"});
    tracker.receive({type: "managed-training-portfolio-controller", stage: "opened"});
    assert.equal(tracker.read(), "unconfirmed");
  });

  it("keeps original runtime readiness and local identity reachable without supplier transport", async () => {
    const seen: {url: string; redirect?: RequestRedirect}[] = [];
    const base = environment.PYTHON_RUNTIME_BASE_URL;
    const jwks = "https://127.0.0.1:48232/jwks";
    const fetcher = composeManagedTrainingQualificationFetch(jwks, base, async (input, init) => {
      const url = String(input);
      seen.push({url, redirect: init?.redirect});
      if (url === base + "/health")
        return Response.json({healthy: true, status: {runtimeId: "python-sidecar", status: "ready"}});
      if (url === base + "/capabilities")
        return Response.json({runtimeId: "python-sidecar", capabilities: ["train-model"]});
      return Response.json({keys: []});
    });
    const token = "synthetic-runtime-token-0123456789abcdef";
    const client = createPythonRuntimeHttpClient({baseUrl: base, authorizationToken: token, fetchImplementation: fetcher});
    assert.equal((await client.getHealthStatus()).healthy, true);
    assert.equal((await client.getCapabilities()).runtimeId, "python-sidecar");
    await fetcher(jwks, {method: "GET", headers: {accept: "application/json"}});
    const request = {method: "POST", body: "{}", headers: {authorization: "Bearer " + token, "content-type": "application/json"}};
    await fetcher(base + "/training/original/prepare", request);
    for (const denied of ["https://example.invalid/provider", "http://127.0.0.1:48233/training/original/prepare",
      base + "/training/original/prepare?next=other", base + "/tasks/start", base + "/training/original/prepare#fragment"]) {
      await assert.rejects(fetcher(denied, request));
    }
    await assert.rejects(fetcher(base + "/training/original/prepare", {...request, headers: {"content-type": "application/json"}}));
    assert.deepEqual(seen, [base + "/health", base + "/capabilities", jwks, base + "/training/original/prepare"]
      .map(url => ({url, redirect: "error"})));
  });
});
