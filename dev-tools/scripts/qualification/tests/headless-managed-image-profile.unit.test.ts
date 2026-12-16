import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {managedImageWorkflowEnabled,managedImageProfile,managedImageRuntimeEnvironment,captureManagedImageFixture,prepareManagedImageInputs,captureManagedImageServerProfile} from "../visual-composer/headless-managed-image-profile";
import type {StructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {APPROVED_IMAGE_INPUT} from "../visual-composer/headless-image-inputs";
import {resolveManagedHeadlessClientPolicy} from "../../../../modules/hosts/server/security/resolveManagedHeadlessClientPolicy";
import {createOidcBearerTokenVerifierAdapter} from "../../../../modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import {createOidcBearerConfig} from "../../../../modules/contracts/security";
import {createOrganizationId} from "../../../../modules/contracts/organization";

const root=process.cwd(),runId="a".repeat(32),source="source."+"b".repeat(64);
const declaration={schemaVersion:"headless-image-input-declaration-v1"as const,runId:"image-inputs-unit-20261215",acquisitionRun:"c".repeat(32),
  sourceRevision:"source."+"d".repeat(64),comfyRelative:"engine/comfyui",comfyCommitSha:"e".repeat(40)};
const enabled={headlessImageWorkflow:true,headlessAgent:true,headlessBrowser:true,headlessPlanReview:true,headlessAssetWorkflow:true};

test("foreign prelaunch storage is refused before any pinned input IO",async()=>{
  await assert.rejects(prepareManagedImageInputs(path.join(root,"nonexistent-unit-root"),runId,source,
    {organizationId:"qualification.foreign"}as StructuredDocumentStore),{code:"ERR_ASSERTION"});
});

test("ordinary host modes remain inactive and do not inspect unrelated options",()=>{
  assert.equal(managedImageWorkflowEnabled({}),false);assert.equal(managedImageWorkflowEnabled({headlessImageWorkflow:false}),false);
  const options=Object.defineProperty({},"headlessAssistantWorkflow",{get(){assert.fail("Do not inspect unrelated ordinary settings.");}});
  assert.equal(managedImageWorkflowEnabled(options),false);
});

test("image mode requires original agent/browser/plan/asset fixture paths and refuses mixed producer modes",()=>{
  assert.equal(managedImageWorkflowEnabled(enabled),true);
  for(const key of ["headlessAgent","headlessBrowser","headlessPlanReview","headlessAssetWorkflow"]as const){
    assert.throws(()=>managedImageWorkflowEnabled({...enabled,[key]:false}));const changed={...enabled};delete(changed as Partial<typeof enabled>)[key];
    assert.throws(()=>managedImageWorkflowEnabled(changed));
  }
  for(const key of ["headlessDelivery","headlessRollback","headlessSystemWorkflow","headlessPretrainedSystem","headlessProvidedDatasets","headlessContext"]as const)
    assert.throws(()=>managedImageWorkflowEnabled({...enabled,[key]:true}));
  assert.throws(()=>managedImageWorkflowEnabled({...enabled,headlessAssistantWorkflow:{}}));
});

test("active flags and accessors cannot select the image mode",()=>{
  let traps=0;const active=()=>{traps++;throw Error("Synthetic active input.");};
  assert.throws(()=>managedImageWorkflowEnabled(Object.defineProperty({...enabled},"headlessImageWorkflow",{get:active})));
  assert.throws(()=>managedImageWorkflowEnabled(Object.defineProperty({...enabled},"headlessAgent",{get:active})));
  assert.throws(()=>managedImageWorkflowEnabled(new Proxy(enabled,{get:active,getPrototypeOf:active,ownKeys:active})));
  assert.throws(()=>managedImageWorkflowEnabled({...enabled,headlessImageWorkflow:"1"}as never));
  assert.throws(()=>managedImageWorkflowEnabled(Object.assign(Object.create({inherited:true}),enabled)));
  assert.equal(traps,0);
});

test("pure profile binds one original Managed layout and exact input declaration without opening files",()=>{
  const selected=managedImageProfile(root,runId,source,declaration);
  assert.equal(selected.runRoot,path.join(root,"artifacts/qualification/visual-composer/d",`managed-${runId}`));
  assert.equal(selected.storageRoot,path.join(selected.runRoot,"storage"));assert.equal(selected.runtimeRoot,path.join(selected.runRoot,"runtime"));
  assert.equal(selected.checkpointDirectory,path.join(root,".local-codex/qualified-image-models",declaration.acquisitionRun));
  assert.equal(selected.comfyRoot,path.join(root,"engine/comfyui"));assert.equal(selected.fixture.host,"thin-chrome");
  assert.equal(selected.fixture.checkpointFileName,APPROVED_IMAGE_INPUT.fileName);assert.equal(selected.fixture.checkpointSha256,APPROVED_IMAGE_INPUT.sha256);
  assert.deepEqual(captureManagedImageFixture(selected.fixture,runId,source),selected.fixture);
  assert(Object.isFrozen(selected)&&Object.isFrozen(selected.fixture));
});

test("layout refuses foreign roots, run identities, source identities and active string coercion",()=>{
  let traps=0;const active={toString(){traps++;throw Error("Synthetic coercion.");}};
  for(const args of [["relative",runId,source],[root,"../outside",source],[root,"A".repeat(32),source],[root,runId,"worktree"],
    [root,active,source],[root,runId,active]]as const)assert.throws(()=>managedImageProfile(...args as [string,string,string],declaration));
  assert.equal(traps,0);
  assert.throws(()=>managedImageProfile(root,runId,source,{...declaration,comfyRelative:"../foreign"}));
});

test("runtime overrides preserve the original unpinned-request metadata and disable acquisition",()=>{
  const env=managedImageRuntimeEnvironment(root,runId,source,declaration);
  assert.equal(env.COMFYUI_AUTO_INSTALL,"0");assert.equal(env.COMFYUI_INSTALL_REF,undefined);
  assert.equal(env.COMFYUI_INSTALL_ROOT,path.join(root,"engine/comfyui"));assert.equal(env.COMFYUI_PYTHON_ENVIRONMENT_MODE,"managed-venv");
  assert.equal(env.COMFYUI_BASE_URL,"http://127.0.0.1:8188");assert.equal(env.SERVER_COMFYUI_PORT,"8188");
  assert.equal(env.HF_HUB_OFFLINE,"1");assert.equal(env.TRANSFORMERS_OFFLINE,"1");assert.equal(env.PIP_NO_INDEX,"1");
  assert.equal(env.MANAGED_REFERENCE_IMAGE_RUN_ID,runId);assert.equal(env.MANAGED_REFERENCE_IMAGE_SOURCE,source);
  assert.equal("DATABASE_URL"in env,false);assert.equal("NODE_EXTRA_CA_CERTS"in env,false);assert.equal("PYTHON_RUNTIME_COMMAND"in env,false);
  assert.equal("HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS"in env,false);assert(Object.isFrozen(env));
});

test("generated image environment grants source read through the original verified plan-client policy",async()=>{
  const issuer="https://image-policy.example.invalid",agent="image-agent",browser="image-browser",plan="image-plan";
  const key="AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ";
  const base={AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID:agent,AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID:browser,
    AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID:plan};
  const verify=async(clientId:string)=>{
    const config=createOidcBearerConfig({issuer,jwksUri:issuer+"/keys",audience:"image-policy",algorithms:["RS256"]});
    const verifier=createOidcBearerTokenVerifierAdapter({config,jwtVerifier:{async verify(){return {iss:issuer,sub:"image-policy-fixture",exp:60,
      accessTokenClientId:clientId,signedClientIds:[clientId]};}}});
    return verifier.verifyToken({token:"synthetic-image-policy-token",now:new Date(1000)});
  };
  const auth=await verify(plan),organization={organizationId:createOrganizationId("image-policy"),principalId:auth.principal.principalId};
  const request={purpose:"plan-review"as const,auth,organization,organizationHeader:organization.organizationId};
  const selected=managedImageRuntimeEnvironment(root,runId,source,declaration);
  const env:NodeJS.ProcessEnv={...base,...selected},policy=resolveManagedHeadlessClientPolicy({env,oidcIssuer:issuer,now:()=>1000})!;
  const registration=policy.identify(request);assert.ok(registration?.purpose==="plan-review");
  assert.equal(registration.modelSourceRead,true,"The generated fixture must declare its required existing permission.");
  assert.equal(policy.modelSourceReadAvailable,true);assert.equal(env[key],"1");
  for(const flag of [undefined,"0"]){
    const ordinary=resolveManagedHeadlessClientPolicy({env:{...base,[key]:flag},oidcIssuer:issuer,now:()=>1000})!;
    assert.equal(ordinary.modelSourceReadAvailable,false);const denied=ordinary.identify(request);assert.ok(denied?.purpose==="plan-review");assert.equal(denied.modelSourceRead,undefined);
  }
  for(const purpose of ["agent","browser"]as const){
    const other=await verify(purpose==="agent"?agent:browser),identity=policy.identify({purpose,auth:other,organization:{...organization,principalId:other.principal.principalId},organizationHeader:organization.organizationId});
    assert.ok(identity);assert.equal("modelSourceRead"in identity,false);
  }
  assert.throws(()=>resolveManagedHeadlessClientPolicy({env:{...base,[key]:"foreign"},oidcIssuer:issuer}));
  assert.throws(()=>resolveManagedHeadlessClientPolicy({env:{...base,AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID:undefined,[key]:"1"},oidcIssuer:issuer}));
});

test("fixture transport keeps exact host, source, checkpoint and original Model identity",()=>{
  const fixture=managedImageProfile(root,runId,source,declaration).fixture;
  for(const change of [{host:"packaged-desktop"},{sourceRevision:"source."+"f".repeat(64)},{runId:"f".repeat(32)},
    {checkpointSha256:"0".repeat(64)},{checkpointFileName:"foreign.safetensors"},{modelRecordId:"model.foreign"},
    {workspaceId:"workspace.foreign"},{approved:true},{runtimeDependenciesQualified:true}])
    assert.throws(()=>captureManagedImageFixture({...fixture,...change},runId,source));
});

test("fixture capture rejects getters, proxies, hidden keys, methods and custom prototypes without invoking them",()=>{
  const fixture=managedImageProfile(root,runId,source,declaration).fixture;let traps=0;
  const active=()=>{traps++;throw Error("Synthetic private fixture.");};
  const getter=Object.defineProperty({...fixture},"checkpointSha256",{get:active});
  const hidden=Object.defineProperty({...fixture},"extra",{value:"private"});
  for(const raw of [getter,hidden,{...fixture,toJSON:active},Object.assign(Object.create({toJSON:active}),fixture),
    new Proxy(fixture,{get:active,getPrototypeOf:active,ownKeys:active})])assert.throws(()=>captureManagedImageFixture(raw,runId,source));
  assert.equal(traps,0);
});

test("private server profile requires exact fixed roots and offline installed runtime overrides",()=>{
  const profile=managedImageProfile(root,runId,source,declaration);
  const environment={NODE_ENV:"test",SERVER_STORAGE_ROOT:profile.storageRoot,SERVER_RUNTIME_ROOT:profile.runtimeRoot,
    ...managedImageRuntimeEnvironment(root,runId,source,declaration)};
  assert.deepEqual(captureManagedImageServerProfile(root,environment,declaration),profile);
  for(const flag of [undefined,"0"])assert.throws(()=>captureManagedImageServerProfile(root,
    {...environment,AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ:flag},declaration));
  assert.equal(environment.PYTHONDONTWRITEBYTECODE,"1");
  for(const key of Object.keys(environment))assert.throws(()=>captureManagedImageServerProfile(root,{...environment,[key]:"foreign"},declaration));
  assert.throws(()=>captureManagedImageServerProfile(root,{...environment,COMFYUI_INSTALL_REF:"arbitrary-ref"},declaration));
});
test("ordinary server selection stays inert and active private fields cannot enable it",()=>{
  let traps=0;const active=()=>{traps++;throw Error("Synthetic active profile.");};
  const raw=new Proxy(declaration,{get:active,ownKeys:active});
  assert.equal(captureManagedImageServerProfile(root,{},raw),undefined);
  assert.equal(captureManagedImageServerProfile(root,{MANAGED_REFERENCE_IMAGE_WORKFLOW:"0"},raw),undefined);
  assert.throws(()=>captureManagedImageServerProfile(root,Object.defineProperty({},"MANAGED_REFERENCE_IMAGE_WORKFLOW",{get:active}),declaration));
  assert.throws(()=>captureManagedImageServerProfile(root,new Proxy({},{get:active,ownKeys:active}),declaration));
  assert.equal(traps,0);
});
