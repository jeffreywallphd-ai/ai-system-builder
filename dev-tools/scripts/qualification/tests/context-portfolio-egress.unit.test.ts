import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {installContextPortfolioFetch} from "../visual-composer/context-portfolio-egress";

const runtimeBase = "http://127.0.0.1:53111";
const jwksAddress = "https://127.0.0.1:53112/jwks";
const endpoint = runtimeBase + "/tasks/context-test/context/read";
const auth = {authorization: "Bearer " + "a".repeat(64), "content-type": "application/json"};
const request = {method: "POST", headers: auth, body: "{}"};

function fixture() {
  const forwarded: Array<{input: unknown; redirect: unknown}> = [];
  const destination = {async fetch(input: Parameters<typeof fetch>[0], init?: RequestInit) {
    forwarded.push({input, redirect: init?.redirect});
    return new Response(null, {status: 204});
  }};
  const original = destination.fetch;
  const witness = installContextPortfolioFetch(undefined, {host: "managed", runtimeBase, jwksAddress}, destination);
  return {destination, forwarded, original, witness};
}

test("exact identity and authenticated Context routes retain original transport and no redirects", async () => {
  const {destination, witness, forwarded, original} = fixture();
  assert.equal(witness.verify(), false);
  await destination.fetch(jwksAddress, {method: "GET", headers: {accept: "application/json"}});
  await destination.fetch(runtimeBase + "/health", {method: "GET", headers: {authorization: auth.authorization}});
  for (const taskType of ["generate-context-artifact", "context-artifact-operation"]) {
    await destination.fetch(runtimeBase + "/tasks/start", {...request, body: JSON.stringify({taskType})});
  }
  await destination.fetch(endpoint, request);
  assert.deepEqual(forwarded, [jwksAddress, runtimeBase + "/health", runtimeBase + "/tasks/start", runtimeBase + "/tasks/start", endpoint]
    .map(input => ({input, redirect: "error"})));
  assert.equal(witness.verify(), true);
  destination.fetch = original;
  assert.equal(witness.verify(), false);
});

test("foreign, malformed, unstamped and out-of-scope requests make the proof fail closed", async () => {
  const cases: Array<[string, RequestInit]> = [
    ["https://outside.invalid/v1/responses", request],
    [endpoint.replace("53111", "53113"), request],
    [endpoint + "?unexpected=1", request],
    [endpoint.replace("/context/read", "/conversation/read"), request],
    [endpoint.replace("/context/read", "/dataset/read"), request],
    [runtimeBase + "/tasks/start", {...request, body: JSON.stringify({taskType: "prepare-training-dataset"})}],
    [runtimeBase + "/tasks/start", {...request, body: "{"}],
    [runtimeBase + "/models/source-identity", request],
    [endpoint, {...request, headers: {"content-type": "application/json"}}],
    [endpoint, {...request, body: " ".repeat(128 * 1024 + 1)}],
    [jwksAddress, {method: "GET", headers: {authorization: auth.authorization}}],
    ["not-a-url", request],
  ];
  for (const [url, options] of cases) {
    const {destination, witness, forwarded} = fixture();
    await destination.fetch(endpoint, request);
    await assert.rejects(() => destination.fetch(url, options), /refused an unexpected network request/);
    assert.equal(witness.verify(), false);
    assert.equal(forwarded.length, 1);
  }
});

test("Desktop learns only its one original worker endpoint without starting a process", async t => {
  const spawn = t.mock.fn(() => ({pid: 123}));
  const synchronization = t.mock.fn();
  const childProcess = {spawn};
  const originalFetch = t.mock.fn(async () => new Response(null, {status: 204}));
  const sandbox = {URL, Headers, Buffer, fetch: originalFetch as typeof fetch, process: {
    getBuiltinModule(name: string) {
      return name === "node:child_process" ? childProcess : {syncBuiltinESMExports: synchronization};
    },
  }};
  const serialized = runInNewContext(`(${installContextPortfolioFetch.toString()})`, sandbox) as typeof installContextPortfolioFetch;
  const workerRoot = "synthetic-worker-root", python = "synthetic-python", wrapper = "synthetic-wrapper";
  const witness = serialized({app: {getPath() {return "owned-profile";}}}, {
    host: "desktop", dataRoot: "owned-profile", python, workerRoot, wrapper,
  });
  const start = childProcess.spawn as unknown as (command: string, args: string[], options: object) => unknown;
  const options = {cwd: workerRoot, env: {
    PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: "53111", AISB_HEADLESS_DATASET_QUALIFICATION: "1",
  }};
  assert.equal(synchronization.mock.callCount(), 1);
  start("foreign-python", ["-u", wrapper], options);
  assert.equal(witness.verify(), false);
  const owned = start(python, ["-u", wrapper], options);
  assert.equal(owned, spawn.mock.calls[1].result);
  await sandbox.fetch(endpoint, request);
  assert.equal(witness.verify(), true);
  assert.equal(originalFetch.mock.callCount(), 1);
  start(python, ["-u", wrapper], options);
  assert.equal(witness.verify(), false);
});
