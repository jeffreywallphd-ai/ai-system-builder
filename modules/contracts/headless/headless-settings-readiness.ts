import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

const pythonDevices = ["auto", "cpu", "cuda"] as const;
const pythonDtypes = ["auto", "float16", "bfloat16", "float32"] as const;
const imageGpuTypes = ["auto", "nvidia", "amd", "intel", "cpu"] as const;
const pythonStatuses = ["not-checked", "stopped", "starting", "ready", "failed"] as const;

export interface HeadlessSettingsReadinessTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
}

export interface HeadlessSettingsReadiness extends HeadlessSettingsReadinessTarget {
  readonly pythonDevice: typeof pythonDevices[number];
  readonly pythonDtype: typeof pythonDtypes[number];
  readonly imageGpuType: typeof imageGpuTypes[number];
  readonly pythonRuntimeStatus: typeof pythonStatuses[number];
}

/** Configuration preferences and an existing lifecycle observation. No probe result. */
export function readHeadlessSettingsReadinessValue(raw: unknown, target: HeadlessSettingsReadinessTarget): HeadlessSettingsReadiness | undefined {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["hostIncarnationId", "workspaceId", "pythonDevice",
      "pythonDtype", "imageGpuType", "pythonRuntimeStatus"]);
    const {hostIncarnationId, workspaceId} = row;
    if (!isHeadlessHostIncarnationId(hostIncarnationId) || hostIncarnationId !== target.hostIncarnationId ||
        !isWorkspaceId(workspaceId) || workspaceId !== target.workspaceId || hasKnownPassiveCredential(workspaceId)) return;
    const pythonDevice = pythonDevices.find(value => value === row.pythonDevice);
    const pythonDtype = pythonDtypes.find(value => value === row.pythonDtype);
    const imageGpuType = imageGpuTypes.find(value => value === row.imageGpuType);
    const pythonRuntimeStatus = pythonStatuses.find(value => value === row.pythonRuntimeStatus);
    if (pythonDevice && pythonDtype && imageGpuType && pythonRuntimeStatus)
      return Object.freeze({hostIncarnationId, workspaceId, pythonDevice, pythonDtype, imageGpuType, pythonRuntimeStatus});
  } catch {return undefined;}
}
