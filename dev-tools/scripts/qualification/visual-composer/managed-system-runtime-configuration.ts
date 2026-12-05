import path from "node:path";

/** Fixed disposable-host input, never an application setting or public API.
 * Keep the original control-plane login unprivileged. Only the existing
 * runtime adapter receives the isolated container's provisioning credential. */
export function readManagedSystemQualificationConfiguration(env: NodeJS.ProcessEnv) {
  const enabled = env.MANAGED_REFERENCE_SYSTEM_WORKFLOW;
  const provisioner = env.MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL;
  if (enabled === undefined && provisioner === undefined) return undefined;
  const deny = () => {throw new Error("The isolated Managed System fixture configuration is invalid.");};
  if (enabled !== "1" || env.NODE_ENV !== "test" || env.MANAGED_REFERENCE_PROVIDED_DATASETS !== undefined || !provisioner) return deny();
  let admin: URL, application: URL;
  try {admin = new URL(provisioner); application = new URL(env.DATABASE_URL ?? "");} catch {return deny();}
  const runtimeRoot = env.SERVER_RUNTIME_ROOT ?? "";
  const identity = /^managed-([a-f0-9]{32})$/.exec(path.basename(path.dirname(runtimeRoot)))?.[1];
  if (!identity || !path.isAbsolute(runtimeRoot) || path.resolve(runtimeRoot) !== runtimeRoot || path.basename(runtimeRoot) !== "runtime" ||
      admin.protocol !== "postgresql:" || admin.hostname !== "127.0.0.1" || !/^[1-9][0-9]{0,4}$/.test(admin.port) || Number(admin.port) > 65535 ||
      admin.username !== "postgres" || !/^[a-f0-9]{64}$/.test(admin.password) || admin.pathname !== "/qualification_admin" || admin.search || admin.hash ||
      application.protocol !== admin.protocol || application.hostname !== admin.hostname || application.port !== admin.port ||
      application.username !== `aisb_q_runtime_${identity}` || application.pathname !== `/aisb_q_${identity}` ||
      !/^[a-f0-9]{64}$/.test(application.password) || application.search || application.hash || env.POSTGRES_SSL_MODE !== "disable") return deny();
  return {provisioningUrl: provisioner, credentialRoot: path.join(runtimeRoot, "system-runtime-secrets")};
}

/** Capture in the Root closure, then remove before the ordinary host or its
 * dependency preparer can copy the environment into a lower-trust worker. */
export function takeManagedSystemQualificationConfiguration(env: NodeJS.ProcessEnv) {
  const configuration = readManagedSystemQualificationConfiguration(env);
  delete env.MANAGED_REFERENCE_SYSTEM_WORKFLOW;
  delete env.MANAGED_REFERENCE_SYSTEM_PROVISIONING_URL;
  return configuration;
}
