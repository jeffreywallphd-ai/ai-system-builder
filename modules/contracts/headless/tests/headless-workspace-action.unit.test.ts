import assert from "node:assert/strict";
import {test} from "node:test";

import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, readHeadlessWorkspaceActionIntent} from "..";

const hostIncarnationId = "c63d920a-1a57-4c6b-8da0-e0b5a8e884c6";
const displacedHostId = "be62b6f7-05d8-4e95-86c8-6de866999e52";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const scope = {hostIncarnationId, workspaceId: "fixture-workspace", idempotencyKey: "cf6479d8-e0f7-405a-9643-f1d97da5246e"};
const request = (input: unknown) => ({version, operation: "workspaces.prepare-action", input});
const invalid = {ok: false, code: "headless.invalid-request"};

test("workspace action intent accepts one exact create or selection and detaches its input", () => {
  const create = {...scope, kind: "create", displayName: "Research", includeSystemFoundationAssets: true};
  const selected = {...scope, kind: "select", targetWorkspaceId: "another-workspace"};
  for (const input of [create, selected]) {
    const result = readHeadlessWorkspaceActionIntent(request(input), hostIncarnationId);
    assert.ok(result.ok);
    assert.deepEqual(result.request, request(input));
    assert.notEqual(result.request.input, input);
    assert.ok(Object.isFrozen(result.request) && Object.isFrozen(result.request.input));
  }
  assert.deepEqual(readHeadlessWorkspaceActionIntent(request({...create, hostIncarnationId: displacedHostId}), hostIncarnationId),
    {ok: false, code: "headless.host-changed"});
});

test("workspace action intent rejects mixed effects, implicit Foundation, and caller authority", () => {
  const create = {...scope, kind: "create", displayName: "Research", includeSystemFoundationAssets: true};
  const selected = {...scope, kind: "select", targetWorkspaceId: "another-workspace"};
  for (const input of [{...create, selectAfterCreate: true}, {...create, organizationId: "foreign-tenant"},
    {...create, approval: true}, {...create, includeSystemFoundationAssets: undefined}, {...create, packPath: "synthetic"},
    {...create, idempotencyKey: "unknown"}, {...selected, kind: "archive"}, {...selected, displayName: "Synthetic"},
    {...selected, targetWorkspaceId: "secret-fixture"}]) {
    assert.deepEqual(readHeadlessWorkspaceActionIntent(request(input), hostIncarnationId), invalid);
  }
  let reads = 0;
  const activeField = {...create, get displayName() {reads++; return "Research";}};
  assert.deepEqual(readHeadlessWorkspaceActionIntent(request(activeField), hostIncarnationId), invalid);
  assert.equal(reads, 0);
});
