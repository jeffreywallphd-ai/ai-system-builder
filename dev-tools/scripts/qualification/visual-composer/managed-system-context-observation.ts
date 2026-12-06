import {isDeepStrictEqual} from "node:util";
import {readHeadlessWindowResult, readUiPresentationIntent, viewForUiPresentationIntent,
  type UiPresentationContext, type UiPresentationIntent, type HeadlessWindowResult} from "../../../../modules/contracts/headless";
import {copyHeadlessAssetPlanningData} from "../../../../modules/application/use-cases/asset/headless-asset-planning-data";
import {AssetWorkflowDiagnosticError} from "./headless-asset-workflow-journey";

type FailureCode = Extract<HeadlessWindowResult, {ok: false}>["code"];
type Fact = {result: "malformed" | "empty" | "unavailable"} | {result: "denied"; code: FailureCode} |
  {result: "context"; view: UiPresentationContext["view"]; ready: boolean; dirty: boolean;
    selection_action: UiPresentationIntent["action"] | "none"; evidence_kind: "build" | "test" | "release" | "none";
    view_matches: boolean; selection_matches: boolean; exact: boolean};
export type ManagedSystemContextObservation = Fact & {view_index: number};
export class ManagedSystemContextShapeError extends Error {
  readonly code = "qualification.window-context-shape";
  constructor() {super("The saved-view context reply is not its closed original shape."); this.name = "ManagedSystemContextShapeError";}
}

/** Fixed diagnostic tail, never a read quota or permission-decision cache. */
export function createManagedSystemContextDiagnostics() {
  const rows: ManagedSystemContextObservation[] = [];
  return {
    read(raw: unknown, expectedIntent: unknown, index: number): true | undefined {
      if (!Number.isInteger(index) || index < 1 || index > 6) throw new ManagedSystemContextShapeError();
      const record = (fact: Fact) => {
        if (rows.length === 32) rows.shift();
        rows.push({view_index: index, ...fact});
      };
      let parsed: HeadlessWindowResult, intent: UiPresentationIntent | undefined;
      try {
        const captured = copyHeadlessAssetPlanningData(raw);
        parsed = readHeadlessWindowResult(captured);
        // The decoder's generic unavailable fallback must not hide malformed input.
        if (!isDeepStrictEqual(captured, parsed)) throw new ManagedSystemContextShapeError();
        intent = readUiPresentationIntent(copyHeadlessAssetPlanningData(expectedIntent));
        if (!intent) throw new ManagedSystemContextShapeError();
      } catch {
        record({result: "malformed"}); throw new ManagedSystemContextShapeError();
      }
      if (!parsed.ok) {
        if (parsed.code === "headless.unavailable") {record({result: "unavailable"}); return;}
        record({result: "denied", code: parsed.code}); throw new AssetWorkflowDiagnosticError(parsed.code);
      }
      if (parsed.value.kind !== "context") {record({result: "malformed"}); throw new ManagedSystemContextShapeError();}
      const context = parsed.value.context;
      if (!context) {record({result: "empty"}); return;}
      const view = viewForUiPresentationIntent(intent);
      const exact = isDeepStrictEqual(context, {view, ready: true, dirtyNavigationBlocked: false, selection: intent});
      record({result: "context", view: context.view, ready: context.ready, dirty: context.dirtyNavigationBlocked,
        selection_action: context.selection?.action ?? "none",
        evidence_kind: context.selection?.action === "show-system-evidence" ? context.selection.evidenceTarget.kind : "none",
        view_matches: context.view === view, selection_matches: isDeepStrictEqual(context.selection, intent), exact});
      return exact ? true : undefined;
    },
    snapshot(): ManagedSystemContextObservation[] {return rows.map(row => ({...row}));},
  };
}
