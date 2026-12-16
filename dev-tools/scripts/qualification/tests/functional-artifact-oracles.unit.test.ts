import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {ARTIFACT_SAMPLE_NAME,ARTIFACT_SAMPLE_TEXT,ARTIFACT_SAMPLE_BYTES,ARTIFACT_SAMPLE_SHA256,artifactWorkspace,artifactKey,captureLocalArtifactState,artifactHostPhases,artifactHostReport} from "../visual-composer/functional-artifact-oracles";
import {readArtifactHostStateInBrowser} from "../visual-composer/e2e/artifact-host-browser-reads";
const workspace="workspace.artifact-fixture",key="uploads/fixture/qualification-inventory.json",run="artifact-phase-fixture-20261029",source="source."+"a".repeat(64);
const state=()=>({requestedWorkspaceId:workspace,storageKey:key,originalName:ARTIFACT_SAMPLE_NAME,sourceKind:"upload",sizeBytes:ARTIFACT_SAMPLE_BYTES,sha256:ARTIFACT_SAMPLE_SHA256,contentAvailable:true,hasImportedBacking:false,hasPublishedBacking:false});
const detail=()=>({ok:true,value:{artifact:{locator:{storageKey:key},originalName:ARTIFACT_SAMPLE_NAME,sourceKind:"upload",sizeBytes:ARTIFACT_SAMPLE_BYTES,metadata:{}}}});
const descriptor=()=>({ok:true,value:{content:{locator:{storageKey:key},availability:"available"}}});
test("local readback binds exact request scope, logical key and synthetic content without claiming response ownership",()=>{
  assert.equal(captureLocalArtifactState(state(),workspace,key).requestedWorkspaceId,workspace);
  for(const patch of [{requestedWorkspaceId:"workspace.other"},{storageKey:"uploads/other.json"},{originalName:"other.json"},{sourceKind:"provider"},{sizeBytes:0},{sha256:"0".repeat(64)},{contentAvailable:false},{hasImportedBacking:true},{hasPublishedBacking:true},{privateError:"hidden"}])assert.throws(()=>captureLocalArtifactState({...state(),...patch},workspace,key));
  for(const k of ["../other","/absolute","C:/private","x\\y","x//y","x/../y","x\0y"])assert.throws(()=>artifactKey(k));assert.throws(()=>artifactWorkspace("../other"));
  let reads=0;const v=state();Object.defineProperty(v,"sha256",{get(){reads++;throw false;}});assert.throws(()=>captureLocalArtifactState(v,workspace,key));assert.equal(reads,0);
});
test("ordered host-specific phases preserve explicit scope and refuse partial or invented completion",()=>{
  for(const host of ["packaged-desktop","thin-chrome"] as const){
    const phases=artifactHostPhases(host,"local-lifecycle");assert.equal(phases.includes("export-bytes-confirmed"),host==="packaged-desktop");assert(phases.indexOf("cross-workspace-read-denied")<phases.indexOf("second-artifact-imported"));
    for(let n=0;n<phases.length;n++)assert.equal(artifactHostReport(run,source,host,"local-lifecycle",phases.slice(0,n),false).status,"failed");
    const passed=artifactHostReport(run,source,host,"local-lifecycle",[...phases],false);assert.equal(passed.status,"passed");assert.equal(passed.parentQualificationGranted,false);assert.equal(passed.modelQualityQualified,false);assert.equal(passed.physicalSharedObjectOwnershipQualified,false);
    assert.equal(artifactHostReport(run,source,host,"local-lifecycle",[...phases],true).status,"failed");assert.throws(()=>artifactHostReport(run,source,host,"local-lifecycle",[phases[1]],false));
  }
  assert.throws(()=>artifactHostPhases("packaged-desktop","publication-denial"));
  let reads=0;assert.throws(()=>artifactHostReport(run,source,"thin-chrome","publication-denial",new Proxy([],{get(){reads++;throw false;}}),false));assert.equal(reads,0);
});
async function desktop(bytes:unknown,action:()=>Promise<void>,maximumBytes=4096,artifact=detail()){
  const old=Object.getOwnPropertyDescriptor(globalThis,"window"),calls:string[]=[];
  Object.defineProperty(globalThis,"window",{configurable:true,value:{desktopApi:{
    readArtifactDetail:async(locator:unknown,context:unknown)=>{calls.push("detail");assert.deepEqual(locator,{storageKey:key});assert.deepEqual(context,{workspaceId:workspace});return artifact;},
    readArtifactContentDescriptor:async()=>{calls.push("content");return descriptor();},
    readArtifactViewerMedia:async(_l:unknown,c:unknown)=>{calls.push("media");assert.deepEqual(c,{workspaceId:workspace,maximumBytes});return {ok:true,value:{bytes}};},
  }}});
  try{await action();}finally{if(old)Object.defineProperty(globalThis,"window",old);else delete (globalThis as unknown as Record<string,unknown>).window;}
  return calls;
}
test("actual Desktop callback preserves bounded canonical byte carriers and omits private metadata",async()=>{
  const bytes=Uint8Array.from(Buffer.from(ARTIFACT_SAMPLE_TEXT));
  for(const raw of [bytes,bytes.buffer,new DataView(bytes.buffer),Array.from(bytes),Object.fromEntries(Array.from(bytes,(v,i)=>[String(i),v]))]){
    const calls=await desktop(raw,async()=>{const result=await readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"inspect"});assert.deepEqual(result,state());captureLocalArtifactState(result,workspace,key);});assert.deepEqual(calls,["detail","content","media"]);
  }
});
test("actual Desktop callback refuses sparse, malformed and oversized byte payloads",async()=>{
  for(const raw of [[,1],{0:1,2:2},[256],[NaN],new Uint8Array(4097)])await desktop(raw,async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"inspect"}),/invalid|bound/);});
});
test("actual Desktop callback refuses an oversized array before enumerating its fields",async()=>{
  let enumerations=0;const raw=new Proxy(new Array(4097).fill(1),{ownKeys(){enumerations++;throw new Error("Enumeration must not occur.");}});
  await desktop(raw,async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"inspect"}),/bound/);});assert.equal(enumerations,0);
});
async function http(replies:Response[],action:()=>Promise<void>,credential:unknown="p".repeat(43)){
  const old=globalThis.fetch,storage=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),requests:{url:string;init?:RequestInit}[]=[];
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>credential}});
  globalThis.fetch=async(input,init)=>{requests.push({url:String(input),init});const reply=replies.shift();if(!reply)throw new Error("Unexpected read.");return reply;};
  try{await action();assert.equal(replies.length,0);}finally{globalThis.fetch=old;if(storage)Object.defineProperty(globalThis,"localStorage",storage);else delete (globalThis as unknown as Record<string,unknown>).localStorage;}
  return requests;
}
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});

// Shape/transport fixtures only: no real key, signature, authentication or claims proof.
const serverToken=[Buffer.from('{"alg":"RS256","typ":"at+jwt"}').toString("base64url"),
  Buffer.from('{"sub":"synthetic-browser","exp":1}').toString("base64url"),"s".repeat(43)].join(".");
test("server artifact readback carries bounded signed-token shapes without claiming authentication",async()=>{
  for(const token of [serverToken,"a."+"b".repeat(4092)+".c"]){
    const requests=await http([json({ok:true,value:{items:[]}})],async()=>{
      assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key:"",mode:"list"}),[]);
    },token);
    assert.equal(requests.length,1);assert.equal(requests[0]!.url,"/api/artifact/browse");
    assert.equal(new Headers(requests[0]!.init!.headers).get("authorization"),"Bearer "+token);
    assert.deepEqual(JSON.parse(requests[0]!.init!.body as string),{workspaceId:workspace});
  }
});

test("malformed, oversized and active artifact credentials fail before transport",async()=>{
  let hooks=0;
  const active=new Proxy({}, {get(){hooks++;throw Error("Synthetic credential coercion.");}});
  for(const token of [null,undefined,false,0,{},active,new String(serverToken),"",serverToken+".extra",".payload.signature",
    "header..signature","header.payload.","Bearer "+serverToken,serverToken+"\n",serverToken+"\r",serverToken+" ","a."+"b".repeat(4093)+".c"]){
    const requests=await http([],async()=>{
      await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key:"",mode:"list",bearer:token as never}),/credential/);
    },null);
    assert.equal(requests.length,0);
  }
  assert.equal(hooks,0);
});

test("a server-shaped credential cannot override actual401 or403 artifact refusals",async()=>{
  for(const status of [401,403]){
    const requests=await http([json({ok:false,error:{code:status===401?"unauthenticated":"forbidden"}},status)],async()=>{
      await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"inspect",bearer:serverToken}),/did not succeed/);
    });
    assert.equal(requests.length,1);assert.equal(new Headers(requests[0]!.init!.headers).get("authorization"),"Bearer "+serverToken);
  }
});
test("actual Thin callback binds authenticated read then genuine route403 and refuses invalid-token401",async()=>{
  const token="r".repeat(43);
  const requests=await http([json(detail()),json({ok:false,error:{code:"forbidden",operation:"security.forbidden"}},403)],async()=>{
    assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"readonly-control",bearer:token}),{authenticatedReadSucceeded:true,storageKey:key});
    assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"deny-publication",bearer:token,artifactId:key}),{authenticatedRouteDenied:true,status:403,permission:"artifact:write"});
  });
  assert.equal(requests[1]!.url,"/api/artifact/publish");assert.equal((requests[1]!.init!.headers as Record<string,string>).authorization,"Bearer "+token);assert.equal(JSON.parse(requests[1]!.init!.body as string).repositoryCreation,undefined);
  await http([json({ok:false,error:{code:"security.invalid-token"}},401)],async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"deny-publication",bearer:token,artifactId:key}),/actual route permission/);});
});
test("actual Thin callback verifies the bounded binary read and exact content projection",async()=>{
  const calls=await http([json(detail()),json(descriptor()),new Response(ARTIFACT_SAMPLE_TEXT)],async()=>{assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"inspect"}),state());});
  const media=new URL(calls[2]!.url,"http://127.0.0.1");assert.equal(media.pathname,"/api/artifact/media/view");assert.equal(media.searchParams.get("workspaceId"),workspace);assert.equal(media.searchParams.get("maximumBytes"),"4096");assert.equal(calls[2]!.init!.method,"GET");
});
test("actual Thin absence requires not-found detail and bytes, not an authorization error or orphaned media",async()=>{
  await http([json({ok:false,error:{code:"not-found"}},404),new Response(null,{status:404})],async()=>{assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"gone"}),{requestedWorkspaceId:workspace,storageKey:key,absent:true,isolated:false});});
  await http([json({ok:false,error:{code:"not-found"}},403),new Response(null,{status:404})],async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"gone"}),/unproved/);});
  await http([json({ok:false,error:{code:"not-found"}},404),new Response(ARTIFACT_SAMPLE_TEXT)],async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"gone"}),/unproved/);});
});
test("actual Thin callback cancels an oversized Unicode response before projection",async()=>{
  let cancelled=false,pulls=0;const chunk=new TextEncoder().encode("\u20ac".repeat(30000));
  const stream=new ReadableStream<Uint8Array>({pull(c){pulls++;c.enqueue(chunk);},cancel(){cancelled=true;}},{highWaterMark:0});
  await http([new Response(stream,{headers:{"content-type":"application/json"}})],async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key:"",mode:"list"}),/byte bound/);assert.equal(cancelled,true);assert.equal(pulls,1);});
});

// Synthetic carrier/header fixture only. Actual PNG decoding and native/host
// generation remain separate evidence; this program tests public-read bounds.
function imageBytes(){const bytes=Buffer.alloc(8193,37);Buffer.from("89504e470d0a1a0a","hex").copy(bytes);bytes.writeUInt32BE(13,8);bytes.write("IHDR",12);bytes.writeUInt32BE(256,16);bytes.writeUInt32BE(256,20);return bytes;}
function imageDetail(size:number){return {ok:true,value:{artifact:{...detail().value.artifact,originalName:"Saved qualification image-1.png",sourceKind:"generated",artifactFamily:"image",mediaType:"image/png",sizeBytes:size}}};}
const imageResult=(bytes:Uint8Array)=>({requestedWorkspaceId:workspace,storageKey:key,originalName:"Saved qualification image-1.png",sourceKind:"generated",sizeBytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),contentAvailable:true,hasImportedBacking:false,hasPublishedBacking:false,width:256,height:256});

test("saved image mode reads original Desktop PNG bytes with a fixed image-only bound",async()=>{
 const bytes=imageBytes();
 for(const raw of [bytes,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),Array.from(bytes)]){
  const calls=await desktop(raw,async()=>{assert.deepEqual(await readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"image-inspect"}),imageResult(bytes));},1024**2,imageDetail(bytes.length));
  assert.deepEqual(calls,["detail","content","media"]);
 }
 await desktop(bytes,async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"inspect"}),/bound/);});
});

test("saved image mode uses the authenticated original Thin media endpoint and exact workspace",async()=>{
 const bytes=imageBytes();
 const requests=await http([json(imageDetail(bytes.length)),json(descriptor()),new Response(bytes,{headers:{"content-type":"image/png"}})],async()=>{
  assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"image-inspect"}),imageResult(bytes));
 });
 const media=new URL(requests[2]!.url,"https://fixture.invalid");assert.equal(media.pathname,"/api/artifact/media/view");assert.equal(media.searchParams.get("storageKey"),key);assert.equal(media.searchParams.get("workspaceId"),workspace);assert.equal(media.searchParams.get("maximumBytes"),String(1024**2));assert.equal(requests[2]!.init!.method,"GET");
});

test("saved server image readback carries its original token across exact PNG reads",async()=>{
 const bytes=imageBytes();
 for(const explicit of [false,true]){
  const requests=await http([json(imageDetail(bytes.length)),json(descriptor()),new Response(bytes,{headers:{"content-type":"image/png"}})],async()=>{
   assert.deepEqual(await readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"image-inspect",...(explicit?{bearer:serverToken}:{})}),imageResult(bytes));
  },serverToken);
  assert.equal(requests.length,3);
  for(const request of requests)assert.equal(new Headers(request.init!.headers).get("authorization"),"Bearer "+serverToken);
  const media=new URL(requests[2]!.url,"https://fixture.invalid");assert.equal(media.pathname,"/api/artifact/media/view");
  assert.equal(media.searchParams.get("storageKey"),key);assert.equal(media.searchParams.get("workspaceId"),workspace);
  assert.equal(media.searchParams.get("maximumBytes"),String(1024**2));
 }
});

test("saved image mode refuses wrong image metadata, malformed PNG headers and oversized bytes",async()=>{
 const bytes=imageBytes();
 for(const patch of [{sourceKind:"upload"},{artifactFamily:"tabular"},{mediaType:"image/webp"}]){
  const artifact=imageDetail(bytes.length);Object.assign(artifact.value.artifact,patch);
  await desktop(bytes,async()=>{await assert.rejects(readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"image-inspect"}));},1024**2,artifact);
 }
 const invalidHeader=Buffer.from(bytes);invalidHeader.write("IDAT",12);
 for(const bad of [Buffer.alloc(23),invalidHeader,new Uint8Array(1024**2+1)])await desktop(bad,async()=>{
  await assert.rejects(readArtifactHostStateInBrowser({host:"packaged-desktop",workspaceId:workspace,key,mode:"image-inspect"}));
 },1024**2,imageDetail(bad.length));
 await http([json(imageDetail(bytes.length)),json(descriptor()),new Response(bytes,{headers:{"content-type":"image/webp"}})],async()=>{
  await assert.rejects(readArtifactHostStateInBrowser({host:"thin-chrome",workspaceId:workspace,key,mode:"image-inspect"}));
 });
});
