import assert from "node:assert/strict";
import {test} from "node:test";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../../../application/ports/headless-tools";
import {extendHeadlessQuestionToolCatalog, HEADLESS_QUESTION_TOOL_NAME} from "../../../../application/services/headless-user-input/headless-question-tool-broker";
import {createHeadlessToolBroker} from "../../../transport/headless-mcp/createHeadlessToolBroker";
import {createOpenAIFrontierAssistantAdapter} from "../createOpenAIFrontierAssistantAdapter";
import {createAnthropicFrontierAssistantAdapter} from "../createAnthropicFrontierAssistantAdapter";
import {createGeminiFrontierAssistantAdapter} from "../createGeminiFrontierAssistantAdapter";
import {FRONTIER_ASSISTANT_LIMITS} from "../createFrontierAssistantProviderAdapter";

for (const enableImageActions of [false, true]) for (const [name, factory] of Object.entries({openai: createOpenAIFrontierAssistantAdapter,
  anthropic: createAnthropicFrontierAssistantAdapter, gemini: createGeminiFrontierAssistantAdapter})) {
  test(`${name}/${enableImageActions ? "images" : "ordinary"}: complete app catalog plus question tool opens without effects and refuses excess`, async () => {
    let credentials = 0, network = 0, forwards = 0;
    const broker = createHeadlessToolBroker({managed: false, enablePlanReview: true, enableModelTaskControl: true, enableImageActions,
      async forward() {forwards++; return {ok: false, code: "headless.forbidden"};}});
    const original = broker.listTools(); assert.ok(original); assert.equal(original.length, 34);
    const tools = extendHeadlessQuestionToolCatalog(original); assert.ok(tools);
    assert.equal(tools.length, HEADLESS_TOOL_BROKER_LIMITS.tools); assert.equal(tools.length, 35);
    assert.deepEqual(tools.slice(0, original.length), original); assert.equal(tools.at(-1)?.name, HEADLESS_QUESTION_TOOL_NAME);
    const adapter = factory({async resolveCredentialForUse() {credentials++; assert.fail("Construction must not read a key");},
      fetch: (async () => {network++; assert.fail("Construction must not contact a provider");}) as typeof fetch});
    const definition = {modelId: "synthetic/catalog", instructions: "Use only the exact supplied app tools.", tools, maxOutputTokens: 64, timeoutMs: 1000};
    const session = adapter.createConversation(definition, () => true); assert.ok(session, "The existing app question tool must fit the provider guard.");
    assert.equal(await session.isSettled(), true); session.close();
    const extra = {...tools[0], name: "aisb_valid_excess_tool"};
    assert.equal(adapter.createConversation({...definition, tools: [...tools, extra]}, () => true), undefined);
    assert.equal(adapter.createConversation({...definition, tools: [...tools.slice(0, -1), tools[0]]}, () => true), undefined, "Duplicate names still refuse.");
    const oversized = {...tools[0], inputSchemaJson: JSON.stringify({type: "object", description: "x".repeat(FRONTIER_ASSISTANT_LIMITS.requestBytes)})};
    assert.equal(adapter.createConversation({...definition, tools: [oversized]}, () => true), undefined, "Existing byte bounds still apply.");
    assert.equal(credentials + network + forwards, 0);
  });
}
