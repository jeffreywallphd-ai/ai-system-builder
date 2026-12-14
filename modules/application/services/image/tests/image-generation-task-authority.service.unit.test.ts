import assert from "node:assert/strict";
import { test } from "node:test";
import { ImageGenerationTaskAuthorityService } from "../image-generation-task-authority.service";
import { ImageGenerationFinalizationOrchestratorService } from "../image-generation-finalization-orchestrator.service";

test("accepted organization/workspace authority denies foreign, missing, pending and revoked access before runtime I/O", async () => {
  let organizationId: string | undefined = "org-a"; let allowed = true; let reads = 0;
  const authority = new ImageGenerationTaskAuthorityService({
    organizationContextProvider: { getCurrentOrganizationContext: () => organizationId ? { organizationId, principalId: "principal-a" } : undefined } as never,
    workspaceRepository: { readWorkspace: async (workspaceId: any) => ({ workspaceId, status: "active" }) } as never,
    workspaceAuthorization: { authorizeWorkspaceOperation: async () => { if (!allowed) throw new Error("denied"); } },
  });
  const lease = await authority.reserve("task-a", "workspace-a");
  await assert.rejects(authority.assertOwned("task-a", "workspace-a", "read"));
  lease.accept();
  const service = new ImageGenerationFinalizationOrchestratorService({ taskAuthority: authority,
    organizationContextProvider: { getCurrentOrganizationContext: () => organizationId ? { organizationId, principalId: "principal-a" } : undefined } as never,
    runtimeTaskRegistry: { getTaskStatus: async () => { reads++; return { requestId: "task-a", workspaceId: "workspace-a", taskType: "image-generation", status: "succeeded", data: { outputs: [{ artifactId: "artifact-a", storageKey: "generated/a.png" }] } }; } } as never,
    finalizeImageGenerationService: {} as never,
  });
  assert.equal((await service.finalizeIfCompleted("task-a", "workspace-a")).finalized, true);
  for (const org of ["org-b", undefined]) {
    organizationId = org;
    await assert.rejects(service.finalizeIfCompleted("task-a", "workspace-a"));
  }
  organizationId = "org-a";
  await assert.rejects(service.finalizeIfCompleted("task-a", "workspace-b"));
  allowed = false;
  await assert.rejects(service.finalizeIfCompleted("task-a", "workspace-a"));
  assert.equal(reads, 1);
});

test("missing persisted workspace authority fails closed; released reservations can retry", async () => {
  const unavailable = new ImageGenerationTaskAuthorityService({ workspaceRepository: { readWorkspace: async () => undefined } as never });
  await assert.rejects(unavailable.reserve("task-a", "workspace-a"));
  const service = new ImageGenerationTaskAuthorityService({ workspaceRepository: { readWorkspace: async (workspaceId: any) => ({ workspaceId, status: "active" }) } as never, workspaceAuthorization: { authorizeWorkspaceOperation: async () => {} } });
  (await service.reserve("task-a", "workspace-a")).release();
  const lease = await service.reserve("task-a", "workspace-a"); lease.accept(); lease.release();
  await service.assertOwned("task-a", "workspace-a", "read");
  await assert.rejects(service.reserve("task-a", "workspace-a"));
});

test("original output-review custody cannot be replaced by ordinary reservations or foreign access", async () => {
  let organizationId = "org-a", allowed = true;
  const service = new ImageGenerationTaskAuthorityService({
    organizationContextProvider: {getCurrentOrganizationContext: () => ({organizationId, principalId: "principal-a"})} as never,
    workspaceRepository: {readWorkspace: async (workspaceId: string) => ({workspaceId, status: "active"})} as never,
    workspaceAuthorization: {authorizeWorkspaceOperation: async () => {if (!allowed) throw Error("Denied");}},
  });
  const pending = await service.reserveForOutputReview("review.task", "workspace-a");
  await assert.rejects(service.allowsAutomaticFinalization("review.task", "workspace-a"));
  pending.accept(); pending.release();
  await service.assertOwned("review.task", "workspace-a", "read");
  assert.equal(await service.allowsAutomaticFinalization("review.task", "workspace-a"), false);
  await assert.rejects(service.reserve("review.task", "workspace-a"));
  await assert.rejects(service.reserveForOutputReview("review.task", "workspace-a"));
  await assert.rejects(service.allowsAutomaticFinalization("review.task", "workspace-b"));
  organizationId = "org-b"; await assert.rejects(service.allowsAutomaticFinalization("review.task", "workspace-a"));
  organizationId = "org-a"; allowed = false;
  await assert.rejects(service.allowsAutomaticFinalization("review.task", "workspace-a"));
  allowed = true;
  (await service.reserveForOutputReview("released.task", "workspace-a")).release();
  await assert.rejects(service.allowsAutomaticFinalization("released.task", "workspace-a"));
  (await service.reserve("ordinary.task", "workspace-a")).accept();
  assert.equal(await service.allowsAutomaticFinalization("ordinary.task", "workspace-a"), true);
  assert.equal(await service.allowsAutomaticFinalization("review.task", "workspace-a"), false);
});
