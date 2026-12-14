import type {HeadlessAutomationInvocation} from "../headless-automation";
import type {GeneratedImageOutputInspectionTarget} from "./approved-generated-image-output-read.port";

/** Private selection from the original review owner. These facts are not
 * permission, proof of task lineage or a new image-format inspection. */
export interface GeneratedImageBytePublicationTarget {
  readonly source: Readonly<GeneratedImageOutputInspectionTarget>;
  readonly organizationId: string;
  readonly workspaceId: string;
  readonly publicationId: string;
  readonly byteLength: number;
  readonly sha256: string;
}

export interface GeneratedImageBytePublicationAuthority {
  readonly target: Readonly<GeneratedImageBytePublicationTarget>;
  readonly authorizeRead: () => Promise<void>;
  readonly authorizeWrite: () => Promise<void>;
  readonly assertCurrent: () => void;
}

/** A local byte acknowledgement only. Artifact/binding/catalog and image
 * registration, import consent and native task retirement remain separate. */
export interface GeneratedImageBytePublicationResult {
  readonly organizationId: string;
  readonly workspaceId: string;
  readonly publicationId: string;
  readonly storageKey: string;
  readonly mediaType: "image/png";
  readonly byteLength: number;
  readonly sha256: string;
}

/** Preparation is inert. Retain the original one-use invocation before entry.
 * The original import owner must obtain separate consent before invoking it.
 * Settlement joins local source/destination IO, not publication recovery,
 * immutable storage, native runtime exit or broader cleanup authority. */
export interface GeneratedImageBytePublicationPort {
  preparePublication(target: Readonly<GeneratedImageBytePublicationTarget>, authority: GeneratedImageBytePublicationAuthority):
    HeadlessAutomationInvocation<Readonly<GeneratedImageBytePublicationResult>> | undefined;
}
