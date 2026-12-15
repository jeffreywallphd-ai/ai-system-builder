import assert from "node:assert/strict";
import {test} from "node:test";
import {resolveApiRoutePolicy} from "./apiRouteSecurityPolicy";
import {FRONTIER_ASSISTANT_API_PATH} from "../../../../contracts/api";
import {MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH} from "../../../../contracts/headless";

test("image task control has exact authenticated Model write policy without publishing adjacent routes",()=>{
  assert.deepEqual(resolveApiRoutePolicy("POST",MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH),{public:false,scopes:["workspace:read","model:read","model:write"]});
  for(const [method,path]of [["GET",MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH],["POST",MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH+"/"],
    ["POST",MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH+"/other"]])assert.equal(resolveApiRoutePolicy(method,path).deny,true);
});

test("assistant route requires original workspace and provider-use scopes and never makes unknown API routes public", () => {
  const policy = resolveApiRoutePolicy("POST", FRONTIER_ASSISTANT_API_PATH);
  assert.equal(policy.public, false); assert.deepEqual(policy.scopes, ["workspace:read", "provider-credential:use"]);
  for (const [method, path] of [["GET", FRONTIER_ASSISTANT_API_PATH], ["POST", FRONTIER_ASSISTANT_API_PATH + "/foreign"]]) {
    const unknown = resolveApiRoutePolicy(method, path); assert.equal(unknown.public, false); assert.equal(unknown.deny, true);
  }
});
