import assert from "node:assert/strict";
import test from "node:test";
import type {ImageGenerationReviewOptions} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {captureHeadlessImagePlanReviewSource} from "../headlessImagePlanReviews";
import {imageHostApprovalFixture} from "./headless-image-host-approval.fixture";

type Validator = NonNullable<ImageGenerationReviewOptions["validate"]>;
const argumentsForSource = [{organizationId: "synthetic.organization"}, {scope: "synthetic.scope"}, [], {transaction: true}] as unknown as Parameters<Validator>;

for (const family of ["generation", "import"] as const)
test(`Managed ${family} final publication refuses withdrawal by its last original clock`, async t => {
  const f = await imageHostApprovalFixture(t, "Managed", "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  const first = await f.open(plan, "app-popup"); assert.ok(first.ok);
  let calls = 0; f.state.onNow = () => {calls++;};
  assert.deepEqual(await f.publish(first.raw), {accepted: true, sends: 1});
  const total = calls; assert.ok(total > 0); f.state.onNow = undefined;
  const second = await f.open(plan, "app-popup"); assert.ok(second.ok);
  calls = 0; f.state.onNow = () => {if (++calls === total) f.state.current = false;};
  assert.deepEqual(await f.publish(second.raw), {accepted: false, sends: 0});
  assert.equal(calls, total); assert.equal(f.state.nativeCalls, 0);
});

for (const family of ["generation", "import"] as const)
test(`Desktop ${family} final open refuses withdrawal by its last original clock`, async t => {
  const f = await imageHostApprovalFixture(t, "Desktop", "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  let calls = 0; f.state.onNow = () => {calls++;};
  assert.ok((await f.open(plan, "app-popup")).ok); const total = calls; assert.ok(total > 0);
  calls = 0; f.state.onNow = () => {if (++calls === total) f.state.current = false;};
  assert.equal((await f.open(plan, "app-popup")).ok, false);
  assert.equal(calls, total); assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} ${family} final proposal callback cannot replace its captured source`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite");
  let calls = 0; f.state.onCurrent = () => {calls++;};
  assert.equal((await f.execute(f.build(family))).ok, true); const total = calls; assert.ok(total > 0);
  calls = 0; f.state.onCurrent = () => {if (++calls === total)
    ((family === "generation" ? f.generation : f.imports) as {validate: Validator}).validate = async () => true;};
  const result = await f.execute(f.build(family)); assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(calls, total); assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} ${family} final approval callback cannot replace its captured source`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  let calls = 0;
  const count = () => {calls++;};
  if (host === "Managed") f.state.onDocument = count; else f.state.onCurrent = count;
  const first = await f.open(plan, "app-popup"); assert.ok(first.ok);
  if (host === "Managed") {calls = 0; assert.deepEqual(await f.publish(first.raw), {accepted: true, sends: 1});}
  const total = calls; assert.ok(total > 0); f.state.onDocument = f.state.onCurrent = undefined;
  const second = host === "Managed" ? await f.open(plan, "app-popup") : undefined;
  if (second) assert.ok(second.ok);
  calls = 0; const replace = () => {if (++calls === total)
    ((family === "generation" ? f.generation : f.imports) as {validate: Validator}).validate = async () => true;};
  if (host === "Managed") {f.state.onDocument = replace; assert.deepEqual(await f.publish(second!.raw), {accepted: false, sends: 0});}
  else {f.state.onCurrent = replace; assert.equal((await f.open(plan, "app-popup")).ok, false);}
  assert.equal(calls, total); assert.equal(f.state.nativeCalls, 0);
});

test("image source configuration captures only its own complete passive family without invoking callbacks", () => {
  let calls = 0, hooks = 0;
  const source = {allowNew: true, allowStored: true, async validate() {calls++; return true;}}, options = {imageGenerationReview: source};
  const captured = captureHeadlessImagePlanReviewSource(options, "imageGenerationReview"); assert.ok(captured);
  assert.ok(Object.isFrozen(captured)); assert.ok(Object.isFrozen(captured.source)); assert.equal(captured.isCurrent(), true);
  assert.equal(calls, 0); assert.equal(captureHeadlessImagePlanReviewSource(options, "imageImportReview"), undefined);
  Object.defineProperty(options, "imageImportReview", {enumerable: true, get() {hooks++; throw Error("PRIVATE");}});
  assert.ok(captureHeadlessImagePlanReviewSource(options, "imageGenerationReview")); assert.equal(hooks, 0);
  const callback = new Proxy(source.validate, {apply() {hooks++; throw Error("PRIVATE");}});
  const active = Object.defineProperty({allowNew: true}, "validate", {enumerable: true, get() {hooks++; throw Error("PRIVATE");}});
  for (const value of [undefined, {}, {allowNew: true}, {validate: source.validate}, {allowNew: false, allowStored: false, validate: source.validate},
    {allowStored: "yes", validate: source.validate}, Object.create(source), active, {allowNew: true, validate: callback},
    new Proxy({}, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}})])
    assert.equal(captureHeadlessImagePlanReviewSource({imageGenerationReview: value}, "imageGenerationReview"), undefined);
  assert.equal(captureHeadlessImagePlanReviewSource(Object.create(options), "imageGenerationReview"), undefined);
  assert.equal(captureHeadlessImagePlanReviewSource(new Proxy({}, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}}), "imageGenerationReview"), undefined);
  assert.equal(hooks, 0); assert.equal(calls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
  for (const family of ["generation", "import"] as const)
test(`${host}/${storage} ${family} defaults and wrong-family configuration cannot open image approval`, async t => {
  const f = await imageHostApprovalFixture(t, host, storage), plan = f.build(family);
  for (const config of ["none", family === "generation" ? "import" : "generation"] as const) {
    assert.equal((await f.execute(plan, "submit", f.compose(config))).ok, false);
  }
  assert.equal(f.state.sourceCalls, 0);
  await f.seed(plan);
  assert.equal((await f.open(plan, "app-popup", f.approvals("none"))).ok, false);
  assert.equal((await f.open(plan, "app-popup", f.approvals(family === "generation" ? "import" : "generation"))).ok, false);
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${host}/${storage} private image configuration preserves ordinary System approvals`, async t => {
  const f = await imageHostApprovalFixture(t, host, storage), plan = f.build("generation", true);
  assert.equal((await f.execute(plan)).ok, true);
  const opened = await f.open(plan, "authenticated-chat"); assert.ok(opened.ok);
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "authenticated-chat", opened)).ok, true);
  const status = await f.execute(plan, "status"); assert.ok(status.ok); assert.equal(status.value.status, "approved");
  assert.equal(f.state.sourceCalls, 0); assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
  for (const scope of ["model:read", "artifact:read", "artifact:write"])
test(`${host} ${family} requires its own ${scope} policy without borrowing another family`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  f.state.deniedScopes.add(scope);
  const required = family === "generation" ? scope === "model:read" : scope !== "model:read";
  const submitted = await f.execute(plan); assert.equal(submitted.ok, !required, JSON.stringify(submitted));
  if (!required) {
    const opened = await f.open(plan, "app-popup"); assert.ok(opened.ok, JSON.stringify(opened.raw));
    const decision = await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup", opened);
    assert.ok(decision.ok, JSON.stringify(decision));
    assert.equal(f.policyCalls.some(row => row.scopes.includes(scope)), false);
  } else assert.equal(f.policyCalls.some(row => row.scopes.includes(scope)), true);
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
  for (const refusal of [false, "stale"] as const) for (const kind of ["deny", "cancel"] as const)
test(`${host} ${family} ${refusal} source refuses advancing grants and retains authorized ${kind}`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  f.state.source = refusal; assert.equal((await f.execute(plan)).ok, false);
  f.state.source = true; assert.equal((await f.execute(plan)).ok, true);
  const opened = await f.open(plan, "app-popup"); assert.ok(opened.ok);
  f.state.source = refusal;
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup", opened)).ok, false);
  const negative = await f.decide(plan, {kind}, "app-popup"); assert.ok(negative.ok, JSON.stringify(negative));
  const status = await f.execute(plan, "status"); assert.ok(status.ok, JSON.stringify(status));
  assert.equal(status.value.status, kind === "deny" ? "denied" : "cancelled"); assert.equal(status.value.approvedSteps, 0);
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} ${family} can revoke an approved plan after source eligibility is withdrawn`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup")).ok, true);
  f.state.source = false;
  const revoked = await f.decide(plan, {kind: "revoke"}, "app-popup"); assert.ok(revoked.ok, JSON.stringify(revoked));
  const status = await f.execute(plan, "status"); assert.ok(status.ok); assert.equal(status.value.status, "revoked");
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
  for (const withdrawn of ["client", "host", "membership", "workspace", "callback"] as const)
test(`${host} ${family} refuses approval after ${withdrawn} withdrawal during source validation`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  const opened = await f.open(plan, "app-popup"); assert.ok(opened.ok);
  f.state.onValidate = async () => {
    f.state.onValidate = undefined;
    if (withdrawn === "client") f.state.current = false;
    if (withdrawn === "host") f.state.host = false;
    if (withdrawn === "membership") await f.suspendMembership();
    if (withdrawn === "workspace") await f.archiveWorkspace();
    if (withdrawn === "callback") ((family === "generation" ? f.generation : f.imports) as {validate: Validator}).validate = async () => true;
  };
  const result = await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup", opened);
  assert.equal(result.ok, false, JSON.stringify(result)); assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} ${family} rejects stale revisions and an expired original approval`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  const submitted = await f.execute(plan); assert.ok(submitted.ok);
  const opened = await f.open(plan, "authenticated-chat"); assert.ok(opened.ok);
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "authenticated-chat", opened, undefined, opened.revision + 1)).ok, false);
  f.state.now = submitted.value.expiresAt + 1;
  assert.equal((await f.open(plan, "app-popup")).ok, false);
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "authenticated-chat", opened)).ok, false);
  assert.equal(f.state.nativeCalls, 0);
});

for (const family of ["generation", "import"] as const) for (const withdrawn of ["client", "host", "document", "membership", "workspace", "scope", "callback"] as const)
test(`Managed ${family} publication rechecks ${withdrawn} after the original approval read`, async t => {
  const f = await imageHostApprovalFixture(t, "Managed", "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  const opened = await f.open(plan, "app-popup"); assert.ok(opened.ok);
  if (withdrawn === "client") f.state.current = false;
  if (withdrawn === "host") f.state.host = false;
  if (withdrawn === "document") f.state.document = false;
  if (withdrawn === "membership") await f.suspendMembership();
  if (withdrawn === "workspace") await f.archiveWorkspace();
  if (withdrawn === "scope") f.state.deniedScopes.add(family === "generation" ? "model:read" : "artifact:write");
  if (withdrawn === "callback") ((family === "generation" ? f.generation : f.imports) as {validate: Validator}).validate = async () => true;
  assert.deepEqual(await f.publish(opened.raw), {accepted: false, sends: 0}); assert.equal(f.state.nativeCalls, 0);
});

for (const family of ["generation", "import"] as const)
test(`Managed ${family} proposal needs the original host-current proof`, async t => {
  const f = await imageHostApprovalFixture(t, "Managed", "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan, "submit", f.compose("both", false))).ok, false);
  assert.equal(f.state.sourceCalls, 0); assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} mixed Context/${family} approval retains Context artifact and model permissions`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family, false, true);
  await f.seed(plan);
  const opened = await f.open(plan, "app-popup"); assert.ok(opened.ok, JSON.stringify(opened.raw));
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup", opened)).ok, true);
  assert.ok(f.policyCalls.some(row => row.scopes.includes("artifact:read")));
  assert.ok(f.policyCalls.some(row => row.scopes.includes("model:read")));
  for (const scope of ["model:read", "artifact:read"]) {
    f.state.deniedScopes.add(scope);
    assert.equal((await f.open(plan, "app-popup")).ok, false, scope);
    f.state.deniedScopes.delete(scope);
  }
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
test(`${host} approved ${family} metadata cannot dispatch through the generic System step owner`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  assert.equal((await f.execute(plan)).ok, true);
  assert.equal((await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup")).ok, true);
  const status = await f.execute(plan, "status"); assert.ok(status.ok);
  const result = await f.runStep(plan, status.value.revision); assert.equal(result.result.ok, false);
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
  for (const mode of ["stored-only", "new-only"] as const)
test(`${host} ${family} ${mode} capabilities stay separate in original composition`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family), source = family === "generation" ? f.generation : f.imports;
  if (mode === "stored-only") await f.seed(plan);
  Object.defineProperty(source, mode === "stored-only" ? "allowNew" : "allowStored", {value: false});
  const owner = f.compose(), approvals = f.approvals();
  assert.equal((await f.execute(plan, "submit", owner)).ok, mode === "new-only");
  const opened = await f.open(plan, "app-popup", approvals); assert.equal(opened.ok, mode === "stored-only");
  if (mode === "stored-only") {
    assert.ok(opened.ok); const result = await f.decide(plan, {kind: "approve", mode: "whole-plan"}, "app-popup", opened, approvals);
    assert.ok(result.ok, JSON.stringify(result));
  }
  assert.equal(f.state.nativeCalls, 0);
});

for (const host of ["Desktop", "Managed"] as const) for (const family of ["generation", "import"] as const)
  for (const withdrawn of ["client", "host", "read", "callback"] as const)
test(`${host} ${family} proposal rechecks ${withdrawn} after waiting for original metadata`, async t => {
  const f = await imageHostApprovalFixture(t, host, "SQLite"), plan = f.build(family);
  f.state.onValidate = async () => {
    if (withdrawn === "client") f.state.current = false;
    if (withdrawn === "host") f.state.host = false;
    if (withdrawn === "read") f.state.read = false;
    if (withdrawn === "callback") ((family === "generation" ? f.generation : f.imports) as {validate: Validator}).validate = async () => true;
  };
  // Managed registration has its own single request/current lifetime. Desktop
  // additionally proves the original read grant; neither is a browser test.
  if (host === "Managed" && withdrawn === "read") f.state.onValidate = () => {f.state.current = false;};
  assert.equal((await f.execute(plan)).ok, false); assert.equal(f.state.nativeCalls, 0);
});

test("new and stored source flags remain independent and retain the original receiver and owning arguments", async () => {
  for (const field of ["imageGenerationReview", "imageImportReview"] as const) for (const allowNew of [false, true]) for (const allowStored of [false, true]) {
    if (!allowNew && !allowStored) continue;
    let called = false;
    const original: ImageGenerationReviewOptions = {allowNew, allowStored, async validate(...args) {
      assert.equal(this, original); assert.deepEqual(args, argumentsForSource); called = true; return true;
    }};
    const selected = captureHeadlessImagePlanReviewSource({[field]: original}, field); assert.ok(selected);
    assert.equal(selected.allowNew, allowNew); assert.equal(selected.allowStored, allowStored);
    assert.equal(await selected.source.validate!(...argumentsForSource), true); assert.equal(called, true);
  }
});

test("image source metadata accepts only original supported Promise replies and preserves stale refusal", async () => {
  let hooks = 0;
  for (const value of [true, false, "stale", "PRIVATE", 1, {}, new Proxy({}, {getPrototypeOf() {hooks++; throw Error("PRIVATE");}})]) {
    const selected = captureHeadlessImagePlanReviewSource({imageImportReview: {allowStored: true, async validate() {return value;}}}, "imageImportReview");
    assert.ok(selected); assert.equal(await selected.source.validate!(...argumentsForSource), value === true ? true : value === "stale" ? "stale" : false);
  }
  const thenable = {get then() {hooks++; throw Error("PRIVATE");}};
  for (const validate of [() => thenable, () => {throw Error("PRIVATE");}, async () => {throw Error("PRIVATE");},
    () => Object.defineProperty(Promise.resolve(true), "then", {get() {hooks++; throw Error("PRIVATE");}})]) {
    const selected = captureHeadlessImagePlanReviewSource({imageImportReview: {allowStored: true, validate}}, "imageImportReview"); assert.ok(selected);
    assert.equal(await selected.source.validate!(...argumentsForSource), false);
  }
  assert.equal(hooks, 0);
});

test("changed source callbacks and parent selection cannot supply an advancing grant", async () => {
  let release!: (value: boolean) => void;
  const original: ImageGenerationReviewOptions = {allowStored: true, validate() {return new Promise<boolean>(resolve => {release = resolve;});}};
  const options = {imageGenerationReview: original}, selected = captureHeadlessImagePlanReviewSource(options, "imageGenerationReview"); assert.ok(selected);
  const pending = selected.source.validate!(...argumentsForSource);
  (original as {validate: Validator}).validate = async () => true; release(true);
  assert.equal(await pending, false); assert.equal(selected.isCurrent(), false);
  const next = captureHeadlessImagePlanReviewSource(options, "imageGenerationReview"); assert.ok(next);
  options.imageGenerationReview = {...original};
  assert.equal(next.isCurrent(), false); assert.equal(await next.source.validate!(...argumentsForSource), false);
});

for (const host of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
  for (const family of ["generation", "import"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
    for (const mode of ["whole-plan", "each-change"] as const)
test(`${host}/${storage} original ${family} approval through ${channel} with ${mode}`, async t => {
  const fixture = await imageHostApprovalFixture(t, host, storage), plan = fixture.build(family);
  const submitted = await fixture.execute(plan); assert.ok(submitted.ok, JSON.stringify(submitted));
  assert.equal(submitted.value.status, "pending"); assert.equal(submitted.value.approvedSteps, 0);
  const opened = await fixture.open(plan, channel); assert.ok(opened.ok, JSON.stringify(opened.raw));
  if (host === "Managed") assert.deepEqual(await fixture.publish(opened.raw), {accepted: true, sends: 1});
  const first = await fixture.decide(plan, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel, opened);
  assert.ok(first.ok, JSON.stringify(first));
  if (host === "Managed") assert.deepEqual(await fixture.publish(first), {accepted: true, sends: 1});
  if (mode === "each-change") {
    const second = await fixture.decide(plan, {kind: "approve", mode, step: 2}, channel); assert.ok(second.ok, JSON.stringify(second));
    if (host === "Managed") assert.deepEqual(await fixture.publish(second), {accepted: true, sends: 1});
  }
  const status = await fixture.execute(plan, "status"); assert.ok(status.ok, JSON.stringify(status));
  assert.equal(status.value.status, "approved"); assert.equal(status.value.approvedSteps, 2); assert.equal(status.value.mode, mode);
  assert.equal(fixture.state.nativeCalls, 0); assert.ok(fixture.state.sourceCalls > 0);
  assert.doesNotMatch(JSON.stringify([submitted, opened.raw, first, status]), /PRIVATE|synthetic-image-approval-root|negativePrompt|"prompt":/);
});
