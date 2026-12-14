import type {HeadlessModelImageApprovalRequest} from "./headless-model-image-plan";

/** Trusted configuration data only, never a user permission. Do not evaluate
 * an accessor or inherit an opt-in while forwarding it between shared codecs. */
export function hasHeadlessImagePlanCapability(value: unknown): boolean {
  try {
    if (!value || typeof value !== "object") return false;
    const flag = Object.getOwnPropertyDescriptor(value, "allowModelImageGeneration");
    return Boolean(flag && "value" in flag && flag.enumerable && flag.value === true);
  } catch {return false;}
}

/** Internal projection of already decoded proposal data. No inspection,
 * approval, supplier, native, resource or runtime authority is supplied. */
export function projectHeadlessModelImageBuildPlanStep({operation,
  input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}: HeadlessModelImageApprovalRequest) {
  return Object.freeze({operation, input: Object.freeze(input), effect: "generate-local-images" as const,
    externalProviderCalls: 0 as const, modelCalls: "required" as const,
    loadsModel: true as const, writesImageAssets: false as const,
    explicitImportRequired: true as const, generationApprovalRequired: true as const,
    checkpointBytes: "not-checked" as const, supplierTrust: "not-checked" as const,
    runtimeReadiness: "not-checked" as const, resourceAdmission: "not-checked" as const});
}
