import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";

/** No keys, providers, installers, model bytes or model processes. */
export function hostAutomationFixture(documents: StructuredDocumentStore = createInMemoryStructuredDocumentStore()) {
  const id = randomUUID(); assert.ok(isHeadlessHostIncarnationId(id));
  const state = {physical: true, ready: true, reads: 0, forwards: 0, policies: 0, reviews: 0};
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.reads++; return undefined;},
    async setSecret() {assert.fail("No secret writes.");}, async hasSecret() {return false;},
    async clearSecret() {assert.fail("No secret mutation.");}}, {currentScope: () => "desktop"});
  const host = {documents, hostIncarnationId: id, isHostCurrent() {assert.equal(this, host); return state.physical;},
    isAdmissionReady() {assert.equal(this, host); return state.ready;}};
  const catalog = {async forward() {assert.equal(this, catalog); state.forwards++;
    return {ok: false as const, code: "headless.forbidden" as const};}};
  const assistant = {credentials, containsProtectedContent() {return false;}, async policy() {state.policies++; return false;},
    async requestReview() {state.reviews++;}};
  const owner: HeadlessAutomationOwner = {hostIncarnationId: id, organizationId: createOrganizationId("assembly-fixture"),
    workspaceId: createWorkspaceId("assembly-workspace"), principalId: "synthetic-person", registeredClientId: randomUUID(),
    automationId: randomUUID(), isCurrent: () => true};
  return {state, documents, options: {host, catalog, assistant}, owner};
}
