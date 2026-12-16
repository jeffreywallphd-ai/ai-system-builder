// @test-duration long
import { readFileSync } from "node:fs";
import { lstat, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {createOrganizationId} from "../../../../modules/contracts/organization";

import { describe, expect, it } from "../../../../modules/testing/node-test";
import type { StructuredLogEvent } from "../../../../modules/contracts/logging";

import {
  DEFAULT_SERVER_PORT,
  DEFAULT_SERVER_LOCAL_STATE_DIRECTORY_NAME,
  DEFAULT_SERVER_RUNTIME_ROOT_DIRECTORY_NAME,
  DEFAULT_SERVER_STORAGE_ROOT_DIRECTORY_NAME,
  createServer,
  identifyManagedHeadlessRouteCaller,
  resolveDefaultServerRuntimeRootDirectory,
  resolveDefaultServerStorageRootDirectory,
  resolveServerAppRootDirectory,
  resolveServerRuntimeConfig,
} from "../createServer";

describe("Managed image control registration",()=>{
  it("refuses a controlled image installation before production or invalid startup", async () => {
    const installRoot = path.resolve(".local-codex", "controlled-image-value-only");
    for (const mode of [undefined, "development", "production"])
      await expect(createServer({env: {NODE_ENV: mode}, controlledImageEngineInstallation: {installRoot}}))
        .rejects.toThrow("controlled server image installation is unavailable");
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";
    try {
      let hooks = 0;
      for (const prototype of [{env: {NODE_ENV: "production"}}, Object.defineProperty({}, "env", {
        get() {hooks++; throw Error("Synthetic inherited environment.");}})])
        await expect(createServer(Object.assign(Object.create(prototype), {controlledImageEngineInstallation: {installRoot}})))
          .rejects.toThrow("controlled server image installation is unavailable");
      expect(hooks).toBe(0);
    } finally {if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous;}
  });

  it("passes the captured test image installation through the original application bootstrap", async () => {
    const parent = await realpath(tmpdir());
    const directory = await realpath(await mkdtemp(path.join(parent, "controlled-server-image-")));
    const allocated = await lstat(directory, {bigint: true});
    const storage = path.join(directory, "storage"), runtime = path.join(directory, "runtime");
    const installRoot = path.join(directory, "separate-engine-value-only");
    const events: StructuredLogEvent[] = [];
    let created: Awaited<ReturnType<typeof createServer>> | undefined, closed = false;
    try {
      created = await createServer({env: {NODE_ENV: "test", SERVER_STORAGE_ROOT: storage,
        SERVER_RUNTIME_ROOT: runtime, COMFYUI_AUTO_INSTALL: "0"}, controlledImageEngineInstallation: {installRoot},
        logSink(_serialized, event) {events.push(event);}});
      expect(events.find(event => event.event === "runtime.comfyui.server.configuration")?.data).toMatchObject({
        comfyUiInstallRoot: installRoot, comfyUiInstallRootSource: "controlled-test-installation",
        serverStorageRootDirectory: storage, serverRuntimeRootDirectory: runtime, autoInstall: false});
      expect(events.find(event => event.event === "runtime.python.server.configuration")?.data).toMatchObject({
        pythonRuntimeRootDirectory: path.join(runtime, "models", "huggingface"), pythonRuntimeRootSource: "SERVER_RUNTIME_ROOT"});
    } finally {
      if (created) {await created.shutdownBackgroundTasks(); await created.closePersistence(); closed = true;}
      // A returned host must confirm shutdown before its fresh fixture is removed.
      if (closed) {
        const current = await lstat(directory, {bigint: true});
        expect(current.isDirectory() && !current.isSymbolicLink()).toBe(true);
        expect([current.dev, current.ino]).toEqual([allocated.dev, allocated.ino]);
        expect(await realpath(directory)).toBe(directory); expect(path.dirname(directory)).toBe(parent);
        await rm(directory, {recursive: true, force: true});
      }
    }
  });

  it("selects only the plan-review identity and refuses an unavailable plan connection",()=>{
    const purposes:string[]=[],planner={organizationId:createOrganizationId("server-image-purpose"),principalId:"synthetic-owner",
      registeredClientId:randomUUID(),purpose:"plan-review" as const,isCurrent:()=>true};
    const policy:Parameters<typeof identifyManagedHeadlessRouteCaller>[0]={identify(input){purposes.push(input.purpose);return input.purpose==="plan-review"?planner:undefined;}};
    expect(identifyManagedHeadlessRouteCaller(policy,{},"image-task-control",true)).toBe(planner);
    expect(purposes).toEqual(["plan-review"]);purposes.length=0;
    expect(identifyManagedHeadlessRouteCaller(policy,{},"image-task-control",false)).toBeUndefined();expect(purposes).toEqual([]);
    const ordinary={...planner,purpose:"agent" as const};
    expect(identifyManagedHeadlessRouteCaller({identify:()=>ordinary},{},"image-task-control",true)).toBeUndefined();
  });
});

describe("resolveServerRuntimeConfig", () => {
  it("uses stable server-owned defaults when environment overrides are absent in CJS runtime", () => {
    const config = resolveServerRuntimeConfig({});
    expect(config.port).toBe(DEFAULT_SERVER_PORT);
    expect(config.storageRootDirectory).toBe(
      path.resolve(
        "apps",
        "server",
        DEFAULT_SERVER_STORAGE_ROOT_DIRECTORY_NAME,
      ),
    );
    expect(config.runtimeRootDirectory).toBe(
      path.resolve(
        "apps",
        "server",
        DEFAULT_SERVER_LOCAL_STATE_DIRECTORY_NAME,
        DEFAULT_SERVER_RUNTIME_ROOT_DIRECTORY_NAME,
      ),
    );
    expect(config.runtimeRootDirectory).not.toContain(
      config.storageRootDirectory,
    );
  });

  it("resolves default server roots from the app workspace cwd without duplicating apps/server", () => {
    const serverAppRootDirectory = path.resolve("apps", "server");
    const config = resolveServerRuntimeConfig(
      {},
      { cwd: serverAppRootDirectory },
    );

    expect(
      resolveServerAppRootDirectory({ cwd: serverAppRootDirectory, env: {} }),
    ).toBe(serverAppRootDirectory);
    expect(config.storageRootDirectory).toBe(
      path.join(
        serverAppRootDirectory,
        DEFAULT_SERVER_STORAGE_ROOT_DIRECTORY_NAME,
      ),
    );
    expect(config.runtimeRootDirectory).toBe(
      path.join(
        serverAppRootDirectory,
        DEFAULT_SERVER_LOCAL_STATE_DIRECTORY_NAME,
        DEFAULT_SERVER_RUNTIME_ROOT_DIRECTORY_NAME,
      ),
    );
    expect(config.storageRootDirectory).not.toContain(
      path.join("apps", "server", "apps", "server"),
    );
    expect(config.runtimeRootDirectory).not.toContain(
      path.join("apps", "server", "apps", "server"),
    );
  });

  it("honors SERVER_STORAGE_ROOT override when provided without moving runtime root", () => {
    const config = resolveServerRuntimeConfig({
      SERVER_STORAGE_ROOT: " ./tmp/server-root ",
    });

    expect(config.storageRootDirectory).toBe(path.resolve("./tmp/server-root"));
    expect(config.runtimeRootDirectory).toBe(
      resolveDefaultServerRuntimeRootDirectory(),
    );
  });

  it("honors SERVER_RUNTIME_ROOT override when provided", () => {
    const config = resolveServerRuntimeConfig({
      SERVER_RUNTIME_ROOT: " ./tmp/server-runtime ",
    });

    expect(config.runtimeRootDirectory).toBe(
      path.resolve("./tmp/server-runtime"),
    );
  });

  it("exposes stable default storage/runtime roots in CJS runtime", () => {
    expect(resolveDefaultServerStorageRootDirectory()).toBe(
      path.resolve(
        "apps",
        "server",
        DEFAULT_SERVER_STORAGE_ROOT_DIRECTORY_NAME,
      ),
    );
    expect(resolveDefaultServerRuntimeRootDirectory()).toBe(
      path.resolve(
        "apps",
        "server",
        DEFAULT_SERVER_LOCAL_STATE_DIRECTORY_NAME,
        DEFAULT_SERVER_RUNTIME_ROOT_DIRECTORY_NAME,
      ),
    );
  });

  it("createServer passes runtime root to registerApi", () => {
    const source = readFileSync(
      path.resolve("apps/server/src/createServer.ts"),
      "utf8",
    );
    expect(source).toContain(
      "runtimeRootDirectory: config.runtimeRootDirectory",
    );
    expect(source).toContain(
      "storageRootDirectory: config.storageRootDirectory",
    );
  });

  it("createServer exposes the composed server logging port", async () => {
    const emittedEvents: StructuredLogEvent[] = [];
    const { loggingPort } = await createServer({
      env: {},
      now: () => "2026-05-03T00:00:00.000Z",
      logSink: (_serializedEvent, event) => {
        emittedEvents.push(event);
      },
    });
    emittedEvents.splice(0, emittedEvents.length);

    await loggingPort.log({
      timestamp: "",
      level: "info",
      verbosity: "normal",
      event: "server.test",
      message: "Server test event.",
      component: "server-test",
    });

    expect(emittedEvents).toEqual([
      {
        timestamp: "2026-05-03T00:00:00.000Z",
        level: "info",
        verbosity: "normal",
        event: "server.test",
        message: "Server test event.",
        component: "server-test",
        host: "server",
      },
    ]);
  });

  it("enables case-sensitive API routing", async () => {
    const { app } = await createServer({ env: {} });

    expect(app.enabled("case sensitive routing")).toBe(true);
  });

  it("rejects the explicit qualification runtime seam before production composition", async () => {
    await expect(
      createServer({
        env: { NODE_ENV: "production" },
        runtimeDatabases: {} as never,
      }),
    ).rejects.toThrow(
      "The explicit runtime database seam is unavailable in production server startup.",
    );
  });

  it("createServer passes explicit environment into server runtime composition", async () => {
    const previousPythonRuntimeBaseUrl = process.env.PYTHON_RUNTIME_BASE_URL;
    process.env.PYTHON_RUNTIME_BASE_URL = "http://127.0.0.1:49999";
    const emittedEvents: StructuredLogEvent[] = [];
    const testRootDirectory = await mkdtemp(
      path.join(tmpdir(), "aisb-server-env-"),
    );
    const storageRootDirectory = path.join(testRootDirectory, "storage");
    const runtimeRootDirectory = path.join(testRootDirectory, "runtime");

    try {
      await createServer({
        env: {
          SERVER_STORAGE_ROOT: storageRootDirectory,
          SERVER_RUNTIME_ROOT: runtimeRootDirectory,
          PYTHON_RUNTIME_BASE_URL: "http://127.0.0.1:43112",
          PYTHON_RUNTIME_COMMAND: "python-custom",
          PYTHON_RUNTIME_ARGS: "worker.py --ready",
          PYTHON_RUNTIME_WORKER_DIR: "modules/adapters/runtime/python/worker",
        },
        logSink: (_serializedEvent, event) => {
          emittedEvents.push(event);
        },
      });
    } finally {
      if (previousPythonRuntimeBaseUrl === undefined) {
        delete process.env.PYTHON_RUNTIME_BASE_URL;
      } else {
        process.env.PYTHON_RUNTIME_BASE_URL = previousPythonRuntimeBaseUrl;
      }
      await rm(testRootDirectory, { recursive: true, force: true });
    }

    const pythonRuntimeLog = emittedEvents.find(
      (event) => event.event === "runtime.python.server.configuration",
    );
    expect(pythonRuntimeLog?.data).toMatchObject({
      serverStorageRootDirectory: storageRootDirectory,
      serverRuntimeRootDirectory: runtimeRootDirectory,
      pythonRuntimeRootDirectory: path.join(
        runtimeRootDirectory,
        "models",
        "huggingface",
      ),
      pythonRuntimeRootSource: "SERVER_RUNTIME_ROOT",
      pythonRuntimeMode: "worker-sidecar",
      pythonRuntimeEndpointScope: "loopback",
      pythonRuntimeCommandConfigured: true,
      pythonRuntimeArgsConfigured: true,
      taskRegistryOwnership: "server",
    });
    const pythonRuntimeData = pythonRuntimeLog?.data ?? {};
    expect("pythonRuntimeBaseUrl" in pythonRuntimeData).toBe(false);
    expect("pythonRuntimeCommand" in pythonRuntimeData).toBe(false);
    expect("pythonRuntimeArgs" in pythonRuntimeData).toBe(false);
    expect("pythonRuntimeWorkerDirectory" in pythonRuntimeData).toBe(false);
  });

  it("index startup log uses structured server host logging", () => {
    const source = readFileSync(
      path.resolve("apps/server/src/index.ts"),
      "utf8",
    );
    expect(source).toContain("loggingPort.log");
    expect(source).toContain("createServerListener");
    expect(source).toContain("server.http.listening");
    expect(source).toContain('process.once("SIGINT", beginShutdown)');
    expect(source).toContain('process.once("SIGTERM", beginShutdown)');
    expect(source).toContain("config.runtimeRootDirectory");
    expect(source).not.toContain("console.log");
    expect(source).not.toContain("[server] listening");
  });
});
