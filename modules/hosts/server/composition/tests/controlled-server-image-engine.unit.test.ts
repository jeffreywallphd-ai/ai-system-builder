import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {captureControlledServerImageEngineInstallation as capture} from "../controlledServerImageEngine";

const root = path.resolve(".local-codex", "controlled-test-engine-value-only");
const selection = (value: unknown = {installRoot: root}) => ({env: {NODE_ENV: "test"}, controlledImageEngineInstallation: value});
function inTest(action: () => void) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {action();} finally {if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous;}
}

test("ordinary unselected configuration stays inert, including production and unrelated getters", () => inTest(() => {
  process.env.NODE_ENV = "production";
  const ordinary = Object.defineProperty({}, "env", {get() {assert.fail("No unrelated configuration read.");}});
  assert.equal(capture(ordinary), undefined);
  assert.equal(capture({controlledImageEngineInstallation: undefined}), undefined);
  assert.equal(capture(Object.create({controlledImageEngineInstallation: {installRoot: root}})), undefined);
}));

test("one test installation is copied and frozen without adopting later configuration changes", () => inTest(() => {
  for (const plain of [{installRoot: root}, Object.assign(Object.create(null), {installRoot: root})]) {
    const selected = capture(selection(plain));
    assert.deepEqual(selected, {installRoot: root}); assert.ok(Object.isFrozen(selected));
    plain.installRoot = path.resolve(".local-codex", "foreign-engine");
    assert.equal(selected?.installRoot, root);
  }
  assert.deepEqual(capture({controlledImageEngineInstallation: {installRoot: root}}), {installRoot: root});
}));

test("both supplied production and process production refuse the selection", () => inTest(() => {
  for (const mode of [undefined, "development", "staging", "production", "TEST"]) {
    assert.throws(() => capture({...selection(), env: {NODE_ENV: mode}}));
  }
  process.env.NODE_ENV = "production";
  assert.throws(() => capture(selection()));
}));

test("malformed or inherited environment data cannot qualify the test boundary", () => inTest(() => {
  for (const env of [null, false, 1, "test", [], {}, Object.create({NODE_ENV: "test"})])
    assert.throws(() => capture({...selection(), env}));
}));

test("selected options cannot inherit an environment or invoke prototype hooks", () => inTest(() => {
  let hooks = 0;
  const active = () => {hooks++; throw Error("Synthetic inherited environment.");};
  const selected = {controlledImageEngineInstallation: {installRoot: root}};
  for (const prototype of [{env: {NODE_ENV: "production"}}, {env: {NODE_ENV: "test"}},
    Object.defineProperty({}, "env", {get: active}), new Proxy({}, {get: active, getOwnPropertyDescriptor: active, getPrototypeOf: active})])
    assert.throws(() => capture(Object.assign(Object.create(prototype), selected)));
  assert.equal(hooks, 0);
}));

test("a global inherited environment is refused without reads and own data still shadows it", () => inTest(() => {
  let hooks = 0;
  const original = Object.getOwnPropertyDescriptor(Object.prototype, "env");
  try {
    Object.defineProperty(Object.prototype, "env", {configurable: true, get() {hooks++; throw Error("Synthetic prototype environment.");}});
    assert.throws(() => capture({controlledImageEngineInstallation: {installRoot: root}}));
    assert.deepEqual(capture({...selection(), env: undefined}), {installRoot: root});
    assert.deepEqual(capture(selection()), {installRoot: root});
    assert.equal(hooks, 0);
  } finally {
    if (original) Object.defineProperty(Object.prototype, "env", original);
    else Reflect.deleteProperty(Object.prototype, "env");
  }
  assert.deepEqual(capture(Object.assign(Object.create(null), selection())), {installRoot: root});
}));

test("malformed selections and extra fields are refused without filesystem or runtime work", () => inTest(() => {
  for (const value of [null, false, 0, "", [], () => {}, new Date(), {}, {installRoot: root, ready: true},
    {...{installRoot: root}, [Symbol("hidden")]: true}, Object.assign(Object.create({inherited: true}), {installRoot: root})])
    assert.throws(() => capture(selection(value)));
  const hidden = Object.defineProperty({}, "installRoot", {value: root});
  assert.throws(() => capture(selection(hidden)));
}));

test("the selected root must be an exact normalized local absolute directory spelling", () => inTest(() => {
  for (const installRoot of ["", "relative/engine", path.parse(root).root, " " + root, root + " ", root + "\n",
    root + "\t", root + "\0", "x".repeat(4097), "\\\\server\\share\\engine", "//server/share/engine",
    path.dirname(root) + path.sep + "x" + path.sep + ".." + path.sep + path.basename(root), 1, false, null, new String(root)])
    assert.throws(() => capture(selection({installRoot})));
}));

test("active option, environment and installation fields cannot run hooks", () => inTest(() => {
  let hooks = 0;
  const active = () => {hooks++; throw Error("Synthetic active data.");};
  const traps = {get: active, ownKeys: active, getPrototypeOf: active, getOwnPropertyDescriptor: active};
  const optionGetter = Object.defineProperty({}, "controlledImageEngineInstallation", {enumerable: true, get: active});
  const environmentGetter = Object.defineProperty(selection(), "env", {enumerable: true, get: active});
  const modeGetter = Object.defineProperty({}, "NODE_ENV", {enumerable: true, get: active});
  const rootGetter = Object.defineProperty({}, "installRoot", {enumerable: true, get: active});
  for (const options of [new Proxy(selection(), traps), optionGetter, environmentGetter,
    {...selection(), env: new Proxy({NODE_ENV: "test"}, traps)}, {...selection(), env: modeGetter},
    selection(new Proxy({installRoot: root}, traps)), selection(rootGetter), selection({installRoot: {toString: active}})])
    assert.throws(() => capture(options));
  assert.equal(hooks, 0);
}));
