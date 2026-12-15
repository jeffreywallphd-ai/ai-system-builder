import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createServer} from "node:https";
import {test} from "node:test";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {createManagedHeadlessMcpReadForwarder} from "../createHeadlessMcpReadForwarder.mjs";
import headless from "../../../../contracts/headless/index.js";

const version=headless.HEADLESS_CONTRACT_VERSION,entrypoint=fileURLToPath(new URL("../serveHeadlessMcpReadAdapter.mts",import.meta.url));
const unavailable={ok:false,code:"headless.unavailable"},forbidden={ok:false,code:"headless.forbidden"};
const configuration={httpsOrigin:"https://127.0.0.1:1",credential:"synthetic-image-bearer",organizationId:"image-mcp-org",workspaceId:"image-mcp-workspace"};

test("Managed image forwarder requires explicit plan/image opt-in and passive same-workspace input",async()=>{
  const request={version,operation:"models.image-task" as const,input:{hostIncarnationId:randomUUID(),workspaceId:configuration.workspaceId,taskId:randomUUID()}};
  for(const [plans,images]of [[false,false],[true,false],[false,true]]){
    const forward=createManagedHeadlessMcpReadForwarder(configuration,false,false,false,plans,false,false,images);assert.ok(forward);
    assert.deepEqual(await forward(request as never),forbidden);
  }
  const forward=createManagedHeadlessMcpReadForwarder(configuration,false,false,false,true,false,false,true);assert.ok(forward);
  assert.deepEqual(await forward({...request,input:{...request.input,workspaceId:"foreign-workspace"}} as never),forbidden);
  let hooks=0;
  const invalid=[new Proxy(request,{ownKeys(){hooks++;throw Error("No active request");}}),
    {...request,input:new Proxy(request.input,{ownKeys(){hooks++;throw Error("No active nested input");}})}];
  const accessor={...request};Object.defineProperty(accessor,"operation",{enumerable:true,get(){hooks++;return request.operation;}});invalid.push(accessor);
  for(const raw of invalid)assert.deepEqual(await forward(raw as never),{ok:false,code:"headless.invalid-request"});
  assert.equal(hooks,0);
});

test("Managed approved image steps capture metadata and private text before the workspace guard",async()=>{
  const forward=createManagedHeadlessMcpReadForwarder(configuration,false,false,false,true,false,false,true);assert.ok(forward);
  const target={hostIncarnationId:randomUUID(),workspaceId:configuration.workspaceId,fingerprint:"a".repeat(64),approvalRevision:2,step:1};
  const step={version,operation:"plan.run-step",input:target,transient:{prompt:"Synthetic fixture only"}};
  let hooks=0;const activeInput=new Proxy(target,{get(at,key){hooks++;return Reflect.get(at,key);},ownKeys(){hooks++;throw Error("No active metadata");}});
  const input={...target};Object.defineProperty(input,"workspaceId",{enumerable:true,get(){hooks++;return target.workspaceId;}});
  const text={prompt:"Synthetic fixture only"};Object.defineProperty(text,"prompt",{enumerable:true,get(){hooks++;return "Synthetic fixture only";}});
  for(const request of [{...step,input:activeInput},{...step,input},{...step,transient:text}]){
    assert.deepEqual(await forward(request as never),{ok:false,code:"headless.invalid-request"});assert.equal(hooks,0);
  }
});

/** Official SDK + production stdio + original HTTPS forwarder. This HTTPS peer
 * is controlled, not an OIDC server, producer, browser or native engine. */
test("Managed image SDK tools retain verified TLS, fixed routes, exact replies and separate import",{timeout:90_000},async()=>{
  const directory=await mkdtemp(join(tmpdir(),"managed-image-mcp-"));
  const certificate=await selfsigned.generate([{name:"commonName",value:"127.0.0.1"}],{keySize:2048,
    extensions:[{name:"subjectAltName",altNames:[{type:7,ip:"127.0.0.1"}]}]});
  const ca=join(directory,"synthetic-ca.pem");await writeFile(ca,certificate.cert,{flag:"wx"});
  const target={hostIncarnationId:randomUUID(),workspaceId:configuration.workspaceId},taskId=randomUUID(),step={...target,fingerprint:"a".repeat(64),approvalRevision:2,step:1};
  let mode="valid",calls=0,expectedPrompt="Synthetic image fixture";
  const paths:string[]=[],clients=new Set<Client>();
  const server=createServer({key:certificate.private,cert:certificate.cert},(request,response)=>{
    let body="";request.setEncoding("utf8");request.on("data",part=>{body+=part;});request.on("end",()=>{
      calls++;paths.push(request.url!);
      assert.equal(request.headers.authorization,`Bearer ${configuration.credential}`);assert.equal(request.headers["x-organization-id"],configuration.organizationId);
      if(mode==="redirect"){response.writeHead(307,{Location:"/other-destination","Content-Length":0}).end();return;}
      const input=JSON.parse(body);assert.ok(input.operation==="host.describe"||input.input.workspaceId===target.workspaceId);
      let result:unknown;
      if(input.operation==="host.describe")result={ok:true,operation:input.operation,value:{version,hostIncarnationId:target.hostIncarnationId,workspaces:[target.workspaceId],operations:["host.describe","templates.list","systems.read"],imageOperations:headless.HEADLESS_IMAGE_OPERATIONS}};
      else if(input.operation==="plan.run-step"){
        assert.equal(request.url,"/api/headless/agent/plan-step");
        const base={fingerprint:input.input.fingerprint,approvalRevision:input.input.approvalRevision,step:input.input.step,expiresAt:Date.now()+60_000};
        if(input.transient){assert.deepEqual(input.transient,{prompt:expectedPrompt});result={ok:true,value:{...base,kind:"started",operation:"models.generate-image",reference:{workspaceId:target.workspaceId,taskId}}};}
        else result={ok:true,value:{...base,kind:"committed",operation:"models.import-images",reference:{workspaceId:target.workspaceId,taskId,reviewDigest:"sha256:"+"c".repeat(64),
          images:[{index:0,assetId:"img-"+"e".repeat(64),artifactId:"artifacts/"+"e".repeat(64),mediaType:"image/png",source:"generated"}]}}};
      }else if(input.operation==="models.cancel-image"){
        assert.equal(request.url,"/api/headless/agent/image-task-control");result={ok:true,operation:input.operation,value:{workspaceId:target.workspaceId,taskId,status:"running",cancelled:true,replayed:false,physicalCompletion:"not-proven"}};
      }else{
        assert.equal(request.url,"/api/headless/agent/read");const base={workspaceId:target.workspaceId,taskId:mode==="wrong-task"?randomUUID():taskId};
        if(input.operation==="models.image-plan")result={ok:true,operation:input.operation,value:{...base,fingerprint:step.fingerprint,step:1,nativeCustody:"not-checked"}};
        else if(input.operation==="models.review-images")result={ok:true,operation:input.operation,value:{...base,reviewDigest:"sha256:"+"c".repeat(64),images:[{index:0,mediaType:"image/png",width:64,height:64,byteLength:100,sha256:"d".repeat(64)}],importApprovalRequired:true}};
        else if(input.operation==="models.preview-image-inputs")result={ok:true,operation:input.operation,value:{workspaceId:target.workspaceId,checkpointReference:{workspaceId:target.workspaceId,modelRecordId:input.input.modelRecordId,updatedAt:input.input.updatedAt,fileName:input.input.fileName,byteLength:100,sha256:"b".repeat(64)},
          verification:{localBytes:"sha256-current-local",header:"safetensors-header-inspected",supplier:"not-checked",runtimeReadiness:"not-checked",nativeCustody:"not-checked"}}};
        else result={ok:true,operation:input.operation,value:{...base,status:"running",...(mode==="private"?{path:"PRIVATE"}:{})}};
      }
      const payload=JSON.stringify(mode==="forbidden"?forbidden:result);response.writeHead(mode==="forbidden"?403:200,{"Content-Type":"application/json; charset=utf-8","Content-Length":Buffer.byteLength(payload)}).end(payload);
    });
  });
  async function connect(options:{images?:boolean;plans?:boolean;trusted?:boolean}={}){
    const address=server.address();assert.ok(address&&typeof address!=="string");
    const client=new Client({name:"managed-image-fixture",version:"1.0.0"});clients.add(client);
    await client.connect(new StdioClientTransport({command:process.execPath,args:["--import","tsx",entrypoint],
      env:{AISB_HEADLESS_MODE:"managed",AISB_HEADLESS_MANAGED_ORIGIN:`https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL:configuration.credential,AISB_HEADLESS_MANAGED_ORGANIZATION_ID:configuration.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID:configuration.workspaceId,TSX_DISABLE_CACHE:"1",
        ...(options.plans===false?{}:{AISB_HEADLESS_ENABLE_PLAN_REVIEW:"1"}),...(options.images===false?{}:{AISB_HEADLESS_ENABLE_IMAGE_ACTIONS:"1"}),
        ...(options.trusted===false?{}:{NODE_EXTRA_CA_CERTS:ca})},stderr:"ignore",maxBufferSize:256*1024}));return client;
  }
  async function call(client:Client,name:string,args:Record<string,unknown>){
    const result=await client.callTool({name,arguments:args});assert.ok("content"in result&&Array.isArray(result.content));
    const text=result.content.find(row=>row.type==="text");assert.ok(text&&"text"in text&&typeof text.text==="string");
    assert.equal(text.text.includes(configuration.credential),false);return JSON.parse(text.text);
  }
  try{
    await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
    const client=await connect();const listed=await client.listTools();assert.equal(calls,0);assert.equal(listed.tools.length,25);assert.equal(listed.nextCursor,undefined);
    assert.deepEqual((await call(client,"aisb_host_describe",{})).value.imageOperations,headless.HEADLESS_IMAGE_OPERATIONS);
    for(const selection of [{kind:"image-inputs",modelRecordId:"model.image",updatedAt:"2026-12-14T00:00:00.000Z",fileName:"image.safetensors"},
      {kind:"image-plan",fingerprint:step.fingerprint,step:1},{kind:"image-task",taskId},{kind:"image-outputs",taskId}])
      assert.equal((await call(client,"aisb_model_workflow",{...target,selection})).ok,true);
    assert.equal((await call(client,"aisb_run_approved_build_step",{...step,imagePrompt:{prompt:"Synthetic image fixture"}})).value.operation,"models.generate-image");
    expectedPrompt="x".repeat(3000);
    assert.equal((await call(client,"aisb_run_approved_build_step",{...step,imagePrompt:{prompt:expectedPrompt}})).value.operation,"models.generate-image");
    expectedPrompt="Synthetic image fixture";const beforeOversize=calls;
    assert.equal((await call(client,"aisb_run_approved_build_step",{...step,imagePrompt:{prompt:"x".repeat(10000)}})).ok,false);
    assert.equal(calls,beforeOversize,"The separate encoded request limit still denies a 10000-character body without HTTPS dispatch.");
    assert.equal((await call(client,"aisb_run_approved_build_step",step)).value.operation,"models.import-images");
    const stopped=await call(client,"aisb_run_approved_build_step",{...step,cancelImageTaskId:taskId});assert.equal(stopped.value.physicalCompletion,"not-proven");
    const before=calls;assert.deepEqual(await call(client,"aisb_model_workflow",{...target,workspaceId:"foreign-workspace",selection:{kind:"image-task",taskId}}),forbidden);assert.equal(calls,before);
    for(mode of ["wrong-task","private","redirect"]){const count:number=calls;assert.deepEqual(await call(client,"aisb_model_workflow",{...target,selection:{kind:"image-task",taskId}}),unavailable);assert.equal(calls,count+1);}
    mode="forbidden";assert.deepEqual(await call(client,"aisb_run_approved_build_step",{...step,cancelImageTaskId:taskId}),{ok:false,code:"headless.operation-unconfirmed"});
    mode="valid";await client.close();clients.delete(client);
    const base=await connect({images:false});const baseTools=await base.listTools();assert.deepEqual(baseTools.tools.map(row=>row.name),listed.tools.map(row=>row.name));
    assert.equal((await call(base,"aisb_host_describe",{})).value.imageOperations,undefined);
    const beforeDisabled=calls;assert.equal((await base.callTool({name:"aisb_model_workflow",arguments:{...target,selection:{kind:"image-task",taskId}}})).isError,true);assert.equal(calls,beforeDisabled);
    await base.close();clients.delete(base);
    const noPlans=await connect({plans:false});assert.equal((await noPlans.listTools()).tools.some(row=>row.name==="aisb_model_workflow"),false);await noPlans.close();clients.delete(noPlans);
    const untrusted=await connect({trusted:false});const beforeTLS=calls;assert.deepEqual(await call(untrusted,"aisb_host_describe",{}),unavailable);assert.equal(calls,beforeTLS);
    assert.ok(paths.every(path=>["/api/headless/agent/read","/api/headless/agent/plan-step","/api/headless/agent/image-task-control"].includes(path)));
  }finally{
    for(const client of clients)await client.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
    // Only this fixture's freshly created directory, after all owned clients exit.
    assert.ok(directory.startsWith(join(tmpdir(),"managed-image-mcp-")));await rm(directory,{recursive:true,force:true});
  }
});
