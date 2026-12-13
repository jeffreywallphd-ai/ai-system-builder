import {useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {ASSISTANT_PROVIDER_LABELS} from "../../../contracts/settings";
import {FRONTIER_ASSISTANT_MESSAGES, FRONTIER_ASSISTANT_WIRE_LIMITS, type FrontierAssistantCode} from "../../../contracts/frontier-assistant";
import {ApplicationIcon} from "../components/ApplicationIcon";
import {LoadingSpinner} from "../components/LoadingSpinner";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient, type HeadlessPlanApprovalReference} from "../headless/HeadlessPlanApprovalDialog";
import {useNotificationCenter} from "../notifications/NotificationProvider";
import {AssistantDisclosureDialog, type AssistantDisclosureSelection} from "./AssistantDisclosureDialog";
import type {AssistantClient} from "./assistantClient";
import {createAssistantDrawerController, type AssistantDrawerController, type AssistantDrawerSnapshot} from "./assistantDrawerController";
import {AssistantTaskList} from "./AssistantTaskList";
import {AssistantQuestionSurface} from "./AssistantQuestionSurface";
import {ConnectedQuestionPanel} from "./ConnectedQuestionPanel";
import {createConnectedQuestionController, type ConnectedQuestionSnapshot} from "./connectedQuestionController";
import {CONNECTED_QUESTION_MESSAGES, CONNECTED_QUESTION_POLL_MS, type ConnectedQuestionClient} from "./connectedQuestionClient";

const EMPTY: AssistantDrawerSnapshot = Object.freeze({draft: "", messages: Object.freeze([]),
  earlierMessagesHidden: false, busy: false, stopping: false, uncertain: false, retired: false});
const empty = () => EMPTY;
const noSubscription = () => () => {};
const EMPTY_QUESTIONS: ConnectedQuestionSnapshot = Object.freeze({entries: Object.freeze([]), loading: false, retired: false, pendingCount: 0});
const emptyQuestions = () => EMPTY_QUESTIONS;
const MIN_WIDTH = 320;
export interface AssistantDrawerProps {
  readonly client: AssistantClient;
  readonly questionClient?: ConnectedQuestionClient;
  readonly workspaceId?: string;
  readonly workspaceName?: string;
  readonly onOpenSettings: () => boolean;
  readonly planControls?: ReactNode | ((reference?: HeadlessPlanApprovalReference) => ReactNode);
  readonly planApprovals?: {
    readonly workspaceId: string;
    readonly client: HeadlessPlanApprovalClient;
    readonly chatClient?: HeadlessPlanApprovalClient;
    readonly isCurrent?: () => boolean;
  };
}

/** Mounted beside both normal shells, outside manual-editor suspension. Only
 * this portal is hidden on close; original editors and backend work stay owned. */
export function AssistantDrawer({client, questionClient, workspaceId, workspaceName = "this workspace", onOpenSettings, planApprovals, planControls}: AssistantDrawerProps) {
  const notifications = useNotificationCenter();
  const notificationsRef = useRef(notifications.publish); notificationsRef.current = notifications.publish;
  const registry = useMemo(() => new Map<string, AssistantDrawerController>(), [client]);
  const lease = useRef<{registry: typeof registry; client: AssistantClient} | undefined>(undefined);
  // A native approval is a selection from one original app connection and
  // workspace. Retire its whole subtree before displaying another workspace.
  const nativeScope = useRef({client, workspaceId, generation: 0});
  if (nativeScope.current.client !== client || nativeScope.current.workspaceId !== workspaceId) {
    nativeScope.current = {client, workspaceId, generation: nativeScope.current.generation + 1};
  }
  const controller = useMemo(() => {
    if (!isWorkspaceId(workspaceId)) return;
    const existing = registry.get(workspaceId); if (existing) return existing;
    if (registry.size >= 8) return;
    const next = createAssistantDrawerController({workspaceId, client,
      isQuestionCurrent: () => nativeScope.current.client === client && nativeScope.current.workspaceId === workspaceId,
      notify: code => notificationsRef.current({
      source: "AI assistant", workspaceId, title: "Assistant needs attention", tone: "error",
      dedupeKey: `assistant:${workspaceId}:${code}`, message: FRONTIER_ASSISTANT_MESSAGES[code],
    })});
    registry.set(workspaceId, next); return next;
  }, [client, registry, workspaceId]);
  const snapshot = useSyncExternalStore(controller?.subscribe ?? noSubscription, controller?.getSnapshot ?? empty, empty);
  const pendingTasks = snapshot.view?.tasks?.some(task => task.sourceStatus !== "current" || task.settlement !== "confirmed");
  const [open, setOpen] = useState(false), [width, setWidth] = useState(440);
  const openRef = useRef(open);
  useLayoutEffect(() => {openRef.current = open;}, [open]);
  const questionScope = useRef({client: questionClient, workspaceId});
  if (questionScope.current.client !== questionClient || questionScope.current.workspaceId !== workspaceId)
    questionScope.current = {client: questionClient, workspaceId};
  const selectedQuestionScope = questionScope.current;
  const questionController = useMemo(() => {
    if (!questionClient || !isWorkspaceId(workspaceId)) return;
    return createConnectedQuestionController({workspaceId, client: questionClient,
      isSelected: () => questionScope.current === selectedQuestionScope,
      canAnswer: () => questionScope.current === selectedQuestionScope && openRef.current,
      notify: code => notificationsRef.current({source: "Connected assistant", workspaceId, title: "Question needs attention",
        tone: code === "uncertain" ? "warning" : "error", dedupeKey: `connected-question:${workspaceId}:${code}`, message: CONNECTED_QUESTION_MESSAGES[code]}),
      onQuestion: target => notificationsRef.current({source: "Connected assistant", workspaceId, title: "Assistant needs an answer", tone: "info",
        dedupeKey: `connected-question:${workspaceId}:${target.requestId}:${target.revision}`,
        message: "Open the assistant drawer to answer the connected assistant's question. No in-app API key is needed."}),
    });
  }, [questionClient, workspaceId, selectedQuestionScope]);
  const questionSnapshot = useSyncExternalStore(questionController?.subscribe ?? noSubscription,
    questionController?.getSnapshot ?? emptyQuestions, emptyQuestions);
  const connectedQuestionId = questionSnapshot.entries.find(entry => entry.state === "pending")?.question.target.requestId;
  const hasConnectedQuestion = connectedQuestionId !== undefined;
  const lastConnectedQuestion = useRef<string | undefined>(undefined);
  const questionLease = useRef<{controller: typeof questionController} | undefined>(undefined);
  const questionClientLease = useRef<{client: typeof questionClient} | undefined>(undefined);
  useEffect(() => {
    const mine = {controller: questionController}; questionLease.current = mine;
    return () => {queueMicrotask(() => {
      if (questionLease.current !== mine && questionLease.current?.controller === questionController) return;
      questionController?.retire();
    });};
  }, [questionController]);
  useEffect(() => {
    const mine = {client: questionClient}; questionClientLease.current = mine;
    return () => {queueMicrotask(() => {
      if (questionClientLease.current !== mine && questionClientLease.current?.client === questionClient) return;
      try {questionClient?.dispose?.();} catch { /* Delivery retirement is not backend Stop. */ }
    });};
  }, [questionClient]);
  useEffect(() => {
    if (!questionController) return;
    let live = true, timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (!document.hidden) await questionController.refresh();
      if (live && !questionController.getSnapshot().retired) timer = setTimeout(() => {void poll();}, CONNECTED_QUESTION_POLL_MS);
    };
    void poll();
    return () => {live = false; clearTimeout(timer);};
  }, [questionController]);
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [sharing, setSharing] = useState<AssistantDisclosureSelection>();
  const trigger = useRef<HTMLButtonElement>(null), drawer = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const transcript = useRef<HTMLDivElement>(null), follow = useRef(true), focusOnOpen = useRef(false);
  const drag = useRef<{x: number; width: number} | undefined>(undefined);
  const id = useId(), headingId = id + "-heading", inputId = id + "-message", statusId = id + "-status";
  const maxWidth = Math.max(MIN_WIDTH, Math.min(760, viewport - 16));
  const actualWidth = Math.min(Math.max(MIN_WIDTH, width), maxWidth);
  const adjustWidth = (next: number) => setWidth(Math.min(Math.max(MIN_WIDTH, next), maxWidth));
  const notify = (code: FrontierAssistantCode) => notificationsRef.current({source: "AI assistant", workspaceId,
    title: "Assistant needs attention", tone: "error", message: FRONTIER_ASSISTANT_MESSAGES[code]});

  useEffect(() => {
    const mine = {registry, client}; lease.current = mine;
    return () => {queueMicrotask(() => {
      // StrictMode can probe effects without retiring the actual document.
      if (lease.current !== mine && lease.current?.registry === registry) return;
      for (const entry of registry.values()) entry.retire();
      try {client.dispose?.();} catch { /* Presentation cleanup cannot declare backend settlement. */ }
    });};
  }, [registry, client]);
  useLayoutEffect(() => {setSharing(undefined);}, [controller, workspaceId]);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize); return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!controller || snapshot.retired || !snapshot.view ||
        !snapshot.uncertain && !pendingTasks && !["running", "approval-required", "input-required", "unconfirmed"].includes(snapshot.view.phase)) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const poll = async () => {await controller.refresh(); if (live) timer = setTimeout(() => void poll(), 2000);};
    timer = setTimeout(() => void poll(), 2000);
    return () => {live = false; clearTimeout(timer);};
  }, [controller, snapshot.view?.phase, snapshot.uncertain, snapshot.retired, pendingTasks]);
  useLayoutEffect(() => {
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      if (document.hasFocus() && !document.querySelector('[aria-modal="true"]')) heading.current?.focus();
    }
  }, [open]);
  useLayoutEffect(() => {
    if (open && follow.current && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [open, controller, snapshot.messages, snapshot.view?.question?.question.target.requestId,
    snapshot.view?.approval?.fingerprint, snapshot.view?.approval?.revision, snapshot.view?.approval?.step]);
  useLayoutEffect(() => {
    if (open && connectedQuestionId && lastConnectedQuestion.current !== connectedQuestionId && follow.current && transcript.current) {
      transcript.current.scrollTop = 0; follow.current = false;
    }
    lastConnectedQuestion.current = connectedQuestionId;
  }, [open, connectedQuestionId]);

  const close = useCallback((restore = true) => {
    openRef.current = false;
    const focused = document.activeElement;
    const returnFocus = restore && document.hasFocus() && (focused === trigger.current || !!drawer.current?.contains(focused));
    setOpen(false); setSharing(undefined); drag.current = undefined;
    if (returnFocus) queueMicrotask(() => {
      if (trigger.current?.isConnected && !document.querySelector('[aria-modal="true"]')) trigger.current.focus();
    });
  }, []);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented &&
          (drawer.current?.contains(event.target as Node) || event.target === trigger.current)) {
        event.preventDefault(); close();
      }
    };
    window.addEventListener("keydown", escape); return () => window.removeEventListener("keydown", escape);
  }, [open, close]);
  const show = () => {
    if (open) {close(); return;}
    focusOnOpen.current = true; follow.current = !hasConnectedQuestion; setOpen(true);
    if (questionController && hasConnectedQuestion) {
      void questionController.refresh(); return;
    }
    if (controller) void controller.open(); else if (isWorkspaceId(workspaceId)) notify("assistant.limit");
  };
  const settings = () => {if (onOpenSettings()) close(false); else notify("assistant.busy");};
  const view = snapshot.view;
  const questionExpired = view?.question?.state === "pending" && view.question.question.expiresAt <= Date.now();
  const status = snapshot.retired ? "This app connection has ended." : snapshot.stopping ? "Stopping. Waiting for the app to confirm completion…" :
    snapshot.questionBusy ? "Sending your answer…" : snapshot.questionUnconfirmed ? questionExpired ?
      "This question has expired. The last answer was not confirmed. Check status." : "The answer was not confirmed. Check status before trying again." :
    questionExpired ? "This question has expired. Check status for the current request." :
    snapshot.uncertain ? view ? "Checking the original request. Its result is not confirmed." :
      "The chat connection was not confirmed. Check the app's running tasks before reopening the app." : snapshot.busy ? "Sending the request…" :
    view?.phase === "input-required" ? "Waiting for your answer below." :
    view?.phase === "approval-required" ? "Waiting for your sharing permission." :
    view?.phase === "closed" ? "Chat stopped. Tasks from this chat remain below." :
    view?.question?.state === "answered" ? view.phase === "idle" ? "Your answer was received. Ready for your message." : "Your answer was received. The assistant is working…" :
    view?.question?.state === "cancelled" ? "This question was cancelled. Other accepted work is unchanged." :
    view?.phase === "running" ? "The assistant is working…" : view ? "Ready for your message." : "Set up a default provider and model to start.";
  let approvalsCurrent = false;
  try {approvalsCurrent = isWorkspaceId(workspaceId) && !!planApprovals && planApprovals.workspaceId === workspaceId && (planApprovals.isCurrent?.() ?? true) === true;} catch {}
  const visibleSharing = sharing && view && sharing.hostIncarnationId === view.hostIncarnationId &&
    sharing.sessionId === view.sessionId && sharing.approval.permissions.workspaceId === workspaceId ? sharing : undefined;
  const ordinaryPlanControls = typeof planControls === "function" ? planControls() : planControls;
  const question = view?.question?.question;
  let questionPermissionControls: ReactNode;
  if (controller && view?.question?.state === "pending" && question?.kind === "approval-reference" &&
      question.reference.kind === "plan-review" && isWorkspaceId(workspaceId)) {
    const original = JSON.stringify(question), generation = nativeScope.current.generation;
    const reference: HeadlessPlanApprovalReference = {
      requestKey: JSON.stringify([generation, question.target]), hostIncarnationId: question.target.hostIncarnationId,
      selection: {workspaceId, registeredClientId: question.target.clientId, fingerprint: question.reference.fingerprint},
      expectedRevision: question.reference.revision, expiresAt: question.expiresAt,
      isCurrent() {
        try {
          const current = controller.getSnapshot();
          return nativeScope.current.generation === generation && nativeScope.current.client === client &&
            nativeScope.current.workspaceId === workspaceId && client.isCurrent() === true && !current.retired &&
            !current.uncertain && !current.questionUnconfirmed && !current.busy && !current.stopping && !current.taskBusyId &&
            current.view?.phase === "input-required" && current.view.question?.state === "pending" &&
            JSON.stringify(current.view.question.question) === original &&
            (!planApprovals || planApprovals.workspaceId === workspaceId && (planApprovals.isCurrent?.() ?? true) === true);
        } catch {return false;}
      },
    };
    if (typeof planControls === "function") questionPermissionControls = planControls(reference);
    else if (approvalsCurrent && planApprovals) questionPermissionControls = <>
      <HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName={workspaceName} client={planApprovals.client} reference={reference}/>
      {planApprovals.chatClient ? <HeadlessPlanApprovalDialog surface="chat" workspaceId={workspaceId} workspaceName={workspaceName}
        client={planApprovals.chatClient} reference={reference}/> : null}
    </>;
  }

  return <>
    <button ref={trigger} type="button" className="ui-shell__settings-button" aria-label={open ? "Close AI assistant" : "Open AI assistant"}
      title="AI assistant" aria-expanded={open} aria-controls={id} onClick={show}><ApplicationIcon name="assistant" /></button>
    {open ? createPortal(<aside ref={drawer} id={id} className="ui-assistant-drawer" aria-labelledby={headingId}
      style={{width: viewport <= 640 ? "100vw" : actualWidth}}>
      <div className="ui-assistant-drawer__resize" role="separator" aria-label="Resize assistant" aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH} aria-valuemax={maxWidth} aria-valuenow={actualWidth} aria-controls={id} tabIndex={viewport > 640 ? 0 : -1}
        onKeyDown={event => {if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          event.preventDefault(); adjustWidth(event.key === "Home" ? MIN_WIDTH : event.key === "End" ? maxWidth :
            actualWidth + (event.key === "ArrowLeft" ? 24 : -24));
        }}}
        onPointerDown={event => {if (event.button !== 0) return; event.preventDefault();
          drag.current = {x: event.clientX, width: actualWidth}; event.currentTarget.setPointerCapture?.(event.pointerId);}}
        onPointerMove={event => {if (drag.current) adjustWidth(drag.current.width + drag.current.x - event.clientX);}}
        onPointerUp={() => {drag.current = undefined;}} onLostPointerCapture={() => {drag.current = undefined;}} />
      <header className="ui-assistant-drawer__header">
        <div><h2 ref={heading} id={headingId} tabIndex={-1}>AI assistant</h2><p>{workspaceName}</p></div>
        <button type="button" aria-label="Close assistant drawer" onClick={() => close()}><ApplicationIcon name="close" /></button>
      </header>
      <div className="ui-assistant-drawer__connection">
        {hasConnectedQuestion ? <p>You can answer connected-assistant questions without setting up in-app chat.</p> : <>
        {view ? <p>{ASSISTANT_PROVIDER_LABELS[view.provider]} · <span>{view.modelId}</span></p> : null}
        <p id={statusId} role="status" aria-live="polite">{snapshot.busy || view?.phase === "running" ? <LoadingSpinner label="Assistant request in progress" /> : null}{status}</p>
        {!isWorkspaceId(workspaceId) ? <p>Choose a workspace in the header to use the assistant.</p> : null}
        <button type="button" onClick={settings}>Set up API keys in Settings</button>
        {controller && !view && !snapshot.busy && !snapshot.uncertain ? <button type="button" onClick={() => void controller.open()}>Connect assistant</button> : null}
        </>}
      </div>
      <div className="ui-assistant-drawer__transcript" ref={transcript} role="log" aria-label="Chat messages" aria-live="polite"
        onScroll={event => {const node = event.currentTarget; follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;}}>
        {questionController ? <ConnectedQuestionPanel controller={questionController} snapshot={questionSnapshot} enabled={open}/> : null}
        {snapshot.earlierMessagesHidden ? <p>Earlier messages are hidden to keep this chat responsive.</p> : null}
        {snapshot.messages.map(message => <article key={message.id} className={`ui-assistant-message ui-assistant-message--${message.role}`}>
          <h3>{message.role === "user" ? "You" : "AI assistant"}</h3><p>{message.text || "The assistant returned an empty message."}</p>
        </article>)}
        {view?.question?.state === "pending" && view.question.question.kind === "form" &&
            view.question.question.purpose === "resource-selection" ? <p aria-label="Workspace for this question">
          This question belongs to {workspaceName}. To use another workspace, select it in the app header,
          then open its assistant. This request stays in its original workspace. Changing workspace does not stop it.
        </p> : null}
        {view?.question ? <AssistantQuestionSurface key={JSON.stringify(view.question.question.target)} card={view.question}
          approvalControls={questionPermissionControls}
          draft={snapshot.questionDraft ?? Object.freeze({})} busy={snapshot.questionBusy === true}
          unconfirmed={snapshot.questionUnconfirmed === true} disabled={snapshot.uncertain || snapshot.stopping || snapshot.busy || !!snapshot.taskBusyId}
          onChange={(question, fieldId, value) => controller?.setQuestionValue(question, fieldId, value) ?? false}
          onSubmit={question => {void controller?.answerQuestion(question);}}
          onCancel={question => {void controller?.answerQuestion(question, true);}}/> : null}
        {view?.approval ? <section className="ui-assistant-question" aria-label="Sharing permission request">
          <h3>Review sharing permission</h3>
          <p>The assistant needs permission before it sends {view.approval.inputKind === "user" ? "your message" : "app results"} to
            {" "}{ASSISTANT_PROVIDER_LABELS[view.approval.permissions.provider]} in this workspace.</p>
          <p>Review the exact model, data, tools and limits before deciding. App changes keep their separate permissions.</p>
          <button type="button" disabled={snapshot.busy || snapshot.uncertain} onClick={() => setSharing({
            hostIncarnationId: view.hostIncarnationId, sessionId: view.sessionId, approval: view.approval!})}>Review sharing permission</button>
        </section> : null}
        {view?.tasks ? <AssistantTaskList tasks={view.tasks} busyId={snapshot.taskBusyId} unconfirmedStopIds={snapshot.unconfirmedStopIds}
          retryDisabled={snapshot.busy || snapshot.stopping || !!snapshot.draft.trim()}
          onControl={(task, action) => void controller?.controlTask({hostIncarnationId: view.hostIncarnationId, sessionId: view.sessionId, task}, action)}
          onPrepareRetry={task => {controller?.prepareRetry({hostIncarnationId: view.hostIncarnationId, sessionId: view.sessionId, task});}}/> : null}
      </div>
      <div className="ui-assistant-drawer__controls">
        {view ? <div className="ui-assistant-drawer__actions">
          <button type="button" onClick={() => void controller?.refresh()}>Check status</button>
          {["closed", "unconfirmed"].includes(view.phase) ? <button type="button" disabled={snapshot.busy || snapshot.stopping || !!snapshot.taskBusyId} onClick={() => void controller?.startNewChat()}>Start a new chat</button> :
            <button type="button" disabled={snapshot.stopping} onClick={() => void controller?.stop()}>Stop this chat</button>}
        </div> : null}
        {ordinaryPlanControls || approvalsCurrent && planApprovals ? <section key={nativeScope.current.generation} className="ui-assistant-drawer__plan-controls" aria-label="App permissions">
          <h3>App permissions</h3>
          {ordinaryPlanControls ?? (planApprovals ? <>
            <HeadlessPlanApprovalDialog client={planApprovals.client} workspaceId={workspaceId as WorkspaceId} workspaceName={workspaceName}/>
            {planApprovals.chatClient ? <HeadlessPlanApprovalDialog surface="chat" client={planApprovals.chatClient}
              workspaceId={workspaceId as WorkspaceId} workspaceName={workspaceName}/> : null}
          </> : null)}
        </section> : null}
        <form className="ui-assistant-drawer__message" onSubmit={event => {event.preventDefault(); void controller?.submit();}}>
          <label htmlFor={inputId}>Message</label>
          <textarea id={inputId} value={snapshot.draft} disabled={!controller || snapshot.retired} rows={3}
            maxLength={FRONTIER_ASSISTANT_WIRE_LIMITS.userBytes} aria-describedby={statusId}
            onChange={event => controller?.setDraft(event.currentTarget.value)} placeholder="Describe what you want to build…" />
          <button type="submit" disabled={hasConnectedQuestion || !controller || snapshot.busy || snapshot.stopping || snapshot.taskBusyId !== undefined || snapshot.uncertain || view?.phase !== "idle" || !snapshot.draft.trim()}>Send message</button>
        </form>
      </div>
      <AssistantDisclosureDialog selection={visibleSharing} view={view} workspaceName={workspaceName} busy={snapshot.busy}
        onClose={() => setSharing(undefined)} onDecision={(displayed, decision) => {void controller?.decide(displayed, decision).then(accepted => {
          if (accepted) setSharing(current => current?.hostIncarnationId === displayed.hostIncarnationId &&
            current.sessionId === displayed.sessionId && current.approval.fingerprint === displayed.approval.fingerprint &&
            current.approval.revision === displayed.approval.revision ? undefined : current);
        });}} />
    </aside>, document.body) : null}
  </>;
}
