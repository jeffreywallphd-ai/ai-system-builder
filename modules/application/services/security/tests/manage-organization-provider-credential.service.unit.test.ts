import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createOrganizationId, type OrganizationRequestContext } from "../../../../contracts/organization";
import { ASSISTANT_PROVIDERS, ASSISTANT_PROVIDER_KEY_SETTINGS } from "../../../../contracts/settings";
import type { AuthorizationRequest } from "../../../../contracts/security";
import type { ProviderCredentialStorePort } from "../../../ports/security";
import {
  createProviderCredentialApplicationSecretsAdapter,
  ManageOrganizationProviderCredentialService,
} from "../manage-organization-provider-credential.service";

const orgA = createOrganizationId("org-a");
const orgB = createOrganizationId("org-b");
const now = "2026-07-27T01:00:00.000Z";

function fixture() {
  let activeOrganizationId = orgA;
  const records = new Map<string, Awaited<ReturnType<ProviderCredentialStorePort["readProviderCredential"]>>>();
  const authorizations: AuthorizationRequest[] = [];
  const store: ProviderCredentialStorePort = {
    async readProviderCredential(request) {
      return records.get(`${request.organizationId}:${request.provider}`);
    },
    async writeProviderCredential(record) {
      records.set(`${record.organizationId}:${record.provider}`, record);
    },
    async deleteProviderCredential(request) {
      records.delete(`${request.organizationId}:${request.provider}`);
    },
  };
  const service = new ManageOrganizationProviderCredentialService({
    organizationContext: {
      getCurrentOrganizationContext: () => ({
        organizationId: activeOrganizationId,
        principalId: "principal-a",
        requestId: "request-a",
      }),
    },
    authorizer: {
      async execute(request) {
        authorizations.push(request);
      },
    },
    credentials: store,
    now: () => now,
  });
  return {
    service,
    authorizations,
    selectOrganization(organizationId: typeof orgA) {
      activeOrganizationId = organizationId;
    },
  };
}

describe("ManageOrganizationProviderCredentialService", () => {
  it("isolates credentials by the authenticated organization and never returns a raw secret in status", async () => {
    const test = fixture();
    await test.service.setCredential("huggingface", "hf_org_a_secret_1234");

    assert.deepEqual(await test.service.getStatus("huggingface"), {
      configured: true,
      maskedToken: "****1234",
    });
    assert.equal(
      JSON.stringify(await test.service.getStatus("huggingface")).includes("hf_org_a_secret"),
      false,
    );

    test.selectOrganization(orgB);
    assert.deepEqual(await test.service.getStatus("huggingface"), { configured: false });
    test.selectOrganization(orgA);
    assert.equal(
      await test.service.resolveCredentialForUse("huggingface"),
      "hf_org_a_secret_1234",
    );
  });

  it("authorizes status, write, use, and delete with credential-specific scopes and resources", async () => {
    const test = fixture();
    await test.service.setCredential("huggingface", "hf_secret");
    await test.service.getStatus("huggingface");
    await test.service.resolveCredentialForUse("huggingface");
    await test.service.clearCredential("huggingface");

    assert.deepEqual(
      test.authorizations.map((request) => request.requiredScopes[0]),
      [
        "provider-credential:write",
        "provider-credential:read",
        "provider-credential:use",
        "provider-credential:write",
      ],
    );
    assert.ok(test.authorizations.every((request) =>
      request.resource?.kind === "provider-credential" &&
      request.resource.organizationId === orgA &&
      request.resource.requiresOrganizationOwnership === true));
  });

  it("backs the managed settings secret without introducing a second global secret slot", async () => {
    const test = fixture();
    const secrets = createProviderCredentialApplicationSecretsAdapter(test.service);
    await secrets.setSecret("huggingface.token", "hf_settings_5678");
    assert.equal(await secrets.hasSecret("huggingface.token"), true);
    assert.equal(await secrets.getSecret("huggingface.token"), "hf_settings_5678");
    await secrets.clearSecret("huggingface.token");
    assert.equal(await secrets.hasSecret("huggingface.token"), false);
    for (const key of Object.values(ASSISTANT_PROVIDER_KEY_SETTINGS)) {
      await assert.rejects(secrets.setSecret(key, "synthetic-only"), /Unsupported managed/);
      await assert.rejects(secrets.getSecret(key), /Unsupported managed/);
      await assert.rejects(secrets.hasSecret(key), /Unsupported managed/);
      await assert.rejects(secrets.clearSecret(key), /Unsupported managed/);
    }
  });

  it("fails closed when no managed organization context is active", async () => {
    const service = new ManageOrganizationProviderCredentialService({
      organizationContext: { getCurrentOrganizationContext: () => undefined },
      authorizer: { execute: async () => undefined },
      credentials: {
        readProviderCredential: async () => undefined,
        writeProviderCredential: async () => undefined,
        deleteProviderCredential: async () => undefined,
      },
    });
    await assert.rejects(
      () => service.getStatus("huggingface"),
      /Managed provider credential context is required/,
    );
  });
});

function guardedFixture() {
  const original: OrganizationRequestContext = {organizationId: orgA, principalId: "principal-a", requestId: "request-a", correlationId: "correlation-a"};
  let context: OrganizationRequestContext | undefined = {...original};
  const records = new Map<string, {organizationId: typeof orgA; provider: "huggingface" | typeof ASSISTANT_PROVIDERS[number]; secret: string; updatedAt: string}>();
  const calls: string[] = [], authorizations: AuthorizationRequest[] = [];
  let afterAuthorization = () => {}, afterStorage = () => {};
  const service = new ManageOrganizationProviderCredentialService({
    organizationContext: {getCurrentOrganizationContext: () => context},
    authorizer: {async execute(request) {authorizations.push(request); afterAuthorization();}},
    credentials: {
      async readProviderCredential(request) {calls.push(`read:${request.organizationId}`); const value = records.get(`${request.organizationId}:${request.provider}`); afterStorage(); return value;},
      async writeProviderCredential(record) {calls.push(`write:${record.organizationId}`); records.set(`${record.organizationId}:${record.provider}`, record); afterStorage();},
      async deleteProviderCredential(request) {calls.push(`delete:${request.organizationId}`); records.delete(`${request.organizationId}:${request.provider}`); afterStorage();},
    }, now: () => now,
  });
  return {service, original, records, calls, authorizations,
    change(value: OrganizationRequestContext | undefined) {context = value;},
    changeMutableOriginal() {if (context) Object.assign(context, {organizationId: orgB});},
    duringAuthorization(callback: () => void) {afterAuthorization = callback;},
    duringStorage(callback: () => void) {afterStorage = callback;},
  };
}

describe("organization assistant credential authority", () => {
  it("captures an explicit provider allowlist without inheriting later configuration changes", async () => {
    const fixture = guardedFixture();
    const providers: (typeof ASSISTANT_PROVIDERS[number])[] = ["openai"];
    const facade = createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers});
    providers[0] = "gemini";
    await facade.setSecret(ASSISTANT_PROVIDER_KEY_SETTINGS.openai, "synthetic-only");
    await assert.rejects(facade.setSecret(ASSISTANT_PROVIDER_KEY_SETTINGS.gemini, "synthetic-other"), /Unsupported managed/);
    await assert.rejects(facade.getSecret("huggingface.token"), /Unsupported managed/);
    assert.equal(fixture.calls.length, 1);
    assert.throws(() => createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers: ["unknown" as never]}));
    assert.throws(() => createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers: ["openai", "openai"]}));
    assert.throws(() => createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers: []}));
  });
  it("reuses original read/write/use scopes and keeps assistant status constant for every provider", async () => {
    const fixture = guardedFixture(), facade = createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers: ASSISTANT_PROVIDERS});
    for (const provider of ASSISTANT_PROVIDERS) {
      const key = ASSISTANT_PROVIDER_KEY_SETTINGS[provider], secret = `synthetic-${provider}-private-tail`;
      assert.deepEqual(await fixture.service.setCredential(provider, secret), {configured: true, maskedToken: "********"});
      assert.deepEqual(await fixture.service.getStatus(provider), {configured: true, maskedToken: "********"});
      assert.equal(await facade.hasSecret(` ${key} `), true);
      assert.equal(await facade.getSecret(key), secret);
      fixture.change({...fixture.original, organizationId: orgB});
      assert.equal(await facade.hasSecret(key), false);
      assert.equal(await facade.getSecret(key), undefined);
      fixture.change({...fixture.original});
      await facade.clearSecret(key);
      assert.equal(await facade.hasSecret(key), false);
    }
    assert.ok(fixture.authorizations.every(request => request.resource?.kind === "provider-credential"
      && request.resource.requiresOrganizationOwnership === true && request.resource.id !== "huggingface"));
    assert.ok(fixture.authorizations.some(request => request.requiredScopes.includes("provider-credential:read")));
    assert.ok(fixture.authorizations.some(request => request.requiredScopes.includes("provider-credential:write")));
    assert.ok(fixture.authorizations.some(request => request.requiredScopes.includes("provider-credential:use")));
  });

  it("denies unknown providers, invalid assistant keys and settings before storage effects", async () => {
    const fixture = guardedFixture(), facade = createProviderCredentialApplicationSecretsAdapter(fixture.service, {providers: ASSISTANT_PROVIDERS});
    for (const provider of ASSISTANT_PROVIDERS) for (const value of ["", " ", "x\n", "x\u2028", "********", "x".repeat(2049)]) {
      await assert.rejects(fixture.service.setCredential(provider, value));
    }
    await assert.rejects(fixture.service.getStatus("unknown" as never));
    await assert.rejects(fixture.service.resolveCredentialForUse("unknown" as never));
    await assert.rejects(facade.setSecret("assistant.unknown.apiKey", "synthetic-only"));
    await assert.rejects(facade.getSecret("assistant.defaultModel"));
    assert.deepEqual(fixture.calls, []);
  });

  it("refuses changed or missing captured request identity after authorization and before any store call", async () => {
    for (const field of ["organizationId", "principalId", "requestId", "correlationId", "absent", "mutable"] as const) {
      for (const action of ["read", "use", "write", "delete"] as const) {
        const fixture = guardedFixture();
        fixture.duringAuthorization(() => {
          if (field === "absent") fixture.change(undefined);
          else if (field === "mutable") fixture.changeMutableOriginal();
          else fixture.change({...fixture.original, [field]: field === "organizationId" ? orgB : "changed"});
        });
        const pending = action === "read" ? fixture.service.getStatus("openai")
          : action === "use" ? fixture.service.resolveCredentialForUse("openai")
          : action === "write" ? fixture.service.setCredential("openai", "synthetic-only") : fixture.service.clearCredential("openai");
        await assert.rejects(pending, /no longer current/);
        assert.deepEqual(fixture.calls, [], `${field}/${action}`);
      }
    }
  });

  it("rechecks the public continuation after the authorization helper settles", async () => {
    for (const action of ["read", "use", "write", "delete"] as const) {
      const fixture = guardedFixture();
      fixture.duringAuthorization(() => queueMicrotask(() => queueMicrotask(() =>
        fixture.change({...fixture.original, organizationId: orgB}))));
      const pending = action === "read" ? fixture.service.getStatus("openai")
        : action === "use" ? fixture.service.resolveCredentialForUse("openai")
        : action === "write" ? fixture.service.setCredential("openai", "synthetic-only") : fixture.service.clearCredential("openai");
      await assert.rejects(pending, /no longer current/);
      assert.deepEqual(fixture.calls, [], `No store call after the helper's await boundary: ${action}`);
    }
  });

  it("suppresses stale reads and mutation replies without moving effects or retrying another organization", async () => {
    for (const action of ["read", "use", "write", "delete"] as const) {
      const fixture = guardedFixture();
      fixture.records.set(`${orgA}:openai`, {organizationId: orgA, provider: "openai", secret: "synthetic-original", updatedAt: now});
      fixture.duringStorage(() => fixture.change({...fixture.original, organizationId: orgB}));
      const pending = action === "read" ? fixture.service.getStatus("openai")
        : action === "use" ? fixture.service.resolveCredentialForUse("openai")
        : action === "write" ? fixture.service.setCredential("openai", "synthetic-only") : fixture.service.clearCredential("openai");
      await assert.rejects(pending, /no longer current/);
      assert.equal(fixture.calls.length, 1);
      assert.ok(fixture.calls[0].endsWith(`:${orgA}`));
      assert.equal(fixture.records.has(`${orgB}:openai`), false);
    }
  });

  it("rejects a foreign stored owner/provider and denied policy without exposing a secret", async () => {
    const fixture = guardedFixture();
    fixture.records.set(`${orgA}:openai`, {organizationId: orgB, provider: "openai", secret: "synthetic-foreign", updatedAt: now});
    await assert.rejects(fixture.service.getStatus("openai"), /storage is unavailable/);
    await assert.rejects(fixture.service.resolveCredentialForUse("openai"), /storage is unavailable/);
    fixture.records.set(`${orgA}:openai`, {organizationId: orgA, provider: "anthropic", secret: "synthetic-foreign", updatedAt: now});
    await assert.rejects(fixture.service.resolveCredentialForUse("openai"), /storage is unavailable/);
    fixture.calls.length = 0;
    fixture.duringAuthorization(() => {throw new Error("synthetic policy denial");});
    await assert.rejects(fixture.service.setCredential("openai", "synthetic-only"), /policy denial/);
    await assert.rejects(fixture.service.clearCredential("openai"), /policy denial/);
    assert.deepEqual(fixture.calls, []);
  });
});

