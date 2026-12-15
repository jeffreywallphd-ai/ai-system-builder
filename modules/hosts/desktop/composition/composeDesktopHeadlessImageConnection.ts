import {isDeepStrictEqual,types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_READ_OPERATIONS,HEADLESS_IMAGE_OPERATIONS,isHeadlessHostIncarnationId,isDesktopHeadlessClientId,
  readHeadlessImageReadRequest,readHeadlessImageActionRequest,readHeadlessImageActionResult,readHeadlessPlanStepRequest,readHeadlessPlanStepResult,
  type HeadlessHostIncarnationId,type HeadlessImageActionResult,type HeadlessPlanStepResult} from "../../../contracts/headless";
import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isWorkspaceId,type WorkspaceId} from "../../../contracts/workspace";
import type {DesktopHeadlessAuthoringWireGrant} from "../../../adapters/transport/headless-loopback";
import {DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS} from "../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import {captureOriginalModelData,originalModelMethod,originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {captureHeadlessImageExternalRequest,type RootExternalHeadlessImageOptions,type composeHeadlessImageExternalEntry} from "../../shared/composition/composeHeadlessImageExternalEntry";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";
import type {composeDesktopHeadlessImageSources} from "./composeDesktopHeadlessImageSources";

type Grant = DesktopHeadlessAuthoringWireGrant;
type Reply = HeadlessImageActionResult | HeadlessPlanStepResult | undefined;
const forbidden = Object.freeze({ok:false,code:"headless.forbidden"} as const);
const unavailable = Object.freeze({ok:false,code:"headless.unavailable"} as const);
const failure = () => Error("The original Desktop image connection is unavailable.");
const metadataKeys = ["organizationId","principalId","registeredClientId","workspaceIds","operations","authoring","conversation","presentation","planReview","modelSourceRead"];
const functionKeys = ["isCurrent","isReadCurrent","isOperationCurrent","isPresentationCurrent"] as const;
const readOperations = new Set<string>(HEADLESS_READ_OPERATIONS);
const imageOperations = Object.freeze([...HEADLESS_IMAGE_OPERATIONS]);
const imageCapabilities = Object.freeze({allowLocalFileSave:false,allowModelImageGeneration:true,allowModelImageImport:true});

/** Root-only adapter over the existing paired registration and source family.
 * Metadata classification grants no execution. Only a known ordinary saved
 * step may delegate; every missing/stale/opaque image path stays closed. */
export function composeDesktopHeadlessImageConnection(options: {
  readonly hostIncarnationId:HeadlessHostIncarnationId;
  readonly identity:LocalIdentityProfile;
  readonly sources:Pick<ReturnType<typeof composeDesktopHeadlessImageSources>,"run"|"classify"|"waitForOperations">;
  readonly createNative:(options:RootExternalHeadlessImageOptions)=>ReturnType<typeof composeHeadlessImageExternalEntry>|undefined;
  readonly isOpen:()=>boolean;
}) {
  if (types.isProxy(options)) throw failure();
  const keys=["hostIncarnationId","identity","sources","createNative","isOpen"],initial=readStrictPassiveRecord(options,keys);
  if (Object.keys(initial).length!==keys.length || !isHeadlessHostIncarnationId(options.hostIncarnationId)) throw failure();
  const identity=captureOriginalModelData(options.identity,failure),sources=options.sources;
  const run=originalModelMethod(sources,"run",failure),classify=originalModelMethod(sources,"classify",failure),
    wait=originalModelMethod(sources,"waitForOperations",failure),create=originalModelMethod(options,"createNative",failure),
    isOpen=originalModelMethod(options,"isOpen",failure);
  if (!run||!classify||!wait||!create||!isOpen) throw failure();
  let open=true,unconfirmed=false,installed=false;
  let nativeFields:Record<string,unknown>|undefined;
  const flows=new Set<Promise<Reply>>(),authorityIO=new Set<Promise<unknown>>();
  const fixed=()=>{try {
    if (types.isProxy(options))return false;
    const row=readStrictPassiveRecord(options,keys);
    return Object.keys(row).length===keys.length&&keys.every(key=>row[key]===initial[key])&&
      isDeepStrictEqual(captureOriginalModelData(options.identity,failure),identity)&&
      originalModelMethod(sources,"run",failure)===run&&originalModelMethod(sources,"classify",failure)===classify&&
      originalModelMethod(sources,"waitForOperations",failure)===wait&&(!nativeFields||sameNative());
  }catch{return false;}};
  const live=()=>open&&!unconfirmed&&fixed()&&originalModelPositive(()=>Reflect.apply(isOpen,options,[]))&&open&&!unconfirmed&&fixed();
  const native=Reflect.apply(create,options,[Object.freeze<RootExternalHeadlessImageOptions>({isCurrent:()=>installed&&live(),
    run:(...args)=>installed&&live()?Reflect.apply(run,sources,args) as ReturnType<RootExternalHeadlessImageOptions["run"]>:Promise.resolve(forbidden)})]) as
    ReturnType<typeof composeHeadlessImageExternalEntry>|undefined;
  if (!native||types.isProxy(native))return;
  const nativeKeys=["run","closeAdmission","waitForOperations","observeOriginalSettlement"];
  nativeFields=readStrictPassiveRecord(native,nativeKeys);
  if (Object.keys(nativeFields).length!==nativeKeys.length||nativeKeys.some(key=>typeof nativeFields![key]!=="function"||types.isProxy(nativeFields![key])))return;
  function sameNative() {
    if (!native||types.isProxy(native))return false;
    const row=readStrictPassiveRecord(native,nativeKeys);
    return Object.keys(row).length===nativeKeys.length&&nativeKeys.every(key=>row[key]===nativeFields![key]);
  }
  installed=true;
  async function observe<T>(pending:unknown,capture:(value:unknown)=>T):Promise<{value:T}> {
    let supported=false;
    const observed=observeOriginalHeadlessPromise(pending,value=>{
      if (!supported){unconfirmed=true;throw failure();}
      try{return {value:capture(value)};}catch{unconfirmed=true;throw failure();}
    },()=>{throw failure();});
    supported=!!observed&&!Object.getOwnPropertyDescriptor(pending,"then");
    if (observed){authorityIO.add(observed);void observed.then(()=>authorityIO.delete(observed),()=>authorityIO.delete(observed));}
    if (!supported||!observed){unconfirmed=true;throw failure();}
    return await observed as {value:T};
  }

  function capture(raw:unknown,workspaceId:WorkspaceId) {
    if (!raw||typeof raw!=="object"||types.isProxy(raw))return;
    const row=readStrictPassiveRecord(raw,[...metadataKeys,...functionKeys]);
    const facts=captureOriginalModelData(Object.fromEntries(metadataKeys.filter(key=>row[key]!==undefined).map(key=>[key,row[key]])),failure);
    if (facts.organizationId!==identity.organizationId||facts.principalId!==identity.principalId||!isDesktopHeadlessClientId(facts.registeredClientId)||
        facts.planReview!==true||!Array.isArray(facts.workspaceIds)||facts.workspaceIds.length!==1||facts.workspaceIds[0]!==workspaceId||
        !Array.isArray(facts.operations)||new Set(facts.operations).size!==facts.operations.length||facts.operations.some(op=>typeof op!=="string"||!readOperations.has(op))||
        facts.authoring!==undefined&&(!Array.isArray(facts.authoring)||facts.authoring.length!==0)||
        facts.conversation!==undefined||facts.presentation!==undefined||facts.modelSourceRead!==undefined&&facts.modelSourceRead!==true)return;
    const callbacks=Object.fromEntries(functionKeys.filter(key=>key in row).map(key=>[key,originalModelMethod(raw as Grant,key,failure)]));
    if (!callbacks.isCurrent)return;
    const immutableArrays=new Set(metadataKeys.filter(key=>Array.isArray(row[key])&&Object.isFrozen(row[key])));
    const same=()=>{try {
      const latest=readStrictPassiveRecord(raw,[...metadataKeys,...functionKeys]);
      return Object.keys(latest).length===Object.keys(row).length&&metadataKeys.every(key=>{
        if (latest[key]!==row[key])return false;
        return !Array.isArray(row[key])||immutableArrays.has(key)||isDeepStrictEqual(captureOriginalModelData(latest[key],failure),facts[key]);
      })&&functionKeys.every(key=>latest[key]===row[key]);
    }catch{return false;}};
    const registration=()=>same()&&originalModelPositive(()=>Reflect.apply(callbacks.isCurrent!,raw,[]))&&same();
    const delivery=()=>registration()&&functionKeys.filter(key=>key==="isReadCurrent"||key==="isOperationCurrent").every(key=>
      !callbacks[key]||originalModelPositive(()=>Reflect.apply(callbacks[key]!,raw,[])))&&same();
    return Object.freeze({facts,registration,delivery,same,registeredClientId:facts.registeredClientId,
      modelSourceRead:facts.modelSourceRead===true,operations:facts.operations as readonly string[]});
  }
  const perform=async(raw:unknown,initialGrant:Grant,currentGrant:()=>Promise<Grant|undefined>,step:boolean):Promise<Reply>=>{
    try {
      if (!live()||typeof currentGrant!=="function"||types.isProxy(currentGrant))return forbidden;
      const data=captureHeadlessImageExternalRequest(raw);
      const decoded=step?readHeadlessPlanStepRequest(data,options.hostIncarnationId,{allowModelImageGeneration:true}):
        readStrictPassiveRecord(data,["version","operation","input"]).operation==="models.cancel-image"?
          readHeadlessImageActionRequest(data,options.hostIncarnationId):readHeadlessImageReadRequest(data,options.hostIncarnationId);
      if (!decoded.ok)return forbidden;
      const request=decoded.request,workspaceId=request.input.workspaceId;
      if (!isWorkspaceId(workspaceId))return forbidden;
      const first=capture(initialGrant,workspaceId);if (!first||!first.delivery())return forbidden;
      const grants=[first];
      const current=()=>live()&&grants.every(grant=>grant.delivery())&&live();
      const refresh=async()=>{
        if (!current())return false;
        const pending:unknown=Reflect.apply(currentGrant,undefined,[]);
        const next=(await observe(pending,value=>capture(value,workspaceId))).value;
        if (!next||!isDeepStrictEqual(next.facts,first.facts)||!next.delivery()||!current())return false;
        grants.push(next);return current();
      };
      if (!await refresh())return forbidden;
      const scope={organizationId:identity.organizationId,principalId:identity.principalId,registeredClientId:first.registeredClientId,workspaceId};
      const actor={...scope,isCurrent:first.registration};
      if (request.operation==="plan.run-step") {
        const selected=(await observe(Reflect.apply(classify,sources,[request,scope,current]),value=>{
          if (value!==undefined&&value!=="generation"&&value!=="import"&&value!=="other")throw failure();return value;
        })).value;
        if (!current()||!await refresh())return forbidden;
        if (selected==="other")return request.transient&&"prompt" in request.transient?forbidden:undefined;
        if (selected!=="generation"&&selected!=="import"||selected==="import"&&request.transient!==undefined)return forbidden;
        const reply=(await observe(Reflect.apply(nativeFields!.run as Function,native,[request,actor,current]),value=>captureOriginalModelData(value,failure))).value;
        if (!await refresh()||!current())return forbidden;
        return readHeadlessPlanStepResult(captureOriginalModelData(reply,failure),request.input,imageCapabilities);
      }
      if (request.operation==="models.preview-image-inputs"&&(!first.modelSourceRead||!first.operations.includes("models.record")))return forbidden;
      const reply=(await observe(Reflect.apply(nativeFields!.run as Function,native,[request,actor,current]),value=>captureOriginalModelData(value,failure))).value;
      return await refresh()&&current()?readHeadlessImageActionResult(captureOriginalModelData(reply,failure),request):forbidden;
    }catch{return unavailable;}
  };
  const execute=(raw:unknown,grant:Grant,current:()=>Promise<Grant|undefined>,step:boolean)=>{
    // Reserve before any authority refresh or source callback. A held refresh
    // cannot exceed the same original Desktop request budget downstream.
    if (!live()||flows.size>=DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS)return Promise.resolve(forbidden);
    const pending=Promise.resolve().then(()=>perform(raw,grant,current,step));flows.add(pending);
    void pending.then(()=>flows.delete(pending),()=>flows.delete(pending));return pending;
  };
  return Object.freeze({hostIncarnationId:options.hostIncarnationId,
    getOperations:()=>live()?imageOperations:undefined,
    async execute(raw:unknown,grant:Grant,current:()=>Promise<Grant|undefined>):Promise<HeadlessImageActionResult> {
      const result=await execute(raw,grant,current,false);return result as HeadlessImageActionResult;
    },
    async runStep(raw:unknown,grant:Grant,current:()=>Promise<Grant|undefined>):Promise<HeadlessPlanStepResult|undefined> {
      const result=await execute(raw,grant,current,true);return result as HeadlessPlanStepResult|undefined;
    },
    closeAdmission(){open=false;if(!sameNative())throw failure();Reflect.apply(nativeFields!.closeAdmission as Function,native,[]);},
    async waitForOperations(){await Promise.allSettled([...flows]);await Promise.allSettled([...authorityIO]);if(!sameNative()||!fixed())throw failure();
      await observe(Reflect.apply(nativeFields!.waitForOperations as Function,native,[]),value=>{if(value!==undefined)throw failure();});
      await observe(Reflect.apply(wait,sources,[]),value=>{if(value!==undefined)throw failure();});if(unconfirmed||!fixed())throw failure();},
    async observeOriginalSettlement(){if(!sameNative()||flows.size!==0)return false;
      return (await observe(Reflect.apply(nativeFields!.observeOriginalSettlement as Function,native,[]),value=>{if(typeof value!=="boolean")throw failure();return value;})).value;},
  });
}
