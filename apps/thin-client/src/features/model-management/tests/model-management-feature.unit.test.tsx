// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationTestHarness, readNotificationMessages } from '../../../../../../modules/ui/shared/notifications/tests/NotificationTestHarness';
import { ModelManagementFeature } from '../components/ModelManagementFeature';
import { createApiModelManagementClient, type ModelManagementApiClient } from '../api/apiModelManagementClient';
import type { ModelInventoryRecord } from '../../../../../../modules/contracts/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ModelManagementFeature',()=>{
 let root:Root|undefined; let container:HTMLDivElement|undefined;
 afterEach(async()=>{ if(root){ await act(async()=>{root?.unmount();}); } container?.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

 function button(label:string, parent:ParentNode=container!) { const found=[...parent.querySelectorAll<HTMLButtonElement>('button')].find(value=>value.textContent?.trim()===label); expect(found).toBeTruthy(); return found!; }
 async function search() { const input=container!.querySelector('input')!; await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'support');input.dispatchEvent(new Event('input',{bubbles:true}));});await act(async()=>button('Browse models').click()); }
 const support={modelId:'example/support',displayName:'Support assistant',provider:'huggingface' as const};
 function fixtureClient(overrides:Partial<ModelManagementApiClient>={}) {
   const unused=vi.fn(async():Promise<never>=>{throw new Error('Unused synthetic operation');});
   const client:ModelManagementApiClient={listModels:vi.fn(async()=>({models:[]})),browseModels:vi.fn(async()=>({models:[support]})),getModelDetails:vi.fn(async()=>({model:support})),listModelFiles:unused,saveModelReference:unused,downloadModel:unused,deleteModelRecord:unused,updateModelRecord:unused,validateModel:unused,publishModel:unused,...overrides};return client;
 }
 async function renderFeature(client:ModelManagementApiClient) {container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);await act(async()=>root!.render(<NotificationTestHarness><ModelManagementFeature client={client} workspaceId="workspace-a"/></NotificationTestHarness>));}

 it('keeps focus with the current model files request without stealing a later choice', async () => {
   const models = ['record-north', 'record-south'].map(modelRecordId => ({
     ...support, modelRecordId, source: 'huggingface' as const, artifactForm: 'full-model' as const,
     lifecycleStatus: 'downloaded' as const, createdAt: '2026-01-01', localFilesAvailable: true,
   }));
   let deny!: (reason: Error) => void;
   const listModelFiles = vi.fn().mockImplementation(() => new Promise((_, reject) => { deny = reject; }));
   const client = fixtureClient({ listModels: vi.fn(async () => ({ models })), listModelFiles });
   await renderFeature(client);
   const entries = container!.querySelectorAll('.model-inventory > ul > li');
   const first = button('Details', entries[0]!);
   const second = button('Details', entries[1]!);
   await act(async () => { first.focus(); first.click(); });
   const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
   const files = button('Show model files', dialog);
   const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close model details"]')!;
   const request = async () => {
     await act(async () => { files.focus(); files.click(); });
     expect(files.disabled).toBe(true);
     expect(document.activeElement).toBe(dialog);
   };
   const refuse = async () => act(async () => deny(new Error('private-file-list-refusal')));
   await request();
   await refuse();
   expect(files.disabled).toBe(false);
   expect(document.activeElement).toBe(files);
   await request();
   close.focus();
   await refuse();
   expect(document.activeElement).toBe(close);
   await request();
   await act(async () => close.click());
   await act(async () => { second.focus(); second.click(); });
   const current = button('Show model files', document.body);
   current.focus();
   await refuse();
   expect(document.activeElement).toBe(current);
   expect(document.querySelector('[role="dialog"]')?.textContent).toContain('record-south');
   expect(document.body.textContent).not.toContain('private-file-list-refusal');
   expect(listModelFiles.mock.calls).toEqual(Array.from({ length: 3 }, () => [
     { workspaceId: 'workspace-a', modelRecordId: 'record-north' },
   ]));
   expect(client.deleteModelRecord).not.toHaveBeenCalled();
 });

 it('identifies each inventory command by its server record for repeated names', async () => {
   const models: ModelInventoryRecord[] = ['record-north', 'record-south'].map(modelRecordId => ({
     ...support, modelRecordId, source: 'huggingface', artifactForm: 'full-model',
     lifecycleStatus: 'saved-reference', createdAt: '2026-01-01',
   }));
   const client = fixtureClient({ listModels: vi.fn(async () => ({ models })) });
   await renderFeature(client);
   const inventory = [...container!.querySelectorAll('section')].find(value => value.querySelector('h3')?.textContent === 'Server model inventory')!;
   const cards = [...inventory.querySelectorAll('li')];
   expect(cards).toHaveLength(models.length);
   for (const [index, card] of cards.entries()) {
     expect(card.querySelector('strong')?.textContent).toBe(support.displayName);
     for (const label of ['Details', 'Delete record']) {
       const id = button(label, card).getAttribute('aria-describedby');
       const record = id ? document.getElementById(id) : null;
       expect(record?.textContent).toBe(`Record ID ${models[index]!.modelRecordId}`);
       expect(card.contains(record)).toBe(true);
     }
   }
   await act(async () => button('Details', cards[1]!).click());
   expect(document.querySelector('[role="dialog"]')?.textContent).toContain('record-south');
   expect(client.deleteModelRecord).not.toHaveBeenCalled();
   expect(client.listModelFiles).not.toHaveBeenCalled();
 });

 it('reviews exact local image identity and file format without reading or downloading files',async()=>{
   const model:ModelInventoryRecord={modelRecordId:'synthetic-image-record',displayName:'Image qualification checkpoint',provider:'unknown',source:'local',artifactForm:'checkpoint',lifecycleStatus:'downloaded',createdAt:'2026-01-01',serializationFormat:'safetensors',taskTags:['text-to-image'],localPath:'synthetic-private-image-location'};
   const client=fixtureClient({listModels:vi.fn(async()=>({models:[model]}))});
   await renderFeature(client);
   const inventory=[...container!.querySelectorAll('section')].find(value=>value.querySelector('h3')?.textContent==='Server model inventory')!;
   await act(async()=>button('Details',inventory).click());
   const dialog=document.querySelector<HTMLElement>('[role="dialog"]')!;
   const detail=(label:string)=>[...dialog.querySelectorAll('dt')].find(value=>value.textContent===label)?.nextElementSibling?.textContent;
   expect(detail('Record ID')).toBe(model.modelRecordId); expect(detail('File format')).toBe('safetensors');
   expect(dialog.textContent).not.toContain(model.localPath);
   expect(client.listModels).toHaveBeenCalledWith({workspaceId:'workspace-a'});
   expect(client.listModelFiles).not.toHaveBeenCalled(); expect(client.downloadModel).not.toHaveBeenCalled();
 });

 it('identifies each browse action by the visible model ID without fetching details',async()=>{
   const ids=['north/support','south/support'];
   const client=fixtureClient({browseModels:vi.fn(async()=>({
     models:ids.map(modelId=>({...support,modelId,displayName:'<em>Support</em>'})),
   }))});
   await renderFeature(client);
   await search();
   const fields = Array.from(container!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".model-catalog input, .model-catalog select"));
   expect(fields.map(field => field.labels?.[0]?.textContent)).toEqual(["Search", "Provider"]);
   for (const field of fields) {
     const label = field.labels![0]!;
     expect(label.control).toBe(field);
     expect(label.querySelector("button")).toBeNull();
     expect(label.closest(".ui-glossary-term")?.querySelector("button")?.type).toBe("button");
   }
   const results=container!.querySelectorAll('.model-results li');
   expect(results).toHaveLength(2);
   results.forEach((result,index)=>{
     const identifier=result.querySelector('header > span')!;
     expect(identifier.textContent).toBe(ids[index]);
     expect(result.textContent).toContain('<em>Support</em>');
     expect(result.querySelector('em')).toBeNull();
     for(const label of ['Details','Save reference','Download']){
       const action=button(label,result);
       expect(document.getElementById(action.getAttribute('aria-describedby')!)).toBe(identifier);
     }
   });
   expect(client.browseModels).toHaveBeenCalledTimes(1);
   expect(client.getModelDetails).not.toHaveBeenCalled();
   expect(client.downloadModel).not.toHaveBeenCalled();
   expect(client.saveModelReference).not.toHaveBeenCalled();
 });

 it('keeps real API failure content out of rendered diagnostics and notifications',async()=>{
   const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
   vi.stubGlobal('fetch',vi.fn(async(url:RequestInfo|URL)=>({status:String(url).endsWith('/model/list')?200:400,headers:{get:()=> 'application/json'},json:async()=>String(url).endsWith('/model/list')?{ok:true,value:{models:[]}}:{ok:false,error:{message:'private-api-provider-payload',code:'private-api-provider-code',details:{secret:'private-api-provider-detail'}}}})));
   await renderFeature(createApiModelManagementClient());await search();
   expect(readNotificationMessages(container!)).toEqual(expect.arrayContaining([expect.stringContaining('Unable to browse models')]));
   expect(container!.textContent).not.toContain('private-api-provider');
   expect(JSON.stringify(warn.mock.calls)).not.toContain('private-api-provider');
 });

 it('finds a support model, saves it, downloads it, inspects its files and deletes only its record',async()=>{
   let models:(ModelInventoryRecord&{localFilesAvailable?:boolean})[]=[];
   const saved:ModelInventoryRecord={...support,modelRecordId:'support-record',source:'huggingface',artifactForm:'full-model',lifecycleStatus:'saved-reference',createdAt:'2026-01-01'};
   const client=fixtureClient({listModels:vi.fn(async()=>({models})),saveModelReference:vi.fn(async()=>{models=[saved];return{model:saved};}),downloadModel:vi.fn<ModelManagementApiClient['downloadModel']>(async()=>{const model={...saved,lifecycleStatus:'downloaded' as const,localFilesAvailable:true};models=[model];return{model,download:{provider:'transformers',modelId:support.modelId,downloaded:true,fromCache:false,localPath:'synthetic-unused'}};}),listModelFiles:vi.fn(async input=>({modelRecordId:input.modelRecordId,files:[{relativePath:'config.json',sizeBytes:42}],truncated:false})),deleteModelRecord:vi.fn(async input=>{models=[];return{deletedModelRecordId:input.modelRecordId,deletedRegistryRecord:true,deletedLocalFiles:false,deletedBackingArtifactIds:[]};})});
   await renderFeature(client);await search();
   expect(client.browseModels).toHaveBeenCalledWith({provider:'huggingface',query:'support'});
   await act(async()=>button('Details').click());expect(client.getModelDetails).toHaveBeenCalledWith({provider:'huggingface',modelId:support.modelId});
   await act(async()=>button('Save reference').click());expect(client.saveModelReference).toHaveBeenCalledWith({...support,workspaceId:'workspace-a'});expect(container!.textContent).toContain('Reference saved');
   await act(async()=>button('Download').click());expect(client.downloadModel).toHaveBeenCalledWith({...support,workspaceId:'workspace-a'});expect(container!.textContent).toContain('Downloaded');
   expect(client.listModelFiles).not.toHaveBeenCalled();
   const inventory=[...container!.querySelectorAll('section')].find(value=>value.querySelector('h3')?.textContent==='Server model inventory')!;
   await act(async()=>button('Details',inventory).click());expect(client.listModelFiles).not.toHaveBeenCalled();
   await act(async()=>button('Show model files',document.body).click());expect(client.listModelFiles).toHaveBeenCalledWith({workspaceId:'workspace-a',modelRecordId:'support-record'});expect(document.body.textContent).toContain('config.json');
   await act(async()=>document.querySelector<HTMLButtonElement>('button[aria-label="Close model details"]')!.click());
   const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);await act(async()=>button('Delete record').click());expect(client.deleteModelRecord).not.toHaveBeenCalled();
   confirm.mockReturnValue(true);await act(async()=>button('Delete record').click());expect(client.deleteModelRecord).toHaveBeenCalledWith({workspaceId:'workspace-a',modelRecordId:'support-record',deleteLocalFiles:false});expect(button('Save reference')).toBeTruthy();expect(container!.textContent).not.toContain('Delete record');
 });

 it('starts one host-owned download without claiming that a queued task has finished',async()=>{
   let resolve!:(value:Awaited<ReturnType<NonNullable<ModelManagementApiClient['startModelDownload']>>>)=>void;
   const pending=new Promise<Awaited<ReturnType<NonNullable<ModelManagementApiClient['startModelDownload']>>>>(done=>{resolve=done;});
   const client=fixtureClient({startModelDownload:vi.fn(async()=>pending)});await renderFeature(client);await search();
   try{await act(async()=>{const download=button('Download');download.click();download.click();});expect(client.startModelDownload).toHaveBeenCalledTimes(1);expect(client.startModelDownload).toHaveBeenCalledWith({...support,workspaceId:'workspace-a'});expect(client.downloadModel).not.toHaveBeenCalled();}
   finally{await act(async()=>resolve({activity:{requestId:'download-1',workspaceId:'workspace-a' as any,modelId:support.modelId,displayName:support.displayName,status:'queued'}}));}
   expect(readNotificationMessages(container!)).not.toContain('Downloaded');expect(button('Download').disabled).toBe(false);
 });

 it('renders browse and inventory sections and supported provider only', async()=>{
  const client:any={listModels:vi.fn().mockResolvedValue({models:[]}),browseModels:vi.fn().mockResolvedValue({models:[]}),getModelDetails:vi.fn(),saveModelReference:vi.fn(),downloadModel:vi.fn(),deleteModelRecord:vi.fn()};
  container=document.createElement('div'); document.body.appendChild(container); root=createRoot(container);
  await act(async()=>{root!.render(<NotificationTestHarness><ModelManagementFeature client={client}/></NotificationTestHarness>);});
  expect(container.textContent).toContain('Browse models');
  expect(container.textContent).toContain('Server model inventory');
  const options = Array.from(container.querySelectorAll('option')).map((o)=>o.textContent);
  expect(options).toEqual(['Hugging Face']);
 });

 it('prevents delete when confirmation cancelled', async()=>{
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  const client:any={
    listModels:vi.fn().mockResolvedValue({models:[{modelRecordId:'r1',displayName:'M',provider:'huggingface',source:'huggingface',lifecycleStatus:'registered',artifactForm:'full-model',createdAt:'2026-01-01'}]}),
    browseModels:vi.fn().mockResolvedValue({models:[]}),getModelDetails:vi.fn(),saveModelReference:vi.fn(),downloadModel:vi.fn(),deleteModelRecord:vi.fn()
  };
  container=document.createElement('div'); document.body.appendChild(container); root=createRoot(container);
  await act(async()=>{root!.render(<ModelManagementFeature client={client}/>);});
  const deleteButton = Array.from(container.querySelectorAll('button')).find((b)=>b.textContent?.includes('Delete record'));
  await act(async()=>{deleteButton?.dispatchEvent(new Event('click',{bubbles:true}));});
  expect(client.deleteModelRecord).not.toHaveBeenCalled();
 });

 it('renders browse result cards without a routine loaded notification', async()=>{
  const models = Array.from({length:20}).map((_,i)=>({modelId:`m-${i}`,displayName:`Model ${i}`,provider:'huggingface'}));
  const client:any={listModels:vi.fn().mockResolvedValue({models:[]}),browseModels:vi.fn().mockResolvedValue({models}),getModelDetails:vi.fn(),saveModelReference:vi.fn(),downloadModel:vi.fn(),deleteModelRecord:vi.fn()};
  container=document.createElement('div'); document.body.appendChild(container); root=createRoot(container);
  await act(async()=>{root!.render(<NotificationTestHarness><ModelManagementFeature client={client}/></NotificationTestHarness>);});
  const input = container.querySelector('input') as HTMLInputElement;
  await act(async()=>{ Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(input,'gemma'); input.dispatchEvent(new Event('input',{bubbles:true})); });
  const browseButton = Array.from(container.querySelectorAll('button')).find((b)=>b.textContent?.includes('Browse models'));
  await act(async()=>{browseButton?.dispatchEvent(new Event('click',{bubbles:true}));});
  expect(readNotificationMessages(container)).not.toContain('Loaded 20 models.');
  expect(container.textContent).not.toContain('Loaded 20 models.');
  expect(container.querySelectorAll('section ul li.ui-panel').length).toBeGreaterThan(0);
 });

 it('loads server model files only after Show model files is clicked in Details', async()=>{
  const listModelFiles=vi.fn().mockResolvedValue({modelRecordId:'r1',files:[{relativePath:'config.json',sizeBytes:42}],truncated:false});
  const client:any={
    listModels:vi.fn().mockResolvedValue({models:[{modelRecordId:'r1',displayName:'M',provider:'huggingface',source:'huggingface',lifecycleStatus:'downloaded',artifactForm:'full-model',createdAt:'2026-01-01',localFilesAvailable:true}]}),
    listModelFiles,browseModels:vi.fn().mockResolvedValue({models:[]}),getModelDetails:vi.fn(),saveModelReference:vi.fn(),downloadModel:vi.fn(),deleteModelRecord:vi.fn()
  };
  container=document.createElement('div'); document.body.appendChild(container); root=createRoot(container);
  await act(async()=>{root!.render(<ModelManagementFeature client={client} workspaceId="workspace-a"/>);});
  const detailsButton=Array.from(container.querySelectorAll('button')).find((button)=>button.textContent==='Details');
  await act(async()=>{detailsButton?.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(listModelFiles).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain('config.json');
  const showFilesButton=Array.from(document.body.querySelectorAll('button')).find((button)=>button.textContent==='Show model files');
  await act(async()=>{showFilesButton?.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(listModelFiles).toHaveBeenCalledWith({workspaceId:'workspace-a',modelRecordId:'r1'});
  expect(document.body.textContent).toContain('config.json');
 });

 it('keeps an empty browse result inline instead of publishing it', async()=>{
  const client:any={listModels:vi.fn().mockResolvedValue({models:[]}),browseModels:vi.fn().mockResolvedValue({models:[]}),getModelDetails:vi.fn(),saveModelReference:vi.fn(),downloadModel:vi.fn(),deleteModelRecord:vi.fn()};
  container=document.createElement('div'); document.body.appendChild(container); root=createRoot(container);
  await act(async()=>{root!.render(<NotificationTestHarness><ModelManagementFeature client={client}/></NotificationTestHarness>);});
  const input = container.querySelector('input') as HTMLInputElement;
  await act(async()=>{ Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(input,'missing'); input.dispatchEvent(new Event('input',{bubbles:true})); });
  const browseButton = Array.from(container.querySelectorAll('button')).find((b)=>b.textContent?.includes('Browse models'));
  await act(async()=>{browseButton?.dispatchEvent(new Event('click',{bubbles:true}));});
  expect(container.textContent).toContain('No model results found.');
  expect(readNotificationMessages(container)).not.toContain('No model results found.');
 });

});
