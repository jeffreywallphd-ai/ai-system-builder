import {isValidElement, useLayoutEffect, useMemo, useRef, type ReactElement} from "react";
import {isHeadlessHostIncarnationId, readHeadlessUserInputQuestionPresentation} from "../../../contracts/headless";
import {AssistantQuestionCard, type AssistantQuestionCardProps} from "./AssistantQuestionCard";
import {projectAssistantA2uiQuestion, readAssistantA2uiQuestion} from "./a2ui/assistantA2uiProjection";
import {createAssistantA2uiAction, readAssistantA2uiAction, type AssistantA2uiLocalAction} from "./a2ui/assistantA2uiEvents";

export const ASSISTANT_QUESTION_RENDERER_VERSION = "aisb-question-renderer-v1" as const;
/** Private, trusted UI composition seam. Neither model data nor a protocol
 * document supplies this code. Application/domain policy has no renderer types. */
export interface AssistantQuestionRendererPort {
  readonly version: typeof ASSISTANT_QUESTION_RENDERER_VERSION;
  render(props: AssistantQuestionCardProps, binding: Readonly<{surfaceId: string; isCurrent: () => boolean}>): ReactElement | undefined;
}
export function createAssistantA2uiRenderer(document?: unknown): AssistantQuestionRendererPort {
  const supplied = arguments.length > 0;
  return Object.freeze({version: ASSISTANT_QUESTION_RENDERER_VERSION,
    render(props: AssistantQuestionCardProps, binding: Readonly<{surfaceId: string; isCurrent: () => boolean}>) {
      const parsed = readAssistantA2uiQuestion(supplied ? document : projectAssistantA2uiQuestion(props.card.question, binding.surfaceId),
        props.card.question, binding.surfaceId);
      if (!parsed) return;
      const question = parsed.question;
      const local = (action: AssistantA2uiLocalAction) => {
        if (!binding.isCurrent() || props.disabled || props.busy || props.unconfirmed || props.card.state !== "pending" || question.expiresAt <= Date.now()) return;
        const frame = createAssistantA2uiAction(action, question, binding.surfaceId, Date.now());
        const data = readAssistantA2uiAction(frame, question, binding.surfaceId);
        return data && binding.isCurrent() ? data : undefined;
      };
      return <AssistantQuestionCard {...props} card={{state: props.card.state, question}}
        onChange={(_displayed, fieldId, value) => {const action = local({kind: "change", fieldId, value});
          return action?.kind === "change" ? props.onChange(question, action.fieldId, action.value) : false;}}
        onSubmit={() => {if (local({kind: "submit"})?.kind === "submit") props.onSubmit(question);}}
        onCancel={() => {if (local({kind: "cancel"})?.kind === "cancel") props.onCancel(question);}}/>;
    }});
}
const defaultRenderer = createAssistantA2uiRenderer();

/** A rejected optional renderer never changes the original request or its draft.
 * Invalid neutral data invokes neither renderer. Hiding ends this UI activation,
 * not the private original request, provider turn or native work. */
export function AssistantQuestionSurface(props: AssistantQuestionCardProps & {readonly renderer?: AssistantQuestionRendererPort | false}) {
  const question = readHeadlessUserInputQuestionPresentation(props.card.question), definition = question ? JSON.stringify(question) : "invalid";
  const activation = useMemo(() => {
    let surfaceId: string | undefined;
    try {const id = crypto.randomUUID(); if (isHeadlessHostIncarnationId(id)) surfaceId = id;} catch { /* Native controls remain available. */ }
    return {surfaceId, active: false};
  }, [definition]);
  const committed = useRef<typeof activation | undefined>(undefined);
  const latest = useRef(props);
  useLayoutEffect(() => {committed.current = activation; activation.active = true;
    return () => {activation.active = false; if (committed.current === activation) committed.current = undefined;};}, [activation]);
  useLayoutEffect(() => {latest.current = props;});
  if (!question) return <p>This question is not available. Check status.</p>;
  const current = () => activation.active && committed.current === activation;
  const ready = (displayed: AssistantQuestionCardProps["card"]["question"]) => {
    const active = latest.current;
    return current() && active.card.state === "pending" && !active.disabled && !active.busy && !active.unconfirmed &&
      question.expiresAt > Date.now() && JSON.stringify(readHeadlessUserInputQuestionPresentation(displayed)) === definition;
  };
  const safe: AssistantQuestionCardProps = {...props, card: {state: props.card.state, question},
    // Native permission controls are private app composition. Neither A2UI
    // documents nor an ordinary form can select or manufacture these controls.
    approvalControls: question.kind === "approval-reference" ? props.approvalControls : undefined,
    onChange: (displayed, fieldId, value) => ready(displayed) && latest.current.onChange(displayed, fieldId, value),
    onSubmit: displayed => {if (ready(displayed)) latest.current.onSubmit(displayed);}, onCancel: displayed => {if (ready(displayed)) latest.current.onCancel(displayed);}};
  const renderer = props.renderer === undefined ? defaultRenderer : props.renderer;
  let element: ReactElement | undefined;
  if (renderer && activation.surfaceId) {
    try {if (renderer.version === ASSISTANT_QUESTION_RENDERER_VERSION && typeof renderer.render === "function")
      element = renderer.render(safe, Object.freeze({surfaceId: activation.surfaceId, isCurrent: current}));} catch { /* Use the same native request. */ }
  }
  return <div data-question-renderer={isValidElement(element) ? "a2ui" : "native"}>
    {isValidElement(element) ? element : <AssistantQuestionCard {...safe}/>}</div>;
}
