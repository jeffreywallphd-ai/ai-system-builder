import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId, type HeadlessSemanticEdit} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {SYSTEM_FOUNDATION_PACK_V3_MANIFEST} from "../../../services/asset-packs/system-packs";
import {ValidateSystemBuilderRevisionService} from "../../../services/system-builder";
import {CreateSystemBuilderSystemUseCase} from "../system-builder-use-cases";
import {HeadlessSystemAuthoringUseCase} from "../headless-system-authoring.use-case";
import {PrepareHeadlessSystemDesignChangeUseCase, type HeadlessSystemDesignResourceObserver} from "../headless-system-design-preparation.use-case";

export async function designFixture() {
  const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
  const organizationId = createOrganizationId("organization.design"), workspaceId = createWorkspaceId("workspace.design");
  const clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", idempotencyKey = "aa3f9e7b-10c6-4699-95b3-ef04d6e19801";
  const repository = createStructuredSystemBuilderRepository(createInMemoryStructuredDocumentStore());
  const now = () => "2026-12-02T14:00:00.000Z";
  const readExactDefinition = async (ref: {id: unknown; version?: string}) => SYSTEM_FOUNDATION_PACK_V3_MANIFEST.assets.map(v => v.definition)
    .find(v => v.definitionId === ref.id && v.version === ref.version);
  const validator = new ValidateSystemBuilderRevisionService({readExactDefinition}, now);
  const created = await new CreateSystemBuilderSystemUseCase({repository, validator, now, generateSystemId: () => "system.design"})
    .execute({workspaceId, name: "PRIVATE existing name", actorId: "principal.design"});
  assert.ok(created.ok); assert.ok(created.value.currentRevisionId);
  const revision = await repository.readRevision(workspaceId, created.value.systemId, created.value.currentRevisionId); assert.ok(revision);
  const page = revision.instances.find(v => v.definitionRef.id === "builtin.layout.page.single"); assert.ok(page);
  const flags = {current: true, permitted: true, deniedScope: "", previewCalls: 0, operationWrites: 0, resourceCalls: 0, reads: 0};
  const access = {async authorize(requested: typeof workspaceId, _operation: string, scope: string) {
    assert.equal(requested, workspaceId); if (flags.deniedScope === scope) throw new Error("PRIVATE policy denied");
  }};
  const original = new HeadlessSystemAuthoringUseCase({organizationId, repository: {...repository,
    async readRecord(...args) {flags.reads++; return repository.readRecord(...args);}},
    access, operations: {async run() {flags.operationWrites++; throw new Error("A private preparation cannot reach a mutation.");}},
    templates: {materialize() {throw new Error("No template loading in preparation.");}}, validator: () => validator,
    resolveDefinition: async (_workspace, ref) => readExactDefinition(ref), generateSystemId: () => "never.generated",
    digest: input => createHash("sha256").update(input).digest("hex"), now});
  const authority = {hostIncarnationId: host, clientId, context: {organizationId, principalId: "principal.design", workspaceId},
    isCurrent: () => flags.current, stillAllowed: async () => flags.permitted};
  const dependencies = {organizationId, workspaceAccess: access,
    getPreview: (_observe: HeadlessSystemDesignResourceObserver): Pick<HeadlessSystemAuthoringUseCase, "execute"> => ({
      execute(...args) {flags.previewCalls++; return original.execute(...args);}}),
    resourceAccess: {async authorize(_workspace: typeof workspaceId, _resource: unknown) {flags.resourceCalls++;}}};
  const service = new PrepareHeadlessSystemDesignChangeUseCase(dependencies);
  const add = (id: string, order = 0): HeadlessSemanticEdit => ({kind: "add", instanceId: id, definitionId: "builtin.ui.container", version: "3.0.0",
    configuration: {label: "New area"}, parentInstanceId: page.instanceId, slotId: "content", order});
  const request = (edits: readonly HeadlessSemanticEdit[] = [add("node.new")]) => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-design-change",
    input: {hostIncarnationId: host, workspaceId, systemId: created.value.systemId, baseRecordRevision: created.value.revision,
      baseRevisionId: revision.revisionId, idempotencyKey, edits}});
  return {host, organizationId, workspaceId, clientId, repository, revision, page, flags, authority, dependencies, service, original, add, request};
}
