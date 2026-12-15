import {FRONTIER_ASSISTANT_WIRE_LIMITS} from "../../../contracts/frontier-assistant";

/** Original catalog <=34 plus one explicitly composed question tool. Existing
 * discovery bytes remain fixed; this grants no model calls or action authority. */
export const HEADLESS_TOOL_BROKER_LIMITS = Object.freeze({tools: FRONTIER_ASSISTANT_WIRE_LIMITS.tools, discoveryBytes: 256 * 1024});
/** Framework-neutral descriptions. Input schemas are serialized JSON, never executable objects. */
export interface HeadlessToolDescription {
  readonly name: string;
  readonly description: string;
  readonly inputSchemaJson: string;
  readonly annotations: Readonly<{
    readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean; idempotentHint?: boolean;
  }>;
}

export type HeadlessSkillGuideId = "overview" | "build-plans" | "assets" | "models" | "context-inputs";
export interface HeadlessToolContext {
  readonly tools: readonly HeadlessToolDescription[];
  readonly guides: readonly {readonly id: HeadlessSkillGuideId; readonly text: string}[];
}

export type HeadlessToolCallOutcome =
  | {readonly kind: "reply"; readonly resultJson: string; readonly isError: boolean}
  | {readonly kind: "not-dispatched"; readonly code: "headless.invalid-request" | "headless.unavailable" | "headless.busy"}
  | {readonly kind: "unconfirmed"; readonly code: "headless.unavailable"};

/** Application-owned context, never model-supplied permission or retry authority. */
export interface HeadlessToolCallContext {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
}

/** Hosts inject this port; application orchestration imports no SDK or transport schema. */
export interface HeadlessToolBrokerPort {
  listTools(): readonly HeadlessToolDescription[] | undefined;
  describe(selection: {readonly toolNames: readonly string[]; readonly guideIds: readonly HeadlessSkillGuideId[]}):
    HeadlessToolContext | undefined;
  call(request: {readonly name: string; readonly argumentsJson: string}, context: HeadlessToolCallContext):
    Promise<HeadlessToolCallOutcome>;
}
