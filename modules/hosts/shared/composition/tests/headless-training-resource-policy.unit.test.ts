import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys, type ApplicationSettingValue} from "../../../../contracts/settings";
import {resolveHeadlessTrainingResourcePolicy} from "../resolveHeadlessTrainingResourcePolicy";
import {resolve} from "node:path";
import {createLocalApplicationSettingsAdapter, createInMemorySecretsAdapter} from "../../../../adapters/persistence/settings";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {UpdateSettingUseCase, ReadSettingsUseCase, ClearSettingUseCase} from "../../../../application/use-cases/settings";
import {HEADLESS_TRAINING_RESOURCE_SETTING_KEYS} from "../../../../contracts/settings";
import {readHeadlessTrainingResourcePolicy} from "../../../../contracts/headless";

const MiB = 1024 ** 2, GiB = 1024 ** 3;
const resources = () => ({totalMemoryBytes: 16 * GiB, availableDiskBytes: 10 * GiB});
const setting = (key: string, value: number): ApplicationSettingValue => ({key, configured: true, value});
test("original settings owners persist, authorize and clear the four limits before policy resolution", async () => {
  const settings = createLocalApplicationSettingsAdapter({filePath: resolve("synthetic-unused-settings.json"),
    documents: createInMemoryStructuredDocumentStore()});
  const secrets = createInMemorySecretsAdapter(); let allowed = true, authorizations = 0;
  const authorization = {async authorizeSettingMutation() {authorizations++; assert.equal(allowed, true);}};
  const update = new UpdateSettingUseCase({settings, secrets, authorization});
  const read = new ReadSettingsUseCase({settings, secrets});
  const clear = new ClearSettingUseCase({settings, secrets, authorization});
  const query = {keys: [...HEADLESS_TRAINING_RESOURCE_SETTING_KEYS]};
  await update.execute({key: keys.memoryMiB, value: 4096});
  const values = await read.execute(query); assert.equal(values.length, 4);
  const policy = resolveHeadlessTrainingResourcePolicy({settings: values, resources: resources()});
  assert.equal(policy.kind, "ready"); if (policy.kind === "ready") assert.equal(policy.policy.memoryBytes, 4 * GiB);
  allowed = false; await assert.rejects(() => update.execute({key: keys.memoryMiB, value: 2048}));
  assert.deepEqual(await read.execute(query), values);
  allowed = true; await assert.rejects(() => update.execute({key: keys.memoryMiB, value: -1}));
  assert.deepEqual(await read.execute(query), values);
  await clear.execute({key: keys.memoryMiB});
  const reset = resolveHeadlessTrainingResourcePolicy({settings: await read.execute(query), resources: resources()});
  assert.equal(reset.kind, "ready"); if (reset.kind === "ready") assert.equal(reset.policy.memoryBytes, 8 * GiB);
  assert.equal(authorizations, 4);
});
test("automatic limits use bounded observed RAM and disk shares without reserving or probing resources", () => {
  const input = {settings: [] as ApplicationSettingValue[], resources: resources()};
  const value = resolveHeadlessTrainingResourcePolicy(input); assert.equal(value.kind, "ready"); if (value.kind !== "ready") return;
  assert.equal(value.policy.memoryBytes, 8 * GiB); assert.equal(value.policy.minimumFreeDiskBytes, GiB);
  assert.equal(value.policy.maximumModelBytes, 2304 * MiB); assert.equal(value.policy.maximumResultBytes, 2304 * MiB);
  assert.equal(value.policy.maximumDurationSeconds, 3600); assert.match(value.policy.policyDigest, /^sha256:[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(value) && Object.isFrozen(value.policy));
  assert.deepEqual(readHeadlessTrainingResourcePolicy(value.policy), value.policy);
  input.resources.totalMemoryBytes = 4 * GiB; input.settings.push(setting(keys.memoryMiB, 1024));
  assert.equal(value.policy.memoryBytes, 8 * GiB);
});
test("small and large hosts get bounded defaults; zero is automatic and explicit values remain exact", () => {
  for (const [ram, expected] of [[4, 2], [8, 4], [64, 8]]) {
    const value = resolveHeadlessTrainingResourcePolicy({settings: [setting(keys.memoryMiB, 0)],
      resources: {...resources(), totalMemoryBytes: ram * GiB}}); assert.equal(value.kind, "ready");
    if (value.kind === "ready") assert.equal(value.policy.memoryBytes, expected * GiB);
  }
  const input = {settings: [setting(keys.memoryMiB, 4096), setting(keys.modelCopyMiB, 3072), setting(keys.resultMiB, 1024), setting(keys.durationMinutes, 15)], resources: resources()};
  const value = resolveHeadlessTrainingResourcePolicy(input); assert.equal(value.kind, "ready"); if (value.kind !== "ready") return;
  assert.equal(value.policy.memoryBytes, 4 * GiB); assert.equal(value.policy.maximumModelBytes, 3 * GiB);
  assert.equal(value.policy.maximumResultBytes, GiB); assert.equal(value.policy.maximumDurationSeconds, 900);
  assert.deepEqual(resolveHeadlessTrainingResourcePolicy(input), value);
  input.settings[0].value = 2048;
  const changed = resolveHeadlessTrainingResourcePolicy(input); assert.equal(changed.kind, "ready");
  if (changed.kind === "ready") assert.notEqual(changed.policy.policyDigest, value.policy.policyDigest);
});
test("low disk returns the amount to free and an oversized RAM setting returns the machine limit", () => {
  assert.deepEqual(resolveHeadlessTrainingResourcePolicy({settings: [], resources: {totalMemoryBytes: 8 * GiB, availableDiskBytes: 0}}),
    {kind: "unavailable", reason: "insufficient-disk", additionalDiskBytes: 516 * MiB});
  assert.deepEqual(resolveHeadlessTrainingResourcePolicy({settings: [setting(keys.memoryMiB, 8193)], resources: {...resources(), totalMemoryBytes: 8 * GiB}}),
    {kind: "unavailable", reason: "memory-limit-exceeds-system", maximumMemoryMiB: 8192});
});
for (const bad of [
  [setting(keys.memoryMiB, -1)], [setting(keys.durationMinutes, 1441)], [setting(keys.memoryMiB, 1), setting(keys.memoryMiB, 2)],
  [setting("unknown", 1)], [{key: keys.memoryMiB, configured: true}], [{key: keys.memoryMiB, configured: true, value: "4096"}],
  [{key: keys.memoryMiB, configured: true, value: 1, masked: true}],
] as unknown as ApplicationSettingValue[][]) test("invalid saved limits remain unavailable without default fallback", () => {
  assert.deepEqual(resolveHeadlessTrainingResourcePolicy({settings: bad, resources: resources()}), {kind: "unavailable", reason: "invalid-settings"});
});
test("active settings, array entries and resource observations are never evaluated", () => {
  let getters = 0; const active = {key: keys.memoryMiB, configured: true, get value() {getters++; return 1;}};
  assert.equal(resolveHeadlessTrainingResourcePolicy({settings: [active], resources: resources()}).kind, "unavailable");
  const list: ApplicationSettingValue[] = [setting(keys.memoryMiB, 1)]; Object.defineProperty(list, "0", {get() {getters++; return active;}});
  assert.equal(resolveHeadlessTrainingResourcePolicy({settings: list, resources: resources()}).kind, "unavailable");
  assert.equal(resolveHeadlessTrainingResourcePolicy({settings: [], resources: {get totalMemoryBytes() {getters++; return GiB;}, availableDiskBytes: GiB}}).kind, "unavailable");
  assert.equal(resolveHeadlessTrainingResourcePolicy(new Proxy({}, {get() {getters++;}}) as never).kind, "unavailable");
  assert.equal(getters, 0);
});
test("invalid observations do not produce a permissive policy", () => {
  for (const observed of [{totalMemoryBytes: NaN, availableDiskBytes: GiB}, {totalMemoryBytes: 0, availableDiskBytes: GiB},
    {totalMemoryBytes: 8 * GiB, availableDiskBytes: -1}])
    assert.deepEqual(resolveHeadlessTrainingResourcePolicy({settings: [], resources: observed}), {kind: "unavailable", reason: "invalid-observations"});
});
