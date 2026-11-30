import { createOrganizationId } from "../../../../contracts/organization";
import { createLocalAssetDefinitionRepositoryAdapter } from "../../../../adapters/persistence/asset";
import { createStructuredAssetDefinitionPublication } from "../../../../adapters/persistence/asset-publication";
// These lifecycle fixtures explicitly admit their synthetic workspaces; real policy denials have separate composed coverage.
const workspaceAccess = { async authorize() {} };
import { createHash } from "node:crypto";

import { describe, expect, it } from "../../../../testing/node-test";
import { createStructuredAssetImplementationRepository } from "../../../../adapters/persistence/asset-implementation";
import { createStructuredAssetStudioAssetDraftRepository } from "../../../../adapters/persistence/asset-studio";
import { createInMemoryStructuredDocumentStore } from "../../../../adapters/persistence/shared";
import { createAssetImplementationArtifactAdapter } from "../../../../adapters/storage/asset-implementation";
import type { AssetDefinitionRepositoryPort } from "../../../ports/asset";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { ASSET_STUDIO_LIMITS } from "../../../../contracts/asset-studio";
import type { AssetImplementationBackingResourceFile } from "../../../../contracts/asset-implementation";
import { AssetStudioAssetDraftWorkflowUseCase } from "..";

describe("Studio asset draft workflow", () => {
  it("records the default human origin when an existing legacy Studio draft is edited", async () => {
    const f = createFixture();
    const created = await f.workflow.create({workspaceId: f.workspaceA, definitionRef: f.definitionRef,
      semanticDefinition: semanticDefinition("Legacy shape"), resources: resources("legacy"), actorId: "legacy-author"});
    expect(created.ok).toBe(true); if (!created.ok) return;
    const provenance = {...created.value.provenance}; delete provenance.authorship;
    const legacy = await f.constructorOptions.drafts.update({...created.value, provenance, revision: 2}, 1);
    const edited = await f.workflow.update({workspaceId: f.workspaceA, draftId: legacy.draftId,
      expectedRevision: legacy.revision, semanticDefinition: semanticDefinition("New human edit"), resources: resources("changed"), actorId: "human-editor"});
    expect(edited.ok).toBe(true); if (!edited.ok) return;
    expect(edited.value.provenance.authorship).toBe("human-authored");
    expect(edited.value.createdBy).toBe("legacy-author");
    expect(edited.value.definitionRef).toEqual(legacy.definitionRef);
  });

  it("preserves an unchanged legacy Studio review and its bytes across an AI-owner reopen and publication", async () => {
    const f = createFixture();
    const created = await f.workflow.create({workspaceId: f.workspaceA, definitionRef: f.definitionRef,
      semanticDefinition: semanticDefinition("Historical Studio asset"), resources: resources("legacy"), actorId: "legacy-author"});
    expect(created.ok).toBe(true); if (!created.ok) return;
    const provenance = {...created.value.provenance}; delete provenance.authorship;
    const legacy = await f.constructorOptions.drafts.update({...created.value, provenance, revision: 2}, 1);
    const reviewed = await f.workflow.review({workspaceId: f.workspaceA, draftId: legacy.draftId,
      expectedRevision: legacy.revision, actorId: "legacy-reviewer"});
    expect(reviewed.ok).toBe(true); if (!reviewed.ok || !reviewed.value.review) return;
    const descriptor = reviewed.value.review.sourceArtifact;
    const before = new TextDecoder().decode(await f.artifacts.readVerified<Uint8Array>(f.workspaceA, descriptor));
    const aiOwner = f.createWorkflow("ai-generated");
    const reopened = await aiOwner.read({workspaceId: f.workspaceA, draftId: legacy.draftId});
    expect(reopened.ok).toBe(true); if (!reopened.ok) return;
    expect(reopened.value.record.provenance.authorship).toBeUndefined();
    expect(reopened.value.record.review?.sourceArtifact).toEqual(descriptor);
    const published = await aiOwner.publish({workspaceId: f.workspaceA, draftId: legacy.draftId,
      expectedRevision: reviewed.value.revision, actorId: "current-publisher"});
    expect(published.ok).toBe(true);
    expect((await f.definitions.getDefinition(f.definitionRef))?.provenance).toMatchObject({sourceKind: "human-authored", authorship: "human-authored"});
    expect(new TextDecoder().decode(await f.artifacts.readVerified<Uint8Array>(f.workspaceA, descriptor))).toBe(before);
    expect(published.ok ? published.value.provenance.authorship : "unexpected").toBeUndefined();
  });

  it("retains trusted AI origin through reopen, review and immutable publication", async () => {
    const f = createFixture("ai-generated");
    const created = await f.workflow.create({workspaceId: f.workspaceA, definitionRef: f.definitionRef,
      semanticDefinition: {...semanticDefinition("Generated tool"), provenance: {sourceKind: "human-authored", authorship: "human-authored"}} as never,
      resources: resources("generated"), actorId: "author-a", authoringOrigin: "human-authored"} as never);
    expect(created.ok).toBe(true); if (!created.ok) return;
    expect(created.value.provenance.authorship).toBe("ai-generated");
    expect(created.value.createdBy).toBe("author-a");
    const opened = await f.workflow.read({workspaceId: f.workspaceA, draftId: created.value.draftId});
    expect(opened.ok).toBe(true); if (!opened.ok) return;
    expect(opened.value.record.provenance.authorship).toBe("ai-generated");
    // Reviewing generated content does not reattribute it to the reviewer.
    const human = f.createWorkflow("human-authored");
    const reviewed = await human.review({workspaceId: f.workspaceA, draftId: created.value.draftId,
      expectedRevision: created.value.revision, actorId: "reviewer-a"});
    expect(reviewed.ok).toBe(true); if (!reviewed.ok) return;
    expect(reviewed.value.provenance.authorship).toBe("ai-generated");
    const published = await human.publish({workspaceId: f.workspaceA, draftId: created.value.draftId,
      expectedRevision: reviewed.value.revision, actorId: "publisher-a"});
    expect(published.ok).toBe(true);
    const definition = await f.definitions.getDefinition(f.definitionRef);
    expect(definition?.provenance?.sourceKind).toBe("ai-generated");
    expect(definition?.provenance?.authorship).toBe("ai-generated");
    expect(definition?.provenance?.createdBy).toBe("author-a");
  });

  for (const [first, second] of [["human-authored", "ai-generated"], ["ai-generated", "human-authored"],
    ["ai-generated", "ai-generated"], ["human-authored", "human-authored"], [undefined, "ai-generated"]] as const)
    it(`keeps ${first ?? "legacy human"} then ${second} edits truthful`, async () => {
    const f = createFixture(first);
    const created = await f.workflow.create({workspaceId: f.workspaceA, definitionRef: f.definitionRef,
      semanticDefinition: semanticDefinition("Original"), resources: resources("first"), actorId: "author-a"});
    expect(created.ok).toBe(true); if (!created.ok) return;
    const editing = f.createWorkflow(second);
    const updated = await editing.update({workspaceId: f.workspaceA, draftId: created.value.draftId,
      expectedRevision: created.value.revision, semanticDefinition: semanticDefinition("Edited"), resources: resources("second"), actorId: "editor-a"});
    expect(updated.ok).toBe(true); if (!updated.ok) return;
    const authorship = first === second ? first : "mixed";
    expect(updated.value.provenance.authorship).toBe(authorship);
    let current = updated.value;
    if (authorship === "mixed") {
      const continued = await editing.update({workspaceId: f.workspaceA, draftId: created.value.draftId,
        expectedRevision: current.revision, semanticDefinition: semanticDefinition("Again"), resources: resources("again"), actorId: "editor-a"});
      expect(continued.ok).toBe(true); if (!continued.ok) return;
      expect(continued.value.provenance.authorship).toBe("mixed");
      current = continued.value;
    }
    const reviewed = await editing.review({workspaceId: f.workspaceA, draftId: created.value.draftId,
      expectedRevision: current.revision, actorId: "reviewer-a"});
    expect(reviewed.ok).toBe(true); if (!reviewed.ok) return;
    const published = await editing.publish({workspaceId: f.workspaceA, draftId: created.value.draftId,
      expectedRevision: reviewed.value.revision, actorId: "publisher-a"});
    expect(published.ok).toBe(true);
    expect((await f.definitions.getDefinition(f.definitionRef))?.provenance).toMatchObject({
      sourceKind: authorship === "human-authored" ? "human-authored" : "ai-generated", authorship});
  });

  it("captures trusted origin before policy waits and rejects active or invalid options", async () => {
    const f = createFixture("ai-generated");
    f.constructorOptions.workspaceAccess = {async authorize() {f.constructorOptions.authoringOrigin = "human-authored";}};
    const created = await f.workflow.create({workspaceId: f.workspaceA, definitionRef: f.definitionRef,
      semanticDefinition: semanticDefinition("Captured"), resources: resources("captured"), actorId: "author-a"});
    expect(created.ok).toBe(true); if (created.ok) expect(created.value.provenance.authorship).toBe("ai-generated");
    expect(() => f.createWorkflow("trusted" as never)).toThrow(/origin/i);
    let reads = 0;
    const active = {...f.constructorOptions};
    Object.defineProperty(active, "authoringOrigin", {get() {reads++; return "ai-generated";}});
    expect(() => new AssetStudioAssetDraftWorkflowUseCase(active)).toThrow(/origin/i);
    expect(reads).toBe(0);
    const inherited = {...f.constructorOptions};
    Reflect.deleteProperty(inherited, "authoringOrigin");
    Object.setPrototypeOf(inherited, {get authoringOrigin() {reads++; return "ai-generated";}});
    expect(() => new AssetStudioAssetDraftWorkflowUseCase(inherited)).toThrow(/origin/i);
    expect(reads).toBe(0);
  });

  it("persists, reopens, reviews, and publishes complete resource-backed assets", async () => {
    const fixture = createFixture();
    const created = await fixture.workflow.create({
      workspaceId: fixture.workspaceA,
      definitionRef: fixture.definitionRef,
      semanticDefinition: semanticDefinition("Studio Tool"),
      resources: resources("initial"),
      sourceLegacyDraftId: "asset-draft.legacy-1" as never,
      actorId: "author-a",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.status).toBe("draft");
    expect("authorship" in created.value.provenance).toBe(true);
    expect(created.value.provenance.authorship).toBe("human-authored");
    expect(JSON.stringify(created.value)).not.toContain("initial backend");
    const repeatedLegacyUpgrade = await fixture.workflow.create({
      workspaceId: fixture.workspaceA,
      definitionRef: fixture.definitionRef,
      semanticDefinition: semanticDefinition("Studio Tool"),
      resources: resources("initial"),
      sourceLegacyDraftId: "asset-draft.legacy-1" as never,
      actorId: "author-a",
    });
    expect(repeatedLegacyUpgrade.ok).toBe(true);
    if (repeatedLegacyUpgrade.ok)
      expect(repeatedLegacyUpgrade.value.draftId).toBe(created.value.draftId);

    const opened = await fixture.workflow.read({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.resources).toEqual(resources("initial"));

    const hidden = await fixture.workflow.read({
      workspaceId: fixture.workspaceB,
      draftId: created.value.draftId,
    });
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) {
      expect(hidden.error.code).toBe("asset-studio.asset-draft.not-found");
    }

    const restartedRepository = createStructuredAssetStudioAssetDraftRepository(
      fixture.documents,
    );
    const restarted = await restartedRepository.read(
      fixture.workspaceA,
      created.value.draftId,
    );
    expect(restarted?.semanticDefinition.displayName).toBe("Studio Tool");
    expect(
      (
        await restartedRepository.list({
          workspaceId: fixture.workspaceB,
          unpublishedOnly: true,
        })
      ).records,
    ).toEqual([]);

    const stale = await fixture.workflow.update({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
      expectedRevision: 99,
      semanticDefinition: semanticDefinition("Stale"),
      resources: resources("stale"),
      actorId: "author-a",
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("asset-studio.asset-draft.conflict");
    }

    const firstReview = await fixture.workflow.review({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
      expectedRevision: 1,
      actorId: "reviewer-a",
    });
    expect(firstReview.ok).toBe(true);
    if (!firstReview.ok) return;
    expect(firstReview.value.status).toBe("reviewed");

    const updated = await fixture.workflow.update({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
      expectedRevision: 2,
      semanticDefinition: semanticDefinition("Updated Studio Tool"),
      resources: resources("updated"),
      actorId: "author-a",
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.status).toBe("draft");
    expect(updated.value.review).toBeUndefined();

    const reviewed = await fixture.workflow.review({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
      expectedRevision: 3,
      actorId: "reviewer-a",
    });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;
    const published = await fixture.workflow.publish({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
      expectedRevision: 4,
      actorId: "publisher-a",
    });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect(published.value.status).toBe("published");

    const definition = await fixture.definitions.getDefinition(
      fixture.definitionRef,
    );
    expect(definition?.displayName).toBe("Updated Studio Tool");
    expect(definition?.provenance.metadata?.studioDraftId).toBe(
      created.value.draftId,
    );
    expect(
      (await fixture.implementations.listReleases(fixture.workspaceA)).length,
    ).toBe(0);

    const snapshot = await fixture.implementations.readSourceSnapshot(
      fixture.workspaceA,
      published.value.publication!.sourceSnapshotId,
    );
    const snapshotBytes = await fixture.artifacts.readVerified<Uint8Array>(
      fixture.workspaceA,
      snapshot!.artifact,
    );
    const bundle = JSON.parse(new TextDecoder().decode(snapshotBytes));
    expect(
      bundle.files.find((file: any) => file.path === "backend/logic.ts")
        .content,
    ).toContain("updated backend");
    expect(
      JSON.parse(
        bundle.files.find((file: any) => file.path === "other/definition.json")
          .content,
      ).displayName,
    ).toBe("Updated Studio Tool");

    const unpublished = await fixture.workflow.list({
      workspaceId: fixture.workspaceA,
      unpublishedOnly: true,
    });
    expect(unpublished.ok).toBe(true);
    if (unpublished.ok) expect(unpublished.value.drafts).toEqual([]);

    const restartedWorkflow = new AssetStudioAssetDraftWorkflowUseCase({ publication: createStructuredAssetDefinitionPublication({artifacts: fixture.artifacts, documents: fixture.documents, ownerDocuments: fixture.documents, definitionScope: "organization"}), workspaceAccess,
      drafts: restartedRepository,
      definitions: fixture.definitions,
      implementations: fixture.implementations,
      artifacts: fixture.artifacts,
      nextDraftId: () => "studio-asset-draft.after-restart",
      now: () => "2026-07-18T14:00:00.000Z",
    });
    const reopenedAfterRestart = await restartedWorkflow.read({
      workspaceId: fixture.workspaceA,
      draftId: created.value.draftId,
    });
    expect(reopenedAfterRestart.ok).toBe(true);
    if (reopenedAfterRestart.ok) {
      expect(reopenedAfterRestart.value.record.status).toBe("published");
      expect(reopenedAfterRestart.value.resources).toEqual(
        resources("updated"),
      );
    }
    const rediscoveredAfterRestart = await restartedWorkflow.list({
      workspaceId: fixture.workspaceA,
      text: "Updated Studio Tool",
    });
    expect(rediscoveredAfterRestart.ok).toBe(true);
    if (rediscoveredAfterRestart.ok) {
      expect(rediscoveredAfterRestart.value.drafts.length).toBe(1);
      expect(rediscoveredAfterRestart.value.drafts[0]?.draftId).toBe(
        created.value.draftId,
      );
    }
  });

  it("fails closed for collisions, protected files, secrets, unsafe paths, and oversized source", async () => {
    const collision = createFixture();
    await collision.definitions.saveDefinition({
      definitionId: collision.definitionRef.id,
      version: collision.definitionRef.version!,
      lifecycleStatus: "published",
      reviewStatus: "reviewed",
      provenance: { sourceKind: "human-authored" },
      ...semanticDefinition("Existing Tool"),
    });
    const duplicate = await collision.workflow.create({
      workspaceId: collision.workspaceA,
      definitionRef: collision.definitionRef,
      semanticDefinition: semanticDefinition("Duplicate Tool"),
      resources: resources("duplicate"),
      actorId: "author-a",
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.error.code).toBe("asset-studio.asset-draft.conflict");
    }

    const protectedFixture = createFixture();
    const protectedResult = await protectedFixture.workflow.create({
      workspaceId: protectedFixture.workspaceA,
      definitionRef: protectedFixture.definitionRef,
      semanticDefinition: semanticDefinition("Protected Tool"),
      resources: [
        ...resources("protected"),
        {
          path: "other/definition.json",
          role: "other",
          mediaType: "application/json",
          content: "{}",
        },
      ],
      actorId: "author-a",
    });
    expect(protectedResult.ok).toBe(false);

    const secretFixture = createFixture();
    const secretResult = await secretFixture.workflow.create({
      workspaceId: secretFixture.workspaceA,
      definitionRef: secretFixture.definitionRef,
      semanticDefinition: semanticDefinition("Secret Tool"),
      resources: [
        {
          path: "backend/logic.ts",
          role: "backend-logic",
          mediaType: "text/typescript",
          content: "const api_key = '1234567890abcdef';",
        },
      ],
      actorId: "author-a",
    });
    expect(secretResult.ok).toBe(false);

    const traversalFixture = createFixture();
    const traversalResult = await traversalFixture.workflow.create({
      workspaceId: traversalFixture.workspaceA,
      definitionRef: traversalFixture.definitionRef,
      semanticDefinition: semanticDefinition("Traversal Tool"),
      resources: [
        {
          path: "../outside.ts",
          role: "backend-logic",
          mediaType: "text/typescript",
          content: "export const outside = false;",
        },
      ],
      actorId: "author-a",
    });
    expect(traversalResult.ok).toBe(false);

    const oversizedFixture = createFixture();
    const oversizedResult = await oversizedFixture.workflow.create({
      workspaceId: oversizedFixture.workspaceA,
      definitionRef: oversizedFixture.definitionRef,
      semanticDefinition: semanticDefinition("Oversized Tool"),
      resources: [
        {
          path: "backend/logic.ts",
          role: "backend-logic",
          mediaType: "text/typescript",
          content: "x".repeat(ASSET_STUDIO_LIMITS.maxFileCharacters + 1),
        },
      ],
      actorId: "author-a",
    });
    expect(oversizedResult.ok).toBe(false);
  });
});

function createFixture(authoringOrigin?: "human-authored" | "ai-generated") {
  const documents = createInMemoryStructuredDocumentStore().forOrganization(createOrganizationId("asset-publication.fixture"));
  const implementations =
    createStructuredAssetImplementationRepository(documents);
  const drafts = createStructuredAssetStudioAssetDraftRepository(documents);
  const artifacts = createAssetImplementationArtifactAdapter(memoryStorage());
  const definitions = createLocalAssetDefinitionRepositoryAdapter({rootDir: ".", documents});
  const publication = createStructuredAssetDefinitionPublication({artifacts, documents, ownerDocuments: documents, definitionScope: "organization"});
  const workspaceA = createWorkspaceId("workspace-a");
  const workspaceB = createWorkspaceId("workspace-b");
  const definitionRef = {
    kind: "asset-definition-version" as const,
    id: "asset.studio-tool" as never,
    version: "1.0.0" as never,
  };
  let tick = 0;
  const constructorOptions = { publication, workspaceAccess: {...workspaceAccess}, authoringOrigin,
    drafts,
    definitions,
    implementations,
    artifacts,
    nextDraftId: () => "studio-asset-draft.test-1",
    now: () => new Date(Date.UTC(2026, 6, 18, 13, 0, tick++)).toISOString(),
  };
  const workflow = new AssetStudioAssetDraftWorkflowUseCase(constructorOptions);
  return {
    documents,
    implementations,
    artifacts,
    definitions,
    workflow,
    constructorOptions,
    createWorkflow(origin?: "human-authored" | "ai-generated") {
      return new AssetStudioAssetDraftWorkflowUseCase({...constructorOptions, authoringOrigin: origin});
    },
    workspaceA,
    workspaceB,
    definitionRef,
  };
}

function semanticDefinition(displayName: string) {
  return {
    assetType: "tool" as const,
    assetFamily: "behavioral" as const,
    displayName,
    description: "A complete resource-backed Studio asset used for testing.",
    aiContext: {
      purpose: "Exercise the Studio asset draft lifecycle.",
      userFacingSummary: "A Studio-authored test tool.",
      developerFacingSummary: "A deterministic test fixture.",
      capabilities: [{ summary: "test-behavior" }],
      limitations: [{ summary: "Test-only fixture." }],
    },
  };
}

function resources(
  label: string,
): readonly AssetImplementationBackingResourceFile[] {
  return [
    {
      path: "frontend/view.tsx",
      role: "frontend-structure",
      mediaType: "text/typescript-jsx",
      content: `export const View = () => "${label} frontend";`,
    },
    {
      path: "frontend/styles.css",
      role: "frontend-style",
      mediaType: "text/css",
      content: `.${label} { color: blue; }`,
    },
    {
      path: "backend/logic.ts",
      role: "backend-logic",
      mediaType: "text/typescript",
      content: `export const behavior = "${label} backend";`,
    },
  ];
}

function memoryDefinitions(): AssetDefinitionRepositoryPort {
  const values = new Map<string, any>();
  return {
    async saveDefinition(value) {
      const key = `${value.definitionId}@${value.version}`;
      const existing = values.get(key);
      if (existing && JSON.stringify(existing) !== JSON.stringify(value)) {
        throw new Error("definition conflict");
      }
      values.set(key, structuredClone(value));
      return structuredClone(value);
    },
    async getDefinition(reference) {
      return structuredClone(
        values.get(`${reference.id}@${reference.version}`),
      );
    },
    async listDefinitions() {
      return { definitions: structuredClone([...values.values()]) };
    },
  };
}

function memoryStorage() {
  const values = new Map<string, Uint8Array>();
  return {
    async storeArtifact(request: any) {
      if (values.has(request.descriptor.key)) {
        return {
          ok: false as const,
          error: { code: "conflict", message: "exists" },
        };
      }
      values.set(request.descriptor.key, Uint8Array.from(request.content));
      return { ok: true as const, value: { descriptor: request.descriptor } };
    },
    async retrieveArtifact(request: any) {
      const value = values.get(request.key);
      return value
        ? {
            ok: true as const,
            value: {
              descriptor: {
                key: request.key,
                mediaType: "application/octet-stream",
                sizeBytes: value.byteLength,
                checksum: {
                  algorithm: "sha256",
                  value: createHash("sha256").update(value).digest("hex"),
                },
              },
              content: value,
            },
          }
        : {
            ok: false as const,
            error: { code: "not-found", message: "missing" },
          };
    },
  } as any;
}
