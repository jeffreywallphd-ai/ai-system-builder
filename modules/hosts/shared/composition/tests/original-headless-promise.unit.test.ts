import assert from "node:assert/strict";
import test from "node:test";
import {isOriginalNativePromise, observeOriginalHeadlessPromise} from "../originalHeadlessPromise";
import {observeMalformedOriginalTrainingSaveReturn} from "../headlessModelTrainingTasks";

test("original promise observation preserves values and drains ordinary rejections", async () => {
  assert.equal(isOriginalNativePromise(Promise.resolve(true)), true);
  assert.equal(await observeOriginalHeadlessPromise(Promise.resolve(true), value => value, () => false), true);
  assert.equal(await observeOriginalHeadlessPromise(Promise.reject(new Error("Synthetic private error")), () => true, () => false), false);
  await observeMalformedOriginalTrainingSaveReturn(Promise.reject(new Error("Synthetic retained Save failure")));
});

test("thenables, proxies and subclasses cannot supply original promise proof", () => {
  let hooks = 0;
  const thenable = Object.defineProperty({}, "then", {get() {hooks++; return () => {};}});
  class ForeignPromise<T> extends Promise<T> {}
  for (const value of [true, undefined, thenable, new Proxy(Promise.resolve(true), {}), new ForeignPromise(resolve => resolve(true))]) {
    assert.equal(isOriginalNativePromise(value), false);
    assert.equal(observeOriginalHeadlessPromise(value, () => {hooks++;}, () => {hooks++;}), undefined);
  }
  assert.equal(hooks, 0);
});

test("active or foreign constructor metadata is never invoked", () => {
  let hooks = 0;
  for (const descriptor of [{get() {hooks++; return Promise;}}, {value: class OtherPromise extends Promise<unknown> {}}]) {
    const value = Promise.resolve(true); Object.defineProperty(value, "constructor", descriptor);
    assert.equal(isOriginalNativePromise(value), false);
    assert.equal(observeOriginalHeadlessPromise(value, () => {hooks++;}, () => {hooks++;}), undefined);
  }
  assert.equal(hooks, 0);
});

test("safe observation never reads a native promise's own then getter", async () => {
  let hooks = 0;
  const value = Promise.resolve(true);
  Object.defineProperty(value, "then", {get() {hooks++; throw new Error("No own then access.");}});
  assert.equal(await observeOriginalHeadlessPromise(value, result => result, () => false), true);
  assert.equal(hooks, 0);
});

test("changed global species or prototype constructor refuses before attachment", () => {
  const value = Promise.resolve(true), species = Object.getOwnPropertyDescriptor(Promise, Symbol.species)!,
    constructor = Object.getOwnPropertyDescriptor(Promise.prototype, "constructor")!;
  let hooks = 0;
  try {
    Object.defineProperty(Promise, Symbol.species, {configurable: true, get() {hooks++; return Promise;}});
    assert.equal(observeOriginalHeadlessPromise(value, () => true, () => false), undefined);
  } finally {Object.defineProperty(Promise, Symbol.species, species);}
  try {
    Object.defineProperty(Promise.prototype, "constructor", {configurable: true, get() {hooks++; return Promise;}});
    assert.equal(observeOriginalHeadlessPromise(value, () => true, () => false), undefined);
  } finally {Object.defineProperty(Promise.prototype, "constructor", constructor);}
  assert.equal(hooks, 0); assert.equal(isOriginalNativePromise(value), true);
});
