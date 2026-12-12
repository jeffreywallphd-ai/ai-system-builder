import assert from "node:assert/strict";
import test from "node:test";
import {hasPassiveQuestionRequest as request, hasPassiveQuestionResponse as response} from "../headless-user-input-boundary";

test("question-only guards reject nested active data without traps or ordinary-chat size regressions", () => {
  let calls = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {calls++; throw new Error("private");}, ownKeys() {calls++; return [];}});
  const getter = Object.defineProperty({}, "target", {enumerable: true, get() {calls++; return {};}});
  const cycle: any = {}; cycle.target = cycle;
  for (const value of [proxy, getter, cycle, new Date(), () => {}, {values: Array(129).fill(false)}, {value: "x".repeat(2049)},
    Object.defineProperty({}, "hidden", {value: true})]) {
    assert.equal(request({payload: {answer: value}}), false);
    assert.equal(response({value: {question: value}}), false);
    assert.equal(response({value: {questionReceipt: value}}), false);
  }
  assert.equal(calls, 0);
  assert.equal(request({payload: {text: "x".repeat(32768)}}), true);
  assert.equal(response({value: {turn: {text: "x".repeat(65536)}}}), true);
  assert.equal(response({ok: false, error: {message: "Unavailable"}}), true);
  assert.equal(request({payload: {answer: {kind: "cancel", target: {revision: 1}}}}), true);
  assert.equal(response({value: {question: {state: "pending", question: {fields: [{id: "name"}]}}}}), true);
  assert.equal(request(proxy), false); assert.equal(response({value: proxy}), false); assert.equal(calls, 0);
});
