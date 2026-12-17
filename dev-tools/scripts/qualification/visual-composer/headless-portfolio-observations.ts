import { execFile } from "node:child_process";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import portfolioPolicy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";

export class ContextPortfolioWireError extends Error {
  constructor(readonly stage: "content" | "content-size" | "json" | "success-shape" | "denial-shape" | "sdk") {
    super("The Context portfolio tool reply did not match its expected contract.");
  }
}

/** Keep invalid tool/SDK payloads out of the fixture log. */
export function decodePortfolioContextReply(result: {content?: unknown; isError?: boolean}) {
  if (!Array.isArray(result.content) || result.content.length !== 1 || result.content[0]?.type !== "text" ||
      typeof result.content[0].text !== "string") throw new ContextPortfolioWireError("content");
  const {text} = result.content[0];
  if (Buffer.byteLength(text, "utf8") > 64 * 1024) throw new ContextPortfolioWireError("content-size");
  let parsed: {ok?: boolean; code?: string; value?: unknown};
  try { parsed = JSON.parse(text); } catch { throw new ContextPortfolioWireError("json"); }
  if (result.isError) {
    if (!parsed || parsed.ok !== false || typeof parsed.code !== "string" ||
        !/^headless\.[a-z-]{1,48}$/.test(parsed.code) || Object.keys(parsed).sort().join(",") !== "code,ok")
      throw new ContextPortfolioWireError("denial-shape");
  } else if (!parsed || parsed.ok !== true || Array.isArray(parsed)) throw new ContextPortfolioWireError("success-shape");
  return parsed;
}

/** Count original tool dispatches. The caller labels only status polling loops. */
export function createPortfolioObservationClock(now = () => performance.now()) {
  let startedAt: number | undefined;
  let actions = 0, polls = 0;
  let finished: Readonly<{elapsedMs: number | null; actionCalls: number; statusPolls: number}> | undefined;
  return Object.freeze({
    action() {
      if (finished) throw new Error("A finished portfolio observation cannot record actions.");
      startedAt ??= now();
      actions++;
    },
    poll() {
      if (finished || startedAt === undefined) throw new Error("Status polls require a current portfolio action.");
      polls++;
    },
    finish() {
      if (!finished) {
        const elapsed = startedAt === undefined ? null : now() - startedAt;
        if (elapsed !== null && (!Number.isFinite(elapsed) || elapsed < 0)) throw new Error("Invalid portfolio observation clock.");
        finished = Object.freeze({elapsedMs: elapsed === null ? null : Math.max(1, Math.ceil(elapsed)), actionCalls: actions, statusPolls: polls});
      }
      return finished;
    },
  });
}

export function contextHostMetricsWithinPolicy(host: "desktop" | "managed",
  observation: ReturnType<ReturnType<typeof createPortfolioObservationClock>["finish"]>, peakHostMiB: number | null) {
  const journey = portfolioPolicy.journeys.find(row => row.id === "source-to-rag");
  return Boolean(journey && observation.elapsedMs && observation.elapsedMs <= journey.maximum_elapsed_ms[host] &&
    observation.actionCalls > 0 && observation.actionCalls <= journey.maximum_action_calls &&
    observation.statusPolls <= portfolioPolicy.maximum_status_polls && peakHostMiB && peakHostMiB > 0);
}

export function parseOwnedPortfolioMemory(text: string, expectedPid: number, startedAfter: number, sampledAt: number) {
  if (text.length > 128 || !/^\d+ \d+ \d+\s*$/.test(text)) return null;
  const [pid, startedAt, peakBytes] = text.trim().split(" ").map(Number);
  if (pid !== expectedPid || !Number.isSafeInteger(startedAt) || startedAt < startedAfter || startedAt > sampledAt ||
      !Number.isSafeInteger(peakBytes) || peakBytes <= 0) return null;
  return Math.ceil(peakBytes / 1024 ** 2);
}

/** Snapshot the peak working set of the exact process just opened by the test.
 * Read no process list, command line or environment. A missing sample stays null. */
export async function readOwnedPortfolioMemory(pid: unknown, startedAfter: number) {
  if (process.platform !== "win32" || typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0 || pid > 0xffff_ffff ||
      !Number.isSafeInteger(startedAfter) || startedAfter <= 0) return null;
  const windowsRoot = process.env.SystemRoot;
  if (!windowsRoot || !isAbsolute(windowsRoot) || windowsRoot.startsWith("\\\\")) return null;
  const executable = join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const command = `$p = Get-Process -Id ${pid} -ErrorAction Stop; ` +
    `Write-Output ('{0} {1} {2}' -f $p.Id, [DateTimeOffset]::new($p.StartTime).ToUnixTimeMilliseconds(), $p.PeakWorkingSet64)`;
  try {
    const {stdout} = await promisify(execFile)(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
      {timeout: 2500, maxBuffer: 1024, windowsHide: true, encoding: "utf8"});
    return parseOwnedPortfolioMemory(stdout, pid, startedAfter, Date.now());
  } catch { return null; }
}
