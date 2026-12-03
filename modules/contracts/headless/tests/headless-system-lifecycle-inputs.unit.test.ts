import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {normalizeSystemBuildId, normalizeSystemReleaseId} from "../../system-build";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessAssetReference} from "../headless-asset-metadata";
import {readHeadlessSystemLifecycleInputsRequest as parse, readHeadlessSystemLifecycleInputs as result,
  type HeadlessSystemLifecycleSelection} from "../headless-system-lifecycle-inputs";

const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const workspaceId = createWorkspaceId("workspace.lifecycle"), systemId = normalizeSystemBuilderSystemId("system.example"), revisionId = normalizeSystemBuilderRevisionId("revision.1");
const buildId = normalizeSystemBuildId("build.1"), releaseId = normalizeSystemReleaseId("release:1"), hash = "sha256:" + "a".repeat(64);
const query = (selection: HeadlessSystemLifecycleSelection) => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs", input: {hostIncarnationId: host, workspaceId, selection}});
function request(selection: HeadlessSystemLifecycleSelection) {const value = parse(query(selection), host); assert.ok(value.ok); return value.request;}
const base = {workspaceId, systemId, revisionId, effects: "none", executionReadiness: "not-checked", resources: []};
const system = {...base, kind: "system", recordStatus: "validated", recordRevision: 3, revisionNumber: 1, isCurrentRevision: true, instanceCount: 4, bindingCount: 2};
const checks = ["saved", "active", "current", "valid", "implementations"].map(id => ({id, status: "passed"}));

test("recorded manifest metadata is optional, closed and cannot promote failed or unverified build facts", () => {
  const req = request({kind: "build", buildId}), legacy = {...base, kind: "build", buildId, buildStatus: "succeeded",
    buildRevision: 2, assurance: "repeatable", cancellationRequested: false, lockDigest: hash, outputCount: 1, evidenceCount: 0};
  assert.deepEqual(result(legacy, req), legacy);
  const recorded = {...legacy, manifestDigest: "sha256:" + "b".repeat(64)};
  assert.deepEqual(result(recorded, req), recorded);
  for (const bad of [{...recorded, buildStatus: "running"}, {...recorded, cancellationRequested: true},
    {...recorded, lockDigest: undefined}, {...recorded, manifestDigest: "private/path"}, {...recorded, artifactBytes: "PRIVATE"},
    {...recorded, executionReadiness: "ready"}]) assert.throws(() => result(bad, req));
});

test("all four lifecycle selections and closed metadata results preserve exact identities", () => {
  const samples = [
    [{kind: "system", systemId, revisionId}, system],
    [{kind: "build-preparation", systemId, revisionId}, {...base, kind: "build-preparation", ready: true, checks}],
    [{kind: "build", buildId}, {...base, kind: "build", buildId, buildStatus: "succeeded", buildRevision: 2, assurance: "repeatable", cancellationRequested: false, lockDigest: hash, outputCount: 3, evidenceCount: 2}],
    [{kind: "release", releaseId}, {...base, kind: "release", releaseId, sourceBuildId: buildId, lockDigest: hash, releaseDigest: hash, assurance: "repeatable", artifactCount: 5}],
  ] as const;
  for (const [selection, value] of samples) assert.deepEqual(result(value, request(selection)), value);
});

test("request schema rejects policy selection, wrong hosts, unsafe identities and extra selector fields", () => {
  const good = query({kind: "system", systemId, revisionId});
  assert.deepEqual(parse({...good, input: {...good.input, profile: "arbitrary"}}, host), {ok: false, code: "headless.invalid-request"});
  assert.deepEqual(parse({...good, input: {...good.input, hostIncarnationId: "b3ca2360-e033-456e-944c-d0935f2b663a"}}, host), {ok: false, code: "headless.host-changed"});
  for (const value of ["../revision", "C:\\private", "C:private", " build.1 ", "https://example.test", "hf_" + "x".repeat(32)]) {
    assert.equal(parse(query({kind: "build", buildId: value as typeof buildId}), host).ok, false);
  }
  assert.equal(parse({...good, input: {...good.input, selection: {...good.input.selection, releaseId}}}, host).ok, false);
  assert.equal(parse({...good, operation: "systems.request-build"}, host).ok, false);
});

test("accessors, cycles and oversized input cannot normalize into a request", () => {
  let invoked = 0;
  const value = query({kind: "system", systemId, revisionId});
  Object.defineProperty(value.input, "workspaceId", {get() {invoked++; return workspaceId;}, enumerable: true});
  assert.equal(parse(value, host).ok, false); assert.equal(invoked, 0);
  const cyclic: Record<string, unknown> = {}; cyclic.input = cyclic;
  assert.equal(parse(cyclic, host).ok, false);
  assert.equal(parse({data: "x".repeat(300_000)}, host).ok, false);
});

test("result cannot add private fields, effects, foreign identity or unsafe counts", () => {
  const req = request({kind: "system", systemId, revisionId});
  for (const bad of [{...system, workspaceId: "other"}, {...system, revisionId: "other"}, {...system, configuration: {private: true}},
    {...system, effects: "build"}, {...system, executionReadiness: "ready"}, {...system, instanceCount: 5001}, {...system, bindingCount: -1}, {...system, recordRevision: NaN}]) {
    assert.throws(() => result(bad, req));
  }
  assert.throws(() => result({...system, kind: "release"}, req));
});

test("preparation needs five unique original checks and consistent readiness", () => {
  const req = request({kind: "build-preparation", systemId, revisionId}), good = {...base, kind: "build-preparation", ready: true, checks};
  for (const bad of [{...good, ready: false}, {...good, checks: checks.slice(1)}, {...good, checks: [...checks.slice(0, 4), checks[0]]},
    {...good, checks: checks.map(row => ({...row, message: "private detail"}))}]) assert.throws(() => result(bad, req));
  const denied = {...good, ready: false, checks: checks.map((row, i) => ({...row, status: i === 2 ? "blocked" : "passed"}))};
  assert.deepEqual(result(denied, req), denied);
});

test("resource references are typed, bounded, private-field free and unambiguous", () => {
  const req = request({kind: "system", systemId, revisionId});
  const resource = {instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved", modelRevisionDigest: hash};
  assert.deepEqual(result({...system, resources: [resource]}, req).resources, [resource]);
  for (const resources of [[{...resource, path: "private"}], [{...resource, modelRecordId: "hf_" + "x".repeat(32)}],
    [resource, {...resource, modelRevisionDigest: "sha256:" + "b".repeat(64)}], Array.from({length: 65}, (_, i) => ({...resource, instanceId: "node." + i})),
    [{instanceId: "node.data", kind: "asset-reference", reference: {kind: "resource", id: "source.1", label: "private label"}}]]) {
    assert.throws(() => result({...system, resources}, req));
  }
  const huge = Array.from({length: 64}, (_, i) => ({instanceId: "node." + i + "a".repeat(145), kind: "model-record", modelRecordId: "m".repeat(159), modelRevisionDigest: hash}));
  assert.throws(() => result({...system, resources: huge}, req));
});
test("saved Asset reference semantics and existing200/128 bounds remain compatible", () => {
  const req = request({kind: "system", systemId, revisionId});
  for (const reference of [{kind: "resource", id: "r".repeat(200), version: "v".repeat(128)},
    {kind: "resource", id: "resource with spaces", version: "legacy version"}]) {
    const original = readHeadlessAssetReference(reference);
    const resource = {instanceId: "i".repeat(200), kind: "asset-reference", reference: original};
    assert.deepEqual(result({...system, resources: [resource]}, req).resources, [resource]);
  }
  for (const reference of [{kind: "resource", id: "r".repeat(201)}, {kind: "resource", id: "resource.1", version: "v".repeat(129)}]) {
    assert.throws(() => result({...system, resources: [{instanceId: "node.1", kind: "asset-reference", reference}]}, req));
  }
});
