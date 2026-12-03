import {copyBoundedPassiveData,readStrictPassiveRecord} from "../shared";
import {isWorkspaceId,type WorkspaceId} from "../workspace";
import {normalizeSystemBuilderSystemId,normalizeSystemBuilderRevisionId,type SystemBuilderSystemId,type SystemBuilderRevisionId} from "../system-builder";
import {normalizeSystemBuildId,normalizeSystemBuildDigest,normalizeSystemReleaseId,type SystemBuildId,type SystemBuildDigest,type SystemReleaseId} from "../system-build";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";

/** A correlated publication receipt, not deployment, runtime or current file-integrity proof. */
export interface HeadlessSystemReleaseReference {
  readonly workspaceId:WorkspaceId;readonly systemId:SystemBuilderSystemId;readonly revisionId:SystemBuilderRevisionId;
  readonly buildId:SystemBuildId;readonly releaseId:SystemReleaseId;readonly lockDigest:SystemBuildDigest;readonly releaseDigest:SystemBuildDigest;
}
export function readHeadlessSystemReleaseReference(raw:unknown):HeadlessSystemReleaseReference {
  const value=readStrictPassiveRecord(copyBoundedPassiveData(raw),["workspaceId","systemId","revisionId","buildId","releaseId","lockDigest","releaseDigest"]);
  if(Object.keys(value).length!==7||!isWorkspaceId(value.workspaceId)||typeof value.lockDigest!=="string"||typeof value.releaseDigest!=="string")throw Error("The release reference is unavailable.");
  const system=readHeadlessSystemLifecycleIdentity(value.systemId),revision=readHeadlessSystemLifecycleIdentity(value.revisionId),build=readHeadlessSystemLifecycleIdentity(value.buildId),
    release=readHeadlessSystemLifecycleIdentity(value.releaseId),lockDigest=normalizeSystemBuildDigest(value.lockDigest),releaseDigest=normalizeSystemBuildDigest(value.releaseDigest);
  if(normalizeSystemBuilderSystemId(system)!==system||normalizeSystemBuilderRevisionId(revision)!==revision||normalizeSystemBuildId(build)!==build||
      normalizeSystemReleaseId(release)!==release||lockDigest!==value.lockDigest||releaseDigest!==value.releaseDigest||release!==`system-release:${releaseDigest.slice(7)}`)
    throw Error("The release reference is unavailable.");
  return {workspaceId:value.workspaceId,systemId:normalizeSystemBuilderSystemId(system),revisionId:normalizeSystemBuilderRevisionId(revision),
    buildId:normalizeSystemBuildId(build),releaseId:normalizeSystemReleaseId(release),lockDigest,releaseDigest};
}
