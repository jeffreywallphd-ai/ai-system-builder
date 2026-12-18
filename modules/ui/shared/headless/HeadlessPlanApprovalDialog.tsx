import { useEffect, useId, useRef, useState } from "react";
import type { HeadlessHostIncarnationId, HeadlessPlanReviewDecisionChoice } from "../../../contracts/headless";
import type {
  DesktopPlanApprovalDecision, DesktopPlanApprovalListEntry, DesktopPlanApprovalSelection, DesktopPlanApprovalView,
} from "../../../contracts/headless";
import type { WorkspaceId } from "../../../contracts/workspace";
import { ModalDialog } from "../components/ModalDialog";
import type {HeadlessModelTrainingSettings, HeadlessAssetPlanChange, HeadlessAssetDraftChange, HeadlessAssetDraftTransition} from "../../../contracts/headless";


type Screen =
  | { kind: "closed" | "loading" | "unavailable" | "recorded" }
  | { kind: "list"; entries: readonly DesktopPlanApprovalListEntry[] }
  | { kind: "view"; view: DesktopPlanApprovalView };

export interface HeadlessPlanApprovalClient {
  list(workspaceId: WorkspaceId): Promise<readonly DesktopPlanApprovalListEntry[] | undefined> | undefined;
  open(selection: DesktopPlanApprovalSelection): Promise<DesktopPlanApprovalView | undefined> | undefined;
  decide(decision: DesktopPlanApprovalDecision, displayed: DesktopPlanApprovalView["state"]):
    Promise<DesktopPlanApprovalView["state"] | undefined> | undefined;
  dismiss(viewId: string): Promise<unknown> | undefined;
}

/** Private app UI locator, never a decision or a caller-supplied grant. The
 * original client must still list/open/authorize the actual permission record. */
export interface HeadlessPlanApprovalReference {
  readonly requestKey: string;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly selection: DesktopPlanApprovalSelection;
  readonly expectedRevision: number;
  readonly expiresAt: number;
  readonly isCurrent: () => boolean;
}

function dismiss(client: HeadlessPlanApprovalClient, view: DesktopPlanApprovalView | undefined) {
  if (view) void Promise.resolve().then(() => client.dismiss(view.viewId)).catch(() => {});
}

function decisionMessage(decision: HeadlessPlanReviewDecisionChoice): string {
  switch (decision.kind) {
    case "approve": return decision.mode === "whole-plan" ? "Approve all listed changes." : "Approve change " + decision.step + ".";
    case "deny": return "Deny the request.";
    case "cancel": return "Cancel the request.";
    case "revoke": return "Withdraw approval.";
  }
}

export function HeadlessPlanApprovalDialog({ workspaceId, workspaceName, client, surface = "popup", reference }: {
  readonly client: HeadlessPlanApprovalClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
  readonly surface?: "popup" | "chat";
  readonly reference?: HeadlessPlanApprovalReference;
}) {
  const [screen, setScreen] = useState<Screen>({ kind: "closed" });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const waitForDecision = useRef(false);
  const issued = useRef<DesktopPlanApprovalView | undefined>(undefined);
  const referenceKey = reference ? JSON.stringify([reference.requestKey, reference.hostIncarnationId,
    reference.selection.workspaceId, reference.selection.registeredClientId, reference.selection.fingerprint,
    reference.expectedRevision, reference.expiresAt]) : "";
  const latest = useRef({client, workspaceId, referenceKey, reference});
  latest.current = {client, workspaceId, referenceKey, reference};
  const [, refreshClock] = useState(0);
  const current = () => {
    const original = latest.current;
    if (original.client !== client || original.workspaceId !== workspaceId || original.referenceKey !== referenceKey) return false;
    if (!original.reference) return reference === undefined;
    try {return original.reference.selection.workspaceId === workspaceId && original.reference.expiresAt > Date.now() &&
      original.reference.isCurrent() === true && latest.current === original;} catch {return false;}
  };
  const matches = (selection: DesktopPlanApprovalSelection) => !reference ||
    selection.workspaceId === reference.selection.workspaceId && selection.registeredClientId === reference.selection.registeredClientId &&
    selection.fingerprint === reference.selection.fingerprint;
  const matchesView = (view: DesktopPlanApprovalView) => matches(view.selection) && (!reference ||
    view.preview.hostIncarnationId === reference.hostIncarnationId && view.preview.workspaceId === reference.selection.workspaceId &&
    view.state.fingerprint === reference.selection.fingerprint && view.state.revision === reference.expectedRevision);
  const [reply, setReply] = useState("");
  const chatTrigger = useRef<HTMLButtonElement>(null);
  const chatHeading = useRef<HTMLHeadingElement>(null);
  const chatOpen = surface === "chat" && screen.kind !== "closed";
  useEffect(() => {
    if (chatOpen) chatHeading.current?.focus();
  }, [chatOpen]);
  useEffect(() => {
    generation.current++; dismiss(client, issued.current); issued.current = undefined;
    waitForDecision.current = false; setBusy(false); setScreen({kind: "closed"}); setNotice(""); setReply("");
    return () => {generation.current++; dismiss(client, issued.current); issued.current = undefined;};
  }, [client, workspaceId, referenceKey]);
  useEffect(() => {
    if (!reference || screen.kind === "closed") return;
    const timer = window.setInterval(() => refreshClock(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [referenceKey, screen.kind === "closed"]);

  function close() {
    generation.current++;
    dismiss(client, issued.current);
    issued.current = undefined;
    waitForDecision.current = false;
    setBusy(false);
    setScreen({ kind: "closed" });
    if (surface === "chat") chatTrigger.current?.focus();
  }

  async function loadList() {
    const ticket = ++generation.current;
    dismiss(client, issued.current);
    issued.current = undefined;
    setScreen({ kind: "loading" });
    if (!current()) {setScreen({kind: "unavailable"}); return;}
    const entries = await Promise.resolve().then(() => current() ? client.list(workspaceId) : undefined).catch(() => undefined);
    if (ticket !== generation.current) return;
    if (!current()) {setScreen({kind: "unavailable"}); return;}
    if (reference) {
      const matching = entries?.filter(entry => matches(entry) && entry.expiresAt > Date.now());
      if (matching?.length === 1) {
        const entry = matching[0];
        await loadView({workspaceId: entry.workspaceId, registeredClientId: entry.registeredClientId, fingerprint: entry.fingerprint});
      }
      else setScreen({kind: "unavailable"});
    } else setScreen(entries ? { kind: "list", entries } : { kind: "unavailable" });
  }

  async function loadView(selection: DesktopPlanApprovalSelection) {
    const ticket = ++generation.current;
    dismiss(client, issued.current);
    issued.current = undefined;
    setScreen({ kind: "loading" });
    if (!current() || !matches(selection)) {setScreen({kind: "unavailable"}); return;}
    const view = await Promise.resolve().then(() => current() && matches(selection) ? client.open(selection) : undefined).catch(() => undefined);
    if (ticket !== generation.current) {
      dismiss(client, view);
      return;
    }
    if (!view || !current() || !matchesView(view) || (view.state.status !== "pending" && view.state.status !== "approved") ||
        view.state.expiresAt <= Date.now() || !Number.isFinite(new Date(view.state.expiresAt).getTime())) {
      dismiss(client, view);
      setScreen({ kind: "unavailable" });
      return;
    }
    issued.current = view;
    setScreen({ kind: "view", view });
  }

  async function decide(view: DesktopPlanApprovalView, decision: HeadlessPlanReviewDecisionChoice) {
    if (issued.current !== view || waitForDecision.current || !current() || !matchesView(view)) return;
    if (view.state.expiresAt <= Date.now()) {
      await loadList();
      setNotice("This request expired. Ask the client to send it again.");
      return;
    }
    const ticket = ++generation.current;
    if (surface === "chat") setReply(decisionMessage(decision));
    waitForDecision.current = true;
    setBusy(true);
    const state = await Promise.resolve().then(() => {
      if (ticket !== generation.current || issued.current !== view || !current() || !matchesView(view)) return;
      return client.decide({
        selection: view.selection, viewId: view.viewId, expectedRevision: view.state.revision, decision,
      }, view.state);
    }).catch(() => undefined);
    if (ticket !== generation.current) return;
    waitForDecision.current = false;
    setBusy(false);
    if (!current()) {dismiss(client, view); issued.current = undefined; setScreen({kind: "unavailable"}); return;}
    if (!state) {
      setNotice("The app could not confirm your decision. Check the current request before trying again.");
      await loadList();
      return;
    }
    issued.current = undefined;
    const status = {
      approved: "Plan approved.",
      pending: "Change approved.",
      denied: "Request denied.",
      cancelled: "Request canceled.",
      revoked: "Approval withdrawn.",
    };
    setNotice(status[state.status]);
    // A successful decision changes the original record revision. A reference
    // cannot silently adopt that newer record or approve its next change.
    if (reference) setScreen({kind: "recorded"});
    else if (state.status === "pending" || state.status === "approved") await loadView(view.selection);
    else await loadList();
  }

  const content = (
      <div className="ui-stack ui-stack--sm">
        <p>Workspace: {workspaceName}</p>
        {chatOpen ? <p className="ui-text-muted">Open a request from the AI client. Use the approval controls to send your decision.</p> : null}
        {chatOpen && reply ? <p><strong>You</strong> {reply}</p> : null}
        {notice ? <p role="status">{chatOpen ? <strong>AI System Builder </strong> : null}<span>{notice}</span></p> : null}
        {busy ? <p role="status">Recording your decision…</p> : null}
        {screen.kind === "loading" ? <p role="status">Loading requests…</p> : null}
        {screen.kind === "unavailable" ? <>
          <p role="status">{reference ? "The request is unavailable. It may have changed or expired. Check the assistant for its current request." :
            "The request is unavailable. It may have expired or the client may have lost access."}</p>
          <button type="button" onClick={() => void loadList()}>Refresh requests</button>
        </> : null}
        {screen.kind === "list" ? <>
          {screen.entries.length ? <ul>{screen.entries.map(entry =>
            <li key={entry.registeredClientId + entry.fingerprint}>
              <button type="button" onClick={() => { setNotice(""); setReply(""); void loadView({
                workspaceId: entry.workspaceId, registeredClientId: entry.registeredClientId, fingerprint: entry.fingerprint,
              }); }}>
                Review request {entry.fingerprint.slice(0, 8)} from Client {entry.registeredClientId.slice(0, 8)}
              </button>
            </li>)}</ul> : <p>No requests to review.</p>}
          <button type="button" onClick={() => void loadList()}>Refresh requests</button>
        </> : null}
        {screen.kind === "recorded" ? <p>Your decision was recorded. Check the assistant for its next request.</p> : null}
        {screen.kind === "view" ? <PlanApprovalDetails key={screen.view.viewId} view={screen.view} busy={busy || !current()}
          onBack={() => { setNotice(""); void loadList(); }} decide={choice => void decide(screen.view, choice)} /> : null}
      </div>
  );
  const open = () => { setNotice(""); setReply(""); void loadList(); };
  if (surface === "chat") return <>
    <button type="button" ref={chatTrigger} aria-expanded={chatOpen} onClick={chatOpen ? close : open}>
      {chatOpen ? "Hide plan approval chat" : "Open plan approval chat"}
    </button>
    {chatOpen ? <section className="ui-panel ui-stack ui-stack--sm ui-assistant-plan-chat" aria-label="Plan approval chat">
      <h3 ref={chatHeading} tabIndex={-1}>Plan approval chat</h3>
      {content}
      <button type="button" onClick={close}>Close plan approval chat</button>
    </section> : null}
  </>;
  return <>
    <button type="button" onClick={open}>{reference ? "Review this plan" : "Review plan requests"}</button>
    <ModalDialog open={screen.kind !== "closed"} title="Review plan requests" onClose={close}
      closeLabel="Close plan review" dialogClassName="ui-assistant-plan-review">
      {content}
    </ModalDialog>
  </>;
}

function PlanApprovalDetails({ view, busy, onBack, decide }: {
  readonly view: DesktopPlanApprovalView;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly decide: (choice: HeadlessPlanReviewDecisionChoice) => void;
}) {
  const { state } = view;
  const [mode, setMode] = useState<"whole-plan" | "each-change">(state.mode ?? "each-change");
  const methodName = useId();
  const isPending = state.status === "pending";
  const providerReads = view.preview.steps.some(step => step.operation === "data.save-provider-source");
  const datasetProcessing = view.preview.steps.some(step => step.operation === "data.prepare-local-dataset");
  const datasetSaving = view.preview.steps.some(step => step.operation === "data.save-prepared-dataset");
  const contextProcessing = view.preview.steps.some(step => step.operation === "context.generate-pack");
  const ragProcessing = view.preview.steps.some(step => step.operation === "context.generate-rag");
  const contextSaving = view.preview.steps.some(step => step.operation === "context.save-result");
  const contextQuerying = view.preview.steps.some(step => step.operation === "context.query");
  const modelDownloading = view.preview.steps.some(step => step.operation === "models.download");
  const modelSaving = view.preview.steps.some(step => step.operation === "models.save-download");
  const modelTraining = view.preview.steps.some(step => step.operation === "models.train");
  const imageGeneration = view.preview.steps.some(step => step.operation === "models.generate-image");
  const imageImport = view.preview.steps.some(step => step.operation === "models.import-images");
  const trainedModelSaving = view.preview.steps.some(step => step.operation === "models.save-training");
  const assetPlanChanges = view.preview.steps.some(step => step.operation === "assets.change-plan");
  const assetDraftTransitions = view.preview.steps.some(step => step.operation === "assets.transition-draft");
  const assetDraftChanges = view.preview.steps.some(step => step.operation === "assets.change-draft");
  const systemDesignChanges = view.preview.steps.some(step => step.operation === "systems.apply-edits");
  const systemBuilds = view.preview.steps.some(step => step.operation === "systems.request-build");
  const systemTests = view.preview.steps.some(step => step.operation === "systems.test-build");
  const systemReleases = view.preview.steps.some(step => step.operation === "systems.approve-release");
  const systemOperations = view.preview.steps.some(step => step.operation === "systems.invoke-lifecycle");
  const workspaceActions = view.preview.steps.some(step => step.operation === "workspaces.apply-action");
  const systemModelRead = view.preview.steps.some(step => step.operation === "systems.apply-edits" && step.requiredScopes.includes("model:read"));
  const systemArtifactRead = view.preview.steps.some(step => step.operation === "systems.apply-edits" && step.requiredScopes.includes("artifact:read"));
  const processing = datasetProcessing || contextProcessing || ragProcessing || contextQuerying || modelDownloading || modelTraining || imageGeneration || systemBuilds || systemTests || systemOperations;
  const approval = mode === "whole-plan" ? { kind: "approve", mode } as const
    : { kind: "approve", mode, step: state.approvedSteps + 1 } as const;
  return <>
    <p>Requested by Client {view.selection.registeredClientId.slice(0, 8)}</p>
    <ul aria-label="Permissions and limits">
      <li>{workspaceActions ? "Perform the workspace change shown below." : contextQuerying ? "Run only the work shown below in this workspace."
        : `${processing || assetDraftTransitions ? "Perform" : "Save"} only the changes shown below in this workspace.`}</li>
      {imageGeneration ? <>
        <li>Read only the selected saved model and checkpoint. Run the listed image batch locally, one model task at a time.</li>
        <li>Keep generated images private until you review them. Adding an image to Assets needs separate approval.</li>
        <li>A changed model, file, prompt checksum or setting needs a new request. Checksums identify the exact prompt text; the text is not stored in this plan.</li>
        <li>The app must still check the current file, model source, runtime and available resources. This preview does not confirm those checks or reserve memory.</li>
        <li>This request grants no model download, software installation, outside publication or window control.</li>
      </> : null}
      {imageImport ? <>
        <li>Add only the reviewed images listed below to Assets in this workspace. Create new image records and keep the generated source files.</li>
        <li>Check the original task, selected image files and your current permissions again before saving. A changed selection needs a new approval.</li>
        <li>These import steps do not run a model, download anything, send files to an outside service or control a window. Other listed steps have their own permissions.</li>
        <li>Approval does not confirm that the original image files have passed their required checks.</li>
      </> : null}
      {systemOperations ? <>
        <li>Perform one listed action on the exact published system release. Installation also activates the release.</li>
        <li>Check the saved release, selected run, affected previous release, resource limits and your permissions again before acting. A changed request needs a new approval.</li>
        <li>This request grants no window control, software installation, model download or outside publication. The existing runtime policy still applies.</li>
        <li>Approval does not confirm that build files are valid or that the runtime can start. Those checks remain required.</li>
      </> : null}
      {systemReleases ? <>
        <li>Publish only the exact saved build listed below as a release in this workspace.</li>
        <li>Check the saved source, build files and your permissions again before publication. Approval does not mean the files have passed those checks.</li>
        <li>This request does not deploy, activate or run the release, control a window, call a model or send files to an outside service.</li>
      </> : null}
      {systemBuilds ? <>
        <li>For these build steps: Read the listed saved system and asset definitions. Create one build record and its build files for the exact saved revision and app-selected profile.</li>
        <li>Check the saved source and your permissions again before starting. Repeating an accepted request returns its existing build.</li>
        <li>Read selected Model records only when listed for these build steps. No model is downloaded, trained or run by these build steps.</li>
        <li>These build steps do not save design changes, run the built system, publish a release or control a window. Other listed steps have their own permissions.</li>
      </> : null}
      {systemTests ? <>
        <li>For these test steps: Read the listed saved build, asset definitions and build files. Run the fixed reference-data checks with temporary test records, then save a bounded test report.</li>
        <li>These test steps make no model calls or outside service calls. They do not run custom code, change saved business records, publish a release or control a window. Other listed steps keep their own permissions.</li>
        <li>Check the exact saved source and your permissions again before these test steps start. Approval does not mean these test steps can run or that the system passed.</li>
      </> : null}
      {systemDesignChanges ? <>
        <li>Read the selected saved system and asset definitions. Save only the exact design changes listed below.</li>
        <li>Each listed design batch is one saved revision. Check the saved source and your permissions again before saving. A repeated request returns its existing saved result.</li>
        {systemModelRead ? <li>Read the selected Model records to check the design. No model is loaded, trained or run by these design steps.</li> : null}
        {systemArtifactRead ? <li>Read the saved Data and Context references needed to check the design. Do not return file contents or source text.</li> : null}
        <li>Removing an asset also removes its child assets and connected bindings. The total removal counts are shown for each change.</li>
        <li>These design steps do not build, test, run, publish, download or control a window. Other listed actions need separate permission.</li>
      </> : null}
      {assetPlanChanges ? <>
        <li>Read the selected assets and saved composition plan in this workspace. Save only the listed plan changes.</li>
        <li>Recheck your permissions and the exact source before each new save. Repeating a saved change returns its existing result.</li>
        <li>Validation checks the plan structure. Building, running, publishing and changing asset definitions need separate permission.</li>
      </> : null}
      {assetDraftTransitions ? <>
        <li>Read the selected saved asset drafts and base assets. Perform only the listed review or publication actions.</li>
        <li>Review checks the saved definition and creates a fixed review copy. It does not publish the asset.</li>
        <li>Publication needs a successful saved review and its own exact approval. Publish only the definition from that review copy.</li>
        <li>Recheck your permissions and the exact saved source before each new change. Repeating a completed change returns its original result.</li>
        <li>Keep original source files and overlays. No User Library entry, code trust, installation, activation or execution is granted.</li>
      </> : null}
      {assetDraftChanges ? <>
        <li>Read the selected asset drafts and base assets in this workspace. Save only the listed draft changes.</li>
        <li>Studio edits replace the complete semantic definition. Derived edits replace the complete semantic patch.</li>
        <li>Keep existing source files and overlays. Record these changes as AI-assisted work.</li>
        <li>Recheck your permissions and the exact source before each new save. Repeating a saved change returns its existing result.</li>
        <li>Save creates a draft. Asset review, publication, code trust and execution need separate permission.</li>
      </> : null}
      {view.preview.steps.some(step => step.operation === "data.save-local-source" || step.operation === "data.save-provider-source") ? (
        <li>Save the listed files in this workspace’s Data area.</li>
      ) : null}
      {datasetProcessing ? <>
        <li>Process the listed saved local files. Limit: 4 files, 4 MiB per file, 16 MiB total and 1,000 rows per file.</li>
        <li>Use the selected columns, data split and quality checks. Stop for result review before saving a dataset version.</li>
        <li>Dataset preparation makes no model calls. Dataset saving and publication need separate permission.</li>
      </> : null}
      {datasetSaving ? <>
        <li>Save the reviewed task output as an immutable dataset version with the name shown below.</li>
        <li>Use only the approved quality report. Include the source, recipe, data split and quality record.</li>
        <li>Saving this dataset makes no model calls. No outside publication. No second processing run.</li>
      </> : null}
      {contextProcessing ? <>
        <li>Prepare a Markdown Context pack from the listed saved sources. Limit: 4 sources, 4 MiB per source, 16 MiB total and 1,000 text chunks.</li>
        <li>Use the listed text fields, cleaning and chunk settings. Keep recorded license information; unknown terms stay unknown.</li>
        <li>Preparing this Markdown pack makes no model calls and installs no models. Review the result before a separate request to save it. Publication needs separate permission.</li>
      </> : null}
      {ragProcessing ? <>
        <li>Build a RAG database from the listed saved sources. Limit: 4 sources, 4 MiB per source, 16 MiB total and 1,000 text chunks.</li>
        <li>Read the exact listed model record and use its existing local safe-weight files to create embeddings on the selected device.</li>
        <li>Apply the selected source checks and attribution setting. Known license terms stay recorded; unknown terms stay unknown.</li>
        <li>Review the result before a separate save request. Model downloads, installation and outside publication need separate permission.</li>
      </> : null}
      {contextSaving ? <>
        <li>Save only the reviewed Context result with the name and task shown below. Limit: 64 MiB.</li>
        <li>Use the exact review fingerprint. Add the result to this workspace's Context collection.</li>
        <li>This save starts no model or processing task. Queries, rebuilding, outside publication and window control need separate permission.</li>
      </> : null}
      {contextQuerying ? <>
        <li>Search the exact saved RAG database with its original local model on the selected device. Limit: 64 MiB of saved data and 2,000 question characters.</li>
        <li>Review the question in your connected chat. The app does not save its text. Each listed search has a fixed result limit.</li>
        <li>Return only source references, scores and citation locations. Source excerpts and question text are not returned.</li>
        <li>This search does not save or publish data. Model downloads, installation and window control need separate permission.</li>
      </> : null}
      {modelDownloading ? <>
        <li>Download only the exact model files and versions listed below to AI System Builder’s model cache.</li>
        <li>Allow saved Hugging Face access to check model details. File transfers use public access only. Files that require a token are not supported.</li>
        <li>Transfers can use only the allowed sites shown for each download. The app checks the listed byte and time limits. If stopping cannot be confirmed, the outcome stays unconfirmed.</li>
        <li>The disk space amount is an estimate, not a reservation.</li>
        <li>Each download step does not add the downloaded model to the Models list, run it, train it, or publish it. Those actions need their own approval steps.</li>
      </> : null}
      {modelSaving ? <>
        <li>Save a reference to the reviewed download in this workspace’s Models list, with the name shown below.</li>
        <li>Use only the listed original task, exact model version and source fingerprint.</li>
        <li>Permission covers library metadata only. Cached files remain a shared reference. Runtime readiness stays unchecked.</li>
        <li>Saving makes no downloads, model calls, file changes, training runs or publications.</li>
      </> : null}
      {modelTraining ? <>
        <li>Read the exact saved model and dataset version listed below. Train a local model with the listed settings.</li>
        <li>Keep the trained result private until you review it. Adding it to the Models list needs a separate Save approval.</li>
        <li>Before training starts, the app must check the input files, runtime support and available memory and disk space. This preview does not confirm those checks.</li>
        <li>Each training step covers local training only. Model downloads, software installation, outside publication and window control need their own approval.</li>
      </> : null}
      {trainedModelSaving ? <>
        <li>Copy only the reviewed trained candidate from the original task below, within the app’s local file and disk-space limits.</li>
        <li>Add that copy to this workspace’s Models list with the exact name and candidate fingerprint shown below.</li>
        <li>Check current files and your permissions again before saving. Keep original files until the save and cleanup outcome is known.</li>
        <li>This uses local storage under your signed-in account. It does not provide a separate protected storage service or a reserved disk quota.</li>
        <li>Saving starts no model calls, downloads or training. Runtime support, license rights and model quality stay unchecked. Publication and window control need separate permission.</li>
      </> : null}
      <li>Limit of {state.stepCount} {contextQuerying || modelDownloading || imageGeneration ? state.stepCount === 1 ? "work item" : "work items" : `${processing || assetDraftTransitions ? "" : "saved "}${state.stepCount === 1 ? "change" : "changes"}`} for this plan.</li>
      {systemOperations ? <li>This request adds no permission to send data to an outside service. Runtime actions must keep the saved system policy.</li> : modelDownloading ? <li>Outside file transfers are required. This request makes no paid model calls.</li> : providerReads
        ? <li>Check the selected Hugging Face file and its license using your saved provider access.</li>
        : <li>No outside service calls or provider charges.</li>}
    </ul>
    <p>Request expires at <time dateTime={new Date(state.expiresAt).toISOString()}>
      {new Date(state.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
    </time>.</p>
    <ol aria-label="Requested changes">
      {view.preview.steps.map((step, index) => <li key={step.input.idempotencyKey}>
        {step.operation === "systems.invoke-lifecycle" ? <>
          <strong>{({install: "Install and activate", activate: "Activate", deactivate: "Deactivate", start: "Start", stop: "Stop", uninstall: "Uninstall"} as const)[step.input.action]} published system</strong>
          <div style={{overflowWrap: "anywhere"}}>Release: <code>{step.input.releaseId}</code>.</div>
          <div>Saved system: {step.input.lifecycle.systemId}. Saved revision: {step.input.lifecycle.revisionId}.</div>
          <div>Current state: {step.input.lifecycle.state}. Health: {step.input.lifecycle.health}.</div>
          {step.input.relatedRelease ? <div style={{overflowWrap: "anywhere"}}>Also stop and deactivate the previous release: <code>{step.input.relatedRelease.releaseId}</code>. Recheck its selected resources before acting.</div> : null}
          {step.input.selectedRunDigest ? <div>Stop only the selected current run. A different run requires a new request.</div> : null}
          <div role="group" aria-label="System operation limits">
            <strong>{step.input.action === "install" ? "New installation limits" : "Saved deployment limits"}</strong>
            <div>Maximum runtime: {step.input.limits.maximumRunSeconds.toLocaleString()} seconds.</div>
            <div>Maximum RAM: {step.input.limits.maximumMemoryMiB.toLocaleString()} MiB.</div>
            <div>Maximum output: {step.input.limits.maximumOutputBytes.toLocaleString()} bytes.</div>
            <div>Maximum concurrent runs: {step.input.limits.maximumConcurrentRuns.toLocaleString()}.</div>
          </div>
          <div>{step.input.action === "uninstall" ? "Keep runtime data after uninstalling." : "Do not delete runtime data."} No window control is granted.</div>
          <ul aria-label="Required system operation permissions">{step.requiredScopes.map(scope => <li key={scope}>{
            scope === "workspace:read" ? "Read this workspace." : scope === "asset:read" ? "Read the saved system and asset definitions." :
            scope === "asset:write" ? "Change the selected system deployment." : scope === "artifact:read" ? "Read and check the saved build files." :
            scope === "runtime:read" ? "Read the selected deployment and run status." : scope === "runtime:admin" ? "Perform the listed runtime action." :
            "Read selected Model records for this release and any affected previous release."
          }</li>)}</ul>
          <div>Build-file integrity and runtime readiness have not been checked by this preview.</div>
        </> : step.operation === "assets.transition-draft" ? <AssetDraftTransitionSummary change={step.input.change} />
        : step.operation === "assets.change-draft" ? <AssetDraftChangeSummary change={step.input.change} />
        : step.operation === "assets.change-plan" ? <AssetPlanChangeSummary change={step.input.change} /> : step.operation === "models.import-images" ? <>
          <strong>Add reviewed images to Assets: {step.input.name}</strong>
          <div style={{overflowWrap: "anywhere"}}>Original image task: <code>{step.input.taskId}</code>.</div>
          <div style={{overflowWrap: "anywhere"}}>Reviewed selection checksum: <code>{step.input.reviewDigest}</code>.</div>
          <div role="group" aria-label="Images selected for import"><ul>{step.input.images.map(image => <li key={image.index}>
            Image {image.index + 1}: {image.width} × {image.height} pixels; {image.byteLength.toLocaleString()} bytes; PNG.
            <div style={{overflowWrap: "anywhere"}}>Image checksum: <code>{image.sha256}</code>.</div>
          </li>)}</ul></div>
          <div>Only these reviewed images may be added. Existing images are not replaced. Original file and permission checks remain required.</div>
        </> : step.operation === "models.generate-image" ? <>
          <strong>Generate local images: {step.input.name}</strong>
          <div>Saved model: {step.input.model.modelRecordId}. Saved at {step.input.model.updatedAt}.</div>
          <div style={{overflowWrap: "anywhere"}}>Checkpoint: <code>{step.input.checkpointReference.fileName}</code>.</div>
          <div>Checkpoint size: {step.input.checkpointReference.byteLength.toLocaleString()} bytes.</div>
          <div style={{overflowWrap: "anywhere"}}>Checkpoint checksum: <code>{step.input.checkpointReference.sha256}</code>.</div>
          <div style={{overflowWrap: "anywhere"}}>Prompt checksum: <code>{step.input.promptDigest}</code>.</div>
          {step.input.negativePromptDigest ? <div style={{overflowWrap: "anywhere"}}>Negative prompt checksum: <code>{step.input.negativePromptDigest}</code>.</div>
            : <div>No negative prompt.</div>}
          <div role="group" aria-label="Image generation settings">
            <div>Image size: {step.input.settings.width} × {step.input.settings.height} pixels.</div>
            <div>Maximum images: {step.input.settings.numImages}. Steps per image: {step.input.settings.steps}.</div>
            <div>Prompt guidance: {step.input.settings.cfg}. Seed: {step.input.settings.seed}.</div>
            <div>Sampler: {step.input.settings.sampler ?? "runtime default (not checked)"}. Scheduler: {step.input.settings.scheduler ?? "runtime default (not checked)"}.</div>
            {step.input.settings.denoise !== undefined ? <div>Denoise: {step.input.settings.denoise}.</div> : null}
          </div>
          <div>Local model calls are required. File checks, model source, resource limits and runtime readiness still need verification. Import needs separate approval.</div>
        </> : step.operation === "models.save-training" ? <>
          <strong>Save reviewed trained model: {step.input.name}</strong>
          <div style={{overflowWrap: "anywhere"}}>Original training task: <code>{step.input.taskId}</code></div>
          <div style={{overflowWrap: "anywhere"}}>Candidate fingerprint: <code>{step.input.candidateDigest}</code></div>
          <div>Copy the exact reviewed candidate and create its Models record. Runtime support, license rights and model quality remain unchecked.</div>
        </> : step.operation === "models.train" ? <>
          <strong>Train a local model: {step.input.name}</strong>
          <div>Model record: {step.input.model.modelRecordId}. Saved at {step.input.model.updatedAt}.</div>
          <div>Dataset: {step.input.dataset.datasetId}. Saved version: {step.input.dataset.versionId}.</div>
          <div style={{overflowWrap: "anywhere"}}>Dataset version digest: <code>{step.input.dataset.versionDigest}</code></div>
          <TrainingSettings training={step.input.training} />
          {step.input.resourcePolicy ? <div role="group" aria-label="Training resource limits">
            <strong>Training resource limits</strong>
            <div>Maximum RAM: {(step.input.resourcePolicy.memoryBytes / 1024 ** 2).toLocaleString()} MiB.</div>
            <div>Maximum model copy: {(step.input.resourcePolicy.maximumModelBytes / 1024 ** 2).toLocaleString()} MiB.</div>
            <div>Maximum result files: {(step.input.resourcePolicy.maximumResultBytes / 1024 ** 2).toLocaleString()} MiB.</div>
              <div>Free disk space to keep: {(step.input.resourcePolicy.minimumFreeDiskBytes / 1024 ** 2).toLocaleString()} MiB.</div>
            <div>Maximum runtime: {Math.floor(step.input.resourcePolicy.maximumDurationSeconds / 60).toLocaleString()} minutes{step.input.resourcePolicy.maximumDurationSeconds % 60
              ? ` ${step.input.resourcePolicy.maximumDurationSeconds % 60} seconds` : ""}.</div>
            <div>These limits are ceilings. The app does not reserve this RAM at startup.</div>
            <div>To change the limits, open Settings, then Runtime. Restart the app and request a new plan.</div>
          </div> : null}
          <div>Runtime and resource checks are still required. Review the trained result before a separate Save request.</div>
        </> : step.operation === "models.save-download" ? <>
          <strong>Save reviewed model: {step.input.name}</strong>
          <div>Model: {step.input.sourceManifest.source.modelId}</div>
          <div style={{overflowWrap: "anywhere"}}>Exact version: <code>{step.input.sourceManifest.source.revision}</code></div>
          <div style={{overflowWrap: "anywhere"}}>Original download task: <code>{step.input.taskId}</code></div>
          <div>{step.input.sourceManifest.source.license.kind === "provider-declared"
            ? <>License reported by the provider: {step.input.sourceManifest.source.license.identifier}.</>
            : "License: Not reported by the provider."} Saving does not confirm license rights.</div>
          <div>Selected files: {step.input.sourceManifest.source.files.length}. Bytes recorded at completion: {step.input.sourceManifest.source.totalBytes.toLocaleString()}.</div>
          <div style={{overflowWrap: "anywhere"}}>Source fingerprint: <code>{step.input.sourceManifest.manifestDigest}</code></div>
          <div>Library reference only. Runtime support and current file availability remain unchecked.</div>
        </> : step.operation === "models.download" ? <>
          <strong>Download model files: {step.input.name}</strong>
          <div>Model: {step.input.sourceManifest.source.modelId}</div>
          <div style={{overflowWrap: "anywhere"}}>Exact version: <code>{step.input.sourceManifest.source.revision}</code></div>
          <div>Format: Transformers safetensors.</div>
          <div>File access: Public files without credentials. Private or gated file downloads are unavailable in this workflow.</div>
          <div>{step.input.sourceManifest.source.license.kind === "provider-declared"
            ? <>License reported by the provider: {step.input.sourceManifest.source.license.identifier}.</>
            : "License: Not reported by the provider."} A download does not confirm license rights.</div>
          <div>Selected file bytes: {step.maximumTotalBytes.toLocaleString()}.</div>
          <div>Disk space estimate during transfer: {step.temporaryStorageEstimateBytes.toLocaleString()} bytes. Final files use about {step.maximumTotalBytes.toLocaleString()} bytes.</div>
          <div>Time limit: {Math.floor(step.maximumDurationSeconds / 60)} minutes {step.maximumDurationSeconds % 60} seconds.</div>
          {step.input.inferenceMode ? <div>Planned use: {step.input.inferenceMode}.</div> : null}
          <ul aria-label="Allowed download sites">{step.input.allowedOrigins.map(origin => <li key={origin}><code>{origin}</code></li>)}</ul>
          <details><summary>Selected files ({step.input.sourceManifest.source.files.length})</summary>
            <ul>{step.input.sourceManifest.source.files.map(file => <li key={file.path}>{file.path}: {file.sizeBytes.toLocaleString()} bytes.</li>)}</ul>
            <div style={{overflowWrap: "anywhere"}}>Source fingerprint: <code>{step.input.sourceManifest.manifestDigest}</code></div>
          </details>
          <div>File integrity and runtime support are not yet checked. Adding or running this model needs separate approval.</div>
        </> : step.operation === "data.save-local-source" || step.operation === "data.save-provider-source" ? <>
          <strong>{step.operation === "data.save-provider-source"
            ? "Save the selected Hugging Face source in Data" : "Save the selected file in Data"}</strong>
          <div>File reference {step.input.fileId}</div>
          <div>Upload {step.input.taskId}, version {step.input.taskRevision}</div>
        </> : step.operation === "data.prepare-local-dataset" ? <>
          <strong>Prepare a dataset from saved local files</strong>
          <ul>{step.input.sources.map(source => <li key={source.taskId + source.fileId}>
            File reference {source.fileId}. Upload {source.taskId}, version {source.taskRevision}.
          </li>)}</ul>
          <div>Input column: {step.input.recipe.inputColumn}. Output column: {step.input.recipe.outputColumn}.</div>
          <div>Data split: {step.input.split.trainRatio * 100}% training, {step.input.split.validationRatio * 100}% validation,
            {" "}{step.input.split.testRatio * 100}% test. Seed: {step.input.split.seed}.</div>
          <div>Quality checks: {step.input.qualityPreset}. Review required.</div>
        </> : step.operation === "data.save-prepared-dataset" ? <>
          <strong>Save reviewed dataset: {step.input.outputBaseName}</strong>
          <div>Preparation task: {step.input.taskId}</div>
          <div>Approved quality report: {step.input.reportFingerprint}</div>
        </> : step.operation === "context.query" ? <>
          <strong>Search a saved RAG database</strong>
          <div style={{overflowWrap: "anywhere"}}>Question fingerprint: <code>{step.input.queryDigest}</code></div>
          <div>Saved Context: {step.input.reference.contextId}. Original task: {step.input.reference.taskId}.</div>
          <div>Saved data digest: {step.input.reference.artifactDigest}.</div>
          <div>Model record: {step.input.modelRecordId}. Saved at {step.input.modelUpdatedAt}.</div>
          <div>Device: {step.input.embeddingDevice}. Return at most {step.input.maximumResults} citation results.</div>
        </> : step.operation === "context.save-result" ? <>
          <strong>Save reviewed Context: {step.input.name}</strong>
          <div>Context task: {step.input.taskId}</div>
          <div>Reviewed result: {step.input.reportFingerprint}</div>
        </> : step.operation === "context.generate-pack" || step.operation === "context.generate-rag" ? <>
          <strong>{step.input.rebuildOf ? step.operation === "context.generate-rag" ? "Rebuild RAG database" : "Rebuild Context pack"
            : step.operation === "context.generate-rag" ? "Build RAG database" : "Prepare Context pack"}: {step.input.name}</strong>
          {step.input.rebuildOf ? <>
            <div>Saved Context: {step.input.rebuildOf.contextId}. Original task: {step.input.rebuildOf.taskId}.</div>
            <div>Saved artifact digest: {step.input.rebuildOf.artifactDigest}.</div>
            <div>Create a new result with the original sources and settings. Keep the saved Context unchanged.</div>
          </> : null}
          <ul>{step.input.sources.map(source => <li key={JSON.stringify(source)}>
            {source.kind === "ingestion-file" ? <>
              File reference {source.fileId}. Upload {source.taskId}, version {source.taskRevision}.
            </> : <>
              Dataset {source.datasetId}. Saved version {source.versionId}. Part: {source.role}.
              {" "}Version digest: {source.versionDigest}.
            </>}
          </li>)}</ul>
          <div>Text fields: {step.input.settings.textFields.length ? step.input.settings.textFields.join(", ") : "No specific fields selected"}.</div>
          {step.input.settings.kind === "rag-database" ? <>
            <div>Model record: {step.input.settings.modelRecordId}. Saved at {step.input.settings.modelUpdatedAt}.</div>
            <div>Device: {step.input.settings.device}. Embedding batch size: {step.input.settings.batchSize}.</div>
            <div>Source checks: {step.input.settings.sourceChecks.preset}. Languages: {step.input.settings.sourceChecks.allowedLanguages.join(", ")}.</div>
            <div>Require license: {step.input.settings.sourceChecks.requireLicenseMetadata ? "Yes" : "No"}.
              {" "}Require consent: {step.input.settings.sourceChecks.requireConsentMetadata ? "Yes" : "No"}.
              {" "}Include source attribution: {step.input.settings.sourceChecks.includeSourceAttribution ? "Yes" : "No"}.</div>
          </> : null}
          <div>{step.input.settings.kind === "markdown-context-pack" ? <>Cleaning: {step.input.settings.cleaningPreset}. </> : null}
            Chunk size: {step.input.settings.chunkCharacters} characters.
            {" "}Overlap: {step.input.settings.overlapCharacters} characters. Maximum chunks: {step.input.settings.maximumChunks}.</div>
          <div>{step.operation === "context.generate-rag" ? "Use local embeddings." : "No summarization or model calls."}
            {" "}Result review and a separate save request are required.</div>
        </> : step.operation === "systems.approve-release" ? <>
          <strong>Publish saved build as a workspace release</strong>
          <div>Saved system: {step.input.systemId}. Saved revision: {step.input.revisionId}. Build: {step.input.buildId} (version {step.input.buildRevision}).</div>
          <div>Destination: this workspace ({step.input.destination.workspaceId}).</div>
          <div>{step.input.summary.outputCount} build files. {step.input.summary.evidenceCount} evidence files. {step.input.summary.resourceCount} selected resources.</div>
          <div>{step.input.recordedTest ? `Recorded reference-data test: ${step.input.recordedTest.passed} passed cases. This does not prove every system feature works.` : "No reference-data test is attached to this proposal."}</div>
          <ul aria-label="Required release permissions">{step.requiredScopes.map(scope => <li key={scope}>{
            scope === "workspace:read" ? "Read this workspace." : scope === "asset:read" ? "Read the saved system and asset definitions." :
            scope === "asset:write" ? "Publish the saved system release." : scope === "artifact:read" ? "Read and verify saved build files." :
            scope === "artifact:write" ? "Save the release artifact record." : "Read selected Model records without running them."
          }</li>)}</ul>
          <details><summary>Exact release details</summary>
            <div>Release: <code>{step.input.releaseId}</code>. Release digest: <code>{step.input.releaseDigest}</code>.</div>
            <div>Lock digest: <code>{step.input.lockDigest}</code>. Artifact set digest: <code>{step.input.artifactSetDigest}</code>.</div>
            <div>Preparation fingerprint: <code>{step.input.preparationDigest}</code>.</div>
            <div>Compatible profiles: {step.input.compatibility.deploymentProfiles.join(", ")}. Host API: {step.input.compatibility.hostApiVersion}.</div>
          </details>
          <div>File integrity and execution readiness have not been checked. This approval grants no deployment or runtime permission.</div>
        </> : step.operation === "systems.test-build" ? <>
          <strong>Test saved build</strong>
          <div>Saved system: {step.input.systemId}. Saved revision: {step.input.revisionId}. Build: {step.input.buildId}.</div>
          <div>Data type: {step.input.entityType}. Fixed profile: {step.input.profileId}.</div>
          <div>{step.profile.cases.length} fixed reference-data checks. At most {step.profile.limits.maxRecords} temporary records and {step.profile.limits.maxAuditEntries} audit entries.</div>
          <div>Test data limit: {step.profile.limits.maxStoredBytes / (1024 * 1024)} MiB of stored JSON. This does not reserve process memory.</div>
          <div>Case runtime limit: {step.profile.limits.maxDurationMs / 1000} seconds. Report limit: {step.profile.limits.maxReportBytes / 1024} KiB.</div>
          <details><summary>Exact saved build and permissions</summary>
            <div>Lock digest: <code>{step.input.lockDigest}</code>. Manifest digest: <code>{step.input.manifestDigest}</code>.</div>
            <div>Required permissions: {step.requiredScopes.join(", ")}.</div>
          </details>
          <div>Readiness has not been checked. These checks cover reference-data behavior only, not every feature in the built system.</div>
        </> : step.operation === "workspaces.apply-action" ? <>
          {step.input.kind === "create" ? <>
            <strong>Create workspace {step.input.displayName}</strong>
            <div>System Foundation assets {step.input.foundation ? `included, version ${step.input.foundation.packVersion}` : "excluded"}.</div>
            <div>Open the new workspace with a separate selection.</div>
          </> : <>
            <strong>Select a workspace</strong>
            <div>Workspace ID <code>{step.input.targetWorkspaceId}</code></div>
          </>}
          <ul aria-label="Required workspace permissions">
            <li>Read the workspace scope and verify access.</li>
            <li>{step.input.kind === "create" ? "Create the named workspace." : "Save the selected workspace."}</li>
          </ul>
        </> : step.operation === "systems.request-build" ? <>
          <strong>Build saved system</strong>
          <div>Saved system: {step.input.systemId}. Saved revision: {step.input.baseRevisionId}. Record version: {step.input.baseRecordRevision}.</div>
          <div>Build profile: {step.input.profile.label} ({step.input.profile.id}).</div>
          <div>Deployment: {{"local-desktop": "This computer", "campus-server": "Server", "cloud-server": "Cloud server", "thin-client": "Browser"}[step.input.profile.deploymentProfile]}.</div>
          <div>{step.input.summary.instanceCount} assets. {step.input.summary.bindingCount} connections. {step.input.summary.resourceCount} selected resources.</div>
          <ul aria-label="Required build permissions">{step.requiredScopes.map(scope => <li key={scope}>{
            scope === "workspace:read" ? "Read this workspace." : scope === "asset:read" ? "Read saved systems and asset definitions." :
            scope === "asset:write" ? "Build from this saved system." : scope === "artifact:read" ? "Read saved build and data references." :
            scope === "artifact:write" ? "Write the new build files." : "Read selected Model records without running them."
          }</li>)}</ul>
          <details><summary>Exact build details</summary>
            <div>Profile fingerprint: <code>{step.input.profileDigest}</code></div>
            <div>Preparation fingerprint: <code>{step.input.preparationDigest}</code></div>
            <pre>{JSON.stringify(step.input.resources, null, 2)}</pre>
          </details>
          <div>Build readiness is checked again before starting. A build is not a release or runtime test.</div>
        </> : step.operation === "systems.apply-edits" ? <>
          <strong>Save system design changes</strong>
          <div>Saved system: {step.input.systemId}. Saved revision: {step.input.baseRevisionId}. Record version: {step.input.baseRecordRevision}.</div>
          <div>{step.input.summary.editCount} edits. {step.input.summary.removedInstanceCount || step.input.summary.removedBindingCount
            ? <>Remove {step.input.summary.removedInstanceCount} assets in total, including child assets, and {step.input.summary.removedBindingCount} connected bindings.</>
            : <>No assets or bindings will be removed.</>}</div>
          <div>Validation: {step.input.summary.validation === "valid" ? "Passed" : "Passed with warnings"}. Execution has not been checked.</div>
          <ul aria-label="System design edits">{step.input.edits.map((edit, editIndex) => <li key={editIndex}>
            {edit.kind === "add" ? <>Add asset {edit.instanceId}: {edit.definitionId}@{edit.version}.
              Parent: {edit.parentInstanceId}. Section: {edit.slotId}. Position: {edit.order}.
              <pre>{JSON.stringify(edit.configuration, null, 2)}</pre></>
              : edit.kind === "configure" ? <>Update asset {edit.instanceId}. <pre>{JSON.stringify(edit.values, null, 2)}</pre></>
              : edit.kind === "add-supporting-asset" ? <>Add supporting data or action asset {edit.instanceId}: {edit.definitionId}@{edit.version}.
                This asset has no canvas position. <pre>{JSON.stringify(edit.configuration, null, 2)}</pre></>
              : edit.kind === "connect-form-route" ? <>Set route from form page {edit.fromPageId} to {edit.destinationId}.
                Connection: {edit.bindingId}. Rule position: {edit.priority}.
                {edit.when ? <pre>{JSON.stringify(edit.when, null, 2)}</pre> : <> Use as the default route.</>}</>
              : edit.kind === "connect-form-action" ? <>Send mapped answers from form {edit.formInstanceId} to Create Record action {edit.operationInstanceId}.
                Connection: {edit.bindingId}. <ul>{edit.mappings.map(mapping => <li key={mapping.fieldId}>
                  Answer {mapping.fieldId} → record field {mapping.recordField}.</li>)}</ul>
                Save these settings only. Record creation requires the original released-system runtime.</>
              : edit.kind === "select-model" ? <>Use saved model {edit.modelRecordId} for conversation {edit.instanceId}.</>
              : edit.kind === "connect-conversation" ? <>Connect conversation {edit.composerInstanceId} to saved history {edit.historyInstanceId}.
                Connection: {edit.bindingId}. Use saved messages only.</>
              : edit.kind === "connect" ? <>Connect {edit.sourceInstanceId}/{edit.sourcePortId} to {edit.targetInstanceId}/{edit.targetPortId}.
                Connection: {edit.bindingId}. Type: {edit.bindingKind}.</>
              : edit.kind === "move" ? <>Move asset {edit.instanceId} into {edit.parentInstanceId}, section {edit.slotId}, position {edit.order}.</>
              : <>Remove asset {edit.instanceId} and all its child assets.</>}
          </li>)}</ul>
        </> : <>
          <strong>{step.operation === "systems.create" ? "Create " : step.operation === "systems.clone" ? "Copy as " : "Rename to "}
            {step.input.name}</strong>
          {"templateId" in step.input ? <div>Template: {step.input.templateId}</div>
            : <div>Saved system: {step.input.systemId}. Saved revision: {step.input.baseRevisionId}.
              Record version: {step.input.baseRecordRevision}.</div>}
          {"description" in step.input && step.input.description !== undefined
            ? <div>Description: {step.input.description}</div> : null}
        </>}
        {index < state.approvedSteps ? <div>Approved</div> : null}
      </li>)}
    </ol>
    {isPending ? <>
      {state.mode === undefined ? <fieldset disabled={busy}>
        <legend>Approval method</legend>
        <label><input type="radio" name={methodName} checked={mode === "each-change"}
          onChange={() => setMode("each-change")} /> Approve each change separately</label>
        <label><input type="radio" name={methodName} checked={mode === "whole-plan"}
          onChange={() => setMode("whole-plan")} /> Approve all listed changes</label>
      </fieldset> : <p>{state.approvedSteps} of {state.stepCount} changes approved.</p>}
      <button type="button" disabled={busy} onClick={() => decide(approval)}>
        {mode === "whole-plan" ? "Approve all changes" : "Approve change " + (state.approvedSteps + 1)}
      </button>
      <button type="button" disabled={busy} onClick={() => decide({ kind: "deny" })}>Deny request</button>
      <button type="button" disabled={busy} onClick={() => decide({ kind: "cancel" })}>Cancel request</button>
    </> : <p>{state.stepCount === 1 ? "The change is approved." : `All ${state.stepCount} changes are approved.`}</p>}
    {state.approvedSteps > 0 ? <button type="button" disabled={busy} onClick={() => decide({ kind: "revoke" })}>
      Withdraw approval
    </button> : null}
    <button type="button" disabled={busy} onClick={onBack}>Back to requests</button>
  </>;
}

function AssetDraftChangeSummary({change}: {change: HeadlessAssetDraftChange}) {
  const title = change.kind === "create-studio" ? "Create a Studio asset draft"
    : change.kind === "edit-studio" ? "Replace a Studio draft’s semantic definition"
    : change.kind === "create-derived" ? "Create a customized asset draft" : "Replace a customized draft’s semantic patch";
  const definitionRef = change.kind === "create-studio" ? change.definitionRef
    : change.kind === "create-derived" ? change.derivedDefinitionRef : undefined;
  return <>
    <strong>{title}</strong>
    {definitionRef ? <div>New asset: {definitionRef.id}. Version: {definitionRef.version}.</div> : null}
    {change.kind === "edit-studio" ? <div>Studio draft: {change.draftId}. Saved revision: {change.expectedRevision}.</div> : null}
    {change.kind === "edit-derived" ? <div>Customized draft: {change.customizationId}. Saved revision: {change.expectedRevision}.</div> : null}
    {change.kind === "create-derived" ? <>
      <div>Base asset: {change.baseDefinitionRef.id}. Version: {change.baseDefinitionRef.version}.</div>
      <div>Base implementation: {change.baseImplementationReleaseId}.</div>
    </> : null}
    <details><summary>{"semanticDefinition" in change ? "Proposed semantic definition" : "Proposed semantic patch"}</summary>
      <pre style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{JSON.stringify(
        "semanticDefinition" in change ? change.semanticDefinition : change.semanticPatch, null, 2)}</pre>
    </details>
  </>;
}

function AssetPlanChangeSummary({change}: {change: HeadlessAssetPlanChange}) {
  const title = change.kind === "create" ? "Create an asset composition plan" : change.kind === "build" ? "Create a plan with the listed assets and connections"
    : change.kind === "rename" ? "Update the plan name and description" : change.kind === "select-projection" ? "Add an asset to the plan"
    : change.kind === "remove-projection" ? "Remove an asset from the plan" : change.kind === "set-role" ? "Change an asset’s role in the plan"
    : change.kind === "connect" ? "Connect two assets in the plan" : change.kind === "disconnect" ? "Remove a connection from the plan"
    : "Validate the saved plan and save its planning status";
  return <>
    <strong>{title}</strong>
    {"planId" in change ? <div>Saved plan: {change.planId}</div> : null}
    {"name" in change ? <div>Name: {change.name}</div> : null}
    {"description" in change && change.description !== undefined ? <div>Description: {change.description || "Empty"}</div> : null}
    {"projectionId" in change ? <div>Asset projection: {change.projectionId}</div> : null}
    {change.kind === "remove-projection" ? <div>Remove its connections in separate changes first. Connected assets cannot be removed.</div> : null}
    {"role" in change ? <div>Plan role: {change.role ?? "Default role"}</div> : null}
    {"label" in change && change.label !== undefined ? <div>Plan label: {change.label}</div> : null}
    {change.kind === "set-role" ? <div>Plan element: {change.nodeId}</div> : null}
    {change.kind === "connect" ? <div>From {change.sourceNodeId} to {change.targetNodeId}. Relationship: {change.relationshipKind}.</div> : null}
    {change.kind === "disconnect" ? <div>Connection: {change.relationshipId}</div> : null}
    {change.kind === "build" ? <>
      <ul aria-label="Assets in the new plan">{change.assets.map(asset => <li key={asset.projectionId}>
        {asset.projectionId}. Role: {asset.role ?? "Default role"}.{asset.label !== undefined ? ` Label: ${asset.label}.` : ""}
      </li>)}</ul>
      {change.connections.length ? <ul aria-label="Connections in the new plan">{change.connections.map(edge => <li
        key={edge.sourceProjectionId + ":" + edge.targetProjectionId + ":" + edge.relationshipKind}>
        From {edge.sourceProjectionId} to {edge.targetProjectionId}. Relationship: {edge.relationshipKind}.
      </li>)}</ul> : <div>No connections requested.</div>}
    </> : null}
  </>;
}

function TrainingSettingList<T extends object>({values, labels}: {values: T; labels: Record<keyof T, string>}) {
  return <dl>{(Object.keys(labels) as (keyof T)[]).filter(key => values[key] !== undefined).map(key => {
    const value = values[key];
    const text = typeof value === "boolean" ? value ? "Yes" : "No" : Array.isArray(value) ? value.join(", ") : String(value);
    return <div key={String(key)}><dt>{labels[key]}</dt><dd>{text}</dd></div>;
  })}</dl>;
}

function TrainingSettings({training}: {training: HeadlessModelTrainingSettings}) {
  const {lora, quantization, ...advanced} = training.advancedParameters ?? {};
  return <section aria-label="Training settings">
    <div>Training task: {training.trainingTask}. Method: {training.method}.</div>
    <TrainingSettingList values={training.commonParameters} labels={{numEpochs: "Epochs", maxSteps: "Maximum training steps",
      batchSize: "Batch size", learningRate: "Learning rate", weightDecay: "Weight decay", maxSequenceLength: "Maximum sequence length", seed: "Random seed"}} />
    {training.advancedParameters ? <details><summary>Advanced training settings</summary>
      <TrainingSettingList values={advanced} labels={{gradientAccumulationSteps: "Gradient accumulation steps", warmupSteps: "Warmup steps",
        warmupRatio: "Warmup ratio", schedulerType: "Learning rate schedule", evalIntervalSteps: "Evaluation interval in steps",
        checkpointIntervalSteps: "Checkpoint interval in steps", saveTotalLimit: "Checkpoint limit", mixedPrecision: "Mixed precision",
        gradientCheckpointing: "Gradient checkpointing"}} />
      {lora ? <><h4>LoRA settings</h4><TrainingSettingList values={lora} labels={{rank: "Rank", alpha: "Alpha",
        dropout: "Dropout", targetModules: "Target modules"}} /></> : null}
      {quantization ? <><h4>Quantization settings</h4><TrainingSettingList values={quantization} labels={{loadIn4Bit: "Load in 4-bit",
        loadIn8Bit: "Load in 8-bit", bnb4BitQuantType: "4-bit quantization type", bnb4BitComputeDtype: "4-bit compute type"}} /></> : null}
    </details> : null}
    {training.validation ? <details><summary>Post-training check settings</summary>
      <TrainingSettingList values={training.validation} labels={{enabled: "Enable post-training checks", expectedLoRA: "Expect LoRA adapters",
        expectedRecurrentAdditions: "Expect recurrent additions", taskTags: "Expected model tasks"}} />
    </details> : null}
    <p>Settings not listed here use the existing training defaults. The app must check compatibility before it starts.</p>
  </section>;
}

function AssetDraftTransitionSummary({change}: {change: HeadlessAssetDraftTransition}) {
  const publishing = change.kind === "publish-studio" || change.kind === "publish-derived";
  const id = "draftId" in change ? change.draftId : change.customizationId;
  return <>
    <strong>{publishing ? "Publish a reviewed asset definition" : "Review a saved asset draft"}</strong>
    <div>Saved draft: <code>{id}</code>. Saved revision: {change.expectedRevision}.</div>
    <div>{publishing ? "Publish only the definition from its fixed review copy. This does not admit code or run the asset."
      : "Check the saved definition and create a fixed review copy. This does not publish the asset."}</div>
  </>;
}
