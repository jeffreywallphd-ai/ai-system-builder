import assert from "node:assert/strict";
import type {ChildProcess, spawn} from "node:child_process";
import path from "node:path";
import {composeManagedAssistantQualificationFetch} from "./managed-assistant-workflow-profile";

const eventType = "managed-training-portfolio-controller";
type Stage = "opened" | "closed" | "unconfirmed";

/** Allow only the original local identity and training transports. Do not
 * forward an unknown operation, a credential-bearing URL, or any redirect. */
export function composeManagedTrainingQualificationFetch(jwks: unknown, runtimeBase: string, original: typeof fetch): typeof fetch {
  const runtime = new URL(runtimeBase);
  assert.ok(runtime.protocol === "http:" && runtime.hostname === "127.0.0.1" && runtime.port && runtime.origin === runtimeBase);
  return composeManagedAssistantQualificationFetch(jwks, original, async (input, init) => {
    const refuse = () => new Error("The offline training fixture refused a network request.");
    if (typeof input !== "string" || input.length > 256 || !init) throw refuse();
    const target = new URL(input);
    if (target.origin !== runtime.origin || target.href !== input || target.username || target.password || target.search || target.hash)
      throw refuse();
    const headers = new Headers(init.headers);
    if (!/^Bearer [A-Za-z0-9._~-]{32,512}$/.test(headers.get("authorization") ?? "") ||
        [...headers.keys()].some(key => key !== "authorization" && key !== "content-type")) throw refuse();
    const probe = init.method === "GET" && (target.pathname === "/health" || target.pathname === "/capabilities") &&
      init.body == null && headers.get("content-type") === null;
    const operation = init.method === "POST" &&
      /^\/training\/original\/(?:prepare|[a-f0-9-]{36}\/(?:seal|start|read|cancel|settle|exit-ready|output-read|output-ack))$/.test(target.pathname) &&
      typeof init.body === "string" && Buffer.byteLength(init.body, "utf8") <= 128 * 1024 &&
      headers.get("content-type") === "application/json";
    if (!probe && !operation) throw refuse();
    return original(input, {...init, headers, redirect: "error"});
  });
}

export function readManagedTrainingRuntimeSelection(root: string, env: NodeJS.ProcessEnv) {
  if (env.MANAGED_REFERENCE_TRAINING_PORTFOLIO === undefined) return undefined;
  assert.equal(env.MANAGED_REFERENCE_TRAINING_PORTFOLIO, "1");
  assert.equal(env.NODE_ENV, "test");
  assert.equal(env.DEPLOYMENT_SHAPE, "campus-server");
  assert.equal(env.AI_SYSTEM_BUILDER_SECURITY_MODE, "oidc-bearer");
  assert.equal(env.MANAGED_REFERENCE_SERVE_BUILT_BROWSER, "1");
  assert.equal(env.AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION, "1");
  assert.ok(["MANAGED_REFERENCE_IMAGE_WORKFLOW", "MANAGED_REFERENCE_ASSISTANT_WORKFLOW", "MANAGED_REFERENCE_SYSTEM_WORKFLOW",
    "MANAGED_REFERENCE_PROVIDED_DATASETS"].every(key => env[key] === undefined || env[key] === "0"));
  assert.ok(["HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE", "PIP_NO_INDEX"].every(key => env[key] === "1"));
  const runId = /^qualification\.([a-f0-9]{32})$/.exec(env.AI_SYSTEM_BUILDER_DEDICATED_ORGANIZATION_ID ?? "")?.[1];
  assert.ok(runId);
  const ownedRoot = path.join(root, "artifacts", "qualification", "visual-composer", "d", "managed-" + runId, "runtime");
  const workerRoot = path.join(root, "out", "ai-system-builder-win32-x64", "resources", "worker");
  const python = env.PYTHON_RUNTIME_COMMAND, port = Number(env.PYTHON_RUNTIME_PORT);
  assert.ok(python && path.isAbsolute(python) && path.resolve(python) === python && !/^[\\/]{2}|[\0\r\n]/.test(python) &&
    path.basename(python).toLowerCase() === "python.exe");
  assert.equal(env.SERVER_RUNTIME_ROOT, ownedRoot);
  assert.equal(env.PYTHON_RUNTIME_WORKER_DIR, workerRoot);
  assert.equal(env.PYTHON_RUNTIME_ARGS, "main.py");
  assert.equal(env.PYTHON_RUNTIME_HOST, "127.0.0.1");
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65_535);
  assert.equal(env.PYTHON_RUNTIME_BASE_URL, "http://127.0.0.1:" + port);
  return Object.freeze({python, workerRoot, ownedRoot, runtimeBase: env.PYTHON_RUNTIME_BASE_URL});
}

/** Keep the original controller spawn and observe only its completion. */
export function observeManagedTrainingController(original: typeof spawn, selection: {python: string; workerRoot: string},
  publish: (event: Readonly<{type: typeof eventType; stage: Stage}>) => void): typeof spawn {
  const exactArgs = ["-I", "-S", "-B", "-u", path.join(selection.workerRoot, "native", "windows_original_worker_launch.py")];
  let seen = false;
  const report = (stage: Stage) => {
    try {publish({type: eventType, stage});} catch { /* A lost observation cannot affect the runtime. */ }
  };
  return function (this: unknown, ...args: Parameters<typeof spawn>) {
    const child = Reflect.apply(original, this, args) as ChildProcess;
    try {
      const [command, parameters, options] = args;
      if (command !== selection.python || options?.cwd !== selection.workerRoot || !Array.isArray(parameters) ||
          parameters.length !== exactArgs.length || !exactArgs.every((value, index) => value === parameters[index])) return child;
      if (seen) report("unconfirmed");
      else {
        seen = true;
        child.once("close", (code, signal) => report(code === 0 && signal === null ? "closed" : "unconfirmed"));
        report("opened");
      }
    } catch {report("unconfirmed");}
    return child;
  } as typeof spawn;
}

/** Gather only bounded proof from the original server's private IPC. */
export function trackManagedTrainingController() {
  let state: "not-started" | Stage = "not-started";
  return Object.freeze({
    receive(message: unknown) {
      if (!message || typeof message !== "object" || !("type" in message) || message.type !== eventType) return;
      const stage = Object.keys(message).length === 2 && "stage" in message ? message.stage : undefined;
      if (stage === "opened" && state === "not-started" || stage === "closed" && state === "opened") state = stage;
      else state = "unconfirmed";
    },
    read: () => state,
  });
}
