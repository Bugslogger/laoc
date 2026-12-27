const {test}=require('node:test');const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {signWebhook,verifyWebhook}=require('..');
test('webhook verifier authenticates exact bytes, time/scope and atomic replay before returning metadata',async()=>{
  const secret='whsec_'+randomBytes(32).toString('base64url'),eventId=randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
  const event={v:1,eventId,type:'call:end',applicationId:randomUUID(),tenantId:randomUUID(),call:{id:randomUUID(),state:'ENDED'}};const body=JSON.stringify(event);
  const headers={'calling-timestamp':timestamp,'calling-event-id':eventId,'calling-signature':signWebhook({secret,timestamp,eventId,body})};let claims=0;const claimEvent=async()=>++claims===1;
  assert.deepEqual(await verifyWebhook({body,headers,secret,claimEvent:async input=>{assert.ok(Date.parse(input.expiresAt)>Date.now()+6*86400000);return claimEvent(input);},applicationId:event.applicationId}),event);
  await assert.rejects(verifyWebhook({body,headers,secret,claimEvent}),{code:'WEBHOOK_REPLAY'});
  for(const input of [{body:body+' '},{headers:{...headers,'calling-timestamp':String(Number(timestamp)-1000)}},{applicationId:randomUUID()},{secrets:['whsec_'+randomBytes(32).toString('base64url')]}])await assert.rejects(verifyWebhook({body,headers,secret,claimEvent,...input}));
  assert.equal(claims,2);
  const old='whsec_'+randomBytes(32).toString('base64url');assert.deepEqual(await verifyWebhook({body,headers,secrets:[old,secret],claimEvent:async()=>true}),event);
});
