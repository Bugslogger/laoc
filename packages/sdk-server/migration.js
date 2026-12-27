/** Select a calling provider for a new session. The host persists that choice for the call lifetime. */
function chooseProvider({independentEnabled=false,independentReady=false,legacyAvailable=true}={}) {
  if(typeof independentEnabled!=='boolean'||typeof independentReady!=='boolean'||typeof legacyAvailable!=='boolean')throw new TypeError('Provider flags must be boolean');
  if(independentEnabled&&independentReady)return 'independent';
  if(legacyAvailable)return 'legacy';
  throw Object.assign(new Error('No calling provider is available'),{code:'CALLING_UNAVAILABLE'});
}
const {randomUUID,createHash}=require('node:crypto');
const {terminal,fail,text,uuid,scopeOf,userMapping,createMigrationIdentityMapper}=require('./migration-common');
const requiredGates=['independentAcceptance','integrationApproval','parityAcceptance'];
function evidenceValid(evidence,name){const item=evidence?.[name];return item?.accepted===true&&typeof item.reference==='string'&&item.reference.trim().length>0&&item.reference.length<=1024&&typeof item.reviewedAt==='string'&&Number.isFinite(Date.parse(item.reviewedAt));}
function validatePolicy(input){
  if(!input||typeof input.independentEnabled!=='boolean'||typeof input.legacyAvailable!=='boolean'||!Number.isInteger(input.rolloutPercent)||input.rolloutPercent<0||input.rolloutPercent>100)throw new TypeError('Explicit provider flags and an integer rolloutPercent 0..100 are required');
  text(input.rolloutKey,'rollout key',128);
  if(input.independentEnabled&&requiredGates.some(name=>!evidenceValid(input.evidence,name)))fail('MIGRATION_GATE_BLOCKED','Independent acceptance, integration approval and parity evidence are required');
  return {independentEnabled:input.independentEnabled,legacyAvailable:input.legacyAvailable,rolloutPercent:input.rolloutPercent,rolloutKey:input.rolloutKey,evidence:JSON.parse(JSON.stringify(input.evidence||{}))};
}
function defaultPolicy(){return {revision:0,independentEnabled:false,legacyAvailable:true,rolloutPercent:0,rolloutKey:'default',evidence:{}};}
function requestOf(input){
  const {callKey,actorId,peerIds,kind}=input;uuid(callKey,'host call key');text(actorId,'authenticated actor');
  if(!Array.isArray(peerIds)||peerIds.length<1||peerIds.length>7||peerIds.some(id=>typeof id!=='string'||!id.length||id.length>256||id===actorId)||new Set(peerIds).size!==peerIds.length)throw new TypeError('One to seven distinct peers are required');
  peerIds.forEach(id=>text(id,'peer ID'));
  if(!['audio','video'].includes(kind))throw new TypeError('Call kind must be audio or video');
  if(input.mode!==undefined&&input.mode!=='online')fail('LOCAL_ROUTING_UNSUPPORTED','Local calls use the separate offline client and never this online coordinator');
  return {callKey,actorId,peerIds:[...peerIds].sort(),kind,mode:'online'};
}
function matches(route,request){return JSON.stringify(route.request)===JSON.stringify(request);}
function supports(adapter,request){return typeof adapter?.start==='function'&&typeof adapter?.action==='function'&&typeof adapter?.getCall==='function'&&adapter.capabilities?.[request.kind]===true&&(request.peerIds.length===1||adapter.capabilities?.group===true);}

/** Host-backend coordinator. Authorize from the host session, never a client-supplied actor/tenant. */
function createMigrationCoordinator(options={}){
  const scope=scopeOf(options),{tenantId,applicationId,store,providers={},authorize,identitySource}=options;
  text(identitySource,'identity source',64);if(typeof authorize!=='function')throw new TypeError('A deny-by-default host authorization adapter is required');
  const clock=options.clock||(()=>new Date());
  const now=()=>clock().toISOString();
  const policyIn=tx=>tx.get('policy','current')||defaultPolicy();
  async function allow(actorId,operation,route,request){
    if(await authorize({tenantId,applicationId,actorId,operation,route:route?structuredClone(route):null,request:request?structuredClone(request):null})!==true)fail('FORBIDDEN','Host authorization denied this operation');
  }
  async function resolveRoute({callKey,actorId},operation){
    uuid(callKey,'host call key');text(actorId,'authenticated actor');
    const route=store.transaction(scope,tx=>tx.get('routes',callKey));
    if(!route||![route.request.actorId,...route.request.peerIds].includes(actorId))fail('NOT_FOUND','Call route is unavailable');
    await allow(actorId,operation,route);return route;
  }
  async function reserve(input){
    const request=requestOf(input);await allow(request.actorId,'start',null,request);
    return store.transaction(scope,tx=>{
      const existing=tx.get('routes',request.callKey);
      if(existing){if(!matches(existing,request))fail('IDEMPOTENCY_CONFLICT','Host call key was already used with a different request');return existing;}
      const policy=policyIn(tx);
      const bucket=createHash('sha256').update(JSON.stringify([scope,policy.rolloutKey,request.actorId])).digest().readUInt32BE(0)%10000;
      const gateReady=requiredGates.every(name=>evidenceValid(policy.evidence,name))&&(request.peerIds.length===1||evidenceValid(policy.evidence,'groupReleaseAcceptance'));
      const independent=policy.independentEnabled&&gateReady&&bucket<policy.rolloutPercent*100&&supports(providers.independent,request);
      const provider=chooseProvider({independentEnabled:independent,independentReady:independent,legacyAvailable:policy.legacyAvailable&&supports(providers.legacy,request)});
      const identities=provider==='independent'?[request.actorId,...request.peerIds].map(id=>userMapping(tx,identitySource,id)):[];
      const route={callKey:request.callKey,provider,providerCallId:null,providerRequestId:randomUUID(),request,identities,status:'pending',policyRevision:policy.revision,createdAt:now(),updatedAt:now()};
      tx.put('routes',request.callKey,route);return route;
    });
  }
  function adapterFor(route){const adapter=providers[route.provider];if(!adapter)fail('PROVIDER_UNAVAILABLE','Pinned provider is unavailable; cross-provider failover is forbidden');return adapter;}
  async function observe(route,snapshot){
    if(!snapshot||snapshot.callId!==route.providerCallId||typeof snapshot.state!=='string')fail('PROVIDER_CONTRACT_ERROR','Provider returned an invalid call snapshot');
    const states=['CREATED','RINGING','CONNECTING','ACTIVE','RECONNECTING',...terminal];
    if(!states.includes(snapshot.state))fail('PROVIDER_CONTRACT_ERROR','Provider state must be mapped to the canonical lifecycle');
    store.transaction(scope,tx=>{
      const current=tx.get('routes',route.callKey);if(current?.providerCallId!==route.providerCallId)fail('ROUTE_CONFLICT','Pinned provider call changed');
      if(current.status==='terminal'&&snapshot.state!==current.terminalState)fail('PROVIDER_CONTRACT_ERROR','A terminal call cannot change or resurrect');
      if(terminal.has(snapshot.state))tx.put('routes',route.callKey,{...current,status:'terminal',terminalState:snapshot.state,updatedAt:now()});
    });
    return snapshot;
  }
  return Object.freeze({
    getPolicy(){return store.transaction(scope,policyIn);},
    setPolicy({expectedRevision,reason,...input}={}){
      if(!Number.isInteger(expectedRevision)||expectedRevision<0)throw new TypeError('Expected policy revision is required');text(reason,'policy change reason',512);const next=validatePolicy(input);
      return store.transaction(scope,tx=>{const prior=policyIn(tx);if(prior.revision!==expectedRevision)fail('POLICY_CONFLICT','Rollout policy changed; refresh before retrying');const policy={...next,revision:prior.revision+1,updatedAt:now(),reason};tx.put('policy','current',policy);tx.put('policyAudit',String(policy.revision),policy);return policy;});
    },
    reserve,
    async bindCall(input){
      const route=await resolveRoute(input,'bind');text(input.providerCallId,'provider call ID');
      if(route.request.actorId!==input.actorId)fail('FORBIDDEN','Only the authenticated initiator can bind an outgoing call');
      if(route.providerCallId&&route.providerCallId!==input.providerCallId)fail('ROUTE_CONFLICT','Provider choice and call binding are immutable');
      const snapshot=await adapterFor(route).getCall({tenantId,applicationId,actorId:input.actorId,identity:route.identities.find(item=>item.externalUserId===input.actorId),callId:input.providerCallId});
      const mapped=id=>route.provider==='independent'?route.identities.find(item=>item.externalUserId===id)?.callingUserId:id;
      const expected=[route.request.actorId,...route.request.peerIds].map(mapped).sort();
      if(snapshot?.callId!==input.providerCallId||snapshot.initiatorId!==mapped(input.actorId)||snapshot.kind!==route.request.kind||snapshot.mode!=='online'||!Array.isArray(snapshot.participantIds)||JSON.stringify([...snapshot.participantIds].sort())!==JSON.stringify(expected))fail('PROVIDER_CONTRACT_ERROR','Provider call does not match the reserved request');
      const bound=store.transaction(scope,tx=>{
        const current=tx.get('routes',route.callKey),key=JSON.stringify([route.provider,input.providerCallId]),owner=tx.get('providerCalls',key);
        if((current.providerCallId&&current.providerCallId!==input.providerCallId)||(owner&&owner.callKey!==route.callKey))fail('ROUTE_CONFLICT','Provider call is already bound');
        const next={...current,providerCallId:input.providerCallId,status:current.status==='terminal'?'terminal':'active',updatedAt:now()};tx.put('routes',route.callKey,next);tx.put('providerCalls',key,{callKey:route.callKey});return next;
      });
      await observe(bound,snapshot);return store.transaction(scope,tx=>tx.get('routes',route.callKey));
    },
    async startCall(input){
      let route=await reserve(input);
      if(route.status==='terminal')fail('CALL_TERMINAL','A terminal host call key cannot be restarted');
      if(!route.providerCallId){
        const result=await adapterFor(route).start({tenantId,applicationId,idempotencyKey:route.providerRequestId,request:structuredClone(route.request),identities:structuredClone(route.identities)});
        text(result?.callId,'provider call ID');
        route=store.transaction(scope,tx=>{const current=tx.get('routes',route.callKey),key=JSON.stringify([route.provider,result.callId]),owner=tx.get('providerCalls',key);if(current.providerCallId&&current.providerCallId!==result.callId)fail('PROVIDER_CONTRACT_ERROR','Provider violated idempotent call creation');if(owner&&owner.callKey!==route.callKey)fail('ROUTE_CONFLICT','Provider call is already bound to another host call');const next={...current,providerCallId:result.callId,status:current.status==='terminal'?'terminal':'active',updatedAt:now()};tx.put('routes',route.callKey,next);tx.put('providerCalls',key,{callKey:route.callKey});return next;});
      }
      return route;
    },
    async getRoute(input){return resolveRoute(input,'read');},
    async getRouteByProviderCall({provider,providerCallId,actorId}={}){
      if(!['legacy','independent'].includes(provider))throw new TypeError('Unknown provider');text(providerCallId,'provider call ID');
      const owner=store.transaction(scope,tx=>tx.get('providerCalls',JSON.stringify([provider,providerCallId])));
      if(!owner)fail('NOT_FOUND','Provider call has no verified route binding');return resolveRoute({callKey:owner.callKey,actorId},'read');
    },
    async getCall(input){const route=await resolveRoute(input,'read');if(!route.providerCallId)fail('CALL_PENDING','Retry creation with the same host call key to reconcile the pinned provider');return observe(route,await adapterFor(route).getCall({tenantId,applicationId,callId:route.providerCallId,actorId:input.actorId,identity:route.identities.find(item=>item.externalUserId===input.actorId)}));},
    async action(input){
      const {action,requestId}=input;if(!['accept','reject','cancel','end','leave'].includes(action))throw new TypeError('Unsupported migration action');uuid(requestId,'action idempotency key');
      const route=await resolveRoute(input,action);if(!route.providerCallId)fail('CALL_PENDING','Provider creation must be reconciled first');
      store.transaction(scope,tx=>{const key=JSON.stringify([route.callKey,input.actorId,requestId]),previous=tx.get('actions',key);if(previous&&previous.action!==action)fail('IDEMPOTENCY_CONFLICT','Action key was reused for a different action');if(route.status==='terminal'&&!previous)fail('CALL_TERMINAL','Cannot issue a new action on a terminal call');if(!previous)tx.put('actions',key,{action});});
      return observe(route,await adapterFor(route).action({tenantId,applicationId,callId:route.providerCallId,actorId:input.actorId,identity:route.identities.find(item=>item.externalUserId===input.actorId),action,idempotencyKey:requestId}));
    },
    getDrainState(){return store.transaction(scope,tx=>{const routes=tx.list('routes').map(row=>row.value);return {legacyPendingOrActive:routes.filter(route=>route.provider==='legacy'&&route.status!=='terminal').length,independentPendingOrActive:routes.filter(route=>route.provider==='independent'&&route.status!=='terminal').length};});},
    getLegacyRetirementReadiness(){return store.transaction(scope,tx=>{
      const policy=policyIn(tx),blockers=[];
      for(const gate of [...requiredGates,'legacyRetirementApproval'])if(!evidenceValid(policy.evidence,gate))blockers.push(gate);
      if(policy.legacyAvailable||!policy.independentEnabled||policy.rolloutPercent!==100)blockers.push('full-independent-rollout');
      if(tx.list('routes').some(({value})=>value.provider==='legacy'&&value.status!=='terminal'))blockers.push('legacy-calls-not-drained');
      return {canRetireLegacy:blockers.length===0,blockers};
    });}
  });
}
module.exports={chooseProvider,createMigrationCoordinator,createMigrationIdentityMapper,createSqliteMigrationStore:require('./migration-store').createSqliteMigrationStore,...require('./migration-history'),...require('./migration-provider')};
