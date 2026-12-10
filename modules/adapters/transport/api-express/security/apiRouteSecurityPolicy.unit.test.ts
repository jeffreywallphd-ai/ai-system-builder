import assert from "node:assert/strict";
import {test} from "node:test";
import {resolveApiRoutePolicy} from "./apiRouteSecurityPolicy";
import {FRONTIER_ASSISTANT_API_PATH} from "../../../../contracts/api";

test("assistant route requires original workspace and provider-use scopes and never makes unknown API routes public", () => {
  const policy = resolveApiRoutePolicy("POST", FRONTIER_ASSISTANT_API_PATH);
  assert.equal(policy.public, false); assert.deepEqual(policy.scopes, ["workspace:read", "provider-credential:use"]);
  for (const [method, path] of [["GET", FRONTIER_ASSISTANT_API_PATH], ["POST", FRONTIER_ASSISTANT_API_PATH + "/foreign"]]) {
    const unknown = resolveApiRoutePolicy(method, path); assert.equal(unknown.public, false); assert.equal(unknown.deny, true);
  }
});
