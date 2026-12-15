import {isDeepStrictEqual,types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {HEADLESS_IMAGE_OPERATIONS,isHeadlessHostIncarnationId,isDesktopHeadlessClientId,
  readHeadlessImageReadRequest,readHeadlessImageActionRequest,readHeadlessImageActionResult,readHeadlessPlanStepRequest,readHeadlessPlanStepResult,
  type HeadlessHostIncarnationId,type HeadlessImageActionResult,type HeadlessPlanStepResult} from "../../../contracts/headless";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureOriginalModelData,originalModelMethod,originalModelPositive,observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {captureHeadlessImageExternalRequest,type RootExternalHeadlessImageOptions,type composeHeadlessImageExternalEntry} from "../../shared/composition/composeHeadlessImageExternalEntry";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";
import type {ManagedPlanReviewRegistration} from "../security/resolveManagedHeadlessClientPolicy";
import type {composeManagedHeadlessImageSources} from "./composeManagedHeadlessImageSources";

type Sources=Pick<ReturnType<typeof composeManagedHeadlessImageSources>,"run"|"classify"|"publishStep"|"waitForOperations">;
type Step={readonly result:HeadlessPlanStepResult;readonly publishIfCurrent?:(publish:()=>boolean)=>Promise<boolean>};
type Reply=HeadlessImageActionResult|Step|undefined;
const forbidden=Object.freeze({ok:false,code:"headless.forbidden"} as const);
const unavailable=Object.freeze({ok:false,code:"headless.unavailable"} as const);
const failure=()=>Error("The original Managed image connection is unavailable.");
const capabilities=Object.freeze({allowLocalFileSave:false,allowModelImageGeneration:true,allowModelImageImport:true});
const registrationKeys=["organizationId","principalId","registeredClientId","purpose","modelSourceRead","isCurrent"];

/** Root-only host adaptation. Registration owns accepted work; a request owns
 * only its delivery. All business policy remains in the same image sources. */
export function composeManagedHeadlessImageConnection(options:{
  readonly hostIncarnationId:HeadlessHostIncarnationId;
  readonly sources:Sources;
  readonly contexts:OrganizationRequestContextProviderPort;
  readonly createNative:(options:RootExternalHeadlessImageOptions)=>ReturnType<typeof composeHeadlessImageExternalEntry>|undefined;
  readonly isOpen:()=>boolean;
}) {
  if(types.isProxy(options))throw failure();
  const keys=["hostIncarnationId","sources","contexts","createNative","isOpen"],initial=readStrictPassiveRecord(options,keys);
  const {sources,contexts,hostIncarnationId}=options;
  if(Object.keys(initial).length!==keys.length||!isHeadlessHostIncarnationId(hostIncarnationId))throw failure();
  const run=originalModelMethod(sources,"run",failure),classify=originalModelMethod(sources,"classify",failure),
    publishStep=originalModelMethod(sources,"publishStep",failure),wait=originalModelMethod(sources,"waitForOperations",failure),
    readContext=originalModelMethod(contexts,"getCurrentOrganizationContext",failure),
    create=originalModelMethod(options,"createNative",failure),isOpen=originalModelMethod(options,"isOpen",failure);
  if(!run||!classify||!publishStep||!wait||!readContext||!create||!isOpen)throw failure();
  let open=true,unconfirmed=false,installed=false,nativeFields:Record<string,unknown>|undefined;
  const flows=new Set<Promise<Reply>>(),authorityIO=new Set<Promise<unknown>>();
  const sameNative=()=>{if(!native||types.isProxy(native))return false;
    const row=readStrictPassiveRecord(native,["run","closeAdmission","waitForOperations","observeOriginalSettlement"]);
    return !!nativeFields&&Object.keys(row).length===4&&Object.keys(nativeFields).every(key=>row[key]===nativeFields![key]);};
  const fixed=()=>{try{
    const row=readStrictPassiveRecord(options,keys);
    return Object.keys(row).length===keys.length&&keys.every(key=>row[key]===initial[key])&&
      originalModelMethod(sources,"run",failure)===run&&originalModelMethod(sources,"classify",failure)===classify&&
      originalModelMethod(sources,"publishStep",failure)===publishStep&&originalModelMethod(sources,"waitForOperations",failure)===wait&&
      originalModelMethod(contexts,"getCurrentOrganizationContext",failure)===readContext&&(!nativeFields||sameNative());
  }catch{return false;}};
  const live=()=>open&&!unconfirmed&&fixed()&&originalModelPositive(()=>Reflect.apply(isOpen,options,[]))&&open&&!unconfirmed&&fixed();
  const native=Reflect.apply(create,options,[Object.freeze<RootExternalHeadlessImageOptions>({isCurrent:()=>installed&&live(),
    run:(...args)=>installed&&live()?Reflect.apply(run,sources,args) as ReturnType<RootExternalHeadlessImageOptions["run"]>:Promise.resolve(forbidden)})]) as
    ReturnType<typeof composeHeadlessImageExternalEntry>|undefined;
  if(!native||types.isProxy(native))return;
  nativeFields=readStrictPassiveRecord(native,["run","closeAdmission","waitForOperations","observeOriginalSettlement"]);
  if(Object.keys(nativeFields).length!==4||Object.values(nativeFields).some(method=>typeof method!=="function"||types.isProxy(method)))return;
  installed=true;
  async function observe<T>(pending:unknown,capture:(value:unknown)=>T):Promise<{value:T}> {
    let supported=false;
    const observed=observeOriginalHeadlessPromise(pending,value=>{
      if(!supported){unconfirmed=true;throw failure();}
      try{return {value:capture(value)};}catch{unconfirmed=true;throw failure();}
    },()=>{throw failure();});
    supported=!!observed&&!Object.getOwnPropertyDescriptor(pending,"then");
    if(observed){authorityIO.add(observed);void observed.then(()=>authorityIO.delete(observed),()=>authorityIO.delete(observed));}
    if(!supported||!observed){unconfirmed=true;throw failure();}
    return await observed as {value:T};
  }
  function captureRegistration(raw:ManagedPlanReviewRegistration) {
    if(types.isProxy(raw))return;
    const row=readStrictPassiveRecord(raw,registrationKeys),current=originalModelMethod(raw,"isCurrent",failure);
    if(!current||row.purpose!=="plan-review"||!isOrganizationId(row.organizationId)||!isDesktopHeadlessClientId(row.registeredClientId)||
        typeof row.principalId!=="string"||!row.principalId.trim()||row.principalId.length>160||
        row.modelSourceRead!==undefined&&row.modelSourceRead!==true)return;
    const facts=Object.freeze(captureOriginalModelData(Object.fromEntries(registrationKeys.filter(key=>key!=="isCurrent"&&row[key]!==undefined).map(key=>[key,row[key]])),failure));
    const same=()=>{try{const latest=readStrictPassiveRecord(raw,registrationKeys);
      return Object.keys(latest).length===Object.keys(row).length&&registrationKeys.every(key=>latest[key]===row[key]);}catch{return false;}};
    return {facts,scope:{organizationId:row.organizationId,principalId:row.principalId,registeredClientId:row.registeredClientId},
      current:()=>live()&&same()&&originalModelPositive(()=>Reflect.apply(current,raw,[]))&&same()&&live()};
  }
  function context() {
    if(!live())throw failure();
    const raw:unknown=Reflect.apply(readContext!,contexts,[]);
    if(types.isProxy(raw))throw failure();
    const row=readStrictPassiveRecord(raw,["organizationId","principalId","requestId","correlationId"]);
    if(!isOrganizationId(row.organizationId)||typeof row.principalId!=="string"||!row.principalId||
        [row.requestId,row.correlationId].some(value=>value!==undefined&&(typeof value!=="string"||!value||value.length>160)))throw failure();
    return Object.freeze(captureOriginalModelData(row,failure));
  }
  const perform=async(raw:unknown,registration:ManagedPlanReviewRegistration,requestCurrent:()=>boolean,step:boolean):Promise<Reply>=>{
    try{
      if(!live()||typeof requestCurrent!=="function"||types.isProxy(requestCurrent))return step?{result:forbidden}:forbidden;
      const data=captureHeadlessImageExternalRequest(raw),decoded=step?readHeadlessPlanStepRequest(data,hostIncarnationId,{allowModelImageGeneration:true}):
        readStrictPassiveRecord(data,["version","operation","input"]).operation==="models.cancel-image"?
          readHeadlessImageActionRequest(data,hostIncarnationId):readHeadlessImageReadRequest(data,hostIncarnationId);
      if(!decoded.ok)return step?{result:forbidden}:forbidden;
      const request=decoded.request,actor=captureRegistration(registration),identity=context();
      if(!actor||!actor.current()||!isWorkspaceId(request.input.workspaceId)||identity.organizationId!==actor.scope.organizationId||
          identity.principalId!==actor.scope.principalId)return step?{result:forbidden}:forbidden;
      const scope:HeadlessOperationScope=Object.freeze({...actor.scope,workspaceId:request.input.workspaceId});
      const delivery=()=>{try{return actor.current()&&originalModelPositive(requestCurrent)&&isDeepStrictEqual(context(),identity)&&actor.current();}catch{return false;}};
      if(!delivery())return step?{result:forbidden}:forbidden;
      let operation:"models.generate-image"|"models.import-images"|undefined;
      if(request.operation==="plan.run-step"){
        const selection=(await observe(Reflect.apply(classify,sources,[request,scope,delivery]),value=>{
          if(value!==undefined&&value!=="generation"&&value!=="import"&&value!=="other")throw failure();return value;
        })).value;
        if(!delivery())return {result:forbidden};
        if(selection==="other")return request.transient&&"prompt"in request.transient?{result:forbidden}:undefined;
        if(selection!=="generation"&&selection!=="import"||selection==="import"&&request.transient!==undefined)return {result:forbidden};
        operation=selection==="generation"?"models.generate-image":"models.import-images";
      }else if(request.operation==="models.preview-image-inputs"&&actor.facts.modelSourceRead!==true)return forbidden;
      const reply=(await observe(Reflect.apply(nativeFields!.run as Function,native,[request,Object.freeze({...scope,isCurrent:actor.current}),delivery]),
        value=>captureOriginalModelData(value,failure))).value;
      if(!delivery())return step?{result:forbidden}:forbidden;
      if(request.operation!=="plan.run-step")return readHeadlessImageActionResult(reply,request);
      const result=readHeadlessPlanStepResult(reply,request.input,capabilities);
      if(!result.ok)return {result};
      const selectedOperation=operation!;
      if(!("operation"in result.value)||result.value.operation!==selectedOperation)return {result:unavailable};
      return {result,async publishIfCurrent(publish){
        if(!delivery()||typeof publish!=="function"||types.isProxy(publish))return false;
        try{return (await observe(Reflect.apply(publishStep,sources,[request,scope,selectedOperation,delivery,publish]),value=>{
          if(typeof value!=="boolean")throw failure();return value;
        })).value&&!unconfirmed;}catch{return false;}
      }};
    }catch{return step?{result:unavailable}:unavailable;}
  };
  const execute=(raw:unknown,registration:ManagedPlanReviewRegistration,current:()=>boolean,step:boolean)=>{
    if(!live()||flows.size>=8)return Promise.resolve(step?{result:forbidden}:forbidden);
    const pending=Promise.resolve().then(()=>perform(raw,registration,current,step));flows.add(pending);
    void pending.then(()=>flows.delete(pending),()=>flows.delete(pending));return pending;
  };
  return Object.freeze({hostIncarnationId,
    getOperations:()=>live()?Object.freeze([...HEADLESS_IMAGE_OPERATIONS]):undefined,
    async execute(raw:unknown,registration:ManagedPlanReviewRegistration,current:()=>boolean){return await execute(raw,registration,current,false) as HeadlessImageActionResult;},
    async runStep(raw:unknown,registration:ManagedPlanReviewRegistration,current:()=>boolean){return await execute(raw,registration,current,true) as Step|undefined;},
    closeAdmission(){open=false;if(!sameNative())throw failure();const result:unknown=Reflect.apply(nativeFields!.closeAdmission as Function,native,[]);
      if(result!==undefined){unconfirmed=true;observeOriginalModelPromise(result,()=>undefined,()=>undefined);throw failure();}},
    async waitForOperations(){await Promise.allSettled([...flows]);await Promise.allSettled([...authorityIO]);if(!fixed())throw failure();
      const empty=(value:unknown)=>{if(value!==undefined)throw failure();};
      await observe(Reflect.apply(nativeFields!.waitForOperations as Function,native,[]),empty);
      await observe(Reflect.apply(wait,sources,[]),empty);if(unconfirmed||!fixed())throw failure();},
    async observeOriginalSettlement(){if(!sameNative()||flows.size!==0||unconfirmed)return false;
      return (await observe(Reflect.apply(nativeFields!.observeOriginalSettlement as Function,native,[]),value=>{if(typeof value!=="boolean")throw failure();return value;})).value;},
  });
}
