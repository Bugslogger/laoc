const {text,uuid,fail}=require('./migration-common');

/** Independent online 1:1 REST control adapter. Media remains in the platform SDK. */
function createIndependentMigrationProvider({apiUrl,getAccessToken,fetch:fetcher=globalThis.fetch}={}){
  const url=new URL(apiUrl);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new TypeError('HTTPS calling API URL required outside loopback');
  if(typeof getAccessToken!=='function'||typeof fetcher!=='function')throw new TypeError('Authenticated host token provider and fetch are required');
  const base=url.toString().replace(/\/$/,'');
  async function request(context,path,{body,key}={}){
    if(!context.identity||context.identity.externalUserId!==context.actorId)fail('IDENTITY_NOT_MAPPED','Provider requires the authenticated actor mapping');
    const result=await getAccessToken({tenantId:context.tenantId,applicationId:context.applicationId,actorId:context.actorId,identity:structuredClone(context.identity)});
    const token=typeof result==='string'?result:result?.accessToken;text(token,'access token',8192);
    const response=await fetcher(base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':uuid(key)}:{})},body:body?JSON.stringify(body):undefined});
    let value;try{value=await response.json();}catch{fail('PROVIDER_INVALID_RESPONSE','Calling API returned invalid JSON');}
    if(!response.ok)throw Object.assign(new Error('Calling provider request failed'),{code:typeof value.error?.code==='string'?value.error.code:'PROVIDER_ERROR',status:response.status,retryable:value.error?.retryable===true});
    const snapshot=value.data;if(!snapshot||typeof snapshot.id!=='string'||!Array.isArray(snapshot.participants))fail('PROVIDER_INVALID_RESPONSE','Calling API returned an invalid snapshot');
    return {...snapshot,callId:snapshot.id,participantIds:snapshot.participants.map(item=>item.userId)};
  }
  return Object.freeze({
    capabilities:Object.freeze({audio:true,video:true,group:false}),
    async start(context){
      const {request:input,identities}=context;
      if(input.mode!=='online'||input.peerIds.length!==1)fail('UNSUPPORTED','Independent migration adapter currently supports online one-to-one calls');
      const identity=identities.find(item=>item.externalUserId===input.actorId),peer=identities.find(item=>item.externalUserId===input.peerIds[0]);
      if(!identity||!peer)fail('IDENTITY_NOT_MAPPED','Provider requires all participant mappings');
      return request({...context,actorId:input.actorId,identity},'/api/v1/calls',{body:{peerIds:[peer.callingUserId],kind:input.kind,mode:'online'},key:context.idempotencyKey});
    },
    getCall(context){uuid(context.callId,'provider call ID');return request(context,'/api/v1/calls/'+context.callId);},
    action(context){uuid(context.callId,'provider call ID');if(!['accept','reject','cancel','end','leave'].includes(context.action))throw new TypeError('Invalid provider action');return request(context,'/api/v1/calls/'+context.callId+'/actions',{body:{action:context.action},key:context.idempotencyKey});}
  });
}
module.exports={createIndependentMigrationProvider};
