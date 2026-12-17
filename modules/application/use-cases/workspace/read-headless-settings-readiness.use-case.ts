import {readHeadlessSettingsReadinessValue, type HeadlessSettingsReadinessTarget} from "../../../contracts/headless/headless-settings-readiness";
import {findApplicationSettingDefinition, IMAGE_GENERATION_GPU_TYPE_SETTING_KEY} from "../../../contracts/settings";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApplicationSettingsPort} from "../../ports/settings/application-settings.port";
import {copyHeadlessAssetPlanningData} from "../asset/headless-asset-planning-data";

const keys = ["runtime.python.defaultDevice", "runtime.python.defaultTorchDtype", IMAGE_GENERATION_GPU_TYPE_SETTING_KEY] as const;
const denied = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;

/** Read existing nonsecret preferences and the already retained Python state. */
export class ReadHeadlessSettingsReadinessUseCase {
  constructor(private readonly dependencies: {
    readonly settings: Pick<ApplicationSettingsPort, "readValues">;
    readonly readPythonStatus?: () => unknown;
  }) {}

  async execute(target: HeadlessSettingsReadinessTarget, stillAllowed: () => boolean | Promise<boolean>) {
    const {settings, readPythonStatus} = this.dependencies;
    try {
      if (await stillAllowed() !== true) return denied;
      const rows = copyHeadlessAssetPlanningData(await settings.readValues({keys: [...keys]}));
      if (await stillAllowed() !== true) return denied;
      if (!Array.isArray(rows) || rows.length !== keys.length) return unavailable;
      const effective = new Map<string, unknown>();
      for (const raw of rows) {
        const {key, configured, value, masked, maskedValue} = readStrictPassiveRecord(raw, ["key", "configured", "value", "masked", "maskedValue", "updatedAt"]);
        const allowed = keys.find(selected => selected === key);
        if (!allowed || effective.has(allowed) || typeof configured !== "boolean" || (masked !== undefined && masked !== false) || maskedValue !== undefined ||
            (!configured && value !== undefined) || (configured && typeof value !== "string")) return unavailable;
        effective.set(allowed, configured ? value : findApplicationSettingDefinition(allowed)?.defaultValue);
      }
      const pythonStatus = readPythonStatus?.();
      if (pythonStatus !== undefined && typeof pythonStatus !== "string") return unavailable;
      const value = readHeadlessSettingsReadinessValue({hostIncarnationId: target.hostIncarnationId, workspaceId: target.workspaceId,
        pythonDevice: effective.get(keys[0]), pythonDtype: effective.get(keys[1]), imageGpuType: effective.get(keys[2]),
        pythonRuntimeStatus: pythonStatus ?? "not-checked"}, target);
      if (await stillAllowed() !== true) return denied;
      return value ? {ok: true, value} as const : unavailable;
    } catch {return unavailable;}
  }
}
