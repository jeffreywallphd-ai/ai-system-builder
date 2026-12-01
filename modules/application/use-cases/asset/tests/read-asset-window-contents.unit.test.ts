import {createAssetWindowContentsFixture as fixture} from "./asset-window-contents-fixture";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createFixture} from "../../asset-authoring/tests/asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../asset-authoring";
import {ReadSavedStudioDraftUseCase} from "../../asset-studio";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles} from "../../../../contracts/asset-implementation";
import {normalizeAssetStudioAssetDraftRecord} from "../../../../contracts/asset-studio";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetId, type AssetDefinition, type AssetReference} from "../../../../contracts/asset";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {CreateAssetCompositionPlanUseCase, AddProjectionToCompositionPlanUseCase, ReadAssetCompositionPlanUseCase} from "../../asset-composition";
import {PreviewHeadlessAssetCompositionUseCase} from "../headless-asset-composition-preview.use-case";
import {readUiControlLeaseTarget, type HeadlessAssetWindowTarget} from "../../../../contracts/headless";
import type {AssetWindowContentsReadPort} from "../../../ports/asset/asset-window-contents-read.port";
import {ReadAssetWindowContentsUseCase} from "../read-asset-window-contents.use-case";
import {capturePrivateAssetViewData} from "../../../services/asset/private-asset-view-data";

const at = "2026-12-01T00:00:00.000Z";
function held<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}

test("all seven targets restore actual original saved fields and source without writes or metadata substitution", async () => {
  const f = await fixture();
  for (const target of f.targets) {
    const result = await f.owner.execute(target, f.authority); assert.ok(result, target.kind);
    assert.deepEqual(result.target, target); assert.equal(result.workspaceId, f.workspaceA); assert.ok(Object.isFrozen(result));
    assert.equal(result.effects, "none"); assert.equal(result.executionReadiness, "not-checked");
    if (result.kind === "definition") assert.equal(result.view.definition.displayName, "Base Tool");
    else if (result.kind === "studio-draft") {
      assert.equal(result.view.record.status, "draft"); assert.equal(result.view.record.semanticDefinition.defaultConfiguration?.month, "January");
      assert.equal(result.view.resources[0].content, "export const report = 'original saved report';");
    } else if (result.kind === "derived-draft") {
      assert.equal(result.view.record.status, "draft"); assert.equal(result.view.semanticDefinition.defaultConfiguration?.label, "Actual saved label");
      assert.equal(result.view.resources.find(file => file.path === "backend/logic.ts")?.content, "export const behavior = 'actual saved overlay';");
    } else {
      assert.equal(result.plan.name, "Weekly report"); assert.equal(result.plan.nodes.length, 3);
      assert.deepEqual(result.plan.nodes.map(node => node.role), ["data-source", "processor", "output"]);
      if (result.kind === "setup" || result.kind === "validation") assert.equal(result.preview.sourcePlan?.planId, result.plan.planId);
    }
  }
  assert.equal(f.state.writes, 0);
});

test("foreign actor, workspace, lease and denied policy fail before original reads", async () => {
  const f = await fixture(), target = f.targets[0];
  const variants = [
    {...f.authority, context: {...f.authority.context, organizationId: createOrganizationId("foreign")}},
    {...f.authority, context: {...f.authority.context, workspaceId: createWorkspaceId("foreign")}},
    {...f.authority, target: {...f.authority.target, workspaceId: createWorkspaceId("foreign")}},
    {...f.authority, context: {...f.authority.context, principalId: ""}},
    {...f.authority, isCurrent: () => false}, {...f.authority, stillAllowed: () => false},
  ];
  for (const authority of variants) assert.equal(await f.owner.execute(target, authority), undefined);
  assert.equal(f.state.reads.length, 0); assert.equal(f.state.writes, 0);
});

test("passive target capture rejects active input and missing view owners do not disable unrelated targets", async () => {
  const f = await fixture(); let traps = 0;
  const active = new Proxy({}, {ownKeys() {traps++; throw new Error("private");}});
  assert.equal(await f.owner.execute(active, f.authority), undefined);
  assert.equal(await f.owner.execute({...f.targets[0], write: true}, f.authority), undefined);
  assert.equal(traps, 0); assert.equal(f.state.reads.length, 0);
  Reflect.deleteProperty(f.readers, "readStudio");
  assert.equal(await f.owner.execute(f.targets[2], f.authority), undefined);
  assert.ok(await f.owner.execute(f.targets[0], f.authority));
});

test("selected reader replacement, actor change and late policy retirement deny captured reads", async () => {
  for (const change of ["reader", "actor", "lease", "policy"] as const) {
    const f = await fixture(), gate = held<void>(), entered = held<void>(); let replacement = 0;
    const original = f.readers.readDefinition!;
    Object.assign(f.readers, {async readDefinition(...args: Parameters<typeof original>) {
      entered.resolve(); await gate.promise; return original.apply(f.readers, args);
    }});
    const result = f.owner.execute(f.targets[0], f.authority); await entered.promise;
    if (change === "reader") Object.assign(f.readers, {async readDefinition() {replacement++; return undefined;}});
    else if (change === "actor") f.authority.context.principalId = "changed";
    else if (change === "lease") f.state.live = false;
    else f.state.allowed = false;
    gate.resolve(); assert.equal(await result, undefined, change); assert.equal(replacement, 0); assert.equal(f.state.writes, 0);
  }
});

test("stale saved revisions, foreign data, changing snapshots and malformed original source deny safely", async () => {
  for (const change of ["revision", "definition", "snapshot", "source"] as const) {
    const f = await fixture(); let reads = 0;
    f.state.afterRead = (name, value) => {
      const row = structuredClone(value) as any;
      if (change === "definition" && name === "definition") row.definition.definitionId = "foreign";
      if (change === "snapshot" && name === "definition" && ++reads === 2) row.definition.displayName = "Changed at the same version";
      if (change === "revision" && name === "studio") row.record.revision++;
      if (change === "source" && name === "studio") row.resources[0].content = "Changed saved source";
      return row;
    };
    assert.equal(await f.owner.execute(f.targets[change === "revision" || change === "source" ? 2 : 0], f.authority), undefined, change);
    assert.equal(f.state.writes, 0);
  }
});

test("complete private capture preserves deep and wide saved values and refuses active values without traps", () => {
  let deep: unknown = "actual saved value"; for (let i = 0; i < 18; i++) deep = {child: deep};
  const value = {large: "x".repeat(130_001), wide: Object.fromEntries(Array.from({length: 192}, (_, i) => [String(i), "saved"])), deep};
  assert.deepEqual(capturePrivateAssetViewData(value), value);
  let traps = 0;
  for (const active of [new Proxy({}, {ownKeys() {traps++; throw new Error("private");}}),
    Object.defineProperty({}, "value", {enumerable: true, get() {traps++; return "private";}}), {then() {traps++;}}])
    assert.throws(() => capturePrivateAssetViewData(active));
  assert.equal(traps, 0);
});

test("saved customization, plan, library source and preview identities retain their original scope fences", async () => {
  for (const change of ["customization-revision", "plan-time", "nested-workspace", "preview-plan", "library-source"] as const) {
    const f = await fixture();
    let target = f.targets[change === "customization-revision" ? 3 : change === "library-source" ? 1 : change === "preview-plan" ? 5 : 4];
    if (target.kind === "derived-draft") target = {...target, expectedRevision: target.expectedRevision + 1};
    if (change === "plan-time" && "planUpdatedAt" in target) target = {...target, planUpdatedAt: "2026-12-02T00:00:00.000Z"};
    if (change === "nested-workspace" || change === "preview-plan") f.state.afterRead = (name, value) => {
      const row = structuredClone(value) as any;
      if (change === "nested-workspace" && name === "plan") row.nodes[0].targetWorkspaceId = "foreign";
      if (change === "preview-plan" && name === "preview") row.sourcePlan.planId = "plan.foreign";
      return row;
    };
    if (change === "library-source") {
      const original = f.readers.readDefinition!;
      Object.assign(f.readers, {async readDefinition(...args: Parameters<typeof original>) {
        const view = await original.apply(f.readers, args);
        return view && {...view, effectiveSourceSummary: {...view.effectiveSourceSummary, effectiveSourceKind: "workspace-local"}};
      }});
    }
    assert.equal(await f.owner.execute(target, f.authority), undefined, change); assert.equal(f.state.writes, 0);
  }
});

test("target capture precedes permission waits and a pending permission cannot enter a retired read", async () => {
  const f = await fixture(), selected = structuredClone(f.targets[0]);
  f.state.onPolicy = () => {if ("definitionRef" in selected) Object.assign(selected.definitionRef, {version: "9.0.0"});};
  const result = await f.owner.execute(selected, f.authority); assert.ok(result);
  assert.deepEqual(result.target, f.targets[0]);
  const g = await fixture(), entered = held<void>(), permission = held<boolean>();
  const authority = {...g.authority, async stillAllowed() {entered.resolve(); return permission.promise;}};
  const waiting = g.owner.execute(g.targets[0], authority); await entered.promise;
  g.state.live = false; permission.resolve(true);
  assert.equal(await waiting, undefined); assert.equal(g.state.reads.length, 0);
});

test("asynchronous current guards, active reader results and private callback errors cannot leak or execute thenables", async () => {
  const f = await fixture(); let traps = 0;
  const active = Object.defineProperty({}, "then", {get() {traps++; throw new Error("private thenable");}});
  const original = f.readers.readDefinition;
  for (const authority of [{...f.authority, isCurrent: (() => Promise.reject(new Error("private guard"))) as never},
    {...f.authority, stillAllowed: (() => active) as never}, {...f.authority, stillAllowed() {throw new Error("private policy");}}])
    assert.equal(await f.owner.execute(f.targets[0], authority), undefined);
  Object.assign(f.readers, {readDefinition: () => active});
  assert.equal(await f.owner.execute(f.targets[0], f.authority), undefined);
  Object.assign(f.readers, {async readDefinition() {throw new Error("private reader");}});
  assert.equal(await f.owner.execute(f.targets[0], f.authority), undefined);
  Object.assign(f.readers, {readDefinition: original});
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(traps, 0); assert.equal(f.state.writes, 0);
});

test("window policy withdrawn during AssetRead authorization prevents the original reader from starting", async () => {
  const f = await fixture(), entered = held<void>(), authorization = held<void>();
  let windowAllowed = true;
  Object.assign(f.dependencies.workspaceAccess, {async authorize(id: unknown, _operation: unknown, scope: unknown) {
    assert.equal(id, f.workspaceA); assert.equal(scope, "asset:read"); assert.equal(f.state.allowed, true);
    entered.resolve(); await authorization.promise;
  }});
  const authority = {...f.authority, stillAllowed: () => windowAllowed};
  const result = f.owner.execute(f.targets[0], authority); await entered.promise;
  windowAllowed = false; authorization.resolve();
  assert.equal(await result, undefined); assert.equal(f.state.allowed, true, "original AssetRead state remains allowed");
  assert.equal(f.state.live, true, "lease identity remains current");
  assert.deepEqual(f.state.reads, []); assert.equal(f.state.writes, 0);
});
