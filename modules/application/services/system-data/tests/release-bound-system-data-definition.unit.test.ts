import { describe, expect, it } from "../../../../testing/node-test";
import { normalizeSystemBuildArtifactId, normalizeSystemReleaseId, type SystemReleaseId } from "../../../../contracts/system-build";
import { createWorkspaceId, type WorkspaceId } from "../../../../contracts/workspace";
import { ReleaseBoundSystemDataDefinitionService } from "../release-bound-system-data-definition.service";
import {parseSystemDataManifest} from "../system-data-manifest-parser.service";

const workspaceId = createWorkspaceId("workspace-release");
const releaseId = normalizeSystemReleaseId("release-reference");
const descriptor = {
  artifactId: normalizeSystemBuildArtifactId("artifact-manifest"),
  kind: "manifest",
  digest: ("sha256:" + "a".repeat(64)) as `sha256:${string}`,
  mediaType: "application/vnd.ai-system-builder.manifest+json",
  sizeBytes: 1,
} as const;

function manifest() {
  const policy = (action: string, roles: readonly string[]) => ({
    definitionRef: { id: "builtin.security.authorization-policy" },
    selectedConfiguration: { action, allowedRoles: roles },
  });
  return {
    instances: [
      { definitionRef: { id: "builtin.security.authentication-requirement" }, selectedConfiguration: { required: true } },
      { definitionRef: { id: "builtin.security.field-mask" }, selectedConfiguration: { protectedFields: ["secret"], visibleToRoles: ["owner"] } },
      { definitionRef: { id: "builtin.security.audit-event" }, selectedConfiguration: { eventType: "system-data.record" } },
      { definitionRef: { id: "builtin.data.create-operation" }, selectedConfiguration: { entity: "service-request" } },
      { definitionRef: { id: "builtin.data.read-operation" }, selectedConfiguration: { entity: "service-request" } },
      { definitionRef: { id: "builtin.data.update-operation" }, selectedConfiguration: { entity: "service-request" } },
      { definitionRef: { id: "builtin.data.list-operation" }, selectedConfiguration: { entity: "service-request", maximumPageSize: "40" } },
      { definitionRef: { id: "builtin.workflow.record-crud" }, selectedConfiguration: { entity: "service-request" } },
      { definitionRef: { id: "builtin.data.entity" }, selectedConfiguration: { name: "service-request" } },
      { definitionRef: { id: "builtin.data.field" }, selectedConfiguration: { name: "title", label: "Title", type: "text", required: true, maximumLength: 120 } },
      { definitionRef: { id: "builtin.data.field" }, selectedConfiguration: { name: "secret", label: "Secret", type: "text", required: false } },
      { definitionRef: { id: "builtin.form.form" }, selectedConfiguration: { title: "Request details" } },
      policy("create", ["owner", "editor"]),
      policy("read", ["owner", "editor", "viewer"]),
      policy("update", ["owner", "editor"]),
      policy("list", ["owner", "editor", "viewer"]),
    ],
  };
}

function release() {
  return {
    releaseId,
    targetWorkspaceId: workspaceId,
    artifacts: [descriptor],
  } as any;
}

describe("release-bound system-data definition resolver", () => {
  it("derives a finite form schema and narrowing policies only from a verified approved release", async () => {
    const service = new ReleaseBoundSystemDataDefinitionService(
      { async readRelease(candidateWorkspace: WorkspaceId, candidateRelease: SystemReleaseId) {
        return candidateWorkspace === workspaceId && candidateRelease === releaseId ? release() : undefined;
      } } as any,
      { async readVerified<T>() {
        return new TextEncoder().encode(JSON.stringify(manifest())) as T;
      } },
    );
    const resolved = await service.resolve(workspaceId, releaseId, "service-request");
    expect(resolved).toBeDefined();
    expect(resolved?.descriptor.maximumPageSize).toBe(40);
    expect(resolved?.descriptor.fields.find((field) => field.name === "secret")?.protected).toBe(true);
    expect(resolved?.rolesByAction.update).toEqual(["owner", "editor"]);
    expect(await service.resolve(workspaceId, normalizeSystemReleaseId("release-missing"), "service-request")).toBeUndefined();
  });

  it("fails closed when verified content is unavailable or policy evidence is incomplete", async () => {
    const unavailable = new ReleaseBoundSystemDataDefinitionService(
      { async readRelease() { return release(); } } as any,
      { async readVerified<T>() { throw new Error("digest mismatch"); } },
    );
    expect(await unavailable.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
    const incompleteDocument = manifest();
    incompleteDocument.instances.splice(incompleteDocument.instances.findIndex((item) =>
      item.definitionRef.id === "builtin.security.authorization-policy"
      && "action" in item.selectedConfiguration && item.selectedConfiguration.action === "update"), 1);
    const incomplete = new ReleaseBoundSystemDataDefinitionService(
      { async readRelease() { return release(); } } as any,
      { async readVerified<T>() { return new TextEncoder().encode(JSON.stringify(incompleteDocument)) as T; } },
    );
    expect(await incomplete.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
  });

  it("can select the exact hosted form from a release with more than one form without widening the ordinary resolver", async () => {
    const data = manifest();
    const assets = data.instances.filter((item) => item.definitionRef.id !== "builtin.form.form");
    const form = (instanceId: string, title: string, version: string) => ({ instanceId,
      definitionRef: { kind: "asset-definition-version", id: "builtin.form.form", version }, selectedConfiguration: { title } });
    const service = new ReleaseBoundSystemDataDefinitionService(
      { async readRelease() { return release(); } } as any,
      { async readVerified<T>() { return new TextEncoder().encode(JSON.stringify({ instances: [
        ...assets, form("form.intake", "Intake", "3.0.0"), form("form.questions", "Questions", "3.0.0"), form("form.old", "Old", "2.0.0"),
      ] })) as T; } },
    );
    expect(await service.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
    expect((await service.resolve(workspaceId, releaseId, "service-request", { formInstanceId: "form.questions" }))?.descriptor.title).toBe("Questions");
    expect(await service.resolve(workspaceId, releaseId, "service-request", { formInstanceId: "form.old" })).toBeUndefined();
    expect(await service.resolve(workspaceId, releaseId, "service-request", { formInstanceId: "form.missing" })).toBeUndefined();
  });

  it("rejects ambiguous or misbound security and operation declarations", async () => {
    const candidates = [
      (() => {
        const document = manifest() as any;
        document.instances.find((item: any) => item.definitionRef.id === "builtin.security.authentication-requirement").selectedConfiguration.required = false;
        return document;
      })(),
      (() => {
        const document = manifest() as any;
        document.instances.find((item: any) => item.definitionRef.id === "builtin.data.update-operation").selectedConfiguration.entity = "other-entity";
        return document;
      })(),
      (() => {
        const document = manifest() as any;
        document.instances.push(document.instances.find((item: any) => item.definitionRef.id === "builtin.security.field-mask"));
        return document;
      })(),
    ];
    for (const candidate of candidates) {
      const service = new ReleaseBoundSystemDataDefinitionService(
        { async readRelease() { return release(); } } as any,
        { async readVerified<T>() { return new TextEncoder().encode(JSON.stringify(candidate)) as T; } },
      );
      expect(await service.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
    }
  });
});

describe("pure original reference-data manifest parsing", () => {
  it("returns original finite fields, narrowing policy and masking without a source lookup", () => {
    const resolved = parseSystemDataManifest(workspaceId, releaseId, "service-request", JSON.stringify(manifest()));
    expect(resolved?.descriptor.title).toBe("Request details");
    expect(resolved?.descriptor.targetWorkspaceId).toBe(workspaceId);
    expect(resolved?.descriptor.releaseId).toBe(releaseId);
    expect(resolved?.descriptor.maximumPageSize).toBe(40);
    expect(resolved?.descriptor.fields.map(field => field.name)).toEqual(["title", "secret"]);
    expect(resolved?.descriptor.fields.find(field => field.name === "title")?.required).toBe(true);
    expect(resolved?.descriptor.fields.find(field => field.name === "secret")?.protected).toBe(true);
    expect(resolved?.rolesByAction.create).toEqual(["owner", "editor"]);
    expect(resolved?.rolesByAction.read).toEqual(["owner", "editor", "viewer"]);
    expect(resolved?.unmaskRoles).toEqual(["owner"]);
  });

  it("rejects malformed or ambiguous policy and fields through the same original decisions", () => {
    const original = manifest();
    const candidates = ["{", "null", "[]", JSON.stringify({instances: []}),
      JSON.stringify({...original, instances: original.instances.filter(item => item.definitionRef.id !== "builtin.security.field-mask")}),
      JSON.stringify({...original, instances: [...original.instances, original.instances[9]]}),
      JSON.stringify(original).replace('"required":true', '"required":false'),
      JSON.stringify(original).replace('"allowedRoles":["owner","editor"]', '"allowedRoles":[]'),
      JSON.stringify(original).replace('"name":"title"', '"name":"../private"')];
    for (const candidate of candidates)
      expect(parseSystemDataManifest(workspaceId, releaseId, "service-request", candidate)).toBeUndefined();
    expect(parseSystemDataManifest(workspaceId, releaseId, "other-entity", JSON.stringify(original))).toBeUndefined();
  });

  it("accepts serialized input only without reflecting or executing active objects", () => {
    let calls = 0;
    const object = Object.defineProperty({}, "instances", {get() {calls++; return [];}});
    const proxy = new Proxy({}, {ownKeys() {calls++; throw Error("Active manifest");}});
    for (const candidate of [object, proxy, [], new Uint8Array(), null, undefined, true, 12])
      expect(parseSystemDataManifest(workspaceId, releaseId, "service-request", candidate)).toBeUndefined();
    expect(calls).toBe(0);
  });

  it("keeps missing or foreign release denial ahead of every verified-artifact read", async () => {
    let reads = 0;
    const artifacts = {async readVerified<T>() {reads++; return new Uint8Array() as T;}};
    const missing = new ReleaseBoundSystemDataDefinitionService({async readRelease() {return undefined;}}, artifacts);
    expect(await missing.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
    const foreign = new ReleaseBoundSystemDataDefinitionService({async readRelease() {
      return {...release(), targetWorkspaceId: createWorkspaceId("workspace-foreign")};
    }}, artifacts);
    expect(await foreign.resolve(workspaceId, releaseId, "service-request")).toBeUndefined();
    expect(reads).toBe(0);
  });
});
