import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readHeadlessAssetRecord} from "../../../../modules/contracts/headless";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {HEADLESS_QUESTION_TOOL_NAME} from "../../../../modules/application/services/headless-user-input/headless-question-tool-broker";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";
import policy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";
import {assetValue, assertAssetDenied, exactAssetDefinitionReference,
  type AssetScope, type AssetToolCall} from "./headless-asset-workflow-journey";
import {createPortfolioObservationClock, readOwnedPortfolioMemory} from "./headless-portfolio-observations";

type DesktopPortfolioApp = {
  process(): {readonly pid?: number};
  evaluate<T>(read: (electron: {app: {getPath(name: "userData"): string}}) => T): Promise<T>;
};

/** Measure the original Electron main after the fixture has bound its app for retirement. */
export async function bindDesktopPortfolioMemory(app: DesktopPortfolioApp, dataRoot: string, startedAfter: number,
  sample = readOwnedPortfolioMemory) {
  const launcherPid = app.process().pid;
  const evaluate = app.evaluate.bind(app);
  const read = () => evaluate(({app}) => ({pid: process.pid, parentPid: process.ppid, dataRoot: app.getPath("userData")}));
  const {pid, parentPid, dataRoot: observedRoot} = await read();
  const isPid = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
  if (!isPid(launcherPid) || !isPid(pid) || !isPid(parentPid) || (pid !== launcherPid && parentPid !== launcherPid) ||
      observedRoot !== dataRoot) throw new Error("The original Electron app could not be bound for memory measurement.");

  return async () => {
    try {
      const current = await read();
      if (current.pid !== pid || current.parentPid !== parentPid || current.dataRoot !== observedRoot) return null;
      return await sample(pid, startedAfter);
    } catch { return null; }
  };
}

export const PORTFOLIO_FORM_NAME = "Synthetic inventory request";
export const PORTFOLIO_FORM_FIELD = "Inventory item and quantity";

export function createSystemPortfolioObservation(now?: () => number) {
  const clock = createPortfolioObservationClock(now);
  let observedCalls = 0, questionRequests = 0;
  const wrap = (call: AssetToolCall, kind: "action" | "poll"): AssetToolCall => (name, args) => {
    clock[kind]();
    observedCalls++;
    if (name === HEADLESS_QUESTION_TOOL_NAME) questionRequests++;
    return call(name, args);
  };
  return {wrap, action: clock.action, finish() {
    const measured = clock.finish();
    // The fixed native case has complete inputs. A request for clarification
    // needs its own question outcome; do not infer answers from dispatch alone.
    const clarificationCount = observedCalls > 0 && questionRequests === 0 ? 0 as const : null;
    return Object.freeze({...measured, clarificationCount});
  }};
}

export function systemPortfolioMetricsWithinPolicy(host: "desktop" | "managed",
  measured: ReturnType<ReturnType<typeof createSystemPortfolioObservation>["finish"]>, peakHostMiB: number | null) {
  const journey = policy.journeys.find(item => item.id === "asset-to-workspace-release");
  return !!journey && !!measured.elapsedMs && measured.elapsedMs <= journey.maximum_elapsed_ms[host] &&
    measured.actionCalls > 0 && measured.actionCalls <= journey.maximum_action_calls &&
    measured.statusPolls <= policy.maximum_status_polls && measured.clarificationCount === 0 && !!peakHostMiB && peakHostMiB > 0;
}

export function isClosedPortfolioReadUnavailable(raw: unknown) {
  try {
    const reply = readStrictPassiveRecord(raw, ["ok", "code"]);
    return Object.keys(reply).length === 2 && reply.ok === false && reply.code === "headless.unavailable";
  } catch {return false;}
}

/** Read only exact saved definitions. A catalog response alone does not show composition reuse. */
export async function readSelectedPortfolioAssets(call: AssetToolCall, scope: AssetScope,
  instances: readonly SystemBuilderRevision["instances"][number][]) {
  assert.equal(instances.length, 2, "The portfolio must select a field and a data entity.");
  const selected = instances.map(instance => ({instanceId: instance.instanceId,
    definitionRef: exactAssetDefinitionReference(instance.definitionRef)}));
  for (const {definitionRef} of selected) {
    const selection = {kind: "definition", definitionRef};
    assert.ok(readHeadlessAssetRecord(assetValue(await call("aisb_asset_metadata", {...scope, selection})),
      {...scope, definitionRef}), "The selected Asset must have its exact catalog definition.");
  }
  const unknown = {...selected[0]!.definitionRef, id: "qualification.absent-inventory-field"};
  const missing = await call("aisb_asset_metadata", {...scope, selection: {kind: "definition", definitionRef: unknown}});
  assertAssetDenied(missing, ["headless.not-found"]);
  return selected;
}

export function assertPortfolioAssetReuse(revision: SystemBuilderRevision, selected: Awaited<ReturnType<typeof readSelectedPortfolioAssets>>) {
  for (const {instanceId, definitionRef} of selected) {
    const actual = revision.instances.find(instance => instance.instanceId === instanceId);
    assert.ok(actual, "The selected Asset must be present in the saved System.");
    assert.deepEqual(exactAssetDefinitionReference(actual.definitionRef), definitionRef);
  }
}

/** The foreign destination is a second test workspace. Preparation must refuse it before any approval exists. */
export async function assertPortfolioReleaseDestinationDenied(call: AssetToolCall, scope: AssetScope,
  destination: string, source: {systemId: string; revisionId: string; buildId: string; buildRevision: number; lockDigest: string; testTaskId: string}) {
  assert.notEqual(destination, scope.workspaceId);
  const denied = await call("aisb_read_system", {...scope, workspaceId: destination,
    releaseRequest: {...source, idempotencyKey: randomUUID()}});
  assertAssetDenied(denied, ["headless.not-found", "headless.forbidden"]);
}
