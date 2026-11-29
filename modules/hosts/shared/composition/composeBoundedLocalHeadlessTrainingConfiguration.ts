import {randomBytes} from "node:crypto";
import path from "node:path";
import {types} from "node:util";
import {createBoundedLocalTrainingStartupProfile, type BoundedLocalTrainingStartupProfile,
  type OriginalBoundedLocalTrainingConfiguration, type PythonRuntimeAdapterFoundation} from "../../../adapters/runtime/python";
import {createFilesystemLocalTrainingModelCopyStorage, createFilesystemLocalTrainingResultPublication} from "../../../adapters/storage/filesystem";
import {createOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureHeadlessTrainingMethod} from "./headlessTrainingPlanInputs";
import type {HeadlessTrainingStartConfiguration} from "./composeHeadlessModelTrainingStart";

export interface BoundedLocalHeadlessTrainingConfigurationOptions {
  readonly foundation: Pick<PythonRuntimeAdapterFoundation, "createBoundedLocalTrainingPort">;
  readonly startupProfile: BoundedLocalTrainingStartupProfile;
  readonly model: {readonly allowedSourceRoots: readonly string[]; readonly maximumFiles: number;
    readonly maximumFileBytes: number; readonly bufferBytes: number};
  readonly output: {readonly rootDirectory: string; readonly maximumFiles: number; readonly maximumFileBytes: number};
}

const unavailable = () => new Error("Headless local training configuration is unavailable.");
function need(value: unknown): asserts value {if (value !== true) throw unavailable();}
function record(raw: unknown, keys: readonly string[]) {
  need(!!raw && typeof raw === "object" && !types.isProxy(raw));
  const value = readStrictPassiveRecord(raw, keys); need(Object.keys(value).length === keys.length); return value;
}
function positive(value: unknown): value is number {return typeof value === "number" && Number.isSafeInteger(value) && value > 0;}
function localRoot(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2048 && path.isAbsolute(value) &&
    path.resolve(value) === value && path.parse(value).root !== value && !/^[\\/]{2}|[\x00-\x1f\x7f]/.test(value);
}

/** Host-only assembly, with no production defaults or IO during construction.
 * The original foundation owns admission and worker retirement. These adapters
 * implement ADR49 trusted-local storage, never strict Native/service custody. */
export function composeBoundedLocalHeadlessTrainingConfiguration(
  options: BoundedLocalHeadlessTrainingConfigurationOptions,
): HeadlessTrainingStartConfiguration {
  const row = record(options, ["foundation", "startupProfile", "model", "output"]);
  const createPort = captureHeadlessTrainingMethod<NonNullable<PythonRuntimeAdapterFoundation["createBoundedLocalTrainingPort"]>>(
    row.foundation, "createBoundedLocalTrainingPort");
  need(!!createPort);
  const profileRow = record(row.startupProfile, ["profileId", "profileFingerprint", "maximumDurationSeconds", "stagingRoot",
    "maximumModelBytes", "maximumOutputBytes", "minimumFreeBytes"]);
  const {profileFingerprint, ...profileInput} = profileRow;
  const startupProfile = createBoundedLocalTrainingStartupProfile(profileInput as unknown as
    Parameters<typeof createBoundedLocalTrainingStartupProfile>[0]);
  need(startupProfile.profileFingerprint === profileFingerprint);
  const model = record(row.model, ["allowedSourceRoots", "maximumFiles", "maximumFileBytes", "bufferBytes"]);
  const output = record(row.output, ["rootDirectory", "maximumFiles", "maximumFileBytes"]);
  need(positive(model.maximumFiles) && model.maximumFiles <= 256 && positive(model.maximumFileBytes) &&
    model.maximumFileBytes <= startupProfile.maximumModelBytes && positive(model.bufferBytes) &&
    model.bufferBytes >= 4096 && model.bufferBytes <= 1_048_576 && localRoot(output.rootDirectory) &&
    positive(output.maximumFiles) && output.maximumFiles <= 256 && positive(output.maximumFileBytes) &&
    output.maximumFileBytes <= startupProfile.maximumOutputBytes);
  const roots = model.allowedSourceRoots;
  need(Array.isArray(roots) && !types.isProxy(roots) && Object.getPrototypeOf(roots) === Array.prototype &&
    roots.length > 0 && roots.length <= 8 && Reflect.ownKeys(roots).length === roots.length + 1);
  const allowedSourceRoots: string[] = [];
  for (let index = 0; index < roots.length; index++) {
    const property = Object.getOwnPropertyDescriptor(roots, String(index));
    need(!!property && "value" in property && property.enumerable === true && localRoot(property.value));
    allowedSourceRoots.push(property.value);
  }
  const maximumDurationMs = startupProfile.maximumDurationSeconds * 1000;
  const modelLimits = Object.freeze({maximumFiles: model.maximumFiles, maximumFileBytes: model.maximumFileBytes,
    maximumTotalBytes: startupProfile.maximumModelBytes, maximumDurationMs, minimumFreeBytes: startupProfile.minimumFreeBytes,
    bufferBytes: model.bufferBytes});
  const outputRoot = output.rootDirectory;
  const outputLimits = Object.freeze({maximumFiles: output.maximumFiles, maximumFileBytes: output.maximumFileBytes,
    maximumTotalBytes: startupProfile.maximumOutputBytes, maximumDurationMs, minimumFreeBytes: startupProfile.minimumFreeBytes});
  Object.freeze(allowedSourceRoots);
  const configuration: OriginalBoundedLocalTrainingConfiguration = Object.freeze({startupProfile,
    observation: Object.freeze({allowedRootDirectories: allowedSourceRoots, maximumTotalBytes: startupProfile.maximumModelBytes,
      maximumDurationMs, bufferBytes: modelLimits.bufferBytes}),
    createModelCopy(input: Parameters<OriginalBoundedLocalTrainingConfiguration["createModelCopy"]>[0]) {
      return createFilesystemLocalTrainingModelCopyStorage({rootDirectory: startupProfile.stagingRoot,
        allowedSourceRoots, source: input.source, context: input.context, control: input.control, limits: modelLimits});
    },
    createOutputStorage(original: Parameters<NonNullable<OriginalBoundedLocalTrainingConfiguration["createOutputStorage"]>>[0]) {
      const {definition} = original;
      const assertCurrent = captureHeadlessTrainingMethod<typeof original.assertCurrent>(original, "assertCurrent");
      const assertAllowed = captureHeadlessTrainingMethod<typeof original.assertAllowed>(original, "assertAllowed");
      need(!!assertCurrent && !!assertAllowed);
      const context = Object.freeze({requestId: definition.requestId, workspaceId: definition.workspaceId,
        organizationId: createOrganizationId(definition.owner.organizationId), principalId: definition.owner.principalId});
      const publicationId = randomBytes(16).toString("hex");
      const publication = createFilesystemLocalTrainingResultPublication({rootDirectory: outputRoot, publicationId, context,
        limits: outputLimits, control: {assertCurrent, assertAllowed}});
      const owner = publication.originalOwner;
      const retainedFiles = Object.freeze({verifyFinalizedFiles: owner.verifyFinalizedFiles.bind(owner),
        inspectVerification: owner.inspectVerification.bind(owner)});
      return Object.freeze({storage: publication.storage, retainedFiles, context, publicationId,
        maximumFiles: outputLimits.maximumFiles, maximumFileBytes: outputLimits.maximumFileBytes,
        maximumTotalBytes: outputLimits.maximumTotalBytes, maximumDurationMs});
    },
  });
  const approvedLocalTraining = createPort(configuration);
  need(!!captureHeadlessTrainingMethod(approvedLocalTraining, "createSession"));
  return Object.freeze({approvedLocalTraining, stagingRoot: startupProfile.stagingRoot});
}
