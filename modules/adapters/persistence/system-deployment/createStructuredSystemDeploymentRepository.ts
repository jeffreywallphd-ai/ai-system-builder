import type { SystemDeploymentRepositoryPort } from "../../../application/ports/system-deployment";
import {types} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {
  normalizeSystemDeploymentRuntimeIdentity,
  resolveSystemDeploymentHostTargetId,
  type SystemDeployment,
  type SystemDeploymentId,
  type SystemDeploymentRun,
  type SystemDeploymentAuditEntry,
  normalizeSystemDeploymentId, normalizeSystemDeploymentRunId, normalizeSystemDeploymentAuditId,
} from "../../../contracts/system-deployment";
import {
  StructuredDocumentConflictError,
  cloneStructuredJson,
  type StructuredDocumentStore,
} from "../shared";

const DEPLOYMENTS = "system-deployment/deployments";
const CURRENT_DEPLOYMENTS = "system-deployment/current-deployments";
const RUNS = "system-deployment/runs";
const AUDIT = "system-deployment/audit";

export type StructuredSystemDeploymentAuditReference = Pick<SystemDeploymentAuditEntry,
  "organizationId" | "workspaceId" | "deploymentId" | "occurredAt" | "auditId">;

/** Private original evidence only. The caller supplies its already authorized
 * actual organization partition. No history scan, mutation or effect grant. */
export async function readStructuredSystemDeploymentAuditEntry(documents: StructuredDocumentStore,
  input: unknown): Promise<Readonly<SystemDeploymentAuditEntry> | undefined> {
  const passive = (raw: unknown, keys: readonly string[]) => {
    if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw Error("Audit evidence is unavailable.");
    return readStrictPassiveRecord(raw, keys);
  };
  const label = (raw: unknown, maximum = 160): string => {
    if (typeof raw !== "string" || !raw || raw.length > maximum || raw !== raw.trim() || /[\u0000-\u001f\u007f]/.test(raw) || hasKnownPassiveCredential(raw))
      throw Error("Audit evidence is unavailable."); return raw;
  };
  const identity = <T extends string>(raw: unknown, normalize: (value: string) => T): T => {
    const value = label(raw), normalized = normalize(value); if (normalized !== value) throw Error("Audit evidence is unavailable."); return normalized;
  };
  try {
    const ref = passive(input, ["organizationId", "workspaceId", "deploymentId", "occurredAt", "auditId"]),
      organizationId = label(ref.organizationId), workspaceId = label(ref.workspaceId),
      deploymentId = identity(ref.deploymentId, normalizeSystemDeploymentId), auditId = identity(ref.auditId, normalizeSystemDeploymentAuditId), occurredAt = label(ref.occurredAt, 24);
    if (!isOrganizationId(organizationId) || !isWorkspaceId(workspaceId) || new Date(occurredAt).toISOString() !== occurredAt ||
        !documents || types.isProxy(documents)) return;
    const matchingPartition = () => {
      const partition = Object.getOwnPropertyDescriptor(documents, "organizationId");
      return Boolean(partition && "value" in partition && partition.value === organizationId);
    }, read = capture<StructuredDocumentStore["readDocument"]>(documents, "readDocument");
    if (!matchingPartition() || !read) return;
    const key = `${organizationId}/${workspaceId}/${deploymentId}/${occurredAt}/${auditId}`,
      found = await read(AUDIT, key);
    if (!matchingPartition() || found === undefined) return;
    const stored = passive(found, ["namespace", "key", "value", "revision", "updatedAt"]);
    if (stored.revision !== 1 || stored.namespace !== AUDIT || stored.key !== key) return;
    const value = passive(stored.value, ["organizationId", "workspaceId", "deploymentId", "occurredAt", "auditId", "runId", "action", "outcome", "actorId", "reasonCode"]);
    if (value.organizationId !== organizationId || value.workspaceId !== workspaceId || value.deploymentId !== deploymentId || value.auditId !== auditId || value.occurredAt !== occurredAt ||
        typeof value.action !== "string" || !["install", "activate", "deactivate", "uninstall", "health", "rollback", "revoke", "run-start", "run-cancel", "capability"].includes(value.action) ||
        typeof value.outcome !== "string" || !["allowed", "denied", "failed"].includes(value.outcome)) return;
    const actorId = label(value.actorId), reasonCode = label(value.reasonCode);
    if (!/^[a-z][a-z0-9.-]{0,159}$/.test(reasonCode)) return;
    const runId = "runId" in value ? identity(value.runId, normalizeSystemDeploymentRunId) : undefined;
    return Object.freeze({organizationId, workspaceId, deploymentId, occurredAt, auditId,
      action: value.action as SystemDeploymentAuditEntry["action"], outcome: value.outcome as SystemDeploymentAuditEntry["outcome"], actorId, reasonCode,
      ...(runId === undefined ? {} : {runId})});
  } catch {return undefined;}
}

export function createStructuredSystemDeploymentRepository(
  documents: StructuredDocumentStore,
): SystemDeploymentRepositoryPort {
  return {
    async createDeployment(deployment) {
      const normalized = normalizeSystemDeploymentRuntimeIdentity(deployment);
      const key = deploymentKey(normalized);
      if (await documents.readDocument(DEPLOYMENTS, key))
        throw new StructuredDocumentConflictError(DEPLOYMENTS, key, 0);
      await documents.writeDocument(
        DEPLOYMENTS,
        key,
        cloneStructuredJson(normalized),
        { expectedRevision: 0 },
      );
      return cloneStructuredJson(normalized);
    },
    async readDeployment(organizationId, workspaceId, deploymentId) {
      const value = (
        await documents.readDocument<SystemDeployment>(
          DEPLOYMENTS,
          `${organizationId}/${workspaceId}/${deploymentId}`,
        )
      )?.value;
      return value?.organizationId === organizationId &&
        value.workspaceId === workspaceId
        ? cloneStructuredJson(normalizeSystemDeploymentRuntimeIdentity(value))
        : undefined;
    },
    async listDeployments(organizationId, workspaceId, releaseId) {
      return (await documents.listDocuments<SystemDeployment>(DEPLOYMENTS))
        .map((entry) => normalizeSystemDeploymentRuntimeIdentity(entry.value))
        .filter(
          (entry) =>
            entry.organizationId === organizationId &&
            entry.workspaceId === workspaceId &&
            (!releaseId || entry.releaseId === releaseId),
        )
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map(cloneStructuredJson);
    },
    async readCurrentDeployment(
      organizationId,
      workspaceId,
      releaseId,
      hostTargetId,
    ) {
      const key = currentDeploymentKey(
        organizationId,
        workspaceId,
        String(releaseId),
        hostTargetId,
      );
      const pointer = (
        await documents.readDocument<CurrentDeploymentPointer>(
          CURRENT_DEPLOYMENTS,
          key,
        )
      )?.value;
      if (pointer) {
        const current = await this.readDeployment(
          organizationId,
          workspaceId,
          pointer.deploymentId,
        );
        if (
          current &&
          current.releaseId === releaseId &&
          resolveSystemDeploymentHostTargetId(current) === hostTargetId &&
          !["uninstalled", "revoked"].includes(current.status)
        )
          return current;
      }
      const compatible = (
        await this.listDeployments(organizationId, workspaceId, releaseId)
      ).find(
        (entry) =>
          resolveSystemDeploymentHostTargetId(entry) === hostTargetId &&
          !["uninstalled", "revoked"].includes(entry.status),
      );
      return compatible ? cloneStructuredJson(compatible) : undefined;
    },
    async createCurrentDeployment(deployment) {
      const normalized = normalizeSystemDeploymentRuntimeIdentity(deployment);
      const target = resolveSystemDeploymentHostTargetId(normalized);
      const deploymentDocumentKey = deploymentKey(normalized);
      const pointerKey = currentDeploymentKey(
        normalized.organizationId,
        normalized.workspaceId,
        String(normalized.releaseId),
        target,
      );
      return documents.runInTransaction(async (transaction) => {
        if (
          (await transaction.readDocument(DEPLOYMENTS, deploymentDocumentKey)) ||
          (await transaction.readDocument(CURRENT_DEPLOYMENTS, pointerKey))
        )
          throw new StructuredDocumentConflictError(
            CURRENT_DEPLOYMENTS,
            pointerKey,
            0,
          );
        await transaction.writeDocument(
          DEPLOYMENTS,
          deploymentDocumentKey,
          cloneStructuredJson(normalized),
          { expectedRevision: 0 },
        );
        await transaction.writeDocument<CurrentDeploymentPointer>(
          CURRENT_DEPLOYMENTS,
          pointerKey,
          {
            organizationId: normalized.organizationId,
            workspaceId: normalized.workspaceId,
            releaseId: normalized.releaseId,
            hostTargetId: target,
            deploymentId: normalized.deploymentId,
          },
          { expectedRevision: 0 },
        );
        return cloneStructuredJson(normalized);
      });
    },
    async updateDeployment(deployment, expectedRevision) {
      const normalized = normalizeSystemDeploymentRuntimeIdentity(deployment);
      const key = deploymentKey(normalized);
      return documents.runInTransaction(async (transaction) => {
        const current = await transaction.readDocument<SystemDeployment>(
          DEPLOYMENTS,
          key,
        );
        if (
          !current ||
          current.value.revision !== expectedRevision ||
          normalized.revision !== expectedRevision + 1
        )
          throw new StructuredDocumentConflictError(
            DEPLOYMENTS,
            key,
            expectedRevision,
          );
        await transaction.writeDocument(
          DEPLOYMENTS,
          key,
          cloneStructuredJson(normalized),
          { expectedRevision: current.revision },
        );
        return cloneStructuredJson(normalized);
      });
    },
    async retireCurrentDeployment(deployment, expectedRevision) {
      const normalized = normalizeSystemDeploymentRuntimeIdentity(deployment);
      const key = deploymentKey(normalized);
      const pointerKey = currentDeploymentKey(
        normalized.organizationId,
        normalized.workspaceId,
        String(normalized.releaseId),
        resolveSystemDeploymentHostTargetId(normalized),
      );
      return documents.runInTransaction(async (transaction) => {
        const current = await transaction.readDocument<SystemDeployment>(
          DEPLOYMENTS,
          key,
        );
        if (
          !current ||
          current.value.revision !== expectedRevision ||
          normalized.revision !== expectedRevision + 1
        )
          throw new StructuredDocumentConflictError(
            DEPLOYMENTS,
            key,
            expectedRevision,
          );
        await transaction.writeDocument(
          DEPLOYMENTS,
          key,
          cloneStructuredJson(normalized),
          { expectedRevision: current.revision },
        );
        const pointer = await transaction.readDocument<CurrentDeploymentPointer>(
          CURRENT_DEPLOYMENTS,
          pointerKey,
        );
        if (pointer?.value.deploymentId === normalized.deploymentId)
          await transaction.deleteDocument(
            CURRENT_DEPLOYMENTS,
            pointerKey,
            pointer.revision,
          );
        return cloneStructuredJson(normalized);
      });
    },
    async createRun(run) {
      const key = runKey(run);
      if (await documents.readDocument(RUNS, key))
        throw new StructuredDocumentConflictError(RUNS, key, 0);
      await documents.writeDocument(RUNS, key, cloneStructuredJson(run), {
        expectedRevision: 0,
      });
      return cloneStructuredJson(run);
    },
    async readRun(organizationId, workspaceId, runId) {
      const value = (
        await documents.readDocument<SystemDeploymentRun>(
          RUNS,
          `${organizationId}/${workspaceId}/${runId}`,
        )
      )?.value;
      return value?.organizationId === organizationId &&
        value.workspaceId === workspaceId
        ? cloneStructuredJson(value)
        : undefined;
    },
    async listRuns(organizationId, workspaceId, deploymentId) {
      return (await documents.listDocuments<SystemDeploymentRun>(RUNS))
        .map((entry) => entry.value)
        .filter(
          (entry) =>
            entry.organizationId === organizationId &&
            entry.workspaceId === workspaceId &&
            (!deploymentId || entry.deploymentId === deploymentId),
        )
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map(cloneStructuredJson);
    },
    async updateRun(run, expectedRevision) {
      const key = runKey(run);
      return documents.runInTransaction(async (transaction) => {
        const current = await transaction.readDocument<SystemDeploymentRun>(
          RUNS,
          key,
        );
        if (
          !current ||
          current.value.revision !== expectedRevision ||
          run.revision !== expectedRevision + 1
        )
          throw new StructuredDocumentConflictError(
            RUNS,
            key,
            expectedRevision,
          );
        await transaction.writeDocument(RUNS, key, cloneStructuredJson(run), {
          expectedRevision: current.revision,
        });
        return cloneStructuredJson(run);
      });
    },
    async appendAudit(entry) {
      const key = `${entry.organizationId}/${entry.workspaceId}/${entry.deploymentId}/${entry.occurredAt}/${entry.auditId}`;
      await documents.writeDocument(AUDIT, key, cloneStructuredJson(entry), {
        expectedRevision: 0,
      });
    },
    async listAudit(organizationId, workspaceId, deploymentId, limit) {
      return (await documents.listDocuments(AUDIT))
        .map((entry) => entry.value as any)
        .filter(
          (entry) =>
            entry.organizationId === organizationId &&
            entry.workspaceId === workspaceId &&
            entry.deploymentId === deploymentId,
        )
        .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
        .slice(0, Math.max(1, Math.min(200, limit)))
        .map(cloneStructuredJson);
    },
  };
}

interface CurrentDeploymentPointer {
  readonly organizationId: SystemDeployment["organizationId"];
  readonly workspaceId: SystemDeployment["workspaceId"];
  readonly releaseId: SystemDeployment["releaseId"];
  readonly hostTargetId: string;
  readonly deploymentId: SystemDeploymentId;
}

const deploymentKey = (deployment: SystemDeployment) =>
  `${deployment.organizationId}/${deployment.workspaceId}/${deployment.deploymentId}`;
const runKey = (run: SystemDeploymentRun) =>
  `${run.organizationId}/${run.workspaceId}/${run.runId}`;
const currentDeploymentKey = (
  organizationId: string,
  workspaceId: string,
  releaseId: string,
  hostTargetId: string,
) => `${organizationId}/${workspaceId}/${releaseId}/${hostTargetId}`;
