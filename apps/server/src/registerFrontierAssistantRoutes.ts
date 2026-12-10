import type {Application} from "express";
import {FRONTIER_ASSISTANT_API_PATH} from "../../../modules/contracts/api";
import {createFrontierAssistantFailure} from "../../../modules/contracts/frontier-assistant";
import {registerFrontierAssistantApiRoutes} from "../../../modules/adapters/transport/api-express/frontier-assistant/registerFrontierAssistantApiRoutes";
import {getExpressAuthContext} from "../../../modules/adapters/transport/api-express/security/expressAuthContext";
import {getExpressOrganizationContext} from "../../../modules/adapters/transport/api-express/security/expressOrganizationContext";
import {originalModelMethod} from "../../../modules/application/use-cases/model/original-model-task-support";
import type {composeManagedFrontierAssistant} from "../../../modules/hosts/server/composition/composeManagedFrontierAssistant";
import type {resolveManagedHeadlessClientPolicy} from "../../../modules/hosts/server/security/resolveManagedHeadlessClientPolicy";

type Assistant = ReturnType<typeof composeManagedFrontierAssistant>;
type Policy = Pick<NonNullable<ReturnType<typeof resolveManagedHeadlessClientPolicy>>, "identify">;
function exactOrigin(value: string | undefined) {
  try {if (value && value.length <= 256) {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && parsed.origin === value) return value;
  }} catch {}
}

/** Register after the original security/organization middleware, before general
 * JSON parsing. Reuse that bootstrap's exact browser origin and verified policy;
 * do not reconstruct issuer or user authority inside the business Root. */
export function registerFrontierAssistantRoutes(app: Pick<Application, "post">, options: {
  readonly browserOrigin: string | undefined;
  readonly policy: Policy | undefined;
  readonly getAssistant: () => Assistant | undefined;
}) {
  const {browserOrigin, policy, getAssistant} = options, origin = exactOrigin(browserOrigin);
  const identify = policy ? originalModelMethod(policy, "identify") : undefined;
  const fixed = () => options.browserOrigin === browserOrigin && options.policy === policy && options.getAssistant === getAssistant &&
    (!policy || originalModelMethod(policy, "identify") === identify);
  let open = true;
  app.post(FRONTIER_ASSISTANT_API_PATH, (request, response, next) => {
    if (!open || !fixed() || !origin || !policy || !identify || request.headers.origin !== origin) {
      response.set({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
      response.status(403).json(createFrontierAssistantFailure("assistant.unavailable")); return;
    }
    next();
  });
  const retire = registerFrontierAssistantApiRoutes(app, {
    getService: () => open && fixed() && origin && policy && identify ? getAssistant()?.port : undefined,
    async resolveCaller(request, workspaceId, document) {
      if (!open || !fixed() || !policy || !identify || request.headers.origin !== origin) return;
      const assistant = getAssistant(); if (!assistant) return;
      const identity = Reflect.apply(identify, policy, [{purpose: "browser", auth: getExpressAuthContext(request),
        organization: getExpressOrganizationContext(request), organizationHeader: request.headers["x-organization-id"]}]) as ReturnType<Policy["identify"]>;
      if (!identity || identity.purpose !== "browser" || !open || !fixed() || getAssistant() !== assistant) return;
      const isCurrent = document.isCurrent, publishProof = document.publishProof;
      const current = () => open && fixed() && getAssistant() === assistant && Reflect.apply(isCurrent, document, []) === true;
      const caller = await assistant.resolveCaller(identity, workspaceId, Object.freeze({kind: document.kind, proof: document.proof,
        isCurrent: current, publishProof: (proof: string) => current() && Reflect.apply(publishProof, document, [proof]) === true && current()}));
      return current() ? caller : undefined;
    },
  });
  return () => {open = false; retire();};
}
