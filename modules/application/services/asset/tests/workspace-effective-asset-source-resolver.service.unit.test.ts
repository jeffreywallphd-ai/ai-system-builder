import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {readSystemFoundationManifest} from "../../asset-packs/system-packs";
import {SYSTEM_FOUNDATION_PACK_VERSION, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../asset-packs/system-packs/system-foundation-pack.constants";
import {WorkspaceEffectiveAssetSourceResolver} from "../workspace-effective-asset-source-resolver.service";

const workspaceId = createWorkspaceId("workspace.provenance-test");
function card(version = SYSTEM_FOUNDATION_CURRENT_PACK_VERSION) {
  const manifest = readSystemFoundationManifest(version); assert.ok(manifest);
  return {definitionRef: manifest.assets[0].definitionRef, sourcePackId: "system.foundation", sourcePackVersion: version,
    sourceKind: "system", sourceLayer: "system-default", trustStatus: "system-trusted", systemDefault: true};
}

test("both policy-supported Foundation versions retain system-activated source classification", async () => {
  const owner = new WorkspaceEffectiveAssetSourceResolver({});
  for (const version of [SYSTEM_FOUNDATION_PACK_VERSION, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION]) {
    const original = card(version); const result = await owner.resolve(workspaceId, original);
    assert.deepEqual(result, {effectiveSourceKind: "system-activated", targetWorkspaceId: workspaceId, assetReference: original.definitionRef});
  }
});

test("unknown versions and every invalid original source or trust flag retain the old fallback", async () => {
  const owner = new WorkspaceEffectiveAssetSourceResolver({});
  for (const change of [{sourcePackVersion: "2.0.0"}, {sourcePackVersion: "future"}, {sourcePackVersion: undefined},
    {sourcePackId: "other"}, {sourceKind: "user"}, {sourceLayer: "workspace"}, {trustStatus: "unverified"}, {systemDefault: false}]) {
    const original = {...card(), ...change};
    assert.deepEqual(await owner.resolve(workspaceId, original), {effectiveSourceKind: "workspace-local", targetWorkspaceId: workspaceId, assetReference: original.definitionRef});
  }
});
