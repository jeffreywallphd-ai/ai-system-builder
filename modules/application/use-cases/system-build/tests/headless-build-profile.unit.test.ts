import assert from "node:assert/strict";
import test from "node:test";
import {ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES, ASSET_IMPLEMENTATION_TRUST_LEVELS} from "../../../../contracts/asset-implementation";
import {captureHeadlessSystemBuildProfile as capture} from "../headless-build-profile";

const profile = () => ({id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop",
  availableCapabilities: ["record.create"], permittedTrustLevels: ["system-trusted"], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"});
const message = /^Error: The trusted build profile is unavailable\.$/;

test("captures original values with independent frozen arrays while leaving caller configuration mutable", () => {
  const original = profile(), expected = structuredClone(original), options = {profile: original}, captured = capture(options);
  assert.deepEqual(captured, expected); assert.notStrictEqual(captured, original);
  assert.notStrictEqual(captured.availableCapabilities, original.availableCapabilities);
  assert.notStrictEqual(captured.permittedTrustLevels, original.permittedTrustLevels);
  assert.ok(Object.isFrozen(captured) && Object.isFrozen(captured.availableCapabilities) && Object.isFrozen(captured.permittedTrustLevels));
  original.deploymentProfile = "cloud-server"; original.availableCapabilities.push("network.request"); original.permittedTrustLevels.push("workspace-approved");
  options.profile = profile(); assert.deepEqual(captured, expected);
  assert.equal(Object.isFrozen(original), false); assert.equal(Object.isFrozen(original.availableCapabilities), false);
});
test("uses every original deployment/trust value without normalization or new policy levels", () => {
  for (const deploymentProfile of ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES) for (const level of ASSET_IMPLEMENTATION_TRUST_LEVELS) {
    const value = {...profile(), deploymentProfile, permittedTrustLevels: [level]}; assert.deepEqual(capture({profile: value}), value);
  }
  for (const runtimeAbiVersion of [undefined, "", "1.0.0"]) {
    const value = {...profile(), runtimeAbiVersion}, result = capture({profile: value});
    assert.equal(result.runtimeAbiVersion, runtimeAbiVersion);
  }
  const empty = {...profile(), availableCapabilities: [], permittedTrustLevels: []}; assert.deepEqual(capture({profile: empty}), empty);
});
test("rejects absent, inherited, hidden and accessor configuration without invoking getters or Proxy traps", () => {
  let calls = 0; const getter = () => {calls++; throw new Error("PRIVATE configuration");};
  const proxy = new Proxy({}, {getPrototypeOf: getter, ownKeys: getter, getOwnPropertyDescriptor: getter, get: getter});
  for (const options of [undefined, null, true, {}, {profile: null}, Object.create({profile: profile()}),
    Object.defineProperty({}, "profile", {value: profile()}), Object.defineProperty({}, "profile", {enumerable: true, get: getter}),
    proxy, {profile: proxy}, {profile: {...profile(), availableCapabilities: proxy}},
    {profile: Object.defineProperty(profile(), "label", {enumerable: true, get: getter})}]) assert.throws(() => capture(options), message);
  assert.equal(calls, 0);
});
test("rejects malformed, executable and unsupported policy data with a fixed non-disclosing failure", () => {
  const loop: Record<string, unknown> = {}; loop.loop = loop;
  for (const value of [{...profile(), deploymentProfile: "future-server"}, {...profile(), deploymentProfile: " CLOUD-SERVER "},
    {...profile(), permittedTrustLevels: ["unreviewed"]}, {...profile(), permittedTrustLevels: ["SYSTEM-TRUSTED"]},
    {...profile(), availableCapabilities: [() => "execute"]}, {...profile(), availableCapabilities: [null]},
    {...profile(), availableCapabilities: loop}, {...profile(), toolchainProfile: "PRIVATE\nvalue"},
    {...profile(), label: ""}, {...profile(), hostApiVersion: undefined}, {...profile(), runtimeAbiVersion: 1},
    {...profile(), execute: () => {}}, {...profile(), secret: "PRIVATE"}, Object.create(profile()),
    {...profile(), availableCapabilities: Array.from({length: 1025}, () => "capability")},
    {...profile(), availableCapabilities: Object.assign(["safe"], {hidden: true})}]) assert.throws(() => capture({profile: value}), message);
});
