// @vitest-environment node
import {randomUUID} from "node:crypto";
import {expect, test, vi} from "vitest";
import {createWorkspaceId} from "../../../../../../../modules/contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  HEADLESS_APP_USER_INPUT_RESULT_BYTES, MANAGED_BROWSER_USER_INPUT_PATH, MANAGED_BROWSER_DOCUMENT_HEADER,
  readHeadlessUserInputQuestionPresentation, type HeadlessAppUserInputRequest, type HeadlessHostIncarnationId,
  type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "../../../../../../../modules/contracts/headless";
import {createManagedBrowserConsentClient} from "../managedBrowserConsentClient";
import {createConnectedQuestionController} from "../../../../../../../modules/ui/shared/assistant/connectedQuestionController";
import type {ConnectedQuestionClient} from "../../../../../../../modules/ui/shared/assistant/connectedQuestionClient";

function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("browser-question-workspace");
  const target: HeadlessUserInputTarget = {hostIncarnationId, workspaceId, clientId: randomUUID(), sessionId: randomUUID(),
    turnId: randomUUID(), requestId: randomUUID(), revision: 1};
  const question: HeadlessUserInputQuestion = {version: HEADLESS_USER_INPUT_VERSION, target, kind: "form", purpose: "configuration",
    title: "Describe the system", explanation: "Ordinary input does not grant permission.", expiresAt: Date.now() + 60_000,
    fields: Array.from({length: 8}, (_, index) => ({id: `field_${index}`, kind: "text", label: `Value ${index + 1}`, required: false,
      help: "Helpful guidance. ".repeat(25).trim(), minLength: 0, maxLength: 80}))};
  expect(readHeadlessUserInputQuestionPresentation(question)).toEqual(question);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  const transport = vi.fn<typeof fetch>(), client = createManagedBrowserConsentClient("org.synthetic", transport), abort = new AbortController();
  const list: HeadlessAppUserInputRequest = {version, operation, input: {action: "list", hostIncarnationId, workspaceId}};
  return {client, transport, abort, tab, target, question, list};
}
const success = (value: unknown) => ({ok: true, version, operation, value});

test("ordinary browser questions reuse the current document header and bounded same-origin route without provider/focus permissions", async () => {
  const f = fixture(), body = success({kind: "questions", questions: [f.question]});
  expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeGreaterThan(4096);
  f.transport.mockResolvedValueOnce(Response.json(body));
  expect(await f.client.userInput(f.tab, f.list, f.abort.signal)).toEqual(body);
  const [path, options] = f.transport.mock.calls[0]!;
  expect(path).toBe(MANAGED_BROWSER_USER_INPUT_PATH);
  expect(options).toMatchObject({method: "POST", credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store"});
  expect(new Headers(options?.headers).get(MANAGED_BROWSER_DOCUMENT_HEADER)).toBe(f.tab.proof);
  expect(new Headers(options?.headers).get("x-organization-id")).toBe("org.synthetic");
  const request = JSON.parse(options!.body as string);
  expect(request).toEqual({document: f.tab.target, request: f.list});
  expect(JSON.stringify(request)).not.toContain(f.tab.proof);
  expect(Object.keys(request)).toEqual(["document", "request"]);
});

test("read and ordinary answer acknowledgements stay correlated and values-free", async () => {
  const f = fixture(), read: HeadlessAppUserInputRequest = {version, operation, input: {action: "read", target: f.target}};
  f.transport.mockResolvedValueOnce(Response.json(success({kind: "pending", question: f.question})));
  expect((await f.client.userInput(f.tab, read, f.abort.signal))?.ok).toBe(true);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: f.target, kind: "answer" as const,
    values: [{fieldId: "field_0", value: "Invoice helper"}]};
  const receipt = {kind: "recorded", target: f.target, status: "answered"};
  f.transport.mockResolvedValueOnce(Response.json(success({kind: "acknowledged", receipt})));
  const result = await f.client.userInput(f.tab, {version, operation, input: {action: "answer", answer}}, f.abort.signal);
  expect(result).toEqual(success({kind: "acknowledged", receipt})); expect(JSON.stringify(result)).not.toContain("Invoice helper");
  f.transport.mockResolvedValueOnce(Response.json(success({kind: "pending", question: {...f.question,
    target: {...f.target, requestId: randomUUID()}}})));
  expect(await f.client.userInput(f.tab, read, f.abort.signal)).toBeUndefined();
});

test("foreign scope, invalid proof, cancellation and non-input actions never enter transport", async () => {
  const f = fixture();
  for (const input of [{action: "list", hostIncarnationId: f.tab.target.hostIncarnationId, workspaceId: createWorkspaceId("foreign")},
    {action: "list", hostIncarnationId: randomUUID(), workspaceId: f.tab.target.workspaceId},
    {action: "approve", target: f.target}, {action: "result", target: f.target}])
    expect(await f.client.userInput(f.tab, {version, operation, input} as never, f.abort.signal)).toBeUndefined();
  expect(await f.client.userInput({...f.tab, proof: "invalid"}, f.list, f.abort.signal)).toBeUndefined();
  f.abort.abort(); expect(await f.client.userInput(f.tab, f.list, f.abort.signal)).toBeUndefined(); expect(f.transport).not.toHaveBeenCalled();
});

for (const mode of ["proof", "target", "abort"] as const)
test(`a delayed browser question reply cannot survive changed ${mode}`, async () => {
  const f = fixture(); let finish!: (response: Response) => void;
  f.transport.mockImplementationOnce(() => new Promise<Response>(resolve => {finish = resolve;}));
  const pending = f.client.userInput(f.tab, f.list, f.abort.signal);
  if (mode === "proof") f.tab.proof = "b".repeat(43);
  if (mode === "target") f.tab.target = {...f.tab.target, uiIncarnationId: randomUUID()};
  if (mode === "abort") f.abort.abort();
  finish(Response.json(success({kind: "questions", questions: [f.question]})));
  expect(await pending).toBeUndefined(); expect(f.transport).toHaveBeenCalledTimes(1);
});

test("oversized, invalid UTF-8, wrong media and private failure payloads never reach the app question view", async () => {
  const f = fixture();
  const responses = [new Response("x".repeat(HEADLESS_APP_USER_INPUT_RESULT_BYTES + 1), {headers: {"content-type": "application/json"}}),
    new Response(new Uint8Array([0xff]), {headers: {"content-type": "application/json"}}),
    new Response("private upstream body", {status: 503, headers: {"content-type": "text/html"}}),
    Response.json({ok: false, code: "headless.forbidden", private: "private upstream body"})];
  for (const response of responses) {
    f.transport.mockResolvedValueOnce(response);
    expect(await f.client.userInput(f.tab, f.list, f.abort.signal)).toBeUndefined();
  }
  f.transport.mockResolvedValueOnce(Response.json({ok: false, code: "headless.forbidden"}));
  expect(await f.client.userInput(f.tab, f.list, f.abort.signal)).toEqual({ok: false, code: "headless.forbidden"});
  expect(f.transport).toHaveBeenCalledTimes(5);
});

for (const status of [401, 403])
test(`HTTP ${status} clears private question state, including an earlier unknown answer, without reading its body`, async () => {
  const f = fixture();
  const client: ConnectedQuestionClient = {
    isCurrent: () => !f.abort.signal.aborted,
    async list() {const result = await f.client.userInput(f.tab, f.list, f.abort.signal);
      return result && {version, workspaceId: f.target.workspaceId, hostIncarnationId: f.target.hostIncarnationId, result};},
    read: target => f.client.userInput(f.tab, {version, operation, input: {action: "read", target}}, f.abort.signal),
    submit: answer => f.client.userInput(f.tab, {version, operation, input: {action: "answer", answer}}, f.abort.signal),
  };
  const notices: string[] = [], controller = createConnectedQuestionController({workspaceId: f.target.workspaceId, client,
    notify: code => notices.push(code)});
  f.transport.mockResolvedValueOnce(Response.json(success({kind: "questions", questions: [f.question]})))
    .mockResolvedValueOnce(Response.json(success({kind: "pending", question: f.question})));
  expect(await controller.refresh()).toBe(true);
  expect(controller.setValue(f.question, "field_0", "Private original answer")).toBe(true);
  f.transport.mockRejectedValueOnce(Error("private network failure"));
  expect(await controller.answer(f.question)).toBe(false);
  expect(controller.getSnapshot().entries[0]?.unconfirmed).toBe(true);
  f.transport.mockResolvedValueOnce(new Response("private authorization details", {status, headers: {"content-type": "text/html"}}));
  expect(await controller.refresh()).toBe(false);
  expect(controller.getSnapshot().entries).toEqual([]); expect(notices).toContain("forbidden");
  expect(JSON.stringify(controller.getSnapshot())).not.toContain("Private original answer");
  expect(await controller.retryAnswer(f.question)).toBe(false); expect(f.transport).toHaveBeenCalledTimes(4);
  controller.retire();
});

test("authorization status cannot clear a replacement document, and server failures remain uncertain", async () => {
  const f = fixture(); let finish!: (response: Response) => void;
  f.transport.mockImplementationOnce(() => new Promise<Response>(resolve => {finish = resolve;}));
  const pending = f.client.userInput(f.tab, f.list, f.abort.signal);
  f.tab.proof = "b".repeat(43); finish(new Response("private denied body", {status: 403}));
  expect(await pending).toBeUndefined();
  f.transport.mockResolvedValueOnce(new Response("private server failure", {status: 500}));
  expect(await f.client.userInput(f.tab, f.list, f.abort.signal)).toBeUndefined();
});
