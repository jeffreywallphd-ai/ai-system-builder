import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import type {LoggingPort} from "../../../../../modules/application/ports/logging";

import { shutdownDesktopRuntimeResources } from "../shutdownDesktopRuntimeResources";

test("desktop shutdown closes windows, sidecar, runtime databases, and platform database in order", async () => {
  const calls: string[] = [];
  await shutdownDesktopRuntimeResources({
    async closeRuntimeWindows() {
      calls.push("windows");
    },
    async stopPythonRuntime() {
      calls.push("sidecar");
    },
    async closeRuntimeDatabases() {
      calls.push("runtime-databases");
    },
    closePlatformDatabase() {
      calls.push("platform-database");
    },
  });
  assert.deepEqual(calls, [
    "windows",
    "sidecar",
    "runtime-databases",
    "platform-database",
  ]);
});

test("normal main shutdown uses the same original Root logging port", () => {
  const main = readFileSync("apps/desktop/src/main/index.ts", "utf8");
  assert.match(main, /shutdownDesktopRuntimeResources\(\{\s*loggingPort: desktopHost\.loggingPort,/);
});

test("failure classification never rereads the original callback property", async () => {
  const failure = new Error("Original private failure."), secondary = new Error("Changed callback property.");
  let extraReads = 0;
  const stages: unknown[] = [];
  const options = {
    loggingPort: {log(event: Parameters<LoggingPort["log"]>[0]) {stages.push(event.data?.stage);}},
    async closeRuntimeWindows() {},
    async shutdownBackgroundTasks() {
      Object.defineProperty(options, "shutdownBackgroundTasks", {get() {extraReads++; throw secondary;}});
      throw failure;
    },
    async stopPythonRuntime() {assert.fail("Do not choose another owner.");},
    closePlatformDatabase() {assert.fail("Original failure keeps persistence open.");},
  };
  await assert.rejects(shutdownDesktopRuntimeResources(options), error => error === failure);
  assert.equal(extraReads, 0);
  assert.deepEqual(stages, ["background"]);
});

for (const source of ["background", "sidecar", "platform-database"] as const)
for (const brokenSink of [false, true])
test(`fixed shutdown diagnostics preserve the original ${source} failure (broken logger=${brokenSink})`, async () => {
  const failure = new Error("Synthetic private key, path and runtime payload.");
  let reads = 0;
  for (const key of ["message", "stack", "cause"]) Object.defineProperty(failure, key, {get() {reads++; throw Error("Do not inspect.");}});
  const stages: unknown[] = [], calls: string[] = [], logs: string[] = [];
  const loggingPort: LoggingPort = {async log(event) {
    stages.push(event.data?.stage); logs.push(JSON.stringify(event));
    if (brokenSink) throw Error("Private sink details.");
  }};
  await assert.rejects(shutdownDesktopRuntimeResources({loggingPort,
    async closeRuntimeWindows() {calls.push("windows");},
    ...(source === "background" ? {async shutdownBackgroundTasks() {calls.push("background"); throw failure;}} : {}),
    async stopPythonRuntime() {calls.push("sidecar"); if (source === "sidecar") throw failure;},
    async closeRuntimeDatabases() {calls.push("runtime-databases");},
    closePlatformDatabase() {calls.push("platform-database"); throw failure;},
  }), error => error === failure);
  assert.equal(reads, 0);
  assert.deepEqual(stages, source === "platform-database" ? ["background-drained", "platform-database"] : [source]);
  assert.deepEqual(calls, source === "platform-database" ? ["windows", "sidecar", "runtime-databases", "platform-database"] : ["windows", source]);
  assert.ok(logs.every(row => !row.includes("Synthetic private") && !row.includes("Private sink")));
});

test("best-effort shutdown failures remain separate from original background success", async () => {
  const stages: unknown[] = [], calls: string[] = [];
  await shutdownDesktopRuntimeResources({loggingPort: {async log(event) {stages.push(event.data?.stage);}},
    async closeRuntimeWindows() {calls.push("windows"); throw Error("Private window payload.");},
    async shutdownBackgroundTasks() {calls.push("background");},
    async stopPythonRuntime() {assert.fail("Do not select the fallback.");},
    async closeRuntimeDatabases() {calls.push("runtime-databases"); throw Error("Private runtime database payload.");},
    closePlatformDatabase() {calls.push("platform-database");},
  });
  assert.deepEqual(stages, ["runtime-windows", "background-drained", "runtime-databases"]);
  assert.deepEqual(calls, ["windows", "background", "runtime-databases", "platform-database"]);
});

for (const throws of [false, true]) test(`a synchronous logger cannot change shutdown (throws=${throws})`, async () => {
  const calls: string[] = [];
  await shutdownDesktopRuntimeResources({loggingPort: {log() {if (throws) throw Error("Private logger detail.");}},
    async closeRuntimeWindows() {throw Error("Private best-effort detail.");},
    async stopPythonRuntime() {calls.push("runtime");},
    closePlatformDatabase() {calls.push("database");},
  });
  assert.deepEqual(calls, ["runtime", "database"]);
});

test("desktop shutdown keeps persistence open after an unconfirmed worker stop", async () => {
  const calls: string[] = [];
  await assert.rejects(shutdownDesktopRuntimeResources({
    async closeRuntimeWindows() {
      calls.push("windows");
      throw new Error("private window failure");
    },
    async stopPythonRuntime() {
      calls.push("sidecar");
      throw new Error("private sidecar failure");
    },
    async closeRuntimeDatabases() {
      calls.push("runtime-databases");
      throw new Error("private database failure");
    },
    closePlatformDatabase() {
      calls.push("platform-database");
    },
  }), /sidecar failure/);
  assert.deepEqual(calls, ["windows", "sidecar"]);
});
