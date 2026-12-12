import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {raw, type Application, type Request, type Response} from "express";
import type {WorkspaceId} from "../../../../contracts/workspace";
import {FRONTIER_ASSISTANT_API_PATH as path, FRONTIER_ASSISTANT_DOCUMENT_HEADER as documentHeader,
  readFrontierAssistantApiRequest, readFrontierAssistantApiResponse} from "../../../../contracts/api";
import {FRONTIER_ASSISTANT_WIRE_LIMITS as C, createFrontierAssistantFailure, type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantHostPort} from "../../../../application/ports/frontier-assistant";
import {getExpressAuthContext} from "../security/expressAuthContext";
import {getExpressOrganizationContext} from "../security/expressOrganizationContext";
import {hasPassiveQuestionResponse} from "../../shared/headless-user-input-boundary";

/** Private adapter-to-Root delivery context. Only the Root mints/validates an
 * original document. A supplied header or operation kind grants no permission. */
export interface FrontierAssistantApiDocumentControl {
  readonly kind: FrontierAssistantCommand["kind"];
  readonly proof: string | undefined;
  readonly isCurrent: () => boolean;
  readonly publishProof: (proof: string) => boolean;
}

const callerFields = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "isCurrent", "authorize"] as const;
/** Snapshot passive original identity before execution; a current callback alone
 * cannot certify an unchanged frame/document or client after a policy wait. */
function captureCaller(caller: InAppAssistantCaller) {
  if (types.isProxy(caller)) throw new Error("Assistant caller is unavailable.");
  const original = readStrictPassiveRecord(caller, callerFields);
  if (Object.keys(original).length !== callerFields.length || !original.key || typeof original.key !== "object" || types.isProxy(original.key) ||
      typeof original.isCurrent !== "function" || types.isProxy(original.isCurrent) ||
      typeof original.authorize !== "function" || types.isProxy(original.authorize)) throw new Error("Assistant caller is unavailable.");
  const same = () => {const latest = readStrictPassiveRecord(caller, callerFields);
    return Object.keys(latest).length === callerFields.length && callerFields.every(key => latest[key] === original[key]);};
  return Object.freeze({identity: Object.freeze(original), current() {
    try {
      if (!same()) return false;
      const value: unknown = Reflect.apply(original.isCurrent as Function, caller, []);
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return value === true && same();
    } catch {return false;}
  }, authorize: () => Reflect.apply(original.authorize as Function, caller, ["read"])});
}

/** Register after existing TLS, authentication and organization middleware.
 * The original Root resolves a current authenticated browser document. A bearer
 * token, organization header or workspace selection alone is not that document. */
export function registerFrontierAssistantApiRoutes(app: Pick<Application, "post">, options: {
  readonly getService: () => InAppAssistantHostPort | undefined;
  readonly resolveCaller: (request: Request, workspaceId: WorkspaceId,
    document: FrontierAssistantApiDocumentControl) => Promise<InAppAssistantCaller | undefined>;
}) {
  const {getService, resolveCaller} = options;
  const parse = raw({limit: C.requestBytes, inflate: false, type: () => true});
  const pending = new Set<Response>(); let open = true;
  app.post(path, (request, response) => {
    response.set({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
    const fail = (status: number) => {if (!response.destroyed && !response.headersSent)
      response.status(status).json(createFrontierAssistantFailure("assistant.unavailable"));};
    const auth = getExpressAuthContext(request), organization = getExpressOrganizationContext(request);
    if (request.method !== "POST" || request.originalUrl !== path || !auth?.authenticated || !organization ||
        auth.principal.principalId !== organization.principalId || request.headers["x-organization-id"] !== organization.organizationId) return fail(403);
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers["content-type"] ?? "")) return fail(415);
    if (!open || pending.size >= 8) return fail(503);
    let service: InAppAssistantHostPort | undefined, execute: InAppAssistantHostPort["execute"];
    try {service = getService(); if (!service) return fail(503); execute = service.execute;} catch {return fail(503);}
    pending.add(response);
    const deadline = performance.now() + 12000;
    const timer = setTimeout(() => response.destroy(), 12000);
    const cleanup = () => {clearTimeout(timer); pending.delete(response);};
    response.once("close", cleanup);
    const current = () => open && pending.has(response) && !response.destroyed && performance.now() < deadline &&
      options.getService === getService && options.resolveCaller === resolveCaller && getService() === service && service.execute === execute &&
      getExpressAuthContext(request) === auth && getExpressOrganizationContext(request) === organization &&
      request.headers["x-organization-id"] === organization.organizationId;
    parse(request, response, error => {
      void (async () => {
        if (error) return fail(error.status === 413 ? 413 : 400);
        if (!current() || !Buffer.isBuffer(request.body) || request.body.length === 0 || request.body.length > C.requestBytes) return fail(400);
        let value: unknown;
        try {value = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(request.body));} catch {return fail(400);}
        const input = readFrontierAssistantApiRequest(value); if (!input) return fail(400);
        const proof = request.headers[documentHeader];
        if (proof !== undefined && (typeof proof !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(proof))) return fail(403);
        let issuedProof: string | undefined;
        const document = Object.freeze<FrontierAssistantApiDocumentControl>({kind: input.payload.kind, proof,
          isCurrent: current,
          publishProof(selected) {
            if (!current() || input.payload.kind !== "open" || proof !== undefined || issuedProof !== undefined ||
                typeof selected !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(selected)) return false;
            issuedProof = selected; return true;
          }});
        const caller = await resolveCaller(request, input.payload.workspaceId, document);
        const captured = caller ? captureCaller(caller) : undefined;
        const owned = () => current() && captured?.current() === true &&
          captured.identity.organizationId === organization.organizationId && captured.identity.principalId === organization.principalId &&
          captured.identity.workspaceId === input.payload.workspaceId;
        if (!caller || !owned()) return fail(403);
        const result = await Reflect.apply(execute, service, [input, caller]);
        if (!owned() || await captured!.authorize() !== true || !owned()) return fail(403);
        if (!hasPassiveQuestionResponse(result)) return fail(503);
        const copied = readFrontierAssistantApiResponse(result, input);
        if (!copied || Buffer.byteLength(JSON.stringify(copied), "utf8") > C.responseBytes || !owned()) return fail(503);
        if (issuedProof !== undefined) {
          response.set(documentHeader, issuedProof);
          response.append("Access-Control-Expose-Headers", documentHeader);
        }
        response.json(copied);
      })().catch(() => fail(503)).finally(cleanup);
    });
  });
  // Stop request delivery, not the original accepted job. Host shutdown owns
  // service.close() and original physical settlement separately.
  return () => {open = false; for (const response of pending) response.destroy();};
}
