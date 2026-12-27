const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createIndependentMigrationProvider}=require('..');
test('independent provider uses mapped users, scoped token callback and stable REST idempotency',async()=>{
  const key=randomUUID(),callId=randomUUID(),identity={externalUserId:'host:alice',callingUserId:'mapped:alice'},context={tenantId:randomUUID(),applicationId:randomUUID(),actorId:'host:alice',identity};let captured,tokenContext;
  const provider=createIndependentMigrationProvider({apiUrl:'https://calling.example',getAccessToken:async input=>{tokenContext=input;return {accessToken:'synthetic-token'};},fetch:async(url,options)=>{captured={url,options};return {ok:true,json:async()=>({data:{id:callId,state:'RINGING',participants:[{userId:'mapped:alice'},{userId:'mapped:bob'}]}})};}});
  const result=await provider.start({...context,idempotencyKey:key,request:{actorId:'host:alice',peerIds:['host:bob'],kind:'audio',mode:'online'},identities:[identity,{externalUserId:'host:bob',callingUserId:'mapped:bob'}]});
  assert.equal(result.callId,callId);assert.equal(captured.options.headers['idempotency-key'],key);assert.equal(captured.options.headers.authorization,'Bearer synthetic-token');assert.deepEqual(JSON.parse(captured.options.body).peerIds,['mapped:bob']);assert.equal(tokenContext.identity.callingUserId,'mapped:alice');assert.equal(tokenContext.tenantId,context.tenantId);
  assert.equal(provider.capabilities.group,false);assert.equal(captured.options.redirect,'error');
});
test('provider rejects insecure remote URLs, unmapped actors and does not expose upstream error text',async()=>{
  assert.throws(()=>createIndependentMigrationProvider({apiUrl:'http://remote.example',getAccessToken:async()=>''}),TypeError);
  const provider=createIndependentMigrationProvider({apiUrl:'http://127.0.0.1',getAccessToken:async()=> 'synthetic-token',fetch:async()=>({ok:false,status:403,json:async()=>({error:{code:'FORBIDDEN',message:'upstream-sensitive-detail'}})})});
  await assert.rejects(provider.getCall({callId:randomUUID(),actorId:'alice'}),{code:'IDENTITY_NOT_MAPPED'});
  await assert.rejects(provider.getCall({callId:randomUUID(),actorId:'alice',identity:{externalUserId:'alice',callingUserId:'mapped:alice'}}),error=>error.code==='FORBIDDEN'&&!error.message.includes('sensitive'));
});
