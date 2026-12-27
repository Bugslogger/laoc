const {transaction}=require('../models/database');
const {parse,uuid}=require('../validators/control');
const {fail}=require('../utils/errors');
function createRetentionService(pool,{days=90,batchSize=500}={}){
  if(!Number.isInteger(days)||days<7||days>3650||!Number.isInteger(batchSize)||batchSize<1||batchSize>1000)throw new TypeError('Retention requires 7..3650 days and a 1..1000 row batch');
  async function run({tenantId,apply=false}={}){if(tenantId)parse(uuid,tenantId);return transaction(pool,async db=>{
    const rows=await db.query(`SELECT id,tenant_id FROM calls WHERE ended_at<now()-$1*interval '1 day' AND state=ANY('{ENDED,REJECTED,CANCELED,MISSED,FAILED}') ${tenantId?'AND tenant_id=$2':''} ORDER BY ended_at,id LIMIT ${batchSize} FOR UPDATE SKIP LOCKED`,tenantId?[days,tenantId]:[days]);
    if(apply){for(const row of rows.rows){
      const ids=[row.tenant_id,row.id];
      await db.query('DELETE FROM webhook_deliveries WHERE tenant_id=$1 AND event_id IN (SELECT id FROM call_events WHERE tenant_id=$1 AND call_id=$2)',ids);
      await db.query("DELETE FROM outbox WHERE tenant_id=$1 AND (payload->'call'->>'id'=$2::text OR payload->>'callId'=$2::text)",ids);
      await db.query('DELETE FROM call_events WHERE tenant_id=$1 AND call_id=$2',ids);await db.query('DELETE FROM call_participants WHERE tenant_id=$1 AND call_id=$2',ids);await db.query('DELETE FROM calls WHERE tenant_id=$1 AND id=$2',ids);
    }
      const extra=tenantId?' AND tenant_id=$1':'';
      await db.query('DELETE FROM idempotency_keys WHERE expires_at<now()'+extra,tenantId?[tenantId]:[]);
      await db.query('DELETE FROM calling_sessions WHERE expires_at<now()'+extra,tenantId?[tenantId]:[]);
      if(tenantId)await db.query('DELETE FROM customer_admin_sessions WHERE expires_at<now() AND admin_id IN(SELECT id FROM customer_admins WHERE tenant_id=$1)',[tenantId]);else await db.query('DELETE FROM customer_admin_sessions WHERE expires_at<now()');
      await db.query("DELETE FROM webhook_deliveries WHERE created_at<now()-$1*interval '1 day' AND (delivered_at IS NOT NULL OR failed_at IS NOT NULL)"+(tenantId?' AND tenant_id=$2':''),tenantId?[days,tenantId]:[days]);
      await db.query("DELETE FROM outbox WHERE published_at<now()-$1*interval '1 day'"+(tenantId?' AND tenant_id=$2':''),tenantId?[days,tenantId]:[days]);
    }
    return {calls:rows.rowCount,applied:apply,days};
  });}
  async function eraseTenant({tenantId,apply=false}){parse(uuid,tenantId);return transaction(pool,async db=>{
    const tenant=await db.query('SELECT id FROM tenants WHERE id=$1 FOR UPDATE',[tenantId]);if(!tenant.rowCount)fail(404,'NOT_FOUND','Tenant not found');
    const active=(await db.query("SELECT count(*)::int AS count FROM calls WHERE tenant_id=$1 AND state=ANY('{CREATED,RINGING,CONNECTING,ACTIVE,RECONNECTING}')",[tenantId])).rows[0].count;
    if(active)fail(409,'ACTIVE_CALLS','Drain and end tenant calls before deletion');
    const counts={};for(const table of ['webhook_deliveries','calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','webhook_subscriptions','applications','customer_admins']){counts[table]=(await db.query(`SELECT count(*)::int AS count FROM ${table} WHERE tenant_id=$1`,[tenantId])).rows[0].count;if(apply)await db.query(`DELETE FROM ${table} WHERE tenant_id=$1`,[tenantId]);}if(apply)await db.query('DELETE FROM tenants WHERE id=$1',[tenantId]);return {applied:apply,counts};
  });}
  return {run,eraseTenant};
}
module.exports={createRetentionService};
