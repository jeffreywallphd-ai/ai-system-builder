import assert from "node:assert/strict";
import {test} from "node:test";
import type {createHeadlessMcpReadForwarder, createManagedHeadlessMcpReadForwarder,
  HeadlessPlanReviewForwardRequest as LegacyPlanRequest, HeadlessQuestionForward} from "../createHeadlessMcpReadForwarder.mjs";
import type {HeadlessCatalogForward, HeadlessCatalogForwardRequest, HeadlessCatalogForwardResult,
  HeadlessPlanReviewForwardRequest} from "../headlessCatalogForwarding";
import {createHeadlessToolBroker} from "../createHeadlessToolBroker";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type DesktopForward = NonNullable<ReturnType<typeof createHeadlessMcpReadForwarder>>;
type ManagedForward = NonNullable<ReturnType<typeof createManagedHeadlessMcpReadForwarder>>;
type CallOf<T extends (...args: never[]) => unknown> = (...args: Parameters<T>) => ReturnType<T>;
type ExactDesktop = Assert<Equal<HeadlessCatalogForward, CallOf<DesktopForward>>>;
type ExactManaged = Assert<Equal<HeadlessCatalogForward, CallOf<ManagedForward>>>;
type ExactDesktopQuestions = Assert<Equal<DesktopForward["questions"], HeadlessQuestionForward | undefined>>;
type ExactManagedQuestions = Assert<Equal<ManagedForward["questions"], HeadlessQuestionForward | undefined>>;
type PreservedExport = Assert<Equal<HeadlessPlanReviewForwardRequest, LegacyPlanRequest>>;
type IsAny<T> = 0 extends (1 & T) ? true : false;
type ClosedRequest = Assert<Equal<IsAny<HeadlessCatalogForwardRequest>, false>>;
type ClosedResult = Assert<Equal<IsAny<HeadlessCatalogForwardResult>, false>>;
const typeProofs: [ExactDesktop, ExactManaged, ExactDesktopQuestions, ExactManagedQuestions, PreservedExport, ClosedRequest, ClosedResult] =
  [true, true, true, true, true, true, true];

test("plain finite forwarding contract retains both original SDK signatures and legacy type export", async () => {
  assert.ok(typeProofs.every(Boolean));
  const seen: HeadlessCatalogForwardRequest[] = [], signal = new AbortController().signal;
  const forward: HeadlessCatalogForward = async (request, actual) => {assert.equal(actual, signal); seen.push(request); return {ok: false, code: "headless.forbidden"};};
  const broker = createHeadlessToolBroker({forward});
  assert.deepEqual(await broker.call({name: "aisb_host_describe", argumentsJson: "{}"}, {signal, isCurrent: () => true}),
    {kind: "reply", resultJson: '{"ok":false,"code":"headless.forbidden"}', isError: true});
  assert.deepEqual(seen, [{version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}}]);
});

// These are compile-time compatibility checks, never forwarded operations.
// @ts-expect-error Arbitrary operations remain outside the finite request union.
const unknownOperation: HeadlessCatalogForwardRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "shell.run", input: {}};
// @ts-expect-error Arbitrary success operation names do not enter the result union.
const unknownResult: HeadlessCatalogForwardResult = {ok: true, operation: "shell.run", value: {}};
void unknownOperation; void unknownResult;
