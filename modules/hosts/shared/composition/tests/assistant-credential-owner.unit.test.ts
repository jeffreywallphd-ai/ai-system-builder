import assert from "node:assert/strict";
import {test} from "node:test";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {ASSISTANT_PROVIDER_KEY_SETTINGS as keys, type AssistantProvider} from "../../../../contracts/settings";
import type {ApplicationSecretsPort} from "../../../../application/ports/settings";
import type {HeadlessToolCallContext} from "../../../../application/ports/headless-tools";

const control = (): HeadlessToolCallContext => ({signal: new AbortController().signal, isCurrent: () => true});
function deferred<T>() {let resolve!: (v: T) => void; const promise = new Promise<T>(r => {resolve = r;}); return {promise, resolve};}
function fixture() {
  const state = {scope: "org-a" as string | undefined, reads: 0, writes: 0, clears: 0,
    onRead: async () => {}, onWrite: async () => {}, onClear: async () => {}};
  const values = new Map<string, string>();
  for (const scope of ["org-a", "org-b"]) for (const provider of ["openai", "anthropic", "gemini"] as const)
    values.set(`${scope}:${keys[provider]}`, `synthetic-${scope}-${provider}`);
  const original: ApplicationSecretsPort = {
    async getSecret(key) {state.reads++; const value = values.get(`${state.scope}:${key}`); await state.onRead(); return value;},
    async setSecret(key, value) {state.writes++; await state.onWrite(); values.set(`${state.scope}:${key}`, value);},
    async clearSecret(key) {state.clears++; await state.onClear(); values.delete(`${state.scope}:${key}`);},
    async hasSecret(key) {return values.has(`${state.scope}:${key}`);},
  };
  const options = {currentScope: () => state.scope}, port = composeAssistantCredentialOwner(original, options);
  return {state, values, original, options, port, capture: (provider: AssistantProvider = "openai", ctl = control()) => port.captureAssistantCredential(provider, ctl)};
}

test("construction is inert; every selected provider receives only a private exact-key resolver and opaque revision", async () => {
  const f = fixture(); assert.equal(f.state.reads, 0);
  for (const provider of ["openai", "anthropic", "gemini"] as const) {
    const capture = await f.capture(provider); assert.ok(capture); assert.ok(Object.isFrozen(capture));
    const secret = `synthetic-org-a-${provider}`; assert.equal(await capture.resolveCredentialForUse(), secret);
    assert.equal(capture.provider, provider); assert.match(capture.credentialRevision, /^[a-f0-9-]{36}$/);
    assert.ok(!JSON.stringify(capture).includes(secret)); assert.equal(capture.containsProtectedContent(`text ${secret}`), true);
    assert.equal(capture.containsProtectedContent("Authorized private workspace data"), false); capture.close();
    assert.equal(capture.isCurrent(), false); assert.equal(capture.containsProtectedContent("anything"), true);
    assert.equal(await capture.resolveCredentialForUse(), undefined);
  }
});

test("matching key replacement and removal retire original captures before the mutation wait", async () => {
  const f = fixture(), first = await f.capture(); assert.ok(first);
  const entered = deferred<void>(), held = deferred<void>(); f.state.onWrite = async () => {entered.resolve(); await held.promise;};
  const write = f.port.setSecret(keys.openai, "synthetic-replacement"); await entered.promise;
  assert.equal(first.isCurrent(), false); assert.equal(await first.resolveCredentialForUse(), undefined);
  held.resolve(); await write;
  const second = await f.capture(); assert.ok(second); assert.notEqual(second.credentialRevision, first.credentialRevision);
  assert.equal(await second.resolveCredentialForUse(), "synthetic-replacement"); await f.port.clearSecret(keys.openai);
  assert.equal(second.isCurrent(), false); assert.equal(await f.capture(), undefined);
});

for (const kind of ["replace", "clear", "failure"] as const)
test(`a pending ${kind} cannot admit a new matching capture while unrelated credentials remain usable`, async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<void>(), first = await f.capture(); assert.ok(first);
  const wait = async () => {entered.resolve(); await held.promise; if (kind === "failure") throw new Error("synthetic write denied");};
  if (kind === "clear") f.state.onClear = wait; else f.state.onWrite = wait;
  const mutation = (kind === "clear" ? f.port.clearSecret(keys.openai) : f.port.setSecret(keys.openai, "synthetic-new-key")).then(() => "saved", () => "denied");
  try {
    await entered.promise; assert.equal(first.isCurrent(), false);
    assert.equal(await f.capture(), undefined); assert.equal(await first.resolveCredentialForUse(), undefined);
    const otherProvider = await f.capture("anthropic"); assert.ok(otherProvider); otherProvider.close();
    f.state.scope = "org-b"; const otherOrganization = await f.capture(); assert.ok(otherOrganization); otherOrganization.close(); f.state.scope = "org-a";
  } finally {f.state.scope = "org-a"; held.resolve(); await mutation;}
  const next = await f.capture();
  if (kind === "clear") assert.equal(next, undefined); else {assert.ok(next); assert.equal(await next.resolveCredentialForUse(), kind === "failure" ? "synthetic-org-a-openai" : "synthetic-new-key"); next.close();}
});

test("a rejected native scope promise is observed and cannot become a scope or raw read", async () => {
  const f = fixture(), rejected = Promise.reject(new Error("synthetic asynchronous scope")); void rejected.catch(() => {});
  const originalThen = Promise.prototype.then; let observations = 0;
  Promise.prototype.then = function(this: Promise<unknown>, ...args: Parameters<typeof originalThen>) {if (this === rejected && typeof args[1] === "function") observations++; return originalThen.apply(this, args);} as typeof originalThen;
  try {
    const port = composeAssistantCredentialOwner(f.original, {currentScope: (() => rejected) as any});
    assert.equal(await port.captureAssistantCredential("openai", control()), undefined); assert.equal(f.state.reads, 0); assert.ok(observations > 0);
  } finally {Promise.prototype.then = originalThen;}
});

test("overlapping matching writes keep the fence until the last original mutation settles", async () => {
  const f = fixture(), one = deferred<void>(), two = deferred<void>(); let calls = 0;
  f.state.onWrite = async () => {await (++calls === 1 ? one.promise : two.promise);};
  const first = f.port.setSecret(keys.openai, "synthetic-first"), second = f.port.setSecret(keys.openai, "synthetic-second");
  try {
    assert.equal(await f.capture(), undefined); one.resolve(); await first; assert.equal(await f.capture(), undefined);
    two.resolve(); await second; const capture = await f.capture(); assert.ok(capture); assert.equal(await capture.resolveCredentialForUse(), "synthetic-second"); capture.close();
  } finally {one.resolve(); two.resolve(); await Promise.allSettled([first, second]);}
});

test("mutation tracking overflow bounds new captures without dropping Settings or unrelated original owners", async () => {
  const f = fixture(), normal = deferred<void>(), overflow = deferred<void>(), other = await f.capture("anthropic"); assert.ok(other);
  let writes = 0; f.state.onWrite = async () => {await (++writes <= 32 ? normal.promise : overflow.promise);};
  const pending = Array.from({length: 32}, (_, i) => f.port.setSecret(keys.openai, `synthetic-${i}`));
  const extra = f.port.setSecret(keys.gemini, "synthetic-overflow");
  try {
    assert.equal(f.state.writes, 33); assert.equal(other.isCurrent(), true); assert.equal(await f.capture("anthropic"), undefined);
    overflow.resolve(); await extra; const next = await f.capture("anthropic"); assert.ok(next); next.close();
    assert.equal(await f.capture(), undefined); normal.resolve(); await Promise.all(pending);
    const fresh = await f.capture(); assert.ok(fresh); fresh.close(); other.close();
  } finally {normal.resolve(); overflow.resolve(); await Promise.allSettled([...pending, extra]);}
});

test("another provider, organization or unrelated legacy setting cannot retire a matching original capture", async () => {
  const f = fixture(), a = await f.capture(); assert.ok(a);
  await f.port.setSecret(keys.gemini, "synthetic-other-provider"); await f.port.setSecret("huggingface.token", "synthetic-hf"); assert.equal(a.isCurrent(), true);
  f.state.scope = "org-b"; const b = await f.capture(); assert.ok(b); await f.port.setSecret(keys.openai, "synthetic-org-b-new");
  assert.equal(b.isCurrent(), false); f.state.scope = "org-a"; assert.equal(a.isCurrent(), true);
  assert.equal(await a.resolveCredentialForUse(), "synthetic-org-a-openai"); a.close();
});

test("an unobserved original-store change never substitutes a replacement key into an existing grant", async () => {
  for (const value of ["synthetic-changed-outside-wrapper", undefined]) {
    const f = fixture(), capture = await f.capture(); assert.ok(capture);
    if (value === undefined) f.values.delete(`org-a:${keys.openai}`); else f.values.set(`org-a:${keys.openai}`, value);
    assert.equal(await capture.resolveCredentialForUse(), undefined); assert.equal(capture.isCurrent(), false);
  }
});

test("failed original writes retire only their matching capture without exposing the private exception", async () => {
  const f = fixture(), capture = await f.capture(), other = await f.capture("anthropic"); assert.ok(capture && other);
  f.state.onWrite = async () => {throw new Error("synthetic original failure");};
  await assert.rejects(f.port.setSecret(keys.openai, "synthetic-value"), /synthetic original failure/);
  assert.equal(capture.isCurrent(), false); assert.equal(other.isCurrent(), true); other.close();
});

test("capture and revalidation repeat original scope/method/currentness after awaited reads", async () => {
  for (const change of ["scope", "method", "caller", "abort"] as const) {
    const f = fixture(), signal = new AbortController(); let current = true;
    f.state.onRead = async () => {
      if (change === "scope") f.state.scope = "org-b";
      if (change === "method") f.original.getSecret = async () => "synthetic-substitution";
      if (change === "caller") current = false;
      if (change === "abort") signal.abort();
    };
    assert.equal(await f.capture("openai", {signal: signal.signal, isCurrent: () => current}), undefined);
  }
  const f = fixture(), capture = await f.capture(); assert.ok(capture);
  f.state.onRead = async () => {f.state.scope = "org-b";}; assert.equal(await capture.resolveCredentialForUse(), undefined); assert.equal(capture.isCurrent(), false);
});

test("native aborted state is sampled after active callbacks and malformed input starts no read", async () => {
  const f = fixture(), abort = new AbortController();
  assert.equal(await f.capture("openai", {signal: abort.signal, isCurrent() {abort.abort(); return true;}}), undefined);
  assert.equal(f.state.reads, 0);
  assert.equal(await f.capture("openai", {signal: {aborted: false}, isCurrent: () => true} as any), undefined);
  let hooks = 0; assert.equal(await f.capture("openai", {get signal() {hooks++; return new AbortController().signal;}, isCurrent: () => true}), undefined);
  assert.equal(hooks, 0); assert.equal(f.state.reads, 0);
});

test("pending capture cannot be borrowed, reentered or silently revived after key mutation", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<void>(); let nested: unknown;
  f.state.onRead = async () => {nested = await f.capture(); entered.resolve(); await held.promise;};
  const pending = f.capture(); await entered.promise; assert.equal(nested, undefined); assert.equal(await f.capture("gemini"), undefined);
  await f.port.setSecret(keys.openai, "synthetic-new-key"); held.resolve(); assert.equal(await pending, undefined); assert.equal(f.state.reads, 1);
});

test("live captures are bounded; explicit close frees only key capability capacity", async () => {
  const f = fixture(), captures = [];
  for (let i = 0; i < 32; i++) {const capture = await f.capture(); assert.ok(capture); captures.push(capture);}
  assert.equal(await f.capture(), undefined); assert.equal(f.state.reads, 32);
  captures[0].close(); const next = await f.capture(); assert.ok(next); next.close();
  for (const capture of captures) capture.close();
  assert.equal(await f.port.hasSecret(keys.openai), true); assert.equal(f.state.clears, 0);
});

test("retirement does not erase pending original reads or create unbounded replacement capacity", async () => {
  const f = fixture(), captures = [];
  for (let i = 0; i < 32; i++) {const capture = await f.capture(); assert.ok(capture); captures.push(capture);}
  const held = deferred<void>(); f.state.onRead = async () => {await held.promise;};
  const pending = captures.map(capture => capture.resolveCredentialForUse()); assert.equal(f.state.reads, 64);
  await f.port.setSecret(keys.openai, "synthetic-replacement"); assert.ok(captures.every(capture => !capture.isCurrent()));
  assert.equal(await f.capture(), undefined); assert.equal(f.state.reads, 64);
  held.resolve(); assert.ok((await Promise.all(pending)).every(value => value === undefined));
  const next = await f.capture(); assert.ok(next); assert.equal(await next.resolveCredentialForUse(), "synthetic-replacement"); next.close();
});

test("original read errors, missing scope and invalid keys deny without fallback or raw result", async () => {
  const f = fixture(); f.state.onRead = async () => {throw new Error("synthetic private read error");};
  assert.equal(await f.capture(), undefined); f.state.scope = undefined; assert.equal(await f.capture(), undefined);
  for (const value of ["", "has a space", "x".repeat(8193)]) {
    const g = fixture(); g.values.set(`org-a:${keys.openai}`, value); assert.equal(await g.capture(), undefined);
  }
});

test("a closed or changed capture observes late original reads without returning a key", async () => {
  const f = fixture(), capture = await f.capture(); assert.ok(capture);
  const entered = deferred<void>(), held = deferred<void>(); f.state.onRead = async () => {entered.resolve(); await held.promise;};
  const resolving = capture.resolveCredentialForUse(); await entered.promise; assert.equal(await capture.resolveCredentialForUse(), undefined);
  capture.close(); held.resolve(); assert.equal(await resolving, undefined); assert.equal(capture.isCurrent(), false);
});
