import assert from "node:assert/strict";
import test from "node:test";
import {managedPretrainedSystemEnabled} from "../visual-composer/managed-reference-host";
import {readManagedSystemWorkflowCase} from "../visual-composer/managed-headless-system-workflow";

test("ordinary qualification keeps the Form case; real Model execution requires an exact separate case", () => {
  assert.equal(readManagedSystemWorkflowCase(), "form");
  assert.equal(readManagedSystemWorkflowCase("form"), "form");
  assert.equal(readManagedSystemWorkflowCase("pretrained-model"), "pretrained-model");
  let reads = 0;
  const active = new Proxy({}, {get() {reads++; throw Error("PRIVATE");}});
  for (const value of [null, false, true, 1, "model", "Form", {}, [], active])
    assert.throws(() => readManagedSystemWorkflowCase(value));
  assert.equal(reads, 0);
});

test("real pretrained inputs require the original System fixture and exclude Context/provided-data fixtures", () => {
  for (const options of [{}, {headlessPretrainedSystem: false}, {headlessSystemWorkflow: true}])
    assert.equal(managedPretrainedSystemEnabled(options), false);
  assert.equal(managedPretrainedSystemEnabled({headlessPretrainedSystem: true, headlessSystemWorkflow: true}), true);
  for (const options of [{headlessPretrainedSystem: true},
    {headlessPretrainedSystem: true, headlessSystemWorkflow: false},
    {headlessPretrainedSystem: true, headlessSystemWorkflow: true, headlessContext: true},
    {headlessPretrainedSystem: true, headlessSystemWorkflow: true, headlessProvidedDatasets: true},
    {headlessPretrainedSystem: "1" as never, headlessSystemWorkflow: true},
    {headlessPretrainedSystem: 1 as never, headlessSystemWorkflow: true}])
    assert.throws(() => managedPretrainedSystemEnabled(options));
});
