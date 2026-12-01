import assert from "node:assert/strict";
import test from "node:test";
import type {Request} from "express";
import {createFixture} from "../../../../application/use-cases/asset-authoring/tests/asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../../../application/use-cases/asset-authoring";
import {registerAssetAuthoringApiRoutes, type RegisterAssetAuthoringApiRoutesDependencies} from "../asset-authoring/registerAssetAuthoringApiRoutes";
import {setExpressAuthContext} from "../security/expressAuthContext";
import {resolveApiRoutePolicy} from "../security/apiRouteSecurityPolicy";

const route = "/api/asset-authoring/workspaces/:workspaceId/derived-customizations/:customizationId/view";
function setup(read?: RegisterAssetAuthoringApiRoutesDependencies["readDerivedCustomizationView"]) {
  const handlers = new Map<string, (...args: any[]) => any>();
  registerAssetAuthoringApiRoutes({app: {get(path, handler) {handlers.set(path, handler);}, post() {}, patch() {}}, readDerivedCustomizationView: read});
  return async (request: any, authenticated = true) => {
    if (authenticated) setExpressAuthContext(request as Request, {authenticated: true, authMethod: "oidc-bearer",
      principal: {principalId: "fixture-principal", kind: "user", displayName: "Fixture principal", roles: [], scopes: ["asset:read"]}});
    let status = 0, body: any;
    const response = {status(value: number) {status = value; return response;}, json(value: unknown) {body = value;}};
    await handlers.get(route)!(request, response); return {status, body};
  };
}

test("private HTTP reads require asset scope and preserve actual exact saved app contents", async () => {
  assert.deepEqual(resolveApiRoutePolicy("GET", route), {public: false, scopes: ["asset:read"]});
  const f = await createFixture();
  const saved = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef,
    semanticPatch: {"display-name": "HTTP saved draft"}, actorId: "fixture-author"});
  assert.equal(saved.kind, "success"); if (saved.kind !== "success") throw new Error("Fixture save failed.");
  const reader = new ReadAssetDerivedCustomizationDraftViewUseCase({workspaceAccess: {async authorize() {}},
    customizations: f.constructorOptions.customizations, targets: f.targets, artifacts: f.artifacts});
  const read = setup(reader.execute.bind(reader));
  const request = () => ({params: {workspaceId: f.workspaceA, customizationId: saved.value.customizationId},
    query: {expectedRevision: String(saved.value.revision)}});
  const result = await read(request());
  assert.equal(result.status, 200); assert.equal(result.body.value.record.status, "draft");
  assert.equal(result.body.value.semanticDefinition.displayName, "HTTP saved draft");
  assert.ok(result.body.value.resources.some((file: {content: string}) => file.content.includes("export")));
  assert.equal((await read({...request(), query: {expectedRevision: String(saved.value.revision + 1)}})).status, 404);
});

test("HTTP rejects unauthenticated/malformed requests before reads and hides private failures", async () => {
  let calls = 0; const read = setup(async () => {calls++; throw new Error("Private provider source detail");});
  const request = () => ({params: {workspaceId: "workspace-a", customizationId: "customization.saved"}, query: {expectedRevision: "1"}});
  assert.equal((await read(request(), false)).status, 403);
  for (const expectedRevision of ["01", "1.0", "0", "-1", "9007199254740992", ["1"]])
    assert.equal((await read({...request(), query: {expectedRevision}})).status, 400);
  assert.equal((await read({...request(), query: {expectedRevision: "1", actorId: "spoof"}})).status, 400);
  assert.equal(calls, 0);
  const failed = await read(request()); assert.equal(failed.status, 503);
  assert.equal(JSON.stringify(failed).includes("Private provider"), false);
  assert.equal((await setup()(request())).status, 503);
});
