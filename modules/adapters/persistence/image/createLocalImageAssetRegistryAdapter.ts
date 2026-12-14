import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {types} from "node:util";

import type { ImageAsset } from "../../../contracts/image";
import { isWorkspaceId } from "../../../contracts/workspace";
import type { WorkspaceId } from "../../../contracts/workspace";
import type {
  ImageAssetDescriptorListQuery,
  ImageAssetDescriptorListResult,
  ImageAssetDescriptorReadPort,
  ImageAssetRegistryPort,
  RegisterImageAssetInput,
  CreateImageAssetInput,
  ImageAssetCreatePort,
} from "../../../application/ports/image";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord, passiveTimestamp} from "../../../contracts/shared";
import {ArtifactId} from "../../../domain/artifact";
import { mutateDocumentRecord, readDocumentRecord, writeDocumentRecord, type StructuredDocumentStore,
  type DocumentMutationAuthority, type DocumentMutationPolicyReader } from "../shared";

interface ImageAssetRegistryDocument {
  assets?: Record<string, ImageAsset>;
}

export interface LocalImageAssetRegistryAdapterOptions {
  filePath: string;
  rootDirectory?: string;
  documents?: StructuredDocumentStore;
  now?: () => string;
  createAssetId?: () => string;
  /** Host-private original platform guard; never parsed from image data. */
  guardedCreation?: {
    readonly organizationId: OrganizationId;
    readonly workspaceId: WorkspaceId;
    readonly authority: DocumentMutationAuthority;
  };
}

export type LocalImageAssetRegistryAdapter = ImageAssetRegistryPort & ImageAssetDescriptorReadPort & ImageAssetCreatePort;

const creationUnavailable = () => new Error("The new image record could not be confirmed.");
const OriginalPromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
function originalCreationReturn(value: unknown): Promise<{ok: boolean; value?: unknown}> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== OriginalPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(OriginalPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== OriginalPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== OriginalPromise || !species ||
        species.get !== originalSpecies?.get || species.set !== originalSpecies?.set || species.value !== originalSpecies?.value) return;
    const observation = new OriginalPromise<{ok: boolean; value?: unknown}>(resolve => {
      Reflect.apply(originalThen, value, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return observation;
  } catch {return;}
}
function passive(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw creationUnavailable();
  return readStrictPassiveRecord(value, keys);
}
function ownMethod(object: object, key: string) {
  if (types.isProxy(object)) throw creationUnavailable();
  const field = Object.getOwnPropertyDescriptor(object, key);
  if (!field || !("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw creationUnavailable();
  return field.value as Function;
}
function creationInput(raw: unknown): Readonly<CreateImageAssetInput> {
  const row = passive(raw, ["workspaceId", "assetId", "artifactId", "source", "metadata"]);
  if (!isWorkspaceId(row.workspaceId) || typeof row.assetId !== "string" || row.assetId.length > 256 ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(row.assetId) || row.assetId.includes("..") ||
      ["constructor", "prototype", "__proto__"].includes(row.assetId) || typeof row.artifactId !== "string" ||
      row.artifactId.length > 2048 || row.artifactId.includes("..") || ArtifactId.from(row.artifactId).toString() !== row.artifactId ||
      (row.source !== "generated" && row.source !== "uploaded")) throw creationUnavailable();
  const metadata = row.metadata === undefined ? undefined : passive(row.metadata,
    ["requestId", "originalFileName", "prompt", "negativePrompt", "seed", "model", "engine", "workflowTemplateId", "width", "height", "createdAt"]);
  if (metadata) {
    for (const [key, value] of Object.entries(metadata)) {
      if (value === undefined) continue;
      if (["seed", "width", "height"].includes(key)) {
        if (typeof value !== "number" || !Number.isSafeInteger(value) || key !== "seed" && value < 1) throw creationUnavailable();
      } else if (typeof value !== "string" || value.length > (["prompt", "negativePrompt"].includes(key) ? 10_000 : 2048)) throw creationUnavailable();
    }
    if (metadata.createdAt !== undefined) passiveTimestamp(metadata.createdAt);
  }
  return Object.freeze({...row, ...(metadata ? {metadata: Object.freeze({...metadata})} : {})}) as unknown as Readonly<CreateImageAssetInput>;
}

/** Capture the optional role without changing ordinary registry behavior.
 * Missing/active/unsupported configuration leaves conditional creation denied. */
function originalCreation(options: LocalImageAssetRegistryAdapterOptions) {
  try {
    const keys = ["filePath", "rootDirectory", "documents", "now", "createAssetId", "guardedCreation"];
    const initial = passive(options, keys), creation = passive(initial.guardedCreation, ["organizationId", "workspaceId", "authority"]);
    if (Object.keys(creation).length !== 3 || !isOrganizationId(creation.organizationId) || !isWorkspaceId(creation.workspaceId) ||
        !initial.documents || typeof initial.documents !== "object" || types.isProxy(initial.documents) || typeof initial.filePath !== "string" ||
        initial.rootDirectory !== undefined && typeof initial.rootDirectory !== "string" ||
        initial.now !== undefined && (typeof initial.now !== "function" || types.isProxy(initial.now))) throw creationUnavailable();
    const documents = initial.documents as StructuredDocumentStore;
    const originalGuard = creation.authority as DocumentMutationAuthority;
    const guard = passive(originalGuard, ["assertCurrent", "assertAllowed"]);
    if (Object.keys(guard).length !== 2) throw creationUnavailable();
    const check = ownMethod(originalGuard, "assertCurrent"), allow = ownMethod(originalGuard, "assertAllowed"),
      owned = ownMethod(documents, "runInOwnedTransaction"), partition = ownMethod(documents, "forOrganization");
    const source = () => {
      const current = passive(options, keys), selected = passive(current.guardedCreation, ["organizationId", "workspaceId", "authority"]);
      const organization = Object.getOwnPropertyDescriptor(documents, "organizationId");
      const latestGuard = passive(originalGuard, ["assertCurrent", "assertAllowed"]);
      if (Object.keys(current).length !== Object.keys(initial).length || keys.some(key => current[key] !== initial[key]) ||
          Object.keys(selected).length !== 3 || Object.keys(creation).some(key => selected[key] !== creation[key]) ||
          Object.keys(latestGuard).length !== 2 ||
          ownMethod(originalGuard, "assertCurrent") !== check || ownMethod(originalGuard, "assertAllowed") !== allow ||
          ownMethod(documents, "runInOwnedTransaction") !== owned || ownMethod(documents, "forOrganization") !== partition ||
          organization && (!("value" in organization) || organization.value !== undefined)) throw creationUnavailable();
    };
    source();
    const controls: DocumentMutationAuthority = Object.freeze({
      assertCurrent() {
        source(); const result: unknown = Reflect.apply(check, originalGuard, []);
        if (result !== undefined) {originalCreationReturn(result); throw creationUnavailable();} source();
      },
      async assertAllowed(reader?: DocumentMutationPolicyReader) {
        source(); const observation = originalCreationReturn(Reflect.apply(allow, originalGuard, [reader]));
        if (!observation) throw creationUnavailable();
        const result = await observation; source(); if (!result.ok || result.value !== undefined) throw creationUnavailable();
      },
    });
    return {documents, source, controls, organizationId: creation.organizationId,
      workspaceId: creation.workspaceId, rootDirectory: (initial.rootDirectory as string | undefined) ?? dirname(initial.filePath)};
  } catch {return;}
}

async function readDocument(filePath: string, documents?: StructuredDocumentStore, rootDirectory?: string): Promise<ImageAssetRegistryDocument> {
  if (documents) return (await readDocumentRecord({ rootDirectory: rootDirectory ?? dirname(filePath), documents }, ".catalog/image-assets.json", { assets: {} })).value;
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as ImageAssetRegistryDocument;
    return parsed && typeof parsed === "object" ? parsed : { assets: {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { assets: {} };
    }
    throw error;
  }
}

async function writeDocument(filePath: string, document: ImageAssetRegistryDocument, documents?: StructuredDocumentStore, rootDirectory?: string): Promise<void> {
  if (documents) {
    await writeDocumentRecord({ rootDirectory: rootDirectory ?? dirname(filePath), documents }, ".catalog/image-assets.json", document);
    return;
  }
  await mkdir(dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(document, null, 2), "utf8");
  await rename(temporaryPath, filePath);
}

export function createLocalImageAssetRegistryAdapter(
  options: LocalImageAssetRegistryAdapterOptions,
): LocalImageAssetRegistryAdapter {
  const now = options.now ?? (() => new Date().toISOString());
  const createAssetId = options.createAssetId ?? (() => randomUUID());
  const creation = originalCreation(options);

  function assertWorkspaceId(workspaceId: WorkspaceId | string | undefined): asserts workspaceId is WorkspaceId {
    if (!isWorkspaceId(workspaceId)) {
      throw new Error("Workspace id is required for image asset registry operations.");
    }
  }

  function toImageAsset(input: RegisterImageAssetInput): ImageAsset {
    assertWorkspaceId(input.workspaceId);
    return {
      workspaceId: input.workspaceId,
      assetId: input.assetId ?? createAssetId(),
      artifactId: input.artifactId,
      source: input.source,
      metadata: {
        createdAt: input.metadata?.createdAt ?? now(),
        requestId: input.metadata?.requestId,
        originalFileName: input.metadata?.originalFileName,
        prompt: input.metadata?.prompt,
        negativePrompt: input.metadata?.negativePrompt,
        seed: input.metadata?.seed,
        model: input.metadata?.model,
        engine: input.metadata?.engine,
        workflowTemplateId: input.metadata?.workflowTemplateId,
        width: input.metadata?.width,
        height: input.metadata?.height,
      },
    };
  }

  return {
    async createImageAssetIfAbsent(raw) {
      try {
        if (!creation) throw creationUnavailable();
        const input = creationInput(raw); creation.source();
        if (input.workspaceId !== creation.workspaceId) throw creationUnavailable();
        creation.controls.assertCurrent();
        const createdAt = passiveTimestamp(input.metadata?.createdAt ?? now()); creation.source();
        const asset = toImageAsset({...input, metadata: {...input.metadata, createdAt}});
        Object.freeze(asset.metadata); Object.freeze(asset);
        const result = await mutateDocumentRecord(
          {rootDirectory: creation.rootDirectory, documents: creation.documents}, ".catalog/image-assets.json",
          {assets: {}} as ImageAssetRegistryDocument,
          current => {
            creation.source(); const document = passive(current, ["assets"]), assets = document.assets === undefined ? {} : document.assets;
            if (!assets || typeof assets !== "object" || Array.isArray(assets) || types.isProxy(assets) ||
                ![Object.prototype, null].includes(Object.getPrototypeOf(assets)) || Object.prototype.hasOwnProperty.call(assets, asset.assetId)) throw creationUnavailable();
            return {value: {assets: {...assets, [asset.assetId]: asset}}, result: {assetId: asset.assetId}};
          }, {authority: creation.controls, documentOrganizationId: creation.organizationId});
        creation.controls.assertCurrent();
        const acknowledgement = passive(result, ["assetId"]);
        if (Object.keys(acknowledgement).length !== 1 || acknowledgement.assetId !== asset.assetId) throw creationUnavailable();
        return Object.freeze({assetId: asset.assetId});
      } catch {throw creationUnavailable();}
    },
    async registerImageAsset(input) {
      assertWorkspaceId(input.workspaceId);
      const asset = toImageAsset(input);
      if (options.documents) {
        await mutateDocumentRecord(
          { rootDirectory: options.rootDirectory ?? dirname(options.filePath), documents: options.documents },
          ".catalog/image-assets.json",
          { assets: {} } as ImageAssetRegistryDocument,
          (document) => ({
            value: { ...document, assets: { ...(document.assets ?? {}), [asset.assetId]: asset } },
            result: undefined,
          }),
        );
      } else {
        const document = await readDocument(options.filePath);
        await writeDocument(options.filePath, {
          ...document,
          assets: { ...(document.assets ?? {}), [asset.assetId]: asset },
        });
      }
      return { assetId: asset.assetId };
    },
    async getImageAsset(workspaceId, assetId) {
      assertWorkspaceId(workspaceId);
      const document = await readDocument(options.filePath, options.documents, options.rootDirectory);
      const asset = document.assets?.[assetId] ?? null;
      return asset?.workspaceId === workspaceId ? asset : null;
    },
    async listImageAssetDescriptors(query: ImageAssetDescriptorListQuery): Promise<ImageAssetDescriptorListResult> {
      assertWorkspaceId(query?.workspaceId);
      const document = await readDocument(options.filePath, options.documents, options.rootDirectory);
      const limit = typeof query.limit === "number" && Number.isFinite(query.limit) && query.limit > 0
        ? Math.floor(query.limit)
        : 50;
      const searchText = query.searchText?.trim().toLowerCase();
      const sorted = Object.values(document.assets ?? {})
        .filter((asset) => asset.workspaceId === query.workspaceId)
        .sort((left, right) => left.assetId.localeCompare(right.assetId))
        .filter((asset) => {
          if (!searchText) return true;
          const haystack = [
            asset.assetId,
            asset.artifactId,
            asset.source,
            asset.metadata.originalFileName,
            asset.metadata.engine,
            asset.metadata.model,
          ].filter(Boolean).join(" ").toLowerCase();
          return haystack.includes(searchText);
        });
      const startIndex = query.cursor
        ? Math.max(0, sorted.findIndex((asset) => asset.assetId === query.cursor) + 1)
        : 0;
      const items = sorted.slice(startIndex, startIndex + limit);
      const next = sorted[startIndex + limit];
      return {
        items,
        ...(next && items.length ? { nextCursor: items[items.length - 1]!.assetId } : {}),
      };
    },
    async readImageAssetDescriptor(workspaceId, assetId) {
      assertWorkspaceId(workspaceId);
      const document = await readDocument(options.filePath, options.documents, options.rootDirectory);
      const asset = document.assets?.[assetId] ?? null;
      return asset?.workspaceId === workspaceId ? asset : null;
    },
  };
}
