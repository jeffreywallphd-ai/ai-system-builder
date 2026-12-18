export const DESKTOP_ASSISTANT_WORKFLOW_TITLE = "packaged Desktop assistant builds a multi-component System through original approvals";
export const DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS = Object.freeze([
  "node_modules/@playwright/test/cli.js", "test", "--config=dev-tools/config/playwright.visual-composer.config.ts",
  "--project=packaged-desktop", "--workers=1", "--retries=0", "--forbid-only",
  `--grep=${DESKTOP_ASSISTANT_WORKFLOW_TITLE}$`, "packaged-desktop-frontier-assistant.e2e.spec.ts",
]);
export const DESKTOP_ASSET_ASSISTANT_WORKFLOW_TITLE = "packaged Desktop assistant publishes and withdraws one Asset release";

export function desktopAssetAssistantPlaywrightArguments(args: readonly string[], environment: unknown) {
  if (args.length) throw new Error("The Desktop Asset assistant runs only its fixed packaged case.");
  requireDesktopAssistantFocusConsent(environment);
  return DESKTOP_ASSISTANT_WORKFLOW_ARGUMENTS.map(value => value.startsWith("--grep=")
    ? `--grep=${DESKTOP_ASSET_ASSISTANT_WORKFLOW_TITLE}$`
    : value);
}

const DESKTOP_ASSISTANT_ORDINARY_TEST_MS = 450_000;
const DESKTOP_ASSISTANT_ASSET_TEST_MS = 1_200_000;
const DESKTOP_ASSISTANT_ASSET_DISPATCH_MS = 1_020_000;

export class DesktopAssistantDispatchBudgetError extends Error {
  constructor() {super("The Desktop Asset assistant dispatch budget has expired.");}
}

export function createDesktopAssistantQualificationTiming(
  assetPortfolio: boolean, profile: string | undefined, now = () => performance.now(),
) {
  if (profile !== undefined && (profile !== "1" || !assetPortfolio))
    throw new Error("The extended Desktop assistant timing requires the explicit Asset profile.");
  const extended = profile === "1";
  const deadline = extended ? now() + DESKTOP_ASSISTANT_ASSET_DISPATCH_MS : undefined;
  return {
    portfolioTiming: extended ? "desktop" as const : undefined,
    testTimeoutMs: extended ? DESKTOP_ASSISTANT_ASSET_TEST_MS : DESKTOP_ASSISTANT_ORDINARY_TEST_MS,
    dispatchBudgetMs: extended ? DESKTOP_ASSISTANT_ASSET_DISPATCH_MS : undefined,
    beforeDispatch() {
      if (deadline === undefined) return undefined;
      const remaining = Math.floor(deadline - now());
      if (remaining <= 0) throw new DesktopAssistantDispatchBudgetError();
      return {timeout: Math.min(8_000, remaining)};
    },
  };
}

// Reuse the already authorized Desktop decision-focus preference and its inert
// preflight. Actual focused-window decisions and native permissions still apply.
import {requireDesktopAssetFocusConsent as requireDesktopAssistantFocusConsent} from "./desktop-asset-workflow-profile";
export {requireDesktopAssistantFocusConsent};
import {lstatSync, readFileSync, realpathSync} from "node:fs";
import path from "node:path";
import {Script} from "node:vm";
import {transpileModule, ScriptTarget, ModuleKind, DiagnosticCategory} from "typescript";
import {createServer} from "node:http";
import type {Socket} from "node:net";
import {randomBytes} from "node:crypto";
import type {installAssistantWorkflowProtocol, installAssistantWorkflowLoopback, AssistantWorkflowProtocol,
  AssistantWorkflowGlobal, AssistantWorkflowLoopbackSelection} from "./assistant-workflow-protocol";


/** Compile only the fixed repository-owned test module without the test
 * runner's keep-name helpers. Its self-contained function is serialized by
 * Playwright into the isolated main process; no source evaluator enters the app. */
function readFixedAssistantInstallers() {
  const root = realpathSync(process.cwd());
  const file = path.join(root, "dev-tools", "scripts", "qualification", "visual-composer", "assistant-workflow-protocol.ts");
  const value = lstatSync(file);
  if (!value.isFile() || value.isSymbolicLink() || value.nlink !== 1 || value.size > 64 * 1024 || realpathSync(file) !== file)
    throw new Error("The fixed controlled protocol source is unavailable.");
  const source = readFileSync(file, "utf8");
  const compiled = transpileModule(source, {compilerOptions: {target: ScriptTarget.ES2022, module: ModuleKind.CommonJS}, reportDiagnostics: true});
  if (Buffer.byteLength(compiled.outputText) > 64 * 1024 || compiled.diagnostics?.some(item => item.category === DiagnosticCategory.Error))
    throw new Error("The fixed controlled protocol did not compile.");
  const owner: {exports: {installAssistantWorkflowProtocol?: typeof installAssistantWorkflowProtocol;
    installAssistantWorkflowLoopback?: typeof installAssistantWorkflowLoopback}} = {exports: {}};
  new Script(compiled.outputText, {filename: "fixed-assistant-qualification-protocol"}).runInNewContext(owner, {timeout: 1000});
  const {installAssistantWorkflowProtocol: protocol, installAssistantWorkflowLoopback: loopback} = owner.exports;
  if (typeof protocol !== "function" || typeof loopback !== "function") throw new Error("The fixed protocol installers are unavailable.");
  return {protocol, loopback};
}
export function readAssistantWorkflowInstaller(): typeof installAssistantWorkflowProtocol {return readFixedAssistantInstallers().protocol;}
export function readAssistantWorkflowLoopbackInstaller(): typeof installAssistantWorkflowLoopback {return readFixedAssistantInstallers().loopback;}

interface ProviderRoundSample {
  readonly responseFlushMs: number;
  readonly continuationMs: number;
  readonly observerDelayMs: number;
}

interface PendingProviderRound {
  readonly revision: number;
  readonly releasedAt: number;
  flushedAt?: number;
  continuedAt?: number;
}

/** One bounded, owned local provider fixture. It has no app/tool executor.
 * Actual tool outputs arrive only in the app's next original provider request. */
export async function startAssistantWorkflowServer(options: {measureProviderRounds?: boolean} = {}): Promise<{
  selection: AssistantWorkflowLoopbackSelection;
  protocol: AssistantWorkflowProtocol;
  readRoundTiming(revision: number): ProviderRoundSample | undefined;
  close(): Promise<void>;
}> {
  const sandbox = {Response, Headers, AbortSignal, TextEncoder, console: {info() {}}} as unknown as AssistantWorkflowGlobal;
  new Script("(" + readAssistantWorkflowInstaller().toString() + ")()", {filename: "fixed-assistant-provider-fixture"})
    .runInNewContext(sandbox, {timeout: 1000});
  const originalProtocol = sandbox.__aisbAssistantQualification!, controlledFetch = sandbox.fetch;
  if (!originalProtocol || typeof controlledFetch !== "function") throw new Error("The controlled provider fixture is unavailable.");
  const measure = options.measureProviderRounds === true;
  let round: PendingProviderRound | undefined;
  const protocol: AssistantWorkflowProtocol = Object.freeze({
    snapshot() {return JSON.parse(JSON.stringify(originalProtocol.snapshot())) as ReturnType<AssistantWorkflowProtocol["snapshot"]>;},
    tool(name: string, args: string) {
      if (!measure) return originalProtocol.tool(name, args);
      const revision = originalProtocol.snapshot().revision;
      const releasedAt = performance.now();
      originalProtocol.tool(name, args);
      round = {revision, releasedAt};
    },
    text() {originalProtocol.text();},
    retireClosedToolTurn() {originalProtocol.retireClosedToolTurn();},
    close() {originalProtocol.close();}, enableDiagnostics() {originalProtocol.enableDiagnostics();},
  });
  const nonce = randomBytes(32).toString("hex"), sockets = new Set<Socket>();
  let active = false, closed = false, requests = 0;
  const server = createServer((request, response) => {
    const refuse = () => {if (!response.headersSent) response.writeHead(403, {"content-type": "application/json"}); response.end('{"error":"qualification.refused"}');};
    if (closed || active || requests >= 128 || request.method !== "POST" || request.url !== "/provider" ||
        request.headers["x-aisb-qualification"] !== nonce || request.headers.authorization !== undefined ||
        request.headers["content-encoding"] !== undefined || request.headers["content-type"] !== "application/json") {refuse(); return;}
    active = true; requests++;
    const control = new AbortController();
    const abort = () => {if (!response.writableEnded) control.abort();};
    response.once("close", abort);
    void (async () => {
      try {
        const chunks: Buffer[] = []; let total = 0;
        for await (const chunk of request) {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += bytes.length; if (total > 256 * 1024) throw new Error("The fixed request bound was exceeded.");
          chunks.push(bytes);
        }
        const result = controlledFetch("https://api.openai.com/v1/responses", {method: "POST",
          headers: {authorization: "Bearer synthetic-assistant-workflow-key"}, body: Buffer.concat(chunks).toString("utf8"), signal: control.signal});
        const providerState = measure ? originalProtocol.snapshot() : undefined;
        if (round && providerState?.pending && providerState.revision === round.revision + 1 && providerState.result !== undefined)
          round.continuedAt = performance.now();
        const body = await (await result).text();
        if (Buffer.byteLength(body) > 64 * 1024 || control.signal.aborted) throw new Error("The fixed response is unavailable.");
        response.writeHead(200, {"content-type": "text/event-stream", "cache-control": "no-store"});
        if (round && providerState?.pending && providerState.revision === round.revision) {
          const completed = round;
          response.once("finish", () => {
            if (round === completed) completed.flushedAt = performance.now();
          });
        }
        response.end(body);
      } catch {if (!response.destroyed) response.destroy();}
      finally {active = false; response.removeListener("close", abort);}
    })();
  });
  server.maxConnections = 2; server.headersTimeout = 5000; server.requestTimeout = 70_000; server.timeout = 75_000; server.keepAliveTimeout = 2000;
  server.on("connection", socket => {sockets.add(socket); socket.once("close", () => sockets.delete(socket));});
  await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", () => {server.removeListener("error", reject); resolve();});});
  const address = server.address();
  if (!address || typeof address === "string") {server.close(); throw new Error("The owned provider listener is unavailable.");}
  return {
    selection: Object.freeze({url: `http://127.0.0.1:${address.port}/provider`, nonce}), protocol,
    readRoundTiming(revision) {
      if (!round || revision !== round.revision + 1 || round.flushedAt === undefined || round.continuedAt === undefined) return;
      const {releasedAt, flushedAt, continuedAt} = round;
      round = undefined;
      const seenAt = performance.now();
      if (releasedAt > flushedAt || flushedAt > continuedAt || continuedAt > seenAt) return;
      return Object.freeze({
        responseFlushMs: Math.round(flushedAt - releasedAt),
        continuationMs: Math.round(continuedAt - flushedAt),
        observerDelayMs: Math.round(seenAt - continuedAt),
      });
    },
    async close() {
      if (closed) return;
      closed = true; protocol.close();
      const originalSockets = [...sockets];
      const socketClosures = originalSockets.map(socket => socket.closed ? Promise.resolve() :
        new Promise<void>(resolve => socket.once("close", () => resolve())));
      const listenerClosed = new Promise<void>((resolve, reject) =>
        server.close(error => error ? reject(new Error("The owned provider listener did not close.")) : resolve()));
      for (const socket of originalSockets) socket.destroy();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([Promise.all([listenerClosed, ...socketClosures]), new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("The owned provider shutdown is not confirmed.")), 5000);
        })]);
      } finally {if (timer) clearTimeout(timer);}
      if (server.listening || sockets.size) throw new Error("The owned provider connections are still open.");
    }};
}
