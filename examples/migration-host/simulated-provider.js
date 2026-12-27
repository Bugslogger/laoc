const {randomUUID}=require('node:crypto');

/** Synthetic control-plane provider for migration acceptance. No legacy SDK or media implementation. */
function createSimulatedProvider({store,tenantId,applicationId,name}){
  const scope=JSON.stringify(['migration-simulator',tenantId,applicationId,name]);
  return Object.freeze({
    capabilities:Object.freeze({audio:true,video:true,group:false}),
    async start({idempotencyKey,request,identities}){
      return store.transaction(scope,tx=>{
        const existing=tx.get('requests',idempotencyKey);if(existing)return tx.get('calls',existing.callId);
        const mapped=id=>name==='independent'?identities.find(item=>item.externalUserId===id).callingUserId:id;
        const call={callId:randomUUID(),state:'RINGING',kind:request.kind,mode:request.mode,initiatorId:mapped(request.actorId),participantIds:[request.actorId,...request.peerIds].map(mapped)};
        tx.put('requests',idempotencyKey,{callId:call.callId});tx.put('calls',call.callId,call);return call;
      });
    },
    async getCall({callId}){return store.transaction(scope,tx=>{const call=tx.get('calls',callId);if(!call)throw Object.assign(new Error('Simulated call not found'),{code:'NOT_FOUND'});return call;});},
    async action({callId,actorId,identity,action,idempotencyKey}){
      return store.transaction(scope,tx=>{
        const key=JSON.stringify([callId,actorId,idempotencyKey]),prior=tx.get('actions',key);if(prior)return prior;
        const call=tx.get('calls',callId);if(!call||!call.participantIds.includes(identity?.callingUserId||actorId))throw Object.assign(new Error('Simulated membership denied'),{code:'NOT_FOUND'});
        const state={accept:'CONNECTING',reject:'REJECTED',cancel:'CANCELED',end:'ENDED',leave:'ENDED'}[action];
        const next={...call,state};tx.put('calls',callId,next);tx.put('actions',key,next);return next;
      });
    }
  });
}
module.exports={createSimulatedProvider};
