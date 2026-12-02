/** Complete saved-design software scenarios. Synthetic trained-model registry
 * metadata does not represent actual training, loaded weights or model quality.
 * Existing separate RAG creation/query is exercised by its original feature test. */
import assert from "node:assert/strict";
import test from "node:test";
import type {AssetConfigurationValues} from "../../../../contracts/asset";
import type {HeadlessSemanticEdit} from "../../../../contracts/headless";
import {readSystemBuilderModelBinding, readSystemBuilderConversationInteraction} from "../../../../contracts/system-builder";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {conversationDesignEdits} from "./headless-conversation-design.fixture";
import {compileSystemForm, evaluateSystemForm} from "../../../../application/services/system-builder/system-form-rules.service";
import {writeDocumentRecord} from "../../../../adapters/persistence/shared";

async function formEdits(f: Awaited<ReturnType<typeof publicSystemDesignFixture>>) {
  const record=await f.repository.readRecord(f.scope.workspaceId,f.record.systemId);assert.ok(record?.currentRevisionId);
  const revision=await f.repository.readRevision(f.scope.workspaceId,record.systemId,record.currentRevisionId);assert.ok(revision);
  const page=revision.instances.find(x=>x.definitionRef.id==="builtin.layout.page.single");assert.ok(page);
  const add=(instanceId:string,definitionId:string,parentInstanceId:string,slotId:string,order:number,configuration:AssetConfigurationValues={}):HeadlessSemanticEdit=>({kind:"add",instanceId,definitionId,version:"3.0.0",parentInstanceId,slotId,order,configuration});
  return [add("request.form","builtin.form.form",String(page.instanceId),"content",0,{title:"Equipment request"}),
    add("request.intro","builtin.form.field-group","request.form","fields",0,{title:"Your request"}),
    add("request.details","builtin.form.field-group","request.form","fields",1,{title:"Details"}),
    add("request.reason","builtin.form.text-field","request.intro","fields",0,{label:"Reason",required:true,minLength:5,maxLength:120}),
    add("request.category","builtin.form.select-field","request.intro","fields",1,{label:"Category",required:true,optionsSource:"static",staticOptions:[{optionId:"hardware",label:"Hardware",value:"hardware"},{optionId:"software",label:"Software",value:"software"}]}),
    add("request.count","builtin.form.number-field","request.details","fields",0,{label:"Quantity",required:true,minimum:1,maximum:10}),
    add("request.date","builtin.form.date-time-field","request.details","fields",1,{label:"Needed by",required:true,dateTimeKind:"date",minimum:"2026-01-01",maximum:"2026-12-31"}),
    add("request.confirm","builtin.form.checkbox-field","request.details","fields",2,{label:"I confirm this request",required:true})];
}

for(const kind of ["Desktop","Managed"] as const) for(const storage of ["Core","SQLite"] as const)
test(`${kind}/${storage} saves a validated form and recovers a competing approved edit without replacing its draft`,async t=>{
  const f=await publicSystemDesignFixture(t,kind,storage), initial=await f.propose(await formEdits(f));
  assert.ok(initial.submitted.ok);assert.ok((await initial.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
  assert.ok((await initial.run())?.result.ok);
  const current=await f.repository.readRecord(f.scope.workspaceId,f.record.systemId);assert.ok(current?.currentRevisionId);
  const saved=await f.repository.readRevision(f.scope.workspaceId,current.systemId,current.currentRevisionId);assert.ok(saved);
  const form=compileSystemForm(saved,"request.form");assert.ok(form.ok,JSON.stringify(form));
  const answers=new Map<string,string|number|boolean>([["request.reason","Need laptop"],["request.category","hardware"],["request.count",2],["request.date","2026-06-01"],["request.confirm",true]]);
  const good=evaluateSystemForm(form.value,answers);assert.ok(good.ok);assert.deepEqual(good.path,["request.intro","request.details"]);
  for(const [id,value]of [["request.reason","x"],["request.category","invalid"],["request.count",12],["request.date","2026-02-30"],["request.confirm",false]]as const){
    const changed=new Map(answers);changed.set(id,value);const denied=evaluateSystemForm(form.value,changed);assert.ok(!denied.ok);assert.equal(denied.fieldId,id);
  }
  const edits:readonly HeadlessSemanticEdit[]=[{kind:"configure",instanceId:"request.reason",values:{label:"Describe your request"}}];
  const draft=structuredClone(edits), losing=await f.propose(edits), winning=await f.propose([{kind:"configure",instanceId:"request.form",values:{title:"Reviewed equipment request"}}]);
  assert.ok(losing.submitted.ok&&winning.submitted.ok);
  assert.ok((await losing.decide({kind:"approve",mode:"whole-plan"},"authenticated-chat")).ok);
  const status=await losing.status();assert.ok(status.ok);
  assert.ok((await winning.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);
  assert.ok((await winning.run())?.result.ok);
  assert.equal((await losing.runAt(status.value.revision))?.result.ok,false);
  assert.deepEqual(edits,draft);
  const retry=await f.propose(edits);assert.ok(retry.submitted.ok);
  assert.ok((await retry.decide({kind:"approve",mode:"each-change",step:1},"authenticated-chat")).ok);
  assert.ok((await retry.run())?.result.ok);
  const record=await f.repository.readRecord(f.scope.workspaceId,f.record.systemId);assert.ok(record?.currentRevisionId);assert.equal(record.revision,4);
  const revision=await f.repository.readRevision(f.scope.workspaceId,record.systemId,record.currentRevisionId);assert.ok(revision);
  assert.equal(revision.instances.find(x=>x.instanceId==="request.form")?.selectedConfiguration?.title,"Reviewed equipment request");
  assert.equal(revision.instances.find(x=>x.instanceId==="request.reason")?.selectedConfiguration?.label,"Describe your request");
  assert.equal(saved.instances.find(x=>x.instanceId==="request.reason")?.selectedConfiguration?.label,"Reason");
  const historical=await f.repository.readRevision(f.scope.workspaceId,current.systemId,saved.revisionId);
  assert.deepEqual(historical,saved,"Later saves must preserve the stored old revision, not only its held snapshot.");
});

for(const kind of ["Desktop","Managed"] as const) for(const storage of ["Core","SQLite"] as const)
test(`${kind}/${storage} uses exact trained-model registry metadata for design without loading a model`,async t=>{
  const f=await publicSystemDesignFixture(t,kind,storage),edits=await conversationDesignEdits(f);
  await writeDocumentRecord({documents:f.documents,rootDirectory:f.base.rootDirectory},"model-registry/models.json",{models:[{workspaceId:f.scope.workspaceId,modelRecordId:"model.synthetic",displayName:"Synthetic trained model",source:"generated",lifecycleStatus:"generated",artifactForm:"full-model",provider:"huggingface",modelId:"synthetic/training-result",baseModelId:"synthetic/base",generatedFromRunId:"synthetic.completed.training",createdAt:"2026-12-02T16:00:00.000Z",updatedAt:"2026-12-02T16:30:00.000Z",taskTags:["chat"],validationStatus:"valid"}]});
  const p=await f.propose(edits);assert.ok(p.submitted.ok);assert.ok((await p.decide({kind:"approve",mode:"whole-plan"},"app-popup")).ok);assert.ok((await p.run())?.result.ok);
  const record=await f.repository.readRecord(f.scope.workspaceId,f.record.systemId);assert.ok(record?.currentRevisionId);
  const revision=await f.repository.readRevision(f.scope.workspaceId,record.systemId,record.currentRevisionId);assert.ok(revision);
  const composer=revision.instances.find(x=>x.instanceId==="conversation.composer");assert.ok(composer);
  assert.equal(readSystemBuilderModelBinding(composer.selectedConfiguration?.modelBinding)?.modelRecordId,"model.synthetic");
  assert.equal(revision.bindings.map(readSystemBuilderConversationInteraction).find(Boolean)?.transcriptMode,"persisted-only");
});
