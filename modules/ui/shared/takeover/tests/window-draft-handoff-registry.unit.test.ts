import assert from "node:assert/strict";
import test from "node:test";
import {createWindowDraftHandoffRegistry} from "../windowDraftHandoffRegistry";
import type {DraftHandoff} from "../windowTakeoverController";

test("nested editors retain their own registrations and restore the parent's guard", () => {
  const drafts = createWindowDraftHandoffRegistry();
  assert.deepEqual(drafts.read(), {status: "clean"}); assert.deepEqual(drafts.read(true), {status: "busy"});
  const dirty = () => ({status: "dirty", save: async () => false} as const);
  const parent = drafts.register(dirty), nested = drafts.register(() => ({status: "clean"}));
  assert.equal(drafts.read(true).status, "dirty"); nested();
  assert.equal(drafts.read(true).status, "dirty"); parent();
  assert.equal(drafts.read(true).status, "busy");
  const first = drafts.register(dirty), second = drafts.register(dirty); first(); first();
  assert.equal(drafts.read().status, "dirty"); second(); assert.equal(drafts.read().status, "clean");
});

test("explicit Save composes original editor saves serially and checks every current result", async () => {
  const drafts = createWindowDraftHandoffRegistry(), calls: number[] = [];
  let first = true, second = true;
  drafts.register(() => first ? {status: "dirty", async save() {calls.push(1); first = false; return true;}} : {status: "clean"});
  drafts.register(() => second ? {status: "dirty", async save() {calls.push(2); second = false; return true;}} : {status: "clean"});
  const selected = drafts.read(); assert.equal(selected.status, "dirty");
  if (selected.status !== "dirty") throw Error("Missing draft.");
  assert.equal(await selected.save(), true); assert.deepEqual(calls, [1, 2]); assert.equal(drafts.read().status, "clean");
});

for (const failure of ["false", "throw", "newer-edit", "busy-after-save"] as const) test(`Save cannot grant takeover after ${failure}`, async () => {
  const drafts = createWindowDraftHandoffRegistry();
  let after = false;
  drafts.register((): DraftHandoff => after && failure === "busy-after-save" ? {status: "busy"} : {status: "dirty", async save() {
    after = true;
    if (failure === "throw") throw Error("Synthetic failure");
    return failure !== "false";
  }});
  const selected = drafts.read(); assert.equal(selected.status, "dirty");
  if (selected.status !== "dirty") throw Error("Missing draft.");
  assert.equal(await selected.save(), false);
});

test("busy, throwing and invalid editor reads deny without invoking Save", () => {
  const drafts = createWindowDraftHandoffRegistry(); let saves = 0;
  drafts.register(() => ({status: "dirty", async save() {saves++; return true;}}));
  const busy = drafts.register(() => ({status: "busy"})); assert.equal(drafts.read().status, "busy"); busy();
  const throwing = drafts.register(() => {throw Error("Synthetic read failure");}); assert.equal(drafts.read().status, "busy"); throwing();
  drafts.register(() => ({status: "dirty"}) as DraftHandoff); assert.equal(drafts.read().status, "busy");
  assert.equal(saves, 0);
});

for (const change of ["register", "unregister"] as const) test(`registration ${change} retires a pending Save`, async () => {
  const drafts = createWindowDraftHandoffRegistry(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let dirty = true;
  const remove = drafts.register(() => dirty ? {status: "dirty", async save() {entered.resolve(); await release.promise; dirty = false; return true;}} : {status: "clean"});
  const selected = drafts.read(); assert.equal(selected.status, "dirty");
  if (selected.status !== "dirty") throw Error("Missing draft.");
  const waiting = selected.save(); await entered.promise; assert.equal(drafts.read().status, "busy");
  assert.equal(await selected.save(), false, "No simultaneous save attempt.");
  if (change === "register") drafts.register(() => ({status: "clean"})); else remove();
  release.resolve(); assert.equal(await waiting, false);
});

test("a captured Save rechecks busy state and registration before starting", async () => {
  const drafts = createWindowDraftHandoffRegistry(); let busy = false, saves = 0;
  const remove = drafts.register(() => busy ? {status: "busy"} : {status: "dirty", async save() {saves++; return true;}});
  const selected = drafts.read(); if (selected.status !== "dirty") throw Error("Missing draft.");
  busy = true; assert.equal(await selected.save(), false); assert.equal(saves, 0);
  remove(); assert.equal(await selected.save(), false); assert.equal(saves, 0);
});
