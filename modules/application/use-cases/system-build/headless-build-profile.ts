import {types} from "node:util";
import {normalizeAssetImplementationDeploymentProfile, normalizeAssetImplementationTrustLevel} from "../../../contracts/asset-implementation";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {copyHeadlessAssetPlanningData, freezeHeadlessAssetPlanningData} from "../asset/headless-asset-planning-data";
import type {GuidedSystemBuildProfile} from "./guided-system-build.use-cases";

const fields = ["id", "label", "deploymentProfile", "availableCapabilities", "permittedTrustLevels",
  "hostApiVersion", "runtimeAbiVersion", "toolchainProfile"];
const unavailable = () => new Error("The trusted build profile is unavailable.");
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 &&
  value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value) && !hasKnownPassiveCredential(value);

/** Trusted configuration only, never a request-controlled policy. Capture the
 * original own passive value once; permission/registration revocation stays live.
 * Reuse existing enum grammar and bounded passive capture, with no new limits. */
export function captureHeadlessSystemBuildProfile(options: unknown): GuidedSystemBuildProfile {
  try {
    if (!options || typeof options !== "object" || types.isProxy(options)) throw unavailable();
    const property = Object.getOwnPropertyDescriptor(options, "profile");
    if (!property?.enumerable || !("value" in property) || types.isProxy(property.value)) throw unavailable();
    const raw = readStrictPassiveRecord(property.value, fields);
    // An explicitly undefined optional ABI has the same original guided-build
    // meaning as an omitted ABI. Required fields still fail passive validation.
    if (raw.runtimeAbiVersion === undefined) delete raw.runtimeAbiVersion;
    const value = copyHeadlessAssetPlanningData(raw) as Record<string, unknown>;
    if (![value.id, value.label, value.hostApiVersion, value.toolchainProfile].every(text) ||
        typeof value.deploymentProfile !== "string" ||
        normalizeAssetImplementationDeploymentProfile(value.deploymentProfile) !== value.deploymentProfile ||
        !Array.isArray(value.availableCapabilities) || !value.availableCapabilities.every(text) ||
        !Array.isArray(value.permittedTrustLevels) || value.permittedTrustLevels.some(level =>
          typeof level !== "string" || normalizeAssetImplementationTrustLevel(level) !== level) ||
        (value.runtimeAbiVersion !== undefined && (typeof value.runtimeAbiVersion !== "string" ||
          value.runtimeAbiVersion !== "" && !text(value.runtimeAbiVersion)))) throw unavailable();
    freezeHeadlessAssetPlanningData(value);
    return value as unknown as GuidedSystemBuildProfile;
  } catch {throw unavailable();}
}
