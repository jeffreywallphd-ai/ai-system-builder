import assert from "node:assert/strict";
import {resolve} from "node:path";
import test from "node:test";
import {HEADLESS_TRAINING_RESOURCE_SETTING_KEYS, HEADLESS_TRAINING_RESOURCE_SETTINGS as keys,
  type ApplicationSettingValue} from "../../../../contracts/settings";
import {composeDesktopHeadlessTrainingResources} from "../composeDesktopHeadlessTraining";

const GiB = 1024 ** 3;
const rootDirectory = resolve("synthetic-unused-resource-root");
const observations = () => ({totalMemoryBytes: 16 * GiB, availableDiskBytes: 10 * GiB});

test("one original resource snapshot supplies the same explicit consent and worker ceilings", async () => {
  let reads = 0, probes = 0, release!: () => void;
  const wait = new Promise<void>(r => release = r);
  const values: ApplicationSettingValue[] = [{key: keys.memoryMiB, configured: true, value: 4096},
    {key: keys.durationMinutes, configured: true, value: 10}];
  const settings = {async readValues(input: {keys?: string[]}) {
    assert.equal(this, settings); assert.deepEqual(input.keys, [...HEADLESS_TRAINING_RESOURCE_SETTING_KEYS]); reads++; return values;
  }};
  const options = {settings, rootDirectory, async observe() {assert.equal(this, options); probes++; await wait; return observations();}};
  const get = composeDesktopHeadlessTrainingResources(options);
  assert.equal(reads + probes, 0);
  settings.readValues = async () => assert.fail("Original settings method must remain captured.");
  options.observe = async () => assert.fail("Original observation must remain captured.");
  const first = get(); assert.equal(first, get());
  // Wait for the settings snapshot while the original disk observation is held.
  for (let n = 0; n < 5; n++) await Promise.resolve();
  values[0].value = 1; release();
  const result = await first; assert.ok(result);
  assert.equal(reads, 1); assert.equal(probes, 1); assert.equal(get(), first);
  assert.equal(result.policy.memoryBytes, 4 * GiB);
  assert.equal(result.policy.maximumDurationSeconds, 600);
  assert.equal(result.workerProfile.processMemoryBytes, result.policy.memoryBytes);
  assert.equal(result.workerProfile.jobMemoryBytes, result.policy.memoryBytes);
  assert.equal(result.workerProfile.maximumDurationMs, result.policy.maximumDurationSeconds * 1000);
  assert.equal(result.workerProfile.maximumActiveProcesses, 4);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.policy) && Object.isFrozen(result.workerProfile));
});

test("automatic values remain finite and edited preferences require another app lifetime", async () => {
  const values: ApplicationSettingValue[] = [];
  const options = {settings: {async readValues() {return values;}}, rootDirectory, async observe() {return observations();}};
  const get = composeDesktopHeadlessTrainingResources(options), original = await get(); assert.ok(original);
  assert.equal(original.policy.memoryBytes, 8 * GiB); assert.equal(original.policy.maximumDurationSeconds, 3600);
  values.push({key: keys.memoryMiB, configured: true, value: 2048});
  assert.equal(await get(), original);
  const restarted = await composeDesktopHeadlessTrainingResources(options)(); assert.ok(restarted);
  assert.equal(restarted.policy.memoryBytes, 2 * GiB); assert.notEqual(restarted.policy.policyDigest, original.policy.policyDigest);
});

for (const variant of ["settings-error", "probe-error", "bad-memory", "bad-disk", "low-disk", "excess-setting"] as const)
test(variant + " keeps training unavailable without retrying the observation", async () => {
  let reads = 0, probes = 0;
  const get = composeDesktopHeadlessTrainingResources({rootDirectory,
    settings: {async readValues() {reads++; if (variant === "settings-error") throw Error("Private settings error");
      return variant === "excess-setting" ? [{key: keys.memoryMiB, configured: true, value: 999999999}] : [];}},
    async observe() {probes++; if (variant === "probe-error") throw Error("Private disk location");
      return {...observations(), ...(variant === "bad-memory" ? {totalMemoryBytes: NaN} : {}),
        ...(variant === "bad-disk" ? {availableDiskBytes: Infinity} : variant === "low-disk" ? {availableDiskBytes: 0} : {})};}});
  assert.equal(await get(), undefined); assert.equal(await get(), undefined);
  assert.equal(reads, 1); assert.equal(probes, 1);
});

test("active or malformed configuration cannot call settings or probes", async () => {
  let hooks = 0;
  const settings = {async readValues() {hooks++; return [];}};
  const observe = async () => {hooks++; return observations();};
  for (const options of [{settings, rootDirectory: "relative", observe}, {settings, rootDirectory, observe, unknown: true},
    {settings, rootDirectory, get observe() {hooks++; return observe;}}, new Proxy({}, {ownKeys() {hooks++; return [];}})])
    assert.equal(await composeDesktopHeadlessTrainingResources(options as never)(), undefined);
  assert.equal(hooks, 0);
});
