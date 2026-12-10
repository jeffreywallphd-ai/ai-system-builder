import assert from "node:assert/strict";
import {SubmitConversationTurnUseCase, type DelegatedConversationTurnFence} from "../submit-conversation-turn.use-case";
import {ConversationTurnInvocationOrchestratorService} from "../../../services/conversational-execution/conversation-turn-invocation-orchestrator.service";
import {ConversationalInvocationContextValidationService} from "../../../services/conversational-execution/conversational-invocation-context-validation.service";
import type {ConversationTurnInvocationPort, OriginalConversationInvocation} from "../../../ports/conversational-execution";

export function conversationGate() {let release!: () => void; const promise = new Promise<void>(r => {release=r;}); return {promise,release};}
function conversationMemory() {
  const sessions = new Map<string, any>();
  const turns = new Map<string, any>();
  const msgs = new Map<string, any>();
  const responses = new Map<string, any>();
  const runs = new Map<string, any>();
  const atts = new Map<string, any>();
  const events: any[] = [];
  const results = new Map<string, any>();
  const operations = new Map<string, any>();
  return {
    stores: {
      sessions,
      turns,
      msgs,
      responses,
      runs,
      atts,
      events,
      results,
      operations,
    },
    ports: {
      sessionRepository: {
        getConversationSessionById: async (_w: string, id: string) =>
          sessions.get(id),
        updateConversationSession: async (r: any) => (sessions.set(r.id, r), r),
      },
      turnRepository: {
        saveConversationTurn: async (r: any) => (turns.set(r.id, r), r),
        updateConversationTurn: async (r: any) => (turns.set(r.id, r), r),
        getConversationTurnById: async (_w: string, id: string) =>
          turns.get(id),
      },
      messageRepository: {
        saveConversationMessage: async (r: any) => (msgs.set(r.id, r), r),
      },
      assistantResponseRepository: {
        saveAssistantResponse: async (r: any) => (responses.set(r.id, r), r),
      },
      executionRunRepository: {
        saveExecutionRun: async (r: any) => (runs.set(r.id, r), r),
        updateExecutionRun: async (r: any) => (runs.set(r.id, r), r),
        getExecutionRunById: async (_w: string, id: string) => runs.get(id),
      },
      executionAttemptRepository: {
        saveExecutionAttempt: async (r: any) => (atts.set(r.id, r), r),
        updateExecutionAttempt: async (r: any) => (atts.set(r.id, r), r),
        getExecutionAttemptById: async (_w: string, id: string) => atts.get(id),
      },
      executionEventRepository: {
        appendExecutionEvent: async (r: any) => (events.push(r), r),
      },
      executionResultRepository: {
        saveExecutionResult: async (r: any) => (results.set(r.id, r), r),
      },
      operationRepository: {
        getConversationOperationById: async (w: string, s: string, o: string) =>
          operations.get(`${w}:${s}:${o}`),
        saveConversationOperation: async (r: any) => (
          operations.set(
            `${r.workspaceId}:${r.conversationSessionId}:${r.operationId}`,
            r,
          ),
          r
        ),
      },
      runtimeReferenceRepository: {
        getExecutionRuntimeReferenceById: async (): Promise<{
          id: string; runtimeKind: string; capabilityKind: string; status: string; selectedModelRecordId?: string;
        }> => ({
          id: "runtime.reference.1",
          runtimeKind: "python-sidecar",
          capabilityKind: "text-generation",
          status: "supported",
          selectedModelRecordId: "model.chat.local",
        }),
      },
      approvalRepository: {
        getExecutionApprovalById: async () => ({
          id: "a1",
          approvalStatus: "granted",
        }),
      },
    },
  };
}


export function originalDelegatedConversationFixture(options: {allowLegacy?: boolean} = {}) {
  const memory=conversationMemory(), now="2026-12-09T00:00:00.000Z";
  const session={id:"session.original",workspaceId:"workspace.original-conversation",sourceExecutionPlanId:"plan.original",
    sourceCompositionPlanId:"composition.original",sourceRuntimeReadinessBindingId:"readiness.original",
    executionApprovalId:"approval.original",runtimeReferenceId:"runtime.reference.1",status:"approved",turnIds:[] as string[],
    blockers:[],diagnostics:[],provenance:[],createdAt:now,updatedAt:now};
  const approval={id:session.executionApprovalId,workspaceId:session.workspaceId,conversationSessionId:session.id,
    sourceExecutionPlanId:session.sourceExecutionPlanId,approvalKind:"conversation-session-execution",approvalStatus:"granted",
    sourcePlanRevision:"revision.original",runtimeReferenceId:session.runtimeReferenceId};
  memory.stores.sessions.set(session.id,session);
  const state={allowed:true,physical:false,failContext:false,failFactory:false,declineFactory:false,activeFactory:false,
    runtimeWait:undefined as ReturnType<typeof conversationGate>|undefined,saveWait:undefined as ReturnType<typeof conversationGate>|undefined};
  const calls={lookup:0,context:0,prepare:0,invoke:0,cache:0,ordinary:0,save:0,admitted:0};
  const source:ConversationTurnInvocationPort={async invokeConversationTurn(){calls.ordinary++;
    if (!options.allowLegacy) assert.fail("No selected ordinary runtime fallback.");
    await state.runtimeWait?.promise;return {status:"completed",assistantResponseText:"Synthetic answer"};},
    prepareOriginalConversationInvocation(request){
      assert.equal(this,source);calls.prepare++;
      if(state.failFactory)throw new Error("Synthetic original factory failure.");
      if(state.declineFactory)return undefined;
      if(state.activeFactory)return Promise.resolve(undefined) as never;
      assert.equal(request.context.userTurnContent,"Synthetic question");let used=false,closed=false;
      const original:OriginalConversationInvocation=Object.freeze({async invoke(){
        assert.equal(this,original);assert.equal(used,false);used=true;calls.invoke++;
        try{await state.runtimeWait?.promise;return {status:"completed" as const,assistantResponseText:"Synthetic answer"};}
        finally{closed=true;}
      },isSettled(){assert.equal(this,original);calls.cache++;return used&&closed&&state.physical;}});
      return original;
    }};
  const validity={async isValidForInvocation(){calls.lookup++;return state.allowed ? {valid:true as const} : {valid:false,reason:"approval-invalidated"};}};
  const selection={async select(){return {status:"supported",adapterId:"python-runtime.conversation-text-generation.v1"};}};
  const guard={async canInvoke(){return {allowed:true,status:"ready"};}};
  const orchestrator=new ConversationTurnInvocationOrchestratorService({approvalValidityService:validity,
    adapterSelectionService:selection as never,runtimeGuardService:guard as never,
    contextPort:{async prepareProtectedInvocationContext(input){calls.context++;if(state.failContext)return {status:"unavailable"};
      return {status:"prepared",context:{contextKind:"protected-conversational-invocation",source:input.source,runtime:input.runtime,
        userTurnContent:input.userTurnContent}};}},contextValidationService:new ConversationalInvocationContextValidationService(),invocationPort:source});
  const saved=memory.ports.assistantResponseRepository.saveAssistantResponse;
  memory.ports.assistantResponseRepository.saveAssistantResponse=async record=>{
    calls.save++;await state.saveWait?.promise;return saved(record);
  };
  let id=0;
  const dependencies={...memory.ports,approvalRepository:{async getExecutionApprovalById(){return approval;}},
    delegatedTurnAdmission:{async admit(input:any){await input.writeInitialRecords(memory.ports);
      const active={...input.session,status:"active",turnIds:[input.turnId],updatedAt:input.updatedAt};memory.stores.sessions.set(active.id,active);return active;},
      async isStillCurrent(){return state.allowed;}},approvalValidityService:validity,
    adapterSelectionService:selection,runtimeGuardService:guard,orchestrator,nextId:()=>`original.${++id}`,now:()=>now};
  const useCase=new SubmitConversationTurnUseCase(dependencies as never);
  const delegation:DelegatedConversationTurnFence={planId:session.sourceExecutionPlanId,planRevision:approval.sourcePlanRevision,
    snapshotRevision:"snapshot.original",isCurrent(){assert.equal(this,delegation);return state.allowed;},
    async validate(){assert.equal(this,delegation);return state.allowed;},
    async onAdmitted(){assert.equal(this,delegation);calls.admitted++;return state.allowed;}};
  const command=()=>({workspaceId:session.workspaceId,conversationSessionId:session.id,operationId:"operation.original",text:"Synthetic question"});
  return {memory,useCase,orchestrator,dependencies,source,session,approval,state,calls,delegation,command};
}
