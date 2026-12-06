import assert from "node:assert/strict";
import {it} from "node:test";
import {createOrganizationId, type OrganizationRequestContext} from "../../../../contracts/organization";
import type {AuthorizationRequest} from "../../../../contracts/security";
import {ASSISTANT_DEFAULT_MODEL_SETTING as key, ASSISTANT_PROVIDER_KEY_SETTINGS} from "../../../../contracts/settings";
import type {OrganizationAssistantPreferencesPort} from "../../../ports/settings";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalApplicationSettingsAdapter, createStructuredOrganizationAssistantPreferencesAdapter} from "../../../../adapters/persistence/settings";
import {ManageOrganizationAssistantSettingsService} from "../manage-organization-assistant-settings.service";

const a = createOrganizationId("org-assistant-a"), b = createOrganizationId("org-assistant-b");
const value = {provider: "openai" as const, modelId: "synthetic-model"};
const now = "2026-12-06T13:00:00.000Z";

function fixture() {
  const original: OrganizationRequestContext = {organizationId: a, principalId: "principal-a", requestId: "request-a", correlationId: "correlation-a"};
  let context: OrganizationRequestContext | undefined = {...original};
  const documents = createInMemoryStructuredDocumentStore(() => now);
  const legacy = createLocalApplicationSettingsAdapter({filePath: "unused-settings.json", documents});
  const preferences = createStructuredOrganizationAssistantPreferencesAdapter(documents, () => now);
  const calls: string[] = [], permissions: AuthorizationRequest[] = [];
  let duringAuthorization = () => {}, duringRead = () => {}, deny = false;
  const guardedPreferences: OrganizationAssistantPreferencesPort = {
    async readDefault(id) {calls.push(`read:${id}`); const result = await preferences.readDefault(id); duringRead(); return result;},
    async writeDefault(request) {calls.push(`write:${request.organizationId}`); return preferences.writeDefault(request);},
  };
  const settings = new ManageOrganizationAssistantSettingsService({legacy, preferences: guardedPreferences,
    organizationContext: {getCurrentOrganizationContext: () => context}, authorizer: {async execute(request) {
      permissions.push(request); if (deny) throw new Error("synthetic denied policy"); duringAuthorization();
    }}});
  return {settings, legacy, preferences, original, calls, permissions,
    change(next: OrganizationRequestContext | undefined) {context = next;},
    authorization(callback: () => void) {duringAuthorization = callback;}, read(callback: () => void) {duringRead = callback;},
    deny() {deny = true;},
  };
}

it("isolates assistant defaults, ignores old global values and preserves unrelated original settings", async () => {
  const f = fixture();
  await f.legacy.updateValue({key, value: {provider: "gemini", modelId: "old-global"}});
  await f.legacy.updateValue({key: "huggingface.defaultNamespace", value: "synthetic-team"});
  assert.equal((await f.settings.readValues({keys: [key]}))[0].configured, false);
  await f.settings.updateValue({key: ` ${key} `, value});
  assert.deepEqual((await f.settings.readValues({keys: [key]}))[0].value, value);
  f.change({...f.original, organizationId: b});
  assert.equal((await f.settings.readValues({keys: [key]}))[0].configured, false);
  await f.settings.updateValue({key, value: {provider: "anthropic", modelId: "other-model"}});
  f.change({...f.original});
  await f.settings.clearValue({key});
  assert.deepEqual(await f.preferences.readDefault(a), {});
  assert.equal((await f.preferences.readDefault(b)).selection?.provider, "anthropic");
  const legacy = (await f.settings.readValues({keys: ["huggingface.defaultNamespace"]}))[0];
  assert.equal(legacy.value, "synthetic-team");
  assert.equal((await f.settings.listDefinitions()).filter(definition => definition.category === "assistant").length, 4);
});

it("keeps keys and unknown assistant preferences out of ordinary metadata persistence", async () => {
  const f = fixture();
  for (const secretKey of [...Object.values(ASSISTANT_PROVIDER_KEY_SETTINGS), "assistant.unknown.apiKey"]) {
    await assert.rejects(f.settings.updateValue({key: ` ${secretKey} `, value: "synthetic-forbidden"}));
    await assert.rejects(f.settings.clearValue({key: secretKey}));
  }
  await assert.rejects(f.settings.updateValue({key, value: {...value, apiKey: "synthetic-forbidden"}}));
  assert.deepEqual(f.calls, []);
  const rows = await f.settings.readValues({category: "assistant"});
  assert.equal(rows.length, 4); assert.equal(JSON.stringify(rows).includes("synthetic-forbidden"), false);
  assert.ok(rows.filter(row => row.key !== key).every(row => !row.configured && row.value === undefined));
});

it("uses original settings permissions and roles rather than granting credential or provider execution", async () => {
  const f = fixture();
  await f.settings.updateValue({key, value}); await f.settings.readValues({keys: [key]}); await f.settings.clearValue({key});
  assert.deepEqual(f.permissions.map(request => request.requiredScopes), [["settings:write"], ["settings:read"], ["settings:write"]]);
  assert.deepEqual(f.permissions[0].requiredOrganizationRoles, ["owner", "admin", "operator"]);
  assert.ok(f.permissions.every(request => request.resource?.id === key && request.resource.organizationId === a && request.resource.requiresOrganizationOwnership));
  f.deny(); const previous = f.calls.length;
  await assert.rejects(f.settings.updateValue({key, value}), /denied policy/);
  await assert.rejects(f.settings.clearValue({key}), /denied policy/);
  assert.equal(f.calls.length, previous);
});

it("refuses missing and shifted authority before metadata access, including queued helper continuations", async () => {
  const missing = fixture(); missing.change(undefined);
  await assert.rejects(missing.settings.readValues({category: "assistant"}));
  await assert.rejects(missing.settings.updateValue({key, value}));
  assert.deepEqual(missing.calls, []);
  for (const action of ["read", "write", "clear"] as const) {
    const f = fixture();
    const change = () => f.change({...f.original, organizationId: b});
    f.authorization(() => action === "read" ? queueMicrotask(change) : queueMicrotask(() => queueMicrotask(change)));
    const pending = action === "read" ? f.settings.readValues({keys: [key]})
      : action === "write" ? f.settings.updateValue({key, value}) : f.settings.clearValue({key});
    await assert.rejects(pending, /no longer current/);
    assert.deepEqual(f.calls, [], action);
  }
});

it("withholds a preference read after actor, request or organization changes during storage", async () => {
  for (const field of ["organizationId", "principalId", "requestId", "correlationId"] as const) {
    const f = fixture(); await f.preferences.writeDefault({organizationId: a, selection: value, assertCurrent() {}});
    f.read(() => f.change({...f.original, [field]: field === "organizationId" ? b : "changed"}));
    await assert.rejects(f.settings.readValues({keys: [key]}), /no longer current/);
    assert.deepEqual(f.calls, [`read:${a}`]);
  }
});
