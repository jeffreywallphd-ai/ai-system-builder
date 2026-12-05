import assert from "node:assert/strict";
import test from "node:test";
import {DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS, DESKTOP_SYSTEM_WORKFLOW_TITLE, requireDesktopSystemFocusConsent,
  PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS, PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_TITLE,
  desktopSystemToolCaller} from "../visual-composer/desktop-system-workflow-profile";
import type {Client} from "@modelcontextprotocol/client";

test("System feature selects one fixed original Desktop case without retries or other suites", () => {
  assert.ok(Object.isFrozen(DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS));
  assert.ok(DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.includes(`--grep=${DESKTOP_SYSTEM_WORKFLOW_TITLE}$`));
  assert.ok(DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.includes("--retries=0"));
  assert.equal(DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.at(-1), "packaged-desktop-headless-systems.e2e.spec.ts");
});
test("real pretrained workflow selects only its distinct fixed case with the same limits and no retries", () => {
  assert.ok(Object.isFrozen(PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS));
  assert.ok(PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.includes(`--grep=${PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_TITLE}$`));
  assert.ok(!PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.includes(`--grep=${DESKTOP_SYSTEM_WORKFLOW_TITLE}$`));
  assert.deepEqual(PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.filter(value => !value.startsWith("--grep=")),
    DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS.filter(value => !value.startsWith("--grep=")));
});

test("System qualification preserves the original strict explicit focus preference before launch", () => {
  for (const raw of [undefined, {}, {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: true}, {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "true"},
    Object.create({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"})]) assert.throws(() => requireDesktopSystemFocusConsent(raw));
  let traps = 0;
  assert.throws(() => requireDesktopSystemFocusConsent(new Proxy({}, {getOwnPropertyDescriptor() {traps++; throw Error("Synthetic trap");}})));
  assert.equal(traps, 0); requireDesktopSystemFocusConsent({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"});
});
test("System tool calls retain original short reads and accepted-step startup ceiling without retry", async () => {
  const seen: {name: string; timeout: number}[] = [];
  const client = {async callTool(input: {name: string}, options: {timeout: number}) {seen.push({name: input.name, timeout: options.timeout});
    return {content: [{type: "text", text: '{"ok":false,"code":"headless.unavailable"}'}], isError: true};}} as unknown as Pick<Client, "callTool">;
  const call = desktopSystemToolCaller(client);
  assert.deepEqual(await call("aisb_read_system", {}), {ok: false, code: "headless.unavailable"});
  assert.deepEqual(await call("aisb_run_approved_build_step", {}), {ok: false, code: "headless.unavailable"});
  assert.deepEqual(seen, [{name: "aisb_read_system", timeout: 8000}, {name: "aisb_run_approved_build_step", timeout: 90000}]);
});
