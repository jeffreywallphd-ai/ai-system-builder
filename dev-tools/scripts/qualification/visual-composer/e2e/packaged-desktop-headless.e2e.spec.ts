import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { parseHeadlessChangeCursor } from "../../../../../modules/contracts/headless";
import { assetApplicationLifetime } from "../asset-experience-oracles";
import { createFormWorkspace } from "./form-composer-authoring-journey";
import { closeDesktopAndQualifyOwnedWorkers } from "./desktop-task-cleanup";
import { runHeadlessContextDesktopJourney } from "./headless-context-journey";
import { connectMcp, exchangePairing, installPairingDialogDriver, prepareHeadlessDesktopProfile, seedApprovedHeadlessConversation, takePairingCode } from "./headless-desktop-fixture";

test.use({ trace: "off", screenshot: "off", video: "off" });
// Existing Headless defaults start no model. The dedicated required profile
// selects this exact case; an absent fixture gives it zero matches and fails.
if (process.env.VISUAL_COMPOSER_CONTEXT_MODEL_ACQUISITION)
  test("packaged Desktop approves saves queries rebuilds and reveals real Context through MCP", runHeadlessContextDesktopJourney);
type Client = Awaited<ReturnType<typeof connectMcp>>;
type WireValue = { ok?: boolean; operation?: string; code?: string; value?: unknown };

test("packaged Desktop shows an exact saved Model with separate window consent", async () => {
  test.setTimeout(120_000);
  const stages: string[] = [];
  const checkpoint = (stage: "launch" | "bind-original-app" | "first-window" | "workspace" | "save-reference" | "pairing" | "mcp" |
    "window-consent" | "stale-reference" | "show-reference" | "context" | "revoke" | "sdk-close" | "app-close" | "cleanup-complete") => {
    stages.push(stage);
    writeFileSync(test.info().outputPath("model-display-checkpoint.json"),
      JSON.stringify({schema: "model-display-checkpoint-v1", stages: stages.slice(-16)}) + "\n");
  };
  const profile = prepareHeadlessDesktopProfile("model-reveal");
  if (!profile.modelProfile) throw new Error("The Model display profile is unavailable.");
  let app: ElectronApplication | undefined, client: Client | undefined;
  let closeProfile: (() => Promise<{originalAppClosed: boolean; freshProfileRemoved: boolean}>) | undefined;
  try {
    checkpoint("launch");
    app = await electron.launch({executablePath: profile.executablePath, env: profile.env,
      args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000});
    checkpoint("bind-original-app");
    closeProfile = await profile.modelProfile.bindOriginalApp(app);
    checkpoint("first-window");
    const page = await app.firstWindow({timeout: 60_000});
    await expect(page.getByRole("heading", {name: "Create a Workspace", exact: true})).toBeVisible({timeout: 60_000});
    checkpoint("workspace");
    const workspaceId = await createFormWorkspace(page, "Model display qualification");
    // Setup saves a metadata reference through ordinary app IPC. It does not
    // download a model, inspect provider files or start a runtime.
    checkpoint("save-reference");
    const model = await page.evaluate(async workspaceId => {
      const api = (window as unknown as {desktopApi?: {saveModelReference(input: object): Promise<{
        ok: boolean; value?: {model?: {modelRecordId?: string; updatedAt?: string; createdAt?: string}};
      }>}}).desktopApi;
      const result = await api?.saveModelReference({workspaceId, provider: "huggingface", modelId: "qualification/recorded-model",
        displayName: "Synthetic saved Model", inferenceMode: "chat", taskTags: ["text-generation"], artifactForm: "full-model"});
      const row = result?.value?.model, updatedAt = row?.updatedAt ?? row?.createdAt;
      if (!result?.ok || typeof row?.modelRecordId !== "string" || typeof updatedAt !== "string") return;
      return {modelRecordId: row.modelRecordId, modelUpdatedAt: updatedAt};
    }, workspaceId);
    if (!model) throw new Error("The synthetic recorded Model was not saved.");
    checkpoint("pairing");
    const region = await connectorSettings(app, page);
    await installPairingDialogDriver(app, true, "presentation");
    await region.getByRole("button", {name: "Pair a client that can request window control", exact: true}).click();
    const {address, fingerprint} = await runningAddress(region);
    const credential = await exchangePairing(address, fingerprint, await takePairingCode(app));
    checkpoint("mcp");
    client = await connectMcp(address, fingerprint, credential, undefined, "presentation");
    const workspace = {hostIncarnationId: await hostId(client), workspaceId};
    const windows = await call(client, "aisb_list_windows", workspace);
    const target = (windows.value as {windows?: unknown[]} | undefined)?.windows?.[0];
    if (!windows.ok || !target) throw new Error("The Model display window was not found.");
    checkpoint("window-consent");
    const request = await call(client, "aisb_request_window", {target, requestKey: randomUUID(), taskId: randomUUID()});
    const attempt = (request.value as {request?: {target: unknown}} | undefined)?.request?.target;
    if (!request.ok || !attempt) throw new Error("The Model display request was not created.");
    await page.getByRole("dialog", {name: "Automation takeover request", exact: true})
      .getByRole("button", {name: "Accept automation takeover", exact: true}).click();
    let lease: unknown;
    await expect.poll(async () => {
      const status = await call(client!, "aisb_window_status", {target: attempt});
      lease = (status.value as {lease?: unknown} | undefined)?.lease;
      return status.ok && !!lease;
    }).toBe(true);
    const intent = {action: "show-model", ...model};
    checkpoint("stale-reference");
    const stale = await call(client, "aisb_present_in_window", {target: lease, commandId: randomUUID(),
      intent: {...intent, modelUpdatedAt: "2000-01-01T00:00:00.000Z"}});
    expect(stale).toEqual({ok: false, code: "headless.forbidden"});
    const commandId = randomUUID(), command = {target: lease, commandId, intent};
    checkpoint("show-reference");
    const queued = await call(client, "aisb_present_in_window", command);
    expect(queued.ok).toBe(true);
    expect((queued.value as {receipt?: {commandId?: string}} | undefined)?.receipt?.commandId).toBe(commandId);
    const card = page.getByRole("region", {name: "Resource shown by automation", exact: true});
    await expect(card.getByRole("heading", {name: "Saved model", exact: true})).toBeVisible();
    await expect(card.locator("code").nth(0)).toHaveText(model.modelRecordId);
    await expect(card.locator("code").nth(1)).toHaveText(model.modelUpdatedAt);
    await expect(card).toContainText("Runtime and supply checks: not checked.");
    await expect(card.locator("button, input, form")).toHaveCount(0);
    expect(await call(client, "aisb_present_in_window", command)).toMatchObject({ok: true, value: {duplicate: true}});
    checkpoint("context");
    await expect.poll(() => call(client!, "aisb_window_context", {target: lease})).toEqual({ok: true, value: {kind: "context",
      context: {view: "model", ready: true, dirtyNavigationBlocked: false, selection: intent}}});
    checkpoint("revoke");
    await page.getByRole("button", {name: "Revoke automation takeover", exact: true}).click();
    expect(await call(client, "aisb_window_context", {target: lease})).toEqual({ok: false, code: "headless.forbidden"});
    expect(await call(client, "aisb_present_in_window", {...command, commandId: randomUUID()}))
      .toEqual({ok: false, code: "headless.forbidden"});
    const home = page.getByRole("button", {name: "Home", exact: true});
    await expect(home).toBeEnabled(); await home.click();
    await expect(page.getByRole("heading", {name: "Model display qualification", exact: true})).toBeVisible();
  } finally {
    let clientClosed = false;
    try {checkpoint("sdk-close"); await client?.close(); clientClosed = true;}
    finally {
      if (closeProfile && clientClosed) {
        checkpoint("app-close");
        const cleanup = await closeProfile();
        expect(cleanup).toMatchObject({originalAppClosed: true, freshProfileRemoved: true});
        checkpoint("cleanup-complete");
      } else if (app) await app.close(); // Retain unknown profile ownership.
    }
  }
});

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const block = result.content?.[0];
  if (block?.type !== "text") throw new Error("The owned MCP response was not a fixed result.");
  return JSON.parse(block.text) as WireValue;
}

async function focusOwnedDesktopWindow(app: ElectronApplication, page: Page) {
  // The native pairing path admits only this app's exact focused window.
  // A freshly restarted window can be painted before it acquires focus.
  const owner = await app.browserWindow(page);
  try {
    await expect.poll(() => owner.evaluate(window => window.isVisible()), { timeout: 5_000 }).toBe(true);
    await owner.evaluate(window => window.focus());
    await expect.poll(() => owner.evaluate(window => window.isFocused()), { timeout: 5_000 }).toBe(true);
  } finally { await owner.dispose(); }
}

async function connectorSettings(app: ElectronApplication, page: Page) {
  await focusOwnedDesktopWindow(app, page);
  await page.getByRole("button", { name: "Settings", exact: true, description: "Settings" }).click();
  const clientsPanel = page.getByRole("button", { name: "Local chat clients", exact: true });
  if (await clientsPanel.getAttribute("aria-expanded") !== "true") await clientsPanel.click();
  const region = page.getByRole("region", { name: "Local chat clients", exact: true });
  await expect(region).toBeVisible();
  return region;
}

async function runningAddress(region: Awaited<ReturnType<typeof connectorSettings>>) {
  await expect(region.getByText("The local connector is on.", { exact: true })).toBeVisible();
  const address = await region.getByText("Local address:", { exact: false }).locator("code").innerText();
  const fingerprint = await region.getByText("Certificate fingerprint:", { exact: false }).locator("code").innerText();
  return { address, fingerprint };
}

async function hostId(client: Client) {
  const described = await call(client, "aisb_host_describe", {});
  const id = (described.value as { hostIncarnationId?: string } | undefined)?.hostIncarnationId;
  if (!described.ok || !id) throw new Error("The owning desktop host was not identified.");
  return id;
}

function readVisibleSystemFeed(page: Page, workspaceId: string) {
  return page.evaluate(async (id) => {
    const api = (window as unknown as {
      desktopApi: { readSystemBuilderChangeWatermark(workspaceId: string): Promise<unknown> };
    }).desktopApi;
    return { visible: !document.hidden, watermark: await api.readSystemBuilderChangeWatermark(id) };
  }, workspaceId);
}

async function canvasCompetition(page: Page, mcp: Client, workspace: { workspaceId: string; hostIncarnationId: string },
  systemId: string, name: string, restartCursor: NonNullable<ReturnType<typeof parseHeadlessChangeCursor>>) {
  type Ref = { systemId: string; revisionId: string; recordRevision: number };
  const target = { ...workspace, systemId };
  const current = async () => {
    const result = await call(mcp, "aisb_read_system", target);
    const row = result.value as { revision?: number; currentRevisionId?: string } | undefined;
    if (!result.ok || !row?.revision || !row.currentRevisionId) throw new Error("No current composition revision was found.");
    return { baseRecordRevision: row.revision, baseRevisionId: row.currentRevisionId };
  };
  await page.getByRole("tab", { name: "Compose", exact: true }).click();
  await page.getByRole("combobox", { name: "System", exact: true }).selectOption({ label: name });
  await page.getByRole("button", { name: "Edit system", exact: true }).click();
  const editor = page.getByRole("group", { name: "System draft editor", exact: true });
  await expect(editor).toHaveAttribute("aria-busy", "false");
  await expect(editor).not.toHaveAttribute("disabled");
  const tableId = systemId + ".table";
  const table = page.locator(".system-composer__canvas-node").filter({ has: page.getByText("Artifact results", { exact: true }) });
  const select = page.locator(`.system-composer__canvas-node[data-instance-id="${tableId}"] > .system-composer__canvas-node-heading > button`);
  await expect(table.last()).toBeVisible();
  await select.first().click();
  const inspector = page.getByRole("complementary", { name: "Composer details" });
  await inspector.getByRole("tab", { name: "Properties", exact: true }).click();
  const title = inspector.locator('[id="title"]');
  for (const tab of ["Design", "Data", "Events"]) {
    await inspector.getByRole("tab", { name: tab, exact: true }).click();
    if (await title.isVisible()) break;
  }
  await expect(title).toHaveValue("Authorized artifacts");

  async function apply(title: string) {
    const input = { ...target, ...await current(), edits: [{ kind: "configure", instanceId: tableId, values: { title } }] };
    const preview = await call(mcp, "aisb_preview_edits", input);
    const previewDigest = (preview.value as { previewDigest?: string } | undefined)?.previewDigest;
    if (!preview.ok || !previewDigest) throw new Error("The owned composition edit did not preview.");
    const result = await call(mcp, "aisb_apply_edits", { ...input, previewDigest, idempotencyKey: randomUUID() });
    const reference = (result.value as { reference?: Ref } | undefined)?.reference;
    if (!result.ok || !reference) throw new Error("The owned composition edit did not commit.");
    return reference;
  }

  const firstEdit = await apply("Saved external title");
  const resumed = await call(mcp, "aisb_saved_system_changes", { ...workspace, cursor: restartCursor });
  expect(resumed).toMatchObject({ ok: true, operation: "systems.changes", value: {
    kind: "changes", events: [{ ...firstEdit, sequence: restartCursor.sequence + 1 }], more: false,
  } });
  await expect(title).toHaveValue("Saved external title", { timeout: 10_000 });
  await title.fill("My unsaved local title");
  const save = page.getByRole("button", { name: "Save and validate revision", exact: true });
  await expect(save).toBeEnabled();
  const winner = await apply("Newer saved external title");
  await expect(page.getByText("A newer saved version exists. Your unsaved changes are still here.", { exact: true })).toBeVisible();
  await expect(title).toHaveValue("My unsaved local title");
  await save.click();
  await page.getByRole("button", { name: /^Notifications(?:,|$)/ }).click();
  const notifications = page.getByRole("dialog", { name: "Notifications", exact: true });
  await expect(notifications.getByText("This system changed. Reload it before saving again.", { exact: true })).toBeVisible();
  await notifications.press("Escape");
  await expect(title).toHaveValue("My unsaved local title");
  expect(await current()).toEqual({ baseRevisionId: winner.revisionId, baseRecordRevision: winner.recordRevision });
}

function timings(samples: readonly number[]) {
  const sorted = [...samples].sort((left, right) => left - right);
  const at = (percentile: number) => sorted[Math.ceil(sorted.length * percentile) - 1] ?? 0;
  return { count: sorted.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
}

async function saveObservation(value: object,
  name: "headless-desktop-observation" | "headless-desktop-conversation-setup" | "headless-desktop-onboarding" |
  "headless-desktop-restart" | "headless-desktop-conversation-admission" = "headless-desktop-observation") {
  const run = process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID;
  const source = process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
  if (!run || !/^[a-z0-9-]{20,80}$/.test(run) || !source || !/^source\.[a-f0-9]{64}$/.test(source))
    throw new Error("The owned timing observation identity is unavailable.");
  const schema = name === "headless-desktop-observation" ? "headless-desktop-observation-v1" : "headless-desktop-fixture-diagnostic-v1";
  const body = JSON.stringify({ schema, run, source, value }) + "\n";
  if (Buffer.byteLength(body) > 4096) throw new Error("The owned timing observation exceeds its bound.");
  const parent = path.resolve("artifacts", "qualification", "visual-composer", "runs");
  await mkdir(parent, { recursive: true });
  if (await realpath(parent) !== parent) throw new Error("The observation directory redirected.");
  const directory = path.join(parent, run);
  await mkdir(directory, { recursive: true });
  if (await realpath(directory) !== directory) throw new Error("The observation run directory redirected.");
  await writeFile(path.join(directory, name + ".json"), body, { flag: "wx" });
}

async function requireEmptyPairedDesktopWorkspace(app: ElectronApplication) {
  let page: Page | undefined;
  try {
    page = await app.firstWindow({timeout: 60_000});
    await expect(page.getByRole("heading", {name: "Create a Workspace", exact: true})).toBeVisible({timeout: 60_000});
    return page;
  } catch {
    const selected = page;
    const stage = selected ? "empty-workspace-heading" : "first-window";
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const observation = selected ? await Promise.race([
      (async () => {
        const native = await app.browserWindow(selected);
        return {
          native: await native.evaluate(window => window.isDestroyed() ? "destroyed" :
            window.webContents.isLoadingMainFrame() ? "loading-main-frame" : window.isVisible() ? "visible" : "hidden"),
          renderer: await selected.evaluate(() => {
            const desktop = (window as unknown as {desktopApi?: {listWorkspaces?: unknown}}).desktopApi;
            const title = document.querySelector("#home-title")?.textContent?.trim();
            return {
              workspaceBridge: typeof desktop?.listWorkspaces === "function",
              home: title === undefined ? "missing" : title === "Loading workspace" ? "loading" :
                title === "Create a Workspace" ? "empty" : title === "Choose a Workspace" ? "choose" : "other",
            };
          }),
        };
      })().catch(() => "unavailable" as const),
      new Promise<"unavailable">(resolve => {deadline = setTimeout(() => resolve("unavailable"), 500);}),
    ]).finally(() => clearTimeout(deadline)) : "unavailable";
    await saveObservation({stage, observation}, "headless-desktop-onboarding");
    throw new Error(`Owned Desktop onboarding failed at ${stage}.`);
  }
}

test("packaged Desktop pairs a real MCP client, observes its saved edit, and replays after restart", async () => {
  test.setTimeout(420_000);
  const lifetime = assetApplicationLifetime<ElectronApplication>();
  let mcp: Client | undefined;
  try {
    const profile = prepareHeadlessDesktopProfile();
    const launch = () => electron.launch({ executablePath: profile.executablePath, env: profile.env,
      args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000 });
    const first = await lifetime.launch(launch);
    const page = await requireEmptyPairedDesktopWorkspace(first);
    const workspaceId = await createFormWorkspace(page, "Paired desktop qualification");
    const region = await connectorSettings(first, page);
    await expect(region.getByText("The local connector is off.", { exact: true })).toBeVisible();
    await installPairingDialogDriver(first, false);
    const pair = region.getByRole("button", { name: "Pair a client that can edit", exact: true });
    await pair.click();
    await expect.poll(() => first.evaluate(() => (globalThis as typeof globalThis & { headlessTestConfirmations?: number }).headlessTestConfirmations ?? 0))
      .toBe(1);
    await expect(pair).toBeEnabled();
    await expect(region.getByText("The local connector is off.", { exact: true })).toBeVisible();
    await installPairingDialogDriver(first, true);
    await pair.click();
    const { address, fingerprint } = await runningAddress(region);
    const credential = await exchangePairing(address, fingerprint, await takePairingCode(first));
    mcp = await connectMcp(address, fingerprint, credential);
    const hostIncarnationId = await hostId(mcp);
    const workspace = { hostIncarnationId, workspaceId };
    const catalog = await call(mcp, "aisb_list_templates", workspace);
    const templateId = "reference.secured-data-review@1.0.0";
    expect(catalog.ok && Array.isArray(catalog.value) && catalog.value.some(row => row.templateId === templateId)).toBe(true);

    await page.getByRole("button", { name: "Systems", exact: true }).click();
    const manage = page.getByRole("tab", { name: "Manage", exact: true });
    await manage.click();
    const management = page.getByRole("region", { name: "Manage systems", exact: true });
    const systemName = "System created by local client";
    const create = { workspaceId, templateId, name: systemName, idempotencyKey: randomUUID() };
    const createdSystem = management.getByText(systemName, { exact: true });
    await expect(management.getByRole("heading", { name: "No systems found", exact: true })).toBeVisible();
    await expect(createdSystem).toHaveCount(0);
    let droppedCommittedCreate = 0;
    const lossyClient = await connectMcp(address, fingerprint, credential, () => { droppedCommittedCreate++; });
    try {
      await expect.poll(() => readVisibleSystemFeed(page, workspaceId), { timeout: 5_000 })
        .toEqual({ visible: true, watermark: { status: "ready", sequence: 0 } });
      const observedAt = performance.now();
      const [lostReply, visible] = await Promise.allSettled([
        lossyClient.callTool({ name: "aisb_create_system", arguments: { hostIncarnationId, ...create } }, { timeout: 5_000 }),
        expect(createdSystem).toBeVisible({ timeout: 5_000 }).then(() => performance.now() - observedAt),
      ]);
      expect({ replyLost: lostReply.status === "rejected", droppedCommittedCreate })
        .toEqual({ replyLost: true, droppedCommittedCreate: 1 });
      if (visible.status === "rejected") {
        const current = await readVisibleSystemFeed(page, workspaceId).catch(() => undefined);
        const watermark = current?.watermark as { status?: string; sequence?: number } | undefined;
        const committed = watermark?.status === "ready" && watermark.sequence === 1;
        throw new Error(`The autosave feed did not render the committed create. Window visible: ${current?.visible === true}. Exact commit watermark visible: ${committed}.`);
      }
      expect(visible.value).toBeLessThanOrEqual(5_000);
      await expect(manage).toHaveAttribute("aria-selected", "true");
    } finally { await lossyClient.close(); }
    const created = await call(mcp, "aisb_create_system", { hostIncarnationId, ...create });
    const createdValue = created.value as { kind?: string; reference?: { systemId: string; revisionId: string; recordRevision: number } };
    expect(created.ok && createdValue?.kind === "replayed" && Boolean(createdValue.reference)).toBe(true);
    const saved = createdValue.reference!;
    await expect(createdSystem).toBeVisible({ timeout: 5_000 });
    await expect(manage).toHaveAttribute("aria-selected", "true");

    const nextName = "Renamed by local client";
    const renamed = await call(mcp, "aisb_rename_system", { ...workspace, systemId: saved.systemId,
      baseRevisionId: saved.revisionId, baseRecordRevision: saved.recordRevision, name: nextName, idempotencyKey: randomUUID() });
    expect(renamed.ok).toBe(true);
    await expect(management.getByText(nextName, { exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(manage).toHaveAttribute("aria-selected", "true");
    let expected = (renamed.value as { reference: typeof saved }).reference;
    const snapshot = await call(mcp, "aisb_saved_system_snapshot", workspace);
    const cursor = (snapshot.value as { cursor?: unknown } | undefined)?.cursor;
    if (!snapshot.ok || !cursor) throw new Error("The owned client did not receive a snapshot cursor.");
    const samples: number[] = [];
    const memorySamples: number[] = [];
    const sampleMainMemory = () => first.evaluate(() => Math.round(process.memoryUsage().rss / 1024 ** 2));
    const fixture = {
      cpuThreads: cpus().length, ramGiB: Math.round(totalmem() / 1024 ** 3),
      runnerNodeVersion: process.versions.node,
      desktop: await first.evaluate(() => ({ electronVersion: process.versions.electron, nodeVersion: process.versions.node })),
      fixtureSystems: 1, plannedSamples: 100, maximumOutstandingWrites: 1,
      documentVisibleBeforeMeasurement: await page.evaluate(() => document.visibilityState === "visible"),
    };
    memorySamples.push(await sampleMainMemory());
    let failures = 0;
    let finalName = nextName;
    for (let index = 1; index <= 100; index++) {
      finalName = `Measured system ${index}`;
      const start = performance.now();
      try {
        const result = await call(mcp, "aisb_rename_system", { ...workspace, systemId: saved.systemId,
          baseRevisionId: expected.revisionId, baseRecordRevision: expected.recordRevision, name: finalName, idempotencyKey: randomUUID() });
        const reference = (result.value as { reference?: typeof saved } | undefined)?.reference;
        if (!result.ok || !reference || reference.recordRevision !== expected.recordRevision + 1)
          throw new Error("The measured save did not commit its next revision.");
        expected = reference;
        await expect(management.getByText(finalName, { exact: true })).toBeVisible({ timeout: 5_000 });
        samples.push(performance.now() - start);
        if (index % 20 === 0) memorySamples.push(await sampleMainMemory());
      } catch { failures++; break; }
    }
    await mcp.close();
    mcp = undefined;
    const reconnectStart = performance.now();
    mcp = await connectMcp(address, fingerprint, credential);
    let nextCursor = cursor;
    let delivered = 0;
    let more = true;
    for (let index = 0; more && index < 3; index++) {
      const result = await call(mcp, "aisb_saved_system_changes", { ...workspace, cursor: nextCursor });
      const page = result.value as { kind?: string; events?: { systemId: string; recordRevision: number }[]; cursor?: unknown; more?: boolean };
      if (!result.ok || page.kind !== "changes" || !page.events || !page.cursor) throw new Error("Retained replay did not complete.");
      for (const event of page.events) {
        if (event.systemId !== saved.systemId || event.recordRevision !== saved.recordRevision + 2 + delivered)
          throw new Error("Retained replay returned a different saved revision.");
        delivered++;
      }
      nextCursor = page.cursor;
      more = page.more === true;
    }
    const recoveryMs = performance.now() - reconnectStart;
    const aggregate = timings(samples);
    await saveObservation({
      ...fixture, timingStartsBeforeDispatch: true,
      electronMainSampledRssMiB: { baseline: memorySamples[0], peak: Math.max(...memorySamples), samples: memorySamples.length },
      ...aggregate, failures, recoveryMs, delivered,
    });
    expect({ failures, samples: aggregate.count, delivered, more }).toEqual({ failures: 0, samples: 100, delivered: 100, more: false });
    expect(memorySamples.every(sample => Number.isSafeInteger(sample) && sample > 0)).toBe(true);
    expect(aggregate.p95Ms).toBeLessThanOrEqual(1000);
    expect(recoveryMs).toBeLessThanOrEqual(5000);
    const desktopName = "Saved through the desktop bridge";
    const ordinary = await page.evaluate(async (target) => {
      const desktop = (window as unknown as { desktopApi: { renameSystemBuilderSystem(input: object): Promise<{ ok?: boolean }> } }).desktopApi;
      return (await desktop.renameSystemBuilderSystem(target)).ok === true;
    }, { workspaceId, systemId: saved.systemId, name: desktopName, expectedRevision: expected.recordRevision });
    expect(ordinary).toBe(true);
    const ordinaryChanges = await call(mcp, "aisb_saved_system_changes", { ...workspace, cursor: nextCursor });
    expect(ordinaryChanges.ok).toBe(true);
    expect(ordinaryChanges.value).toMatchObject({
      kind: "changes", events: [{ systemId: saved.systemId, recordRevision: expected.recordRevision + 1, revisionId: expected.revisionId }], more: false,
    });
    const persistedCursor = parseHeadlessChangeCursor((ordinaryChanges.value as { cursor?: unknown }).cursor);
    if (!persistedCursor || persistedCursor.sequence <= 0) throw new Error("The committed journal has no durable watermark.");
    await expect(management.getByText(desktopName, { exact: true })).toBeVisible({ timeout: 5_000 });
    finalName = desktopName;
    await mcp.close();
    mcp = undefined;
    await lifetime.retire();

    const restarted = await lifetime.launch(launch);
    const next = await restarted.firstWindow({ timeout: 60_000 });
    try {
      await focusOwnedDesktopWindow(restarted, next);
      await expect(next.getByLabel("Select current workspace")).toHaveValue(workspaceId, { timeout: 30_000 });
    } catch {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const observation = await Promise.race([
        next.evaluate(id => {
          const root = document.getElementById("root");
          const state = document.getElementById("desktop-startup")?.dataset.state;
          const workspace = document.querySelector<HTMLSelectElement>('select[aria-label="Select current workspace"]');
          return {visible: !document.hidden, focused: document.hasFocus(), rootInert: root?.inert === true,
            startup: state === "loading" || state === "delayed" || state === "ready" || state === "failed" ? state : "unavailable",
            workspaceAvailable: !!workspace, workspaceRestored: workspace?.value === id};
        }, workspaceId).catch(() => "unavailable" as const),
        new Promise<"unavailable">(resolve => { deadline = setTimeout(() => resolve("unavailable"), 500); }),
      ]).finally(() => clearTimeout(deadline));
      await saveObservation({observation}, "headless-desktop-restart");
      throw new Error("The owned Desktop app did not restore the original workspace after restart.");
    }
    const restartRegion = await connectorSettings(restarted, next);
    await installPairingDialogDriver(restarted, true);
    await restartRegion.getByRole("button", { name: "Turn on for paired clients", exact: true }).click();
    const after = await runningAddress(restartRegion);
    mcp = await connectMcp(after.address, after.fingerprint, credential);
    const newHost = await hostId(mcp);
    expect(newHost === hostIncarnationId).toBe(false);
    const repeated = await call(mcp, "aisb_create_system", { hostIncarnationId: newHost, ...create });
    const replay = repeated.value as { kind?: string; reference?: typeof saved } | undefined;
    expect(repeated.ok && replay?.kind === "replayed" && replay.reference?.systemId === saved.systemId).toBe(true);
    const current = await call(mcp, "aisb_list_systems", { hostIncarnationId: newHost, workspaceId });
    expect(current.ok && Array.isArray(current.value) && current.value.length === 1 && current.value[0]?.name === finalName).toBe(true);
    const oldFeed = await call(mcp, "aisb_saved_system_changes", { hostIncarnationId: newHost, workspaceId, cursor });
    expect(oldFeed).toEqual({ ok: true, operation: "systems.changes", value: { kind: "resync" } });
    expect(await readVisibleSystemFeed(next, workspaceId)).toEqual({
      visible: true, watermark: { status: "ready", sequence: persistedCursor.sequence },
    });
    const rebuilt = await call(mcp, "aisb_saved_system_snapshot", { hostIncarnationId: newHost, workspaceId });
    expect(rebuilt).toMatchObject({ ok: true, operation: "systems.snapshot", value: {
      systems: [{ systemId: saved.systemId, recordRevision: expected.recordRevision + 1, revisionId: expected.revisionId }],
      cursor: { hostIncarnationId: newHost, sequence: persistedCursor.sequence },
    } });
    const restartCursor = parseHeadlessChangeCursor((rebuilt.value as { cursor?: unknown }).cursor);
    if (!restartCursor) throw new Error("The restarted journal did not return an authorized cursor.");
    await next.getByRole("button", { name: "Systems", exact: true }).click();
    await canvasCompetition(next, mcp, { hostIncarnationId: newHost, workspaceId }, saved.systemId, finalName, restartCursor);
  } finally {
    try { await mcp?.close(); }
    finally { await lifetime.retire(); }
  }
});

test("packaged Desktop reviews an MCP plan in the app popup and reports the exact decision", async () => {
  test.setTimeout(150_000);
  const profile = prepareHeadlessDesktopProfile("plan-review");
  const python = process.env.PYTHON?.trim();
  expect(python && path.isAbsolute(python), "Data qualification requires an existing supported Python environment").toBe(true);
  const env = {...profile.env, PYTHON_RUNTIME_COMMAND: python!, PYTHON_RUNTIME_ARGS: "-u main.py",
    PYTHON_RUNTIME_WORKER_DIR: path.join(process.cwd(), "out", "ai-system-builder-win32-x64", "resources", "worker"),
    HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", PIP_NO_INDEX: "1"};
  const lifetime = assetApplicationLifetime<ElectronApplication>();
  let mcp: Client | undefined;
  let dataPresentationClient: Client | undefined;
  try {
    const app = await lifetime.launch(() => electron.launch({ executablePath: profile.executablePath, env,
      args: ["--user-data-dir=" + profile.dataRoot, "--disable-gpu"], timeout: 60_000 }));
    const page = await app.firstWindow({ timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Create a Workspace", exact: true })).toBeVisible({ timeout: 60_000 });
    const workspaceId = await createFormWorkspace(page, "Plan approval qualification");
    const region = await connectorSettings(app, page);
    await expect(region.getByText("The local connector is off.", { exact: true })).toBeVisible();
    const pair = region.getByRole("button", { name: "Pair a client that requests plan approval" });
    await installPairingDialogDriver(app, false, "plan-review");
    await pair.click();
    await expect.poll(() => app.evaluate(() =>
      (globalThis as typeof globalThis & { headlessTestConfirmations?: number }).headlessTestConfirmations ?? 0)).toBe(1);
    await expect(pair).toBeEnabled();
    await expect(region.getByText("The local connector is off.", { exact: true })).toBeVisible();
    await installPairingDialogDriver(app, true, "plan-review");
    await pair.click();
    const { address, fingerprint: pin } = await runningAddress(region);
    const credential = await exchangePairing(address, pin, await takePairingCode(app));
    const client = mcp = await connectMcp(address, pin, credential, undefined, "plan-review");
    const workspace = { hostIncarnationId: await hostId(client), workspaceId };
    const names = (await client.listTools()).tools.map(tool => tool.name).sort();
    expect(names).toEqual([
      "aisb_asset_metadata",
      "aisb_build_plan_approval_status",
      "aisb_compare_dataset_versions",
      "aisb_context_models",
      "aisb_context_task",
      "aisb_dataset_task_review",
      "aisb_dataset_task_status",
      "aisb_dataset_versions",
      "aisb_host_describe",
      "aisb_ingestion_status",
      "aisb_list_systems",
      "aisb_list_templates",
      "aisb_list_workflows",
      "aisb_list_workspaces",
      "aisb_model_metadata",
      "aisb_model_workflow",
      "aisb_plan_capabilities",
      "aisb_prepare_workflow",
      "aisb_preview_build_plan",
      "aisb_preview_context_generation",
      "aisb_preview_context_query",
      "aisb_preview_context_rebuild",
      "aisb_preview_dataset_preparation",
      "aisb_preview_selected_local_file",
      "aisb_preview_selected_provider_file",
      "aisb_read_context",
      "aisb_read_conversation_task",
      "aisb_read_system",
      "aisb_request_build_plan_approval",
      "aisb_run_approved_build_step",
      "aisb_saved_system_changes",
      "aisb_saved_system_snapshot",
    ]);
    expect(await call(client, "aisb_preview_selected_local_file", {
      ...workspace, taskId: "ingestion.unselected-fixture", fileId: "file.unselected-fixture", taskRevision: 1,
    })).toMatchObject({ ok: false, code: "headless.forbidden" });
    expect(await call(client, "aisb_preview_selected_provider_file", {
      ...workspace, taskId: "ingestion.unselected-fixture", fileId: "file.unselected-fixture", taskRevision: 1,
    })).toMatchObject({ ok: false, code: "headless.forbidden" });
    const baseline = await call(client, "aisb_list_systems", workspace);
    expect(baseline.ok).toBe(true);
    const trigger = region.getByRole("button", { name: "Review plan requests" });
    const dialog = page.getByRole("dialog", { name: "Review plan requests" });
    const templateId = "reference.secured-data-review@1.0.0";

    async function stage(first: string, second: string, panel = dialog, activate = trigger) {
      const steps = [first, second].map(name => ({ operation: "systems.create", templateId, name, idempotencyKey: randomUUID() }));
      const preview = await call(client, "aisb_preview_build_plan", { ...workspace, steps });
      const fingerprint = (preview.value as { fingerprint?: string } | undefined)?.fingerprint;
      expect(preview.ok && Boolean(fingerprint)).toBe(true);
      if (!fingerprint) throw new Error("The staged plan has no exact fingerprint.");
      const target = { ...workspace, fingerprint };
      expect(await call(client, "aisb_request_build_plan_approval", { ...target, steps })).toMatchObject({
        ok: true, value: { fingerprint, status: "pending", revision: 1, approvedSteps: 0, stepCount: 2 },
      });
      await activate.click();
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: new RegExp("^Review request " + fingerprint.slice(0, 8)) }).click();
      await expect(panel.getByRole("list", { name: "Permissions and limits" })).toContainText("Limit of 2 saved changes");
      await expect(panel.getByRole("list", { name: "Requested changes" }).getByRole("listitem").nth(0)).toContainText("Create " + first);
      await expect(panel.getByRole("list", { name: "Requested changes" }).getByRole("listitem").nth(1)).toContainText("Create " + second);
      return { target, status: async () => call(client, "aisb_build_plan_approval_status", target) };
    }

    const whole = await stage("Fixture review queue", "Fixture review report");
    await dialog.getByRole("radio", { name: "Approve all listed changes" }).check();
    await dialog.getByRole("button", { name: "Approve all changes", exact: true }).click();
    await expect(dialog.getByText("Plan approved.", { exact: true })).toBeVisible();
    expect(await whole.status()).toMatchObject({ ok: true, value: {
      status: "approved", mode: "whole-plan", revision: 2, approvedSteps: 2,
    } });
    await dialog.getByRole("button", { name: "Close plan review" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    const individual = await stage("Fixture intake", "Fixture triage");
    await dialog.getByRole("button", { name: "Approve change 1", exact: true }).click();
    await expect(dialog.getByText("1 of 2 changes approved.", { exact: true })).toBeVisible();
    expect(await individual.status()).toMatchObject({ ok: true, value: {
      status: "pending", mode: "each-change", revision: 2, approvedSteps: 1,
    } });
    await dialog.getByRole("button", { name: "Approve change 2", exact: true }).click();
    await expect(dialog.getByText("All 2 changes are approved.", { exact: true })).toBeVisible();
    expect(await individual.status()).toMatchObject({ ok: true, value: {
      status: "approved", mode: "each-change", revision: 3, approvedSteps: 2,
    } });
    await dialog.getByRole("button", { name: "Withdraw approval", exact: true }).click();
    await expect(dialog.getByText("Approval withdrawn.", { exact: true })).toBeVisible();
    expect(await individual.status()).toMatchObject({ ok: true, value: { status: "revoked", revision: 4 } });
    expect(await whole.status()).toMatchObject({ ok: true, value: { status: "approved", revision: 2 } });
    await dialog.getByRole("button", { name: "Close plan review" }).click();

    const cancel = await stage("Fixture cancellation", "Fixture cleanup");
    await dialog.getByRole("button", { name: "Cancel request", exact: true }).press("Enter");
    await expect(dialog.getByText("Request canceled.", { exact: true })).toBeVisible();
    expect(await cancel.status()).toMatchObject({ ok: true, value: { status: "cancelled", revision: 2, approvedSteps: 0 } });
    expect(await call(client, "aisb_list_systems", workspace)).toEqual(baseline);
    await dialog.getByRole("button", { name: "Close plan review" }).click();

    const denied = await stage("Fixture denied intake", "Fixture denied report");
    await dialog.getByRole("button", { name: "Deny request", exact: true }).press("Enter");
    await expect(dialog.getByText("Request denied.", { exact: true })).toBeVisible();
    expect(await denied.status()).toMatchObject({ ok: true, value: { status: "denied", revision: 2, approvedSteps: 0 } });
    expect(await call(client, "aisb_run_approved_build_step", { ...denied.target, approvalRevision: 2, step: 1 }))
      .toMatchObject({ ok: false });
    expect(await call(client, "aisb_list_systems", workspace)).toEqual(baseline);
    await dialog.getByRole("button", { name: "Close plan review" }).click();

    const chatButton = region.getByRole("button", { name: "Open plan approval chat" });
    const chat = page.getByRole("region", { name: "Plan approval chat", exact: true });
    async function verifySavedStep(result: Awaited<ReturnType<typeof call>>, expectedName: string) {
      const safeFailure = ["headless.forbidden", "headless.unavailable", "headless.operation-unconfirmed", "headless.stale",
        "headless.invalid-request"].includes(result.code ?? "") ? result.code : "other-result";
      expect(result.ok, `The approved system step must commit; response category: ${safeFailure}`).toBe(true);
      expect(result).toMatchObject({ ok: true, value: { kind: "committed" } });
      const value = result.value as { reference?: { systemId: string; revisionId: string; recordRevision: number } } | undefined;
      const reference = value?.reference;
      if (!reference) throw new Error("The approved step returned no saved reference.");
      expect(await call(client, "aisb_read_system", { ...workspace, systemId: reference.systemId })).toMatchObject({
        ok: true, value: { systemId: reference.systemId, name: expectedName,
          currentRevisionId: reference.revisionId, revision: reference.recordRevision },
      });
    }
    const chatWhole = await stage("Fixture chat queue", "Fixture chat report", chat, chatButton);
    await chat.getByRole("radio", { name: "Approve all listed changes" }).check();
    await chat.getByRole("button", { name: "Approve all changes", exact: true }).click();
    await expect(chat.getByText("All 2 changes are approved.", { exact: true })).toBeVisible();
    expect(await chatWhole.status()).toMatchObject({ok:true, value:{status:"approved",mode:"whole-plan",revision:2}});
    await chat.getByRole("button", { name: "Close plan approval chat" }).click();
    await expect(chatButton).toBeFocused();
    await trigger.click();
    await dialog.getByRole("button", { name: new RegExp("^Review request " + chatWhole.target.fingerprint.slice(0,8)) }).click();
    await dialog.getByRole("button", { name: "Withdraw approval" }).click();
    await expect(dialog.getByText("Approval withdrawn.", { exact: true })).toBeVisible();
    expect(await chatWhole.status()).toMatchObject({ok:true,value:{status:"revoked",revision:3}});
    await dialog.getByRole("button", { name: "Close plan review" }).click();

    const chatEach = await stage("Fixture chat intake", "Fixture chat triage", chat, chatButton);
    await chat.getByRole("button", { name: "Approve change 1", exact: true }).click();
    await expect(chat.getByText("1 of 2 changes approved.", { exact: true })).toBeVisible();
    expect(await chatEach.status()).toMatchObject({ok:true, value:{status:"pending",mode:"each-change",revision:2,approvedSteps:1}});
    await trigger.click();
    await dialog.getByRole("button", { name: new RegExp("^Review request " + chatEach.target.fingerprint.slice(0,8)) }).click();
    await dialog.getByRole("button", { name: "Approve change 2", exact: true }).click();
    await expect(dialog.getByText("All 2 changes are approved.", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close plan review" }).click();
    await chat.getByRole("button", { name: "Approve change 2", exact: true }).click();
    await expect(chat.getByText("The app could not confirm your decision. Check the current request before trying again.",
      {exact:true})).toBeVisible();
    expect(await chatEach.status()).toMatchObject({ok:true,value:{status:"approved",revision:3,approvedSteps:2}});
    await chat.getByRole("button", { name: "Close plan approval chat" }).click();

    const chatOnly = await stage("Fixture chat-only intake", "Fixture chat-only report", chat, chatButton);
    await chat.getByRole("button", { name: "Approve change 1", exact: true }).click();
    await expect(chat.getByText("1 of 2 changes approved.", { exact: true })).toBeVisible();
    expect(await chatOnly.status()).toMatchObject({ ok: true, value: { status: "pending", revision: 2, approvedSteps: 1 } });
    const runChatOnly = (approvalRevision: number, step: number) =>
      call(client, "aisb_run_approved_build_step", { ...chatOnly.target, approvalRevision, step });
    expect(await runChatOnly(2, 2)).toMatchObject({ ok: false, code: "headless.operation-unconfirmed" });
    await verifySavedStep(await runChatOnly(2, 1), "Fixture chat-only intake");
    await chat.getByRole("button", { name: "Approve change 2", exact: true }).click();
    await expect(chat.getByText("All 2 changes are approved.", { exact: true })).toBeVisible();
    expect(await chatOnly.status()).toMatchObject({ ok: true, value: { status: "approved", revision: 3, approvedSteps: 2 } });
    await verifySavedStep(await runChatOnly(3, 2), "Fixture chat-only report");
    await chat.getByRole("button", { name: "Close plan approval chat" }).click();

    const runStep = (step: number) => call(client, "aisb_run_approved_build_step", { ...whole.target, approvalRevision: 2, step });
    expect(await runStep(2)).toMatchObject({ ok: false, code: "headless.operation-unconfirmed" });
    expect((await call(client, "aisb_list_systems", workspace)).value).toHaveLength(2);
    const firstResult = await runStep(1);
    expect(firstResult).toMatchObject({ ok: true, value: { kind: "committed", step: 1 } });
    if (!firstResult.value || typeof firstResult.value !== "object") throw new Error("The approved step has no saved receipt.");
    await verifySavedStep(firstResult, "Fixture review queue");
    expect(await runStep(1)).toEqual({ ...firstResult, value: { ...firstResult.value, kind: "replayed" } });
    await verifySavedStep(await runStep(2), "Fixture review report");
    await verifySavedStep(await call(client, "aisb_run_approved_build_step",
      { ...chatEach.target, approvalRevision: 3, step: 1 }), "Fixture chat intake");
    const final = await call(client, "aisb_list_systems", workspace);
    expect(final.ok && Array.isArray(final.value) && final.value.map(item => item.name).sort()).toEqual([
      "Fixture chat intake", "Fixture chat-only intake", "Fixture chat-only report",
      "Fixture review queue", "Fixture review report",
    ]);

    await page.getByRole("button", { name: "Data", exact: true }).click();
    await page.getByRole("tab", { name: "Artifact Ingestion", exact: true }).click();
    const ingestion = page.getByRole("list", { name: "Add data workflow", exact: true });
    const owner = await app.browserWindow(page);
    try {
      await owner.evaluate(window => window.focus());
      await expect.poll(() => owner.evaluate(window => window.isFocused())).toBe(true);
    } finally { await owner.dispose(); }
    await expect.poll(() => page.evaluate(async id => {
      const api = (window as Window & { desktopApi?: {
        selectHeadlessLocalFile?: unknown;
        readHeadlessPairingStatus?: () => Promise<import("../../../../../modules/contracts/headless").DesktopHeadlessPairingStatus>;
      } }).desktopApi;
      const status = await api?.readHeadlessPairingStatus?.();
      return typeof api?.selectHeadlessLocalFile === "function" && status?.status === "ready" && status.running &&
        status.clients.some(client => client.workspaceId === id && client.access === "plan-review");
    }, workspaceId), { message: "the Data window can read its eligible paired client" }).toBe(true);
    const contents = Buffer.from("team,priority\n" +
      "How should support triage a report about a missing invoice?,Check the billing record and confirm the invoice period before sending a replacement.\n" +
      "How should support respond when a customer cannot sign in?,Check account status and send the approved password reset instructions without requesting the password.\n");
    await ingestion.getByLabel("Choose one or more files", { exact: true }).setInputFiles({
      name: "synthetic.csv", mimeType: "text/csv", buffer: contents,
    });
    await expect(ingestion.getByRole("region", { name: "Selected files", exact: true })
      .getByText("1 file selected", { exact: true })).toBeVisible();
    await expect(ingestion.getByRole("combobox", { name: "Chat client", exact: true })).not.toHaveValue("");
    await ingestion.getByRole("button", { name: "Prepare for chat", exact: true }).click();
    const fileReference = ingestion.getByRole("textbox", { name: "File reference", exact: true });
    await expect(fileReference).toBeVisible();
    const reference = JSON.parse(await fileReference.inputValue());
    expect(reference).toEqual({ workspaceId, taskId: expect.any(String), fileId: expect.any(String),
      taskRevision: expect.any(Number) });
    const previewFile = () => call(client, "aisb_preview_selected_local_file", { ...reference, ...workspace });
    const stagedFile = await previewFile();
    expect(stagedFile).toMatchObject({ ok: true, value: {
      ...reference, mediaType: "text/csv", fileBytes: contents.byteLength, effect: "save-local-source", externalProviderCalls: 0,
    } });
    expect(Object.keys(stagedFile.value as object).sort()).toEqual([
      "checkpointExpiresAt", "effect", "externalProviderCalls", "fileBytes", "fileId", "mediaType",
      "taskId", "taskRevision", "workspaceId",
    ]);
    await ingestion.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(fileReference).toHaveCount(0);
    await expect(ingestion.getByRole("button", { name: "Add data", exact: true })).toBeEnabled();
    expect(await previewFile()).toMatchObject({ ok: false });

    const savedFilename = "synthetic-headless-import.csv";
    await ingestion.getByLabel("Choose one or more files", { exact: true }).setInputFiles({
      name: savedFilename, mimeType: "text/csv", buffer: contents,
    });
    await ingestion.getByRole("button", { name: "Prepare for chat", exact: true }).click();
    await expect(fileReference).toBeVisible();
    const savedInput = JSON.parse(await fileReference.inputValue()) as {
      workspaceId: string; taskId: string; fileId: string; taskRevision: number;
    };
    const steps = [
      { operation: "data.save-local-source", taskId: savedInput.taskId, fileId: savedInput.fileId,
        taskRevision: savedInput.taskRevision, idempotencyKey: randomUUID() },
      { operation: "systems.create", templateId, name: "Fixture data intake", idempotencyKey: randomUUID() },
    ];
    const proposedSave = await call(client, "aisb_preview_build_plan", { ...workspace, steps });
    expect(proposedSave).toMatchObject({ ok: true, value: { version: "aisb-build-plan-preview-v2" } });
    const fingerprint = (proposedSave.value as { fingerprint: string }).fingerprint;
    const approvedTarget = { ...workspace, fingerprint };
    expect(await call(client, "aisb_request_build_plan_approval", { ...approvedTarget, steps }))
      .toMatchObject({ ok: true, value: { status: "pending", stepCount: 2, approvedSteps: 0 } });
    const invokeDataStep = (step: number) => call(client, "aisb_run_approved_build_step", {
      ...approvedTarget, approvalRevision: 2, step,
    });
    expect(await invokeDataStep(1)).toMatchObject({ ok: false });
    await connectorSettings(app, page);
    await trigger.click();
    await dialog.getByRole("button", { name: new RegExp("^Review request " + fingerprint.slice(0, 8)) }).click();
    await expect(dialog.getByRole("list", { name: "Permissions and limits" })).toContainText("Save the listed files");
    await expect(dialog.getByRole("list", { name: "Requested changes" })).toContainText(savedInput.fileId);
    await dialog.getByRole("radio", { name: "Approve all listed changes" }).check();
    await dialog.getByRole("button", { name: "Approve all changes", exact: true }).click();
    await expect(dialog.getByText("Plan approved.", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close plan review" }).click();

    expect(await invokeDataStep(2)).toMatchObject({ ok: false });
    const fileCommit = await invokeDataStep(1);
    expect(fileCommit).toMatchObject({ ok: true, value: { kind: "committed", operation: "data.save-local-source",
      reference: { ...savedInput, taskRevision: savedInput.taskRevision + 2 } } });
    expect(await invokeDataStep(1)).toEqual({ ...fileCommit, value: { ...(fileCommit.value as object), kind: "replayed" } });
    const sourceStatus = await call(client, "aisb_ingestion_status", {...workspace, taskId: savedInput.taskId});
    expect(sourceStatus).toMatchObject({ok: true, value: {state: "succeeded", revision: expect.any(Number)}});
    const contextSettings = {kind: "markdown-context-pack", cleaningPreset: "standard", chunkCharacters: 500,
      overlapCharacters: 50, maximumChunks: 100, textFields: ["team", "priority"]};
    const contextInput = {...workspace, name: "Synthetic intake context", sources: [{kind: "ingestion-file", taskId: savedInput.taskId,
      fileId: savedInput.fileId, taskRevision: (sourceStatus.value as {revision: number}).revision}], settings: contextSettings};
    expect(await call(client, "aisb_context_models", workspace)).toMatchObject({ok: true, operation: "context.models",
      value: {workspaceId, runtimeReadiness: "not-checked"}});
    const contextPreview = await call(client, "aisb_preview_context_generation", contextInput);
    expect(contextPreview).toMatchObject({ok: true, operation: "context.preview-generation", value: {workspaceId,
      totalBytes: contents.byteLength, settings: contextSettings, runtimeReadiness: "not-checked", approvalRequired: true, reviewRequired: true,
      modelCalls: 0, externalProviderCalls: 0}});
    expect(JSON.stringify(contextPreview)).not.toContain(savedFilename);
    expect(contextPreview).not.toHaveProperty("value.command");
    expect(await call(client, "aisb_preview_context_generation", {...contextInput, sources: [{...contextInput.sources[0], taskRevision: 1}]})).toEqual({ok: false, code: "headless.stale"});
    const contextSteps = [{operation: "context.generate-pack", idempotencyKey: randomUUID(), name: contextInput.name,
      sources: contextInput.sources, settings: contextSettings}];
    const contextPlan = await call(client, "aisb_preview_build_plan", {...workspace, steps: contextSteps});
    expect(contextPlan).toMatchObject({ok: true, value: {version: "aisb-build-plan-preview-v6", steps: [{modelCalls: 0,
      externalProviderCalls: 0, maximumSources: 4, maximumChunks: 1000, reviewRequired: true, explicitSaveRequired: true}]}});
    const contextFingerprint = (contextPlan.value as {fingerprint: string}).fingerprint;
    const contextTarget = {...workspace, fingerprint: contextFingerprint, approvalRevision: 2, step: 1};
    expect(await call(client, "aisb_request_build_plan_approval", {...workspace, fingerprint: contextFingerprint, steps: contextSteps}))
      .toMatchObject({ok: true, value: {status: "pending"}});
    expect(await call(client, "aisb_run_approved_build_step", contextTarget)).toMatchObject({ok: false});
    await connectorSettings(app, page);
    await region.getByRole("button", {name: "Open plan approval chat", exact: true}).click();
    const contextChat = page.getByRole("region", {name: "Plan approval chat", exact: true});
    await contextChat.getByRole("button", {name: new RegExp("^Review request " + contextFingerprint.slice(0, 8))}).click();
    await expect(contextChat.getByRole("list", {name: "Requested changes"})).toContainText("Prepare Context pack: Synthetic intake context");
    await expect(contextChat.getByRole("list", {name: "Permissions and limits"})).toContainText("Preparing this Markdown pack makes no model calls and installs no models. Review the result before a separate request to save it. Publication needs separate permission.");
    await contextChat.getByRole("button", {name: "Approve change 1", exact: true}).click();
    await expect(contextChat.getByText("Plan approved.", {exact: true})).toBeVisible();
    await contextChat.getByRole("button", {name: "Close plan approval chat", exact: true}).click();
    const contextStart = await call(client, "aisb_run_approved_build_step", contextTarget);
    if (contextStart.ok) expect(contextStart).toMatchObject({value: {kind: "started", operation: "context.generate-pack"}});
    else expect(contextStart.code).toBe("headless.operation-unconfirmed");
    const contextSelection = {kind: "plan-step", fingerprint: contextFingerprint, step: 1};
    let acceptedContextTask: string | undefined;
    await expect.poll(async () => {
      const result = await call(client, "aisb_context_task", {...workspace, selection: contextSelection});
      if (!result.ok) {
        expect(["headless.forbidden", "headless.unavailable"]).toContain(result.code);
        return "awaiting-accepted-context";
      }
      const value = result.value as {taskId: string; state: string; review: unknown};
      expect(Object.keys(value).sort()).toEqual(["review", "state", "taskId"]);
      if (acceptedContextTask) expect(value.taskId).toBe(acceptedContextTask);
      acceptedContextTask = value.taskId;
      if (value.state === "review-required") expect(value.review).toMatchObject({kind: "markdown-context-pack",
        reportFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), sourceCount: 1,
        chunkCount: expect.any(Number), sizeBytes: expect.any(Number), requiresExplicitSave: true});
      expect(JSON.stringify(value)).not.toContain(savedFilename);
      return value.state;
    }, {timeout: 90_000, message: "approved Context processing uses the installed worker and requires result review"}).toBe("review-required");
    expect(await call(client, "aisb_run_approved_build_step", contextTarget)).toMatchObject({ok: true, value: {kind: "replayed",
      operation: "context.generate-pack", reference: {workspaceId, taskId: acceptedContextTask}}});
    expect(await call(client, "aisb_context_task", {...workspace, selection: {kind: "task", taskId: randomUUID()}}))
      .toEqual({ok: false, code: "headless.forbidden"});
    // Context pack execution and its accepted receipt are distinct from saving, active RAG, model and parent qualification.
    const preparation = await call(client, "aisb_preview_dataset_preparation", {...workspace,
      sources: [{taskId: savedInput.taskId, fileId: savedInput.fileId, taskRevision: (sourceStatus.value as {revision: number}).revision}],
      recipe: {kind: "provided-instruction-rows-v1", inputColumn: "team", outputColumn: "priority"},
      split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"});
    expect(preparation).toMatchObject({ok: true, operation: "data.preview-dataset-preparation", value: {
      workspaceId, totalBytes: contents.byteLength, maximumRowsPerSource: 1000, externalProviderCalls: 0, modelCalls: 0, reviewRequired: true}});
    expect(JSON.stringify(preparation)).not.toContain(savedFilename);
    expect(preparation).not.toHaveProperty("value.command");
    const datasetSteps = [{operation: "data.prepare-local-dataset", idempotencyKey: randomUUID(),
      sources: [{taskId: savedInput.taskId, fileId: savedInput.fileId, taskRevision: (sourceStatus.value as {revision: number}).revision}],
      recipe: {kind: "provided-instruction-rows-v1", inputColumn: "team", outputColumn: "priority"},
      split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"}];
    const datasetPreview = await call(client, "aisb_preview_build_plan", {...workspace, steps: datasetSteps});
    expect(datasetPreview).toMatchObject({ok: true, value: {version: "aisb-build-plan-preview-v4"}});
    const datasetFingerprint = (datasetPreview.value as {fingerprint: string}).fingerprint;
    expect(await call(client, "aisb_request_build_plan_approval", {...workspace, fingerprint: datasetFingerprint, steps: datasetSteps}))
      .toMatchObject({ok: true, value: {status: "pending"}});
    await connectorSettings(app, page); await trigger.click();
    await dialog.getByRole("button", {name: new RegExp("^Review request " + datasetFingerprint.slice(0, 8))}).click();
    await expect(dialog.getByRole("list", {name: "Permissions and limits"})).toContainText("Stop for result review before saving");
    await expect(dialog.getByRole("list", {name: "Requested changes"})).toContainText("Input column: team. Output column: priority.");
    await dialog.getByRole("radio", {name: "Approve all listed changes"}).check();
    await dialog.getByRole("button", {name: "Approve all changes", exact: true}).click();
    await expect(dialog.getByText("Plan approved.", {exact: true})).toBeVisible();
    await dialog.getByRole("button", {name: "Close plan review"}).click();
    const datasetTarget = {...workspace, fingerprint: datasetFingerprint, approvalRevision: 2, step: 1};
    const datasetStart = await call(client, "aisb_run_approved_build_step", datasetTarget);
    if (datasetStart.ok) expect(datasetStart).toMatchObject({value: {kind: "started", operation: "data.prepare-local-dataset",
      reference: {workspaceId, taskId: expect.any(String)}}});
    else expect(datasetStart.code).toBe("headless.operation-unconfirmed");
    const selection = {kind: "plan-step", fingerprint: datasetFingerprint, step: 1};
    let acceptedTaskId: string | undefined;
    await expect.poll(async () => {
      const status = await call(client, "aisb_dataset_task_status", {...workspace, selection});
      // An interrupted reply cannot disclose an unaccepted task or authorize
      // another dispatch. Poll only the exact causal receipt, never start again.
      if (!status.ok) {expect(status.code).toBe("headless.forbidden"); return "awaiting-accepted-receipt";}
      expect(status.value).not.toHaveProperty("data");
      const value = status.value as {state: string; taskId: string};
      if (acceptedTaskId) expect(value.taskId).toBe(acceptedTaskId);
      acceptedTaskId = value.taskId;
      return value.state;
    }, {timeout: 90_000, message: "the existing dataset worker produces a required review without saving output"}).toBe("review-required");
    expect(await call(client, "aisb_run_approved_build_step", datasetTarget)).toMatchObject({ok: true, value: {
      kind: "replayed", operation: "data.prepare-local-dataset", reference: {workspaceId, taskId: acceptedTaskId}}});
    const resultReview = await call(client, "aisb_dataset_task_review", {...workspace, selection});
    expect(resultReview).toMatchObject({ok: true, value: {taskId: acceptedTaskId, state: "review-required", review: {
      taskId: acceptedTaskId, approvalAllowed: true, saveAvailable: true, counts: {acceptedRows: 2}}}});
    expect(resultReview).not.toHaveProperty("value.review.samples");
    const quality = (resultReview.value as {review: {reportFingerprint: string; policyFingerprint: string}}).review;
    const resultSteps = [{operation: "data.save-prepared-dataset", idempotencyKey: randomUUID(), taskId: acceptedTaskId,
      reportFingerprint: quality.reportFingerprint, outputBaseName: "Synthetic reviewed support answers"}];
    const resultPreview = await call(client, "aisb_preview_build_plan", {...workspace, steps: resultSteps});
    expect(resultPreview).toMatchObject({ok: true, value: {version: "aisb-build-plan-preview-v5"}});
    const resultFingerprint = (resultPreview.value as {fingerprint: string}).fingerprint;
    expect(await call(client, "aisb_request_build_plan_approval", {...workspace, fingerprint: resultFingerprint, steps: resultSteps}))
      .toMatchObject({ok: true, value: {status: "pending"}});
    const resultTarget = {...workspace, fingerprint: resultFingerprint, approvalRevision: 2, step: 1};
    expect(await call(client, "aisb_run_approved_build_step", resultTarget)).toMatchObject({ok: false});
    await connectorSettings(app, page); await trigger.click();
    await dialog.getByRole("button", {name: new RegExp("^Review request " + resultFingerprint.slice(0, 8))}).click();
    await expect(dialog.getByRole("list", {name: "Permissions and limits"})).toContainText("immutable dataset version");
    await expect(dialog.getByRole("list", {name: "Requested changes"})).toContainText(quality.reportFingerprint);
    await dialog.getByRole("radio", {name: "Approve all listed changes"}).check();
    await dialog.getByRole("button", {name: "Approve all changes", exact: true}).click();
    await expect(dialog.getByText("Plan approved.", {exact: true})).toBeVisible();
    await dialog.getByRole("button", {name: "Close plan review"}).click();
    const savedDataset = await call(client, "aisb_run_approved_build_step", resultTarget);
    expect(savedDataset).toMatchObject({ok: true, value: {kind: "committed", operation: "data.save-prepared-dataset",
      reference: {workspaceId, taskId: acceptedTaskId, datasetId: expect.any(String), versionId: expect.any(String)}}});
    expect(await call(client, "aisb_run_approved_build_step", resultTarget))
      .toEqual({ok: true, value: {...savedDataset.value as object, kind: "replayed"}});
    const savedReference = (savedDataset.value as {reference: {datasetId: string; versionId: string; versionDigest: string}}).reference;
    const versions = await call(client, "aisb_dataset_versions", {...workspace, datasetId: savedReference.datasetId,
      versionIds: [savedReference.versionId]});
    expect(versions).toMatchObject({ok: true, value: {versions: [{versionId: savedReference.versionId,
      versionDigest: savedReference.versionDigest, totalRows: 2, sourceCount: 1, splitSeed: 42,
      recipeDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/), quality: {
        policyFingerprint: quality.policyFingerprint, reportFingerprint: "sha256:" + quality.reportFingerprint}}]}});
    expect(await call(client, "aisb_preview_context_generation", {...contextInput, sources: [{kind: "dataset-version",
      datasetId: savedReference.datasetId, versionId: savedReference.versionId, versionDigest: savedReference.versionDigest, role: "train"}]}))
      .toMatchObject({ok: true, operation: "context.preview-generation", value: {runtimeReadiness: "not-checked", modelCalls: 0}});
    await verifySavedStep(await invokeDataStep(2), "Fixture data intake");
    await page.getByRole("button", { name: "Data", exact: true }).click();
    await page.getByRole("tab", { name: "Artifact Browser", exact: true }).click();
    const savedRow = page.getByRole("region", { name: "Uploaded artifacts", exact: true }).locator("article")
      .filter({ has: page.getByRole("heading", { name: savedFilename, exact: true, level: 4 }) });
    await expect(savedRow).toHaveCount(1);
    await savedRow.getByRole("button", { name: "View Details", exact: true }).click();
    await expect(page.getByRole("region", { name: "Artifact preview", exact: true })).toContainText("triage");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", {name: "Artifact preview", exact: true})).toBeHidden();
    const presentationRegion = await connectorSettings(app, page);
    await installPairingDialogDriver(app, true, "presentation");
    await presentationRegion.getByRole("button", {name: "Pair a client that can request window control", exact: true}).click();
    const displayCredential = await exchangePairing(address, pin, await takePairingCode(app));
    const display = dataPresentationClient = await connectMcp(address, pin, displayCredential, undefined, "presentation");
    const windows = await call(display, "aisb_list_windows", workspace);
    const [windowTarget] = (windows.value as {windows: object[]}).windows;
    expect(windowTarget).toBeTruthy();
    const requested = await call(display, "aisb_request_window", {target: windowTarget, requestKey: randomUUID(), taskId: randomUUID()});
    const attempt = (requested.value as {request: {target: object}}).request.target;
    const consent = page.getByRole("dialog", {name: "Automation takeover request", exact: true});
    await expect(consent).toContainText("Data sources, dataset versions, accepted Data tasks, saved Context, accepted Context tasks and Context search summaries.");
    await consent.getByRole("button", {name: "Accept automation takeover", exact: true}).click();
    let lease: object | undefined;
    await expect.poll(async () => {
      const status = await call(display, "aisb_window_status", {target: attempt});
      lease = (status.value as {lease?: object} | undefined)?.lease; return !!lease;
    }).toBe(true);
    const dataSourceIntent = {action: "show-data-source", taskId: savedInput.taskId, fileId: savedInput.fileId,
      taskRevision: (sourceStatus.value as {revision: number}).revision};
    const dataVersionIntent = {action: "show-dataset-version", datasetId: savedReference.datasetId,
      versionId: savedReference.versionId, versionDigest: savedReference.versionDigest};
    for (const intent of [{...dataSourceIntent, taskRevision: 1}, {action: "show-dataset-task", taskId: randomUUID()}])
      expect(await call(display, "aisb_present_in_window", {target: lease, commandId: randomUUID(), intent})).toMatchObject({ok: false});
    const shown = page.getByRole("region", {name: "Resource shown by automation", exact: true});
    for (const [intent, title] of [[dataSourceIntent, "Saved source data"], [dataVersionIntent, "Saved dataset version"],
      [{action: "show-dataset-task", taskId: acceptedTaskId}, "Dataset preparation"]] as const) {
      const resourceId = "versionId" in intent ? intent.versionId : intent.taskId;
      if (typeof resourceId !== "string" || resourceId.length === 0) throw new Error("The presented resource has no exact saved identity.");
      const command = {target: lease, commandId: randomUUID(), intent};
      expect(await call(display, "aisb_present_in_window", command)).toMatchObject({ok: true});
      await expect(shown.getByRole("heading", {name: title, exact: true})).toBeVisible();
      await expect(shown).toContainText(resourceId);
      await expect.poll(async () => (await call(display, "aisb_present_in_window", command)).value)
        .toMatchObject({kind: "command", duplicate: true, receipt: {status: "applied"}});
      expect(await call(display, "aisb_window_context", {target: lease})).toMatchObject({ok: true, value: {context: {selection: intent}}});
      await expect(shown).not.toContainText(savedFilename);
    }
    await page.getByRole("button", {name: "Revoke automation takeover", exact: true}).click();
    await expect(shown).toHaveCount(0);
    await expect.poll(async () => {
      const status = await call(display, "aisb_window_status", {target: attempt});
      const value = status.value as {kind?: string; request?: {status: string}} | undefined;
      return !status.ok || value?.kind === "ended" || value?.request?.status === "ended";
    }).toBe(true);
    expect(await call(display, "aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: dataVersionIntent}))
      .toEqual({ok: false, code: "headless.forbidden"});
    expect(await call(display, "aisb_window_context", {target: lease})).toEqual({ok: false, code: "headless.forbidden"});
    expect(await call(client, "aisb_dataset_versions", {...workspace, datasetId: savedReference.datasetId, versionIds: [savedReference.versionId]})).toEqual(versions);
    expect(await call(client, "aisb_dataset_task_status", {...workspace, selection})).toMatchObject({ok: true, value: {taskId: acceptedTaskId, state: "succeeded"}});
  } finally {
    try { await Promise.all([mcp?.close(), dataPresentationClient?.close()]); }
    finally { await lifetime.retire(); }
  }
});

test("packaged Desktop observes a running approved turn from a separately paired MCP client", async () => {
  test.setTimeout(240_000);
  const profile = prepareHeadlessDesktopProfile("conversation");
  const launch = () => electron.launch({ executablePath: profile.executablePath, env: profile.env,
    args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000 });
  let client: Client | undefined;
  let presentationClient: Client | undefined;
  let activeApp: ElectronApplication | undefined;
  let phase: "before-restart" | "after-restart" = "before-restart";
  let runtimeStarted = false;
  const retire = async () => {
    if (!activeApp) return;
    const app = activeApp;
    activeApp = undefined;
    if (runtimeStarted) {
      const cache = profile.env.HF_HUB_CACHE;
      const outcome = await closeDesktopAndQualifyOwnedWorkers(app, cache, test.info(), phase);
      if (phase === "before-restart") {
        // Retain the confirmed first worker identity, but keep it distinct from
        // the second launch's fresh markers. The synthetic model cache stays put.
        const names = (await readdir(cache)).filter(name => /^qualification-worker-identity-[0-9]+\.json$/.test(name));
        if (names.length !== outcome.physicalWorkersObserved) throw new Error("Unexpected qualification worker count.");
        for (const name of names) {
          const original = path.join(cache, name);
          const stats = await lstat(original);
          const prior = path.join(cache, "retired-" + name);
          if (!stats.isFile() || stats.isSymbolicLink() || stats.size > 1024 || await realpath(original) !== original ||
              await lstat(prior).then(() => true, error => { if (error.code === "ENOENT") return false; throw error; }))
            throw new Error("The retired worker marker cannot be preserved.");
          const marker = JSON.parse(await readFile(original, "utf8"));
          if (marker.parentPid !== outcome.mainPid || name !== `qualification-worker-identity-${marker.pid}.json`)
            throw new Error("The retired worker marker does not match the owned launch.");
          await rename(original, prior);
        }
      }
    } else await app.close();
    runtimeStarted = false;
  };
  const rejectSetup = async (stage: string) => {
    const known = ["initial-runtime", "restarted-runtime", "model-bridge", "reference-unconfirmed", "reference-refused",
      "saved-model-identity", "download-unconfirmed", "download-refused", "downloaded-model-identity", "renderer-unavailable"];
    const outcome = known.includes(stage) ? stage : "unexpected-stage";
    await saveObservation({stage: outcome}, "headless-desktop-conversation-setup");
    throw new Error(`Controlled conversation setup failed at ${outcome}.`);
  };
  const startRuntime = async (page: Page, stage: "initial-runtime" | "restarted-runtime") => {
    // A lost startup response may still leave a worker to account for.
    runtimeStarted = true;
    const started = await page.evaluate(async () => {
      const api = (window as unknown as { desktopApi?: { controlPythonRuntime: (input: { action: string }) => Promise<{ ok: boolean }> } }).desktopApi;
      return (await api?.controlPythonRuntime({ action: "start" }))?.ok === true;
    }).catch(() => false);
    if (!started) await rejectSetup(stage);
  };
  try {
    const first = activeApp = await launch();
    const firstPage = await first.firstWindow({ timeout: 60_000 });
    await expect(firstPage.getByRole("heading", { name: "Create a Workspace", exact: true })).toBeVisible({ timeout: 60_000 });
    const workspaceId = await createFormWorkspace(firstPage, "Approved chat qualification");
    await startRuntime(firstPage, "initial-runtime");
    const setup = await firstPage.evaluate(async workspaceId => {
      type Result = {ok: boolean; value?: {model?: {modelRecordId?: string}}};
      const api = (window as unknown as { desktopApi?: {
        saveModelReference(input: object): Promise<Result>;
        downloadModel(input: object): Promise<Result>;
      } }).desktopApi;
      if (typeof api?.saveModelReference !== "function" || typeof api.downloadModel !== "function")
        return {stage: "model-bridge"} as const;
      const target = { workspaceId, provider: "huggingface", modelId: "qualification/controlled-chat",
        displayName: "Controlled chat fixture", inferenceMode: "chat", taskTags: ["text-generation"], artifactForm: "full-model" };
      let saved: Result;
      try {saved = await api.saveModelReference(target);}
      catch {return {stage: "reference-unconfirmed"} as const;}
      if (saved?.ok === false) return {stage: "reference-refused"} as const;
      if (saved?.ok !== true) return {stage: "reference-unconfirmed"} as const;
      const modelRecordId = saved.value?.model?.modelRecordId;
      if (typeof modelRecordId !== "string" || !modelRecordId) return {stage: "saved-model-identity"} as const;
      let downloaded: Result;
      try {downloaded = await api.downloadModel({...target, modelRecordId});}
      catch {return {stage: "download-unconfirmed"} as const;}
      if (downloaded?.ok === false) return {stage: "download-refused"} as const;
      if (downloaded?.ok !== true) return {stage: "download-unconfirmed"} as const;
      if (downloaded.value?.model?.modelRecordId !== modelRecordId) return {stage: "downloaded-model-identity"} as const;
      return {stage: "ready", modelRecordId} as const;
    }, workspaceId).catch(() => ({stage: "renderer-unavailable"} as const));
    if (setup.stage !== "ready") return await rejectSetup(setup.stage);
    const {modelRecordId} = setup;
    await retire();
    seedApprovedHeadlessConversation(profile, workspaceId, modelRecordId);
    phase = "after-restart";
    const app = activeApp = await launch();
    const page = await app.firstWindow({ timeout: 60_000 });
    await startRuntime(page, "restarted-runtime");
    const region = await connectorSettings(app, page);
    await installPairingDialogDriver(app, true, "conversation");
    await region.getByRole("button", { name: "Pair a client that can run approved conversations", exact: true }).click();
    const { address, fingerprint } = await runningAddress(region);
    const credential = await exchangePairing(address, fingerprint, await takePairingCode(app));
    client = await connectMcp(address, fingerprint, credential, undefined, "conversation");
    await installPairingDialogDriver(app, true, "presentation");
    await region.getByRole("button", { name: "Pair a client that can request window control", exact: true }).click();
    const presentationCredential = await exchangePairing(address, fingerprint, await takePairingCode(app));
    presentationClient = await connectMcp(address, fingerprint, presentationCredential, undefined, "presentation");
    expect((await client.listTools()).tools.some(tool => tool.name === "aisb_create_system")).toBe(false);
    const hostIncarnationId = await hostId(client);
    const workspace = { hostIncarnationId, workspaceId };
    const list = await call(client, "aisb_list_workflows", { ...workspace, sourceKind: "reviewed-execution-plan" });
    const rows = list.value as { profileId: string; source: { sourceId: string; sourceRevision: string } }[] | undefined;
    const workflow = rows?.find(row => row.profileId === "builtin.workflow.conversation@1.0.0");
    if (!list.ok || !workflow) throw new Error("The owned approved plan was not found.");
    const prepare = await call(client, "aisb_prepare_workflow", { ...workspace, profileId: workflow.profileId, source: workflow.source });
    const prepared = prepare.value as { snapshotRevision: string; approvedSessionIds?: string[] } | undefined;
    expect(prepare.ok && prepared?.approvedSessionIds?.length).toBe(1);
    const sessionId = prepared!.approvedSessionIds![0]!;
    const input = { ...workspace, planId: workflow.source.sourceId, planRevision: workflow.source.sourceRevision,
      sessionId, snapshotRevision: prepared!.snapshotRevision, key: randomUUID(), text: "Synthetic approved chat request" };
    const refused = await call(client, "aisb_send_approved_turn", { ...input, snapshotRevision: "wrong-revision" });
    expect(refused.ok).toBe(false);
    const windows = await call(presentationClient, "aisb_list_windows", workspace);
    const window = (windows.value as { windows?: unknown[] } | undefined)?.windows?.[0];
    if (!windows.ok || !window) throw new Error("The conversation fixture did not have an owned window.");
    const requested = await call(presentationClient, "aisb_request_window", {
      target: window, requestKey: randomUUID(), taskId: randomUUID(),
    });
    const attempt = (requested.value as { request?: { target: unknown } } | undefined)?.request?.target;
    if (!requested.ok || !attempt) throw new Error("The conversation fixture could not request its own window.");
    await page.getByRole("dialog", { name: "Automation takeover request", exact: true })
      .getByRole("button", { name: "Accept automation takeover", exact: true }).click();
    let lease: unknown;
    await expect.poll(async () => {
      const result = await call(presentationClient!, "aisb_window_status", { target: attempt });
      lease = (result.value as { lease?: unknown } | undefined)?.lease;
      return result.ok && !!lease;
    }).toBe(true);
    const beforeSend = await call(client, "aisb_prepare_workflow", { ...workspace, profileId: workflow.profileId, source: workflow.source });
    const beforeSendPlan = beforeSend.value as typeof prepared;
    const admitted = await call(client, "aisb_send_approved_turn", input);
    const handle = admitted.value as { turnId: string; runId: string } | undefined;
    if (!admitted.ok || !handle?.turnId || !handle.runId) {
      const codes = ["headless.invalid-request", "headless.unsupported-version", "headless.host-changed", "headless.forbidden",
        "headless.not-found", "headless.unavailable", "headless.operation-unconfirmed", "headless.idempotency-conflict",
        "headless.idempotency-expired", "headless.operation-capacity"];
      const code = typeof admitted.code === "string" && codes.includes(admitted.code) ? admitted.code : "unavailable";
      await saveObservation({outcome: admitted.ok === true ? "missing-handle" : "not-admitted", code,
        planConfirmed: beforeSend.ok === true,
        sameSnapshot: beforeSendPlan?.snapshotRevision === prepared!.snapshotRevision,
        sameSession: Array.isArray(beforeSendPlan?.approvedSessionIds) && beforeSendPlan.approvedSessionIds.length === 1 &&
          beforeSendPlan.approvedSessionIds[0] === sessionId}, "headless-desktop-conversation-admission");
      throw new Error("No durable task handle was returned.");
    }
    const query = { ...workspace, sessionId, turnId: handle.turnId };
    const read = () => call(client!, "aisb_read_conversation_task", query);
    expect(await read()).toEqual({ ok: true, operation: "conversation-tasks.read",
      value: { sessionId, turnId: handle.turnId, turnStatus: "generating", run: { runId: handle.runId, status: "running" } } });
    const activity = region.getByRole("region", { name: "Recent chat tasks", exact: true });
    const row = activity.getByRole("listitem").filter({ hasText: handle.runId });
    await expect(row).toContainText("Running");
    await page.getByRole("button", { name: "Revoke automation takeover", exact: true }).click();
    await expect(page.getByRole("button", { name: "Settings", exact: true, description: "Settings" })).toBeEnabled();
    expect(await call(presentationClient, "aisb_window_context", { target: lease }))
      .toEqual({ ok: false, code: "headless.forbidden" });
    expect(await read()).toMatchObject({ ok: true, value: { turnStatus: "generating", run: { status: "running" } } });
    await page.getByRole("button", { name: "Systems", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Systems", exact: true })).toBeVisible();
    // A separate stdio process recovers the same handle while the worker continues.
    await client.close();
    client = await connectMcp(address, fingerprint, credential, undefined, "conversation");
    expect(await call(client, "aisb_send_approved_turn", input)).toEqual(admitted);
    await expect.poll(read, { timeout: 12_000, intervals: [100, 250, 500] }).toEqual({
      ok: true, operation: "conversation-tasks.read",
      value: { sessionId, turnId: handle.turnId, turnStatus: "succeeded", run: { runId: handle.runId, status: "succeeded" } },
    });
    await expect(page.getByRole("heading", { name: "Systems", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Settings", exact: true, description: "Settings" }).click();
    await page.getByRole("button", { name: "Local chat clients", exact: true }).click();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Completed");
    await expect(activity.getByText(input.text, { exact: false })).toHaveCount(0);
    expect(await call(client, "aisb_send_approved_turn", { ...input, text: "Different synthetic request" }))
      .toEqual({ ok: false, code: "headless.idempotency-conflict" });
  } finally {
    try { await Promise.all([client?.close(), presentationClient?.close()]); }
    finally { await retire(); }
  }
});
