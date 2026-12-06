import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import test from "node:test";
import {createRequire} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {resolveManagedContinuityNpm, runManagedContinuityLifecycle, withManagedContinuityCase} from "../visual-composer/managed-system-continuity-journey";
import {ManagedBrowserConsentQualificationError, MANAGED_SAVED_SYSTEM_SURFACE} from "../visual-composer/managed-headless-browser-consent";
import {designFixture} from "../../../../modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import {SavedWindowPresentation} from "../../../../modules/ui/shared/takeover/SavedWindowPresentation";
import {createAssetWindowStaging} from "../../../../modules/ui/shared/takeover/assetWindowStaging";
import type {SavedWindowContents} from "../../../../modules/ui/shared/takeover/savedWindowContents";

test("the continuity selector reads the original native System source and excludes unrevealed staging", async () => {
  const {JSDOM} = createRequire(path.resolve("package.json"))("jsdom") as {
    JSDOM: new (html: string) => {window: {document: Document; close(): void}};
  };
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  try {
    const f = await designFixture(), record = (await f.repository.readRecord(f.workspaceId, f.revision.systemId))!;
    // The current record name differs from the revision's historical name.
    const name = "Synthetic saved presentation & <escaped>";
    const contents: SavedWindowContents = {workspaceId: f.workspaceId,
      target: {action: "open-system", systemId: record.systemId, revisionId: f.revision.revisionId},
      record: {...record, name}, revision: f.revision, effects: "none", executionReadiness: "not-checked"};
    const active = {key: 1, contents, isCurrent: () => true};
    const staged = {...active, key: 2};
    const snapshot = {active, staged};
    const staging = {...createAssetWindowStaging<SavedWindowContents>(dom.window.document), getSnapshot: () => snapshot};
    dom.window.document.body.innerHTML = renderToStaticMarkup(createElement(SavedWindowPresentation, {staging}));
    assert.equal(dom.window.document.querySelectorAll('[aria-label="Saved view shown by automation"]').length, 2);
    const panels = dom.window.document.querySelectorAll(MANAGED_SAVED_SYSTEM_SURFACE);
    assert.equal(panels.length, 1);
    const panel = panels[0]!;
    assert.equal(panel.querySelector("h2")?.textContent, `Saved System composition: ${name}`);
    assert.deepEqual([...panel.querySelector("dl")!.querySelectorAll("dd")].slice(0, 2).map(item => item.textContent),
      [record.systemId, f.revision.revisionId]);
    assert.match(panel.textContent!, /Read-only saved view/);
    assert.equal(dom.window.document.querySelector('[aria-label="Resource shown by automation"]'), null);
    assert.equal(staging.getSnapshot(), snapshot, "Server rendering cannot establish connected view readiness.");
  } finally {dom.window.close();}
});

const reference = ".local-codex/managed-reference/" + "a".repeat(16) + "/private-state.json";
function npmFixture() {
  const parent = realpathSync(os.tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "continuity-npm-unit-")));
  const executable = path.join(root, "cached-node/node.exe"), programFiles = path.join(root, "Program Files");
  const local = path.join(path.dirname(executable), "node_modules/npm/bin/npm-cli.js");
  const fallback = path.join(programFiles, "nodejs/node_modules/npm/bin/npm-cli.js");
  const put = (file: string) => {mkdirSync(path.dirname(file), {recursive: true}); writeFileSync(file, "Synthetic lookup fixture; never executed.");};
  put(fallback);
  return {root, executable, programFiles, local, fallback, put,
    close() {
      assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("continuity-npm-unit-"));
      assert.equal(realpathSync(root), root); rmSync(root, {recursive: true});
    }};
}

test("cached Node without adjacent npm uses the original installed Program Files lookup", () => {
  const f = npmFixture();
  try {
    assert.equal(resolveManagedContinuityNpm({ProgramFiles: f.programFiles}, f.executable), f.fallback);
    const explicit = path.join(f.root, "configured/npm-cli.js"); f.put(explicit);
    assert.equal(resolveManagedContinuityNpm({npm_execpath: explicit, ProgramFiles: f.programFiles}, f.executable), explicit);
    f.put(f.local);
    assert.equal(resolveManagedContinuityNpm({ProgramFiles: f.programFiles}, f.executable), f.local);
  } finally {f.close();}
});

test("relative, wrong-name, nonregular and redirected npm candidates cannot override the installed fallback", () => {
  const f = npmFixture();
  try {
    const wrong = path.join(f.root, "wrong.js"), directory = path.join(f.root, "directory/npm-cli.js");
    f.put(wrong); mkdirSync(directory, {recursive: true});
    for (const npm_execpath of ["relative/npm-cli.js", wrong, directory, path.join(f.root, "missing/npm-cli.js")])
      assert.equal(resolveManagedContinuityNpm({npm_execpath, ProgramFiles: f.programFiles}, f.executable), f.fallback);
    mkdirSync(path.dirname(path.dirname(f.local)), {recursive: true});
    symlinkSync(path.dirname(f.fallback), path.dirname(f.local), "junction");
    assert.equal(resolveManagedContinuityNpm({npm_execpath: f.local, ProgramFiles: f.programFiles}, f.executable), f.fallback);
    assert.throws(() => resolveManagedContinuityNpm({}, path.join(f.root, "different/node.exe")));
  } finally {f.close();}
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {resolve = done;});
  return {promise, resolve};
}

test("the coordinator waits for the actual journey and owned database stop before returning success", async () => {
  const entered = deferred(), release = deferred(), stopping = deferred(), stopped = deferred();
  const events: string[] = [], result = {checked: true}; let settled = false;
  const pending = runManagedContinuityLifecycle({
    build() {events.push("build");},
    async acquire() {events.push("acquire"); return {database_reference: reference};},
    async run(actual) {assert.equal(actual, reference); events.push("run"); entered.resolve(); await release.promise; return result;},
    async stop(actual) {assert.equal(actual, reference); events.push("stop"); stopping.resolve(); await stopped.promise;},
  }).finally(() => {settled = true;});
  await entered.promise; assert.equal(settled, false); assert.deepEqual(events, ["build", "acquire", "run"]);
  release.resolve(); await stopping.promise; assert.equal(settled, false);
  stopped.resolve(); assert.equal(await pending, result); assert.deepEqual(events, ["build", "acquire", "run", "stop"]);
});

test("a failed original journey still stops exactly its acquired database once", async () => {
  const failure = new Error("Synthetic journey failure"), stopped: string[] = [];
  await assert.rejects(runManagedContinuityLifecycle({
    build() {}, async acquire() {return {database_reference: reference};},
    async run() {throw failure;}, stop(actual) {stopped.push(actual);},
  }), error => error === failure);
  assert.deepEqual(stopped, [reference]);
});

test("build or acquisition failure never adopts an old database reference", async () => {
  for (const stage of ["build", "acquire"] as const) {
    const events: string[] = [], failure = new Error("Synthetic preparation failure");
    await assert.rejects(runManagedContinuityLifecycle({
      build() {events.push("build"); if (stage === "build") throw failure;},
      async acquire() {events.push("acquire"); throw failure;},
      async run() {events.push("run");}, stop() {events.push("stop");},
    }), error => error === failure);
    assert.deepEqual(events, stage === "build" ? ["build"] : ["build", "acquire"]);
  }
});

test("an invalid acquisition reference cannot run a case or select a cleanup target", async () => {
  for (const bad of ["", "../old/private-state.json", reference.replace("private-state", "other"), "C:/private-state.json"]) {
    let effects = 0;
    await assert.rejects(runManagedContinuityLifecycle({
      build() {}, async acquire() {return {database_reference: bad};},
      async run() {effects++;}, stop() {effects++;},
    }));
    assert.equal(effects, 0);
  }
});

test("failed database cleanup cannot return the successful journey result", async () => {
  const failure = new Error("Synthetic stop failure"); let runs = 0, stops = 0;
  await assert.rejects(runManagedContinuityLifecycle({
    build() {}, async acquire() {return {database_reference: reference};},
    async run() {runs++; return true;}, stop() {stops++; throw failure;},
  }), error => error === failure);
  assert.equal(runs, 1); assert.equal(stops, 1);
});

test("exact case selection suppresses ambient extended scenarios and restores configuration after settlement", async () => {
  const environment: NodeJS.ProcessEnv = {PATH: "synthetic-path", KEEP: "synthetic-value",
    MANAGED_REFERENCE_DATABASE: "old-reference", MANAGED_HEADLESS_BROWSER_ROLLBACK: "1", MANAGED_HEADLESS_FUTURE_CASE: "1"};
  const before = {...environment}, entered = deferred(), release = deferred();
  const pending = withManagedContinuityCase(reference, async () => {
    assert.equal(environment.MANAGED_HEADLESS_PRESENTATION_TEST, "1");
    assert.equal(environment.MANAGED_HEADLESS_BROWSER_IN_FLIGHT_EDIT, "1");
    assert.equal(environment.MANAGED_REFERENCE_DATABASE, reference);
    assert.equal(environment.MANAGED_HEADLESS_BROWSER_ROLLBACK, undefined);
    assert.equal(environment.MANAGED_HEADLESS_FUTURE_CASE, undefined);
    assert.equal(environment.KEEP, before.KEEP); entered.resolve(); await release.promise;
    environment.MANAGED_HEADLESS_NEW_CASE = "1"; return true;
  }, environment);
  await entered.promise; assert.notDeepEqual(environment, before);
  release.resolve(); assert.equal(await pending, true); assert.deepEqual(environment, before);
});

test("case configuration also restores on failure and refuses foreign references before mutation", async () => {
  const environment = {MANAGED_HEADLESS_BROWSER_DRAFT: "1"}, before = {...environment}, failure = new Error("Synthetic failure");
  await assert.rejects(withManagedContinuityCase(reference, async () => {throw failure;}, environment), error => error === failure);
  assert.deepEqual(environment, before);
  let calls = 0;
  await assert.rejects(withManagedContinuityCase("../foreign", async () => {calls++;}, environment));
  assert.equal(calls, 0); assert.deepEqual(environment, before);
});

test("driver failure diagnostics retain only a fixed message, source hash, profile name and bounded phase", () => {
  const profile = "managed-" + "a".repeat(32), source = "source." + "b".repeat(64);
  const error = new ManagedBrowserConsentQualificationError(path.join(process.cwd(), "PRIVATE", profile), source, "in-flight-edit-authorized");
  assert.equal(error.profile, profile); assert.equal(error.sourceRevision, source); assert.equal(error.phase, "in-flight-edit-authorized");
  assert.doesNotMatch(JSON.stringify(error), /PRIVATE|[A-Z]:|stack|payload/);
  const unknown = new ManagedBrowserConsentQualificationError("PRIVATE", "PRIVATE", "PRIVATE\n");
  assert.equal(unknown.profile, null); assert.equal(unknown.sourceRevision, null); assert.equal(unknown.phase, "unknown");
  assert.doesNotMatch(unknown.message + JSON.stringify(unknown), /PRIVATE/);
});
