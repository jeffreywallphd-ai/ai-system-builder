import {ASSISTANT_TASK_LABELS, ASSISTANT_TASK_FACT_LABELS, type AssistantOwnedTask,
  type AssistantTaskState} from "../../../contracts/frontier-assistant";

const STATES: Record<AssistantTaskState, string> = {
  accepted: "Accepted", queued: "Waiting to start", running: "Running", "processing-result": "Preparing the result",
  "review-required": "Ready to review", succeeded: "Finished", failed: "Did not finish", cancelled: "Cancelled",
  saved: "Saved", discarded: "Discarded", unavailable: "Status unavailable", unconfirmed: "Checking the result",
};

/** Trusted, bounded app observations only. Model-authored text never creates
 * these controls. Retry prepares a draft; it grants no execution permission. */
export function AssistantTaskList({tasks, busyId, unconfirmedStopIds = [], retryDisabled, onControl, onPrepareRetry}: {
  readonly tasks: readonly AssistantOwnedTask[];
  readonly busyId?: string;
  readonly unconfirmedStopIds?: readonly string[];
  readonly retryDisabled: boolean;
  readonly onControl: (task: AssistantOwnedTask, action: "read" | "stop") => void;
  readonly onPrepareRetry: (task: AssistantOwnedTask) => void;
}) {
  if (!tasks.length) return null;
  return <section className="ui-assistant-tasks" aria-label="Tasks from this chat">
    <h3>Tasks from this chat</h3>
    <p>Stopping the chat does not cancel these tasks. Use each task's Stop button when it is available.</p>
    {tasks.map((task, index) => {
      const label = `${ASSISTANT_TASK_LABELS[task.family]} ${index + 1}`, current = task.sourceStatus === "current";
      return <article key={task.id} className="ui-assistant-task" aria-label={label}>
        <h4>{label}</h4>
        <p>{current ? STATES[task.state] : task.sourceStatus === "unconfirmed" ? "The latest status is not confirmed." : "The latest status is unavailable."}</p>
        {current && task.percent !== null ? <label>{Math.round(task.percent)}%<progress aria-label={`${label} progress`} max={100} value={task.percent}/></label> : null}
        {current && task.progress?.kind === "training" ? <p>
          {task.progress.epoch !== null ? `Epoch ${task.progress.epoch}${task.progress.totalEpochs !== null ? ` of ${task.progress.totalEpochs}` : ""}. ` : ""}
          {task.progress.batch !== null ? `Batch ${task.progress.batch}${task.progress.totalBatches !== null ? ` of ${task.progress.totalBatches}` : ""}.` : ""}
        </p> : null}
        {current && task.progress?.kind === "checks" ? <p>{task.progress.completedCases} of {task.progress.totalCases} checks finished.</p> : null}
        {unconfirmedStopIds.includes(task.id) || task.stopState === "unconfirmed" ? <p>The Stop request is not confirmed. Check status before taking another action.</p> :
          current && task.stopState === "requested" ? <p>Stop requested. Waiting for the task to finish.</p> : null}
        {current ? <p>{task.settlement === "confirmed" ? "The app confirmed that the original background work has finished." :
          "Waiting for the app to confirm that background work has finished."}</p> : null}
        <div className="ui-assistant-drawer__actions">
          <button type="button" aria-label={`Check ${label} status`} disabled={!!busyId} onClick={() => onControl(task, "read")}>Check status</button>
          {task.canStop ? <button type="button" aria-label={`Stop ${label}`} disabled={!!busyId || unconfirmedStopIds.includes(task.id)} onClick={() => onControl(task, "stop")}>Stop task</button> : null}
          {task.retry === "new-plan-required" ? <button type="button" aria-label={`Prepare retry for ${label}`} disabled={!!busyId || unconfirmedStopIds.includes(task.id) || retryDisabled}
            onClick={() => onPrepareRetry(task)}>Prepare retry message</button> : null}
        </div>
        {task.retry === "new-plan-required" ? <p>A retry starts with an editable message. A new plan needs your approval before it can run.</p> : null}
        {current && task.review ? <details><summary>Result details</summary>
          <p>{task.review.verification === "recorded-at-completion" ? "Recorded when this task finished. This does not recheck saved files or approve using the result." :
            "Current task observation. This does not approve using the result."}</p>
          {task.review.facts.length ? <dl>{task.review.facts.map(fact => <div key={fact.label}><dt>{ASSISTANT_TASK_FACT_LABELS[fact.label]}</dt>
            <dd>{fact.value.toLocaleString()}</dd></div>)}</dl> : <p>No additional summary is available.</p>}
        </details> : null}
      </article>;
    })}
  </section>;
}
