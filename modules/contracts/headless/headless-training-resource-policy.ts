import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";

/** Exact descriptive limits, never approval, capacity or runtime authority. The
 * owning host must compare every field against its independently active policy. */
export interface HeadlessTrainingResourcePolicy {
  readonly schema: "headless-training-resource-policy-v1";
  readonly memoryBytes: number;
  readonly maximumModelBytes: number;
  readonly maximumResultBytes: number;
  readonly maximumDurationSeconds: number;
  readonly minimumFreeDiskBytes: number;
  readonly policyDigest: string;
}

export function readHeadlessTrainingResourcePolicy(value: unknown): HeadlessTrainingResourcePolicy | undefined {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["schema", "memoryBytes", "maximumModelBytes",
      "maximumResultBytes", "maximumDurationSeconds", "minimumFreeDiskBytes", "policyDigest"]);
    if (Object.keys(row).length !== 7 || row.schema !== "headless-training-resource-policy-v1" ||
        typeof row.policyDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(row.policyDigest)) return;
    const integer = (value: unknown, maximum: number): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= maximum;
    for (const key of ["memoryBytes", "maximumModelBytes", "maximumResultBytes"] as const)
      if (!integer(row[key], 1024 ** 4) || row[key] % (1024 ** 2) !== 0) return;
    if (!integer(row.maximumDurationSeconds, 86_400) || !integer(row.minimumFreeDiskBytes, 1024 ** 4)) return;
    return Object.freeze({schema: "headless-training-resource-policy-v1", memoryBytes: row.memoryBytes as number,
      maximumModelBytes: row.maximumModelBytes as number, maximumResultBytes: row.maximumResultBytes as number,
      maximumDurationSeconds: row.maximumDurationSeconds, minimumFreeDiskBytes: row.minimumFreeDiskBytes,
      policyDigest: row.policyDigest});
  } catch {return;}
}
