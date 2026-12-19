// Private qualification fetch for the original app processes. This function is
// serialized by Playwright on Desktop. Keep all its executable code local.
type ContextPortfolioSelection =
  | {host: "desktop"; dataRoot: string; python: string; workerRoot: string; wrapper: string}
  | {host: "managed"; runtimeBase: string; jwksAddress: string};

export function installContextPortfolioFetch(
  electron: {app: {getPath(name: "userData"): string}} | undefined,
  selection: ContextPortfolioSelection,
  destination: {fetch: typeof fetch} = globalThis,
) {
  const original = destination.fetch;
  let workerBase: string | undefined;
  let identityAddress: string | undefined;
  let unexpected = false;
  let contextRead = false;
  let intact = {check() { return true; }};
  const policy = {
    workerOrigin(value: unknown) {
      if (typeof value !== "string" || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(value)) return undefined;
      const port = Number(value.slice("http://127.0.0.1:".length));
      return port >= 1024 && port <= 65535 ? value : undefined;
    },
    isContextStart(body: string): boolean {
      try {
        const value: unknown = JSON.parse(body);
        return value !== null && typeof value === "object" && "taskType" in value &&
          (value.taskType === "generate-context-artifact" || value.taskType === "context-artifact-operation");
      } catch { return false; }
    },
    refuse(): never { unexpected = true; throw new Error("The Context qualification refused an unexpected network request."); },
  };
  if (selection.host === "managed") {
    workerBase = policy.workerOrigin(selection.runtimeBase);
    let address: URL;
    try { address = new URL(selection.jwksAddress); } catch { return policy.refuse(); }
    if (!workerBase || address.protocol !== "https:" || address.hostname !== "127.0.0.1" ||
        !address.port || address.href !== selection.jwksAddress || address.pathname !== "/jwks" ||
        address.username || address.password || address.search || address.hash) policy.refuse();
    identityAddress = address.href;
  } else {
    if (destination !== globalThis || !electron || electron.app.getPath("userData") !== selection.dataRoot) policy.refuse();
    const childProcess = process.getBuiltinModule("node:child_process");
    const builtin = process.getBuiltinModule("node:module");
    if (!childProcess || !builtin) policy.refuse();
    const spawn = childProcess.spawn;
    const observer = {
      spawn(this: unknown, ...args: Parameters<typeof spawn>) {
        const [command, parameters, options] = args;
        const child = Reflect.apply(spawn, this, args);
        if (command === selection.python && options?.cwd === selection.workerRoot &&
            parameters?.length === 2 && parameters[0] === "-u" && parameters[1] === selection.wrapper) {
          const env = options.env;
          const origin = env?.PYTHON_RUNTIME_HOST === "127.0.0.1" &&
            policy.workerOrigin("http://127.0.0.1:" + env.PYTHON_RUNTIME_PORT);
          if (!origin || workerBase || !child.pid || env?.AISB_HEADLESS_DATASET_QUALIFICATION !== "1") unexpected = true;
          else workerBase = origin;
        }
        return child;
      },
    };
    childProcess.spawn = observer.spawn as typeof childProcess.spawn;
    builtin.syncBuiltinESMExports();
    intact = {check() { return childProcess.spawn === observer.spawn; }};
  }
  const witness = {
    async fetch(input: Parameters<typeof fetch>[0], init?: RequestInit) {
      if (typeof input !== "string" || input.length > 256 || !init) return policy.refuse();
      let url: URL, headers: Headers;
      try { url = new URL(input); headers = new Headers(init.headers); } catch { return policy.refuse(); }
      if (url.href !== input || url.username || url.password || url.search || url.hash) return policy.refuse();
      if (input === identityAddress) {
        if (init.method !== "GET" || init.body != null || [...headers].some(([name, value]) =>
          !["accept", "user-agent"].includes(name) || value.length > 256)) return policy.refuse();
      } else {
        if (url.origin !== workerBase || !/^Bearer [A-Za-z0-9._~-]{32,512}$/.test(headers.get("authorization") ?? "") ||
          [...headers.keys()].some(name => name !== "authorization" && name !== "content-type")) return policy.refuse();
        const probe = init.method === "GET" && ["/health", "/capabilities", "/models/status"].includes(url.pathname) &&
          init.body == null && !headers.has("content-type");
        const originalTask = init.method === "POST" && headers.get("content-type") === "application/json" &&
          typeof init.body === "string" && Buffer.byteLength(init.body) <= 128 * 1024 &&
          (url.pathname === "/tasks/start" ? policy.isContextStart(init.body) :
            /^\/tasks\/[A-Za-z0-9._:-]{1,128}\/context\/(?:read|cancel|completion)$/.test(url.pathname));
        const unload = init.method === "POST" && url.pathname === "/models/unload" && init.body == null &&
          headers.get("content-type") === "application/json";
        if (!probe && !originalTask && !unload) return policy.refuse();
        if (originalTask && url.pathname.endsWith("/context/read")) contextRead = true;
      }
      return original.call(destination, input, {...init, headers, redirect: "error"});
    },
    verify() { return intact.check() && destination.fetch === witness.fetch && contextRead && !unexpected; },
  };
  destination.fetch = witness.fetch;
  return witness;
}
