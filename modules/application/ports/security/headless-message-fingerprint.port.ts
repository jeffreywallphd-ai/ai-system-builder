import type { OrganizationId } from "../../../contracts/organization";

/** Opaque lease: neither application settings nor transports can read the key. */
export interface HeadlessMessageFingerprintLease {
  fingerprint(value: string): string;
  /** Replacement, clearing, storage failure or a changed record retires this lease. */
  isCurrent(): Promise<boolean>;
}

export interface HeadlessMessageKeyStorePort {
  getOrCreate(organizationId: OrganizationId): Promise<HeadlessMessageFingerprintLease | undefined>;
  replace(organizationId: OrganizationId, customKey: string): Promise<void>;
  disable(organizationId: OrganizationId): Promise<void>;
}
