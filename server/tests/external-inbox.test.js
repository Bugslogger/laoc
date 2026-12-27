const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{randomBytes,randomUUID}=require('node:crypto');
const {createWebhookReceiver}=require('../../examples/external-host/webhook-receiver');
const {signWebhook}=require('../../packages/sdk-server');
test('independent host inbox persists authenticated metadata before acknowledgement and deduplicates across restarts',async()=>{
  fs.mkdirSync(path.resolve('.verification'),{recursive:true});const folder=fs.mkdtempSync(path.resolve('.verification/c6-inbox-'));
  const secret='whsec_'+randomBytes(32).toString('base64url'),applicationId=randomUUID(),tenantId=randomUUID(),eventId=randomUUID();
  const body=JSON.stringify({v:1,eventId,type:'call:end',applicationId,tenantId,call:{state:'ENDED'}}),timestamp=String(Math.floor(Date.now()/1000));
  const options={databasePath:path.join(folder,'inbox.sqlite'),secret,applicationId,tenantId};let receiver;
  async function start(){receiver=createWebhookReceiver(options);await new Promise(resolve=>receiver.server.listen(0,'127.0.0.1',resolve));}
  async function post(raw=body){return fetch('http://127.0.0.1:'+receiver.server.address().port+'/calling/webhook',{method:'POST',headers:{'content-type':'application/json','calling-event-id':eventId,'calling-timestamp':timestamp,'calling-signature':signWebhook({secret,timestamp,eventId,body})},body:raw});}
  try{await start();assert.equal((await post()).status,204);assert.equal((await post()).status,204);assert.equal((await post(body+' ')).status,400);assert.equal(receiver.database.prepare('SELECT count(*) AS count FROM calling_inbox').get().count,1);await receiver.close();await start();assert.equal((await post()).status,204);assert.equal(receiver.database.prepare('SELECT count(*) AS count FROM calling_inbox').get().count,1);}finally{await receiver?.close();}
});
