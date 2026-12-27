const {randomUUID,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {transaction}=require('../models/database');
const {fail}=require('../utils/errors');
const {signWebhook}=require('@calling-internal/sdk-server');
const {resolveDestination,sendWebhook}=require('./webhook-destination');
function createWebhookService(pool,{webhookEncryptionKey,webhookKeyring,metrics,webhookResolve=resolveDestination,webhookSend=sendWebhook}={}) {
  if(webhookKeyring)require('../config/keyring').validateKeyring(webhookKeyring,'webhook');
  const keyId=webhookKeyring?.active||'legacy',keys=webhookKeyring?.keys||{legacy:webhookEncryptionKey},key=keys[keyId];
  if(key&&(!Buffer.isBuffer(key)||key.length!==32))throw new Error('Webhook encryption key must contain exactly 32 random bytes');
  function ready(){if(!key)fail(503,'WEBHOOKS_UNCONFIGURED','Webhook encryption key is not configured');}
  function encrypt(secret,tenantId,id){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(JSON.stringify([tenantId,id])));const ciphertext=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]);}
  function decrypt(row){const encrypted=row.secret_encrypted,sourceKey=keys[row.secret_key_id||'legacy'];if(!sourceKey)throw new Error('Required webhook encryption key is unavailable');const decipher=createDecipheriv('aes-256-gcm',sourceKey,encrypted.subarray(0,12));decipher.setAAD(Buffer.from(JSON.stringify([row.tenant_id,row.id])));decipher.setAuthTag(encrypted.subarray(12,28));return Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]).toString();}
  const publicRow=row=>({id:row.id,url:row.url,events:row.events,status:row.status,secretVersion:row.secret_version,createdAt:row.created_at});
  async function create(p,input){ready();await webhookResolve(input.url);return transaction(pool,async db=>{
    await db.query('SELECT id FROM applications WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[p.tenantId,p.applicationId]);
    const count=await db.query("SELECT count(*)::int AS count FROM webhook_subscriptions WHERE tenant_id=$1 AND application_id=$2 AND status='active'",[p.tenantId,p.applicationId]);if(count.rows[0].count>=10)fail(429,'WEBHOOK_QUOTA','Application webhook limit reached');
    const id=randomUUID(),secret='whsec_'+randomBytes(32).toString('base64url');
    const row=(await db.query("INSERT INTO webhook_subscriptions(id,tenant_id,application_id,url,events,status,secret_ref,secret_encrypted,secret_key_id) VALUES($1,$2,$3,$4,$5,'active','encrypted:v1',$6,$7) RETURNING *",[id,p.tenantId,p.applicationId,input.url,JSON.stringify(input.events),encrypt(secret,p.tenantId,id),keyId])).rows[0];return {...publicRow(row),secret};
  });}
  async function list(p){return {subscriptions:(await pool.query('SELECT * FROM webhook_subscriptions WHERE tenant_id=$1 AND application_id=$2 ORDER BY created_at DESC LIMIT 100',[p.tenantId,p.applicationId])).rows.map(publicRow)};}
  async function remove(p,id){const result=await pool.query("UPDATE webhook_subscriptions SET status='disabled' WHERE tenant_id=$1 AND application_id=$2 AND id=$3 RETURNING id",[p.tenantId,p.applicationId,id]);if(!result.rowCount)fail(404,'NOT_FOUND','Subscription not found');return {disabled:true};}
  async function rotate(p,id){ready();const secret='whsec_'+randomBytes(32).toString('base64url');const result=await pool.query("UPDATE webhook_subscriptions SET secret_encrypted=$4,secret_key_id=$5,secret_version=secret_version+1 WHERE tenant_id=$1 AND application_id=$2 AND id=$3 AND status='active' RETURNING *",[p.tenantId,p.applicationId,id,encrypt(secret,p.tenantId,id),keyId]);if(!result.rowCount)fail(404,'NOT_FOUND','Subscription not found');return {...publicRow(result.rows[0]),secret};}
  async function dispatch(){if(!key)return;await transaction(pool,async db=>{
    const result=await db.query("SELECT d.*,s.url,s.secret_encrypted,s.secret_key_id,s.secret_version,s.status,s.id AS signing_id FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.tenant_id=d.tenant_id AND s.id=d.subscription_id JOIN tenants t ON t.id=d.tenant_id WHERE d.delivered_at IS NULL AND d.failed_at IS NULL AND d.next_attempt_at<=now() AND t.status='active' ORDER BY d.next_attempt_at,d.id LIMIT 10 FOR UPDATE OF d SKIP LOCKED");
    for(const row of result.rows){
      if(new Date(row.created_at).getTime()<Date.now()-7*86400000){await db.query("UPDATE webhook_deliveries SET failed_at=now(),last_error='event_expired' WHERE id=$1",[row.id]);continue;}
      if(row.status!=='active'){await db.query("UPDATE webhook_deliveries SET failed_at=now(),last_error='subscription_disabled' WHERE id=$1",[row.id]);continue;}
      try{const secret=decrypt({...row,id:row.signing_id}),timestamp=String(Math.floor(Date.now()/1000));await webhookSend(row.url,row.body,{'calling-event-id':row.event_id,'calling-delivery-id':row.id,'calling-timestamp':timestamp,'calling-signature':signWebhook({secret,timestamp,eventId:row.event_id,body:row.body})});await db.query('UPDATE webhook_deliveries SET attempts=attempts+1,delivered_at=now(),last_error=NULL WHERE id=$1',[row.id]);metrics?.increment('worker_delivery',{worker:'webhook',outcome:'ok'});}
      catch{metrics?.increment('worker_delivery',{worker:'webhook',outcome:'failed'});await db.query("UPDATE webhook_deliveries SET attempts=attempts+1,last_error='delivery_failed',failed_at=CASE WHEN attempts>=7 THEN now() ELSE NULL END,next_attempt_at=now()+$2*interval '1 second' WHERE id=$1",[row.id,Math.min(3600,2**(row.attempts+1)*5)]);}
    }
  });}
  async function deliveries(p){return {deliveries:(await pool.query('SELECT id,event_id AS "eventId",subscription_id AS "subscriptionId",attempts,delivered_at AS "deliveredAt",failed_at AS "failedAt",last_error AS "lastError" FROM webhook_deliveries WHERE tenant_id=$1 AND application_id=$2 ORDER BY created_at DESC LIMIT 100',[p.tenantId,p.applicationId])).rows};}
  async function rewrap({apply=false,tenantId}={}){ready();if(tenantId)require('../validators/control').parse(require('../validators/control').uuid,tenantId);return transaction(pool,async db=>{const rows=await db.query('SELECT * FROM webhook_subscriptions WHERE secret_encrypted IS NOT NULL AND secret_key_id<>$1'+(tenantId?' AND tenant_id=$2':'')+' FOR UPDATE',tenantId?[keyId,tenantId]:[keyId]);for(const row of rows.rows){const secret=decrypt(row);if(apply)await db.query('UPDATE webhook_subscriptions SET secret_encrypted=$3,secret_key_id=$4 WHERE tenant_id=$1 AND id=$2',[row.tenant_id,row.id,encrypt(secret,row.tenant_id,row.id),keyId]);}return {count:rows.rowCount,applied:apply};});}
  return {enabled:!!key,create,list,remove,rotate,dispatch,deliveries,rewrap};
}
async function enqueueWebhooks(db,{tenantId,applicationId,eventId,type,call}) {
  const body=JSON.stringify({v:1,eventId,type,tenantId,applicationId,occurredAt:new Date().toISOString(),call});
  await db.query("INSERT INTO webhook_deliveries(id,tenant_id,application_id,subscription_id,event_id,body) SELECT gen_random_uuid(),s.tenant_id,s.application_id,s.id,$3,$4 FROM webhook_subscriptions s WHERE s.tenant_id=$1 AND s.application_id=$2 AND s.status='active' AND s.events ? $5 ON CONFLICT(tenant_id,subscription_id,event_id) DO NOTHING",[tenantId,applicationId,eventId,body,type]);
}
module.exports={createWebhookService,enqueueWebhooks};
